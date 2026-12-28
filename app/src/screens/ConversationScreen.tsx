import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { emojiOnlyCount, jumboEmojiSize } from '../messaging/emojiOnly';
import { createStickerFromLibrary, deleteMySticker, makeSticker, myStickerUri, useMyStickersStore, type MySticker } from '../stickers/myStickers';
import { pickProfilePhoto } from '../profile/profilePhoto';
import { ProfilePhotoViewer } from '../components/ProfilePhotoViewer';
import { usePeerProfilesStore, useVisibleProfile } from '../store/peerProfilesStore';
import {
  Alert,
  Animated,
  AppState,
  FlatList,
  Image,
  Modal,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useKeyboardSpacer } from '../hooks/useKeyboardSpacer';
import { useAppTheme } from '../theme/ThemeProvider';
import { useThemeStore } from '../store/themeStore';
import { ChatBackdrop } from '../components/ChatBackdrop';
import { useMessagesStore, type DecryptedMessage } from '../store/messagesStore';
import {
  useConversationsStore,
  conversationDisplayName,
  DEFAULT_TTL_SECONDS,
  isLocalOnlyConversationId,
} from '../store/conversationsStore';
import { useBlockedPeersStore } from '../store/blockedPeersStore';
import { fetchMessages, deleteMessage } from '../transport/messages';
import { alreadyHaveMessage, ingestFetchedMessage } from '../messaging/ingest';
import { encodePayload } from '../messaging/payload';
import { splitLinks } from '../messaging/links';
import { fetchLinkPreview, findFirstLink, type LinkPreview } from '../messaging/linkPreview';
import { usePrivacyPreferencesStore } from '../store/privacyPreferencesStore';
import { useSecurityWarningsStore } from '../store/securityWarningsStore';
import { setActiveConversation } from '../messaging/activeConversation';
import { SafetyNumberCard } from '../components/SafetyNumberCard';
import { getCurrentUserId } from '../identity/currentUser';
import { sendGroupMessage, EmptyGroupError } from '../messaging/sendToGroup';
import { rotateKeyAfterBlock } from '../messaging/controlMessages';
import {
  addGroupMember,
  removeGroupMember,
  fetchChannelMembers,
  deleteGroupChannel,
  leaveChannel,
} from '../transport/channels';
import {
  AudioModule,
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio';
import {
  recorderOptions,
  MAX_VOICE_DURATION_MS,
  VOICE_SERVER_TTL_SECONDS,
} from '../audio/recordingOptions';
import { readRecordingAndDelete } from '../audio/voiceFiles';
import {
  configureForRecording,
  configureForPlayback,
  onAudioInterruption,
} from '../../modules/audio-session-expo/src';
import { VoiceMessage } from '../components/VoiceMessage';
import { ImageMessage } from '../components/ImageMessage';
import { GroupSenderFace, GROUP_FACE_SIZE } from '../components/GroupSenderFace';
import {
  MoreIcon,
  PaperclipIcon,
  PhoneIcon,
  TrashIcon,
  MicIcon,
  SendIcon,
  PeopleIcon,
  SmileIcon,
  ReplyIcon,
  ShareIcon,
  ForwardIcon,
  SelectIcon,
  CopyIcon,
  PencilIcon,
  ServerIcon,
  FlagIcon,
  SealIcon,
} from '../components/icons';
import { MessageMenu, type MessageMenuAnchor, type MessageMenuItem } from '../components/MessageMenu';
import { forwardItemFor, type ForwardItem } from '../messaging/forward';
import { startCall, useCallStore } from '../calls/callManager';
import { useAppLockStore } from '../store/appLockStore';
import { useContactNamesStore, personName, namePerson } from '../store/contactNamesStore';
import { avatarColorFor, initialsFor } from '../theme/avatarColors';
import { showActionSheet } from '../components/actionSheet';
import { PebbleMascot } from '../components/PebbleMascot';
import { STICKERS, STICKER_PACK, StickerView, hasSticker, stickerEmoji } from '../stickers/pack';
import { TextPromptModal } from '../components/TextPromptModal';
import { showMenu } from '../components/MenuSheet';
import { CALLS_SUPPORTED } from '../calls/support';
import { hapticLight, hapticSelection, hapticStart, hapticSuccess, hapticWarning } from '../ui/haptics';
import { callNoticeText } from '../calls/callNotice';
import { FileMessage } from '../components/FileMessage';
import { VideoMessage } from '../components/VideoMessage';
import { useTransferStore } from '../store/transferStore';
import { cancelCompression, videoIsAvailable } from '../../modules/video-prep-expo/src';
import { closeFile } from '../../modules/file-viewer-expo/src';
import { LocationMessage } from '../components/LocationMessage';
import {
  availableMapApps,
  openInMap,
  plainCoordinates,
  readCurrentLocation,
  type MapApp,
} from '../messaging/location';
import { PasteButton } from '../components/PasteButton';
import { NotAnIdHelp } from '../components/NotAnIdHelp';
import { findPeerId, isBlockedMemberError, isGroupFullError, isPeerNotFoundError } from '../identity/peerId';
import { DEMO_ACCOUNT_ID } from '../config/support';
import {
  IMAGE_SERVER_TTL_SECONDS,
  ImageMetadataError,
  copyVideoForReport,
  imageUri,
  keepOwnCopy,
  keepOwnFileCopy,
  openFile,
  shareFile,
  pickFile,
  pickImage,
  prepareImage,
  prepareGif,
  prepareVideo,
  videoSeconds,
  MAX_VIDEO_SECONDS,
  GifTooLargeError,
  sealImage,
  uploadSealed,
  newMailboxObjectName,
  type PickedFile,
} from '../messaging/attachments';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system';
import * as ScreenCapture from 'expo-screen-capture';
import { blockPeer } from '../transport/blocking';
import { registerIdentity } from '../identity/registerIdentity';
import { isUntrustedIdentityError } from '../crypto';
import { attachmentsGoByMailbox, directRoute, sendDirect, type DirectRoute } from '../messaging/sendDirect';
import {
  sendReport,
  ReportLimitError,
  isAccountRestrictedError,
  isNoMailboxError,
  type ReportEvidence,
} from '../transport/reports';
import { materialiseForPlayback, discard as discardVoiceFile } from '../audio/voiceFiles';
import { isObjectionable } from '../messaging/contentFilter';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { discardSharedImage, type SharedImage } from '../store/pendingShareStore';

type Props = NativeStackScreenProps<RootStackParamList, 'Conversation'>;


// Stable reference for "this channel has no messages yet". Returning a fresh
// `[]` from the selector below instead would hand React a different snapshot
// on every render: useSyncExternalStore (which zustand v5 is built on)
// treats that as the store having changed, re-renders, gets another new
// array, and throws "The result of getSnapshot should be cached to avoid an
// infinite loop". That error escapes to the root and unmounts the entire
// app -- a completely white screen, no header, no error text.
//
// It only bites on channels with no decrypted messages, i.e. exactly when
// opening a conversation you just started, which is why it survived until
// someone actually tried to chat.
// A short, fixed set. A full emoji keyboard turns a one-tap gesture into a
// search, and these six cover almost everything people actually use.
const REACTION_EMOJIS = ['❤️', '👍', '😂', '😮', '😢', '🙏'];

/**
 * What to show for a quoted message. A voice message has no text at all, so
 * quoting one used to render an empty line -- looking like a bug rather than
 * a quote.
 */
function quotePreview(message: DecryptedMessage | undefined, t: TFunction): string {
  if (!message) return t('conversation.quoteUnavailable');
  if (message.audioBase64) return t('conversation.voiceMessage');
  if (message.image) return t('conversation.imageQuote');
  if (message.file?.video) return t('conversation.videoQuote');
  if (message.file) return t('conversation.fileQuote', { name: message.file.name });
  if (message.location) return t('conversation.locationTitle');
  return message.plaintext;
}

const NO_MESSAGES: DecryptedMessage[] = [];

/**
 * The size to draw a message made only of 1 to 3 emoji, without a bubble, or
 * null for an ordinary bubble (messaging/emojiOnly.ts). A reply keeps its
 * bubble: the quoted message is drawn inside it.
 */
function jumboSize(item: DecryptedMessage): number | null {
  if (item.audioBase64 || item.image || item.file || item.location || item.sticker) return null;
  if (item.replyToId || item.linkPreview || item.notice || item.forwarded) return null;
  return jumboEmojiSize(emojiOnlyCount(item.plaintext));
}

const TTL_OPTIONS: Array<{ key: string; seconds: number }> = [
  { key: '30s', seconds: 30 },
  { key: '5min', seconds: 5 * 60 },
  { key: '1hour', seconds: 60 * 60 },
  { key: '1day', seconds: 24 * 60 * 60 },
  { key: '1week', seconds: 7 * 24 * 60 * 60 },
];

/**
 * How long until this message disappears, in coarse units. Deliberately
 * approximate: the countdown is reassurance that the timer is real, not a
 * precision instrument — the actual removal is driven by scheduleExpiry and
 * the server-side purge, not by this label.
 */
function formatTimeLeft(expiresAt: string, now: number, t: TFunction): string {
  const msLeft = new Date(expiresAt).getTime() - now;
  const seconds = Math.max(0, Math.round(msLeft / 1000));

  if (seconds < 60) return t('conversation.expiresInSeconds', { count: seconds });
  if (seconds < 60 * 60) return t('conversation.expiresInMinutes', { count: Math.round(seconds / 60) });
  if (seconds < 24 * 60 * 60) return t('conversation.expiresInHours', { count: Math.round(seconds / 3600) });
  return t('conversation.expiresInDays', { count: Math.round(seconds / 86400) });
}

/**
 * Clock time for today's messages, date + time for older ones. Uses the
 * device locale rather than the app's chosen language: this is a timestamp,
 * and people read those in the format their phone is set to.
 */
function formatSentAt(createdAt: string): string {
  const sent = new Date(createdAt);
  const sameDay = new Date().toDateString() === sent.toDateString();
  return sameDay
    ? sent.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : sent.toLocaleString(undefined, {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
}

export function ConversationScreen({ route, navigation }: Props) {
  const { channelId, peerUserId, initialDraft, initialImage, forwarded: forwardedParam } = route.params;
  const { colors, colorScheme } = useAppTheme();
  const keyboardSpacer = useKeyboardSpacer();
  const { t } = useTranslation();
  const messages = useMessagesStore((state) => state.messagesByChannel[channelId] ?? NO_MESSAGES);

  // Newest first, because the list below is `inverted`.
  //
  // Sorting is not cosmetic: messages are stored in the order they were
  // ingested, which is not the order they were sent. A realtime insert can
  // land while a catch-up fetch is still resolving, so without this an older
  // message can appear after a newer one.
  const orderedMessages = useMemo(
    () =>
      messages
        // Edits and reactions are stored only so their ids are remembered;
        // they are instructions, not things to read.
        .filter((message) => message.isControl !== true)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    [messages],
  );
  const addMessage = useMessagesStore((state) => state.addMessage);
  const replaceMessage = useMessagesStore((state) => state.replaceMessage);
  const setMessageStatus = useMessagesStore((state) => state.setMessageStatus);
  const updateMessageImage = useMessagesStore((state) => state.updateMessageImage);
  const updateMessageFile = useMessagesStore((state) => state.updateMessageFile);
  const applyEdit = useMessagesStore((state) => state.applyEdit);
  const removeMessage = useMessagesStore((state) => state.removeMessage);
  const ttlSeconds = useConversationsStore(
    (state) => state.conversations.find((c) => c.channelId === channelId)?.ttlSeconds ?? DEFAULT_TTL_SECONDS,
  );
  const setConversationTtl = useConversationsStore((state) => state.setConversationTtl);
  const conversation = useConversationsStore((state) =>
    state.conversations.find((item) => item.channelId === channelId),
  );
  const isGroup = conversation?.isGroup === true;
  const showBackdrop = useThemeStore((state) => state.chatBackdrop);
  const groupMemberIds = conversation?.memberIds;
  // Returns a string, so this selector compares by value and stays stable.
  const conversationName = useConversationsStore((state) => {
    const conversation = state.conversations.find((c) => c.channelId === channelId);
    return conversation
      ? conversationDisplayName(conversation, t('conversationList.unnamedGroup'))
      : `${peerUserId.slice(0, 8)}…`;
  });
  // The list rather than the `isBlocked` function, so the members sheet
  // updates as soon as someone is blocked -- see ConversationListScreen.
  const blockedPeerIds = useBlockedPeersStore((state) => state.blockedPeerIds);
  // Needed to put a name to each member of a group; nicknames live on the
  // direct conversation with that person.
  const allConversations = useConversationsStore((state) => state.conversations);
  const contactNames = useContactNamesStore((state) => state.names);

  /** "Name this person", from their name above a message in a group. */
  // Android has no Alert.prompt: the same question is drawn by TextPromptModal.
  const [namingMemberId, setNamingMemberId] = useState<string | null>(null);
  // The sticker sheet, opened from the smiling pebble beside the paperclip.
  const [showStickers, setShowStickers] = useState(false);
  const insets = useSafeAreaInsets();
  const askToNamePerson = useCallback(
    (memberId: string) => {
      if (Platform.OS !== 'ios') {
        setNamingMemberId(memberId);
        return;
      }
      Alert.prompt(
        t('conversation.namePersonTitle'),
        t('conversation.namePersonBody', { id: `${memberId.slice(0, 8)}…` }),
        [
          { text: t('conversation.cancel'), style: 'cancel' },
          { text: t('conversation.namePersonSave'), onPress: (value?: string) => namePerson(memberId, value ?? '') },
        ],
        'plain-text',
        personName(useConversationsStore.getState().conversations, useContactNamesStore.getState().names, memberId) ?? '',
      );
    },
    [t],
  );
  const addBlockedPeer = useBlockedPeersStore((state) => state.addBlockedPeer);
  const markConversationRead = useConversationsStore((state) => state.markConversationRead);

  const handleBlock = useCallback(() => {
    Alert.alert(
      t('conversation.blockConfirmTitle'),
      t('conversation.blockConfirmMessage', { peerId: peerUserId }),
      [
        { text: t('conversation.cancel'), style: 'cancel' },
        {
          text: t('conversation.confirmBlock'),
          style: 'destructive',
          onPress: async () => {
            try {
              const { userId } = await registerIdentity();
              await blockPeer(userId, peerUserId);
              addBlockedPeer(peerUserId);
              // Not awaited: the new key and telling contacts can take a while, and
              // blocking has already taken effect (controlMessages.ts).
              rotateKeyAfterBlock(peerUserId).catch((error) => console.warn('[block] key rotation failed', error));
              // Deliberately NOT removing the conversation. The list already
              // filters out blocked peers, so removing it as well destroyed
              // the only local record of the channel -- and unblocking could
              // then never bring it back, because the app learns about
              // channels from new-membership events and there is no new
              // membership to hear about. Hiding is reversible; deleting was
              // not.
              navigation.navigate('ConversationList');
            } catch (error) {
              // Loudly. This used to only reach the console, so a block that
              // never reached the server looked exactly like one that worked:
              // the conversation stayed put and nothing said why. Being told
              // you blocked someone when you did not is the worst possible
              // outcome for this particular button.
              console.error('[ConversationScreen] failed to block peer', error);
              setSendError(t('conversation.blockFailed'));
            }
          },
        },
      ],
    );
  }, [peerUserId, channelId, addBlockedPeer, navigation, t]);

  /**
   * Leaving a group, which is what "block" cannot be for one.
   *
   * A group has no peer: peerUserId is the empty string for it (see the
   * reconciliation in registerIdentity). The block button offered on one read
   * "you will no longer be able to exchange messages with ." and, if pressed,
   * sent that empty id to the server and failed. Leaving is the honest
   * equivalent, and until now it existed only in the conversation list.
   *
   * Only this device leaves. The group carries on without it, which is why
   * the wording says so -- nobody should press this thinking it ends the
   * group for everyone. That is a separate thing, and only its owner can.
   */
  const handleLeaveGroup = useCallback(() => {
    Alert.alert(t('conversation.leaveGroupTitle'), t('conversation.leaveGroupBody'), [
      { text: t('conversation.cancel'), style: 'cancel' },
      {
        text: t('conversation.leaveGroupConfirm'),
        style: 'destructive',
        onPress: async () => {
          try {
            const { userId } = await registerIdentity();
            await leaveChannel(channelId, userId);
            useMessagesStore.getState().clearChannel(channelId);
            useConversationsStore.getState().removeConversation(channelId);
            navigation.navigate('ConversationList');
          } catch (error) {
            console.error('[ConversationScreen] failed to leave group', error);
            setSendError(t('conversation.leaveGroupFailed'));
          }
        },
      },
    ]);
  }, [channelId, navigation, t]);

  /**
   * Sends a report to the developer (transport/reports.ts), who is emailed at
   * once and decides within a day whether to expel the account.
   *
   * It used to open a pre-written email instead, which needed a mail account
   * on the phone and ended in a draft the person might never send. App
   * Review asked for a mechanism to flag content (Guideline 1.2); this one
   * says "sent" and means it.
   */
  const submitReport = useCallback(
    async (reportedUserId: string, message?: DecryptedMessage, alsoBlock?: () => Promise<void>) => {
      // The photo or recording itself goes with the report (migration 0031):
      // a report that says only "[photo]" is one nobody can judge. The photo
      // is the copy already decrypted on this phone; a recording is written
      // out for the upload and deleted straight after, like during playback.
      let evidence: ReportEvidence | undefined;
      let voiceFile: string | null = null;
      try {
        if (message?.image?.fileName) {
          evidence = { kind: 'photo', uri: imageUri(message.image.fileName), contentType: 'image/jpeg' };
        } else if (message?.audioBase64) {
          voiceFile = await materialiseForPlayback(`report-${message.id}`, message.audioBase64);
          evidence = { kind: 'voice', uri: voiceFile, contentType: 'audio/mp4' };
        } else if (message?.file?.video && message.file.fileName) {
          const uri = await copyVideoForReport(message.file.fileName);
          evidence = { kind: 'video', uri, contentType: 'video/mp4' };
        }
      } catch (error) {
        console.warn('[ConversationScreen] could not prepare report evidence', error);
      }
      try {
        await sendReport({
          evidence,
          channelId,
          reportedUserId,
          messageId: message?.id,
          // What the reporter chose to show. A photo or a recording is named,
          // not sent: the report carries text only.
          content: message
            ? message.image
              ? t('conversation.reportPhotoPlaceholder')
              : message.file
                ? message.file.video
                  ? t('conversation.reportVideoPlaceholder')
                  : t('conversation.reportFilePlaceholder', { name: message.file.name })
                : message.location
                  ? t('conversation.reportLocationPlaceholder')
                  : message.audioBase64
                ? t('conversation.reportVoicePlaceholder')
                : message.plaintext
            : undefined,
        });
        if (alsoBlock) await alsoBlock();
        Alert.alert(
          t('conversation.reportSentTitle'),
          evidence?.kind === 'video'
            ? `${t('conversation.reportSentVideoNote')}\n\n${t('conversation.reportSentBody')}`
            : t('conversation.reportSentBody'),
        );
      } catch (error) {
        console.error('[ConversationScreen] failed to send report', error);
        setSendError(
          error instanceof ReportLimitError ? t('conversation.reportLimit') : t('conversation.reportFailed'),
        );
      } finally {
        if (voiceFile) void discardVoiceFile(voiceFile);
      }
    },
    [channelId, t],
  );

  const blockPeerNow = useCallback(async () => {
    const { userId } = await registerIdentity();
    await blockPeer(userId, peerUserId);
    addBlockedPeer(peerUserId);
    // Not awaited: the new key and telling contacts can take a while, and
    // blocking has already taken effect (controlMessages.ts).
    rotateKeyAfterBlock(peerUserId).catch((error) => console.warn('[block] key rotation failed', error));
    navigation.navigate('ConversationList');
  }, [peerUserId, addBlockedPeer, navigation]);

  // The other person's profile, as they chose to show it here (1.21.0).
  const peerProfile = useVisibleProfile(isGroup ? undefined : peerUserId);
  const receivedProfile = usePeerProfilesStore((state) => (isGroup ? undefined : state.profiles[peerUserId]));
  const profileHidden = usePeerProfilesStore((state) => state.hidden.includes(peerUserId));
  // Their photo opened large, from a tap on it in the header.
  const [showPeerPhoto, setShowPeerPhoto] = useState(false);

  /**
   * Reports a name or photo someone chose to show. The photo goes with the
   * report as evidence, as a reported photo message does; until then it was
   * only ever on the phones. Hidden here straight away, whatever happens.
   */
  const handleReportProfile = useCallback(() => {
    const profile = usePeerProfilesStore.getState().profiles[peerUserId];
    if (!profile) return;
    const submit = async (alsoBlock: boolean) => {
      usePeerProfilesStore.getState().setHidden(peerUserId, true);
      let photoFile: string | null = null;
      try {
        if (profile.photoBase64) {
          photoFile = `${FileSystem.cacheDirectory}report-profile-${Date.now()}.jpg`;
          await FileSystem.writeAsStringAsync(photoFile, profile.photoBase64, {
            encoding: FileSystem.EncodingType.Base64,
          });
        }
        await sendReport({
          channelId,
          reportedUserId: peerUserId,
          content: t('conversation.reportProfileContent', { name: profile.name ?? '' }),
          evidence: photoFile ? { kind: 'photo', uri: photoFile, contentType: 'image/jpeg' } : undefined,
        });
        if (alsoBlock) await blockPeerNow();
        Alert.alert(t('conversation.reportSentTitle'), t('conversation.reportSentBody'));
      } catch (error) {
        console.error('[ConversationScreen] failed to report a profile', error);
        setSendError(
          error instanceof ReportLimitError ? t('conversation.reportLimit') : t('conversation.reportFailed'),
        );
      } finally {
        if (photoFile) void FileSystem.deleteAsync(photoFile, { idempotent: true });
      }
    };
    Alert.alert(t('conversation.profileReportTitle'), t('conversation.profileReportBody'), [
      { text: t('conversation.cancel'), style: 'cancel' },
      { text: t('conversation.reportConfirm'), onPress: () => void submit(false) },
      { text: t('conversation.reportAndBlock'), style: 'destructive', onPress: () => void submit(true) },
    ]);
  }, [channelId, peerUserId, blockPeerNow, t]);

  /**
   * Reports a group's photo, which only its owner can set: the photo goes as
   * evidence, the owner is the account reported. Removed here at once.
   */
  const handleReportGroupPhoto = useCallback(() => {
    const group = useConversationsStore.getState().conversations.find((c) => c.channelId === channelId);
    if (!group?.groupPhotoBase64 || !group.ownerId) return;
    const photo = group.groupPhotoBase64;
    const owner = group.ownerId;
    const submit = async () => {
      useConversationsStore.getState().setGroupPhoto(channelId, undefined);
      const file = `${FileSystem.cacheDirectory}report-group-${Date.now()}.jpg`;
      try {
        await FileSystem.writeAsStringAsync(file, photo, { encoding: FileSystem.EncodingType.Base64 });
        await sendReport({
          channelId,
          reportedUserId: owner,
          content: t('conversation.reportGroupPhotoContent'),
          evidence: { kind: 'photo', uri: file, contentType: 'image/jpeg' },
        });
        Alert.alert(t('conversation.reportSentTitle'), t('conversation.reportSentBody'));
      } catch (error) {
        console.error('[ConversationScreen] failed to report a group photo', error);
        setSendError(error instanceof ReportLimitError ? t('conversation.reportLimit') : t('conversation.reportFailed'));
      } finally {
        void FileSystem.deleteAsync(file, { idempotent: true });
      }
    };
    Alert.alert(t('conversation.groupPhotoReportTitle'), t('conversation.groupPhotoReportBody'), [
      { text: t('conversation.cancel'), style: 'cancel' },
      { text: t('conversation.reportConfirm'), style: 'destructive', onPress: () => void submit() },
    ]);
  }, [channelId, t]);

  const handleReport = useCallback(() => {
    // A group has no single person to report from the header; the report
    // belongs on the message, which names its sender.
    if (isGroup) {
      Alert.alert(t('conversation.reportTitle'), t('conversation.reportGroupHint'));
      return;
    }
    Alert.alert(t('conversation.reportPersonTitle'), t('conversation.reportPersonBody'), [
      { text: t('conversation.cancel'), style: 'cancel' },
      { text: t('conversation.reportConfirm'), onPress: () => void submitReport(peerUserId) },
      {
        text: t('conversation.reportAndBlock'),
        style: 'destructive',
        onPress: () => void submitReport(peerUserId, undefined, blockPeerNow),
      },
    ]);
  }, [isGroup, peerUserId, submitReport, blockPeerNow, t]);

  const handleReportMessage = useCallback(
    (message: DecryptedMessage) => {
      const reportedUserId = isGroup ? message.senderUserId : peerUserId;
      if (!reportedUserId) return;
      const body = message.image
        ? t('conversation.reportPhotoBody')
        : message.file
          ? // A video that never finished arriving has nothing to show us.
            message.file.video && message.file.fileName
            ? t('conversation.reportVideoBody')
            : t('conversation.reportFileBody')
          : message.location
            ? t('conversation.reportLocationBody')
            : message.audioBase64
          ? t('conversation.reportVoiceBody')
          : t('conversation.reportMessageBody');
      Alert.alert(t('conversation.reportMessageTitle'), body, [
        { text: t('conversation.cancel'), style: 'cancel' },
        { text: t('conversation.reportConfirm'), onPress: () => void submitReport(reportedUserId, message) },
        ...(isGroup
          ? []
          : [
              {
                text: t('conversation.reportAndBlock'),
                style: 'destructive' as const,
                onPress: () => void submitReport(reportedUserId, message, blockPeerNow),
              },
            ]),
      ]);
    },
    [isGroup, peerUserId, submitReport, blockPeerNow, t],
  );

  const handleCall = useCallback(async () => {
    if (useCallStore.getState().phase !== 'idle') return;
    // Same permission handling as recording a voice message (startRecording).
    const before = await getRecordingPermissionsAsync();
    const permission = before.granted ? before : await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      if (!before.canAskAgain) {
        Alert.alert(t('permissions.microphoneBlockedTitle'), t('permissions.microphoneBlockedBody'), [
          { text: t('conversation.cancel'), style: 'cancel' },
          { text: t('permissions.openSettings'), onPress: () => void Linking.openSettings() },
        ]);
      } else {
        setSendError(t('call.microphoneDenied'));
      }
      return;
    }
    startCall(channelId, peerUserId).catch(() => setSendError(t('call.startFailed')));
  }, [channelId, peerUserId, t]);

  // Everything but the call behind one button. Four controls side by side in
  // the header left the phone, the one people use most, lost among words;
  // Report and Block are still one tap away, as App Store guideline 1.2 asks,
  // in the system's own menu.
  const handleMore = useCallback(() => {
    const items: { label: string; run: () => void; destructive?: boolean }[] = isGroup
      ? [
          { label: t('conversation.membersButton'), run: () => setShowMembers(true) },
          ...(conversation?.groupPhotoBase64 && conversation.ownerId !== getCurrentUserId()
            ? [{ label: t('conversation.groupPhotoReport'), run: handleReportGroupPhoto }]
            : []),
          { label: t('conversation.reportButton'), run: handleReport },
          { label: t('conversation.leaveGroupMenuItem'), run: handleLeaveGroup, destructive: true },
        ]
      : [
          { label: t('conversation.verifyMenuItem'), run: () => setShowSafetyNumber(true) },
          // Someone's own name and photo: the person can stop seeing them,
          // or report them, like a message.
          ...(receivedProfile
            ? [
                {
                  label: profileHidden ? t('conversation.profileShow') : t('conversation.profileHide'),
                  run: () => usePeerProfilesStore.getState().setHidden(peerUserId, !profileHidden),
                },
                { label: t('conversation.profileReport'), run: handleReportProfile },
              ]
            : []),
          { label: t('conversation.reportButton'), run: handleReport },
          { label: t('conversation.blockButton'), run: handleBlock, destructive: true },
        ];
    showActionSheet(items, t('conversation.cancel'));
  }, [isGroup, handleReport, handleLeaveGroup, handleBlock, receivedProfile, profileHidden, peerUserId, handleReportProfile, handleReportGroupPhoto, conversation?.groupPhotoBase64, conversation?.ownerId, t]);

  // The seal beside the name (2.0): how messages to this person go. Asked
  // again as messages arrive, because their key comes inside one.
  const [sendRoute, setSendRoute] = useState<DirectRoute>(null);
  useEffect(() => {
    if (isGroup) {
      setSendRoute(null);
      return;
    }
    let cancelled = false;
    directRoute(channelId, peerUserId)
      .then((next) => {
        if (!cancelled) setSendRoute(next);
      })
      .catch(() => {
        if (!cancelled) setSendRoute(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isGroup, channelId, peerUserId, orderedMessages.length]);

  const explainRoute = useCallback(() => {
    if (!sendRoute) return;
    Alert.alert(t(`conversation.route.${sendRoute}Title`), t(`conversation.route.${sendRoute}Body`));
  }, [sendRoute, t]);

  useEffect(() => {
    // The person's colour and initial beside their name (1.20.0 design), as
    // in the list, so the conversation is recognisable at a glance.
    const headerAvatar = avatarColorFor(isGroup ? channelId : peerUserId, colorScheme === 'dark');
    const headerPhoto = isGroup ? conversation?.groupPhotoBase64 : peerProfile?.photoBase64;
    // The seal: beside the name on iOS; on Android with the buttons on the
    // right. Android lays the custom title out (it reports a size and a
    // place for the seal) but the header draws only the plain title text
    // over it, so anything in it is never seen there, the person's colour
    // and initial included. The buttons on the right are drawn.
    const sealOnTitle = Platform.OS !== 'android';
    const sealButton = sendRoute ? (
      <Pressable
        onPress={explainRoute}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={t(`conversation.route.${sendRoute}Title`)}
      >
        {/* As with the other header icons: on Android an SVG can keep the
            press from reaching the button around it. */}
        <View pointerEvents="none">
          <SealIcon
            size={sealOnTitle ? 18 : 22}
            color={sendRoute === 'sealed' ? colors.accent : colors.textSecondary}
            sealed={sendRoute !== 'old'}
          />
        </View>
      </Pressable>
    ) : null;
    navigation.setOptions({
      title: conversationName,
      headerTitle: () => (
        <View style={styles.headerTitle}>
          <View style={[styles.headerAvatar, { backgroundColor: headerAvatar.background }]}>
            {headerPhoto ? (
              <Pressable
                onPress={() => setShowPeerPhoto(true)}
                hitSlop={8}
                accessibilityRole="imagebutton"
                accessibilityLabel={conversationName}
              >
                <Image source={{ uri: `data:image/jpeg;base64,${headerPhoto}` }} style={styles.headerPhoto} />
              </Pressable>
            ) : isGroup ? (
              <PeopleIcon size={16} color={headerAvatar.foreground} />
            ) : (
              <Text style={[styles.headerInitials, { color: headerAvatar.foreground }]}>
                {initialsFor(conversationName, Boolean(conversation?.nickname?.trim()) || Boolean(peerProfile?.name))}
              </Text>
            )}
          </View>
          <Text style={[styles.headerName, { color: colors.textPrimary }]} numberOfLines={1}>
            {conversationName}
          </Text>
          {sealOnTitle ? sealButton : null}
        </View>
      ),
      headerRight: () => (
        <View style={styles.headerButtons}>
          {sealOnTitle ? null : sealButton}
          {/* Calls are one to one. */}
          {!isGroup && CALLS_SUPPORTED ? (
            <Pressable
              onPress={handleCall}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={t('call.startButton')}
            >
              <View pointerEvents="none">
                <PhoneIcon size={24} color={colors.accent} />
              </View>
            </Pressable>
          ) : null}
          <Pressable
            onPress={handleMore}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={t('conversation.moreButton')}
          >
            {/* The drawing takes no touches of its own: on Android an SVG
                can keep the press from reaching the button around it. */}
            <View pointerEvents="none">
              <MoreIcon size={24} color={colors.accent} />
            </View>
          </Pressable>
        </View>
      ),
    });
  }, [
    navigation,
    colors.accent,
    colors.danger,
    handleBlock,
    handleLeaveGroup,
    handleReport,
    handleCall,
    handleMore,
    isGroup,
    t,
    conversationName,
    channelId,
    peerUserId,
    colorScheme,
    colors.textPrimary,
    conversation?.nickname,
    peerProfile,
    conversation?.groupPhotoBase64,
    sendRoute,
    explainRoute,
    colors.textSecondary,
  ]);

  // Drives the per-message countdown labels. Coarse on purpose (10s): the
  // label only needs to be roughly right, and the actual disappearance is
  // handled by scheduleExpiry, not by this.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(tick);
  }, []);

  // Received messages the filter covered and the person chose to see. Kept
  // for this visit only: coming back covers them again, which is the safer
  // default for words someone might not want on screen twice.
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [inputText, setInputText] = useState(initialDraft ?? '');
  // Also when this screen is reused with new params rather than mounted
  // afresh, which the navigator may do; useState's initial value would
  // otherwise keep the old, empty draft.
  useEffect(() => {
    if (initialDraft) setInputText(initialDraft);
  }, [initialDraft]);

  // A photo shared from another app, waiting above the input box for the
  // person to send or discard. Until then it is the extension's untouched
  // copy -- the original, location and all -- so every way of letting go of
  // it deletes it, including leaving the conversation without deciding.
  const [sharedImage, setSharedImage] = useState<SharedImage | null>(initialImage ?? null);
  const sharedImageRef = useRef<SharedImage | null>(sharedImage);
  const replaceSharedImage = useCallback((next: SharedImage | null) => {
    if (sharedImageRef.current && sharedImageRef.current.uri !== next?.uri) {
      discardSharedImage(sharedImageRef.current);
    }
    sharedImageRef.current = next;
    setSharedImage(next);
  }, []);
  useEffect(() => {
    if (initialImage) replaceSharedImage(initialImage);
  }, [initialImage, replaceSharedImage]);
  useEffect(() => () => discardSharedImage(sharedImageRef.current), []);
  const [sending, setSending] = useState(false);
  // Sending used to fail silently: the catch below only wrote to the
  // console, so pressing send with no connection did visibly nothing at
  // all. "I don't know whether that sent" is about the worst state a
  // messenger can leave someone in.
  const [sendError, setSendError] = useState<string | null>(null);
  /** How far a video being made ready has got, from 0 to 1; null when none is. */
  const [videoProgress, setVideoProgress] = useState<number | null>(null);
  const preparingVideo = useRef(false);
  /** The message whose file was last opened on screen. */
  const openedFileMessage = useRef<string | null>(null);
  const onScreen = useRef(true);
  // Says a copy happened. iOS gives no feedback of its own for the clipboard,
  // and a silent menu item leaves you wondering whether it worked.
  const [notice, setNotice] = useState<string | null>(null);

  /**
   * Puts text on the clipboard and says so.
   *
   * Worth being clear-eyed about what this is: the clipboard belongs to the
   * whole phone, not to this app. Anything put there can be read by any other
   * app the person opens next, and iOS syncs it to their other Apple devices.
   * It is also a way out of the disappearing-message timer -- text copied out
   * survives the message it came from.
   *
   * It is offered anyway, because people copy an address or a code out of a
   * message constantly, and the alternative they are left with otherwise is
   * retyping it by hand or taking a screenshot, which is worse on both counts.
   * The FAQ says what leaving the app costs; this is the same bargain,
   * made deliberately.
   */
  const copyToClipboard = useCallback(
    async (text: string, confirmation: string) => {
      try {
        await Clipboard.setStringAsync(text);
        hapticSelection();
        setNotice(confirmation);
        setTimeout(() => setNotice(null), 2000);
      } catch (error) {
        console.error('[ConversationScreen] failed to copy', error);
        setSendError(t('conversation.copyFailed'));
      }
    },
    [t],
  );

  const [replyToId, setReplyToId] = useState<string | null>(null);
  const replyToIdRef = useRef<string | null>(null);
  replyToIdRef.current = replyToId;
  const [editingId, setEditingId] = useState<string | null>(null);

  // The preview of the first link in the draft, made on this phone before
  // sending (messaging/linkPreview.ts says why only here). A link whose card
  // the person removed stays removed for this draft.
  const linkPreviewsOn = usePrivacyPreferencesStore((state) => state.linkPreviews);
  const [linkPreview, setLinkPreview] = useState<LinkPreview | null>(null);
  const [linkPreviewLoading, setLinkPreviewLoading] = useState(false);
  const [dismissedLinkUrl, setDismissedLinkUrl] = useState<string | null>(null);
  const draftLink = linkPreviewsOn && !editingId ? findFirstLink(inputText) : null;
  useEffect(() => {
    if (!draftLink || draftLink === dismissedLinkUrl) {
      setLinkPreview(null);
      setLinkPreviewLoading(false);
      return;
    }
    if (linkPreview?.url === draftLink) return;
    let current = true;
    setLinkPreview(null);
    // Waits for the typing to settle, so a link being typed letter by letter
    // is not fetched at every letter.
    const timer = setTimeout(() => {
      setLinkPreviewLoading(true);
      void fetchLinkPreview(draftLink).then((preview) => {
        if (!current) return;
        setLinkPreview(preview);
        setLinkPreviewLoading(false);
      });
    }, 700);
    return () => {
      current = false;
      clearTimeout(timer);
      setLinkPreviewLoading(false);
    };
    // linkPreview is read only to skip a link already done.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftLink, dismissedLinkUrl]);
  const [showSafetyNumber, setShowSafetyNumber] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  // Feedback for actions taken inside the members sheet. It needs its own
  // state because the sheet covers the conversation, where sendError is drawn.
  const [membersNotice, setMembersNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const [newMemberId, setNewMemberId] = useState('');
  // A name typed where a member's ID goes. Shown inside the sheet, which
  // covers the conversation and everything drawn on it.
  const [memberNotAnId, setMemberNotAnId] = useState(false);
  const [addingMember, setAddingMember] = useState(false);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  /**
   * A shorter timer for the next message only, chosen without changing the
   * conversation's own. For an address, a code, a password -- the things
   * people want gone quickly without renegotiating the whole conversation
   * and then remembering to set it back.
   */
  const [oneOffTtlSeconds, setOneOffTtlSeconds] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  // Seconds elapsed, ticked while recording. Without it there is no way to
  // tell a recording that started from one that didn't, nor how close it is
  // to the one-minute ceiling.
  const [recordedSeconds, setRecordedSeconds] = useState(0);
  const recordingStartedAt = useRef(0);
  // Created only while recording, and destroyed straight after. useAudioRecorder
  // would build one the moment this screen mounts, and on iOS merely having a
  // recorder puts the audio session into a record-and-play mode that routes
  // playback away from Bluetooth -- so voice messages played to silence on
  // AirPods even in a conversation where nothing was ever recorded.
  const recorderRef = useRef<InstanceType<typeof AudioModule.AudioRecorder> | null>(null);
  const listRef = useRef<FlatList<DecryptedMessage>>(null);
  const inputRef = useRef<TextInput>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Set when establishSession/encrypt/decrypt fails because the peer's
  // identity key changed since the last session (see
  // crypto/index.ts::isUntrustedIdentityError) — the equivalent of Signal's
  // "safety number changed" warning. Distinct from loadError/console.error
  // below: without this, a changed identity used to fail completely
  // silently (no UI signal at all that something needs attention).
  // Recorded by messaging/ingest.ts, which decrypts wherever the user happens
  // to be -- so the screen can no longer be the thing that notices.
  const untrusted = useSecurityWarningsStore(
    (state) => state.untrustedByChannel[channelId] === true,
  );
  const clearUntrusted = useSecurityWarningsStore((state) => state.clearUntrusted);
  const [sendSecurityWarning, setSendSecurityWarning] = useState<string | null>(null);
  const securityWarning = untrusted
    ? t('conversation.securityWarningDecrypt', { peerId: peerUserId })
    : sendSecurityWarning;

  // Local-side disappearing-message timers, keyed by message id, so we can
  // cancel them on unmount instead of leaking setTimeouts. This runs
  // alongside — not instead of — the server-side pg_cron purge; it's what
  // makes an expired message disappear from an already-open conversation
  // screen without waiting for a re-fetch.
  const expiryTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const scheduleExpiry = useCallback(
    (id: string, expiresAt: string) => {
      const delayMs = new Date(expiresAt).getTime() - Date.now();
      if (delayMs <= 0) {
        removeMessage(channelId, id);
        return;
      }
      const timer = setTimeout(() => {
        removeMessage(channelId, id);
        expiryTimers.current.delete(id);
      }, delayMs);
      expiryTimers.current.set(id, timer);
    },
    [channelId, removeMessage],
  );

  useEffect(() => {
    const timers = expiryTimers.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, [channelId]);

  // Messages restored from disk (messagesStore is persisted) never went
  // through decryptAndStore/handleSend on this launch, so nothing scheduled
  // their expiry. Without this, reopening the app would leave a message with
  // a 30-second timer sitting on screen indefinitely — the disappearing
  // timer would silently only work within a single session.
  //
  // Safe to run on every messages change: scheduleExpiry is keyed by id and
  // guarded here against double-scheduling, and it removes anything already
  // past its expiry immediately.
  useEffect(() => {
    messages.forEach((message) => {
      if (!expiryTimers.current.has(message.id)) {
        scheduleExpiry(message.id, message.expiresAt);
      }
    });
  }, [messages, scheduleExpiry]);

  // Drop a message locally and cancel its pending expiry timer. Used both
  // when this user deletes one and when the peer's deletion arrives over
  // realtime -- without clearing the timer, it would fire later against an
  // id that no longer exists.
  const dropMessage = useCallback(
    (messageId: string) => {
      const timer = expiryTimers.current.get(messageId);
      if (timer) {
        clearTimeout(timer);
        expiryTimers.current.delete(messageId);
      }
      removeMessage(channelId, messageId);
    },
    [channelId, removeMessage],
  );

  /**
   * The one place that knows whether this conversation has one recipient or
   * several. Every send -- text, voice, reaction, edit -- goes through here,
   * so none of them has to repeat the decision or risk getting it wrong.
   */
  const transmit = useCallback(
    async (
      payload: string,
      {
        lifetimeSeconds = ttlSeconds,
        ...options
      }: {
        silent?: boolean;
        serverTtlSeconds?: number;
        /** Instead of the conversation's timer -- for a deletion, see below. */
        lifetimeSeconds?: number;
        /** Its attachment was stored the old way (attachmentsGoByMailbox). */
        oldPathOnly?: boolean;
      } = {},
    ) => {
      try {
      if (isGroup) {
        const selfUserId = getCurrentUserId();
        if (!selfUserId) throw new Error('Group membership not loaded yet');
        // Ask the server rather than give up. The local list can be empty or
        // stale -- a group opened straight from a notification, say -- and
        // refusing to send in that case made group actions do nothing at all,
        // with the reason rendered on a screen hidden behind the members
        // sheet. Fetching costs one request and only happens when the list is
        // missing.
        let members = groupMemberIds;
        if (!members?.length) {
          members = await fetchChannelMembers(channelId);
          // Read off the store rather than the hook binding: that one is
          // declared below this callback, and hoisting a dependency just to
          // satisfy the order is how this file has broken three times.
          useConversationsStore.getState().setGroupMembers(channelId, members);
        }
        if (!members.length) throw new Error('Group membership not loaded yet');
        // Awaited, not just returned: a promise returned from inside `try`
        // rejects past the `catch` below, and the expelled account's
        // explanation never showed (seen in the 2026-09-29 review recording).
        return await sendGroupMessage(
          channelId,
          selfUserId,
          members,
          payload,
          lifetimeSeconds,
          options,
        );
      }
      // Picks the mailbox or the old conversation per person, and starts the
      // session first when this side never had one (messaging/sendDirect.ts).
      return await sendDirect(channelId, peerUserId, payload, lifetimeSeconds, options);
      } catch (error) {
        // Every send goes through here, so this is the one place to say why
        // an account that was suspended or expelled can no longer send --
        // rather than leaving it with a row of silent "not sent" marks.
        if (isAccountRestrictedError(error)) setSendError(t('conversation.accountRestricted'));
        // Worded so it does not say whether they left or were expelled:
        // that is not this person's to learn.
        else if (!isGroup && isNoMailboxError(error)) setSendError(t('conversation.peerNoMailbox'));
        throw error;
      }
    },
    [isGroup, groupMemberIds, channelId, peerUserId, ttlSeconds, t],
  );

  const sendVoiceMessage = useCallback(
    async (
      audioBase64: string,
      durationMs: number,
      /** A failed voice message being sent again, in its own place. */
      retryOfLocalId?: string,
      /** The message this one answers, as for text. */
      replyTo?: string,
      /** Sent on from another conversation (messaging/forward.ts). */
      forwarded?: boolean,
    ) => {
      const localId = retryOfLocalId ?? `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      if (retryOfLocalId) {
        setMessageStatus(channelId, localId, 'sending');
      } else {
        addMessage(channelId, {
          id: localId,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
          plaintext: '',
          isMine: true,
          forwarded,
          replyToId: replyTo,
          status: 'sending',
          audioBase64,
          audioDurationMs: durationMs,
        });
      }

      try {
        const { id, createdAt, expiresAt } = await transmit(
          encodePayload({
            forwarded,
            text: '',
            replyToId: replyTo,
            audioBase64,
            audioDurationMs: durationMs,
            // The device lifetime rides inside the encryption, because the
            // server's copy is capped at a day no matter what was chosen.
            localTtlSeconds: ttlSeconds,
          }),
          { serverTtlSeconds: VOICE_SERVER_TTL_SECONDS },
        );
        replaceMessage(channelId, localId, {
          id,
          createdAt,
          // Deliberately not the row's expires_at: that is the server's
          // waiting-room deadline, not how long this message should live here.
          expiresAt: new Date(Date.parse(createdAt) + ttlSeconds * 1000).toISOString(),
          plaintext: '',
          isMine: true,
          forwarded,
          replyToId: replyTo,
          status: 'sent',
          audioBase64,
          audioDurationMs: durationMs,
        });
        scheduleExpiry(id, new Date(Date.parse(createdAt) + ttlSeconds * 1000).toISOString());
      } catch (error) {
        setMessageStatus(channelId, localId, 'failed');
        console.error('[ConversationScreen] failed to send voice message', error);
      }
    },
    [channelId, transmit, ttlSeconds, addMessage, replaceMessage, setMessageStatus, scheduleExpiry],
  );

  /**
   * Where this conversation's next photo or file is stored (Seixo 2.0,
   * migration 0049): under a random name uploaded before the message, when
   * everyone receiving has a mailbox; otherwise the old way, named after the
   * message's row. Returns the name, or undefined for the old way.
   */
  const mailboxObjectNameFor = useCallback(async (ttlSeconds: number): Promise<string | undefined> => {
    const selfUserId = getCurrentUserId();
    const recipients = isGroup
      ? (groupMemberIds ?? []).filter((id) => id !== selfUserId)
      : [peerUserId];
    try {
      // The name carries its own expiry, and the purge goes by that alone.
      // Kept to the message's: a photo in a 30-second conversation must not
      // sit on the server for a day. The minute on top is the old path's
      // grace (an object outlived its row by about a minute there), so the
      // other phone still has time to fetch what it was just told about.
      const lifetime = Math.min(ttlSeconds + 60, IMAGE_SERVER_TTL_SECONDS);
      return (await attachmentsGoByMailbox(channelId, recipients)) ? newMailboxObjectName(lifetime) : undefined;
    } catch {
      return undefined;
    }
  }, [isGroup, groupMemberIds, peerUserId, channelId]);

  /**
   * Sends a photo already chosen -- from the picker, or shared from another
   * app: strips it, seals it, then inserts the message and uploads the sealed
   * file under that message's id. The file it is given is deleted either way
   * (the re-encode deletes its source).
   *
   * The order is fixed by the server. The storage policy only accepts an
   * object whose message already exists, so the message goes first and the
   * upload follows; the other phone may see the message a moment before the
   * picture is there, and waits for it (messaging/attachments.ts).
   *
   * Everything that can fail before the message exists fails quietly back to
   * the conversation with a reason and nothing sent. Once the message exists,
   * a failed upload is shown on the picture itself rather than hidden.
   */
  const sendPickedImage = useCallback(
    async (
      picked: { uri: string; width: number; height: number },
      forwarded?: boolean,
      /** One of "my stickers": a PNG already cleaned when it was made. */
      asSticker?: boolean,
    ) => {
      setSendError(null);

      let prepared: Awaited<ReturnType<typeof prepareImage>>;
      let sealed: Awaited<ReturnType<typeof sealImage>>;
      let fileName: string;
      try {
        // A GIF is cleaned rather than redrawn, so it stays animated.
        prepared = asSticker
          ? { uri: picked.uri, width: picked.width, height: picked.height, sticker: true }
          : picked.uri.toLowerCase().endsWith('.gif')
            ? await prepareGif(picked)
            : await prepareImage(picked);
        // Sealed before the copy is kept: keeping it moves the file.
        sealed = await sealImage(prepared.uri);
        fileName = await keepOwnCopy(prepared.uri, prepared.sticker ? '.png' : prepared.animated ? '.gif' : '.jpg');
      } catch (error) {
        console.error('[ConversationScreen] could not prepare the image', error);
        setSendError(
          error instanceof ImageMetadataError
            ? t('conversation.imageMetadataRefused')
            : error instanceof GifTooLargeError
              ? t('conversation.gifTooLarge')
              : t('conversation.imagePrepareFailed'),
        );
        return;
      }

      const shown = {
        width: prepared.width,
        height: prepared.height,
        previewBase64: prepared.previewBase64,
        animated: prepared.animated,
        sticker: prepared.sticker,
        fileName,
      };
      const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      addMessage(channelId, {
        id: localId,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
        plaintext: '',
        isMine: true,
        forwarded,
        status: 'sending',
        image: { ...shown, state: 'uploading' },
      });

      // Mailbox recipients: the picture goes up first, under its own name,
      // and the message follows carrying that name. If the upload fails,
      // nothing was sent.
      const objectName = await mailboxObjectNameFor(ttlSeconds);
      if (objectName) {
        try {
          await uploadSealed(objectName, sealed.sealedUri);
        } catch (error) {
          console.error('[ConversationScreen] failed to upload image', error);
          setMessageStatus(channelId, localId, 'failed');
          updateMessageImage(channelId, localId, { state: 'failed' });
          return;
        }
      }

      let messageId: string;
      try {
        const { id, createdAt } = await transmit(
          encodePayload({
            forwarded,
            // Only for builds that predate images, which would otherwise show
            // an empty bubble. Newer ones draw the picture and ignore this.
            text: t('conversation.imageFallback'),
            image: {
              keyBase64: sealed.keyBase64,
              width: prepared.width,
              height: prepared.height,
              previewBase64: prepared.previewBase64,
              animated: prepared.animated,
              sticker: prepared.sticker,
              objectName,
            },
            // The lifetime on the phones rides inside the encryption; the
            // server's copy is capped at a day whatever was chosen.
            localTtlSeconds: ttlSeconds,
          }),
          { serverTtlSeconds: IMAGE_SERVER_TTL_SECONDS, oldPathOnly: !objectName },
        );
        messageId = id;
        const expiresAt = new Date(Date.parse(createdAt) + ttlSeconds * 1000).toISOString();
        replaceMessage(channelId, localId, {
          id,
          createdAt,
          expiresAt,
          plaintext: '',
          isMine: true,
          forwarded,
          status: 'sent',
          image: { ...shown, state: objectName ? undefined : 'uploading' },
        });
        scheduleExpiry(id, expiresAt);
      } catch (error) {
        console.error('[ConversationScreen] failed to send image message', error);
        setMessageStatus(channelId, localId, 'failed');
        updateMessageImage(channelId, localId, { state: 'failed' });
        return;
      }
      // Already up, before the message.
      if (objectName) return;

      try {
        await uploadSealed(messageId, sealed.sealedUri);
        updateMessageImage(channelId, messageId, { state: undefined });
      } catch (error) {
        // The message is out there and will show the other side a picture it
        // cannot fetch -- which their app reports as unavailable after its
        // retries. Said here too, so the sender is not the last to know.
        console.error('[ConversationScreen] failed to upload image', error);
        updateMessageImage(channelId, messageId, { state: 'failed' });
      }
    },
    [
      channelId,
      transmit,
      ttlSeconds,
      addMessage,
      replaceMessage,
      setMessageStatus,
      updateMessageImage,
      scheduleExpiry,
      mailboxObjectNameFor,
      t,
    ],
  );

  /**
   * Sends a file the person chose and agreed to send: seals it, keeps the
   * sender's own copy, inserts the message and uploads the sealed file under
   * its id. The same order and the same failure rules as a photo, above.
   *
   * Nothing is stripped. A photo can be rebuilt from its pixels with nothing
   * else in it; a PDF or a spreadsheet cannot, and pretending otherwise would
   * be a promise the app cannot keep. The warning before this is the honest
   * version.
   */
  const sendPickedFile = useCallback(
    async (picked: PickedFile, forwarded?: boolean) => {
      setSendError(null);

      let sealed: Awaited<ReturnType<typeof sealImage>>;
      let fileName: string;
      try {
        // Sealed before the copy is kept: keeping it moves the file.
        sealed = await sealImage(picked.uri);
        fileName = await keepOwnFileCopy(picked.uri, picked.name);
      } catch (error) {
        console.error('[ConversationScreen] could not prepare the file', error);
        setSendError(t('conversation.filePrepareFailed'));
        return;
      }

      const shown = { name: picked.name, size: picked.size, mimeType: picked.mimeType, video: picked.video, fileName };
      const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      addMessage(channelId, {
        id: localId,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
        plaintext: '',
        isMine: true,
        forwarded,
        status: 'sending',
        file: { ...shown, state: 'uploading' },
      });

      // As for a photo: mailbox recipients get the file uploaded first.
      const objectName = await mailboxObjectNameFor(ttlSeconds);
      if (objectName) {
        try {
          await uploadSealed(objectName, sealed.sealedUri, (progress) =>
            useTransferStore.getState().report(localId, progress),
          );
        } catch (error) {
          console.error('[ConversationScreen] failed to upload file', error);
          setMessageStatus(channelId, localId, 'failed');
          updateMessageFile(channelId, localId, { state: 'failed' });
          return;
        } finally {
          useTransferStore.getState().done(localId);
        }
      }

      let messageId: string;
      try {
        const { id, createdAt } = await transmit(
          encodePayload({
            forwarded,
            // Only for builds that predate files, which would otherwise show
            // an empty bubble. Newer ones draw the file and ignore this.
            text: t('conversation.fileFallback', { name: picked.name }),
            file: {
              keyBase64: sealed.keyBase64,
              name: picked.name,
              size: picked.size,
              mimeType: picked.mimeType,
              video: picked.video,
              objectName,
            },
            localTtlSeconds: ttlSeconds,
          }),
          // Held by the server for a day at most, as a photo is.
          { serverTtlSeconds: IMAGE_SERVER_TTL_SECONDS, oldPathOnly: !objectName },
        );
        messageId = id;
        const expiresAt = new Date(Date.parse(createdAt) + ttlSeconds * 1000).toISOString();
        replaceMessage(channelId, localId, {
          id,
          createdAt,
          expiresAt,
          plaintext: '',
          isMine: true,
          forwarded,
          status: 'sent',
          file: { ...shown, state: objectName ? undefined : 'uploading' },
        });
        scheduleExpiry(id, expiresAt);
      } catch (error) {
        console.error('[ConversationScreen] failed to send file message', error);
        setMessageStatus(channelId, localId, 'failed');
        updateMessageFile(channelId, localId, { state: 'failed' });
        return;
      }
      if (objectName) return;

      try {
        await uploadSealed(messageId, sealed.sealedUri, (progress) =>
          useTransferStore.getState().report(messageId, progress),
        );
        updateMessageFile(channelId, messageId, { state: undefined });
      } catch (error) {
        console.error('[ConversationScreen] failed to upload file', error);
        updateMessageFile(channelId, messageId, { state: 'failed' });
      } finally {
        useTransferStore.getState().done(messageId);
      }
    },
    [
      channelId,
      transmit,
      ttlSeconds,
      addMessage,
      replaceMessage,
      setMessageStatus,
      updateMessageFile,
      scheduleExpiry,
      mailboxObjectNameFor,
      t,
    ],
  );

  /**
   * Lets the person choose a file, then says plainly what a file can carry
   * before anything is sent. Asked every time on purpose: what is hidden in
   * a document differs from one document to the next, and the person sending
   * it is the only one who can judge it.
   */
  const sendFile = useCallback(async () => {
    setSendError(null);
    let picked: Awaited<ReturnType<typeof pickFile>>;
    try {
      picked = await pickFile();
    } catch (error) {
      console.error('[ConversationScreen] could not open the file picker', error);
      setSendError(t('conversation.filePickFailed'));
      return;
    }
    if (picked.kind === 'cancelled') return;
    if (picked.kind === 'tooLarge') {
      Alert.alert(t('conversation.fileTooLargeTitle'), t('conversation.fileTooLargeBody', { name: picked.name }));
      return;
    }
    const file = picked.file;
    Alert.alert(t('conversation.fileWarningTitle'), t('conversation.fileWarningBody', { name: file.name }), [
      {
        text: t('conversation.cancel'),
        style: 'cancel',
        // Nothing was sent, so the picker's copy has no reason to stay.
        onPress: () => void FileSystem.deleteAsync(file.uri, { idempotent: true }),
      },
      { text: t('conversation.fileWarningSend'), onPress: () => void sendPickedFile(file) },
    ]);
  }, [sendPickedFile, t]);

  /**
   * Sends where this phone is, once, after saying plainly what will happen.
   *
   * The position is read before the question, so the question is about
   * something real and the send that follows is instant; nothing has left the
   * phone until Send is pressed. It goes out like any message, under the
   * conversation's timer, and the server holds only ciphertext.
   */
  /**
   * Sends a sticker. Only its id travels (encrypted, like any message); the
   * emoji in the text is what a build without the sticker pack shows.
   */
  const sendSticker = useCallback(
    async (stickerId: string, forwarded?: boolean) => {
      setShowStickers(false);
      setSendError(null);
      const emoji = stickerEmoji(stickerId);
      const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      addMessage(channelId, {
        id: localId,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
        plaintext: emoji,
        isMine: true,
        forwarded,
        status: 'sending',
        sticker: stickerId,
      });
      hapticSelection();
      try {
        const { id, createdAt } = await transmit(encodePayload({ forwarded, text: emoji, sticker: stickerId }));
        const expiresAt = new Date(Date.parse(createdAt) + ttlSeconds * 1000).toISOString();
        replaceMessage(channelId, localId, {
          id,
          createdAt,
          expiresAt,
          plaintext: emoji,
          isMine: true,
          forwarded,
          status: 'sent',
          sticker: stickerId,
        });
        scheduleExpiry(id, expiresAt);
      } catch (error) {
        console.error('[ConversationScreen] failed to send sticker', error);
        setMessageStatus(channelId, localId, 'failed');
      }
    },
    [channelId, transmit, ttlSeconds, addMessage, replaceMessage, setMessageStatus, scheduleExpiry],
  );

  // Stickers people made themselves (stickers/myStickers.ts).
  const myStickers = useMyStickersStore((state) => state.stickers);
  const sendMySticker = useCallback(
    async (mine: MySticker) => {
      setShowStickers(false);
      hapticSelection();
      // A copy: the send consumes the file it is given, and the sticker stays.
      const copy = `${FileSystem.cacheDirectory}sticker-${Date.now()}.png`;
      try {
        await FileSystem.copyAsync({ from: myStickerUri(mine.fileName), to: copy });
        await sendPickedImage({ uri: copy, width: mine.width, height: mine.height }, false, true);
      } catch (error) {
        console.error('[ConversationScreen] failed to send my sticker', error);
        setSendError(t('conversation.stickerFailed'));
      }
    },
    [sendPickedImage, t],
  );
  const createMySticker = useCallback(() => {
    void createStickerFromLibrary()
      .then((made) => {
        if (made !== 'cancelled') hapticSuccess();
      })
      .catch((error) => {
        console.warn('[ConversationScreen] could not make a sticker', error);
        Alert.alert(t('conversation.stickerFailed'));
      });
  }, [t]);

  /** Sends a place, once it is agreed to, or when forwarded. */
  const sendLocationNow = useCallback(
    async (location: { latitude: number; longitude: number; accuracyMeters?: number }, forwarded?: boolean) => {
      const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      addMessage(channelId, {
        id: localId,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
        plaintext: '',
        isMine: true,
        forwarded,
        status: 'sending',
        location,
      });
      try {
        const { id, createdAt } = await transmit(
          encodePayload({
            forwarded,
            // Only for builds that predate locations.
            text: t('conversation.locationFallback', {
              coordinates: plainCoordinates(location.latitude, location.longitude),
            }),
            location,
          }),
        );
        const expiresAt = new Date(Date.parse(createdAt) + ttlSeconds * 1000).toISOString();
        replaceMessage(channelId, localId, {
          id,
          createdAt,
          expiresAt,
          plaintext: '',
          isMine: true,
          forwarded,
          status: 'sent',
          location,
        });
        scheduleExpiry(id, expiresAt);
      } catch (error) {
        console.error('[ConversationScreen] failed to send location', error);
        setMessageStatus(channelId, localId, 'failed');
      }
    },
    [channelId, transmit, ttlSeconds, addMessage, replaceMessage, setMessageStatus, scheduleExpiry, t],
  );

  const sendLocation = useCallback(async () => {
    setSendError(null);
    const current = await readCurrentLocation();
    if (current.kind === 'denied') {
      if (!current.canAskAgain) {
        Alert.alert(t('permissions.locationBlockedTitle'), t('permissions.locationBlockedBody'), [
          { text: t('conversation.cancel'), style: 'cancel' },
          { text: t('permissions.openSettings'), onPress: () => void Linking.openSettings() },
        ]);
      } else {
        setSendError(t('conversation.locationDenied'));
      }
      return;
    }
    if (current.kind === 'unavailable') {
      setSendError(t('conversation.locationUnavailable'));
      return;
    }

    const location = {
      latitude: current.latitude,
      longitude: current.longitude,
      accuracyMeters: current.accuracyMeters,
    };
    const accuracy = location.accuracyMeters !== undefined ? Math.max(1, Math.round(location.accuracyMeters)) : undefined;
    Alert.alert(
      t('conversation.locationConfirmTitle'),
      accuracy !== undefined
        ? t('conversation.locationConfirmBody', { meters: accuracy })
        : t('conversation.locationConfirmBodyNoAccuracy'),
      [
        { text: t('conversation.cancel'), style: 'cancel' },
        {
          text: t('conversation.locationConfirmSend'),
          onPress: () => {
            void sendLocationNow(location);
          },
        },
      ],
    );
  }, [sendLocationNow, t]);

  /**
   * Lets the recipient choose where to look at a location: Apple Maps, or
   * Google Maps and Waze when installed, or copy the coordinates. Only the map
   * chosen ever learns the place, and only because someone chose to look.
   */
  const chooseMapFor = useCallback(
    async (latitude: number, longitude: number) => {
      const apps = await availableMapApps();
      const label: Record<MapApp, string> = {
        apple: t('conversation.mapApple'),
        google: t('conversation.mapGoogle'),
        waze: t('conversation.mapWaze'),
      };
      Alert.alert(t('conversation.locationOpenTitle'), undefined, [
        ...apps.map((app) => ({
          text: label[app],
          onPress: () => {
            openInMap(app, latitude, longitude).catch((error) => {
              console.error('[ConversationScreen] could not open the map', error);
              setSendError(t('conversation.locationOpenFailed'));
            });
          },
        })),
        {
          text: t('conversation.locationCopy'),
          onPress: () => void copyToClipboard(plainCoordinates(latitude, longitude), t('conversation.locationCopied')),
        },
        { text: t('conversation.cancel'), style: 'cancel' as const },
      ]);
    },
    [copyToClipboard, t],
  );

  /**
   * Makes a picked video ready and sends it. No warning first, unlike other
   * files: like a photo, it is cleaned of what it says about its owner.
   */
  const sendPickedVideo = useCallback(
    async (uri: string) => {
      const discard = () => void FileSystem.deleteAsync(uri, { idempotent: true });
      if (preparingVideo.current) {
        discard();
        setSendError(t('conversation.videoBusy'));
        return;
      }
      preparingVideo.current = true;
      try {
        // A little grace: a minute filmed is often a minute and a few frames.
        if ((await videoSeconds(uri)) > MAX_VIDEO_SECONDS + 1) {
          const cut = await new Promise<boolean>((resolve) =>
            Alert.alert(
              t('conversation.videoLongTitle'),
              t('conversation.videoLongBody'),
              [
                { text: t('conversation.cancel'), style: 'cancel', onPress: () => resolve(false) },
                { text: t('conversation.videoLongSend'), onPress: () => resolve(true) },
              ],
              { cancelable: true, onDismiss: () => resolve(false) },
            ),
          );
          if (!cut) {
            discard();
            return;
          }
        }
        setVideoProgress(0);
        const video = await prepareVideo(uri, setVideoProgress);
        setVideoProgress(null);
        // Left meanwhile: nobody is there to see it go, so it does not.
        if (!onScreen.current) {
          await FileSystem.deleteAsync(video.uri, { idempotent: true });
          return;
        }
        // Not waited for: another video may be prepared while this one goes up.
        void sendPickedFile(video);
      } catch (error) {
        discard();
        if ((error as { code?: string }).code !== 'ERR_VIDEO_CANCELLED') {
          console.error('[ConversationScreen] could not prepare the video', error);
          setSendError(t('conversation.videoPrepareFailed'));
        }
      } finally {
        preparingVideo.current = false;
        setVideoProgress(null);
      }
    },
    [sendPickedFile, t],
  );

  // A file on screen goes when its message does, and makes way for a call,
  // whose screen would otherwise be hidden behind it.
  useEffect(() => {
    const id = openedFileMessage.current;
    if (id === null || messages.some((message) => message.id === id)) return;
    openedFileMessage.current = null;
    closeFile();
  }, [messages]);
  useEffect(() => {
    const stop = useCallStore.subscribe((now, before) => {
      if (now.phase !== 'idle' && before.phase === 'idle') closeFile();
    });
    return () => {
      stop();
      if (openedFileMessage.current !== null) closeFile();
    };
  }, []);

  // Leaving the conversation gives up a video still being prepared.
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
      if (preparingVideo.current) cancelCompression();
    };
  }, []);

  /** Takes a photo or films, or lets the person choose either, and sends it. */
  const sendImage = useCallback(
    async (source: 'camera' | 'film' | 'library') => {
      setSendError(null);
      // The camera would take the microphone from the call.
      if (source === 'film' && useCallStore.getState().phase !== 'idle') {
        setSendError(t('conversation.videoDuringCall'));
        return;
      }

      let picked: Awaited<ReturnType<typeof pickImage>>;
      try {
        picked =
          source === 'film'
            ? await pickImage('camera', { video: true })
            : await pickImage(source, { video: source === 'library' });
      } catch (error) {
        console.error('[ConversationScreen] could not open the picker', error);
        setSendError(t('conversation.imagePickFailed'));
        return;
      }
      if (picked.kind === 'cancelled') return;
      if (picked.kind === 'denied') {
        if (!picked.canAskAgain) {
          // Same rule as the microphone: the way to Settings is offered only
          // after an earlier refusal, never in answer to one just given.
          Alert.alert(t('permissions.cameraBlockedTitle'), t('permissions.cameraBlockedBody'), [
            { text: t('conversation.cancel'), style: 'cancel' },
            { text: t('permissions.openSettings'), onPress: () => void Linking.openSettings() },
          ]);
        } else {
          setSendError(t('conversation.cameraDenied'));
        }
        return;
      }
      if (picked.kind === 'pickedVideo') {
        await sendPickedVideo(picked.uri);
        return;
      }
      await sendPickedImage(picked);
    },
    [sendPickedImage, sendPickedVideo, t],
  );

  const sendSharedImage = useCallback(() => {
    const image = sharedImageRef.current;
    if (!image) return;
    // Handed over before sending, so the cleanup above does not delete the
    // file the send is still reading. The send deletes it itself.
    sharedImageRef.current = null;
    setSharedImage(null);
    void sendPickedImage(image);
  }, [sendPickedImage]);

  const chooseImageSource = useCallback(() => {
    showMenu(t('conversation.attachTitle'), undefined, [
      { text: t('conversation.attachCamera'), onPress: () => void sendImage('camera') },
      ...(videoIsAvailable ? [{ text: t('conversation.attachFilm'), onPress: () => void sendImage('film') }] : []),
      { text: t('conversation.attachLibrary'), onPress: () => void sendImage('library') },
      { text: t('conversation.attachFile'), onPress: () => void sendFile() },
      { text: t('conversation.attachLocation'), onPress: () => void sendLocation() },
      { text: t('conversation.cancel'), style: 'cancel' },
    ]);
  }, [sendImage, sendFile, sendLocation, t]);

  const startRecording = useCallback(async () => {
    // Checked before asking, to tell "never asked" from "already refused".
    // iOS shows its prompt once; after a refusal, asking again returns denied
    // silently and the only way back is the Settings app.
    const before = await getRecordingPermissionsAsync();
    const permission = before.granted ? before : await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      if (!before.canAskAgain) {
        // Refused on an earlier occasion, so offer the way back. Deliberately
        // not after a refusal given just now: answering a fresh "no" with a
        // button to go and change it would be pressing the person to
        // reconsider, which App Store guideline 5.1.1(iv) rules out.
        Alert.alert(t('permissions.microphoneBlockedTitle'), t('permissions.microphoneBlockedBody'), [
          { text: t('conversation.cancel'), style: 'cancel' },
          { text: t('permissions.openSettings'), onPress: () => void Linking.openSettings() },
        ]);
      } else {
        setSendError(t('conversation.microphoneDenied'));
      }
      return;
    }
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      const recorder = new AudioModule.AudioRecorder(recorderOptions());
      recorderRef.current = recorder;
      // The part expo-audio cannot do: allowing the hands-free profile, which
      // is what makes the microphone on Bluetooth headphones usable at all.
      //
      // The order is the fix. expo-audio's recorder resets the audio session
      // with no options *when it is created* (AudioRecorder.swift), which
      // throws away the Bluetooth option -- so configuring first, as this
      // used to, was undone a moment later and the AirPods microphone was
      // never reachable. Configure after creating, before preparing: the
      // input is chosen when the recorder prepares.
      await configureForRecording();
      await recorder.prepareToRecordAsync();
      recorder.record();
      hapticStart();
      recordingStartedAt.current = Date.now();
      setRecordedSeconds(0);
      setRecording(true);
    } catch (error) {
      console.error('[ConversationScreen] failed to start recording', error);
      // Puts the session back, which also releases the screen: configuring for
      // recording pins it awake, and a start that failed half-way would
      // otherwise leave it that way until the app went to the background.
      await configureForPlayback();
      setSendError(t('conversation.recordingFailed'));
    }
  }, [t]);

  const stopRecording = useCallback(
    async (send: boolean) => {
      setRecording(false);
      setRecordedSeconds(0);
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (!recorder) return;

      try {
        await recorder.stop();
        const uri = recorder.uri;
        // Destroy the recorder and leave the recording audio mode, in that
        // order. While either survives, iOS keeps playback routed to the
        // earpiece and away from Bluetooth.
        recorder.release();
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        await configureForPlayback();
        const durationMs = Math.min(Date.now() - recordingStartedAt.current, MAX_VOICE_DURATION_MS);
        if (!uri) return;
        if (!send || durationMs < 700) {
          hapticLight();
          // Too short to be anything but a mis-tap.
          await readRecordingAndDelete(uri);
          return;
        }
        const base64 = await readRecordingAndDelete(uri);
        // Read from the ref, not the state: this callback is kept stable so
        // the recording's time limit is not restarted whenever the reply
        // changes. A voice message answers what was selected, exactly as
        // typed text does; it used to go out as a message of its own and
        // leave the "replying to" bar behind.
        const replyTo = replyToIdRef.current ?? undefined;
        setReplyToId(null);
        hapticSuccess();
        await sendVoiceMessage(base64, durationMs, undefined, replyTo);
      } catch (error) {
        console.error('[ConversationScreen] failed to finish recording', error);
        setSendError(t('conversation.recordingFailed'));
      }
    },
    [sendVoiceMessage, t],
  );

  // A recording has to end somewhere: the audio travels inside the message, so
  // there is a hard ceiling on how long it can be. Sending what was captured
  // rather than discarding it -- reaching the limit should not lose a minute
  // of someone's voice.
  useEffect(() => {
    if (!recording) return;
    const timer = setTimeout(() => {
      // Sent without being asked to: worth a different tap.
      hapticWarning();
      void stopRecording(true);
    }, MAX_VOICE_DURATION_MS);
    const tick = setInterval(
      () => setRecordedSeconds(Math.floor((Date.now() - recordingStartedAt.current) / 1000)),
      500,
    );
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [recording, stopRecording]);

  // Ends a recording that iOS is about to break, and says so.
  //
  // Two ways it happens, and both are covered because they are reported
  // differently. A call arriving or Siri taking the microphone raises an audio
  // interruption, which the native module forwards. Pressing the side button,
  // or switching apps, does not: the app simply leaves the foreground, taking
  // the audio session with it. AppState sees that one.
  //
  // What is discarded here is deliberate. Audio recorded either side of a gap
  // is still a message with a gap in it, and the person speaking has no way of
  // knowing which words were lost -- so the recording ends, nothing is sent,
  // and they are told why. That is the whole point: silence about it was the
  // bug.
  useEffect(() => {
    if (!recording) return;

    const interrupted = () => {
      void stopRecording(false);
      setSendError(t('conversation.recordingInterrupted'));
    };

    const unsubscribe = onAudioInterruption(interrupted);
    const appState = AppState.addEventListener('change', (next) => {
      // 'background' only. iOS also reports 'inactive' for things that do not
      // touch the microphone at all -- pulling down Control Center, a banner
      // arriving -- and ending someone's recording because they glanced at a
      // notification would be a worse bug than the one this fixes.
      if (next === 'background') interrupted();
    });

    return () => {
      unsubscribe();
      appState.remove();
    };
  }, [recording, stopRecording, t]);

  const setGroupMembers = useConversationsStore((state) => state.setGroupMembers);
  const removeConversation = useConversationsStore((state) => state.removeConversation);
  const clearChannel = useMessagesStore((state) => state.clearChannel);
  const isOwner = isGroup && conversation?.ownerId === getCurrentUserId();

  // Refreshed from the server rather than trusted from local state: the owner
  // may have added or removed people while this device was elsewhere, and
  // sending to a stale list means either leaving someone out or encrypting to
  // someone who is no longer there.
  const refreshMembers = useCallback(async () => {
    if (!isGroup) return;
    try {
      setGroupMembers(channelId, await fetchChannelMembers(channelId));
    } catch (error) {
      console.error('[ConversationScreen] failed to refresh members', error);
    }
  }, [isGroup, channelId, setGroupMembers]);

  useEffect(() => {
    void refreshMembers();
  }, [refreshMembers]);

  const setConversationNickname = useConversationsStore((state) => state.setConversationNickname);

  /**
   * Names the group for everyone.
   *
   * Sent as an encrypted control message, silently, so it neither appears in
   * the conversation nor makes anyone's phone buzz. Applied locally first, so
   * the owner sees the result immediately rather than waiting on a round trip.
   */
  const handleRenameGroup = useCallback(
    async (name: string) => {
      const trimmed = name.trim();
      setConversationNickname(channelId, trimmed);
      setMembersNotice(null);
      try {
        await transmit(encodePayload({ text: '', groupName: trimmed }), { silent: true });
        setMembersNotice({ kind: 'ok', text: t('conversation.groupNameSent') });
      } catch (error) {
        console.error('[ConversationScreen] failed to announce group name', error);
        // Reported inside the sheet, not behind it. sendError draws on the
        // conversation itself, which the members modal covers -- so a rename
        // that failed looked exactly like one that silently did nothing, and
        // that is how this shipped.
        setMembersNotice({ kind: 'error', text: t('conversation.groupNameFailed') });
      }
    },
    [channelId, setConversationNickname, transmit, t],
  );

  /**
   * The group's photo, for everyone (1.22.0). Sent like the name: an
   * encrypted, silent control message, applied here first. Other phones take
   * it only from the owner (messaging/ingest.ts).
   */
  const announceGroupPhoto = useCallback(
    async (photoBase64: string | undefined) => {
      await transmit(
        encodePayload({ text: '', groupPhoto: photoBase64 ? { photoBase64 } : { removed: true } }),
        { silent: true },
      );
    },
    [transmit],
  );

  const setGroupPhoto = useConversationsStore((state) => state.setGroupPhoto);
  const chooseGroupPhoto = useCallback(() => {
    const apply = (photoBase64: string | undefined) => {
      setGroupPhoto(channelId, photoBase64);
      setMembersNotice(null);
      announceGroupPhoto(photoBase64)
        .then(() => setMembersNotice({ kind: 'ok', text: t('conversation.groupPhotoSent') }))
        .catch((error) => {
          console.error('[ConversationScreen] failed to announce group photo', error);
          setMembersNotice({ kind: 'error', text: t('conversation.groupPhotoFailed') });
        });
    };
    const pick = (source: 'camera' | 'library') =>
      void pickProfilePhoto(source, 384).then((result) => {
        if (result.kind === 'picked') apply(result.photoBase64);
        else if (result.kind === 'failed') setMembersNotice({ kind: 'error', text: t('profile.photoFailed') });
      });
    showMenu(t('conversation.groupPhotoTitle'), undefined, [
      { text: t('conversation.attachCamera'), onPress: () => pick('camera') },
      { text: t('conversation.attachLibrary'), onPress: () => pick('library') },
      ...(conversation?.groupPhotoBase64
        ? [{ text: t('profile.photoRemove'), style: 'destructive' as const, onPress: () => apply(undefined) }]
        : []),
      { text: t('conversation.cancel'), style: 'cancel' as const },
    ]);
  }, [announceGroupPhoto, channelId, conversation?.groupPhotoBase64, setGroupPhoto, t]);

  const handleDeleteGroup = useCallback(() => {
    Alert.alert(t('conversation.deleteGroupTitle'), t('conversation.deleteGroupBody'), [
      { text: t('conversation.cancel'), style: 'cancel' },
      {
        text: t('conversation.deleteGroupConfirm'),
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteGroupChannel(channelId);
            clearChannel(channelId);
            removeConversation(channelId);
            setShowMembers(false);
            navigation.navigate('ConversationList');
          } catch (error) {
            setSendError(error instanceof Error ? error.message : String(error));
          }
        },
      },
    ]);
  }, [channelId, clearChannel, removeConversation, navigation, t]);

  /**
   * Adds someone, by the ID typed or pasted, or by a contact chosen from the
   * list. Errors land in the sheet: they used to go to sendError, drawn on the
   * conversation behind it, where nobody could see them.
   */
  const handleAddMember = useCallback(async (chosenId?: string) => {
    const typed = chosenId ?? newMemberId;
    if (!typed.trim()) return;
    const peerId = findPeerId(typed);
    if (!peerId) {
      setMembersNotice(null);
      setMemberNotAnId(true);
      return;
    }
    setMemberNotAnId(false);
    setMembersNotice(null);
    setAddingMember(true);
    try {
      await addGroupMember(channelId, peerId);
      setNewMemberId('');
      await refreshMembers();
      // Re-announce the name to the group. The original announcement went out
      // before this person was a member, so there was no copy encrypted for
      // them -- without this, everyone who joined later would see the group
      // unnamed while everyone else saw its name.
      const currentName = conversation?.nickname?.trim();
      if (currentName) await handleRenameGroup(currentName);
      // The photo too, for the same reason.
      if (conversation?.groupPhotoBase64) await announceGroupPhoto(conversation.groupPhotoBase64);
    } catch (error) {
      let text: string;
      if (isPeerNotFoundError(error)) text = t('peerId.notFound');
      else if (isGroupFullError(error)) text = t('peerId.groupFull');
      else if (isBlockedMemberError(error)) text = t('peerId.memberBlocked');
      else text = error instanceof Error ? error.message : String(error);
      setMembersNotice({ kind: 'error', text });
    } finally {
      setAddingMember(false);
    }
  }, [
    channelId,
    newMemberId,
    refreshMembers,
    t,
    conversation?.nickname,
    conversation?.groupPhotoBase64,
    handleRenameGroup,
    announceGroupPhoto,
  ]);

  /**
   * People this phone already talks to one-to-one, who are not in the group
   * yet: almost always who someone wants to add, and choosing them needs no ID
   * at all. Blocked people and the demo contact are left out, since the
   * server would refuse the first and the second cannot read a group.
   */
  const memberCandidates = useMemo(() => {
    if (!conversation?.isGroup) return [];
    const inGroup = new Set(groupMemberIds ?? []);
    const seen = new Set<string>();
    return allConversations.filter((other) => {
      if (other.isGroup || !other.peerUserId) return false;
      if (inGroup.has(other.peerUserId) || seen.has(other.peerUserId)) return false;
      if (other.peerUserId === DEMO_ACCOUNT_ID || blockedPeerIds.includes(other.peerUserId)) return false;
      seen.add(other.peerUserId);
      return true;
    });
  }, [allConversations, blockedPeerIds, conversation?.isGroup, groupMemberIds]);

  /**
   * Blocks one member of a group, for this device only.
   *
   * Removing a member is the owner's power and takes them out for everyone.
   * This is the other thing entirely, available to anybody: their messages
   * stop reaching you -- here and in any private conversation -- while they
   * stay in the group and are never told. Every part of that already worked;
   * group messages from a blocked sender are dropped on arrival in
   * messaging/ingest.ts. What was missing was any way to ask for it, which in
   * a group is where it is most likely to be needed.
   *
   * Reported through membersNotice, inside the sheet. sendError draws on the
   * conversation behind it, where this modal would hide it -- the same trap
   * the group rename fell into.
   */
  const handleBlockMember = useCallback(
    (peerId: string) => {
      Alert.alert(t('conversation.blockMemberTitle'), t('conversation.blockMemberBody'), [
        { text: t('conversation.cancel'), style: 'cancel' },
        {
          text: t('conversation.blockMemberConfirm'),
          style: 'destructive',
          onPress: async () => {
            setMembersNotice(null);
            try {
              const { userId } = await registerIdentity();
              await blockPeer(userId, peerId);
              addBlockedPeer(peerId);
              // Not awaited: the new key and telling contacts can take a while, and
              // blocking has already taken effect (controlMessages.ts).
              rotateKeyAfterBlock(peerId).catch((error) => console.warn('[block] key rotation failed', error));
              setMembersNotice({ kind: 'ok', text: t('conversation.blockMemberDone') });
            } catch (error) {
              console.error('[ConversationScreen] failed to block member', error);
              setMembersNotice({ kind: 'error', text: t('conversation.blockMemberFailed') });
            }
          },
        },
      ]);
    },
    [addBlockedPeer, t],
  );

  const handleRemoveMember = useCallback(
    (peerId: string) => {
      Alert.alert(t('conversation.removeMemberTitle'), peerId, [
        { text: t('conversation.cancel'), style: 'cancel' },
        {
          text: t('conversation.removeMemberConfirm'),
          style: 'destructive',
          onPress: async () => {
            try {
              await removeGroupMember(channelId, peerId);
              await refreshMembers();
            } catch (error) {
              setSendError(error instanceof Error ? error.message : String(error));
            }
          },
        },
      ]);
    },
    [channelId, refreshMembers, t],
  );

  const handleReact = useCallback(
    async (messageId: string, emoji: string) => {
      const current = messages.find((m) => m.id === messageId)?.reactions?.mine;
      // Tapping the same emoji again takes the reaction back, which is what
      // every messenger does and what people expect without being told.
      const next = current === emoji ? '' : emoji;
      hapticSelection();

      useMessagesStore.getState().applyReaction(channelId, messageId, 'mine', next);

      try {
        // silent: a reaction should not make the other phone buzz.
        await transmit(encodePayload({ text: next, reactsToMessageId: messageId }), {
          silent: true,
        });
      } catch (error) {
        console.error('[ConversationScreen] failed to send reaction', error);
        setSendError(t('conversation.reactionFailed'));
      }
    },
    [channelId, transmit, messages, t],
  );

  /** Deletes one message here and on the other phones, without asking. */
  const deleteMessageNow = useCallback(
    async (messageId: string) => {
      const target = messages.find((m) => m.id === messageId);
      // Drop it locally first: this user asked for it gone and
      // shouldn't watch it linger while the round trip happens.
      dropMessage(messageId);
      // A message that never reached the server has no row to delete,
      // and its local id is not even a uuid -- asking Postgres to
      // delete it would fail on the type, not on the lookup.
      if (messageId.startsWith('local-')) return;
      let failed = false;
      try {
        // Tell the other phones, encrypted, as a message of its
        // own: deleting the row below only reaches phones that are
        // connected right now, and one that was closed used to keep
        // its copy. This waits on the server for as long as the
        // message could still be on a phone -- its own remaining life
        // -- and no longer: after that there is nothing left to
        // delete. Silent, so nobody's phone buzzes for a deletion.
        const remaining = target ? Math.ceil((Date.parse(target.expiresAt) - Date.now()) / 1000) : 0;
        if (remaining > 0) {
          const sent = await transmit(
            encodePayload({
              // Only for builds that predate this, which would
              // otherwise show it as an empty message.
              text: t('conversation.deletedFallback'),
              deletesMessageId: messageId,
            }),
            { silent: true, lifetimeSeconds: Math.max(60, remaining) },
          );
          // Remembered so its echo from the server is recognised and
          // not decrypted -- this phone cannot decrypt what it sent.
          useMessagesStore.getState().addMessage(channelId, {
            id: sent.id,
            createdAt: sent.createdAt,
            expiresAt: sent.expiresAt,
            plaintext: '',
            isMine: true,
            isControl: true,
            deletesId: messageId,
          });
        }
      } catch (error) {
        console.error('[ConversationScreen] failed to announce a deletion', messageId, error);
        failed = true;
      }
      // Attempted either way: the server's copy should go even if the
      // phones could not be told.
      try {
        await deleteMessage(messageId);
      } catch (error) {
        console.error('[ConversationScreen] failed to delete message', messageId, error);
        failed = true;
      }
      if (failed) setLoadError(t('conversation.deleteFailed'));
    },
    [channelId, dropMessage, messages, transmit, t],
  );

  const handleDeleteMessage = useCallback(
    (messageId: string) => {
      Alert.alert(
        t('conversation.deleteTitle'),
        t('conversation.deleteMessageBody'),
        [
          { text: t('conversation.cancel'), style: 'cancel' },
          {
            text: t('conversation.deleteConfirm'),
            style: 'destructive',
            onPress: () => void deleteMessageNow(messageId),
          },
        ],
      );
    },
    [deleteMessageNow, t],
  );

  // A screenshot taken while this conversation is on screen is announced to
  // everyone in it, as a line of its own. Deliberately a courtesy rather than
  // a protection, and the notice says no more than it can: iOS reports a
  // screenshot only after it has been taken, and a second phone's camera is
  // never detected at all. What it does give people is the knowledge that a
  // screenshot here is not silent -- which is most of the deterrent.
  //
  // iOS only: Android blocks screenshots outright (useScreenshotProtection),
  // and its listener would need a storage permission.
  //
  // Only while this screen is the one in front and the app is active, so a
  // screenshot of something else never lands in this conversation. At most
  // one notice per few seconds: a burst of screenshots is one fact.
  const lastScreenshotNoticeAt = useRef(0);

  // Android: screenshots and screen recording are blocked outright while a
  // conversation is in front (FLAG_SECURE), whatever the app-wide setting in
  // useScreenshotProtection says. Android can do this, so it does rather
  // than announce (Bruno, 2026-11-29). Its own key, so leaving the
  // conversation releases only this and never the app-wide setting.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const key = `seixo-conversation-${channelId}`;
    const protect = () => {
      ScreenCapture.preventScreenCaptureAsync(key).catch((error) =>
        console.warn('[screen] could not block captures in the conversation', error),
      );
    };
    const release = () => {
      ScreenCapture.allowScreenCaptureAsync(key).catch(() => undefined);
    };
    if (navigation.isFocused()) protect();
    const offFocus = navigation.addListener('focus', protect);
    const offBlur = navigation.addListener('blur', release);
    return () => {
      offFocus();
      offBlur();
      release();
    };
  }, [channelId, navigation]);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const subscription = ScreenCapture.addScreenshotListener(() => {
      if (!navigation.isFocused() || AppState.currentState !== 'active') return;
      const now = Date.now();
      if (now - lastScreenshotNoticeAt.current < 5000) return;
      lastScreenshotNoticeAt.current = now;

      const localId = `local-${now}-${Math.random().toString(36).slice(2, 10)}`;
      addMessage(channelId, {
        id: localId,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + ttlSeconds * 1000).toISOString(),
        plaintext: '',
        isMine: true,
        notice: 'screenshot',
      });
      // Silent: it waits in the conversation rather than buzzing anyone.
      transmit(encodePayload({ text: t('conversation.screenshotFallback'), screenshot: true }), { silent: true })
        .then((sent) =>
          replaceMessage(channelId, localId, {
            id: sent.id,
            createdAt: sent.createdAt,
            expiresAt: new Date(Date.parse(sent.createdAt) + ttlSeconds * 1000).toISOString(),
            plaintext: '',
            isMine: true,
            notice: 'screenshot',
          }),
        )
        .catch((error) => {
          // Not sent, so not shown: a notice here claiming the others were
          // told, when they were not, would be the one dishonest outcome.
          console.error('[ConversationScreen] could not announce a screenshot', error);
          removeMessage(channelId, localId);
        });
    });
    return () => subscription.remove();
  }, [navigation, channelId, ttlSeconds, addMessage, replaceMessage, removeMessage, transmit, t]);

  // Long-press used to delete outright. Now that there are two things you can
  // do to a message it opens a menu instead -- deleting is destructive and
  // should not sit one tap away from replying.
  // The long-press menu (components/MessageMenu.tsx). Each bubble registers
  // itself here so the menu can lift the message from where it is on screen.
  const bubbleRefs = useRef(new Map<string, View>());
  const [menuFor, setMenuFor] = useState<{ message: DecryptedMessage; anchor: MessageMenuAnchor } | null>(null);
  // Messages waiting for the person to choose where to forward them.
  const [forwardItems, setForwardItems] = useState<ForwardItem[] | null>(null);
  // Selection mode: tapping a message marks it, and the bar at the bottom
  // acts on all of them at once. Null when not selecting.
  const [selectedIds, setSelectedIds] = useState<Set<string> | null>(null);
  const toggleSelected = useCallback((id: string) => {
    setSelectedIds((current) => {
      if (!current) return current;
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next.size > 0 ? next : null;
    });
  }, []);

  const handleMessageActions = useCallback(
    (messageId: string) => {
      const message = messages.find((m) => m.id === messageId);
      if (!message) return;
      hapticLight();
      const node = bubbleRefs.current.get(messageId);
      if (!node) {
        setMenuFor({ message, anchor: { x: 16, y: 200, width: 0, height: 0 } });
        return;
      }
      node.measureInWindow((x, y, width, height) => {
        setMenuFor({ message, anchor: { x, y, width, height } });
      });
    },
    [messages],
  );

  const closeMenuThen = useCallback((run: () => void) => {
    setMenuFor(null);
    // After the menu's own fade: on iOS an alert or another sheet asked for
    // while a modal is still closing is silently dropped.
    setTimeout(run, 260);
  }, []);

  const menuItems = useMemo((): MessageMenuItem[] => {
    if (!menuFor) return [];
    const message = menuFor.message;
    const messageId = message.id;
    const isLocal = messageId.startsWith('local-');
    // Editing is offered only for your own messages that actually reached
    // the server. Editing one that never arrived is just typing it again,
    // and there is nothing on the other side to correct. Not for voice,
    // images, files, places or stickers: there is no text of their own to
    // change, and an edit would replace them with an empty message.
    const canEdit =
      message.isMine === true &&
      !isLocal &&
      !message.audioBase64 &&
      !message.image &&
      !message.file &&
      !message.location &&
      !message.sticker;
    const icon = (Icon: typeof ReplyIcon) => (color: string) => <Icon size={20} color={color} />;
    const items: MessageMenuItem[] = [
      {
        key: 'reply',
        label: t('conversation.reply'),
        icon: icon(ReplyIcon),
        onPress: () => closeMenuThen(() => setReplyToId(messageId)),
      },
    ];
    if (message.image?.sticker && message.image.fileName) {
      const image = message.image;
      items.push({
        key: 'add-sticker',
        label: t('conversation.stickerAddToMine'),
        icon: icon(SmileIcon),
        onPress: () =>
          closeMenuThen(() => {
            makeSticker(imageUri(image.fileName as string), image.width, image.height)
              .then(() => Alert.alert(t('conversation.stickerAdded')))
              .catch((error) => {
                console.warn('[ConversationScreen] could not add the sticker', error);
                Alert.alert(t('conversation.stickerFailed'));
              });
          }),
      });
    }
    // Only plain files: photos and video messages have no way out on purpose.
    if (message.file?.fileName && !message.file.video && message.file.state !== 'uploading') {
      const { fileName, mimeType } = message.file;
      items.push({
        key: 'share-file',
        label: t('conversation.fileShare'),
        icon: icon(ShareIcon),
        onPress: () =>
          closeMenuThen(() => {
            shareFile(fileName, mimeType).catch((error) => {
              console.error('[ConversationScreen] could not share the file', error);
              setSendError(t('conversation.fileOpenFailed'));
            });
          }),
      });
    }
    const forwardable = forwardItemFor(message);
    if (forwardable) {
      items.push({
        key: 'forward',
        label: t('conversation.forward'),
        icon: icon(ForwardIcon),
        onPress: () => closeMenuThen(() => setForwardItems([forwardable])),
      });
    }
    items.push({
      key: 'select',
      label: t('conversation.select'),
      icon: icon(SelectIcon),
      onPress: () => closeMenuThen(() => setSelectedIds(new Set([messageId]))),
    });
    // Not offered for a voice message, whose text is empty: a menu item that
    // copies nothing is worse than no menu item.
    if (message.plaintext?.trim()) {
      items.push({
        key: 'copy',
        label: t('conversation.copy'),
        icon: icon(CopyIcon),
        onPress: () =>
          closeMenuThen(() => void copyToClipboard(message.plaintext, t('conversation.messageCopied'))),
      });
    }
    if (canEdit) {
      items.push({
        key: 'edit',
        label: t('conversation.edit'),
        icon: icon(PencilIcon),
        onPress: () =>
          closeMenuThen(() => {
            setEditingId(messageId);
            setReplyToId(null);
            setInputText(message.plaintext ?? '');
            inputRef.current?.focus();
          }),
      });
    }
    // Only for a message that reached the server; a local one has nothing
    // there to show.
    if (!isLocal) {
      items.push({
        key: 'server',
        label: t('conversation.serverView'),
        icon: icon(ServerIcon),
        onPress: () =>
          closeMenuThen(() =>
            navigation.navigate('MessageServerView', {
              messageId,
              isMine: message.isMine === true,
              sentAt: message.createdAt,
              attachment: message.file ? 'file' : message.image ? 'photo' : undefined,
              // A one-to-one conversation marked local has carried messages
              // through mailboxes; one that is not cannot have. Groups can
              // go either way message by message, and the phone does not
              // keep which, so they are left undecided.
              throughMailbox: !isGroup && (isLocalOnlyConversationId(channelId) || conversation?.local === true),
            }),
          ),
      });
    }
    if (message.isMine !== true && !message.notice && !isLocal) {
      items.push({
        key: 'report',
        label: t('conversation.reportMessage'),
        icon: icon(FlagIcon),
        onPress: () => closeMenuThen(() => handleReportMessage(message)),
      });
    }
    items.push({
      key: 'delete',
      label: t('conversation.deleteConfirm'),
      icon: icon(TrashIcon),
      destructive: true,
      onPress: () => closeMenuThen(() => handleDeleteMessage(messageId)),
    });
    return items;
  }, [
    menuFor,
    closeMenuThen,
    copyToClipboard,
    handleDeleteMessage,
    handleReportMessage,
    navigation,
    t,
    isGroup,
    channelId,
    conversation?.local,
  ]);

  // The message as it looked, lifted above the frosted screen. A copy rather
  // than the real bubble: drawn again here, so the long text, a photo or a
  // voice message become their one-line description.
  const menuPreview = menuFor ? (
    menuFor.message.sticker && hasSticker(menuFor.message.sticker) ? (
      <StickerView id={menuFor.message.sticker} size={120} />
    ) : (
      <View
        style={[
          styles.messageBubble,
          { maxWidth: '100%' },
          menuFor.message.isMine === true
            ? [styles.messageBubbleMine, { backgroundColor: colors.accent }]
            : [styles.messageBubbleTheirs, { backgroundColor: colors.surface }],
        ]}
      >
        <Text style={{ color: menuFor.message.isMine === true ? colors.onAccent : colors.textPrimary, fontSize: 16 }}>
          {quotePreview(menuFor.message, t)}
        </Text>
      </View>
    )
  ) : null;

  // Lets an arriving notification know it has nothing to announce while this
  // conversation is being read. Cleared on the way out, so leaving the screen
  // restores normal notifications immediately.
  useEffect(() => {
    setActiveConversation(channelId);
    return () => setActiveConversation(null);
  }, [channelId]);

  // Everything visible here is read by definition. Re-running as `messages`
  // changes covers the message that arrives while the user is looking at the
  // conversation, which must not leave an unread badge behind.
  //
  // The newest message's time is passed so the store can tell a call that
  // changes something from one that does not. A catch-up burst calls this
  // once per message ingested, and every write from inside an effect counts
  // towards React's nested-update limit -- fifty of them in a chain is a
  // crash, which is what a notification opened onto a pile of messages used
  // to produce.
  // Compared as instants, not as strings. Timestamps reach this app in two
  // shapes -- the server's "+00:00" and this device's "Z" -- and "+" sorts
  // before "Z", so comparing the text would call an older message the newest
  // one and leave a conversation you are looking at marked unread.
  const newestMessageAt = messages.length
    ? messages.reduce(
        (latest, m) => (Date.parse(m.createdAt) > Date.parse(latest) ? m.createdAt : latest),
        messages[0].createdAt,
      )
    : undefined;
  useEffect(() => {
    markConversationRead(channelId, newestMessageAt);
  }, [channelId, newestMessageAt, markConversationRead]);

  // A safety-net fetch, not the main delivery path: useMessageSync (App.tsx)
  // already subscribes to every conversation and ingests as messages arrive.
  // This only covers the case where that subscription dropped without the app
  // restarting, so opening a conversation still catches up.
  useEffect(() => {
    let cancelled = false;

    fetchMessages(channelId, (id) => alreadyHaveMessage(channelId, id))
      .then((fetched) => {
        if (cancelled) return;
        fetched.forEach((message) =>
          ingestFetchedMessage(channelId, peerUserId, message, getCurrentUserId() ?? undefined),
        );
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : String(error));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [channelId, peerUserId]);

  // The quoted message is resolved here, not carried inside the reply, so a
  // quote can never show text that has already expired. Returning undefined
  // is a real outcome, not an error: the original may have expired, been
  // deleted, or never have reached this device.
  const findQuoted = useCallback(
    (id: string | null | undefined) =>
      id ? orderedMessages.find((message) => message.id === id) : undefined,
    [orderedMessages],
  );

  const scrollToMessage = useCallback(
    (id: string) => {
      const index = orderedMessages.findIndex((message) => message.id === id);
      if (index < 0) return;
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
    },
    [orderedMessages],
  );

  /**
   * Puts the message on screen first, then sends it.
   *
   * It used to be the other way round -- the message only appeared once the
   * server had accepted it -- which meant a failed send produced no message at
   * all, just a line of red text, and the only copy of what you wrote was
   * whatever was left in the input box. Showing it immediately with a state
   * attached is both more honest and more useful: a failed message is still
   * there, still readable, and can be retried.
   */
  const deliver = useCallback(
    async (
      localId: string,
      text: string,
      replyTo: string | undefined,
      messageTtl: number,
      preview?: LinkPreview,
      forwarded?: boolean,
    ) => {
      try {
        const { id, createdAt, expiresAt } = await transmit(
          // The lifetime rides inside the encryption whenever it differs from
          // the conversation's, so the recipient's copy expires with the
          // sender's rather than outliving it.
          encodePayload({
            forwarded,
            text,
            replyToId: replyTo,
            localTtlSeconds: messageTtl === ttlSeconds ? undefined : messageTtl,
            linkPreview: preview,
          }),
          { serverTtlSeconds: messageTtl },
        );
        replaceMessage(channelId, localId, {
          id,
          createdAt,
          expiresAt,
          plaintext: text,
          isMine: true,
          forwarded,
          replyToId: replyTo,
          linkPreview: preview,
          status: 'sent',
        });
        scheduleExpiry(id, expiresAt);
      } catch (error) {
        setMessageStatus(channelId, localId, 'failed');
        if (error instanceof EmptyGroupError) {
          setSendError(t('conversation.emptyGroupNotice'));
        } else if (isUntrustedIdentityError(error)) {
          setSendSecurityWarning(t('conversation.securityWarningSend', { peerId: peerUserId }));
        }
        console.error('[ConversationScreen] failed to send message', error);
      }
    },
    [channelId, transmit, ttlSeconds, replaceMessage, setMessageStatus, scheduleExpiry, t],
  );

  const handleSend = async () => {
    const text = inputText.trim();
    if (!text || sending) return;

    setSending(true);
    setSendError(null);

    if (editingId) {
      const editedAt = new Date().toISOString();
      // Applied locally first: the sender should see their correction
      // immediately, exactly like a normal send.
      applyEdit(channelId, editingId, text, editedAt);
      setInputText('');
      setEditingId(null);
      setSending(false);
      inputRef.current?.focus();

      try {
        await transmit(encodePayload({ text, editsMessageId: editingId }));
      } catch (error) {
        console.error('[ConversationScreen] failed to send edit', error);
        setSendError(t('conversation.editFailed'));
      }
      return;
    }

    // Local only, and never sent anywhere: the server assigns the real id.
    // Prefixed so it can never be mistaken for one.
    const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const replyTo = replyToId ?? undefined;
    const messageTtl = oneOffTtlSeconds ?? ttlSeconds;
    // Only a finished preview of a link still in the text goes with it; a
    // send never waits for one.
    const preview = linkPreview && text.includes(linkPreview.url) ? linkPreview : undefined;

    addMessage(channelId, {
      id: localId,
      createdAt: new Date().toISOString(),
      // A guess until the server rules. It only affects the countdown shown
      // for the second or two before the real value arrives.
      expiresAt: new Date(Date.now() + messageTtl * 1000).toISOString(),
      plaintext: text,
      isMine: true,
      replyToId: replyTo,
      linkPreview: preview,
      status: 'sending',
    });
    setInputText('');
    setLinkPreview(null);
    setDismissedLinkUrl(null);
    setOneOffTtlSeconds(null);
    setReplyToId(null);
    setSending(false);
    // Belt and braces alongside keeping the field editable: whatever else
    // steals the focus, the keyboard should be where the user left it.
    inputRef.current?.focus();

    await deliver(localId, text, replyTo, messageTtl, preview);
  };

  // Always confirms, and always shows the full address. A link in a message
  // came from someone else, and the text of a link never has to match where it
  // goes -- seeing the real destination before leaving the app is the only
  // defence the reader has. Opening it hands the site this device's IP, which
  // is a choice worth making deliberately rather than by a stray tap.
  const handleOpenLink = useCallback(
    (url: string) => {
      Alert.alert(t('conversation.openLinkTitle'), url, [
        { text: t('conversation.cancel'), style: 'cancel' },
        {
          // Copying is the safer half of this dialog: it takes the address
          // without handing the site this device's IP.
          text: t('conversation.copyLink'),
          onPress: () => void copyToClipboard(url, t('conversation.linkCopied')),
        },
        {
          text: t('conversation.openLinkConfirm'),
          onPress: () => {
            Linking.openURL(url).catch((error) => {
              console.error('[ConversationScreen] failed to open link', error);
              setSendError(t('conversation.openLinkFailed'));
            });
          },
        },
      ]);
    },
    [copyToClipboard, t],
  );

  const handleRetry = useCallback(
    (message: DecryptedMessage) => {
      // A voice message goes again as a voice message. Retrying used to
      // resend `plaintext`, which is empty for a recording -- so it went out,
      // to both phones, as a blank bubble, and the recording was never sent.
      if (message.audioBase64) {
        void sendVoiceMessage(message.audioBase64, message.audioDurationMs ?? 0, message.id, message.replyToId);
        return;
      }
      // Nothing to resend. Never reached today (images have no retry, and
      // every other failed message has text), but an empty message must not
      // be the thing that goes out if that ever changes.
      if (!message.plaintext.trim()) return;
      setMessageStatus(channelId, message.id, 'sending');
      void deliver(message.id, message.plaintext, message.replyToId, ttlSeconds, message.linkPreview);
    },
    [channelId, deliver, sendVoiceMessage, ttlSeconds, setMessageStatus],
  );

  /**
   * Sends one forwarded message here, through the same path as if it had
   * been written here (messaging/forward.ts). A photo or file is copied out
   * of the opened files first: the send consumes the file it is given.
   */
  const sendForwarded = useCallback(
    async (item: ForwardItem) => {
      switch (item.kind) {
        case 'text': {
          const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
          addMessage(channelId, {
            id: localId,
            createdAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
            plaintext: item.text,
            isMine: true,
            forwarded: true,
            linkPreview: item.linkPreview,
            status: 'sending',
          });
          await deliver(localId, item.text, undefined, ttlSeconds, item.linkPreview, true);
          return;
        }
        case 'sticker':
          await sendSticker(item.sticker, true);
          return;
        case 'location':
          await sendLocationNow(
            { latitude: item.latitude, longitude: item.longitude, accuracyMeters: item.accuracyMeters },
            true,
          );
          return;
        case 'voice':
          await sendVoiceMessage(item.audioBase64, item.durationMs, undefined, undefined, true);
          return;
        case 'image': {
          const copy = `${FileSystem.cacheDirectory}forward-${Date.now()}${item.sticker ? '.png' : item.animated ? '.gif' : '.jpg'}`;
          await FileSystem.copyAsync({ from: imageUri(item.fileName), to: copy });
          await sendPickedImage({ uri: copy, width: item.width, height: item.height }, true, item.sticker);
          return;
        }
        case 'file': {
          const directory = `${FileSystem.cacheDirectory}forward-${Date.now()}/`;
          await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
          const copy = directory + item.name.replace(/[/\\]/g, '_');
          await FileSystem.copyAsync({ from: imageUri(item.fileName), to: copy });
          await sendPickedFile(
            { uri: copy, name: item.name, size: item.size, mimeType: item.mimeType, video: item.video },
            true,
          );
          return;
        }
      }
    },
    [channelId, ttlSeconds, addMessage, deliver, sendSticker, sendLocationNow, sendVoiceMessage, sendPickedImage, sendPickedFile],
  );

  // Arriving here with messages to forward: sent once, in order, and the
  // parameter cleared so going back and forth does not send them again.
  const forwardedHandled = useRef<ForwardItem[] | null>(null);
  useEffect(() => {
    if (!forwardedParam?.length || forwardedHandled.current === forwardedParam) return;
    forwardedHandled.current = forwardedParam;
    navigation.setParams({ forwarded: undefined });
    void (async () => {
      for (const item of forwardedParam) {
        try {
          await sendForwarded(item);
        } catch (error) {
          console.error('[ConversationScreen] failed to forward', item.kind, error);
          setSendError(t('conversation.forwardFailed'));
        }
      }
    })();
  }, [forwardedParam, navigation, sendForwarded, t]);

  const selectedMessages = useMemo(
    () =>
      selectedIds
        ? messages
            .filter((m) => selectedIds.has(m.id))
            .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
        : [],
    [messages, selectedIds],
  );
  const selectedForwardable = selectedMessages
    .map(forwardItemFor)
    .filter((item): item is ForwardItem => item !== null);

  const copySelected = useCallback(() => {
    const text = selectedMessages
      .map((m) => m.plaintext.trim())
      .filter(Boolean)
      .join('\n\n');
    setSelectedIds(null);
    if (text) void copyToClipboard(text, t('conversation.messagesCopied'));
  }, [selectedMessages, copyToClipboard, t]);

  const deleteSelected = useCallback(() => {
    const ids = selectedMessages.map((m) => m.id);
    Alert.alert(
      t('conversation.deleteSelectedTitle', { count: ids.length }),
      t('conversation.deleteMessageBody'),
      [
        { text: t('conversation.cancel'), style: 'cancel' },
        {
          text: t('conversation.deleteConfirm'),
          style: 'destructive',
          onPress: () => {
            setSelectedIds(null);
            void (async () => {
              for (const id of ids) await deleteMessageNow(id);
            })();
          },
        },
      ],
    );
  }, [selectedMessages, deleteMessageNow, t]);

  const forwardTargets = useMemo(
    () => allConversations.filter((c) => c.channelId !== channelId),
    [allConversations, channelId],
  );

  return (
    // A plain view with a spacer at the bottom, rather than
    // KeyboardAvoidingView -- see hooks/useKeyboardSpacer for what that one
    // does wrong. It also drops the header-height offset this used to need:
    // the spacer lives inside the layout, so the bar sits exactly the
    // keyboard's height above the bottom of the screen with nothing to
    // correct for.
    <View style={styles.flex}>
      {/* Bottom edge only. The navigation header already occupies the space
          the top inset is for, and padding it a second time left a band of
          empty screen above the disappearing-message row -- which is why that
          setting sat far lower than it should. */}
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['bottom']}>
        {/* First, so everything else is drawn over it. */}
        {showBackdrop ? <ChatBackdrop /> : null}
        {loadError ? (
          <Text style={[styles.errorText, { color: colors.danger }]}>{loadError}</Text>
        ) : null}

        {isGroup && (groupMemberIds?.length ?? 0) <= 1 ? (
          <View style={[styles.securityWarning, { backgroundColor: colors.surfaceAlt, borderColor: colors.accent }]}>
            <Text style={[styles.securityWarningText, { color: colors.textSecondary }]}>
              {t('conversation.emptyGroupNotice')}
            </Text>
          </View>
        ) : null}

        {securityWarning ? (
          <View style={[styles.securityWarning, { backgroundColor: colors.surfaceAlt, borderColor: colors.danger }]}>
            <Text style={[styles.securityWarningText, { color: colors.danger }]}>{securityWarning}</Text>
          </View>
        ) : null}

        {/* A band of its own, a shade off the page, so the disappearing timer
            reads as a setting that governs the conversation rather than as
            the first thing in it. */}
        <View style={[styles.ttlBar, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
        <Text style={[styles.ttlLabel, { color: colors.textSecondary }]}>
          {t('conversation.ttlLabel')}
        </Text>

        <View style={styles.ttlRow}>
          {TTL_OPTIONS.map((option) => {
            const selected = option.seconds === ttlSeconds;
            return (
              <Pressable
                key={option.seconds}
                onPress={() => setConversationTtl(channelId, option.seconds)}
                style={[
                  styles.ttlChip,
                  {
                    // Surface, not surfaceAlt: that is the band's own colour
                    // now, and a chip painted in it would vanish into it.
                    backgroundColor: selected ? colors.accent : colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={{ color: selected ? colors.onAccent : colors.textSecondary, fontSize: 12 }}>
                  {t(`conversation.ttl.${option.key}`)}
                </Text>
              </Pressable>
            );
          })}
        </View>
        </View>

        {/* Inverted, which is how chat lists solve "always show the newest".
            The list is rendered bottom-up, so it opens at the most recent
            message and stays pinned there as messages arrive -- with no
            scrollToEnd() calls, and, importantly, without yanking the view
            away from someone who has scrolled up to read older messages.

            The empty state is a sibling branch rather than
            ListEmptyComponent for two reasons: an inverted list flips its
            children, so a placeholder inside it renders upside down; and
            rendering exactly one of the two means the list can safely take
            `flex: 1` without competing with the placeholder for height. */}
        {orderedMessages.length === 0 ? (
          <View style={[styles.messages, styles.emptyConversation]}>
            <PebbleMascot mood="lock" size={110} accent={colors.accent} />
            {!isGroup && conversationName ? (
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                {t('conversation.emptyTitle', { name: conversationName })}
              </Text>
            ) : null}
            <Text style={[styles.placeholder, { color: colors.textSecondary }]}>
              {t('conversation.emptyState')}
            </Text>
          </View>
        ) : (
        <FlatList
          ref={listRef}
          data={orderedMessages}
          inverted
          style={styles.flex}
          // Jumping to a quoted message can target one that has not been
          // rendered yet, which throws unless handled. Silently ignoring is
          // right here: failing to scroll is a much smaller problem than
          // crashing, and the message is still reachable by hand.
          onScrollToIndexFailed={() => {}}
          // Without this, the first tap anywhere in the list is swallowed to
          // dismiss the keyboard -- so long-pressing a message to reply while
          // typing would need two attempts.
          keyboardShouldPersistTaps="handled"
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.messagesContent}
          renderItem={({ item, index }) =>
            item.notice === 'call' && item.call ? (
              // Holding a call's line offers Report and Block, as for a message:
              // the call itself left nothing else to point at.
              <Pressable
                style={styles.noticeRow}
                onLongPress={() =>
                  showActionSheet(
                    [
                      { label: t('conversation.reportButton'), run: handleReport },
                      { label: t('conversation.blockButton'), run: handleBlock, destructive: true },
                    ],
                    t('conversation.cancel'),
                  )
                }
              >
                <Text
                  style={[
                    styles.noticeText,
                    { color: item.call.outcome === 'missed' && !item.isMine ? colors.danger : colors.textSecondary },
                  ]}
                >
                  {callNoticeText(t, item.isMine === true, item.call)}
                  {' · '}
                  {formatSentAt(item.createdAt)}
                </Text>
              </Pressable>
            ) : item.notice === 'screenshot' ? (
              <View style={styles.noticeRow}>
                <Text style={[styles.noticeText, { color: colors.textSecondary }]}>
                  {item.isMine === true
                    ? t('conversation.screenshotNoticeMine')
                    : t('conversation.screenshotNoticeTheirs', {
                        name:
                          (isGroup
                            ? item.senderUserId && personName(allConversations, contactNames, item.senderUserId)
                            : conversationName) || t('conversation.screenshotSomeone'),
                      })}
                  {' · '}
                  {formatSentAt(item.createdAt)}
                </Text>
              </View>
            ) : (
            <View
              style={
                selectedIds
                  ? [styles.selectingRow, selectedIds.has(item.id) && { backgroundColor: colors.accent + '22' }]
                  : null
              }
            >
            {/* In a group, who wrote it as a face beside the bubble (2.0.x),
                on the last of their run of messages; the others in the run
                keep the same indent. The list is newest first, so the newer
                neighbour is the previous item. */}
            <View style={isGroup && item.isMine !== true && item.senderUserId ? styles.groupMessageRow : null}>
            {isGroup && item.isMine !== true && item.senderUserId ? (
              orderedMessages[index - 1]?.senderUserId !== item.senderUserId ||
              orderedMessages[index - 1]?.isMine === true ||
              Boolean(orderedMessages[index - 1]?.notice) ? (
                <GroupSenderFace
                  userId={item.senderUserId}
                  name={personName(allConversations, contactNames, item.senderUserId) ?? null}
                  dark={colorScheme === 'dark'}
                  onPress={() => askToNamePerson(item.senderUserId as string)}
                  accessibilityLabel={
                    personName(allConversations, contactNames, item.senderUserId) ?? `${item.senderUserId.slice(0, 8)}…`
                  }
                />
              ) : (
                <View style={styles.groupFaceSpace} />
              )
            ) : null}
            <Pressable
              ref={(node) => {
                if (node) bubbleRefs.current.set(item.id, node as unknown as View);
                else bubbleRefs.current.delete(item.id);
              }}
              onLongPress={() => handleMessageActions(item.id)}
              delayLongPress={350}
              style={[
                styles.messageBubble,
                item.isMine === true
                  ? [styles.messageBubbleMine, { backgroundColor: colors.accent }]
                  : [styles.messageBubbleTheirs, { backgroundColor: colors.surface }],
                // A sticker stands on its own, with no bubble behind it.
                (item.sticker && hasSticker(item.sticker)) || item.image?.sticker || jumboSize(item) !== null
                  ? styles.stickerBubble
                  : null,
                isGroup && item.isMine !== true && item.senderUserId ? styles.groupBubble : null,
              ]}
            >
              {item.forwarded ? (
                <View style={styles.forwardedLabel}>
                  <ForwardIcon size={13} color={item.isMine === true && !item.sticker && !item.image?.sticker && jumboSize(item) === null ? colors.onAccent : colors.textSecondary} />
                  <Text
                    style={[
                      styles.forwardedText,
                      { color: item.isMine === true && !item.sticker && !item.image?.sticker && jumboSize(item) === null ? colors.onAccent : colors.textSecondary },
                    ]}
                  >
                    {t('conversation.forwardedLabel')}
                  </Text>
                </View>
              ) : null}
              {/* In a group, who wrote it: above the first of a run of messages
                  from the same person (the list is newest first, so the older
                  neighbour is the next item). Their name on this phone, or the
                  start of their id, in a colour of their own. Tapping it offers
                  to name them. */}
              {isGroup && item.isMine !== true && item.senderUserId &&
              (orderedMessages[index + 1]?.senderUserId !== item.senderUserId ||
                orderedMessages[index + 1]?.isMine === true ||
                Boolean(orderedMessages[index + 1]?.notice)) ? (
                <View style={styles.senderNameRow}>
                  <Pressable onPress={() => askToNamePerson(item.senderUserId as string)} hitSlop={6} style={styles.senderNamePress}>
                    <Text
                      style={[
                        styles.senderName,
                        { color: avatarColorFor(item.senderUserId, colorScheme === 'dark').foreground },
                      ]}
                      numberOfLines={1}
                    >
                      {personName(allConversations, contactNames, item.senderUserId) ??
                        `${item.senderUserId.slice(0, 8)}…`}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
              {item.replyToId ? (
                <Pressable
                  onPress={() => scrollToMessage(item.replyToId as string)}
                  style={[
                    styles.quoteBlock,
                    {
                      borderLeftColor: item.isMine === true ? colors.onAccent : colors.accent,
                      backgroundColor: item.isMine === true ? colors.accentPressed : colors.surface,
                    },
                  ]}
                >
                  <Text
                    numberOfLines={2}
                    style={[
                      styles.quoteText,
                      {
                        color: item.isMine === true ? colors.onAccent : colors.textSecondary,
                      },
                      !findQuoted(item.replyToId) && styles.quoteMissing,
                    ]}
                  >
                    {quotePreview(findQuoted(item.replyToId), t)}
                  </Text>
                </Pressable>
              ) : null}

              {item.sticker && hasSticker(item.sticker) ? (
                <View accessible accessibilityLabel={`${t('conversation.stickerLabel')} ${item.plaintext}`}>
                  <StickerView id={item.sticker} size={132} />
                </View>
              ) : item.image ? (
                <ImageMessage
                  channelId={channelId}
                  messageId={item.id}
                  image={item.image}
                  concealed={item.isMine !== true}
                  tint={item.isMine === true ? colors.onAccent : colors.textPrimary}
                  onLongPress={() => handleMessageActions(item.id)}
                />
              ) : item.location ? (
                <LocationMessage
                  latitude={item.location.latitude}
                  longitude={item.location.longitude}
                  accuracyMeters={item.location.accuracyMeters}
                  tint={item.isMine === true ? colors.onAccent : colors.textPrimary}
                  onOpen={() => {
                    if (item.location) void chooseMapFor(item.location.latitude, item.location.longitude);
                  }}
                  onLongPress={() => handleMessageActions(item.id)}
                />
              ) : item.file?.video ? (
                <VideoMessage
                  channelId={channelId}
                  messageId={item.id}
                  file={item.file}
                  video={item.file.video}
                  concealed={item.isMine !== true}
                  onLongPress={() => handleMessageActions(item.id)}
                />
              ) : item.file ? (
                <FileMessage
                  file={item.file}
                  tint={item.isMine === true ? colors.onAccent : colors.textPrimary}
                  onOpen={() => {
                    const opened = item.file?.fileName;
                    if (!opened) return;
                    openedFileMessage.current = item.id;
                    openFile(opened, item.file?.mimeType, {
                      inCall: useCallStore.getState().phase !== 'idle',
                      closeOnLeave: useAppLockStore.getState().enabled,
                    }).catch((error) => {
                      console.error('[ConversationScreen] could not open the file', error);
                      setSendError(t('conversation.fileOpenFailed'));
                    });
                  }}
                  onLongPress={() => handleMessageActions(item.id)}
                />
              ) : item.audioBase64 ? (
                <VoiceMessage
                  messageId={item.id}
                  audioBase64={item.audioBase64}
                  durationMs={item.audioDurationMs}
                  tint={item.isMine === true ? colors.onAccent : colors.textPrimary}
                  onLongPress={() => handleMessageActions(item.id)}
                />
              ) : item.isMine !== true && !revealedIds.has(item.id) && isObjectionable(item.plaintext) ? (
              <Pressable
                onPress={() => setRevealedIds((current) => new Set(current).add(item.id))}
                onLongPress={() => handleMessageActions(item.id)}
                delayLongPress={350}
                accessibilityRole="button"
              >
                <Text style={[styles.hiddenMessage, { color: colors.textSecondary }]}>
                  {t('conversation.hiddenMessage')}
                </Text>
              </Pressable>
              ) : (
              <Text
                style={[
                  styles.messageText,
                  { color: item.isMine === true ? colors.onAccent : colors.textPrimary },
                  jumboSize(item) !== null && {
                    fontSize: jumboSize(item) as number,
                    lineHeight: Math.round((jumboSize(item) as number) * 1.2),
                  },
                ]}
              >
                {splitLinks(item.plaintext).map((segment, index) =>
                  segment.url ? (
                    <Text
                      key={index}
                      style={styles.link}
                      onPress={() => handleOpenLink(segment.url as string)}
                    >
                      {segment.text}
                    </Text>
                  ) : (
                    segment.text
                  ),
                )}
              </Text>
              )}
              {item.linkPreview && !(item.isMine !== true && !revealedIds.has(item.id) && isObjectionable(item.plaintext)) ? (
                <Pressable
                  onPress={() => handleOpenLink(item.linkPreview!.url)}
                  onLongPress={() => handleMessageActions(item.id)}
                  delayLongPress={350}
                  accessibilityRole="link"
                  style={[
                    styles.linkCard,
                    { backgroundColor: item.isMine === true ? 'rgba(255,255,255,0.16)' : colors.surfaceAlt },
                  ]}
                >
                  {item.linkPreview.imageBase64 ? (
                    <Image
                      source={{ uri: `data:image/jpeg;base64,${item.linkPreview.imageBase64}` }}
                      style={styles.linkCardImage}
                      resizeMode="cover"
                    />
                  ) : null}
                  <View style={styles.linkCardText}>
                    {item.linkPreview.site ? (
                      <Text
                        numberOfLines={1}
                        style={[styles.linkCardSite, { color: item.isMine === true ? colors.onAccent : colors.accent }]}
                      >
                        {item.linkPreview.site}
                      </Text>
                    ) : null}
                    <Text
                      numberOfLines={2}
                      style={[styles.linkCardTitle, { color: item.isMine === true ? colors.onAccent : colors.textPrimary }]}
                    >
                      {item.linkPreview.title}
                    </Text>
                    {item.linkPreview.description ? (
                      <Text
                        numberOfLines={2}
                        style={[
                          styles.linkCardDescription,
                          { color: item.isMine === true ? colors.onAccent : colors.textSecondary },
                        ]}
                      >
                        {item.linkPreview.description}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              ) : null}
              <Text
                style={[
                  styles.messageExpiry,
                  { color: item.isMine === true && !item.sticker && !item.image?.sticker && jumboSize(item) === null ? colors.onAccent : colors.textSecondary },
                  item.isMine === true && styles.messageExpiryMine,
                ]}
              >
                {formatSentAt(item.createdAt)} · {formatTimeLeft(item.expiresAt, now, t)}
                {item.editedAt ? ` · ${t('conversation.edited')}` : ''}
                {item.status ? ` · ${t(`conversation.status.${item.status}`)}` : ''}
              </Text>

              {item.reactions && (item.reactions.mine || item.reactions.theirs) ? (
                <View style={[styles.reactionRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={styles.reactionText}>
                    {[item.reactions.theirs, item.reactions.mine].filter(Boolean).join(' ')}
                  </Text>
                </View>
              ) : null}

              {/* Not for an image: retrying resends the message's text, and an
                  image's text is empty -- it would go out as a blank message.
                  A failed picture says so on itself; sending it again is
                  choosing it again. */}
              {item.status === 'failed' && !item.image && !item.file && !item.location ? (
                <Pressable onPress={() => handleRetry(item)} hitSlop={8}>
                  <Text style={[styles.retryText, { color: colors.onAccent }]}>
                    {t('conversation.retrySend')}
                  </Text>
                </Pressable>
              ) : null}
            </Pressable>
            </View>
            {/* While selecting, a tap anywhere on the row marks it, rather
                than opening the picture or the link under the finger. */}
            {selectedIds ? (
              <Pressable
                style={[StyleSheet.absoluteFill, styles.selectOverlay]}
                onPress={() => toggleSelected(item.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selectedIds.has(item.id) }}
              >
                <View
                  style={[
                    styles.selectCircle,
                    { borderColor: colors.accent },
                    selectedIds.has(item.id) && { backgroundColor: colors.accent },
                  ]}
                >
                  {selectedIds.has(item.id) ? <Text style={{ color: colors.onAccent, fontSize: 13, fontWeight: '700' }}>✓</Text> : null}
                </View>
              </Pressable>
            ) : null}
            </View>
            )
          }
        />
        )}

        {sendError ? (
          <Text style={[styles.sendErrorText, { color: colors.danger }]}>{sendError}</Text>
        ) : null}

        {videoProgress !== null ? (
          <View style={[styles.replyBar, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
            <View style={[styles.replyBarAccent, { backgroundColor: colors.accent }]} />
            <View style={styles.replyBarTextWrapper}>
              <Text style={[styles.replyBarLabel, { color: colors.accent }]}>
                {t('conversation.videoPreparing', { percent: Math.round(videoProgress * 100) })}
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('conversation.videoPreparingHint')}</Text>
            </View>
            <Pressable onPress={cancelCompression} hitSlop={12} accessibilityRole="button">
              <Text style={{ color: colors.accent, fontSize: 15 }}>{t('conversation.cancel')}</Text>
            </Pressable>
          </View>
        ) : null}

        {notice ? (
          <Text style={[styles.sendErrorText, { color: colors.textSecondary }]}>{notice}</Text>
        ) : null}

        {editingId ? (
          <View style={[styles.replyBar, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
            <View style={[styles.replyBarAccent, { backgroundColor: colors.accent }]} />
            <View style={styles.replyBarTextWrapper}>
              <Text style={[styles.replyBarLabel, { color: colors.accent }]}>
                {t('conversation.editingMessage')}
              </Text>
              <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 13 }}>
                {t('conversation.editingHint')}
              </Text>
            </View>
            <Pressable
              onPress={() => {
                setEditingId(null);
                setInputText('');
              }}
              hitSlop={12}
            >
              <Text style={{ color: colors.textSecondary, fontSize: 18 }}>×</Text>
            </Pressable>
          </View>
        ) : null}

        {oneOffTtlSeconds !== null ? (
          <View style={[styles.replyBar, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
            <View style={[styles.replyBarAccent, { backgroundColor: colors.danger }]} />
            <View style={styles.replyBarTextWrapper}>
              <Text style={[styles.replyBarLabel, { color: colors.danger }]}>
                {t('conversation.oneOffTtlActive', {
                  label: t(
                    `conversation.ttl.${TTL_OPTIONS.find((o) => o.seconds === oneOffTtlSeconds)?.key ?? '30s'}`,
                  ),
                })}
              </Text>
              <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 13 }}>
                {t('conversation.oneOffTtlHint')}
              </Text>
            </View>
            <Pressable onPress={() => setOneOffTtlSeconds(null)} hitSlop={12}>
              <Text style={{ color: colors.textSecondary, fontSize: 18 }}>×</Text>
            </Pressable>
          </View>
        ) : null}

        {sharedImage ? (
          <View style={[styles.replyBar, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
            <Image
              source={{ uri: sharedImage.uri }}
              style={styles.sharedImageThumb}
              resizeMode="cover"
              accessibilityLabel={t('conversation.imageLabel')}
            />
            <View style={styles.replyBarTextWrapper}>
              <Text style={[styles.replyBarLabel, { color: colors.accent }]}>{t('conversation.sharedImageTitle')}</Text>
              <Text numberOfLines={2} style={{ color: colors.textSecondary, fontSize: 13 }}>
                {t('conversation.sharedImageHint')}
              </Text>
            </View>
            <Pressable
              onPress={sendSharedImage}
              style={({ pressed }) => [
                styles.sharedImageSend,
                { backgroundColor: pressed ? colors.accentPressed : colors.accent },
              ]}
              accessibilityRole="button"
            >
              <Text style={{ color: colors.onAccent, fontWeight: '600' }}>{t('conversation.sharedImageSend')}</Text>
            </Pressable>
            <Pressable
              onPress={() => replaceSharedImage(null)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={t('conversation.sharedImageDiscard')}
            >
              <Text style={{ color: colors.textSecondary, fontSize: 18 }}>×</Text>
            </Pressable>
          </View>
        ) : null}

        {draftLink && draftLink !== dismissedLinkUrl && (linkPreview || linkPreviewLoading) ? (
          <View style={[styles.replyBar, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
            {linkPreview?.imageBase64 ? (
              <Image
                source={{ uri: `data:image/jpeg;base64,${linkPreview.imageBase64}` }}
                style={styles.sharedImageThumb}
              />
            ) : (
              <View style={[styles.replyBarAccent, { backgroundColor: colors.accent }]} />
            )}
            <View style={styles.replyBarTextWrapper}>
              {linkPreview ? (
                <>
                  <Text numberOfLines={1} style={[styles.replyBarLabel, { color: colors.accent }]}>
                    {linkPreview.site ?? linkPreview.url}
                  </Text>
                  <Text numberOfLines={1} style={{ color: colors.textPrimary, fontSize: 13 }}>
                    {linkPreview.title}
                  </Text>
                </>
              ) : (
                <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('conversation.linkPreviewLoading')}</Text>
              )}
            </View>
            <Pressable
              onPress={() => setDismissedLinkUrl(draftLink)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={t('conversation.linkPreviewRemove')}
            >
              <Text style={{ color: colors.textSecondary, fontSize: 18 }}>×</Text>
            </Pressable>
          </View>
        ) : null}

        {replyToId ? (
          <View style={[styles.replyBar, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
            <View style={[styles.replyBarAccent, { backgroundColor: colors.accent }]} />
            <View style={styles.replyBarTextWrapper}>
              <Text style={[styles.replyBarLabel, { color: colors.accent }]}>
                {t('conversation.replyingTo')}
              </Text>
              <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 13 }}>
                {quotePreview(findQuoted(replyToId), t)}
              </Text>
            </View>
            <Pressable onPress={() => setReplyToId(null)} hitSlop={12}>
              <Text style={{ color: colors.textSecondary, fontSize: 18 }}>×</Text>
            </Pressable>
          </View>
        ) : null}

        {selectedIds ? (
          <View style={[styles.inputBar, styles.selectionBar, { backgroundColor: colors.surface }]}>
            <Pressable onPress={() => setSelectedIds(null)} hitSlop={10} accessibilityRole="button">
              <Text style={{ color: colors.accent, fontSize: 16 }}>{t('conversation.cancel')}</Text>
            </Pressable>
            <Text style={{ color: colors.textSecondary, fontSize: 15 }}>
              {t('conversation.selectedCount', { count: selectedIds.size })}
            </Text>
            <View style={styles.selectionActions}>
              <Pressable onPress={copySelected} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('conversation.copy')}>
                <CopyIcon size={23} color={colors.textPrimary} />
              </Pressable>
              <Pressable
                onPress={() => {
                  if (!selectedForwardable.length) return;
                  setSelectedIds(null);
                  setForwardItems(selectedForwardable);
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={t('conversation.forward')}
                style={{ opacity: selectedForwardable.length ? 1 : 0.35 }}
              >
                <ForwardIcon size={23} color={colors.textPrimary} />
              </Pressable>
              <Pressable onPress={deleteSelected} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('conversation.deleteConfirm')}>
                <TrashIcon size={23} color={colors.danger} />
              </Pressable>
            </View>
          </View>
        ) : (
        <View style={[styles.inputBar, { backgroundColor: colors.surface }]}>
          {/* Hidden while recording, when it could only interrupt, and while
              editing, when a picture cannot replace the text being edited. */}
          {!recording && !editingId ? (
            <Pressable
              onPress={chooseImageSource}
              hitSlop={8}
              style={styles.attachButton}
              accessibilityRole="button"
              accessibilityLabel={t('conversation.attachImage')}
            >
              <PaperclipIcon size={22} color={colors.textSecondary} />
            </Pressable>
          ) : null}
          {!recording && !editingId && !inputText.trim() ? (
            <Pressable
              onPress={() => setShowStickers(true)}
              hitSlop={8}
              style={styles.stickerButton}
              accessibilityRole="button"
              accessibilityLabel={t('conversation.stickerButton')}
            >
              <SmileIcon size={22} color={colors.textSecondary} />
            </Pressable>
          ) : null}
          {/* Cancelling a recording used to be a small grey "×" right beside
              the large red "Parar e enviar": easy to miss, easy to hit the
              wrong one, and VoiceOver read it as a multiplication sign. It now
              says what it does, and sits at the opposite end from sending, in
              the place the attach button leaves empty while recording. */}
          {recording ? (
            <Pressable
              onPress={() => void stopRecording(false)}
              hitSlop={8}
              style={({ pressed }) => [
                styles.discardButton,
                { borderColor: colors.danger, opacity: pressed ? 0.6 : 1 },
              ]}
              accessibilityRole="button"
              accessibilityLabel={t('conversation.cancelRecordingLabel')}
            >
              <TrashIcon size={18} color={colors.danger} />
              <Text style={{ color: colors.danger, fontWeight: '600' }}>{t('conversation.cancelRecording')}</Text>
            </Pressable>
          ) : null}
          <TextInput
            ref={inputRef}
            style={[styles.input, { color: colors.textPrimary }]}
            // No placeholder while recording: the Cancel and "Stop and send"
            // buttons then leave the field only a sliver, and on a narrow
            // Android phone the placeholder wrapped into a column of letters.
            placeholder={recording ? '' : t('conversation.inputPlaceholder')}
            placeholderTextColor={colors.textSecondary}
            value={inputText}
            onChangeText={setInputText}
            // Deliberately always editable. It used to be disabled while a
            // message was in flight, and iOS takes the focus away from a field
            // that stops being editable -- taking the keyboard down with it,
            // and not bringing either back afterwards. That made sending
            // several messages in a row mean reopening the keyboard every
            // time. There is nothing to protect against now anyway: the
            // message is added to the conversation immediately, so typing the
            // next one while the last is still sending is perfectly fine.
            multiline
            blurOnSubmit={false}
          />
          {!inputText.trim() ? (
            <Pressable
              onPress={() => (recording ? void stopRecording(true) : void startRecording())}
              style={({ pressed }) => [
                recording ? styles.recordingButton : styles.roundButton,
                { backgroundColor: recording ? colors.danger : pressed ? colors.accentPressed : colors.accent },
              ]}
              accessibilityRole="button"
              accessibilityLabel={recording ? undefined : t('conversation.recordButton')}
            >
              {recording ? (
                <Text style={{ color: colors.onAccent, fontWeight: '600' }}>
                  {t('conversation.stopRecording', {
                    elapsed: `${Math.floor(recordedSeconds / 60)}:${String(recordedSeconds % 60).padStart(2, '0')}`,
                  })}
                </Text>
              ) : (
                <MicIcon size={20} color={colors.onAccent} />
              )}
            </Pressable>
          ) : null}

          <Pressable
            disabled={sending || !inputText.trim()}
            onPress={handleSend}
            // Long-press to give this one message a shorter life than the
            // conversation's. Tucked away on purpose: it is for the
            // occasional address or password, and a permanent row of extra
            // buttons above the keyboard would cost every message to serve a
            // few.
            onLongPress={() => {
              const shorter = TTL_OPTIONS.filter((option) => option.seconds < ttlSeconds);
              // Nothing to offer when the conversation is already at the
              // shortest timer: an alert with only a cancel button reads like
              // a bug.
              if (shorter.length === 0) return;
              showMenu(t('conversation.oneOffTtlTitle'), t('conversation.oneOffTtlHint'), [
                ...shorter.map((option) => ({
                  text: t(`conversation.ttl.${option.key}`),
                  onPress: () => setOneOffTtlSeconds(option.seconds),
                })),
                { text: t('conversation.cancel'), style: 'cancel' as const },
              ]);
            }}
            delayLongPress={350}
            style={({ pressed }) => [
              styles.roundButton,
              { backgroundColor: pressed ? colors.accentPressed : colors.accent },
              (sending || !inputText.trim()) && styles.sendButtonDisabled,
              !inputText.trim() && styles.hidden,
            ]}
            accessibilityRole="button"
            accessibilityLabel={t('conversation.sendButton')}
          >
            <SendIcon size={20} color={colors.onAccent} />
          </Pressable>
        </View>
        )}
        <Modal
          visible={showSafetyNumber}
          transparent
          animationType="fade"
          onRequestClose={() => setShowSafetyNumber(false)}
        >
          <Pressable style={styles.modalBackdrop} onPress={() => setShowSafetyNumber(false)}>
            <Pressable style={styles.safetyWrapper} onPress={(event) => event.stopPropagation()}>
              <SafetyNumberCard
                peerUserId={peerUserId}
                // Offered only when the conversation is actually blocked by a
                // changed key. A permanent "trust anything" button would be a
                // reflex rather than a decision.
                showResetOption={untrusted}
                onReset={() => {
                  clearUntrusted(channelId);
                  setShowSafetyNumber(false);
                }}
              />
              <Pressable onPress={() => setShowSafetyNumber(false)} style={styles.membersClose}>
                <Text style={{ color: colors.accent, fontWeight: '600' }}>
                  {t('conversation.close')}
                </Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>

        <Modal visible={showStickers} transparent animationType="slide" onRequestClose={() => setShowStickers(false)}>
          <Pressable style={styles.stickerBackdrop} onPress={() => setShowStickers(false)}>
            <Pressable
              style={[styles.stickerSheet, { backgroundColor: colors.surface, paddingBottom: 12 + insets.bottom }]}
              onPress={() => undefined}
            >
              <Text style={[styles.membersTitle, { color: colors.textPrimary }]}>{t('conversation.myStickers')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.myStickerRow}>
                <Pressable
                  onPress={createMySticker}
                  style={[styles.myStickerCell, styles.myStickerAdd, { borderColor: colors.border }]}
                  accessibilityRole="button"
                  accessibilityLabel={t('conversation.stickerCreate')}
                >
                  <Text style={{ color: colors.accent, fontSize: 30 }}>+</Text>
                </Pressable>
                {myStickers.map((mine) => (
                  <Pressable
                    key={mine.id}
                    onPress={() => void sendMySticker(mine)}
                    onLongPress={() =>
                      Alert.alert(t('conversation.stickerRemoveTitle'), undefined, [
                        { text: t('conversation.cancel'), style: 'cancel' },
                        { text: t('conversation.stickerRemove'), style: 'destructive', onPress: () => void deleteMySticker(mine) },
                      ])
                    }
                    style={({ pressed }) => [styles.myStickerCell, pressed && { backgroundColor: colors.surfaceAlt }]}
                    accessibilityRole="button"
                    accessibilityLabel={t('conversation.stickerLabel')}
                  >
                    <Image source={{ uri: myStickerUri(mine.fileName) }} style={styles.myStickerImage} resizeMode="contain" />
                  </Pressable>
                ))}
              </ScrollView>
              <Text style={[styles.membersTitle, { color: colors.textPrimary }]}>{t('conversation.stickerSheetTitle')}</Text>
              <View style={styles.stickerGrid}>
                {STICKERS.map((sticker) => (
                  <Pressable
                    key={sticker.id}
                    onPress={() => void sendSticker(`${STICKER_PACK}/${sticker.id}`)}
                    style={({ pressed }) => [styles.stickerCell, pressed && { backgroundColor: colors.surfaceAlt }]}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('conversation.stickerLabel')} ${sticker.emoji}`}
                  >
                    <StickerView id={`${STICKER_PACK}/${sticker.id}`} size={72} />
                  </Pressable>
                ))}
              </View>
            </Pressable>
          </Pressable>
        </Modal>

        <TextPromptModal
          visible={namingMemberId !== null}
          title={t('conversation.namePersonTitle')}
          message={namingMemberId ? t('conversation.namePersonBody', { id: `${namingMemberId.slice(0, 8)}…` }) : undefined}
          initialValue={namingMemberId ? personName(allConversations, contactNames, namingMemberId) ?? '' : ''}
          cancelLabel={t('conversation.cancel')}
          saveLabel={t('conversation.namePersonSave')}
          onCancel={() => setNamingMemberId(null)}
          onSave={(value) => {
            if (namingMemberId) namePerson(namingMemberId, value);
            setNamingMemberId(null);
          }}
        />

        <Modal
          visible={showMembers}
          transparent
          animationType="fade"
          onRequestClose={() => setShowMembers(false)}
        >
          <Pressable style={styles.modalBackdrop} onPress={() => setShowMembers(false)}>
            <Pressable
              style={[styles.membersCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={(event) => event.stopPropagation()}
            >
              <Text style={[styles.membersTitle, { color: colors.textPrimary }]}>
                {t('conversation.membersTitle')}
              </Text>

              {(groupMemberIds ?? []).map((memberId) => {
                const isSelf = memberId === getCurrentUserId();
                const blocked = blockedPeerIds.includes(memberId);
                // The name you gave this person in your own conversation with
                // them, if you have one. Never leaves the phone, and is not
                // what anyone else in the group sees.
                const name = isSelf
                  ? t('conversation.memberYou')
                  : personName(allConversations, contactNames, memberId);
                return (
                  <View key={memberId} style={styles.memberRow}>
                    <View style={styles.memberIdentity}>
                      <Text style={{ color: colors.textPrimary, fontSize: 14 }} numberOfLines={1}>
                        {name ?? `${memberId.slice(0, 8)}…`}
                      </Text>
                      {name ? (
                        <Text style={{ color: colors.textSecondary, fontSize: 11 }} numberOfLines={1}>
                          {memberId}
                        </Text>
                      ) : null}
                    </View>
                    {isSelf ? null : blocked ? (
                      <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                        {t('conversation.blockMemberBlocked')}
                      </Text>
                    ) : (
                      <Pressable onPress={() => handleBlockMember(memberId)} hitSlop={8}>
                        <Text style={{ color: colors.danger, fontSize: 13 }}>
                          {t('conversation.blockMemberButton')}
                        </Text>
                      </Pressable>
                    )}
                    {isOwner && !isSelf ? (
                      <Pressable onPress={() => handleRemoveMember(memberId)} hitSlop={8}>
                        <Text style={{ color: colors.danger, fontSize: 13 }}>
                          {t('conversation.removeMemberConfirm')}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                );
              })}

              {membersNotice ? (
                <Text
                  style={{
                    color: membersNotice.kind === 'error' ? colors.danger : colors.textSecondary,
                    fontSize: 13,
                    marginTop: 4,
                  }}
                >
                  {membersNotice.text}
                </Text>
              ) : null}

              {isOwner ? (
                <Pressable
                  onPress={chooseGroupPhoto}
                  style={styles.groupPhotoRow}
                  accessibilityRole="button"
                  accessibilityLabel={t('conversation.groupPhotoTitle')}
                >
                  {conversation?.groupPhotoBase64 ? (
                    <Image
                      source={{ uri: `data:image/jpeg;base64,${conversation.groupPhotoBase64}` }}
                      style={styles.groupPhotoThumb}
                    />
                  ) : (
                    <View style={[styles.groupPhotoThumb, { backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }]}>
                      <PeopleIcon size={20} color={colors.textSecondary} />
                    </View>
                  )}
                  <Text style={{ color: colors.accent, fontWeight: '600' }}>
                    {conversation?.groupPhotoBase64 ? t('conversation.groupPhotoChange') : t('conversation.groupPhotoAdd')}
                  </Text>
                </Pressable>
              ) : null}

              {isOwner ? (
                <View style={styles.addMemberRow}>
                  <TextInput
                    style={[styles.addMemberInput, { color: colors.textPrimary, borderColor: colors.border }]}
                    placeholder={t('conversation.groupNamePlaceholder')}
                    placeholderTextColor={colors.textSecondary}
                    value={groupNameDraft}
                    onChangeText={setGroupNameDraft}
                  />
                  <Pressable
                    onPress={() => void handleRenameGroup(groupNameDraft)}
                    style={[styles.sendButton, { backgroundColor: colors.accent }]}
                  >
                    <Text style={{ color: colors.onAccent, fontWeight: '600' }}>
                      {t('conversation.groupNameSave')}
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              {isOwner && memberCandidates.length > 0 ? (
                <View style={styles.candidates}>
                  <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                    {t('peerId.fromContacts')}
                  </Text>
                  <ScrollView style={styles.candidateList} nestedScrollEnabled>
                    {memberCandidates.map((candidate) => (
                      <View key={candidate.peerUserId} style={styles.memberRow}>
                        <Text style={{ color: colors.textPrimary, fontSize: 14, flex: 1 }} numberOfLines={1}>
                          {candidate.nickname?.trim() || `${candidate.peerUserId.slice(0, 8)}…`}
                        </Text>
                        <Pressable
                          disabled={addingMember}
                          onPress={() => void handleAddMember(candidate.peerUserId)}
                          hitSlop={8}
                          accessibilityRole="button"
                        >
                          <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '600' }}>
                            {t('conversation.addMemberButton')}
                          </Text>
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              {isOwner ? (
                <View>
                  <TextInput
                    style={[styles.addMemberInput, styles.addMemberInputAlone, { color: colors.textPrimary, borderColor: colors.border }]}
                    placeholder={t('conversation.addMemberPlaceholder')}
                    placeholderTextColor={colors.textSecondary}
                    value={newMemberId}
                    onChangeText={(text) => {
                      setNewMemberId(text);
                      setMemberNotAnId(false);
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!addingMember}
                  />
                  {/* Paste and Add on a row of their own: beside the field
                      they left it too narrow to read an ID in. */}
                  <View style={styles.addMemberRow}>
                    <PasteButton
                      disabled={addingMember}
                      onPaste={(text) => {
                        const found = findPeerId(text);
                        setNewMemberId(found ?? text.trim());
                        setMembersNotice(null);
                        setMemberNotAnId(!found);
                      }}
                    />
                    <Pressable
                      disabled={addingMember}
                      onPress={() => void handleAddMember()}
                      style={[styles.sendButton, { backgroundColor: colors.accent }, addingMember && styles.sendButtonDisabled]}
                    >
                      <Text style={{ color: colors.onAccent, fontWeight: '600' }}>
                        {t('conversation.addMemberButton')}
                      </Text>
                    </Pressable>
                  </View>
                  {memberNotAnId ? <NotAnIdHelp style={styles.memberHelp} /> : null}
                </View>
              ) : (
                <Text style={[styles.membersNote, { color: colors.textSecondary }]}>
                  {t('conversation.groupOwnerNote')}
                </Text>
              )}

              <Text style={[styles.membersNote, { color: colors.textSecondary }]}>
                {t('conversation.groupNoHistoryNote')}
              </Text>

              {isOwner ? (
                <Pressable onPress={handleDeleteGroup} style={styles.deleteGroupButton}>
                  <Text style={{ color: colors.danger, fontWeight: '600' }}>
                    {t('conversation.deleteGroupButton')}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable onPress={() => setShowMembers(false)} style={styles.membersClose}>
                <Text style={{ color: colors.accent, fontWeight: '600' }}>
                  {t('conversation.close')}
                </Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>
        <Animated.View style={{ height: keyboardSpacer }} />
        <MessageMenu
          anchor={menuFor?.anchor ?? null}
          isMine={menuFor?.message.isMine === true}
          preview={menuPreview}
          reactions={
            menuFor && !menuFor.message.id.startsWith('local-')
              ? {
                  emojis: REACTION_EMOJIS,
                  current: menuFor.message.reactions?.mine,
                  onReact: (emoji) => {
                    const id = menuFor.message.id;
                    setMenuFor(null);
                    void handleReact(id, emoji);
                  },
                }
              : undefined
          }
          items={menuItems}
          onClose={() => setMenuFor(null)}
        />
        <ProfilePhotoViewer
          photoBase64={showPeerPhoto ? (isGroup ? conversation?.groupPhotoBase64 : peerProfile?.photoBase64) : undefined}
          name={conversationName}
          onClose={() => setShowPeerPhoto(false)}
        />
        {/* Where to forward: the other conversations. Choosing one opens it
            and the messages are sent there, as new, marked forwarded. */}
        <Modal visible={forwardItems !== null} transparent animationType="slide" onRequestClose={() => setForwardItems(null)}>
          <Pressable style={styles.stickerBackdrop} onPress={() => setForwardItems(null)}>
            <Pressable
              style={[styles.stickerSheet, styles.forwardSheet, { backgroundColor: colors.surface, paddingBottom: 12 + insets.bottom }]}
              onPress={(event) => event.stopPropagation()}
            >
              <Text style={[styles.membersTitle, { color: colors.textPrimary }]}>{t('conversation.forwardTitle')}</Text>
              <ScrollView>
                {forwardTargets.length === 0 ? (
                  <Text style={{ color: colors.textSecondary, paddingVertical: 16 }}>{t('conversation.forwardNoTargets')}</Text>
                ) : null}
                {forwardTargets.map((target) => {
                  const name = conversationDisplayName(target, t('conversationList.unnamedGroup'));
                  const avatar = avatarColorFor(target.isGroup ? target.channelId : target.peerUserId, colorScheme === 'dark');
                  return (
                    <Pressable
                      key={target.channelId}
                      onPress={() => {
                        const items = forwardItems ?? [];
                        setForwardItems(null);
                        navigation.replace('Conversation', {
                          channelId: target.channelId,
                          peerUserId: target.peerUserId,
                          forwarded: items,
                        });
                      }}
                      style={({ pressed }) => [styles.forwardRow, pressed && { backgroundColor: colors.surfaceAlt }]}
                      accessibilityRole="button"
                    >
                      <View style={[styles.headerAvatar, styles.forwardAvatar, { backgroundColor: avatar.background }]}>
                        {target.isGroup ? (
                          <PeopleIcon size={18} color={avatar.foreground} />
                        ) : (
                          <Text style={[styles.headerInitials, { color: avatar.foreground }]}>
                            {initialsFor(name, Boolean(target.nickname?.trim()))}
                          </Text>
                        )}
                      </View>
                      <Text numberOfLines={1} style={{ flex: 1, color: colors.textPrimary, fontSize: 16 }}>
                        {name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  headerTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: 220,
  },
  headerAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  headerPhoto: { width: 30, height: 30 },
  groupPhotoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 },
  groupPhotoThumb: { width: 44, height: 44, borderRadius: 22, overflow: 'hidden' },
  headerInitials: { fontSize: 13, fontWeight: '600' },
  headerName: { fontSize: 17, fontWeight: '600', flexShrink: 1 },
  headerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
    paddingRight: 4,
  },
  container: {
    flex: 1,
  },
  ttlBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  ttlLabel: {
    fontSize: 12,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  messageExpiry: {
    fontSize: 10,
    marginTop: 4,
  },
  ttlRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 16,
    paddingTop: 6,
    // The chips had no space beneath them at all, so they sat directly on
    // whatever came next. This separates the setting from the conversation.
    paddingBottom: 14,
  },
  ttlChip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  messagesContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  messages: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  placeholder: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  errorText: {
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  securityWarning: {
    marginHorizontal: 16,
    marginTop: 8,
    // It sat flush on the timer band below (Bruno, 2026-12-05).
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  securityWarningText: {
    fontSize: 13,
    lineHeight: 18,
  },
  discardButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  safetyWrapper: {
    width: '100%',
    gap: 8,
  },
  membersCard: {
    width: '100%',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
    gap: 10,
  },
  membersTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  memberIdentity: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  addMemberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  candidates: {
    gap: 4,
    marginTop: 4,
  },
  candidateList: {
    maxHeight: 160,
  },
  addMemberInputAlone: {
    flex: 0,
    marginTop: 8,
  },
  memberHelp: {
    marginTop: 10,
    marginBottom: 0,
  },
  addMemberInput: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
  },
  membersNote: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 6,
  },
  deleteGroupButton: {
    alignSelf: 'flex-start',
    marginTop: 10,
  },
  membersClose: {
    alignSelf: 'flex-end',
    marginTop: 8,
  },
  hidden: {
    display: 'none',
  },
  reactionRow: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 6,
  },
  reactionText: {
    fontSize: 14,
  },
  link: {
    textDecorationLine: 'underline',
    fontWeight: '600',
  },
  forwardedLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  forwardedText: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  // Room on the left for the selection circle, so it never covers a bubble.
  selectingRow: {
    borderRadius: 12,
    paddingLeft: 34,
  },
  selectOverlay: {
    justifyContent: 'center',
    paddingLeft: 4,
  },
  selectCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectionBar: {
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    minHeight: 52,
  },
  selectionActions: {
    flexDirection: 'row',
    gap: 22,
  },
  forwardSheet: {
    maxHeight: '70%',
  },
  forwardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 12,
  },
  forwardAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  linkCard: {
    marginTop: 8,
    borderRadius: 12,
    overflow: 'hidden',
    minWidth: 220,
  },
  linkCardImage: {
    width: '100%',
    aspectRatio: 1.91,
  },
  linkCardText: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  linkCardSite: {
    fontSize: 12,
    fontWeight: '600',
  },
  linkCardTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  linkCardDescription: {
    fontSize: 13,
    opacity: 0.85,
  },
  retryText: {
    fontSize: 12,
    fontWeight: '700',
    textDecorationLine: 'underline',
    marginTop: 4,
  },
  quoteBlock: {
    borderLeftWidth: 3,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    marginBottom: 6,
  },
  quoteText: {
    fontSize: 14,
  },
  // 16 rather than the default 14 (Bruno, 2026-12-05): conversations are
  // read for long stretches. The phone's own text size still scales it.
  messageText: {
    fontSize: 16,
    lineHeight: 21,
  },
  quoteMissing: {
    fontStyle: 'italic',
    opacity: 0.8,
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyBarAccent: {
    width: 3,
    alignSelf: 'stretch',
    borderRadius: 2,
  },
  replyBarTextWrapper: {
    flex: 1,
  },
  hiddenMessage: {
    fontStyle: 'italic',
    fontSize: 14,
  },
  noticeRow: {
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginVertical: 4,
  },
  noticeText: {
    fontSize: 12,
    textAlign: 'center',
  },
  replyBarLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 2,
  },
  sharedImageThumb: {
    width: 44,
    height: 44,
    borderRadius: 6,
  },
  sharedImageSend: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  emptyConversation: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
  },
  senderName: {
    fontSize: 12,
    fontWeight: '600',
  },
  senderNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 3,
  },
  senderNamePress: { flexShrink: 1 },
  // Rounder bubbles with one tighter corner on the speaker's side (1.20.0
  // design); the other person's in white on the cream background.
  messageBubble: {
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignSelf: 'flex-start',
    maxWidth: '80%',
  },
  messageBubbleTheirs: {
    borderBottomLeftRadius: 6,
  },
  groupMessageRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  groupFaceSpace: { width: GROUP_FACE_SIZE },
  // In the row beside the face: aligned by the row, and allowed to shrink so
  // its 80% stays 80% of what is left.
  groupBubble: { alignSelf: 'auto', flexShrink: 1 },
  stickerBubble: {
    backgroundColor: 'transparent',
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  stickerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  stickerSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 14,
    paddingHorizontal: 12,
  },
  stickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 6,
  },
  myStickerRow: { gap: 8, paddingBottom: 10 },
  myStickerCell: { width: 72, height: 72, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  myStickerAdd: { borderWidth: 1.5, borderStyle: 'dashed' },
  myStickerImage: { width: 64, height: 64 },
  stickerCell: {
    width: '24%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  stickerButton: {
    alignSelf: 'flex-end',
    paddingHorizontal: 2,
    paddingBottom: 9,
  },
  // Own messages sit on the right in the accent colour, the convention every
  // messenger uses. Before this, every bubble was identical and left-aligned,
  // so a real back-and-forth was unreadable -- you could not tell who said
  // what.
  messageBubbleMine: {
    alignSelf: 'flex-end',
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 6,
  },
  messageExpiryMine: {
    opacity: 0.8,
    textAlign: 'right',
  },
  sendErrorText: {
    fontSize: 13,
    paddingHorizontal: 16,
    paddingBottom: 4,
  },
  attachButton: {
    alignSelf: 'flex-end',
    paddingHorizontal: 4,
    paddingBottom: 9,
  },
  // Floating and round (1.20.0 design), the field and its buttons in one
  // pill rather than a box with a frame.
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginHorizontal: 12,
    marginBottom: 10,
    marginTop: 6,
    borderRadius: 24,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
  },
  input: {
    flex: 1,
    fontSize: 15,
    maxHeight: 120,
    paddingVertical: 6,
  },
  sendButton: {
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  // The record and send buttons when they carry only an icon.
  roundButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // While recording: the elapsed time and "stop and send", as a pill.
  recordingButton: {
    borderRadius: 19,
    paddingHorizontal: 14,
    height: 38,
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    opacity: 0.6,
  },
});
