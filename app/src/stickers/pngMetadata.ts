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
  // Apple's own chunk, written by iOS's encoder: where the image data is
  // split for faster decoding. Offsets only.
  'iDOT',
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
