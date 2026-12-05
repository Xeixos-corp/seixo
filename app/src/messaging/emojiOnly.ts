/**
 * Messages made only of emoji are drawn large and without a bubble (1.22.0,
 * Bruno 2026-12-05), as the seixo stickers are. Nothing about the message
 * changes: it is how each phone chooses to show it, so older builds simply
 * show it in a bubble.
 *
 * One emoji as people see it can be several code points: a skin tone, a
 * variation selector, people joined by zero-width joiners, a flag made of
 * two regional letters, a keycap. Each of those counts as one.
 */
let EMOJI: RegExp | null | undefined;

function pattern(): RegExp | null {
  if (EMOJI !== undefined) return EMOJI;
  try {
    EMOJI = new RegExp(
      '[\\u{1F1E6}-\\u{1F1FF}]{2}' + // a flag
        '|[#*0-9]\\uFE0F?\\u20E3' + // a keycap
        '|\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier}|[\\u{E0020}-\\u{E007F}])*' +
        '(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})*)*',
      'gu',
    );
  } catch {
    // An engine without Unicode property escapes: every message keeps its bubble.
    EMOJI = null;
  }
  return EMOJI;
}

/** How many emoji the text is made of, if it is nothing else (spaces aside); 0 otherwise. */
export function emojiOnlyCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 40) return 0;
  const re = pattern();
  if (!re) return 0;
  const found = trimmed.match(re);
  if (!found) return 0;
  const rest = trimmed.replace(re, '').replace(/\s+/g, '');
  return rest.length === 0 ? found.length : 0;
}

/** The size to draw them at: one is largest; more than three get a bubble. */
export function jumboEmojiSize(count: number): number | null {
  if (count === 1) return 54;
  if (count === 2) return 44;
  if (count === 3) return 36;
  return null;
}
