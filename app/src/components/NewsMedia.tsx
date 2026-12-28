import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useTranslation } from 'react-i18next';
import { claimPlayback, releasePlayback } from '../audio/playbackRegistry';
import { useCallStore } from '../calls/callManager';
import { useAppTheme } from '../theme/ThemeProvider';
import type { AnnouncementMedia } from '../transport/announcements';

/**
 * The picture, animation or video of a notice in the Seixo conversation
 * (2.2, migration 0056).
 *
 * A picture loads with the notice. A video is not even asked for until it is
 * tapped: it can be several megabytes, and someone on mobile data should
 * choose to spend them. An animation (short, silent) plays by itself, unless
 * the phone asks for less motion; then it waits for a tap like a video.
 *
 * Never while there is a call. On iOS expo-video sets the app's audio
 * session to playback whenever a player is made, played or removed, even a
 * muted one, and that would take the microphone away from the call. So the
 * player is taken down the moment a call starts ringing.
 *
 * For the same reason of calls, expo-video is deliberately not in app.json's
 * plugins: its plugin, told not to play in the background, removes the
 * `audio` background mode, which calls need.
 */
export function NewsMedia({ media }: { media: AnnouncementMedia }) {
  const { colors } = useAppTheme();
  const { t } = useTranslation();
  const window = useWindowDimensions();
  const inCall = useCallStore((state) => state.phase !== 'idle');
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (media.kind !== 'animation') return;
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduce) => {
        if (alive && !reduce) setStarted(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [media.kind]);

  // A video interrupted by a call goes back to its picture, not on by itself
  // the moment the call ends. An animation may simply carry on.
  useEffect(() => {
    if (inCall && media.kind === 'video') setStarted(false);
  }, [inCall, media.kind]);

  // As wide as the text of the bubble (its 88% less padding), but never so
  // tall that a vertical video fills the screen.
  const widest = Math.min(window.width - 32, 520) * 0.88 - 30;
  const tallest = window.height * 0.55;
  const width = Math.min(widest, (tallest * media.width) / media.height);
  const size = { width, height: (width * media.height) / media.width };

  if (media.kind === 'image') {
    // The words stand on their own: a picture that does not load leaves no hole.
    if (failed) return null;
    return (
      <Image
        source={{ uri: media.url }}
        style={[styles.media, size, { backgroundColor: colors.surfaceAlt }]}
        onError={() => setFailed(true)}
        accessibilityIgnoresInvertColors
      />
    );
  }

  if (started && !failed && !inCall) {
    return (
      <Player
        media={media}
        size={size}
        onFailed={() => {
          setStarted(false);
          setFailed(true);
        }}
      />
    );
  }

  return (
    <Pressable
      onPress={() => {
        setFailed(false);
        setStarted(true);
      }}
      disabled={inCall}
      accessibilityRole="button"
      accessibilityLabel={t('seixoNews.playVideo')}
      style={[styles.media, size, { backgroundColor: colors.surfaceAlt }]}
    >
      {media.posterUrl ? (
        <Image source={{ uri: media.posterUrl }} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
      ) : null}
      <View style={styles.center}>
        <View style={styles.playDisc}>
          <View style={styles.playTriangle} />
        </View>
        {failed ? <Text style={styles.failed}>{t('seixoNews.videoFailed')}</Text> : null}
      </View>
    </Pressable>
  );
}

function Player({
  media,
  size,
  onFailed,
}: {
  media: AnnouncementMedia;
  size: { width: number; height: number };
  onFailed: () => void;
}) {
  const { colors } = useAppTheme();
  const animation = media.kind === 'animation';
  // No session on the request, like the text of the notice: the player only
  // knows a public address.
  const player = useVideoPlayer(media.url, (created) => {
    created.loop = animation;
    created.muted = animation || !media.hasSound;
    created.staysActiveInBackground = false;
    created.showNowPlayingNotification = false;
  });

  // Once the view is there, not while the player is being set up.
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

  // A video with sound and a voice message do not talk over each other.
  useEffect(() => {
    if (animation || !media.hasSound) return;
    const stop = () => {
      try {
        player.pause();
      } catch {
        // Already released with its view; nothing left to silence.
      }
    };
    claimPlayback(stop);
    return () => releasePlayback(stop);
  }, [player, animation, media.hasSound]);

  // The system pauses it when the app is left. An animation has no controls,
  // so it has to be set going again.
  useEffect(() => {
    if (!animation) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') player.play();
    });
    return () => subscription.remove();
  }, [player, animation]);

  return (
    <VideoView
      player={player}
      style={[styles.media, size, { backgroundColor: colors.surfaceAlt }]}
      contentFit="contain"
      nativeControls={!animation}
      allowsFullscreen={!animation}
      allowsPictureInPicture={false}
      allowsVideoFrameAnalysis={false}
    />
  );
}

const styles = StyleSheet.create({
  media: { borderRadius: 12, overflow: 'hidden', marginTop: 6, marginBottom: 2, alignSelf: 'center' },
  // Low rather than in the middle, where our videos have their title.
  center: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 10, paddingBottom: '14%', paddingHorizontal: 10 },
  playDisc: {
    width: 60,
    height: 60,
    borderRadius: 30,
    // Light, with an edge: our videos are mostly dark, but not all.
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0, 0, 0, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Drawn, not a character: "▶" becomes a coloured emoji on some phones.
  playTriangle: {
    marginLeft: 5,
    borderTopWidth: 12,
    borderBottomWidth: 12,
    borderLeftWidth: 20,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
    borderLeftColor: '#262624',
  },
  failed: {
    color: '#FFFFFF',
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    borderRadius: 8,
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 13,
    textAlign: 'center',
  },
});
