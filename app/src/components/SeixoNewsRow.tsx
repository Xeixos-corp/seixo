import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../theme/ThemeProvider';
import { useSeixoNewsStore, unreadSeixoNews } from '../store/seixoNewsStore';
import { BellOffIcon, VerifiedBadge } from './icons';

/** The blue of a verification badge, the same in both themes: people know it. */
export const VERIFIED_BLUE = '#378ADD';

import { SeixoAvatar } from './SeixoAvatar';

export { SEIXO_AVATAR } from './SeixoAvatar';

type Props = { onPress: () => void };

/**
 * The official Seixo conversation, pinned at the top of the list.
 *
 * Drawn by the app, not an account: it has no id, cannot be written to and
 * cannot be imitated, which is what makes the badge mean something. Silent,
 * so it says it is (the bell), and shows a dot rather than a count.
 */
export function SeixoNewsRow({ onPress }: Props) {
  const { colors } = useAppTheme();
  const { t } = useTranslation();
  const items = useSeixoNewsStore((state) => state.items);
  const readIds = useSeixoNewsStore((state) => state.readIds);
  const unread = unreadSeixoNews(items, readIds) > 0;
  const last = items[items.length - 1];

  return (
    <Pressable
      onPress={onPress}
      // Development builds only: a long press marks every notice unread
      // again, so the ring can be seen without publishing one.
      onLongPress={__DEV__ ? () => useSeixoNewsStore.setState({ readIds: [] }) : undefined}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? colors.surfaceAlt : colors.surface },
      ]}
      accessibilityRole="button"
      accessibilityLabel={t('seixoNews.badgeLabel')}
    >
      {/* The app's own logo, so the conversation is recognisably Seixo's,
          with its ring and glint so it stands out from people's. */}
      <SeixoAvatar size={44} unread={unread} />
      <View style={styles.body}>
        <View style={styles.topLine}>
          <Text style={[styles.name, { color: colors.textPrimary }, unread ? styles.nameUnread : null]}>
            {t('seixoNews.name')}
          </Text>
          <VerifiedBadge size={15} color={VERIFIED_BLUE} />
          <BellOffIcon size={13} color={colors.textSecondary} />
        </View>
        <View style={styles.bottomLine}>
          <Text style={[styles.preview, { color: colors.textSecondary }]} numberOfLines={1}>
            {last ? last.title : t('seixoNews.preview')}
          </Text>
          {unread ? <View style={[styles.dot, { backgroundColor: colors.accent }]} /> : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // A white rounded card on the cream background (1.20.0 design), like
  // pebbles on sand, in place of a line under each row.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    // 8 rather than 11: the avatar with room for its ring is 52, not 46, and
    // the card keeps the height of the others.
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 18,
    marginBottom: 8,
  },
  body: { flex: 1, minWidth: 0 },
  topLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  name: { fontSize: 16 },
  nameUnread: { fontWeight: '700' },
  bottomLine: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  preview: { flex: 1, fontSize: 14 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
