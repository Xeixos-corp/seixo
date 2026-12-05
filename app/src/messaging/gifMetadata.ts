/**
 * Cleans a GIF before it is sent (1.22.0, GIFs from the gallery).
 *
 * A photo is redrawn as a new JPEG, which is what removes its history
 * (attachments.ts, prepareImage). A GIF cannot be: redrawing it keeps one
 * frame and the animation is lost. So it is rebuilt block by block instead,
 * keeping only what draws it (the screen and colour tables, the frames and
 * their timing, and the loop count) and dropping everything else a GIF can
 * carry: comment blocks, plain-text blocks, and application blocks such as
 * XMP, where an editor may have written who made it, when and where.
 *
 * Anything that does not parse as a GIF is refused rather than passed on.
 */

export class GifFormatError extends Error {
  constructor(reason: string) {
    super(`Not a GIF this app can clean: ${reason}`);
    this.name = 'GifFormatError';
  }
}

/** Application blocks that only say how to loop, and are kept. */
const LOOP_BLOCKS = ['NETSCAPE2.0', 'ANIMEXTS1.0'];

export type CleanGif = { bytes: Uint8Array; width: number; height: number; frames: number };

export function cleanGif(input: Uint8Array): CleanGif {
  // Kept stretches of the input, as [start, end) pairs: copying a large GIF
  // byte by byte into an array would take many times its size in memory.
  const kept: number[] = [];
  let i = 0;
  const need = (n: number) => {
    if (i + n > input.length) throw new GifFormatError('truncated');
  };
  const copy = (n: number) => {
    need(n);
    if (kept.length && kept[kept.length - 1] === i) kept[kept.length - 1] = i + n;
    else kept.push(i, i + n);
    i += n;
  };
  /** Data sub-blocks up to and including the zero-length terminator. */
  const subBlocks = (keep: boolean) => {
    for (;;) {
      need(1);
      const size = input[i];
      if (keep) copy(size + 1);
      else {
        need(size + 1);
        i += size + 1;
      }
      if (size === 0) return;
    }
  };

  need(13);
  const signature = String.fromCharCode(...Array.from(input.subarray(0, 6)));
  if (signature !== 'GIF89a' && signature !== 'GIF87a') throw new GifFormatError('no GIF signature');
  const width = input[6] | (input[7] << 8);
  const height = input[8] | (input[9] << 8);
  if (!width || !height) throw new GifFormatError('no size');
  const packed = input[10];
  copy(13);
  if (packed & 0x80) copy(3 * (1 << ((packed & 0x07) + 1)));

  let frames = 0;
  for (;;) {
    need(1);
    const introducer = input[i];
    if (introducer === 0x3b) {
      copy(1);
      break;
    }
    if (introducer === 0x2c) {
      // An image: its descriptor, its own colour table, then its pixels.
      need(10);
      const imagePacked = input[i + 9];
      copy(10);
      if (imagePacked & 0x80) copy(3 * (1 << ((imagePacked & 0x07) + 1)));
      copy(1); // LZW minimum code size
      subBlocks(true);
      frames++;
      continue;
    }
    if (introducer === 0x21) {
      need(2);
      const label = input[i + 1];
      if (label === 0xf9) {
        // Graphic control: each frame's delay and transparency.
        copy(2);
        subBlocks(true);
        continue;
      }
      if (label === 0xff) {
        need(3);
        const idSize = input[i + 2];
        need(3 + idSize);
        const id = String.fromCharCode(...Array.from(input.subarray(i + 3, i + 3 + idSize)));
        if (LOOP_BLOCKS.includes(id)) {
          copy(3 + idSize);
          subBlocks(true);
        } else {
          i += 3 + idSize;
          subBlocks(false);
        }
        continue;
      }
      // Comment (0xFE), plain text (0x01) and anything unknown: dropped.
      i += 2;
      if (label === 0x01) {
        need(1);
        i += input[i] + 1; // its fixed header block
      }
      subBlocks(false);
      continue;
    }
    throw new GifFormatError(`unexpected block 0x${introducer.toString(16)}`);
  }
  if (frames === 0) throw new GifFormatError('no frames');
  let total = 0;
  for (let k = 0; k < kept.length; k += 2) total += kept[k + 1] - kept[k];
  const bytes = new Uint8Array(total);
  let at = 0;
  for (let k = 0; k < kept.length; k += 2) {
    bytes.set(input.subarray(kept[k], kept[k + 1]), at);
    at += kept[k + 1] - kept[k];
  }
  return { bytes, width, height, frames };
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let result = '';
  for (let k = 0; k < bytes.length; k += 3) {
    const a = bytes[k];
    const b = k + 1 < bytes.length ? bytes[k + 1] : 0;
    const c = k + 2 < bytes.length ? bytes[k + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    result += ALPHABET[(triple >> 18) & 63] + ALPHABET[(triple >> 12) & 63];
    result += k + 1 < bytes.length ? ALPHABET[(triple >> 6) & 63] : '=';
    result += k + 2 < bytes.length ? ALPHABET[triple & 63] : '=';
  }
  return result;
}
