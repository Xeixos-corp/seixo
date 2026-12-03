import * as FileSystem from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

/**
 * Link previews, made by the SENDER's phone only (Bruno, 2026-12-03).
 *
 * Someone has to fetch the page to make a preview, and whoever does is seen
 * by the site. The recipient must never be the one: a link would then tell
 * its owner whether, when and from where the message was read, before the
 * person chose to open anything. The server must not be either: it would
 * learn the links people share. So the phone that is sending fetches the page,
 * as if its owner had opened the link (which they usually just did), and the
 * preview travels inside the encrypted message. The recipient fetches nothing.
 *
 * Fetched only while previews are on in Settings, only for https, and the
 * sender can remove the card before sending.
 */
export type LinkPreview = {
  url: string;
  title: string;
  description?: string;
  site?: string;
  /** A small JPEG, base64, made on the sender's phone. */
  imageBase64?: string;
};

const URL_PATTERN = /https:\/\/[^\s<>"']+/i;
const FETCH_TIMEOUT_MS = 7000;
const MAX_HTML_CHARS = 400_000;
/** Small enough to ride inside the message comfortably. */
const MAX_IMAGE_BASE64 = 60_000;

/** The first https link in a text, without trailing punctuation. */
export function findFirstLink(text: string): string | null {
  const match = URL_PATTERN.exec(text);
  if (!match) return null;
  return match[0].replace(/[).,;:!?\]]+$/, '');
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
}

/** content of <meta property|name="key" content="..."> in either attribute order. */
function meta(html: string, key: string): string | undefined {
  const escaped = key.replace(/[.:]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]*content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${escaped}["']`, 'i'),
  ];
  for (const pattern of patterns) {
    const found = pattern.exec(html);
    if (found?.[1]) return decodeEntities(found[1]);
  }
  return undefined;
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        // An ordinary mobile browser, so sites answer with their normal page.
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function smallImage(imageUrl: string): Promise<string | undefined> {
  const target = `${FileSystem.cacheDirectory}link-preview-${Date.now()}`;
  try {
    const download = await FileSystem.downloadAsync(imageUrl, target);
    if (download.status !== 200) return undefined;
    const resized = await manipulateAsync(download.uri, [{ resize: { width: 320 } }], {
      compress: 0.6,
      format: SaveFormat.JPEG,
      base64: true,
    });
    await FileSystem.deleteAsync(resized.uri, { idempotent: true });
    if (!resized.base64 || resized.base64.length > MAX_IMAGE_BASE64) return undefined;
    return resized.base64;
  } catch {
    return undefined;
  } finally {
    await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => undefined);
  }
}

/** A preview for this link, or null when the page offers nothing usable. Never throws. */
export async function fetchLinkPreview(url: string): Promise<LinkPreview | null> {
  try {
    const response = await fetchWithTimeout(url);
    if (!response.ok) return null;
    const type = response.headers.get('content-type') ?? '';
    if (!type.includes('text/html')) return null;
    const html = (await response.text()).slice(0, MAX_HTML_CHARS);

    const title =
      meta(html, 'og:title') ??
      meta(html, 'twitter:title') ??
      (/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ? decodeEntities(/<title[^>]*>([^<]*)<\/title>/i.exec(html)![1]) : undefined);
    if (!title) return null;

    const description = meta(html, 'og:description') ?? meta(html, 'description');
    const site = meta(html, 'og:site_name') ?? new URL(response.url || url).hostname.replace(/^www\./, '');
    let imageUrl = meta(html, 'og:image') ?? meta(html, 'twitter:image');
    if (imageUrl) {
      try {
        imageUrl = new URL(imageUrl, response.url || url).toString();
      } catch {
        imageUrl = undefined;
      }
    }
    const imageBase64 = imageUrl?.startsWith('https://') ? await smallImage(imageUrl) : undefined;

    return {
      url,
      title: title.slice(0, 200),
      description: description?.slice(0, 300),
      site: site?.slice(0, 80),
      imageBase64,
    };
  } catch {
    return null;
  }
}
