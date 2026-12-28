import { Platform } from 'react-native';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabaseClient';

/**
 * Public notices, shown as a card at the top of the conversation list
 * (supabase/migrations/0036_announcements.sql).
 *
 * Read with the anon key alone, deliberately not through the supabase client:
 * the client attaches the account's session to every request, and then the
 * hosting log would hold "this account asked for the notices". Asked this way
 * it holds an IP and nothing else, and every phone gets the same answer.
 *
 * Which notices were read is kept on the phone (store/seixoNewsStore.ts) and
 * never sent.
 */
export type Announcement = {
  id: string;
  /** When it was published (starts_at), for the date in the Seixo conversation. */
  startsAt?: string;
  title: string;
  body: string;
  actionLabel?: string;
  actionUrl?: string;
  media?: AnnouncementMedia;
};

/** A picture, a silent looping animation or a video (migration 0056). */
export type AnnouncementMedia = {
  kind: 'image' | 'animation' | 'video';
  url: string;
  /** Shown until a video or animation plays. */
  posterUrl?: string;
  width: number;
  height: number;
  hasSound: boolean;
};

type Row = {
  id: string;
  starts_at: string;
  min_app_version: string | null;
  /** 'ios', 'android', or null for both (migration 0044). */
  platform?: string | null;
  max_app_version?: string | null;
  [key: string]: string | number | boolean | null | undefined;
};

/**
 * Our published pages only, as the table's own constraint insists. The table
 * still takes only the first of these: versions before 2.2 know no other, so
 * a notice meant for them must use it.
 */
const ALLOWED_PREFIXES = ['https://xeixos-corp.github.io/Seixo-Legal/', 'https://seixo.net/'];

/**
 * The public bucket of the notices, on the server that already sent the text.
 * The rows hold only file names, checked here as the table checks them, so a
 * notice can never make every phone load something from somewhere else.
 */
const MEDIA_PREFIX = `${SUPABASE_URL}/storage/v1/object/public/news/`;
const MEDIA_NAME = /^[a-z0-9][a-z0-9._-]{0,99}$/;

function readMedia(row: Row, lang: string): AnnouncementMedia | undefined {
  const kind = row.media_kind;
  if (kind !== 'image' && kind !== 'animation' && kind !== 'video') return undefined;
  const file = row[`media_file_${lang}`];
  const poster = row[`media_poster_${lang}`];
  const { media_width: width, media_height: height } = row;
  if (typeof file !== 'string' || !MEDIA_NAME.test(file)) return undefined;
  if (typeof width !== 'number' || typeof height !== 'number' || width <= 0 || height <= 0) return undefined;
  return {
    kind,
    url: MEDIA_PREFIX + file,
    posterUrl: typeof poster === 'string' && MEDIA_NAME.test(poster) ? MEDIA_PREFIX + poster : undefined,
    width,
    height,
    hasSound: row.media_has_sound === true,
  };
}

/** "1.16.0" against "1.15.2": negative, zero or positive, numerically. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Every notice for this language, platform and app version, oldest first:
 * the messages of the official Seixo conversation (SeixoNewsScreen).
 *
 * The server's list is the whole truth. Nothing here is kept beyond the last
 * answer, so a notice deleted, ended or corrected on the server is gone or
 * corrected in everyone's conversation on the next read, without a new build
 * (Bruno, 2026-12-01). What each phone has read stays on the phone
 * (store/seixoNewsStore.ts) and is never sent. Null on failure, so the caller
 * keeps what it had rather than showing an empty conversation.
 */
export async function fetchAnnouncementFeed(language: string, appVersion: string): Promise<Announcement[] | null> {
  try {
    const lang = language === 'pt' || language === 'es' ? language : 'en';
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/announcements?select=*&order=starts_at.asc&limit=100`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          'Cache-Control': 'no-store',
        },
      },
    );
    if (!response.ok) return null;
    const rows = (await response.json()) as Row[];
    const feed: Announcement[] = [];
    for (const row of rows) {
      if (row.min_app_version && compareVersions(appVersion, row.min_app_version) < 0) continue;
      if (row.platform && row.platform !== Platform.OS) continue;
      if (row.max_app_version && compareVersions(appVersion, row.max_app_version) > 0) continue;
      const text = (column: string) => {
        const value = row[`${column}_${lang}`];
        return typeof value === 'string' && value ? value : undefined;
      };
      const title = text('title');
      const body = text('body');
      if (!title || !body) continue;
      const url = text('action_url');
      const label = text('action_label');
      const media = readMedia(row, lang);
      // The button to a page with the same video is for apps that cannot show
      // it here; beside the video itself it would only be a second copy.
      const safeUrl = url && ALLOWED_PREFIXES.some((prefix) => url.startsWith(prefix)) && media?.kind !== 'video' ? url : undefined;
      feed.push({
        id: row.id,
        startsAt: row.starts_at,
        title,
        body,
        actionLabel: safeUrl ? label : undefined,
        actionUrl: safeUrl,
        media,
      });
    }
    return feed;
  } catch {
    return null;
  }
}
