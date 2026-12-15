// Wires the app together: picks the backend (offline dev backend or Supabase) and the email
// transport (in-app Dev Mailbox or Supabase Edge Function → Resend) from configuration.
import { sendCodeEmail } from './codeMail';
import { apiBase } from './ai';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRandomValues } from 'expo-crypto';
import { SupabaseBackend } from '../backend/supabase';
import { AuthUser, Backend, MemoryBackend } from '../core/backend';
import { hashSecret, isSealed, newSalt } from '../core/crypto';
import { DevMailbox, EdgeFunctionTransport, EmailTransport } from '../core/email';
import { installQuarterlySchedule } from '../core/quarterly';
import { VaultService } from '../core/service';
import { fromBase64, setRandomSource, toBase64 } from '../core/util';
import { desktopDeviceKey, isWeb, kv, makeBlobStore, resealStorage, secure, setAtRestKey } from './platform';
import { Lang, LANGUAGES, setDeviceLanguage } from './i18n';
import { loadRegionOverride } from './region';

setRandomSource((n) => {
  const out = new Uint8Array(n);
  const c: any = (globalThis as any).crypto;
  if (c?.getRandomValues) c.getRandomValues(out);
  else getRandomValues(out);
  return out;
});

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export type Mode = 'local' | 'supabase';

/** Where the family's data is kept: on this laptop (desktop app default) or in the web account (cloud). */
export type Storage = 'laptop' | 'web';
const STORAGE_PREF = 'av.storage.v1';

/** The installed Windows / desktop app (served from app://assetsvault). */
export function isDesktop() {
  return isWeb && typeof window !== 'undefined' && window.location.protocol === 'app:';
}

/** True when this build can reach the web account (cloud vault). */
export function cloudConfigured() {
  return !!(SUPABASE_URL && SUPABASE_ANON_KEY);
}

/** A separate connection to the web account, used by "Upload to web" while the vault itself stays on the laptop. */
export function makeCloudBackend(): SupabaseBackend {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) throw new Error('This app is not connected to a web portal');
  return new SupabaseBackend(SUPABASE_URL, SUPABASE_ANON_KEY, isWeb ? undefined : AsyncStorage);
}

/** The web portal's address, put in the email sent after an upload. */
export function webPortalUrl() {
  if (isWeb && typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)) return `${window.location.origin}/`;
  return 'https://assetsvault.vercel.app/';
}

/** Desktop app: laptop unless the person chose the web account (or used the web account before laptop mode existed). */
async function desktopStorage(): Promise<Storage> {
  const q = new URLSearchParams(window.location.search).get('storage');
  if (q === 'laptop' || q === 'web') {
    await kv.set(STORAGE_PREF, q);
    return q;
  }
  const saved = await kv.get(STORAGE_PREF);
  if (saved === 'laptop' || saved === 'web') return saved;
  // Installed before laptop mode and already signed in to the web account: keep using it until they switch.
  const ls = globalThis.localStorage;
  let pick: Storage = 'laptop';
  for (let i = 0; ls && i < ls.length; i++) if (/^sb-.*-auth-token$/.test(ls.key(i) ?? '')) pick = 'web';
  await kv.set(STORAGE_PREF, pick); // decided once, so a later "Upload to web" sign-in does not change it
  return pick;
}

/** Switches the desktop app between the laptop vault and the web account (reloads the app). */
export async function switchStorage(to: Storage) {
  await kv.set(STORAGE_PREF, to);
  if (isWeb && typeof window !== 'undefined') window.location.replace(`${window.location.origin}/?storage=${to}`);
}

export interface Runtime {
  mode: Mode;
  svc: VaultService;
  backend: Backend;
  mailbox: DevMailbox | null;
  devOtps: Map<string, string>;
  /** Desktop app: where the data is kept. Website: 'web' (or 'laptop' for this browser's own data at ?local=1). */
  storage: Storage;
  /** The data kept on this device is encrypted with a device key protected by Windows. */
  encryptedAtRest: boolean;
}

const CLOUD_KEY = 'fv.localcloud.v1';
const SESSION_KEY = 'fv.session.v1';
const PIN_KEY = 'fv.pin.v1';
const MAILBOX_KEY = 'fv.devmailbox.v1';

function appUrl() {
  // Emails sent from the desktop app link to the website, which opens the same cloud vault.
  if (isWeb && typeof window !== 'undefined' && window.location.protocol === 'app:') return 'https://assetsvault.vercel.app/';
  if (isWeb && typeof window !== 'undefined') return `${window.location.origin}${(process.env.EXPO_PUBLIC_BASE_PATH ?? '').replace(/\/$/, '')}/`;
  return 'assetsvault://';
}

export async function createRuntime(): Promise<Runtime> {
  const devOtps = new Map<string, string>();
  // Desktop app: everything kept on this laptop is encrypted with a device key that Windows protects.
  const deviceKey = isDesktop() ? await desktopDeviceKey() : null;
  setAtRestKey(deviceKey);
  if (deviceKey) resealStorage();
  else if (isWeb && isSealed(globalThis.localStorage?.getItem(CLOUD_KEY)))
    throw new Error('The family data on this computer is locked to the AssetsVault app and could not be unlocked. Restart AssetsVault; if this keeps happening, restore your latest backup file.');
  // Language picked on the home page (or the browser's language) until the family chooses one.
  try {
    const saved = (await kv.get('av.deviceLanguage')) as Lang | null;
    const nav = typeof navigator !== 'undefined' ? String((navigator as any).language ?? '').slice(0, 2) : '';
    const pick = saved || nav;
    if (pick && LANGUAGES.some((l) => l.id === pick)) setDeviceLanguage(pick as Lang);
  } catch {
    /* keep English */
  }
  // This device's own choice of how dates and numbers look (Settings > You), if any.
  await loadRegionOverride();
  // `?local=1` opens the data this browser saved before the site moved to the cloud, so it can
  // still be backed up and then restored into the cloud vault.
  const storage: Storage = isDesktop() ? await desktopStorage() : 'web';
  const wantLocal = (isWeb && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('local') === '1') || storage === 'laptop';
  const encryptedAtRest = !!deviceKey;
  if (SUPABASE_URL && SUPABASE_ANON_KEY && !wantLocal) {
    const backend = new SupabaseBackend(SUPABASE_URL, SUPABASE_ANON_KEY, isWeb ? undefined : AsyncStorage);
    await backend.restore();
    // Family emails go through this site's /api/send-email (same mail provider as the sign-in codes).
    const mail: EmailTransport = new EdgeFunctionTransport(`${apiBase()}/api`, () => backend.accessToken());
    const svc = new VaultService({ backend, mail, appUrl: appUrl() });
    installQuarterlySchedule(svc);
    return { mode: 'supabase', svc, backend, mailbox: null, devOtps, storage: 'web', encryptedAtRest };
  }
  const mailbox = new DevMailbox();
  // Keep the Dev Mailbox across reloads (last 200 emails).
  try {
    const m = await kv.get(MAILBOX_KEY);
    if (m) mailbox.messages = JSON.parse(m);
  } catch {}
  mailbox.subscribe(() => void kv.set(MAILBOX_KEY, JSON.stringify(mailbox.messages.slice(-200))));
  const saved = await kv.get(CLOUD_KEY);
  // Write-through on the same tick (microtask), so closing or reloading right after a change never loses it.
  let queued = false;
  let latest: any = null;
  const backend = new MemoryBackend({
    initial: saved ? JSON.parse(saved) : undefined,
    blobs: makeBlobStore(),
    onPersist: (state) => {
      latest = state;
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        void kv.set(CLOUD_KEY, JSON.stringify(latest));
      });
    },
    deliverOtp: async (email, code) => {
      // Real inbox when the site has email set up (the code is then never shown on screen).
      if (await sendCodeEmail(email, code)) {
        devOtps.delete(email);
        return;
      }
      devOtps.set(email, code);
      await mailbox.send({ to: [email], subject: 'Your AssetsVault sign-in code', text: `Your one-time code is ${code}. It expires in 10 minutes.`, html: `<p>Your one-time code is <b>${code}</b>.</p>` });
    },
  });
  const svc = new VaultService({ backend, mail: mailbox, appUrl: appUrl() });
  installQuarterlySchedule(svc);
  return { mode: 'local', svc, backend, mailbox, devOtps, storage: 'laptop', encryptedAtRest };
}

interface SavedSession {
  user: AuthUser;
  householdId: string;
  key: string;
  /** Newer family keys (after a member was removed). Extra-lock keys are never saved. */
  ring?: Record<string, string>;
}

export async function saveSession(rt: Runtime) {
  const user = rt.backend.currentUser();
  if (!user || !rt.svc.household) return;
  const s: SavedSession = { user, householdId: rt.svc.household.id, key: toBase64(rt.svc.exportDataKey()), ring: Object.fromEntries(Object.entries(rt.svc.exportKeyRing()).map(([id, k]) => [id, toBase64(k)])) };
  await secure.set(SESSION_KEY, JSON.stringify(s));
}

export async function restoreSession(rt: Runtime): Promise<boolean> {
  const raw = await secure.get(SESSION_KEY);
  if (!raw) return false;
  try {
    const s = JSON.parse(raw) as SavedSession;
    if (rt.backend instanceof MemoryBackend) rt.backend.resumeSession(s.user);
    if (!rt.backend.currentUser()) return false;
    await rt.svc.openHousehold(s.householdId, { key: fromBase64(s.key), ring: Object.fromEntries(Object.entries(s.ring ?? {}).map(([id, k]) => [id, fromBase64(k)])) });
    return true;
  } catch (e) {
    console.warn('Session restore failed', e);
    await secure.remove(SESSION_KEY);
    return false;
  }
}

export async function clearSession() {
  await secure.remove(SESSION_KEY);
}

export async function hasPin() {
  return !!(await secure.get(PIN_KEY));
}

export async function setPin(pin: string) {
  if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN must be 4 to 6 digits');
  const salt = newSalt();
  await secure.set(PIN_KEY, JSON.stringify({ salt, hash: hashSecret(pin, salt), failures: 0 }));
}

export async function checkPin(pin: string): Promise<boolean> {
  const raw = await secure.get(PIN_KEY);
  if (!raw) return false;
  const p = JSON.parse(raw);
  const ok = hashSecret(pin, p.salt) === p.hash;
  p.failures = ok ? 0 : (p.failures ?? 0) + 1;
  await secure.set(PIN_KEY, JSON.stringify(p));
  if (p.failures >= 10) throw new Error('Too many wrong PINs. Sign in again with your email.');
  return ok;
}

export async function clearPin() {
  await secure.remove(PIN_KEY);
}

/** DPDP "delete my data from this device". */
export async function wipeLocalData() {
  await clearSession();
  await clearPin();
  await kv.remove(CLOUD_KEY);
  await kv.remove(MAILBOX_KEY);
  if (isWeb && typeof indexedDB !== 'undefined') indexedDB.deleteDatabase('familyvault-blobs');
}
