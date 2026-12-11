import React, { useEffect, useMemo, useState } from 'react';
import { ProfilePhotoViewer } from '../components/ProfilePhotoViewer';
import { Alert, Image, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../theme/ThemeProvider';
import { SettingsGroup, SettingsRow } from '../components/SettingsGroup';
import { useProfileStore, type ProfileAudience } from '../store/profileStore';
import { useConversationsStore, conversationDisplayName } from '../store/conversationsStore';
import { pickProfilePhoto } from '../profile/profilePhoto';
import { showMenu } from '../components/MenuSheet';
import { DEMO_ACCOUNT_ID } from '../config/support';
import { PioneerStone } from '../components/PioneerStone';
import { useIsPioneer } from '../pioneers/pioneers';
import { getCurrentUserId } from '../identity/currentUser';
import { avatarColorFor, initialsFor } from '../theme/avatarColors';

/**
 * The optional profile (1.21.0, Bruno 2026-12-02): a name and a photo, shown
 * to nobody until the person chooses who. It travels only inside the
 * encryption, to the people chosen (profile/profileSync.ts).
 */
export function ProfileScreen() {
  const { colors, colorScheme } = useAppTheme();
  const { t } = useTranslation();
  const name = useProfileStore((state) => state.name);
  const photoBase64 = useProfileStore((state) => state.photoBase64);
  const audience = useProfileStore((state) => state.audience);
  const allowedPeerIds = useProfileStore((state) => state.allowedPeerIds);
  const setName = useProfileStore((state) => state.setName);
  const setPhoto = useProfileStore((state) => state.setPhoto);
  const setAudience = useProfileStore((state) => state.setAudience);
  const toggleAllowed = useProfileStore((state) => state.toggleAllowed);
  // Filtered outside the selector: a selector that returns a new array every
  // time makes the screen redraw without end.
  const conversations = useConversationsStore((state) => state.conversations);
  const contacts = useMemo(
    () => conversations.filter((c) => !c.isGroup && c.peerUserId && c.peerUserId !== DEMO_ACCOUNT_ID),
    [conversations],
  );

  // Saved when typing ends, so one change is one update for the others.
  const [draftName, setDraftName] = useState(name);
  useEffect(() => setDraftName(name), [name]);
  const saveName = () => {
    const next = draftName.replace(/\s+/g, ' ').trim();
    if (next !== name) setName(next);
  };

  const choosePhoto = (source: 'camera' | 'library') => {
    void pickProfilePhoto(source).then((result) => {
      if (result.kind === 'picked') setPhoto(result.photoBase64);
      else if (result.kind === 'denied') {
        if (!result.canAskAgain) {
          Alert.alert(t('permissions.cameraBlockedTitle'), t('permissions.cameraBlockedBody'), [
            { text: t('conversation.cancel'), style: 'cancel' },
            { text: t('permissions.openSettings'), onPress: () => void Linking.openSettings() },
          ]);
        }
      } else if (result.kind === 'failed') {
        Alert.alert(t('profile.photoFailed'));
      }
    });
  };

  const [viewing, setViewing] = useState(false);
  const photoMenu = () =>
    showMenu(t('profile.photoTitle'), undefined, [
      ...(photoBase64 ? [{ text: t('profile.photoView'), onPress: () => setViewing(true) }] : []),
      { text: t('conversation.attachCamera'), onPress: () => choosePhoto('camera') },
      { text: t('conversation.attachLibrary'), onPress: () => choosePhoto('library') },
      ...(photoBase64
        ? [{ text: t('profile.photoRemove'), style: 'destructive' as const, onPress: () => setPhoto(undefined) }]
        : []),
      { text: t('conversation.cancel'), style: 'cancel' as const },
    ]);

  const audiences: { key: ProfileAudience; label: string }[] = [
    { key: 'nobody', label: t('profile.audienceNobody') },
    { key: 'contacts', label: t('profile.audienceContacts') },
    { key: 'some', label: t('profile.audienceSome') },
  ];

  const placeholder = avatarColorFor('own-profile', colorScheme === 'dark');
  const selfId = getCurrentUserId();
  const selfIsPioneer = useIsPioneer(selfId);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.intro, { color: colors.textSecondary }]}>{t('profile.intro')}</Text>

        {/* The Pioneiro badge, if this account has it: given from Bruno's
            PC, not chosen here, so it is said rather than offered. */}
        {selfIsPioneer ? (
          <View style={[styles.pioneerRow, { backgroundColor: colors.surface }]}>
            <PioneerStone userId={selfId} size={18} />
            <Text style={[styles.pioneerText, { color: colors.textPrimary }]}>{t('pioneer.profileLine')}</Text>
          </View>
        ) : null}

        <Pressable onPress={photoMenu} style={styles.photoWrap} accessibilityRole="button" accessibilityLabel={t('profile.photoTitle')}>
          {photoBase64 ? (
            <Image source={{ uri: `data:image/jpeg;base64,${photoBase64}` }} style={styles.photo} />
          ) : (
            <View style={[styles.photo, styles.photoEmpty, { backgroundColor: placeholder.background }]}>
              <Text style={[styles.photoInitials, { color: placeholder.foreground }]}>
                {name.trim() ? initialsFor(name, true) : '+'}
              </Text>
            </View>
          )}
          <Text style={[styles.photoAction, { color: colors.accent }]}>
            {photoBase64 ? t('profile.photoChange') : t('profile.photoAdd')}
          </Text>
        </Pressable>

        <SettingsGroup title={t('profile.nameTitle')} footer={t('profile.nameFooter')}>
          <TextInput
            value={draftName}
            onChangeText={setDraftName}
            onEndEditing={saveName}
            onBlur={saveName}
            maxLength={40}
            placeholder={t('profile.namePlaceholder')}
            placeholderTextColor={colors.textSecondary}
            style={[styles.nameInput, { color: colors.textPrimary }]}
            returnKeyType="done"
            autoCorrect={false}
          />
        </SettingsGroup>

        <SettingsGroup title={t('profile.audienceTitle')} footer={t('profile.audienceFooter')}>
          {audiences.map((option) => (
            <SettingsRow
              key={option.key}
              label={option.label}
              value={audience === option.key ? '✓' : undefined}
              onPress={() => setAudience(option.key)}
            />
          ))}
        </SettingsGroup>

        {audience === 'some' ? (
          <SettingsGroup title={t('profile.someTitle')}>
            {contacts.length === 0 ? <SettingsRow label={t('profile.someEmpty')} /> : null}
            {contacts.map((contact) => (
              <SettingsRow
                key={contact.channelId}
                label={conversationDisplayName(contact)}
                value={allowedPeerIds.includes(contact.peerUserId) ? '✓' : undefined}
                onPress={() => toggleAllowed(contact.peerUserId)}
              />
            ))}
          </SettingsGroup>
        ) : null}
      </ScrollView>
      <ProfilePhotoViewer
        photoBase64={viewing ? photoBase64 : undefined}
        name={name.trim() || undefined}
        onClose={() => setViewing(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  intro: { fontSize: 14, lineHeight: 20 },
  pioneerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, padding: 12, borderRadius: 12 },
  pioneerText: { flex: 1, fontSize: 14, lineHeight: 20 },
  photoWrap: { alignItems: 'center', marginTop: 22, gap: 8 },
  photo: { width: 112, height: 112, borderRadius: 56 },
  photoEmpty: { alignItems: 'center', justifyContent: 'center' },
  photoInitials: { fontSize: 40, fontWeight: '600' },
  photoAction: { fontSize: 15, fontWeight: '600' },
  nameInput: { fontSize: 16, paddingHorizontal: 14, paddingVertical: 12 },
});
