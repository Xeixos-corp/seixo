import { requireOptionalNativeModule } from 'expo-modules-core';

type FileViewerModule = {
  viewFile(uri: string, closeOnLeave: boolean): Promise<boolean>;
  closeFile(): Promise<void>;
};

/** Optional, like the other local modules: older builds have no native side. */
const native = requireOptionalNativeModule<FileViewerModule>('FileViewerExpo');

/**
 * Shows a local file. False when this phone, or this build, cannot, and the
 * share sheet is the way left. `closeOnLeave` closes it when the app goes to
 * the background (iPhone only; on Android it opens in another app).
 */
export async function viewFile(uri: string, closeOnLeave: boolean): Promise<boolean> {
  return (await native?.viewFile(uri, closeOnLeave)) ?? false;
}

export function closeFile(): void {
  native?.closeFile().catch(() => {});
}
