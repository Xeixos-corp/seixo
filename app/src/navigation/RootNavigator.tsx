import React from 'react';
import { ProfileScreen } from '../screens/ProfileScreen';
import { Image, Platform, Text, View } from 'react-native';
// Not in package.json on purpose: it is native-stack's own dependency, and
// adding it separately made npm upgrade the whole navigation stack, iOS too.
import { Header, HeaderBackButton, getHeaderTitle } from '@react-navigation/elements';
import type { NativeStackHeaderProps } from '@react-navigation/native-stack';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../theme/ThemeProvider';
import { navigationRef } from './navigationRef';
import { tryOpenPendingConversation } from '../notifications/notificationRouting';
import { OnboardingScreen } from '../screens/OnboardingScreen';
import { ConversationListScreen } from '../screens/ConversationListScreen';
import { ConversationScreen } from '../screens/ConversationScreen';
import { BlockedPeersScreen } from '../screens/BlockedPeersScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { ScanQrScreen } from '../screens/ScanQrScreen';
import { InvitesScreen } from '../screens/InvitesScreen';
import { SeixoNewsScreen } from '../screens/SeixoNewsScreen';
import { VerifiedBadge } from '../components/icons';
import { SEIXO_AVATAR, VERIFIED_BLUE } from '../components/SeixoNewsRow';
import { OpenSourceScreen } from '../screens/OpenSourceScreen';
import { BackupScreen } from '../screens/BackupScreen';
import { NotificationSoundScreen } from '../screens/NotificationSoundScreen';
import { ServerFootprintScreen } from '../screens/ServerFootprintScreen';
import { MessageServerViewScreen } from '../screens/MessageServerViewScreen';
import { AppLockSettingsScreen } from '../screens/AppLockSettingsScreen';
import { RestoreBackupScreen } from '../screens/RestoreBackupScreen';
import { ShareTargetScreen } from '../screens/ShareTargetScreen';
import type { SharedImage } from '../store/pendingShareStore';

export type RootStackParamList = {
  Onboarding: undefined;
  ConversationList: undefined;
  /**
   * `initialDraft` pre-fills the input box -- used by sharing from another app,
   * which places text without ever sending it. `initialImage` does the same
   * for a shared photo: it is offered above the input box, not sent.
   */
  Conversation: {
    channelId: string;
    peerUserId: string;
    initialDraft?: string;
    initialImage?: SharedImage;
    /** Messages to send here as forwarded, on arrival (messaging/forward.ts). */
    forwarded?: import('../messaging/forward').ForwardItem[];
  };
  BlockedPeers: undefined;
  Settings: undefined;
  Profile: undefined;
  NotificationSound: undefined;
  ServerFootprint: undefined;
  AppLockSettings: undefined;
  /** One message as the server holds it. `sentAt` for when the row is already gone. */
  MessageServerView: {
    messageId: string;
    isMine: boolean;
    sentAt: string;
    /** What the stored object is, which only the phone knows: the server sees opaque bytes. */
    attachment?: 'photo' | 'file';
    /**
     * Seixo 2.0: this message went through a mailbox, which the server keeps
     * only until the recipient collects it, so there is no row to read back.
     */
    throughMailbox?: boolean;
  };
  ScanQr: undefined;
  Invites: undefined;
  /** The official, read-only Seixo conversation (the notices). */
  SeixoNews: undefined;
  OpenSource: undefined;
  Backup: undefined;
  RestoreBackup: undefined;
  ShareTarget: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

export function RootNavigator() {
  const { colors, colorScheme } = useAppTheme();
  const { t } = useTranslation();

  const navigationTheme = {
    ...(colorScheme === 'dark' ? DarkTheme : DefaultTheme),
    colors: {
      ...(colorScheme === 'dark' ? DarkTheme.colors : DefaultTheme.colors),
      background: colors.background,
      card: colors.surface,
      text: colors.textPrimary,
      border: colors.border,
      primary: colors.accent,
    },
  };

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navigationTheme}
      // A notification tapped while the app was closed is handled before any
      // of this exists, so the request waits here for somewhere to go.
      onReady={tryOpenPendingConversation}
      // And again once the start screen has handed over to the list, which
      // is when a tapped notification can safely open its conversation.
      onStateChange={tryOpenPendingConversation}
    >
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.textPrimary,
          contentStyle: { backgroundColor: colors.background },
          // Android draws the header in JavaScript instead of the native
          // toolbar. react-native-screens 4.4 on the new architecture does not
          // pass touches to buttons inside the native Android header (fixed
          // upstream in 4.6, software-mansion/react-native-screens#2466, which
          // Expo SDK 52 does not ship): the conversation's ⋯, Scan and
          // Settings did nothing. iOS keeps its native header.
          ...(Platform.OS === 'android' ? { header: AndroidHeader } : null),
        }}
      >
        <Stack.Screen name="Onboarding" component={OnboardingScreen} options={{ headerShown: false }} />
        <Stack.Screen
          name="ConversationList"
          component={ConversationListScreen}
          // No header title: the screen draws its own, larger one. Having
          // both wrote "Conversas" twice and left the three header buttons
          // squeezed against it.
          options={{ title: '' }}
        />
        <Stack.Screen name="Conversation" component={ConversationScreen} options={{ title: t('navigation.conversation') }} />
        <Stack.Screen
          name="BlockedPeers"
          component={BlockedPeersScreen}
          options={{ title: t('navigation.blockedPeers') }}
        />
        <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: t('navigation.settings') }} />
        <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: t('navigation.profile') }} />
        <Stack.Screen
          name="NotificationSound"
          component={NotificationSoundScreen}
          options={{ title: t('navigation.notificationSound') }}
        />
        <Stack.Screen
          name="ServerFootprint"
          component={ServerFootprintScreen}
          options={{ title: t('navigation.serverFootprint') }}
        />
        <Stack.Screen
          name="AppLockSettings"
          component={AppLockSettingsScreen}
          options={{ title: t('navigation.appLockSettings') }}
        />
        <Stack.Screen
          name="MessageServerView"
          component={MessageServerViewScreen}
          options={{ title: t('navigation.messageServerView') }}
        />
        <Stack.Screen name="ScanQr" component={ScanQrScreen} options={{ title: t('navigation.scanQr') }} />
        <Stack.Screen name="Invites" component={InvitesScreen} options={{ title: t('navigation.invites') }} />
        <Stack.Screen
          name="SeixoNews"
          component={SeixoNewsScreen}
          options={{
            title: t('seixoNews.name'),
            // The name with its badge, as in the list.
            headerTitle: () => (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Image source={SEIXO_AVATAR} style={{ width: 28, height: 28, borderRadius: 14 }} />
                <Text style={{ fontSize: 17, fontWeight: '600', color: colors.textPrimary }}>{t('seixoNews.name')}</Text>
                <VerifiedBadge size={16} color={VERIFIED_BLUE} />
              </View>
            ),
          }}
        />
        <Stack.Screen name="OpenSource" component={OpenSourceScreen} options={{ title: t('navigation.openSource') }} />
        <Stack.Screen name="Backup" component={BackupScreen} options={{ title: t('navigation.backup') }} />
        <Stack.Screen
          name="ShareTarget"
          component={ShareTargetScreen}
          options={{ title: t('navigation.shareTarget') }}
        />
        <Stack.Screen
          name="RestoreBackup"
          component={RestoreBackupScreen}
          options={{ title: t('navigation.restoreBackup') }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

/**
 * The header for Android: React Navigation's own JavaScript header, given the
 * same options the native one would read, so each screen's title,
 * headerRight and headerLeft work unchanged.
 */
function AndroidHeader({ options, route, back, navigation }: NativeStackHeaderProps) {
  const { headerLeft, headerRight, headerBackTitle } = options;
  return (
    <Header
      title={getHeaderTitle(options, route.name)}
      back={back}
      headerStyle={options.headerStyle as never}
      headerTintColor={options.headerTintColor}
      headerTitleStyle={options.headerTitleStyle as never}
      headerTitleAlign={options.headerTitleAlign}
      headerShadowVisible={options.headerShadowVisible}
      // As native-stack's own JavaScript header does (its web view): a
      // screen's headerLeft if it has one, otherwise a back button.
      headerLeft={
        typeof headerLeft === 'function'
          ? ({ label, ...rest }) => headerLeft({ ...rest, label: headerBackTitle ?? label, canGoBack: Boolean(back) })
          : back
            ? ({ tintColor, label, ...rest }) => (
                <HeaderBackButton
                  {...rest}
                  label={headerBackTitle ?? label}
                  tintColor={tintColor}
                  onPress={navigation.goBack}
                />
              )
            : undefined
      }
      headerRight={
        typeof headerRight === 'function'
          ? (props) => headerRight({ ...props, canGoBack: Boolean(back) })
          : undefined
      }
    />
  );
}
