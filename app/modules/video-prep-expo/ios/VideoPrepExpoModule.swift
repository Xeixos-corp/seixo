import AVFoundation
import ExpoModulesCore
import UIKit

/// Makes a video small enough to send, on the phone.
///
/// A reader and a writer rather than AVAssetExportSession: its 720p preset
/// chooses its own bitrate, which can put a minute well past what Seixo
/// sends, and its only control over size is to stop early.
///
/// It is also the first half of taking out the video's history. Only the
/// decoded picture and sound cross from one file to the other, so the
/// location, the phone's model and any extra tracks are left behind. The
/// second half checks that (packages/signal-native/rust/src/video.rs).
public class VideoPrepExpoModule: Module {
  private let lock = NSLock()
  private var current: VideoCompression?

  public func definition() -> ModuleDefinition {
    Name("VideoPrepExpo")
    Events("onProgress")

    AsyncFunction("inspectVideo") { (uri: String) -> [String: Any] in
      let asset = AVURLAsset(url: try Self.fileURL(uri))
      guard let track = asset.tracks(withMediaType: .video).first else { throw VideoUnreadableException() }
      let shown = VideoCompression.displayedRect(track)
      // A damaged file can answer "unknown", which is not a number.
      guard asset.duration.isNumeric else { throw VideoUnreadableException() }
      return [
        "width": Int(shown.width.rounded()),
        "height": Int(shown.height.rounded()),
        "durationMs": Int((asset.duration.seconds * 1000).rounded()),
      ]
    }

    AsyncFunction("compressVideo") { (inputUri: String, outputUri: String, maxSeconds: Double, promise: Promise) in
      do {
        let job = VideoCompression(
          input: try Self.fileURL(inputUri),
          output: try Self.fileURL(outputUri),
          maxSeconds: maxSeconds
        )
        self.lock.lock()
        let busy = self.current != nil
        if !busy { self.current = job }
        self.lock.unlock()
        if busy { throw VideoBusyException() }

        job.start(
          onProgress: { [weak self] progress in self?.sendEvent("onProgress", ["progress": progress]) },
          onEnd: { [weak self] result in
            self?.lock.lock()
            self?.current = nil
            self?.lock.unlock()
            switch result {
            case .success(let video): promise.resolve(video)
            case .failure(let error): promise.reject(error)
            }
          }
        )
      } catch {
        promise.reject(error)
      }
    }

    Function("cancelCompression") {
      self.lock.lock()
      let job = self.current
      self.lock.unlock()
      job?.cancel()
    }

    AsyncFunction("writePoster") { (videoUri: String, outputUri: String, maxSide: Double) -> [String: Any] in
      let asset = AVURLAsset(url: try Self.fileURL(videoUri))
      let generator = AVAssetImageGenerator(asset: asset)
      generator.appliesPreferredTrackTransform = true
      generator.maximumSize = CGSize(width: maxSide, height: maxSide)
      // A little way in: the very first frame is often black or blurred.
      let at = CMTime(seconds: asset.duration.isNumeric ? min(0.3, asset.duration.seconds / 2) : 0, preferredTimescale: 600)
      let frame = UIImage(cgImage: try generator.copyCGImage(at: at, actualTime: nil))
      guard let jpeg = frame.jpegData(compressionQuality: 0.7) else { throw VideoUnreadableException() }
      // Readable only with the phone unlocked, like the video itself.
      try jpeg.write(to: try Self.fileURL(outputUri), options: [.atomic, .completeFileProtection])
      return ["width": Int(frame.size.width), "height": Int(frame.size.height)]
    }
  }

  /// Only local files; anything else is refused, not guessed.
  private static func fileURL(_ uriOrPath: String) throws -> URL {
    if uriOrPath.hasPrefix("/") { return URL(fileURLWithPath: uriOrPath) }
    guard let url = URL(string: uriOrPath), url.isFileURL else { throw VideoUnreadableException() }
    return url
  }
}

/// Carries one track across. Everything about it happens on its own queue.
private final class Pump {
  let queue: DispatchQueue
  let input: AVAssetWriterInput
  let source: AVAssetReaderOutput
  private let group: DispatchGroup
  private(set) var done = false

  init(index: Int, input: AVAssetWriterInput, source: AVAssetReaderOutput, group: DispatchGroup) {
    self.queue = DispatchQueue(label: "app.seixo.video.pump\(index)")
    self.input = input
    self.source = source
    self.group = group
    group.enter()
  }

  /// Once: a group left out of balance is itself a crash.
  func end() {
    if done { return }
    done = true
    group.leave()
  }
}

private final class VideoCompression {
  private static let longSide: CGFloat = 1280
  private static let shortSide: CGFloat = 720
  /// With the sound, about 17 MB a minute: under the 25 MB limit with room
  /// for an encoder that overshoots.
  private static let videoBitrate = 2_200_000
  private static let audioBitrate = 96_000
  private static let framesPerSecond: Float = 30

  private let input: URL
  private let output: URL
  private let maxSeconds: Double
  private let state = DispatchQueue(label: "app.seixo.video.state")
  private var reader: AVAssetReader?
  private var writer: AVAssetWriter?
  private var ended = false
  private var cancelled = false
  /// The writer is closing the file; from here on it is left to finish.
  private var closing = false
  private var pumps: [Pump] = []
  private let stopLock = NSLock()
  private var stopFlag = false
  private var onEnd: ((Result<[String: Any], Error>) -> Void)?

  init(input: URL, output: URL, maxSeconds: Double) {
    self.input = input
    self.output = output
    self.maxSeconds = maxSeconds
  }

  /// Where the picture lands once the phone's rotation is applied.
  static func displayedRect(_ track: AVAssetTrack) -> CGRect {
    CGRect(origin: .zero, size: track.naturalSize).applying(track.preferredTransform).standardized
  }

  /// Read by the pumps before every sample.
  private var stopped: Bool {
    stopLock.lock()
    defer { stopLock.unlock() }
    return stopFlag
  }

  func cancel() {
    state.async {
      self.cancelled = true
      // Too late to interrupt: finishWriting's own answer discards the file.
      if self.closing { return }
      self.finish(.failure(VideoCancelledException()))
    }
  }

  func start(onProgress: @escaping (Double) -> Void, onEnd: @escaping (Result<[String: Any], Error>) -> Void) {
    state.async {
      self.onEnd = onEnd
      if self.cancelled { return self.finish(.failure(VideoCancelledException())) }
      do {
        try self.run(onProgress: onProgress)
      } catch {
        self.finish(.failure(error))
      }
    }
  }

  /// Always on `state`. Answers once, whichever way it ends.
  ///
  /// On failure the pumps are stopped first, and the reader and writer are
  /// torn down only when no pump is running. AVFoundation forbids cancelling
  /// either of them while a sample is being read or appended, and enforces it
  /// with an exception that closes the app: pressing Cancel did exactly that
  /// on the first build. Ending each pump on its own queue is the wait;
  /// whatever runs there afterwards finds it done and touches nothing.
  private func finish(_ result: Result<[String: Any], Error>) {
    guard !ended, let onEnd = onEnd else { return }
    ended = true
    guard case .failure = result else { return onEnd(result) }

    stopLock.lock()
    stopFlag = true
    stopLock.unlock()
    let idle = DispatchGroup()
    for pump in pumps { pump.queue.async(group: idle) { pump.end() } }
    idle.notify(queue: state) {
      if self.reader?.status == .reading { self.reader?.cancelReading() }
      if self.writer?.status == .writing && !self.closing { self.writer?.cancelWriting() }
      try? FileManager.default.removeItem(at: self.output)
      onEnd(result)
    }
  }

  private func run(onProgress: @escaping (Double) -> Void) throws {
    let asset = AVURLAsset(url: input, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
    guard let track = asset.tracks(withMediaType: .video).first else { throw VideoUnreadableException() }

    let shown = Self.displayedRect(track)
    let longest = max(shown.width, shown.height)
    let shortest = min(shown.width, shown.height)
    guard shortest > 0, asset.duration.isNumeric, asset.duration.seconds > 0 else { throw VideoUnreadableException() }
    let scale = min(1, Self.longSide / longest, Self.shortSide / shortest)
    // The encoder wants even numbers.
    let size = CGSize(
      width: max(2, (shown.width * scale / 2).rounded() * 2),
      height: max(2, (shown.height * scale / 2).rounded() * 2)
    )
    let duration = CMTimeMinimum(asset.duration, CMTime(seconds: maxSeconds, preferredTimescale: 600))

    // The rotation is drawn into the picture, and an HDR video becomes an
    // ordinary one, so it looks the same on every phone.
    let layer = AVMutableVideoCompositionLayerInstruction(assetTrack: track)
    layer.setTransform(
      track.preferredTransform
        .concatenating(CGAffineTransform(translationX: -shown.minX, y: -shown.minY))
        .concatenating(CGAffineTransform(scaleX: size.width / shown.width, y: size.height / shown.height)),
      at: .zero
    )
    let instruction = AVMutableVideoCompositionInstruction()
    instruction.timeRange = CMTimeRange(start: .zero, duration: asset.duration)
    instruction.layerInstructions = [layer]
    let drawing = AVMutableVideoComposition()
    drawing.instructions = [instruction]
    drawing.renderSize = size
    let rate = track.nominalFrameRate > 0 ? min(track.nominalFrameRate, Self.framesPerSecond) : Self.framesPerSecond
    drawing.frameDuration = CMTime(value: 1000, timescale: CMTimeScale((rate * 1000).rounded()))
    drawing.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2
    drawing.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2
    drawing.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2

    let reader = try AVAssetReader(asset: asset)
    reader.timeRange = CMTimeRange(start: .zero, duration: duration)
    let pictures = AVAssetReaderVideoCompositionOutput(
      videoTracks: [track],
      videoSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange]
    )
    pictures.videoComposition = drawing
    pictures.alwaysCopiesSampleData = false
    guard reader.canAdd(pictures) else { throw VideoUnreadableException() }
    reader.add(pictures)

    try? FileManager.default.removeItem(at: output)
    let writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
    writer.shouldOptimizeForNetworkUse = true
    let pictureInput = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: Int(size.width),
      AVVideoHeightKey: Int(size.height),
      AVVideoColorPropertiesKey: [
        AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
        AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
      ],
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: Self.videoBitrate,
        AVVideoMaxKeyFrameIntervalDurationKey: 2,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
      ],
    ])
    pictureInput.expectsMediaDataInRealTime = false
    guard writer.canAdd(pictureInput) else { throw VideoUnreadableException() }
    writer.add(pictureInput)
    var tracks: [(AVAssetWriterInput, AVAssetReaderOutput)] = [(pictureInput, pictures)]

    // Only the first sound track: newer phones add a second one, for
    // surround, that not every decoder can read.
    if let sound = asset.tracks(withMediaType: .audio).first {
      let sounds = AVAssetReaderTrackOutput(track: sound, outputSettings: [
        AVFormatIDKey: kAudioFormatLinearPCM,
        AVSampleRateKey: 44_100,
        AVNumberOfChannelsKey: 2,
        AVLinearPCMBitDepthKey: 16,
        AVLinearPCMIsFloatKey: false,
        AVLinearPCMIsBigEndianKey: false,
        AVLinearPCMIsNonInterleaved: false,
      ])
      let soundInput = AVAssetWriterInput(mediaType: .audio, outputSettings: [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVSampleRateKey: 44_100,
        AVNumberOfChannelsKey: 2,
        AVEncoderBitRateKey: Self.audioBitrate,
      ])
      soundInput.expectsMediaDataInRealTime = false
      if reader.canAdd(sounds) && writer.canAdd(soundInput) {
        reader.add(sounds)
        writer.add(soundInput)
        tracks.append((soundInput, sounds))
      }
    }

    self.reader = reader
    self.writer = writer
    guard reader.startReading() else { throw reader.error ?? VideoUnreadableException() }
    guard writer.startWriting() else { throw writer.error ?? VideoUnreadableException() }
    writer.startSession(atSourceTime: .zero)

    let group = DispatchGroup()
    pumps = tracks.enumerated().map { Pump(index: $0.offset, input: $0.element.0, source: $0.element.1, group: group) }
    for (index, pump) in pumps.enumerated() {
      var reported = 0.0
      pump.input.requestMediaDataWhenReady(on: pump.queue) { [weak self, weak pump] in
        guard let self = self, let pump = pump else { return }
        while !pump.done && !self.stopped && pump.input.isReadyForMoreMediaData {
          // Nil at the end, and also when reading failed.
          guard let sample = pump.source.copyNextSampleBuffer() else {
            // Throws, and closes the app, on a writer that has failed.
            if writer.status == .writing { pump.input.markAsFinished() }
            pump.end()
            return
          }
          if !pump.input.append(sample) {
            // The other pump may never be called again once writing fails,
            // so this answers at once instead of waiting for both.
            let error = writer.error ?? VideoUnreadableException()
            self.state.async { self.finish(.failure(error)) }
            pump.end()
            return
          }
          if index == 0 {
            let progress = min(1, CMSampleBufferGetPresentationTimeStamp(sample).seconds / duration.seconds)
            if progress - reported >= 0.01 {
              reported = progress
              onProgress(progress)
            }
          }
        }
      }
    }

    group.notify(queue: state) {
      if self.ended { return }
      guard reader.status == .completed else {
        return self.finish(.failure(reader.error ?? VideoUnreadableException()))
      }
      // The phone was locked or the app left meanwhile: closing a failed
      // writer throws too.
      guard writer.status == .writing else {
        return self.finish(.failure(writer.error ?? VideoUnreadableException()))
      }
      self.closing = true
      writer.finishWriting {
        self.state.async {
          if self.cancelled { return self.finish(.failure(VideoCancelledException())) }
          guard writer.status == .completed else {
            return self.finish(.failure(writer.error ?? VideoUnreadableException()))
          }
          self.finish(.success([
            "uri": self.output.absoluteString,
            "width": Int(size.width),
            "height": Int(size.height),
            "durationMs": Int((duration.seconds * 1000).rounded()),
          ]))
        }
      }
    }
  }
}

private class VideoUnreadableException: Exception {
  override var code: String { "ERR_VIDEO_UNREADABLE" }
  override var reason: String { "the video could not be read" }
}

private class VideoBusyException: Exception {
  override var code: String { "ERR_VIDEO_BUSY" }
  override var reason: String { "another video is being prepared" }
}

private class VideoCancelledException: Exception {
  override var code: String { "ERR_VIDEO_CANCELLED" }
  override var reason: String { "cancelled" }
}
