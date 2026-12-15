// Real cloud backend: Supabase Auth (email OTP), Postgres with RLS, private Storage bucket "vault".
// Enabled when EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY are set (see README).
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { AuthUser, Backend, Row, Table } from '../core/backend';
import { Household } from '../core/types';

const SNAKE: Record<Table, string> = {
  members: 'members',
  assets: 'assets',
  documents: 'documents',
  identities: 'identities',
  activity: 'activity',
  emails: 'emails',
  reports: 'reports',
  approvals: 'approvals',
  categories: 'categories',
  inbound: 'inbound_statements',
};

/**
 * Desktop app (app://assetsvault): calls to the Supabase project go through the app itself
 * (app://assetsvault/__sb/<host>/<path>), which sends them on from the main process. The window's own origin is
 * app://, and Supabase does not answer cross-site requests from that origin, so a direct call fails with
 * "Failed to fetch". Everywhere else this is plain fetch.
 */
export function viaDesktop(url: string): string {
  if (typeof window === 'undefined' || window.location?.protocol !== 'app:') return url;
  const m = /^https:\/\/([a-z0-9-]+\.supabase\.co)(\/.*)?$/i.exec(url);
  return m ? `${window.location.origin}/__sb/${m[1]}${m[2] ?? '/'}` : url;
}

export const desktopFetch: typeof fetch = (input: any, init?: any) => {
  if (typeof input === 'string') return fetch(viaDesktop(input), init);
  if (input instanceof URL) return fetch(viaDesktop(input.toString()), init);
  const to = viaDesktop(input.url);
  return fetch(to === input.url ? input : new Request(to, input), init);
};

export class SupabaseBackend implements Backend {
  readonly kind = 'supabase' as const;
  readonly client: SupabaseClient;
  private user: AuthUser | null = null;

  constructor(private readonly url: string, private readonly anonKey: string, storage?: any) {
    this.client = createClient(url, anonKey, { auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: Platform.OS === 'web', flowType: 'pkce' }, global: { fetch: desktopFetch } });
  }

  async restore() {
    const { data } = await this.client.auth.getSession();
    const s = data.session;
    if (s?.user?.email) this.user = { userId: s.user.id, email: s.user.email.toLowerCase(), token: s.access_token };
    return this.user;
  }

  async accessToken() {
    const { data } = await this.client.auth.getSession();
    return data.session?.access_token;
  }

  async requestOtp(email: string) {
    const { error } = await this.client.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { shouldCreateUser: true } });
    if (error) throw new Error(error.message);
  }

  async verifyOtp(email: string, code: string) {
    const { data, error } = await this.client.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
    if (error || !data.session) throw new Error(error?.message ?? 'Incorrect code');
    this.user = { userId: data.session.user.id, email: data.session.user.email!.toLowerCase(), token: data.session.access_token };
    return this.user;
  }

  // ---------- 2-step sign-in (Supabase Auth TOTP factors) ----------
  async mfaStatus() {
    const { data: f } = await this.client.auth.mfa.listFactors();
    const verified = (f?.totp ?? []).find((x: any) => x.status === 'verified');
    const { data: lvl } = await this.client.auth.mfa.getAuthenticatorAssuranceLevel();
    return { enabled: !!verified, factorId: verified?.id, needsCode: !!verified && lvl?.nextLevel === 'aal2' && lvl?.currentLevel !== 'aal2' };
  }

  async mfaEnroll() {
    // Unfinished set-ups would block a new one with the same name.
    const { data: f } = await this.client.auth.mfa.listFactors();
    for (const x of (f?.all ?? []) as any[]) if (x.status !== 'verified') await this.client.auth.mfa.unenroll({ factorId: x.id });
    const { data, error } = await this.client.auth.mfa.enroll({ factorType: 'totp', friendlyName: `AssetsVault ${new Date().toISOString().slice(0, 10)}` });
    if (error || !data) throw new Error(error?.message ?? 'Could not start the set-up');
    const qr = String((data as any).totp?.qr_code ?? '');
    return { factorId: data.id, secret: (data as any).totp.secret, uri: (data as any).totp.uri, qr: qr.startsWith('data:') ? qr : qr ? `data:image/svg+xml;utf-8,${encodeURIComponent(qr)}` : undefined };
  }

  async mfaVerify(factorId: string, code: string) {
    const { error } = await this.client.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, '') });
    if (error) throw new Error(/invalid|expired/i.test(error.message) ? 'That code is not right. Use the newest code in your app.' : error.message);
    const { data } = await this.client.auth.getSession();
    if (data.session && this.user) this.user = { ...this.user, token: data.session.access_token, aal: 'aal2' };
  }

  async mfaRemove(factorId: string) {
    const { error } = await this.client.auth.mfa.unenroll({ factorId });
    if (error) throw new Error(error.message);
  }

  async signOutOthers() {
    const { error } = await this.client.auth.signOut({ scope: 'others' });
    if (error) throw new Error(error.message);
  }

  /** True only when the Google provider is switched on in Supabase (Auth > Providers). */
  async googleAvailable(): Promise<boolean> {
    try {
      const r = await desktopFetch(`${this.url}/auth/v1/settings`, { headers: { apikey: this.anonKey } });
      return !!(await r.json())?.external?.google;
    } catch {
      return false;
    }
  }

  /** Google sign-in (Gmail account). Web: full-page redirect, the session is picked up on return.
   *  Phones: system browser sheet, then the returned code is exchanged for a session. */
  async signInWithGoogle() {
    if (Platform.OS === 'web') {
      // The desktop app (app://assetsvault) returns via the live site's address; its shell catches that
      // redirect and hands the code back to the app, so no extra redirect URL is needed in Supabase.
      const origin = globalThis.location?.origin;
      const redirectTo = globalThis.location?.protocol === 'app:' ? 'https://assetsvault.vercel.app/' : origin;
      const { error } = await this.client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
      if (error) throw new Error(error.message);
      return null; // the page navigates to Google now
    }
    const redirectTo = Linking.createURL('auth');
    const { data, error } = await this.client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
    if (error || !data.url) throw new Error(error?.message ?? 'Google sign-in is not available');
    const r = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (r.type !== 'success') return null;
    const code = new URL(r.url).searchParams.get('code');
    if (!code) throw new Error('Google sign-in did not complete');
    const ex = await this.client.auth.exchangeCodeForSession(code);
    if (ex.error || !ex.data.session) throw new Error(ex.error?.message ?? 'Google sign-in failed');
    const u = ex.data.session.user;
    this.user = { userId: u.id, email: u.email!.toLowerCase(), token: ex.data.session.access_token };
    return this.user;
  }

  async signOut() {
    await this.client.auth.signOut();
    this.user = null;
  }

  currentUser() {
    return this.user;
  }

  async createHousehold(h: Household, admin: Row) {
    const { error } = await this.client.rpc('create_household', { p_id: h.id, p_name: h.name, p_data: h, p_admin_id: admin.id, p_admin: admin });
    if (error) throw new Error(error.message);
  }

  async updateHousehold(h: Household) {
    const { error } = await this.client.from('households').update({ name: h.name, data: h, updated_at: new Date().toISOString() }).eq('id', h.id);
    if (error) throw new Error(error.message);
  }

  async myHouseholds(): Promise<Household[]> {
    const { data, error } = await this.client.from('households').select('data');
    if (error) throw new Error(error.message);
    return (data ?? []).map((r: any) => r.data);
  }

  async grantAccess(householdId: string, email: string) {
    // ON CONFLICT DO NOTHING: re-granting an address that already has access must not need an UPDATE
    // (household_access has no update policy, so a plain upsert failed with "violates row-level security").
    const { error } = await this.client
      .from('household_access')
      .upsert({ household_id: householdId, email: email.trim().toLowerCase() }, { onConflict: 'household_id,email', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }

  async revokeAccess(householdId: string, email: string) {
    const { error } = await this.client.from('household_access').delete().eq('household_id', householdId).eq('email', email.trim().toLowerCase());
    if (error) throw new Error(error.message);
  }

  async list<T extends Row>(table: Table, householdId: string): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.client.from(SNAKE[table]).select('data').eq('household_id', householdId).range(from, from + 999);
      if (error) throw new Error(error.message);
      out.push(...(data ?? []).map((r: any) => r.data as T));
      if (!data || data.length < 1000) break;
    }
    return out;
  }

  async upsert(table: Table, row: Row) {
    return this.upsertMany(table, [row]);
  }

  async upsertMany(table: Table, rows: Row[]) {
    if (!rows.length) return;
    if (table === 'members') {
      // Only admins may INSERT members, and an upsert is checked as an insert too. So a member editing their
      // own profile (or saving their device list) failed. Existing members are saved with a plain UPDATE.
      const fresh: Row[] = [];
      for (const r of rows) {
        const { data, error } = await this.client
          .from('members')
          .update({ data: r, updated_at: new Date().toISOString() })
          .eq('id', r.id)
          .eq('household_id', r.householdId)
          .select('id');
        if (error) throw new Error(error.message);
        if (!data?.length) fresh.push(r);
      }
      rows = fresh;
      if (!rows.length) return;
    }
    const { error } = await this.client.from(SNAKE[table]).upsert(rows.map((r) => ({ id: r.id, household_id: r.householdId, data: r, updated_at: new Date().toISOString() })));
    if (error) throw new Error(error.message);
  }

  async remove(table: Table, householdId: string, id: string) {
    const { error } = await this.client.from(SNAKE[table]).delete().eq('household_id', householdId).eq('id', id);
    if (error) throw new Error(error.message);
  }

  async uploadFile(path: string, bytes: Uint8Array) {
    const { error } = await this.client.storage.from('vault').upload(path, bytes, { upsert: true, contentType: 'application/octet-stream' });
    if (error) throw new Error(error.message);
  }

  async createSignedUrl(path: string, ttlSeconds: number) {
    const { data, error } = await this.client.storage.from('vault').createSignedUrl(path, ttlSeconds);
    if (error || !data) throw new Error(error?.message ?? 'Could not sign URL');
    return data.signedUrl;
  }

  async downloadSigned(url: string) {
    const res = await desktopFetch(url);
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async removeFile(path: string) {
    const { error } = await this.client.storage.from('vault').remove([path]);
    if (error) throw new Error(error.message);
  }
}
