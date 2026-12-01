// Fingerprint / face lock for return visits on this device.
// Phones: the system biometric prompt (expo-local-authentication). Web and desktop: the device's own
// passkey prompt (WebAuthn platform authenticator: Windows Hello, Touch ID, Android fingerprint).
// It is a lock on this device on top of the emailed-code sign-in; the fingerprint never leaves the device.
import * as LocalAuthentication from 'expo-local-authentication';
import { fromBase64, randomBytes, toBase64 } from '../core/util';
import { isWeb, kv } from './platform';

const KEY = 'av.deviceLock.v1';

interface LockRecord {
  on: boolean;
  credentialId?: string; // web passkey id
}

async function read(): Promise<LockRecord> {
  try {
    const raw = await kv.get(KEY);
    return raw ? JSON.parse(raw) : { on: false };
  } catch {
    return { on: false };
  }
}

function webAuthn(): any {
  return isWeb && typeof window !== 'undefined' && (window as any).PublicKeyCredential && navigator.credentials ? navigator.credentials : null;
}

/** Whether this device can do a fingerprint / face check at all. */
export async function lockAvailable(): Promise<boolean> {
  try {
    if (isWeb) {
      const P = (window as any).PublicKeyCredential;
      return !!P && !!webAuthn() && (await P.isUserVerifyingPlatformAuthenticatorAvailable());
    }
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}

export async function lockEnabled(): Promise<boolean> {
  return (await read()).on;
}

/** Turns the lock on: asks for the fingerprint / face once to register this device. */
export async function enableLock(account: { email: string; name: string }): Promise<void> {
  if (isWeb) {
    const cred: any = await webAuthn()?.create({
      publicKey: {
        challenge: randomBytes(32),
        rp: { name: 'AssetsVault', id: window.location.hostname },
        user: { id: randomBytes(16), name: account.email, displayName: account.name || account.email },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60_000,
        attestation: 'none',
      },
    });
    if (!cred) throw new Error('This browser cannot use a fingerprint or face check');
    await kv.set(KEY, JSON.stringify({ on: true, credentialId: toBase64(new Uint8Array(cred.rawId)) }));
    return;
  }
  const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Turn on fingerprint / face lock' });
  if (!r.success) throw new Error('The fingerprint / face check did not finish');
  await kv.set(KEY, JSON.stringify({ on: true }));
}

export async function disableLock() {
  await kv.remove(KEY);
}

/** Asks for the fingerprint / face. Resolves true when it matched. */
export async function unlockWithDevice(): Promise<boolean> {
  const rec = await read();
  if (!rec.on) return true;
  try {
    if (isWeb) {
      if (!rec.credentialId) return false;
      const got = await webAuthn()?.get({
        publicKey: { challenge: randomBytes(32), allowCredentials: [{ type: 'public-key', id: fromBase64(rec.credentialId) }], userVerification: 'required', timeout: 60_000 },
      });
      return !!got;
    }
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock AssetsVault' });
    return r.success;
  } catch {
    return false;
  }
}

/** A short name for this device, e.g. "Chrome on Windows". */
export function deviceLabel(): string {
  if (!isWeb || typeof navigator === 'undefined') return 'AssetsVault app';
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'device';
  const app = /Electron\//.test(ua) ? 'AssetsVault desktop' : browser;
  return `${app} on ${os}`;
}

/** A random id for this device, kept in its storage. */
export async function deviceId(): Promise<string> {
  let id = await kv.get('av.deviceId').catch(() => null);
  if (!id) {
    id = `dev_${toBase64(randomBytes(9)).replace(/[^A-Za-z0-9]/g, '')}`;
    await kv.set('av.deviceId', id).catch(() => {});
  }
  return id;
}
