import { requireOptionalNativeModule } from 'expo-modules-core';

type VideoInfo = { width: number; height: number; durationMs: number };
type CompressedVideo = VideoInfo & { uri: string };

type VideoPrepModule = {
  inspectVideo(uri: string): Promise<VideoInfo>;
  compressVideo(inputUri: string, outputUri: string, maxSeconds: number): Promise<CompressedVideo>;
  cancelCompression(): void;
  writePoster(videoUri: string, outputUri: string, maxSide: number): Promise<{ width: number; height: number }>;
  addListener(name: 'onProgress', listener: (event: { progress: number }) => void): { remove(): void };
};

/**
 * Optional, like the other local modules: a build made before this one
 * existed has no native side for it, and the app must keep working there --
 * without offering video.
 */
const native = requireOptionalNativeModule<VideoPrepModule>('VideoPrepExpo');

export const videoIsAvailable = native !== null;

function required(): VideoPrepModule {
  if (!native) throw new Error('video is not available in this build');
  return native;
}

/** Width and height as it is watched, rotation applied. */
export function inspectVideo(uri: string): Promise<VideoInfo> {
  return required().inspectVideo(uri);
}

/**
 * Re-encodes to H.264 and AAC in an MP4, at most 1280 by 720 either way up,
 * keeping only the first `maxSeconds`. One at a time.
 */
export async function compressVideo(
  inputUri: string,
  outputUri: string,
  maxSeconds: number,
  /** From 0 to 1. */
  onProgress: (progress: number) => void,
): Promise<CompressedVideo> {
  const module = required();
  const subscription = module.addListener('onProgress', (event) => onProgress(event.progress));
  try {
    return await module.compressVideo(inputUri, outputUri, maxSeconds);
  } finally {
    subscription.remove();
  }
}

/** The compression in course ends with an error whose code is ERR_VIDEO_CANCELLED. */
export function cancelCompression(): void {
  native?.cancelCompression();
}

/** Writes one early frame as a JPEG. */
export function writePoster(videoUri: string, outputUri: string, maxSide: number) {
  return required().writePoster(videoUri, outputUri, maxSide);
}
