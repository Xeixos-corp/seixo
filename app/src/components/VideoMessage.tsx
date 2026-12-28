import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { claimPlayback, releasePlayback } from '../audio/playbackRegistry';
import { useCallStore } from '../calls/callManager';
import { fetchFileInBackground, imageUri, posterFor } from '../messaging/attachments';
import type { StoredFile, VideoDetails } from '../store/messagesStore';
import { useTransferStore } from '../store/transferStore';
import { formatDuration } from './VoiceMessage';

/** As for a photo (ImageMessage.tsx). */
const MAX_WIDTH = 240;
const MAX_HEIGHT = 320;
/** Room for the button and the words, however narrow the video. */
const MIN_SIDE = 120;

type Props = {
  channelId: string;
  messageId: string;
  file: StoredFile;
  video: VideoDetails;
  /** Blurred until it is opened once. The same rule, and reason, as for photos. */
  concealed?: boolean;
  onLongPress: () => void;
};

/**
 * One video in a conversation: a frame of it with a play button, and the
 * video itself filling the screen once tapped. Underneath it is a file
 * (messaging/payload.ts, EncodedFile.v), so sending, fetching and deleting it
 * are a file's.
 */
export function VideoMessage({ channelId, messageId, file, video, concealed, onLongPress }: Props) {
  const { t } = useTranslation();
  const inCall = useCallStore((state) => state.phase !== 'idle');
  const progress = useTransferStore((state) => state.progress[messageId]);
  const [viewing, setViewing] = useState(false);
  const [revealed, setRevealed] = useState(!concealed);
  const [poster, setPoster] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);

  // Still owed and now on screen: make sure something is fetching it. Usually
  // ingest already is, and then this does nothing.
  const pending = Boolean(file.keyBase64) && !file.fileName && file.state !== 'unavailable';
  useEffect(() => {
    if (pending && file.keyBase64) {
      fetchFileInBackground(channelId, messageId, file.keyBase64, file.name, file.objectName);
    }
  }, [pending, channelId, messageId, file.keyBase64, file.name, file.objectName]);

  useEffect(() => {
    if (!file.fileName) return;
    let alive = true;
    posterFor(file.fileName)
      .then((uri) => {
        if (alive) setPoster(uri);
      })
      // The blurred preview stays, and the video can still be played.
      .catch((error) => console.warn('[VideoMessage] no poster', error));
    return () => {
      alive = false;
    };
  }, [file.fileName]);

  // The player takes the phone's sound for itself, muted or not, which would
  // take the microphone from a call (see NewsMedia.tsx).
  useEffect(() => {
    if (inCall) setViewing(false);
  }, [inCall]);

  const scale = Math.min(1, MAX_WIDTH / video.width, MAX_HEIGHT / video.height);
  const size = {
    width: Math.max(MIN_SIDE, Math.round(video.width * scale)),
    height: Math.max(MIN_SIDE, Math.round(video.height * scale)),
  };

  const unavailable = file.state === 'unavailable' || broken;
  const ready = Boolean(file.fileName) && !broken;
  const status =
    file.state === 'uploading'
      ? progress === undefined
        ? t('conversation.imageSending')
        : t('conversation.videoSendingPercent', { percent: Math.round(progress * 100) })
      : file.state === 'failed'
        ? t('conversation.videoNotSent')
        : unavailable
          ? t('conversation.videoUnavailable')
          : null;
  const waiting = file.state === 'uploading' || (!ready && !unavailable && file.state !== 'failed');
  const preview = video.previewBase64 ? `data:image/jpeg;base64,${video.previewBase64}` : null;
  const picture = poster ?? preview;

  return (
    <>
      <Pressable
        onPress={() => {
          if (!ready || inCall) return;
          setRevealed(true);
          setViewing(true);
        }}
        onLongPress={onLongPress}
        delayLongPress={350}
        accessibilityRole="button"
        accessibilityLabel={`${t('conversation.videoPlay')}, ${formatDuration(video.durationMs)}`}
      >
        <View style={[styles.frame, size]}>
          {picture ? (
            <Image
              source={{ uri: picture }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
              blurRadius={!poster ? 12 : revealed ? 0 : 30}
              accessibilityIgnoresInvertColors
            />
          ) : null}
          {waiting || status ? (
            <View style={styles.overlay}>
              {waiting ? <ActivityIndicator color="#FFFFFF" /> : null}
              {status ? <Text style={styles.status}>{status}</Text> : null}
            </View>
          ) : (
            <View style={styles.playDisc}>
              <View style={styles.playTriangle} />
            </View>
          )}
          <Text style={styles.duration}>{formatDuration(video.durationMs)}</Text>
        </View>
      </Pressable>

      {ready && viewing ? (
        <FullScreenVideo
          uri={imageUri(file.fileName as string)}
          onClose={() => setViewing(false)}
          onFailed={() => {
            setViewing(false);
            setBroken(true);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Offers no way to save or share, like a photo's viewer: that would put the
 * video beyond its own timer with one tap.
 */
function FullScreenVideo({ uri, onClose, onFailed }: { uri: string; onClose: () => void; onFailed: () => void }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const player = useVideoPlayer(uri, (created) => {
    created.loop = false;
    created.staysActiveInBackground = false;
    created.showNowPlayingNotification = false;
  });

  useEffect(() => {
    player.play();
  }, [player]);

  useEffect(() => {
    const subscription = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') onFailed();
    });
    return () => subscription.remove();
    // onFailed only sets state; a new one each render changes nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);

  // A video and a voice message do not talk over each other.
  useEffect(() => {
    const stop = () => {
      try {
        player.pause();
      } catch {
        // Already released with its view; nothing left to silence.
      }
    };
    claimPlayback(stop);
    return () => releasePlayback(stop);
  }, [player]);

  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={[styles.viewer, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.viewerBar}>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
            <Text style={styles.close}>{t('conversation.imageClose')}</Text>
          </Pressable>
        </View>
        <VideoView
          player={player}
          style={styles.viewerVideo}
          contentFit="contain"
          nativeControls
          allowsFullscreen={false}
          allowsPictureInPicture={false}
          allowsVideoFrameAnalysis={false}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#3A3A37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  status: { color: '#FFFFFF', fontSize: 13, fontWeight: '600', textAlign: 'center', paddingHorizontal: 12 },
  playDisc: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0, 0, 0, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Drawn, not a character: "▶" becomes a coloured emoji on some phones.
  playTriangle: {
    marginLeft: 4,
    borderTopWidth: 10,
    borderBottomWidth: 10,
    borderLeftWidth: 17,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
    borderLeftColor: '#262624',
  },
  duration: {
    position: 'absolute',
    left: 8,
    bottom: 7,
    color: '#FFFFFF',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    borderRadius: 6,
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 2,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  viewer: { flex: 1, backgroundColor: '#000000' },
  viewerBar: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 18, paddingVertical: 12 },
  close: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
  viewerVideo: { flex: 1, minHeight: 0 },
});
