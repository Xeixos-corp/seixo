import type { DecryptedMessage, VideoDetails } from '../store/messagesStore';
import type { LinkPreview } from './linkPreview';

/**
 * A message on its way to another conversation (1.21.0, Bruno 2026-12-02).
 *
 * Forwarding is not a copy of the encrypted message: the server could then
 * link the two. The target conversation sends it again as new, through its
 * own ordinary paths and its own encryption, with only a "forwarded" flag
 * inside. Photos and files go from this phone's opened copy, sealed afresh
 * with a new key, so nothing ties the second upload to the first.
 */
export type ForwardItem =
  | { kind: 'text'; text: string; linkPreview?: LinkPreview }
  | { kind: 'sticker'; sticker: string }
  | { kind: 'location'; latitude: number; longitude: number; accuracyMeters?: number }
  | { kind: 'voice'; audioBase64: string; durationMs: number }
  | { kind: 'image'; fileName: string; width: number; height: number; animated?: boolean; sticker?: boolean }
  | { kind: 'file'; fileName: string; name: string; size: number; mimeType?: string; video?: VideoDetails };

/**
 * What can be forwarded from this message, or null. A photo or file that is
 * not on this phone yet (still downloading, or failed) cannot be: there is
 * nothing to send. Nor can notices, or a message not yet sent.
 */
export function forwardItemFor(message: DecryptedMessage): ForwardItem | null {
  if (message.notice || message.isControl || message.id.startsWith('local-')) return null;
  if (message.sticker) return { kind: 'sticker', sticker: message.sticker };
  if (message.location) return { kind: 'location', ...message.location };
  if (message.audioBase64) {
    return { kind: 'voice', audioBase64: message.audioBase64, durationMs: message.audioDurationMs ?? 0 };
  }
  if (message.image) {
    return message.image.fileName
      ? {
          kind: 'image',
          fileName: message.image.fileName,
          width: message.image.width,
          height: message.image.height,
          animated: message.image.animated,
          sticker: message.image.sticker,
        }
      : null;
  }
  if (message.file) {
    return message.file.fileName
      ? {
          kind: 'file',
          fileName: message.file.fileName,
          name: message.file.name,
          size: message.file.size,
          mimeType: message.file.mimeType,
          video: message.file.video,
        }
      : null;
  }
  if (message.plaintext.trim()) return { kind: 'text', text: message.plaintext, linkPreview: message.linkPreview };
  return null;
}
