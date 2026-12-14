// Wires the app together: picks the backend (offline dev backend or Supabase) and the email
// transport (in-app Dev Mailbox or Supabase Edge Function → Resend) from configuration.
import { sendCodeEmail } from './codeMail';
import { apiBase } from './ai';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRandomValues } from 'expo-crypto';
import { SupabaseBackend } from '../backend/supabase';
import { AuthUser, Backend, MemoryBackend } from '../core/backend';
import { hashSecret, newSalt } from '../core/crypto';
import { DevMailbox, EdgeFunctionTransport, EmailTransport } from '../core/email';
import { installQuarterlySchedule } from '../core/quarterly';
import { VaultService } from '../core/service';
import { fromBase64, setRandomSource, toBase64 } from '../core/util';
import { isWeb, kv, makeBlobStore, secure } from './platform';
import { Lang, LANGUAGES, setDeviceLanguage } from './i18n';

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

export interface Runtime {
  mode: Mode;
  svc: VaultService;
  backend: Backend;
  mailbox: DevMailbox | null;
  devOtps: Map<string, string>;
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
  // Language picked on the home page (or the browser's language) until the family chooses one.
  try {
    const saved = (await kv.get('av.deviceLanguage')) as Lang | null;
    const nav = typeof navigator !== 'undefined' ? String((navigator as any).language ?? '').slice(0, 2) : '';
    const pick = saved || nav;
    if (pick && LANGUAGES.some((l) => l.id === pick)) setDeviceLanguage(pick as Lang);
  } catch {
    /* keep English */
  }
  // `?local=1` opens the data this browser saved before the site moved to the cloud, so it can
  // still be backed up and then restored into the cloud vault.
  const wantLocal = isWeb && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('local') === '1';
  if (SUPABASE_URL && SUPABASE_ANON_KEY && !wantLocal) {
    const backend = new SupabaseBackend(SUPABASE_URL, SUPABASE_ANON_KEY, isWeb ? undefined : AsyncStorage);
    await backend.restore();
    // Family emails go through this site's /api/send-email (same mail provider as the sign-in codes).
    const mail: EmailTransport = new EdgeFunctionTransport(`${apiBase()}/api`, () => backend.accessToken());
    const svc = new VaultService({ backend, mail, appUrl: appUrl() });
    installQuarterlySchedule(svc);
    return { mode: 'supabase', svc, backend, mailbox: null, devOtps };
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
  return { mode: 'local', svc, backend, mailbox, devOtps };
}

interface SavedSession {
  user: AuthUser;
  householdId: string;
  key: string;
}

export async function saveSession(rt: Runtime) {
  const user = rt.backend.currentUser();
  if (!user || !rt.svc.household) return;
  const s: SavedSession = { user, householdId: rt.svc.household.id, key: toBase64(rt.svc.exportDataKey()) };
  await secure.set(SESSION_KEY, JSON.stringify(s));
}

export async function restoreSession(rt: Runtime): Promise<boolean> {
  const raw = await secure.get(SESSION_KEY);
  if (!raw) return false;
  try {
    const s = JSON.parse(raw) as SavedSession;
    if (rt.backend instanceof MemoryBackend) rt.backend.resumeSession(s.user);
    if (!rt.backend.currentUser()) return false;
    await rt.svc.openHousehold(s.householdId, { key: fromBase64(s.key) });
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
