import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../theme/ThemeProvider';
import { useWelcomeStore } from '../store/welcomeStore';
import { PencilIcon, SealIcon, ServerIcon } from './icons';

/**
 * Shown once, over the conversation list, to someone who updated to 2.0.
 *
 * Waits for the store to load from storage: before that, "not seen" is only
 * the default, and an earlier user who already closed it would see it again
 * for a moment on every launch.
 */
export function Welcome2() {
  const { colors } = useAppTheme();
  const { t } = useTranslation();
  const seen = useWelcomeStore((state) => state.welcome2Seen);
  const markSeen = useWelcomeStore((state) => state.markWelcome2Seen);
  const [hydrated, setHydrated] = useState(() => useWelcomeStore.persist.hasHydrated());

  useEffect(() => {
    const unsubscribe = useWelcomeStore.persist.onFinishHydration(() => setHydrated(true));
    if (useWelcomeStore.persist.hasHydrated()) setHydrated(true);
    return unsubscribe;
  }, []);

  if (!hydrated || seen) return null;

  const points = [
    { icon: <SealIcon size={26} color={colors.accent} sealed />, title: 'welcome2.sealedTitle', body: 'welcome2.sealedBody' },
    { icon: <ServerIcon size={26} color={colors.accent} />, title: 'welcome2.phonesTitle', body: 'welcome2.phonesBody' },
    { icon: <PencilIcon size={26} color={colors.accent} />, title: 'welcome2.drawingsTitle', body: 'welcome2.drawingsBody' },
  ];

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={markSeen}>
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={[styles.badge, { color: colors.accent, borderColor: colors.accent }]}>2.0</Text>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t('welcome2.title')}</Text>
          <Text style={[styles.lead, { color: colors.textSecondary }]}>{t('welcome2.lead')}</Text>
          {points.map((point) => (
            <View key={point.title} style={styles.point}>
              <View style={[styles.pointIcon, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                {point.icon}
              </View>
              <View style={styles.pointText}>
                <Text style={[styles.pointTitle, { color: colors.textPrimary }]}>{t(point.title)}</Text>
                <Text style={[styles.pointBody, { color: colors.textSecondary }]}>{t(point.body)}</Text>
              </View>
            </View>
          ))}
          <Text style={[styles.note, { color: colors.textSecondary }]}>{t('welcome2.note')}</Text>
        </ScrollView>
        <Pressable
          onPress={markSeen}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: pressed ? colors.accentPressed : colors.accent },
          ]}
        >
          <Text style={[styles.buttonText, { color: colors.onAccent }]}>{t('welcome2.start')}</Text>
        </Pressable>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 28, paddingTop: 36, paddingBottom: 24 },
  badge: {
    alignSelf: 'flex-start',
    fontSize: 15,
    fontWeight: '700',
    borderWidth: 1.5,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 2,
    overflow: 'hidden',
    marginBottom: 16,
  },
  title: { fontSize: 30, fontWeight: '700', marginBottom: 10 },
  lead: { fontSize: 17, lineHeight: 24, marginBottom: 28 },
  point: { flexDirection: 'row', gap: 16, marginBottom: 22 },
  pointIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pointText: { flex: 1 },
  pointTitle: { fontSize: 17, fontWeight: '600', marginBottom: 4 },
  pointBody: { fontSize: 15, lineHeight: 21 },
  note: { fontSize: 14, lineHeight: 20, marginTop: 6 },
  button: {
    marginHorizontal: 28,
    marginBottom: 16,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  buttonText: { fontSize: 17, fontWeight: '600' },
});
