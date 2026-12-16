import { announceQuiet } from '../messaging/controlMessages';
import React, { useEffect, useMemo, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { showMenu } from '../components/MenuSheet';
import {
  ActivityIndicator,
  AppState,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../theme/ThemeProvider';
import {
  useConversationsStore,
  conversationDisplayName,
  unreadCount,
  DEFAULT_TTL_SECONDS,
  type Conversation,
} from '../store/conversationsStore';
import { useBlockedPeersStore } from '../store/blockedPeersStore';
import { startConversationWithPeer, SelfConversationError } from '../identity/startConversation';
import { leaveChannel, createGroupChannel, setChannelMuted } from '../transport/channels';
import { registerIdentity } from '../identity/registerIdentity';
import { useMessagesStore } from '../store/messagesStore';
import { isBlockedChannelError } from '../transport/blocking';
import { isUntrustedIdentityError } from '../crypto';
import { MyIdCard } from '../components/MyIdCard';
import { PasteButton } from '../components/PasteButton';
import { NotAnIdHelp } from '../components/NotAnIdHelp';
import { SeixoNewsRow } from '../components/SeixoNewsRow';
import { QrIcon, SettingsIcon } from '../components/icons';
import { PebbleMascot } from '../components/PebbleMascot';
import { useSeixoNewsStore } from '../store/seixoNewsStore';
import { findPeerId, isPeerNotFoundError } from '../identity/peerId';
import { createInvite, findInviteCode, redeemInvite, RedeemError, TooManyInvitesError } from '../transport/invites';
import { usePendingInviteStore } from '../store/pendingInviteStore';
import { ConversationRow } from '../components/ConversationRow';
import { lastVisibleMessage } from '../messaging/lastMessage';
import { useRegisterPushToken } from '../notifications/usePushRegistration';
import { usePendingShareStore } from '../store/pendingShareStore';
import { useBackupPromptStore, shouldOfferBackup } from '../store/backupPromptStore';
import { Welcome2 } from '../components/Welcome2';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePioneersStore, pioneerHash, PIONEER_BADGE_SHOWN } from '../pioneers/pioneers';
import { getCurrentUserId } from '../identity/currentUser';
import { DEMO_ACCOUNT_ID } from '../config/support';

type Props = NativeStackScreenProps<RootStackParamList, 'ConversationList'>;

/**
 * Lower-cases and strips accents, so "Joao" finds "João" and vice versa --
 * which matters a lot in Portuguese, where typing the accent is optional in
 * practice. Decomposing and dropping the combining marks is used rather than
 * a unicode property escape, which Hermes does not reliably support.
 */
function normalizeForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

export function ConversationListScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const { t, i18n } = useTranslation();
  // The first screen that is only reachable with an identity and after the
  // terms, so the notification prompt can wait until here.
  useRegisterPushToken();
  // Something shared from another app is waiting for a conversation. This
  // screen is the first one behind the lock, the terms and an identity,
  // so the choice is offered here and never earlier.
  const pendingShare = usePendingShareStore((state) => state.text ?? state.image);
  useEffect(() => {
    if (pendingShare) navigation.navigate('ShareTarget');
  }, [pendingShare, navigation]);
  const conversations = useConversationsStore((state) => state.conversations);
  // The one thing this app cannot undo for anybody: a phone lost with no
  // backup. Mentioned once, a week in, and never again -- see the store.
  const firstSeenAt = useBackupPromptStore((state) => state.firstSeenAt);
  const hasBackedUp = useBackupPromptStore((state) => state.hasBackedUp);
  const backupPromptDismissed = useBackupPromptStore((state) => state.dismissed);
  const dismissBackupPrompt = useBackupPromptStore((state) => state.dismiss);
  const noteFirstSeen = useBackupPromptStore((state) => state.noteFirstSeen);
  useEffect(() => {
    noteFirstSeen();
  }, [noteFirstSeen]);
  // The list of ids, not the `isBlocked` function: the function's identity
  // never changes, so subscribing to it meant this screen never re-rendered
  // when someone was blocked or unblocked. Unblocking left the conversation
  // hidden until the app was closed and opened again.
  const blockedPeerIds = useBlockedPeersStore((state) => state.blockedPeerIds);
  const visibleConversations = conversations.filter((c) => !blockedPeerIds.includes(c.peerUserId));

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerButtons}>
          {/* Icons rather than words (1.20.0 design): two words side by side
              crowded the header, and both are icons everyone knows. The words
              stay as their accessibility labels. */}
          <Pressable
            onPress={() => navigation.navigate('ScanQr')}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={t('conversationList.scanHeaderButton')}
          >
            <QrIcon size={24} color={colors.textSecondary} />
          </Pressable>
          <Pressable
            onPress={() => navigation.navigate('Settings')}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={t('conversationList.settingsHeaderButton')}
          >
            <SettingsIcon size={24} color={colors.textSecondary} />
          </Pressable>
        </View>
      ),
    });
  }, [navigation, colors.accent, t]);

  const [peerUserId, setPeerUserId] = useState('');
  const [starting, setStarting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // Something was entered that has no ID in it: a name, most likely.
  const [notAnId, setNotAnId] = useState(false);
  // The field holds an ID taken out of a longer pasted message, so say so:
  // otherwise the text someone pasted seems to have been changed under them.
  const [idFromPaste, setIdFromPaste] = useState(false);

  const changePeerUserId = (text: string) => {
    setPeerUserId(text);
    setNotAnId(false);
    setIdFromPaste(false);
    setErrorMessage(null);
  };

  const handlePaste = (text: string) => {
    setErrorMessage(null);
    // An invite link pasted here is answered as if it had been tapped.
    const invite = findInviteCode(text);
    if (invite) {
      askToAcceptInvite(invite);
      return;
    }
    const found = findPeerId(text);
    if (found) {
      setPeerUserId(found);
      setNotAnId(false);
      setIdFromPaste(found !== text.trim().toLowerCase());
    } else {
      setPeerUserId(text.trim());
      setIdFromPaste(false);
      setNotAnId(true);
    }
  };

  /**
   * An invite, from a tapped link or a pasted one: asked about first, because
   * accepting starts a conversation with someone the person cannot see yet.
   * The inviter's account id comes back from the server only once the code
   * checks out, and then everything is as if that ID had been typed.
   */
  const acceptInvite = async (code: string) => {
    setStarting(true);
    setErrorMessage(null);
    try {
      const inviterId = await redeemInvite(code);
      const conversation = await startConversationWithPeer(inviterId);
      navigation.navigate('Conversation', conversation);
    } catch (error) {
      if (error instanceof RedeemError) {
        setErrorMessage(t(`invite.error.${error.reason}`));
      } else if (isBlockedChannelError(error)) {
        setErrorMessage(t('conversationList.blockedChannelError'));
      } else {
        setErrorMessage(t('invite.error.failed'));
        console.error('[ConversationList] could not accept the invite', error);
      }
    } finally {
      setStarting(false);
    }
  };

  const askToAcceptInvite = (code: string) => {
    Alert.alert(t('invite.acceptTitle'), t('invite.acceptBody'), [
      { text: t('invite.acceptLater'), style: 'cancel' },
      { text: t('invite.acceptStart'), onPress: () => void acceptInvite(code) },
    ]);
  };

  // A link tapped before this screen existed (the app was closed, or had
  // just been installed) waits in the store until here: behind the lock, the
  // terms and an identity, like a shared link.
  const pendingInvite = usePendingInviteStore((state) => state.code);
  const takePendingInvite = usePendingInviteStore((state) => state.take);
  useEffect(() => {
    if (!pendingInvite) return;
    const code = takePendingInvite();
    if (code) askToAcceptInvite(code);
    // askToAcceptInvite is rebuilt each render; the code is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingInvite, takePendingInvite]);

  const [inviting, setInviting] = useState(false);
  /**
   * Makes an invite and opens the share sheet with it. The link goes through
   * whichever app the person chooses; Seixo never sees where.
   */
  const handleInvite = async () => {
    setInviting(true);
    setErrorMessage(null);
    try {
      const { link } = await createInvite();
      await Share.share({ message: t('invite.shareMessage', { link }) });
      setInviteCreated(true);
    } catch (error) {
      setErrorMessage(error instanceof TooManyInvitesError ? t('invite.error.tooMany') : t('invite.error.createFailed'));
      if (!(error instanceof TooManyInvitesError)) console.error('[ConversationList] could not create an invite', error);
    } finally {
      setInviting(false);
    }
  };

  // Rename flow. Long-pressing a row opens this; the label is stored locally
  // only (see conversationsStore) and never leaves the device.
  const setConversationNickname = useConversationsStore((state) => state.setConversationNickname);
  const setConversationMuted = useConversationsStore((state) => state.setConversationMuted);
  const addConversation = useConversationsStore((state) => state.addConversation);
  const [renaming, setRenaming] = useState<Conversation | null>(null);
  const [nicknameDraft, setNicknameDraft] = useState('');
  // The id card used to appear only in this screen's empty state and in
  // Settings, so the moment you had one conversation the only way to find
  // your own id was to remember it was buried in Settings. It is the single
  // thing another person needs in order to reach you, so it gets a
  // permanent, obvious way in — placed next to the add-someone field, which
  // is the part of the screen already about exchanging ids.
  const [showMyId, setShowMyId] = useState(false);
  // Set once an invite has been shared, to say where it can be cancelled.
  // For a moment only: it is for someone who has just sent one to the wrong
  // place, not a permanent line under the button.
  const [inviteCreated, setInviteCreated] = useState(false);
  useEffect(() => {
    if (!inviteCreated) return;
    const timer = setTimeout(() => setInviteCreated(false), 20_000);
    return () => clearTimeout(timer);
  }, [inviteCreated]);

  const removeConversation = useConversationsStore((state) => state.removeConversation);
  const clearChannel = useMessagesStore((state) => state.clearChannel);
  const [searchQuery, setSearchQuery] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);

  // The whole map, not a per-channel slice: this component renders every
  // conversation, and selecting the object itself keeps the reference stable
  // between renders (a selector building a new object per call makes zustand
  // v5's useSyncExternalStore re-render forever -- learned the hard way in
  // ConversationScreen).
  const messagesByChannel = useMessagesStore((state) => state.messagesByChannel);

  // Searches the name, the user_id, and the message text -- all of it already
  // on this device, so nothing about what is being searched for ever leaves
  // the phone. Searching message content is only possible at all because
  // history is stored locally (see store/messagesStore.ts); it costs no
  // privacy beyond what storing it already did.
  const matchingConversations = useMemo(() => {
    const needle = normalizeForSearch(searchQuery);
    const matching = !needle
      ? visibleConversations
      : visibleConversations.filter((conversation) => {
          if (normalizeForSearch(conversationDisplayName(conversation, t('conversationList.unnamedGroup'))).includes(needle))
            return true;
          if (normalizeForSearch(conversation.peerUserId).includes(needle)) return true;
          return (messagesByChannel[conversation.channelId] ?? []).some((message) =>
            normalizeForSearch(message.plaintext).includes(needle),
          );
        });

    // Most recent first, by the last message still on this phone -- the same
    // one the row previews, so the order and the times shown always agree.
    //
    // A conversation whose messages have all disappeared has nothing to sort
    // by, and sinks below the active ones in its original order. The
    // alternative was to remember when each conversation was last active, but
    // that would keep a record of when you last spoke to each person after the
    // messages themselves were gone -- the one thing this app is built not to
    // leave behind. Array sort is stable, so ties keep their existing order.
    const lastAt = (channelId: string) => {
      const last = lastVisibleMessage(messagesByChannel[channelId]);
      return last ? Date.parse(last.createdAt) : 0;
    };
    return [...matching].sort((a, b) => lastAt(b.channelId) - lastAt(a.channelId));
  }, [visibleConversations, messagesByChannel, searchQuery]);

  // Shown only once the list is long enough for finding something to be a
  // problem. Below that it is a permanent empty box taking up the space the
  // conversations should have.
  const showSearch = visibleConversations.length > 5 || searchQuery.length > 0;

  const openRename = (conversation: Conversation) => {
    setRenaming(conversation);
    setNicknameDraft(conversation.nickname ?? '');
  };

  const confirmDelete = (conversation: Conversation) => {
    Alert.alert(
      t('conversationList.deleteConversationTitle'),
      t('conversationList.deleteConversationBody'),
      [
        { text: t('conversationList.renameCancel'), style: 'cancel' },
        {
          text: t('conversationList.deleteConversationConfirm'),
          style: 'destructive',
          onPress: async () => {
            try {
              const { userId } = await registerIdentity();
              await leaveChannel(conversation.channelId, userId);
              removeConversation(conversation.channelId);
              clearChannel(conversation.channelId);
            } catch (error) {
              console.error('[ConversationListScreen] failed to leave channel', error);
              setErrorMessage(t('conversationList.deleteConversationFailed'));
            }
          },
        },
      ],
    );
  };

  // Silencing is a server-side setting, because the server is what sends the
  // notification and the payload carries no channel id for the phone to match
  // against (supabase/migrations/0023_mute_conversations.sql). So the local
  // flag is only set once the server has confirmed -- otherwise the row would
  // show a crossed-out bell while notifications kept arriving.
  const toggleMuted = async (conversation: Conversation) => {
    const next = conversation.muted !== true;
    try {
      await setChannelMuted(conversation.channelId, next);
      // Seixo 2.0: mailbox deliveries carry no conversation, so the people
      // in it are told instead (D6). Throws only where nothing else would
      // make muting work: then the bell is left as it was.
      await announceQuiet(conversation, next);
      setConversationMuted(conversation.channelId, next);
    } catch (error) {
      console.error('[ConversationListScreen] failed to change muting', error);
      setErrorMessage(t('conversationList.muteFailed'));
    }
  };

  // Long-press opens the choice rather than jumping straight to rename:
  // deleting needed somewhere to live, and a hidden second gesture would be
  // undiscoverable.
  const openRowActions = (conversation: Conversation) => {
    showMenu(
      t('conversationList.rowActionsTitle'),
      conversationDisplayName(conversation, t('conversationList.unnamedGroup')),
      [
      { text: t('conversationList.rowActionsRename'), onPress: () => openRename(conversation) },
      {
        text: conversation.muted
          ? t('conversationList.rowActionsUnmute')
          : t('conversationList.rowActionsMute'),
        onPress: () => void toggleMuted(conversation),
      },
      {
        text: t('conversationList.rowActionsDelete'),
        style: 'destructive',
        onPress: () => confirmDelete(conversation),
      },
      { text: t('conversationList.renameCancel'), style: 'cancel' },
    ]);
  };

  const confirmRename = () => {
    if (renaming) {
      setConversationNickname(renaming.channelId, nicknameDraft);
    }
    setRenaming(null);
  };

  const handleCreateGroup = async () => {
    setCreatingGroup(true);
    setErrorMessage(null);
    try {
      const { userId } = await registerIdentity();
      const channelId = await createGroupChannel();
      addConversation({
        channelId,
        // A group has no single peer; the member list stands in for it.
        peerUserId: '',
        ttlSeconds: DEFAULT_TTL_SECONDS,
        isGroup: true,
        memberIds: [userId],
        ownerId: userId,
      });
      navigation.navigate('Conversation', { channelId, peerUserId: '' });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleStartConversation = async () => {
    if (!peerUserId.trim()) return;
    // Checked here, not by the server: a name never leaves the phone, and the
    // answer is a sentence about IDs rather than a database error.
    const trimmedPeerId = findPeerId(peerUserId);
    if (!trimmedPeerId) {
      setErrorMessage(null);
      setNotAnId(true);
      return;
    }

    setStarting(true);
    setErrorMessage(null);
    setNotAnId(false);
    try {
      const conversation = await startConversationWithPeer(trimmedPeerId);
      setPeerUserId('');
      setIdFromPaste(false);
      navigation.navigate('Conversation', conversation);
    } catch (error) {
      if (error instanceof SelfConversationError) {
        setErrorMessage(t('conversationList.selfConversationError'));
      } else if (isUntrustedIdentityError(error)) {
        setErrorMessage(t('conversationList.untrustedIdentityError', { peerId: trimmedPeerId }));
      } else if (isBlockedChannelError(error)) {
        setErrorMessage(t('conversationList.blockedChannelError'));
      } else if (isPeerNotFoundError(error)) {
        setErrorMessage(t('peerId.notFound'));
      } else {
        setErrorMessage(error instanceof Error ? error.message : String(error));
      }
    } finally {
      setStarting(false);
    }
  };

  // Someone who has just installed the app usually has nobody to talk to
  // yet, and an empty screen shows none of what the app does. The demo
  // contact answers by itself. It is said up front that our server reads it,
  // because that is the one way it differs from a person. The greeting is put
  // in the box rather than sent: nothing leaves the phone until Send.
  const handleTryDemo = () => {
    Alert.alert(t('conversationList.demoConfirmTitle'), t('conversationList.demoConfirmBody'), [
      { text: t('conversationList.renameCancel'), style: 'cancel' },
      {
        text: t('conversationList.demoConfirmStart'),
        onPress: async () => {
          setStarting(true);
          setErrorMessage(null);
          try {
            const conversation = await startConversationWithPeer(DEMO_ACCOUNT_ID);
            navigation.navigate('Conversation', {
              ...conversation,
              initialDraft: t('conversationList.demoGreeting'),
            });
          } catch (error) {
            setErrorMessage(error instanceof Error ? error.message : String(error));
          } finally {
            setStarting(false);
          }
        },
      },
    ]);
  };

  // The demo card stays until there is someone real to talk to: a direct
  // conversation with anyone but the demo contact, or a group with somebody
  // else in it. It used to show only while the list was empty, so creating
  // an empty group first (as one App Review device did, 2026-10-29) hid it
  // for good. It is not offered anywhere else, by choice: once there are
  // real people here, it has done its job. Hidden too while the demo
  // conversation itself is in the list, which is the way back to it.
  // The Seixo conversation's notices: read when the list opens and whenever
  // the app comes back, as the card was, so a notice published today reaches
  // someone who keeps the app open in the background.
  const refreshSeixoNews = useSeixoNewsStore((state) => state.refresh);
  useEffect(() => {
    void refreshSeixoNews(i18n.language);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshSeixoNews(i18n.language);
    });
    return () => subscription.remove();
  }, [refreshSeixoNews, i18n.language]);

  // The Pioneiro badges (pioneers/pioneers.ts), read like the notices above.
  // When this account is newly on the list, it is told once; if it is taken
  // off, it will be told again should it ever be given back.
  const refreshPioneers = usePioneersStore((state) => state.refresh);
  const pioneersVersion = usePioneersStore((state) => state.version);
  useEffect(() => {
    void refreshPioneers();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshPioneers();
    });
    return () => subscription.remove();
  }, [refreshPioneers]);
  useEffect(() => {
    const self = getCurrentUserId();
    if (!self || !PIONEER_BADGE_SHOWN) return;
    const { pioneers, toldSelf, markToldSelf } = usePioneersStore.getState();
    const isPioneer = pioneers.includes(pioneerHash(self));
    if (isPioneer && !toldSelf) {
      markToldSelf();
      Alert.alert(t('pioneer.becameTitle'), t('pioneer.becameBody'));
    } else if (!isPioneer && toldSelf) {
      usePioneersStore.setState({ toldSelf: false });
    }
  }, [pioneersVersion, t]);

  const showDemoCard = useMemo(
    () =>
      !conversations.some(
        (conversation) => !conversation.isGroup || (conversation.memberIds?.length ?? 0) > 1,
      ),
    [conversations],
  );

  // Whether a link is on the clipboard: the invite page copies one, marked as
  // a link, on its App Store button. This asks iOS only whether a URL is there
  // (UIPasteboard.hasURLs), which reads nothing and shows no "allow paste"
  // prompt; the link itself is read only when the person presses Paste. Asked
  // when the screen shows and each time the app comes back, so someone who
  // installs, opens, and only then switches back to their messages still
  // sees it. People who did not come from an invite never see the card.
  const [inviteOnClipboard, setInviteOnClipboard] = useState(false);
  useEffect(() => {
    if (!showDemoCard) return;
    const check = () => {
      // Android has no "is there a link" question, only "is there text"
      // (ClipData's description, which reads nothing and shows no toast), so
      // there the card shows for any copied text, still to new users only.
      (Platform.OS === 'ios' ? Clipboard.hasUrlAsync() : Clipboard.hasStringAsync())
        .then(setInviteOnClipboard)
        .catch(() => setInviteOnClipboard(false));
    };
    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    const unfocus = navigation.addListener('focus', check);
    return () => {
      subscription.remove();
      unfocus();
    };
  }, [showDemoCard, navigation]);

  // Pasting into the "Were you invited?" card: an invite opens; anything else
  // is said not to be one, rather than landing in the ID field as if it were.
  const handleInvitePaste = (text: string) => {
    setErrorMessage(null);
    const invite = findInviteCode(text);
    if (invite) askToAcceptInvite(invite);
    else setErrorMessage(t('invite.error.notAnInvite'));
  };

  // Shown, like the demo card, until there is someone real to talk to. People
  // arrive alone and leave: an empty Seixo is of no use (2026-11-24: no real
  // conversation in three days). Two ways out, before the demo:
  // - someone who installed from an invite page finds the invite copied there
  //   (xeixos-corp.github.io/c/ copies it on the App Store button), and one
  //   tap on the system's own paste button opens the conversation;
  // - anyone else is pointed at inviting, which is what Seixo is for.
  const invitedCard = (
    <View style={[styles.demoCard, styles.invitedCard, { backgroundColor: colors.surface, borderColor: colors.accent }]}>
      <Text style={[styles.demoTitle, { color: colors.textPrimary }]}>{t('conversationList.invitedTitle')}</Text>
      <Text style={[styles.demoBody, { color: colors.textSecondary }]}>{t('conversationList.invitedBody')}</Text>
      <View style={styles.invitedPaste}>
        <PasteButton onPaste={handleInvitePaste} disabled={starting} />
      </View>
    </View>
  );

  const firstStepCards = (
    <>
      <View style={[styles.demoCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.demoTitle, { color: colors.textPrimary }]}>{t('conversationList.startTitle')}</Text>
        <Text style={[styles.demoBody, { color: colors.textSecondary }]}>{t('conversationList.startBody')}</Text>
        <Pressable
          onPress={() => void handleInvite()}
          disabled={inviting}
          style={({ pressed }) => [
            styles.demoButton,
            { backgroundColor: pressed ? colors.accentPressed : colors.accent },
            inviting && styles.busy,
          ]}
        >
          <Text style={[styles.demoButtonText, { color: colors.onAccent }]}>{t('invite.button')}</Text>
        </Pressable>
      </View>
    </>
  );

  const demoCard = (
    <View style={[styles.demoCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.demoTitle, { color: colors.textPrimary }]}>
        {t('conversationList.demoTitle')}
      </Text>
      <Text style={[styles.demoBody, { color: colors.textSecondary }]}>
        {t('conversationList.demoBody')}
      </Text>
      <Pressable
        onPress={handleTryDemo}
        disabled={starting}
        style={({ pressed }) => [
          styles.demoButton,
          { backgroundColor: pressed ? colors.accentPressed : colors.accent },
          starting && styles.busy,
        ]}
      >
        <Text style={[styles.demoButtonText, { color: colors.onAccent }]}>
          {t('conversationList.demoButton')}
        </Text>
      </Pressable>
    </View>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['bottom']}>
      <Text style={[styles.header, { color: colors.textPrimary }]}>{t('navigation.conversationList')}</Text>

      {/* First thing on the screen for someone who has just installed from an
          invite page, and absent for everyone else. */}
      {showDemoCard && inviteOnClipboard ? invitedCard : null}

      {shouldOfferBackup({ firstSeenAt, hasBackedUp, dismissed: backupPromptDismissed }, conversations.length) ? (
        <View style={[styles.backupNotice, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.backupNoticeText, { color: colors.textPrimary }]}>
            {t('conversationList.backupPromptTitle')}
          </Text>
          <Text style={[styles.backupNoticeHint, { color: colors.textSecondary }]}>
            {t('conversationList.backupPromptBody')}
          </Text>
          <View style={styles.backupNoticeActions}>
            <Pressable onPress={dismissBackupPrompt} hitSlop={8}>
              <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
                {t('conversationList.backupPromptDismiss')}
              </Text>
            </Pressable>
            <Pressable onPress={() => navigation.navigate('Backup')} hitSlop={8}>
              <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '600' }}>
                {t('conversationList.backupPromptAction')}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <View style={[styles.newConversationRow, { borderColor: colors.border }]}>
        <TextInput
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
          placeholder={t('conversationList.peerIdPlaceholder')}
          placeholderTextColor={colors.textSecondary}
          value={peerUserId}
          onChangeText={changePeerUserId}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!starting}
        />
        <PasteButton onPaste={handlePaste} disabled={starting} />
        <Pressable
          disabled={starting || !peerUserId.trim()}
          style={({ pressed }) => [
            styles.newConversationButton,
            { backgroundColor: pressed ? colors.accentPressed : colors.accent },
            (starting || !peerUserId.trim()) && styles.newConversationButtonDisabled,
          ]}
          onPress={handleStartConversation}
        >
          {starting ? (
            <ActivityIndicator color={colors.onAccent} size="small" />
          ) : (
            <Text style={[styles.newConversationButtonText, { color: colors.onAccent }]}>{t('conversationList.newButton')}</Text>
          )}
        </Pressable>
      </View>
      {idFromPaste ? (
        <Text style={[styles.pasteNote, { color: colors.success }]}>{t('peerId.foundInPaste')}</Text>
      ) : null}
      {/* The easiest way in: a link a friend taps. The ID field above stays
          for anyone who prefers it, and for the QR code. */}
      <Pressable
        onPress={() => void handleInvite()}
        disabled={inviting}
        style={({ pressed }) => [
          styles.inviteButton,
          { backgroundColor: pressed ? colors.accentPressed : colors.accent },
          inviting && styles.newConversationButtonDisabled,
        ]}
        accessibilityRole="button"
      >
        {inviting ? (
          <ActivityIndicator color={colors.onAccent} size="small" />
        ) : (
          <Text style={[styles.inviteButtonText, { color: colors.onAccent }]}>{t('invite.button')}</Text>
        )}
      </Pressable>
      {/* The list of invites lives in Settings now (Bruno, 2026-12-01): a
          link here under the button was noise for everyone. Right after an
          invite is made is the one moment someone may need it, to cancel a
          link sent to the wrong place, so that is when it is pointed to. */}
      {inviteCreated ? (
        <Pressable onPress={() => navigation.navigate('Invites')} hitSlop={6} style={styles.inviteListLink}>
          <Text style={{ color: colors.textSecondary, fontSize: 13, textAlign: 'center' }}>{t('invite.cancelHint')}</Text>
        </Pressable>
      ) : null}
      {notAnId ? <NotAnIdHelp onScanQr={() => navigation.navigate('ScanQr')} /> : null}
      {/* Side by side and equally weighted: these are two ways of starting
          something, not a main action and a footnote. Stacked as plain text
          links they read as leftovers under the input rather than as things
          you can press. */}
      <View style={styles.actionRow}>
        <Pressable
          onPress={() => setShowMyId(true)}
          style={({ pressed }) => [
            styles.actionButton,
            { borderColor: colors.border, backgroundColor: pressed ? colors.surfaceAlt : colors.surface },
          ]}
        >
          <Text style={[styles.actionButtonText, { color: colors.accent }]}>
            {t('conversationList.myIdButton')}
          </Text>
        </Pressable>

        <Pressable
          onPress={handleCreateGroup}
          disabled={creatingGroup}
          style={({ pressed }) => [
            styles.actionButton,
            { borderColor: colors.border, backgroundColor: pressed ? colors.surfaceAlt : colors.surface },
            creatingGroup && styles.busy,
          ]}
        >
          <Text style={[styles.actionButtonText, { color: colors.accent }]}>
            {creatingGroup ? t('conversationList.creatingGroup') : t('conversationList.newGroupButton')}
          </Text>
        </Pressable>
      </View>

      {errorMessage ? (
        <Text style={[styles.errorText, { color: colors.danger }]}>{errorMessage}</Text>
      ) : null}

      {showSearch ? (
        <TextInput
          style={[styles.searchInput, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.surface }]}
          placeholder={t('conversationList.searchPlaceholder')}
          placeholderTextColor={colors.textSecondary}
          value={searchQuery}
          onChangeText={setSearchQuery}
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="while-editing"
        />
      ) : null}

      {/* The official Seixo conversation (it replaced the notice card on
          2026-12-01): always first, for everyone, including someone who has
          just arrived, who finds a welcome there. Hidden while searching,
          where it would only be in the way. */}
      {!searchQuery ? <SeixoNewsRow onPress={() => navigation.navigate('SeixoNews')} /> : null}

      <FlatList
        data={matchingConversations}
        keyExtractor={(item) => item.channelId}
        renderItem={({ item }) => (
          <ConversationRow
            conversation={item}
            messages={messagesByChannel[item.channelId]}
            unread={unreadCount(item, messagesByChannel[item.channelId])}
            onPress={() => navigation.navigate('Conversation', item)}
            onLongPress={() => openRowActions(item)}
          />
        )}
        ListHeaderComponent={
          showDemoCard && !searchQuery && matchingConversations.length > 0 ? (
            <View style={styles.demoHeader}>
              {firstStepCards}
              {demoCard}
            </View>
          ) : null
        }
        ListEmptyComponent={
          searchQuery ? (
            <View style={styles.empty}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {t('conversationList.searchNoResults', { query: searchQuery })}
              </Text>
            </View>
          ) : (
          <View style={styles.empty}>
            {/* The mascot greets someone who has just arrived, above the cards
                that show how to begin. */}
            <View style={styles.emptyGreeting}>
              <PebbleMascot mood="wave" size={110} accent={colors.accent} />
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>{t('conversationList.emptyTitle')}</Text>
            </View>
            {firstStepCards}
            {demoCard}
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              {t('conversationList.emptyState')}
            </Text>
            <View style={styles.myIdCardWrapper}>
              <MyIdCard />
            </View>
          </View>
          )
        }
      />
      <Modal
        visible={showMyId}
        transparent
        animationType="fade"
        onRequestClose={() => setShowMyId(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setShowMyId(false)}>
          <Pressable
            style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={() => {}}
          >
            <MyIdCard />
            <Pressable onPress={() => setShowMyId(false)} hitSlop={8} style={styles.modalCloseRow}>
              <Text style={{ color: colors.textSecondary, fontSize: 15 }}>
                {t('conversationList.myIdClose')}
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={renaming !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setRenaming(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
              {t('conversationList.renameTitle')}
            </Text>
            <Text style={[styles.modalHint, { color: colors.textSecondary }]}>
              {t('conversationList.renameHint')}
            </Text>
            <TextInput
              style={[styles.modalInput, { color: colors.textPrimary, borderColor: colors.border }]}
              placeholder={t('conversationList.renamePlaceholder')}
              placeholderTextColor={colors.textSecondary}
              value={nicknameDraft}
              onChangeText={setNicknameDraft}
              autoFocus
              maxLength={40}
            />
            <View style={styles.modalButtons}>
              <Pressable onPress={() => setRenaming(null)} hitSlop={8}>
                <Text style={{ color: colors.textSecondary, fontSize: 15 }}>
                  {t('conversationList.renameCancel')}
                </Text>
              </Pressable>
              <Pressable onPress={confirmRename} hitSlop={8}>
                <Text style={{ color: colors.accent, fontSize: 15, fontWeight: '600' }}>
                  {t('conversationList.renameSave')}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <Welcome2 />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  emptyGreeting: {
    alignItems: 'center',
    gap: 8,
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
  },
  inviteButton: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
    // The "see your invites" link used to sit below and keep the next row
    // at a distance; without it the buttons ran together (Bruno, 12-01).
    marginBottom: 16,
  },
  inviteButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  inviteListLink: {
    alignSelf: 'center',
    paddingHorizontal: 16,
    marginTop: -6,
    marginBottom: 16,
  },
  pasteNote: {
    fontSize: 13,
    marginBottom: 8,
  },
  conversationName: {
    fontSize: 16,
    flexShrink: 1,
  },
  conversationId: {
    fontSize: 11,
    marginTop: 2,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  actionButton: {
    // Equal halves, so neither reads as the more important one.
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  modalCloseRow: {
    alignItems: 'center',
    paddingTop: 4,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
    gap: 12,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  modalHint: {
    fontSize: 13,
    lineHeight: 18,
  },
  // Same look as `input`, minus its `flex: 1`. That property means "fill the
  // remaining width" in the horizontal new-conversation row it was written
  // for, but "fill the remaining height" here in a vertical card that sizes
  // to its content -- which collapsed this field to zero height. It still
  // took keystrokes, so text went in and saving worked; you just could not
  // see what you were typing.
  modalInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 20,
    marginTop: 4,
  },
  container: {
    flex: 1,
    paddingHorizontal: 20,
  },
  backupNotice: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    gap: 6,
  },
  backupNoticeText: { fontSize: 15, fontWeight: '600' },
  backupNoticeHint: { fontSize: 13, lineHeight: 18 },
  backupNoticeActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 20,
    marginTop: 6,
  },
  headerButtons: {
    flexDirection: 'row',
    gap: 14,
    paddingRight: 4,
  },
  header: {
    fontSize: 32,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginTop: 8,
    marginBottom: 14,
  },
  newConversationRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  input: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  newConversationButton: {
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 64,
  },
  newConversationButtonDisabled: {
    opacity: 0.6,
  },
  newConversationButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 13,
    marginBottom: 8,
  },
  conversationRow: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  busy: {
    opacity: 0.6,
  },
  searchInput: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  conversationRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  conversationNameUnread: {
    fontWeight: '700',
  },
  unreadBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  empty: {
    marginTop: 48,
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  demoHeader: {
    marginBottom: 12,
  },
  invitedCard: {
    borderWidth: 2,
    marginBottom: 12,
  },
  invitedPaste: {
    flexDirection: 'row',
    marginTop: 10,
  },
  demoCard: {
    marginTop: 20,
    width: '100%',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 16,
    gap: 6,
  },
  demoTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  demoBody: {
    fontSize: 14,
    lineHeight: 19,
  },
  demoButton: {
    marginTop: 8,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  demoButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  myIdCardWrapper: {
    marginTop: 24,
    width: '100%',
  },
  emptyText: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 20,
  },
});
