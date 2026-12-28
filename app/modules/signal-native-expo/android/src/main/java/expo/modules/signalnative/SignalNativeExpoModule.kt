package expo.modules.signalnative

import android.util.Base64
import java.io.File
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import uniffi.signal_native.EncryptedEnvelope
import uniffi.signal_native.OneTimePrekeyPublic
import uniffi.signal_native.PreKeyBundleData
import uniffi.signal_native.SignalDevice
import org.json.JSONObject
import uniffi.signal_native.IdentitySecret
import uniffi.signal_native.SignalNativeException
import uniffi.signal_native.decryptBackup
import uniffi.signal_native.deriveBackupCredentials
import uniffi.signal_native.encryptBackup
import uniffi.signal_native.generateRecoveryPhrase
import uniffi.signal_native.isValidRecoveryPhrase
import uniffi.signal_native.restoreIdentity
import uniffi.signal_native.cleanVideo
import uniffi.signal_native.openAttachment
import uniffi.signal_native.sealAttachment
import uniffi.signal_native.senderCertificateInfo
import java.util.UUID

// Surfaced to JS as `error.code === "ERR_UNTRUSTED_IDENTITY"` (Expo Modules'
// CodedException convention) so the UI can show a specific "this contact's
// security key changed" message — see ConversationScreen.tsx /
// ConversationListScreen.tsx — instead of a generic failure. Mirrors
// uniffi.signal_native.SignalNativeException.UntrustedIdentity, which the
// Rust side raises from FileIdentityKeyStore.is_trusted_identity's
// trust-on-first-use check (packages/signal-native/rust/src/store.rs).
class UntrustedIdentityException(message: String) :
  CodedException("ERR_UNTRUSTED_IDENTITY", message, null)

private inline fun <T> translatingSignalErrors(block: () -> T): T =
  try {
    block()
  } catch (e: SignalNativeException.UntrustedIdentity) {
    throw UntrustedIdentityException(e.message ?: "peer's security key changed")
  }

// Thin bridge between Expo's JS-facing Modules API and the uniffi-generated
// Kotlin bindings (uniffi.signal_native, checked into
// android/src/main/java/uniffi/signal_native — generated from
// packages/signal-native/rust via `cargo run --bin uniffi-bindgen`, see that
// package's README for how to regenerate after changing the Rust API).
// No cryptography lives in this file — it only converts between JS-friendly
// Map<String, Any?> shapes and the real uniffi data classes, and (Milestone
// 2.5) resolves the app's private storage directory for the persistent
// encrypted store — custody of the master key itself stays JS-side, in
// expo-secure-store (app/src/crypto/masterKey.ts); this file only decodes
// the base64 it's handed.
class SignalNativeExpoModule : Module() {
  private var device: SignalDevice? = null

  private fun requireDevice(): SignalDevice =
    device ?: throw IllegalStateException(
      "SignalDevice not created — call createDevice(userId, deviceId, masterKeyBase64) first."
    )

  private fun resolveStorageDir(): String =
    requireNotNull(appContext.reactContext?.filesDir?.absolutePath) {
      "Could not resolve the app's private storage directory"
    }

  override fun definition() = ModuleDefinition {
    Name("SignalNativeExpo")

    Function("createDevice") { userId: String, deviceId: Int, masterKeyBase64: String ->
      val masterKey = Base64.decode(masterKeyBase64, Base64.NO_WRAP)
      device = SignalDevice(userId, deviceId.toUInt(), masterKey, resolveStorageDir())
      Unit
    }

    // App Store Guideline 5.1.1(v) account deletion: the JS side already
    // deletes the server-side account (see app/src/transport/account.ts);
    // this wipes the on-disk encrypted store (store.rs's *.enc files) so a
    // later createDevice() call generates a genuinely fresh identity
    // instead of silently reloading the deleted account's old one. Deleting
    // known filenames rather than the whole directory recursively, since
    // this directory is the app's shared private files root, not something
    // owned exclusively by signal-native.
    Function("wipeLocalStore") {
      device = null
      val storageDir = resolveStorageDir()
      listOf("identity.enc", "prekeys.enc", "signed_prekeys.enc", "kyber_prekeys.enc", "sessions.enc").forEach { name ->
        File(storageDir, name).delete()
      }
      Unit
    }

    Function("identityPublicKeyBase64") {
      requireDevice().identityPublicKeyBase64()
    }

    // --- Recovery backups (packages/signal-native/rust/src/backup.rs) ---
    // Mirrors ios/SignalNativeExpoModule.swift. Note what does NOT cross this
    // boundary: exportIdentitySecret's result goes straight into
    // encryptBackup and is never handed to JS on its own. Whoever holds that
    // value can be this user to every contact.

    Function("createRecoveryBackup") { phrase: String, contents: String ->
      val secret = requireDevice().exportIdentitySecret()
      val payload = JSONObject(contents)
      payload.put("identityKeyPairBase64", secret.identityKeyPairBase64)
      payload.put("registrationId", secret.registrationId.toLong())
      encryptBackup(phrase, payload.toString())
    }

    Function("readRecoveryBackup") { phrase: String, blob: String ->
      decryptBackup(phrase, blob)
    }

    // Images, file to file -- see the iOS module for why JavaScript never
    // touches the bytes. Mirrors it exactly, including the directory names,
    // so the two platforms clear the same things.
    AsyncFunction("sealAttachmentFile") { inputUri: String ->
      val plaintext = attachmentFile(inputUri).readBytes()
      val result = sealAttachment(plaintext)
      val output = File(attachmentDirectory("sealed"), UUID.randomUUID().toString() + ".bin")
      output.writeBytes(result.sealed)
      mapOf(
        "sealedUri" to "file://" + output.absolutePath,
        "keyBase64" to Base64.encodeToString(result.key, Base64.NO_WRAP),
        "size" to result.sealed.size,
      )
    }

    // Takes where, when and with what a video was filmed out of the file, in
    // place, or refuses it -- see packages/signal-native/rust/src/video.rs.
    AsyncFunction("cleanVideoFile") { uri: String ->
      val file = attachmentFile(uri)
      val clean = cleanVideo(file.readBytes())
      file.writeBytes(clean)
      clean.size
    }

    AsyncFunction("openAttachmentFile") { sealedUri: String, keyBase64: String ->
      val key = try {
        Base64.decode(keyBase64, Base64.NO_WRAP)
      } catch (e: IllegalArgumentException) {
        throw CodedException("ERR_INVALID_KEY", "the image key is not valid base64", e)
      }
      val plaintext = openAttachment(key, attachmentFile(sealedUri).readBytes())
      val output = File(attachmentDirectory("opened"), UUID.randomUUID().toString() + ".jpg")
      output.writeBytes(plaintext)
      "file://" + output.absolutePath
    }

    // A file rather than a photo, opened under its own name in a directory of
    // its own. The name came from the sender's phone, so only a plain last
    // path component is kept. Mirrors the iOS module.
    AsyncFunction("openAttachmentFileNamed") { sealedUri: String, keyBase64: String, fileName: String ->
      val key = try {
        Base64.decode(keyBase64, Base64.NO_WRAP)
      } catch (e: IllegalArgumentException) {
        throw CodedException("ERR_INVALID_KEY", "the attachment key is not valid base64", e)
      }
      val plaintext = openAttachment(key, attachmentFile(sealedUri).readBytes())
      val directory = File(attachmentDirectory("opened"), UUID.randomUUID().toString())
      directory.mkdirs()
      var safe = fileName.substringAfterLast('/').substringAfterLast('\\')
        .filter { !it.isISOControl() && it != ':' }
        .trim()
        .trimStart('.')
      if (safe.isEmpty()) safe = "ficheiro"
      if (safe.length > 120) safe = safe.takeLast(120)
      val output = File(directory, safe)
      output.writeBytes(plaintext)
      "file://" + output.absolutePath
    }

    Function("clearAttachmentFiles") {
      listOf("sealed", "opened").forEach { attachmentDirectory(it).deleteRecursively() }
    }

    // Plants a restored identity so the next createDevice() adopts it. Rust
    // refuses if a store is already present, so this cannot quietly replace a
    // working identity with a different one.
    Function("restoreIdentityFromBackup") { identityKeyPairBase64: String, registrationId: Int, masterKeyBase64: String ->
      val masterKey = Base64.decode(masterKeyBase64, Base64.NO_WRAP)
      restoreIdentity(
        masterKey,
        resolveStorageDir(),
        IdentitySecret(identityKeyPairBase64, registrationId.toUInt()),
      )
      device = null
      Unit
    }

    Function("generateRecoveryPhrase") {
      generateRecoveryPhrase()
    }

    Function("isValidRecoveryPhrase") { phrase: String ->
      isValidRecoveryPhrase(phrase)
    }

    // The account half of a recovery: a credential pair derived from the
    // phrase, so re-entering the same account needs nothing stored anywhere.
    Function("deriveBackupCredentials") { phrase: String ->
      val credentials = deriveBackupCredentials(phrase)
      mapOf("email" to credentials.email, "password" to credentials.password)
    }

    Function("generatePrekeyBundle") { oneTimePrekeyId: Int, signedPrekeyId: Int, kyberPrekeyId: Int ->
      bundleToMap(
        requireDevice().generatePrekeyBundle(
          oneTimePrekeyId.toUInt(),
          signedPrekeyId.toUInt(),
          kyberPrekeyId.toUInt(),
        )
      )
    }

    Function("generateExtraOneTimePrekeys") { ids: List<Int> ->
      requireDevice().generateExtraOneTimePrekeys(ids.map { it.toUInt() }).map(::oneTimePrekeyToMap)
    }

    Function("rotateSignedPrekeys") { signedPrekeyId: Int, kyberPrekeyId: Int ->
      val rotated = requireDevice().rotateSignedPrekeys(
        signedPrekeyId.toUInt(),
        kyberPrekeyId.toUInt(),
      )
      mapOf(
        "signedPrekeyId" to rotated.signedPrekeyId.toInt(),
        "signedPrekeyPublicBase64" to rotated.signedPrekeyPublicBase64,
        "signedPrekeySignatureBase64" to rotated.signedPrekeySignatureBase64,
        "kyberPrekeyId" to rotated.kyberPrekeyId.toInt(),
        "kyberPrekeyPublicBase64" to rotated.kyberPrekeyPublicBase64,
        "kyberPrekeySignatureBase64" to rotated.kyberPrekeySignatureBase64,
      )
    }

    Function("prunePrekeys") { keepSignedIds: List<Int>, keepKyberIds: List<Int> ->
      requireDevice().prunePrekeys(
        keepSignedIds.map { it.toUInt() },
        keepKyberIds.map { it.toUInt() },
      )
    }

    Function("safetyNumber") { remoteUserId: String, remoteIdentityKeyBase64: String ->
      requireDevice().safetyNumber(remoteUserId, remoteIdentityKeyBase64)
    }

    Function("forgetPeerIdentity") { remoteUserId: String, remoteDeviceId: Int ->
      requireDevice().forgetPeerIdentity(remoteUserId, remoteDeviceId.toUInt())
    }

    Function("establishSession") { remoteUserId: String, remoteDeviceId: Int, bundle: Map<String, Any?> ->
      translatingSignalErrors {
        requireDevice().establishSession(remoteUserId, remoteDeviceId.toUInt(), mapToBundle(bundle))
      }
      Unit
    }

    Function("encrypt") { remoteUserId: String, remoteDeviceId: Int, plaintext: String ->
      translatingSignalErrors {
        envelopeToMap(requireDevice().encrypt(remoteUserId, remoteDeviceId.toUInt(), plaintext))
      }
    }

    Function("decrypt") { remoteUserId: String, remoteDeviceId: Int, envelope: Map<String, Any?> ->
      translatingSignalErrors {
        requireDevice().decrypt(remoteUserId, remoteDeviceId.toUInt(), mapToEnvelope(envelope))
      }
    }

    // --- Sealed sender (Seixo 2.0, packages/signal-native/rust/src/sealed.rs) ---
    Function("sealedEncrypt") { remoteUserId: String, remoteDeviceId: Int, plaintext: String, senderCertificateBase64: String ->
      translatingSignalErrors {
        requireDevice().sealedEncrypt(remoteUserId, remoteDeviceId.toUInt(), plaintext, senderCertificateBase64)
      }
    }

    // receivedAtMs is a JS number; millisecond timestamps fit a Double exactly.
    Function("sealedDecrypt") { sealedBase64: String, trustRootsBase64: List<String>, receivedAtMs: Double ->
      translatingSignalErrors {
        val opened = requireDevice().sealedDecrypt(sealedBase64, trustRootsBase64, receivedAtMs.toLong().toULong())
        mapOf(
          "senderUserId" to opened.senderUserId,
          "senderDeviceId" to opened.senderDeviceId.toInt(),
          "plaintext" to opened.plaintext,
        )
      }
    }

    Function("senderCertificateInfo") { certificateBase64: String ->
      val info = senderCertificateInfo(certificateBase64)
      mapOf(
        "userId" to info.userId,
        "deviceId" to info.deviceId.toInt(),
        "expiresAtMs" to info.expiresAtMs.toLong().toDouble(),
        "serverKeyId" to info.serverKeyId.toLong().toDouble(),
      )
    }
  }

  private fun bundleToMap(b: PreKeyBundleData): Map<String, Any?> = mapOf(
    "registrationId" to b.registrationId.toInt(),
    "deviceId" to b.deviceId.toInt(),
    "identityKeyBase64" to b.identityKeyBase64,
    "oneTimePrekeyId" to b.oneTimePrekeyId.toInt(),
    "oneTimePrekeyPublicBase64" to b.oneTimePrekeyPublicBase64,
    "signedPrekeyId" to b.signedPrekeyId.toInt(),
    "signedPrekeyPublicBase64" to b.signedPrekeyPublicBase64,
    "signedPrekeySignatureBase64" to b.signedPrekeySignatureBase64,
    "kyberPrekeyId" to b.kyberPrekeyId.toInt(),
    "kyberPrekeyPublicBase64" to b.kyberPrekeyPublicBase64,
    "kyberPrekeySignatureBase64" to b.kyberPrekeySignatureBase64,
  )

  private fun mapToBundle(m: Map<String, Any?>): PreKeyBundleData = PreKeyBundleData(
    registrationId = (m["registrationId"] as Number).toInt().toUInt(),
    deviceId = (m["deviceId"] as Number).toInt().toUInt(),
    identityKeyBase64 = m["identityKeyBase64"] as String,
    oneTimePrekeyId = (m["oneTimePrekeyId"] as Number).toInt().toUInt(),
    oneTimePrekeyPublicBase64 = m["oneTimePrekeyPublicBase64"] as String,
    signedPrekeyId = (m["signedPrekeyId"] as Number).toInt().toUInt(),
    signedPrekeyPublicBase64 = m["signedPrekeyPublicBase64"] as String,
    signedPrekeySignatureBase64 = m["signedPrekeySignatureBase64"] as String,
    kyberPrekeyId = (m["kyberPrekeyId"] as Number).toInt().toUInt(),
    kyberPrekeyPublicBase64 = m["kyberPrekeyPublicBase64"] as String,
    kyberPrekeySignatureBase64 = m["kyberPrekeySignatureBase64"] as String,
  )

  private fun oneTimePrekeyToMap(p: OneTimePrekeyPublic): Map<String, Any?> = mapOf(
    "id" to p.id.toInt(),
    "publicKeyBase64" to p.publicKeyBase64,
  )

  private fun envelopeToMap(e: EncryptedEnvelope): Map<String, Any?> = mapOf(
    "messageType" to e.messageType.toInt(),
    "ciphertextBase64" to e.ciphertextBase64,
  )

  private fun mapToEnvelope(m: Map<String, Any?>): EncryptedEnvelope = EncryptedEnvelope(
    messageType = (m["messageType"] as Number).toInt().toUByte(),
    ciphertextBase64 = m["ciphertextBase64"] as String,
  )

  /** Only file:// URIs or absolute paths; anything else is refused, not guessed. */
  private fun attachmentFile(uriOrPath: String): File {
    val path = when {
      uriOrPath.startsWith("file://") -> uriOrPath.removePrefix("file://")
      uriOrPath.startsWith("/") -> uriOrPath
      else -> throw CodedException("ERR_INVALID_FILE_URI", "not a local file: $uriOrPath", null)
    }
    return File(path)
  }

  /** A subdirectory of the cache dir, which the OS may clear and never backs up. */
  private fun attachmentDirectory(name: String): File {
    val cache = requireNotNull(appContext.reactContext?.cacheDir) { "no cache directory" }
    return File(cache, "seixo-attachments/$name").apply { mkdirs() }
  }
}
