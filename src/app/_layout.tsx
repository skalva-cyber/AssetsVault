import * as ScreenCapture from 'expo-screen-capture';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SignIn } from '../components/Onboarding';
import { LockScreen } from '../components/Security';
import { ConfirmHost, T, Toast } from '../components/ui';
import { SERIF, useTheme } from '../lib/theme';
import { useVault, VaultProvider } from '../lib/VaultContext';

function Gate() {
  const { stage, svc } = useVault();
  const c = useTheme();
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    // Block screenshots/recording on Android and blur the app-switcher preview on iOS.
    if (Platform.OS === 'android') void ScreenCapture.preventScreenCaptureAsync('vault').catch(() => {});
    if (Platform.OS === 'ios') void ScreenCapture.enableAppSwitcherProtectionAsync(1).catch(() => {});
    const sub = AppState.addEventListener('change', (s) => setHidden(s !== 'active'));
    return () => sub.remove();
  }, []);

  const opened = stage === 'ready' && !!svc.household;
  let overlay: React.ReactNode = null;
  if (stage === 'loading')
    overlay = (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg }}>
        <ActivityIndicator size="large" color={c.primary} />
      </View>
    );
  else if (stage === 'signedOut') overlay = <SignIn />;
  else if (stage === 'locked') overlay = <LockScreen />;
  const content = (
    <>
      {opened ? (
        <View style={{ flex: 1, display: stage === 'ready' ? 'flex' : 'none' }} aria-hidden={stage !== 'ready'}>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: c.card },
              headerTintColor: c.primary,
              headerTitleStyle: { color: c.text, fontSize: 20, fontWeight: '700', fontFamily: SERIF },
              contentStyle: { backgroundColor: c.bg },
            }}
          />
        </View>
      ) : null}
      {overlay}
    </>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <StatusBar style="auto" />
      {content}
      {Platform.OS === 'web' ? <ConfirmHost /> : null}
      <Toast />
      {hidden && Platform.OS !== 'web' ? (
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
          <T size={40}>🏛️</T>
        </View>
      ) : null}
    </View>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <VaultProvider>
        <Gate />
      </VaultProvider>
    </SafeAreaProvider>
  );
}
