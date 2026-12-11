import React from 'react';
import { useVisibleProfile } from '../store/peerProfilesStore';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { BellOffIcon, FileIcon, ImageIcon, MapPinIcon, MicIcon, PeopleIcon } from './icons';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../theme/ThemeProvider';
import { avatarColorFor, initialsFor } from '../theme/avatarColors';
import { conversationDisplayName, type Conversation } from '../store/conversationsStore';
import type { DecryptedMessage } from '../store/messagesStore';
import { usePrivacyPreferencesStore } from '../store/privacyPreferencesStore';
import { isObjectionable } from '../messaging/contentFilter';
import { lastVisibleMessage } from '../messaging/lastMessage';
import { PioneerStone } from './PioneerStone';
import { callNoticeText } from '../calls/callNotice';

type Props = {
  conversation: Conversation;
  messages: DecryptedMessage[] | undefined;
  unread: number;
  onPress: () => void;
  onLongPress: () => void;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function formatDuration(ms: number | undefined): string {
  const total = Math.max(0, Math.round((ms ?? 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** "18:42" today, "Yesterday", a weekday within the week, a date beyond it. */
function formatWhen(iso: string, language: string, yesterday: string): string {
  const date = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = date.getTime();
  if (time >= startOfToday) {
    return date.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });
  }
  if (time >= startOfToday - DAY_MS) return yesterday;
  if (time >= startOfToday - 6 * DAY_MS) {
    const weekday = date.toLocaleDateString(language, { weekday: 'short' }).replace('.', '');
    return weekday.charAt(0).toUpperCase() + weekday.slice(1);
  }
  return date.toLocaleDateString(language, { day: '2-digit', month: '2-digit' });
}

/**
 * One conversation in the list: who it is, what was said last, and when.
 *
 * Built so each friend is recognisable before anything is read -- a colour
 * and an initial per contact, a group icon for groups -- which is what the
 * list lacked when every row was a line of text in the same style.
 */
export function ConversationRow({ conversation, messages, unread, onPress, onLongPress }: Props) {
  const { colors, colorScheme } = useAppTheme();
  const { t, i18n } = useTranslation();
  const showPreviews = usePrivacyPreferencesStore((state) => state.showMessagePreviews);

  const profile = useVisibleProfile(conversation.isGroup ? undefined : conversation.peerUserId);
  const name = conversationDisplayName(conversation, t('conversationList.unnamedGroup'));
  const hasName = Boolean(conversation.nickname?.trim()) || Boolean(conversation.isGroup) || Boolean(profile?.name);
  const avatar = avatarColorFor(
    conversation.isGroup ? conversation.channelId : conversation.peerUserId,
    colorScheme === 'dark',
  );
  const last = lastVisibleMessage(messages);
  const isUnread = unread > 0;
  const isMuted = conversation.muted === true;

  const renderPreview = () => {
    if (!showPreviews) return null;
    if (!last) {
      return (
        <Text style={[styles.preview, { color: colors.textSecondary }]} numberOfLines={1}>
          {t('conversationList.noMessages')}
        </Text>
      );
    }
    const previewColor = isUnread ? colors.textPrimary : colors.textSecondary;
    const isVoice = Boolean(last.audioBase64 || last.audioDurationMs);
    const isImage = Boolean(last.image);
    const isFile = Boolean(last.file);
    const isLocation = Boolean(last.location);
    const body = last.notice === 'call' && last.call
      ? callNoticeText(t, last.isMine === true, last.call)
      : last.notice === 'screenshot'
      ? last.isMine
        ? t('conversation.screenshotNoticeMine')
        : t('conversationList.screenshotPreview')
      : isImage
      ? last.image?.animated
        ? 'GIF'
        : last.image?.sticker
          ? t('conversation.stickerLabel')
          : t('conversationList.imagePreview')
      : last.file
      ? last.file.name
      : isLocation
      ? t('conversation.locationTitle')
      : last.sticker
      ? t('conversationList.stickerPreview', { emoji: last.plaintext })
      : !last.isMine && isObjectionable(last.plaintext)
      ? t('conversationList.hiddenPreview')
      : isVoice
        ? t('conversationList.voicePreview', { duration: formatDuration(last.audioDurationMs) })
        : last.plaintext.replace(/\s+/g, ' ').trim();
    const text = last.isMine && !last.notice ? t('conversationList.youPrefix', { text: body }) : body;
    return (
      <View style={styles.previewLine}>
        {isImage ? (
          <ImageIcon size={14} color={previewColor} />
        ) : isFile ? (
          <FileIcon size={14} color={previewColor} />
        ) : isLocation ? (
          <MapPinIcon size={14} color={previewColor} />
        ) : isVoice ? (
          <MicIcon size={14} color={previewColor} />
        ) : null}
        <Text style={[styles.preview, styles.previewText, { color: previewColor }]} numberOfLines={1}>
          {text}
        </Text>
      </View>
    );
  };

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? colors.surfaceAlt : colors.surface },
      ]}
    >
      <View style={[styles.avatar, { backgroundColor: avatar.background }]}>
        {(conversation.isGroup ? conversation.groupPhotoBase64 : profile?.photoBase64) ? (
          <Image
            source={{
              uri: `data:image/jpeg;base64,${conversation.isGroup ? conversation.groupPhotoBase64 : profile?.photoBase64}`,
            }}
            style={styles.avatarPhoto}
            accessibilityIgnoresInvertColors
          />
        ) : conversation.isGroup ? (
          <PeopleIcon size={26} color={avatar.foreground} />
        ) : (
          <Text style={[styles.initials, { color: avatar.foreground }]}>{initialsFor(name, hasName)}</Text>
        )}
      </View>

      <View style={styles.body}>
        <View style={styles.topLine}>
          <Text
            style={[styles.name, { color: colors.textPrimary }, isUnread ? styles.nameUnread : null]}
            numberOfLines={1}
          >
            {name}
          </Text>
          {conversation.isGroup ? null : <PioneerStone userId={conversation.peerUserId} size={14} />}
          {isMuted ? (
            <BellOffIcon size={14} color={colors.textSecondary} />
          ) : null}
          <View style={styles.topSpacer} />
          {last ? (
            <Text
              style={[
                styles.when,
                { color: isUnread && !isMuted ? colors.accent : colors.textSecondary },
                isUnread && !isMuted ? styles.whenUnread : null,
              ]}
            >
              {formatWhen(last.createdAt, i18n.language, t('conversationList.yesterday'))}
            </Text>
          ) : null}
        </View>
        <View style={styles.bottomLine}>
          <View style={styles.previewSlot}>{renderPreview()}</View>
          {isUnread ? (
            <View
              // A muted conversation still counts what it has -- silencing is
              // about not being interrupted, not about hiding -- but says it
              // quietly, in the same grey as everything else that is not
              // asking for attention.
              style={[styles.badge, { backgroundColor: isMuted ? colors.textSecondary : colors.accent }]}
              accessibilityLabel={t('conversationList.unreadBadgeLabel', { count: unread })}
            >
              <Text style={[styles.badgeText, { color: colors.onAccent }]}>{unread > 99 ? '99+' : unread}</Text>
            </View>
          ) : null}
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
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 18,
    marginBottom: 8,
  },
  // 54 rather than 46 (2.0.x): the profile photos people now share are
  // worth seeing, and the list reads faster by face than by name.
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarPhoto: { width: 54, height: 54 },
  initials: { fontSize: 18, fontWeight: '600' },
  body: { flex: 1, minWidth: 0 },
  topLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // 17 rather than 16, beside the larger avatar. Regular weight on
  // purpose: semibold for every name was tried on the phone (2026-12-11)
  // and Bruno preferred them plain, which also keeps bold meaning "unread".
  name: { flexShrink: 1, fontSize: 17 },
  nameUnread: { fontWeight: '700' },
  whenUnread: { fontWeight: '600' },
  topSpacer: { flex: 1 },
  when: { fontSize: 12 },
  bottomLine: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  previewSlot: { flex: 1, minWidth: 0 },
  previewLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  preview: { fontSize: 14 },
  previewText: { flexShrink: 1 },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 12, fontWeight: '700' },
});
