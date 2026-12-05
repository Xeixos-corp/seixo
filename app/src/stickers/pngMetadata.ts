/**
 * What a PNG made for a sticker may carry (1.22.0).
 *
 * A sticker is a PNG so that its transparent background survives; a photo is
 * a JPEG, checked by jpegMetadata.ts. A PNG is a list of chunks, and the ones
 * that draw the picture are a short, known list. Text chunks (tEXt, zTXt,
 * iTXt), an EXIF chunk (eXIf) and a timestamp (tIME) can say who, where or
 * when, so anything outside the list below is refused, including chunks this
 * code has never heard of: a sticker that fails to save is a nuisance, one
 * that carries a place is not recoverable.
 */
const ALLOWED = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'sRGB',
  'gAMA',
  'cHRM',
  'iCCP',
  'pHYs',
  'sBIT',
  'bKGD',
  // Not iDOT: Apple's chunk holds byte offsets into the image data, which
  // removing other chunks could make wrong. It is optional, so it goes too.
]);

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The chunks a PNG has that are not allowed, or ['not a PNG']. Empty means clean. */
export function inspectPngMetadata(bytes: Uint8Array): string[] {
  if (bytes.length < 8 || SIGNATURE.some((b, k) => bytes[k] !== b)) return ['not a PNG'];
  const findings: string[] = [];
  let i = 8;
  while (i + 8 <= bytes.length) {
    const length = ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
    const type = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
    if (!ALLOWED.has(type)) findings.push(type);
    if (type === 'IEND') return findings;
    i += 12 + length;
  }
  findings.push('truncated');
  return findings;
}

/**
 * The same PNG with every chunk outside the list removed. iOS's own encoder
 * writes an eXIf chunk into every PNG it makes, even from bare pixels
 * (orientation and colour space, seen 2026-12-05), so refusing it refused
 * every sticker: like a JPEG's EXIF, it is dropped instead. Each chunk keeps
 * its own checksum, so removing whole chunks leaves the rest valid. A
 * critical chunk this code does not know (an upper-case first letter) means
 * a PNG it cannot vouch for, and is refused.
 */
export function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8 || SIGNATURE.some((b, k) => bytes[k] !== b)) throw new Error('not a PNG');
  const kept: Array<[number, number]> = [[0, 8]];
  let i = 8;
  while (i + 12 <= bytes.length) {
    const length = ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
    const type = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
    const end = i + 12 + length;
    if (end > bytes.length) throw new Error('truncated PNG');
    if (ALLOWED.has(type)) kept.push([i, end]);
    else if (type.charCodeAt(0) < 97) throw new Error(`unknown critical chunk ${type}`);
    if (type === 'IEND') {
      let total = 0;
      for (const [a, b] of kept) total += b - a;
      const out = new Uint8Array(total);
      let at = 0;
      for (const [a, b] of kept) {
        out.set(bytes.subarray(a, b), at);
        at += b - a;
      }
      return out;
    }
    i = end;
  }
  throw new Error('truncated PNG');
}
