import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import './src/i18n';
import { ThemeProvider } from './src/theme/ThemeProvider';
import { RootNavigator } from './src/navigation/RootNavigator';
import { resumeIdentityIfRegistered } from './src/identity/registerIdentity';
import { useScreenshotProtection } from './src/hooks/useScreenshotProtection';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { useMessageSync } from './src/messaging/useMessageSync';
import { useProfileSync } from './src/profile/profileSync';
import { AppLockGate } from './src/components/AppLockGate';
import { TermsGate } from './src/components/TermsGate';
import { SplashOverlay } from './src/components/SplashOverlay';
import { usePushRegistration } from './src/notifications/usePushRegistration';
import { clearVoiceCache } from './src/audio/voiceFiles';
import { ShareIntentProvider } from 'expo-share-intent';
import { SharedContentListener } from './src/components/SharedContentListener';
import { InviteLinkListener } from './src/components/InviteLinkListener';
import { CallOverlay } from './src/components/CallOverlay';
import { useAppBadge } from './src/notifications/useAppBadge';
import { startImageJanitor } from './src/messaging/attachments';
import { MenuSheetHost } from './src/components/MenuSheet';
import { startAndroidCallActions } from './src/calls/callManager';

// Called before the component tree exists, which is the point: the native
// splash must be told to stay up before React has a chance to render a blank
// frame behind it. A rejection here is not worth handling -- the only
// consequence is the splash hiding on its own schedule.
void SplashScreen.preventAutoHideAsync().catch(() => {});

// How long the launch screen stays up at minimum: the light crossing the
// pebble (SplashOverlay) ends at about 640 ms, and a moment after it the
// app takes over. Shorter than the 1100 ms of the still screen before 2.0.x:
// the movement is the point, not the wait. The app is usually ready well
// before this, so this is what decides the duration in practice.
const MINIMUM_SPLASH_MS = 780;

export default function App() {
  useScreenshotProtection();
  // Receives messages for every conversation, not just the one on screen.
  useMessageSync();
  // Handles taps on notifications. The permission prompt and the token wait
  // for an identity -- see useRegisterPushToken for why.
  usePushRegistration();
  // Keeps the number on the app icon equal to the unread messages here.
  useAppBadge();
  // Gives this phone's optional profile to the people chosen, and only them.
  useProfileSync();

  const [splashVisible, setSplashVisible] = useState(true);

  // Deletes a decrypted picture the moment its message goes, by whatever
  // route, and picks up any fetch the last session left unfinished.
  useEffect(() => startImageJanitor(), []);

  // First thing, before the identity and the conversations load: an Android
  // phone opened over its lock screen by a ringing call must cover the app
  // with the call screen at once, not after start-up has run its course.
  useEffect(() => {
    startAndroidCallActions();
  }, []);

  useEffect(() => {
    // Decrypted audio is written to disk only while it is playing, and
    // deleted immediately after -- but a crash or a force-quit mid-playback
    // skips that, and the file would then outlive the message it came from.
    // Emptying the directory at launch is the backstop.
    void clearVoiceCache();
  }, []);

  useEffect(() => {
    // Hand over from the native splash to SplashOverlay immediately. They are
    // drawn to look identical, so nothing changes on screen except that the
    // light can now move across the pebble.
    void SplashScreen.hideAsync().catch(() => {});
    const timer = setTimeout(() => setSplashVisible(false), MINIMUM_SPLASH_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    // Fire-and-forget: OnboardingScreen awaits the same memoized promise to
    // show loading/error state, this just gets it started as early as
    // possible so returning users don't wait on the onboarding screen.
    //
    // Resume, not register: this must not create an account for someone who
    // has not asked for one. A fresh install that signed up here would leave
    // anyone restoring a backup already holding a different identity, and no
    // route back to theirs. Creating is the onboarding button's job.
    resumeIdentityIfRegistered().catch((error) => {
      console.error('[App] resumeIdentityIfRegistered failed', error);
    });
  }, []);

  return (
    // Outside ThemeProvider on purpose, so a failure in the theme itself is
    // still reported rather than showing a blank screen.
    <ErrorBoundary>
      {/* Outermost provider, as expo-share-intent requires, so a link
          shared while the app was closed is caught on the first render. */}
      <ShareIntentProvider>
      <ThemeProvider>
        {/* Only parks what was shared; choosing where it goes happens
            behind the lock and the terms, in the conversation list. */}
        <SharedContentListener />
        {/* Same idea for invite links: parked here, answered in the list. */}
        <InviteLinkListener />
        {/* Inside ThemeProvider (the lock screen needs colours) but outside
            the navigator, so nothing behind the lock is ever mounted or
            briefly visible. Message sync above stays running regardless --
            messages should keep arriving while the app is locked. */}
        <AppLockGate>
          {/* Inside the lock, so a locked phone shows the lock and not the
              terms; outside the navigator, so no screen is reachable before
              they are accepted -- including restoring a backup. */}
          <TermsGate>
            <RootNavigator />
            {/* Behind the lock and the terms, like every screen. */}
            <CallOverlay />
            {/* Android's menus (MenuSheet.tsx); nothing on iOS. */}
            <MenuSheetHost />
          </TermsGate>
        </AppLockGate>
        <StatusBar style="auto" />
        {/* Last child, so it covers everything -- including the lock screen,
            which should not flash into view during launch. */}
        <SplashOverlay visible={splashVisible} />
      </ThemeProvider>
      </ShareIntentProvider>
    </ErrorBoundary>
  );
}
