import * as FileSystem from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { pickImage, type PickResult } from '../messaging/attachments';

/** Small enough to travel inside a message and to keep for every contact. */
const SIDE = 256;

export type ProfilePhotoResult =
  | { kind: 'picked'; photoBase64: string }
  | Exclude<PickResult, { kind: 'picked' }>
  | { kind: 'failed' };

/**
 * A profile photo, from the camera or the library, cropped square by the
 * system's own editor and shown round. Re-encoded here at 256 px: that also
 * drops everything the original carried besides its pixels (place, camera,
 * time), the same rule as photos sent in a conversation.
 */
export async function pickProfilePhoto(source: 'camera' | 'library'): Promise<ProfilePhotoResult> {
  const picked = await pickImage(source, true);
  if (picked.kind !== 'picked') return picked;
  try {
    const side = Math.min(picked.width, picked.height);
    const actions = [
      // In case the editor was skipped (Android may): the middle square.
      ...(picked.width !== picked.height
        ? [
            {
              crop: {
                originX: Math.floor((picked.width - side) / 2),
                originY: Math.floor((picked.height - side) / 2),
                width: side,
                height: side,
              },
            },
          ]
        : []),
      { resize: { width: SIDE, height: SIDE } },
    ];
    const result = await manipulateAsync(picked.uri, actions, { compress: 0.7, format: SaveFormat.JPEG, base64: true });
    await FileSystem.deleteAsync(result.uri, { idempotent: true });
    await FileSystem.deleteAsync(picked.uri, { idempotent: true }).catch(() => undefined);
    return result.base64 ? { kind: 'picked', photoBase64: result.base64 } : { kind: 'failed' };
  } catch {
    return { kind: 'failed' };
  }
}
