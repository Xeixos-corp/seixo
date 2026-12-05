import * as FileSystem from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { base64ToBytes } from '../messaging/jpegMetadata';
import { pickImage } from '../messaging/attachments';
import { inspectPngMetadata, stripPngMetadata } from './pngMetadata';
import { bytesToBase64 } from '../messaging/gifMetadata';

/**
 * Stickers people make themselves (1.22.0, Bruno 2026-12-05), as WhatsApp
 * does: from a photo, or added from a sticker someone sent.
 *
 * Kept only on this phone, in a folder of their own (not the attachments
 * cache, whose janitor deletes any picture no message refers to). Sent like
 * a photo: encrypted, uploaded under its message, gone from the server
 * within a day. The server cannot tell a sticker from a photo.
 */
export type MySticker = { id: string; fileName: string; width: number; height: number };

const DIR = `${FileSystem.documentDirectory}my-stickers/`;
/** The longest side of a sticker, in pixels. */
const SIDE = 512;
export const MAX_MY_STICKERS = 60;

export class StickerMetadataError extends Error {
  constructor(readonly findings: string[]) {
    super(`The sticker still carries data beyond its picture: ${findings.join(', ')}`);
    this.name = 'StickerMetadataError';
  }
}

type State = {
  stickers: MySticker[];
  add: (sticker: MySticker) => void;
  remove: (id: string) => void;
};

export const useMyStickersStore = create<State>()(
  persist(
    (set) => ({
      stickers: [],
      add: (sticker) => set((state) => ({ stickers: [sticker, ...state.stickers].slice(0, MAX_MY_STICKERS) })),
      remove: (id) => set((state) => ({ stickers: state.stickers.filter((s) => s.id !== id) })),
    }),
    { name: 'my-stickers', storage: createJSONStorage(() => AsyncStorage) },
  ),
);

export function myStickerUri(fileName: string): string {
  return DIR + fileName;
}

function randomId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Turns any picture into a sticker: redrawn as a PNG no larger than 512 px
 * (which keeps a transparent background and drops the original's data), then
 * checked chunk by chunk before it is kept. The source is left alone.
 */
export async function makeSticker(sourceUri: string, width: number, height: number): Promise<MySticker> {
  const longest = Math.max(width, height);
  const resize =
    longest > SIDE ? [{ resize: width >= height ? { width: SIDE } : { height: SIDE } }] : [];
  const drawn = await manipulateAsync(sourceUri, resize, { format: SaveFormat.PNG });
  try {
    const raw = await FileSystem.readAsStringAsync(drawn.uri, { encoding: FileSystem.EncodingType.Base64 });
    // Whatever the encoder added beyond the picture is cut out, then the
    // result is checked again: what is kept is only what is known to draw.
    const clean = stripPngMetadata(base64ToBytes(raw));
    const findings = inspectPngMetadata(clean);
    if (findings.length > 0) throw new StickerMetadataError(findings);
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true });
    const sticker: MySticker = { id: randomId(), fileName: `${randomId()}.png`, width: drawn.width, height: drawn.height };
    await FileSystem.writeAsStringAsync(DIR + sticker.fileName, bytesToBase64(clean), {
      encoding: FileSystem.EncodingType.Base64,
    });
    useMyStickersStore.getState().add(sticker);
    return sticker;
  } finally {
    await FileSystem.deleteAsync(drawn.uri, { idempotent: true });
  }
}

/** A sticker from a photo the person chooses in the library. */
export async function createStickerFromLibrary(): Promise<MySticker | 'cancelled'> {
  const picked = await pickImage('library');
  if (picked.kind !== 'picked') return 'cancelled';
  try {
    return await makeSticker(picked.uri, picked.width, picked.height);
  } finally {
    await FileSystem.deleteAsync(picked.uri, { idempotent: true });
  }
}

export async function deleteMySticker(sticker: MySticker): Promise<void> {
  useMyStickersStore.getState().remove(sticker.id);
  await FileSystem.deleteAsync(DIR + sticker.fileName, { idempotent: true });
}

/** Everything made or added here: deleting the account or a panic wipe leaves none behind. */
export async function deleteAllMyStickers(): Promise<void> {
  useMyStickersStore.setState({ stickers: [] });
  await FileSystem.deleteAsync(DIR, { idempotent: true });
}
