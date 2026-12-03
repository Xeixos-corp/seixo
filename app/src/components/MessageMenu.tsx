import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { useAppTheme } from '../theme/ThemeProvider';

/**
 * The menu a long press on a message opens (1.21.0, Bruno 2026-12-02, after
 * Telegram's): the rest of the screen frosted, the message lifted where it
 * was, the reactions in a bar above it and the actions in a list below.
 *
 * The frosting is expo-blur, which is native: a build made before it was
 * added has no BlurView, so there the background is only darkened rather
 * than the screen failing to open the menu.
 */
type BlurViewType = typeof import('expo-blur').BlurView;
let blurView: BlurViewType | null | undefined;
function loadBlur(): BlurViewType | null {
  if (blurView !== undefined) return blurView;
  try {
    blurView = requireOptionalNativeModule('ExpoBlurView')
      ? (require('expo-blur') as typeof import('expo-blur')).BlurView
      : null;
  } catch {
    blurView = null;
  }
  return blurView;
}

export type MessageMenuItem = {
  key: string;
  label: string;
  icon: (color: string) => React.ReactNode;
  destructive?: boolean;
  onPress: () => void;
};

export type MessageMenuAnchor = { x: number; y: number; width: number; height: number };

type Props = {
  anchor: MessageMenuAnchor | null;
  isMine: boolean;
  /** A copy of the message, drawn by the screen, shown where it was. */
  preview: React.ReactNode;
  reactions?: { emojis: string[]; current?: string; onReact: (emoji: string) => void };
  items: MessageMenuItem[];
  onClose: () => void;
};

const ROW_HEIGHT = 46;
const BAR_HEIGHT = 52;
const GAP = 8;
const MENU_WIDTH = 250;
/** A long message is shown cut, so the menu always fits under it. */
const MAX_PREVIEW_SHARE = 0.38;

export function MessageMenu({ anchor, isMine, preview, reactions, items, onClose }: Props) {
  const { colors, colorScheme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const appear = useRef(new Animated.Value(0)).current;
  // The copy's own height, which differs from the bubble's (a photo becomes
  // one line). Until it is known the menu stays invisible, so nothing jumps.
  const [measured, setMeasured] = useState<number | null>(null);

  useEffect(() => {
    setMeasured(null);
    appear.setValue(0);
  }, [anchor, appear]);

  useEffect(() => {
    if (!anchor || measured === null) return;
    Animated.spring(appear, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 6 }).start();
  }, [anchor, measured, appear]);

  if (!anchor) return null;

  const Blur = loadBlur();
  const previewHeight = Math.min(measured ?? anchor.height, window.height * MAX_PREVIEW_SHARE);
  const menuHeight = items.length * ROW_HEIGHT;
  const barHeight = reactions ? BAR_HEIGHT + GAP : 0;
  const top = insets.top + 8;
  const bottom = window.height - insets.bottom - 8;
  // Where the message was, moved only as far as needed for the bar above and
  // the list below to fit on the screen.
  let previewTop = anchor.y;
  previewTop = Math.max(previewTop, top + barHeight);
  previewTop = Math.min(previewTop, bottom - menuHeight - GAP - previewHeight);
  previewTop = Math.max(previewTop, top + barHeight);

  const side = isMine
    ? { right: Math.max(12, window.width - anchor.x - anchor.width) }
    : { left: Math.max(12, anchor.x) };
  const menuSide = isMine ? { right: 12 } : { left: 12 };

  const pop = {
    opacity: appear,
    transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }],
  };

  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="close">
        {Blur ? (
          <Blur
            intensity={45}
            tint={colorScheme === 'dark' ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: Blur ? 'rgba(0,0,0,0.12)' : 'rgba(0,0,0,0.38)' },
          ]}
        />
      </Pressable>

      {reactions ? (
        <Animated.View
          style={[
            styles.bar,
            { top: previewTop - BAR_HEIGHT - GAP, backgroundColor: colors.surface },
            isMine ? { right: 12 } : { left: 12 },
            pop,
          ]}
        >
          {reactions.emojis.map((emoji) => (
            <Pressable
              key={emoji}
              onPress={() => reactions.onReact(emoji)}
              hitSlop={4}
              style={[
                styles.emoji,
                reactions.current === emoji && { backgroundColor: colors.surfaceAlt },
              ]}
              accessibilityRole="button"
              accessibilityLabel={emoji}
            >
              <Text style={styles.emojiText}>{emoji}</Text>
            </Pressable>
          ))}
        </Animated.View>
      ) : null}

      <View
        pointerEvents="none"
        onLayout={(event) => {
          if (measured === null) setMeasured(event.nativeEvent.layout.height);
        }}
        style={[
          styles.preview,
          { top: previewTop, maxHeight: window.height * MAX_PREVIEW_SHARE, maxWidth: window.width * 0.8 },
          side,
          { opacity: measured === null ? 0 : 1 },
        ]}
      >
        {preview}
      </View>

      <Animated.View
        style={[
          styles.menu,
          { top: previewTop + previewHeight + GAP, backgroundColor: colors.surface },
          menuSide,
          pop,
        ]}
      >
        {items.map((item, index) => {
          const tint = item.destructive ? colors.danger : colors.textPrimary;
          return (
            <Pressable
              key={item.key}
              onPress={item.onPress}
              style={({ pressed }) => [
                styles.row,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                pressed && { backgroundColor: colors.surfaceAlt },
              ]}
              accessibilityRole="button"
            >
              <Text style={[styles.rowText, { color: tint }]}>{item.label}</Text>
              {item.icon(tint)}
            </Pressable>
          );
        })}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    height: BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    borderRadius: BAR_HEIGHT / 2,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  emoji: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: { fontSize: 26 },
  preview: {
    position: 'absolute',
    overflow: 'hidden',
  },
  menu: {
    position: 'absolute',
    width: MENU_WIDTH,
    borderRadius: 14,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  rowText: { fontSize: 16 },
});
