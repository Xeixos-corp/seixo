import * as FileSystem from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { pickImage, type PickResult } from '../messaging/attachments';

/**
 * Sharp when opened large on a phone (Bruno, 2026-12-03: tap to see it big),
 * still small enough to travel inside a message and keep for every contact.
 */
const SIDE = 512;
/** Base64 characters; payload.ts refuses a profile photo above 160 000. */
const MAX_BASE64 = 120_000;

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
export async function pickProfilePhoto(
  source: 'camera' | 'library',
  /** 384 for a group's photo: it goes once per member in one message. */
  side: number = SIDE,
): Promise<ProfilePhotoResult> {
  const picked = await pickImage(source, { square: true });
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
      { resize: { width: side, height: side } },
    ];
    // A busy picture compresses less: each try is lighter until one fits.
    let photoBase64: string | undefined;
    for (const compress of [0.7, 0.55, 0.4]) {
      const result = await manipulateAsync(picked.uri, actions, { compress, format: SaveFormat.JPEG, base64: true });
      await FileSystem.deleteAsync(result.uri, { idempotent: true });
      if (result.base64 && result.base64.length <= MAX_BASE64) {
        photoBase64 = result.base64;
        break;
      }
    }
    await FileSystem.deleteAsync(picked.uri, { idempotent: true }).catch(() => undefined);
    return photoBase64 ? { kind: 'picked', photoBase64 } : { kind: 'failed' };
  } catch {
    return { kind: 'failed' };
  }
}
