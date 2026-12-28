import React, { useEffect, useRef } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../theme/ThemeProvider';
import { useSeixoNewsStore } from '../store/seixoNewsStore';
import { NewsMedia } from '../components/NewsMedia';
import type { AnnouncementMedia } from '../transport/announcements';

/**
 * The official Seixo conversation, opened: every notice as a message, oldest
 * first, after a welcome that is part of the app rather than the server.
 * Read-only by design (Bruno, 2026-12-01): there is no field to write in,
 * and the line at the bottom says why.
 */
export function SeixoNewsScreen() {
  const { colors } = useAppTheme();
  const { t, i18n } = useTranslation();
  const items = useSeixoNewsStore((state) => state.items);
  const refresh = useSeixoNewsStore((state) => state.refresh);
  const markAllRead = useSeixoNewsStore((state) => state.markAllRead);
  // Opens at the newest, like any conversation: the latest notice is the
  // last one, and the older ones are a scroll up (Bruno, 2026-12-01).
  const scrollRef = useRef<ScrollView>(null);
  // Held at the end until the person scrolls. Going there once, when the
  // notices are measured, stopped a little short: the list itself shrinks
  // just afterwards, when the footer and the bottom safe area take their
  // place. Once they scroll, nothing moves the text from under their eyes.
  const holdAtEnd = useRef(true);
  const goToEnd = () => {
    if (!holdAtEnd.current) return;
    scrollRef.current?.scrollToEnd({ animated: false });
    // Again on the next frame: the native list may still have the old size.
    requestAnimationFrame(() => {
      if (holdAtEnd.current) scrollRef.current?.scrollToEnd({ animated: false });
    });
  };

  useEffect(() => {
    void refresh(i18n.language).then(markAllRead);
  }, [refresh, markAllRead, i18n.language]);

  const day = (iso: string) =>
    new Date(iso).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' });

  const bubble = (
    key: string,
    title: string,
    body: string,
    actionLabel?: string,
    actionUrl?: string,
    media?: AnnouncementMedia,
  ) => (
    <View key={key} style={[styles.bubble, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
      <Text style={[styles.body, { color: colors.textSecondary }]}>{body}</Text>
      {media ? <NewsMedia media={media} /> : null}
      {actionUrl && actionLabel ? (
        <Pressable onPress={() => void Linking.openURL(actionUrl)} hitSlop={8} accessibilityRole="link">
          <Text style={[styles.action, { color: colors.accent }]}>{actionLabel} ↗</Text>
        </Pressable>
      ) : null}
    </View>
  );

  let lastDay = '';
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['bottom']}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        onContentSizeChange={goToEnd}
        onLayout={goToEnd}
        onScrollBeginDrag={() => {
          holdAtEnd.current = false;
        }}
      >
        {bubble('welcome', t('seixoNews.welcomeTitle'), t('seixoNews.welcomeBody'))}
        {items.map((item) => {
          const thisDay = item.startsAt ? day(item.startsAt) : '';
          const showDay = thisDay !== '' && thisDay !== lastDay;
          lastDay = thisDay;
          return (
            <View key={item.id}>
              {showDay ? <Text style={[styles.day, { color: colors.textSecondary }]}>{thisDay}</Text> : null}
              {bubble(item.id, item.title, item.body, item.actionLabel, item.actionUrl, item.media)}
            </View>
          );
        })}
      </ScrollView>
      <View style={[styles.footer, { backgroundColor: colors.surfaceAlt }]}>
        <Text style={[styles.footerText, { color: colors.textSecondary }]}>{t('seixoNews.footer')}</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 12 },
  day: { textAlign: 'center', fontSize: 12, marginTop: 8, marginBottom: 4 },
  bubble: {
    alignSelf: 'flex-start',
    maxWidth: '88%',
    borderRadius: 18,
    borderBottomLeftRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 4,
  },
  title: { fontSize: 15, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 21 },
  action: { fontSize: 15, marginTop: 4 },
  footer: { margin: 12, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14 },
  footerText: { fontSize: 13, textAlign: 'center' },
});
