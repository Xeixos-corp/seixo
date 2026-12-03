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
// Large pages put their tags late: YouTube's og:title sits past 690 000
// characters (tested 2026-12-03).
const MAX_HTML_CHARS = 2_000_000;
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
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    // Instagram writes accents and emoji in hexadecimal: &#xed; is í.
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

/** content of <meta property|name="key" content="..."> in either attribute order. */
function meta(html: string, key: string): string | undefined {
  const escaped = key.replace(/[.:]/g, '\\$&');
  const patterns = [
    // The value ends at the same quote it opened with, so a title like
    // "Rick's" is not cut at its apostrophe.
    new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]*content=(["'])([\\s\\S]*?)\\1`, 'i'),
    new RegExp(`<meta[^>]+content=(["'])([\\s\\S]*?)\\1[^>]*(?:property|name)=["']${escaped}["']`, 'i'),
  ];
  for (const pattern of patterns) {
    const found = pattern.exec(html);
    if (found?.[2]) return decodeEntities(found[2]);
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
  const target = `${FileSystem.cacheDirectory}link-preview-${Date.now()}.img`;
  try {
    const download = await FileSystem.downloadAsync(imageUrl, target);
    if (download.status !== 200) {
      if (__DEV__) console.warn('[linkPreview] image download', download.status, imageUrl);
      return undefined;
    }
    // Square and tall pictures (Instagram) come out larger than wide ones at
    // the same width, so each step is smaller until one fits.
    for (const [width, compress] of [
      [320, 0.6],
      [260, 0.5],
      [200, 0.45],
    ]) {
      const resized = await manipulateAsync(download.uri, [{ resize: { width } }], {
        compress,
        format: SaveFormat.JPEG,
        base64: true,
      });
      await FileSystem.deleteAsync(resized.uri, { idempotent: true });
      if (resized.base64 && resized.base64.length <= MAX_IMAGE_BASE64) return resized.base64;
      if (__DEV__) console.warn('[linkPreview] image too large', width, resized.base64?.length);
    }
    return undefined;
  } catch (error) {
    if (__DEV__) console.warn('[linkPreview] image failed', imageUrl, error);
    return undefined;
  } finally {
    await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => undefined);
  }
}

/**
 * The address actually fetched for a link. A YouTube Short sent the iPhone to
 * the cookie-consent page while ordinary video links did not (Bruno,
 * 2026-12-03), so a Short is read as the same video's watch page. Only the
 * fetch changes: the preview keeps the link as it was written.
 */
function addressToFetch(url: string): string {
  const short = /^https:\/\/(?:www\.|m\.)?youtube\.com\/shorts\/([A-Za-z0-9_-]{6,20})/i.exec(url);
  return short ? `https://www.youtube.com/watch?v=${short[1]}` : url;
}

/** A consent or cookie wall, which says nothing about the link itself. */
function isConsentPage(finalUrl: string): boolean {
  try {
    return /^consent\./i.test(new URL(finalUrl).hostname);
  } catch {
    return false;
  }
}

/** A preview for this link, or null when the page offers nothing usable. Never throws. */
export async function fetchLinkPreview(url: string): Promise<LinkPreview | null> {
  try {
    const response = await fetchWithTimeout(addressToFetch(url));
    if (isConsentPage(response.url)) {
      if (__DEV__) console.warn('[linkPreview] consent page', url);
      return null;
    }
    if (!response.ok) {
      if (__DEV__) console.warn('[linkPreview] page', response.status, url);
      return null;
    }
    const type = response.headers.get('content-type') ?? '';
    if (!type.includes('text/html')) return null;
    const html = (await response.text()).slice(0, MAX_HTML_CHARS);

    const title =
      meta(html, 'og:title') ??
      meta(html, 'twitter:title') ??
      (/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ? decodeEntities(/<title[^>]*>([^<]*)<\/title>/i.exec(html)![1]) : undefined);
    if (!title) {
      if (__DEV__) console.warn('[linkPreview] no title', url, html.length);
      return null;
    }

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
    if (__DEV__) console.log('[linkPreview]', url, { title, imageUrl, image: imageBase64?.length ?? 0 });
    // A sign-in wall answers with only its own name ("Facebook"): a card
    // saying just that tells the reader nothing the link does not.
    const host = new URL(response.url || url).hostname.replace(/^(www|m)\./, '').split('.')[0];
    if (!imageBase64 && !description && title.trim().toLowerCase() === host.toLowerCase()) return null;

    return {
      url,
      title: title.slice(0, 200),
      description: description?.slice(0, 300),
      site: site?.slice(0, 80),
      imageBase64,
    };
  } catch (error) {
    if (__DEV__) console.warn('[linkPreview] failed', url, error);
    return null;
  }
}
