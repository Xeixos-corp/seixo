package expo.modules.videoprep

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private const val LONG_SIDE = 1280.0
private const val SHORT_SIDE = 720.0

/** As on iOS: about 17 MB a minute with the sound, under the 25 MB limit. */
private const val VIDEO_BITRATE = 2_200_000

/**
 * The Android side of the video module; see the iOS one for what it is for.
 * Media3's Transformer does the reading, drawing and writing.
 */
@OptIn(UnstableApi::class)
class VideoPrepExpoModule : Module() {
  // Transformer belongs to one thread, and so does everything below.
  private val main = Handler(Looper.getMainLooper())
  private var transformer: Transformer? = null
  private var running: Promise? = null
  private var outputFile: File? = null

  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "No React context" }

  override fun definition() = ModuleDefinition {
    Name("VideoPrepExpo")
    Events("onProgress")

    AsyncFunction("inspectVideo") { uri: String ->
      val info = inspect(localFile(uri))
      mapOf("width" to info.width, "height" to info.height, "durationMs" to info.durationMs)
    }

    AsyncFunction("compressVideo") { inputUri: String, outputUri: String, maxSeconds: Double, promise: Promise ->
      val input = localFile(inputUri)
      val output = localFile(outputUri)
      val info = inspect(input)
      main.post { start(input, output, info, (maxSeconds * 1000).toLong(), promise) }
    }

    Function("cancelCompression") {
      main.post {
        transformer?.cancel()
        end { it.reject(CodedException("ERR_VIDEO_CANCELLED", "cancelled", null)) }
      }
      Unit
    }

    AsyncFunction("writePoster") { videoUri: String, outputUri: String, maxSide: Double ->
      val frame = withRetriever(localFile(videoUri)) { retriever ->
        // A little way in: the very first frame is often black or blurred.
        retriever.getFrameAtTime(300_000) ?: retriever.frameAtTime
      } ?: throw unreadable(null)
      val scale = min(1.0, maxSide / max(frame.width, frame.height))
      val width = max(1, (frame.width * scale).roundToInt())
      val height = max(1, (frame.height * scale).roundToInt())
      val small = Bitmap.createScaledBitmap(frame, width, height, true)
      localFile(outputUri).outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 70, it) }
      mapOf("width" to width, "height" to height)
    }

    OnDestroy {
      main.post {
        transformer?.cancel()
        end { it.reject(CodedException("ERR_VIDEO_CANCELLED", "the app is closing", null)) }
      }
    }
  }

  private fun start(input: File, output: File, info: Info, maxMs: Long, promise: Promise) {
    if (running != null) {
      promise.reject(CodedException("ERR_VIDEO_BUSY", "another video is being prepared", null))
      return
    }
    running = promise
    outputFile = output
    try {
      val scale = min(
        1.0,
        min(LONG_SIDE / max(info.width, info.height), SHORT_SIDE / min(info.width, info.height)),
      )
      // The encoder wants even numbers.
      val width = max(2, (info.width * scale / 2).roundToInt() * 2)
      val height = max(2, (info.height * scale / 2).roundToInt() * 2)
      val durationMs = min(info.durationMs, maxMs)

      val media = MediaItem.Builder()
        .setUri(Uri.fromFile(input))
        .setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setEndPositionMs(durationMs).build())
        .build()
      val drawing = listOf<Effect>(
        Presentation.createForWidthAndHeight(width, height, Presentation.LAYOUT_SCALE_TO_FIT),
      )
      val item = EditedMediaItem.Builder(media).setEffects(Effects(emptyList(), drawing)).build()
      // An HDR video becomes an ordinary one, so it looks the same everywhere.
      val composition = Composition.Builder(EditedMediaItemSequence(item))
        .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
        .build()

      val encoders = DefaultEncoderFactory.Builder(context)
        .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(VIDEO_BITRATE).build())
        .build()
      val job = Transformer.Builder(context)
        .setVideoMimeType(MimeTypes.VIDEO_H264)
        .setAudioMimeType(MimeTypes.AUDIO_AAC)
        .setEncoderFactory(encoders)
        .addListener(object : Transformer.Listener {
          override fun onCompleted(composition: Composition, exportResult: ExportResult) {
            end(keepOutput = true) {
              it.resolve(
                mapOf(
                  "uri" to "file://" + output.absolutePath,
                  "width" to width,
                  "height" to height,
                  "durationMs" to durationMs.toInt(),
                ),
              )
            }
          }

          override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
            end { it.reject(unreadable(exportException)) }
          }
        })
        .build()
      transformer = job
      job.start(composition, output.absolutePath)
      reportProgress(job)
    } catch (error: Exception) {
      end { it.reject(unreadable(error)) }
    }
  }

  private fun reportProgress(job: Transformer) {
    if (transformer !== job) return
    val holder = ProgressHolder()
    if (job.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) {
      sendEvent("onProgress", mapOf("progress" to holder.progress / 100.0))
    }
    main.postDelayed({ reportProgress(job) }, 250)
  }

  /** Answers once, whichever way it ends. A half-written video is not kept. */
  private fun end(keepOutput: Boolean = false, answer: (Promise) -> Unit) {
    val promise = running ?: return
    running = null
    transformer = null
    if (!keepOutput) outputFile?.delete()
    outputFile = null
    answer(promise)
  }

  private class Info(val width: Int, val height: Int, val durationMs: Long)

  private fun inspect(file: File): Info = withRetriever(file) { retriever ->
    fun number(key: Int) = retriever.extractMetadata(key)?.toLongOrNull() ?: 0L
    val width = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH).toInt()
    val height = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT).toInt()
    val sideways = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) % 180L != 0L
    val durationMs = number(MediaMetadataRetriever.METADATA_KEY_DURATION)
    if (width <= 0 || height <= 0 || durationMs <= 0) throw unreadable(null)
    if (sideways) Info(height, width, durationMs) else Info(width, height, durationMs)
  }

  private fun <T> withRetriever(file: File, read: (MediaMetadataRetriever) -> T): T {
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(file.absolutePath)
      return read(retriever)
    } catch (error: RuntimeException) {
      throw unreadable(error)
    } finally {
      retriever.release()
    }
  }

  private fun unreadable(cause: Throwable?) =
    CodedException("ERR_VIDEO_UNREADABLE", "the video could not be read: ${cause?.message ?: "no picture"}", cause)

  /** Only local files; anything else is refused, not guessed. */
  private fun localFile(uriOrPath: String): File = when {
    uriOrPath.startsWith("file:") -> File(requireNotNull(Uri.parse(uriOrPath).path))
    uriOrPath.startsWith("/") -> File(uriOrPath)
    else -> throw CodedException("ERR_INVALID_FILE_URI", "not a local file", null)
  }
}
