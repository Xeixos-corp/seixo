package expo.modules.fileviewer

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * Android has no viewer of its own to put inside an app, so the file is handed
 * to whichever app the person uses for its kind: read only, that one file.
 */
class FileViewerExpoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FileViewerExpo")

    // False when no app can show it; the caller then offers the share sheet.
    AsyncFunction("viewFile") { uri: String, _: Boolean ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      val path = Uri.parse(uri).takeIf { it.scheme == "file" }?.path ?: return@AsyncFunction false
      val file = File(path)
      // From the name, never from what the sender's phone said it was.
      val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase())
        ?: return@AsyncFunction false
      // expo-file-system's provider, which already covers the app's cache.
      val shared = FileProvider.getUriForFile(activity, activity.packageName + ".FileSystemFileProvider", file)
      val intent = Intent(Intent.ACTION_VIEW)
        .setDataAndType(shared, type)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      try {
        activity.startActivity(intent)
        true
      } catch (_: ActivityNotFoundException) {
        false
      }
    }.runOnQueue(Queues.MAIN)

    // The file is open in another app, which is not ours to close.
    AsyncFunction("closeFile") { }
  }
}
