// Sign-in security: fingerprint / face lock, 2-step sign-in with an authenticator app, and the device list.
import React, { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { MfaEnrollment } from '../core/backend';
import { formatLocalDateTime } from '../core/util';
import { deviceId, disableLock, enableLock, lockAvailable, lockEnabled, unlockWithDevice } from '../lib/deviceLock';
import { confirmAsync } from '../lib/platform';
import { useTheme } from '../lib/theme';
import { useVault } from '../lib/VaultContext';
import { Badge, Btn, Card, Field, H, Row, T, Toggle } from './ui';

/** Shown on return visits when the fingerprint / face lock is on. */
export function LockScreen() {
  const { setStage, signOut, svc } = useVault();
  const c = useTheme();
  const [failed, setFailed] = useState(false);
  const unlock = async () => {
    if (await unlockWithDevice()) setStage('ready');
    else setFailed(true);
  };
  useEffect(() => {
    void unlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', padding: 24 }} testID="lock-screen">
      <View style={{ maxWidth: 440, width: '100%', gap: 14 }}>
        <T size={48} style={{ textAlign: 'center' }}>🔒</T>
        <H>AssetsVault is locked</H>
        <T sub>{svc.me ? `${svc.me.name} · ${svc.me.email}` : ''}</T>
        {failed ? <T color={c.danger}>The fingerprint / face check did not match. Try again, or sign out and sign in with your email code.</T> : null}
        <Btn icon="👆" label="Unlock with fingerprint / face" onPress={unlock} testID="unlock-device" />
        <Btn kind="ghost" label="Sign out and use my email code" onPress={signOut} />
      </View>
    </View>
  );
}

/** Asks for the 6-digit code from the authenticator app during sign-in. */
export function MfaCodeCard({ factorId, onDone }: { factorId: string; onDone: () => Promise<void> }) {
  const { rt } = useVault();
  const [code, setCode] = useState('');
  return (
    <Card testID="mfa-step">
      <H>Enter the code from your authenticator app</H>
      <T sub>You turned on 2-step sign-in. Open Google Authenticator, Microsoft Authenticator or Authy and type the 6-digit code shown for AssetsVault.</T>
      <Field label="6-digit app code" value={code} onChange={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboard="numeric" testID="mfa-code" autoFocus />
      <Btn
        label="Verify and continue"
        testID="mfa-verify"
        disabled={code.length !== 6}
        onPress={async () => {
          await rt!.backend.mfaVerify!(factorId, code);
          await onDone();
        }}
      />
    </Card>
  );
}

/** Settings > Security. */
export function SecuritySettings() {
  const { rt, svc, showToast } = useVault();
  const [mfa, setMfa] = useState<{ enabled: boolean; factorId?: string } | null>(null);
  const [enroll, setEnroll] = useState<MfaEnrollment | null>(null);
  const [code, setCode] = useState('');
  const [lockOn, setLockOn] = useState(false);
  const [lockOk, setLockOk] = useState(false);
  const [thisDevice, setThisDevice] = useState('');
  const refresh = async () => {
    if (rt?.backend.mfaStatus) setMfa(await rt.backend.mfaStatus().catch(() => null));
    setLockOn(await lockEnabled());
  };
  useEffect(() => {
    void refresh();
    void lockAvailable().then(setLockOk);
    void deviceId().then(setThisDevice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rt]);
  const devices = svc.me?.devices ?? [];
  return (
    <>
      <Card testID="security-2fa">
        <H>2-step sign-in (authenticator app)</H>
        <T sub>After the emailed code, also ask for a 6-digit code from an app on your phone (Google Authenticator, Microsoft Authenticator, Authy). Recommended for admins, who can see everything.</T>
        {mfa?.enabled ? (
          <>
            <Badge label="On" tone="ok" />
            <Btn
              small
              kind="ghost"
              label="Turn off 2-step sign-in"
              testID="mfa-off"
              onPress={async () => {
                if (!(await confirmAsync('Turn off 2-step sign-in?', 'Signing in will need only the emailed code again.', 'Turn off'))) return;
                await rt!.backend.mfaRemove!(mfa.factorId!);
                await refresh();
                showToast('2-step sign-in is off');
              }}
            />
          </>
        ) : enroll ? (
          <>
            <T bold>1. In your authenticator app, add an account by scanning this code or typing the key.</T>
            {enroll.qr ? <Image source={{ uri: enroll.qr }} style={{ width: 180, height: 180, backgroundColor: '#fff' }} accessibilityLabel="QR code" /> : null}
            <T sub>Key:</T>
            <T bold testID="mfa-secret" raw>{enroll.secret.replace(/(.{4})/g, '$1 ').trim()}</T>
            <T bold>2. Type the 6-digit code the app shows.</T>
            <Field label="6-digit app code" value={code} onChange={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboard="numeric" testID="mfa-enroll-code" />
            <Row wrap>
              <Btn
                label="Turn on"
                testID="mfa-enroll-verify"
                disabled={code.length !== 6}
                onPress={async () => {
                  await rt!.backend.mfaVerify!(enroll.factorId, code);
                  setEnroll(null);
                  setCode('');
                  await refresh();
                  showToast('2-step sign-in is on. Keep the app on your phone.');
                }}
              />
              <Btn kind="ghost" label="Cancel" onPress={() => setEnroll(null)} />
            </Row>
          </>
        ) : rt?.backend.mfaEnroll ? (
          <Btn kind="secondary" icon="🔑" label="Set up an authenticator app" testID="mfa-setup" onPress={async () => setEnroll(await rt.backend.mfaEnroll!())} />
        ) : (
          <T sub>Not available here.</T>
        )}
      </Card>
      <Card testID="security-lock">
        <H>Fingerprint / face lock on this device</H>
        <T sub>When you come back to AssetsVault on this phone or computer, it asks for your fingerprint or face (Windows Hello, Touch ID, Android fingerprint) before showing anything. The fingerprint never leaves the device.</T>
        {lockOk ? (
          <Toggle
            label="Ask for fingerprint / face when I open AssetsVault"
            value={lockOn}
            testID="device-lock"
            onChange={async (v) => {
              try {
                if (v) await enableLock({ email: svc.me?.email ?? '', name: svc.me?.name ?? '' });
                else await disableLock();
                setLockOn(v);
                showToast(v ? 'Fingerprint / face lock is on for this device' : 'Lock turned off');
              } catch (e: any) {
                showToast(e?.message ?? String(e));
              }
            }}
          />
        ) : (
          <T sub>This device or browser has no fingerprint or face reader set up.</T>
        )}
      </Card>
      <Card testID="security-devices">
        <H>Where you are signed in</H>
        <T sub>Devices that opened AssetsVault with your email. If you see one you do not know, sign out everywhere else and turn on 2-step sign-in.</T>
        {devices.map((d) => (
          <Row key={d.id} style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T bold raw>
                {d.label}
                {d.id === thisDevice ? ' · this device' : ''}
              </T>
              <T sub raw>
                {formatLocalDateTime(d.lastAt)} · first {formatLocalDateTime(d.firstAt)}
              </T>
            </View>
            {d.id !== thisDevice ? <Btn small kind="ghost" label="Forget" onPress={() => svc.forgetDevice(d.id)} /> : null}
          </Row>
        ))}
        {!devices.length ? <T sub>Only this device so far.</T> : null}
        {rt?.backend.signOutOthers ? (
          <Btn
            small
            kind="secondary"
            icon="🚪"
            label="Sign out on all other devices"
            testID="sign-out-others"
            onPress={async () => {
              if (!(await confirmAsync('Sign out everywhere else?', 'Other phones and computers will need the emailed code again.', 'Sign out others'))) return;
              await rt.backend.signOutOthers!();
              for (const d of devices) if (d.id !== thisDevice) await svc.forgetDevice(d.id);
              showToast('Signed out on all other devices');
            }}
          />
        ) : null}
      </Card>
      <Card>
        <H>How your data is protected</H>
        <T sub>Sign-in with a one-time code emailed to you (or your Google account), plus the app code if you turn it on · documents encrypted on the device (AES-256-GCM) · each family's data kept separate by the server · screenshots blocked on Android.</T>
      </Card>
    </>
  );
}
