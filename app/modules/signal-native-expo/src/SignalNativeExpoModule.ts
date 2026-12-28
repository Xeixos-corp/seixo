import { NativeModule, requireNativeModule } from 'expo';
import type {
  EncryptedEnvelope,
  OneTimePrekeyPublic,
  PreKeyBundleData,
  RotatedPrekeys,
  BackupCredentials,
  SealedAttachmentFile,
  SealedMessage,
  SenderCertificateInfo,
} from './SignalNativeExpo.types';

declare class SignalNativeExpoModule extends NativeModule<{}> {
  createDevice(userId: string, deviceId: number, masterKeyBase64: string): void;
  wipeLocalStore(): void;
  identityPublicKeyBase64(): string;
  generatePrekeyBundle(
    oneTimePrekeyId: number,
    signedPrekeyId: number,
    kyberPrekeyId: number,
  ): PreKeyBundleData;
  generateExtraOneTimePrekeys(ids: number[]): OneTimePrekeyPublic[];
  rotateSignedPrekeys(signedPrekeyId: number, kyberPrekeyId: number): RotatedPrekeys;
  prunePrekeys(keepSignedIds: number[], keepKyberIds: number[]): void;
  safetyNumber(remoteUserId: string, remoteIdentityKeyBase64: string): string;
  forgetPeerIdentity(remoteUserId: string, remoteDeviceId: number): void;
  establishSession(remoteUserId: string, remoteDeviceId: number, bundle: PreKeyBundleData): void;
  encrypt(remoteUserId: string, remoteDeviceId: number, plaintext: string): EncryptedEnvelope;
  decrypt(remoteUserId: string, remoteDeviceId: number, envelope: EncryptedEnvelope): string;

  // --- Sealed sender (Seixo 2.0, packages/signal-native/rust/src/sealed.rs) ---
  // Not present in native builds before 2.0: callers check for the function
  // before using it (see app/src/crypto/sealed.ts).
  sealedEncrypt?(
    remoteUserId: string,
    remoteDeviceId: number,
    plaintext: string,
    senderCertificateBase64: string,
  ): string;
  /** receivedAtMs: when the server accepted it (the inbox row's created_at). */
  sealedDecrypt?(sealedBase64: string, trustRootsBase64: string[], receivedAtMs: number): SealedMessage;
  senderCertificateInfo?(certificateBase64: string): SenderCertificateInfo;

  // --- Recovery backups (packages/signal-native/rust/src/backup.rs) ---
  // Note the shape: the identity's private half never crosses into JS. It is
  // read and sealed inside createRecoveryBackup, so the most dangerous value
  // in the app exists only in native memory.
  createRecoveryBackup(phrase: string, contentsJson: string): string;
  readRecoveryBackup(phrase: string, blob: string): string;
  restoreIdentityFromBackup(
    identityKeyPairBase64: string,
    registrationId: number,
    masterKeyBase64: string,
  ): void;
  generateRecoveryPhrase(): string;
  isValidRecoveryPhrase(phrase: string): boolean;
  deriveBackupCredentials(phrase: string): BackupCredentials;

  // --- Images (packages/signal-native/rust/src/attachment.rs) ---
  // File to file: JavaScript passes paths and receives paths, and never holds
  // the bytes. React Native has no usable Blob, and routing a photo through a
  // base64 string would cost memory and time for nothing.
  sealAttachmentFile(inputUri: string): Promise<SealedAttachmentFile>;
  /** Removes a video's metadata in place, or rejects. Returns its size. */
  cleanVideoFile(uri: string): Promise<number>;
  openAttachmentFile(sealedUri: string, keyBase64: string): Promise<string>;
  /** As openAttachmentFile, for a file: written under its own (sanitised) name. */
  openAttachmentFileNamed(sealedUri: string, keyBase64: string, fileName: string): Promise<string>;
  clearAttachmentFiles(): void;
}

export default requireNativeModule<SignalNativeExpoModule>('SignalNativeExpo');
