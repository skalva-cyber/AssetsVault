// Backend abstraction. Two implementations:
//  - MemoryBackend (this file): local/offline dev backend that emulates Supabase Auth (email OTP),
//    Row Level Security (household isolation) and private Storage with short-lived signed URLs.
//  - SupabaseBackend (src/backend/supabase.ts): the real cloud backend, enabled by config.
import { hashSecret, newSalt } from './crypto';
import { Household } from './types';
import { newTotpSecret, totpUri, verifyTotp } from './totp';
import { randomBytes, uid } from './util';

export type Table =
  | 'members'
  | 'assets'
  | 'documents'
  | 'identities'
  | 'activity'
  | 'emails'
  | 'reports'
  | 'approvals'
  | 'categories'
  /** Statements forwarded by email (12e). Written only by the webhook; the app reads and clears them. */
  | 'inbound';

export const TABLES: Table[] = ['members', 'assets', 'documents', 'identities', 'activity', 'emails', 'reports', 'approvals', 'categories', 'inbound'];

export interface AuthUser {
  userId: string;
  email: string;
  token: string;
  /** Assurance level of this sign-in: aal2 once the authenticator-app code was checked too. */
  aal?: 'aal1' | 'aal2';
}

/** Optional 2-step sign-in with an authenticator app (TOTP). */
export interface MfaStatus {
  /** A verified authenticator app is set up for this account. */
  enabled: boolean;
  factorId?: string;
  /** Signed in with the email code only, but the account needs the app code too. */
  needsCode: boolean;
}

export interface MfaEnrollment {
  factorId: string;
  secret: string;
  uri: string;
  /** QR code image (SVG data URL) when the server provides one. */
  qr?: string;
}

export interface Row {
  id: string;
  householdId: string;
  [k: string]: any;
}

export interface Backend {
  readonly kind: 'memory' | 'supabase';
  requestOtp(email: string): Promise<void>;
  verifyOtp(email: string, code: string): Promise<AuthUser>;
  /** "Continue with Google": signs in with the user's Google (Gmail) account. Only available with a
   *  cloud backend that has the Google provider switched on. Returns null if the user cancelled. */
  signInWithGoogle?(): Promise<AuthUser | null>;
  /** Whether Google sign-in is actually switched on (cloud). */
  googleAvailable?(): Promise<boolean>;
  signOut(): Promise<void>;
  currentUser(): AuthUser | null;

  /** 2-step sign-in (authenticator app). */
  mfaStatus?(): Promise<MfaStatus>;
  mfaEnroll?(): Promise<MfaEnrollment>;
  /** Checks an app code: confirms a new enrollment, or completes sign-in for an enrolled account. */
  mfaVerify?(factorId: string, code: string): Promise<void>;
  mfaRemove?(factorId: string): Promise<void>;
  /** Signs this account out everywhere else. */
  signOutOthers?(): Promise<void>;

  /** Creates the household, grants the signed-in user access and stores them as the first admin. */
  createHousehold(h: Household, admin: Row): Promise<void>;
  updateHousehold(h: Household): Promise<void>;
  myHouseholds(): Promise<Household[]>;
  /** Grants an email address access to a household (admin only). */
  grantAccess(householdId: string, email: string): Promise<void>;
  revokeAccess(householdId: string, email: string): Promise<void>;

  list<T extends Row>(table: Table, householdId: string): Promise<T[]>;
  upsert(table: Table, row: Row): Promise<void>;
  upsertMany(table: Table, rows: Row[]): Promise<void>;
  remove(table: Table, householdId: string, id: string): Promise<void>;

  uploadFile(path: string, bytes: Uint8Array): Promise<void>;
  createSignedUrl(path: string, ttlSeconds: number): Promise<string>;
  downloadSigned(url: string): Promise<Uint8Array>;
  removeFile(path: string): Promise<void>;
}

/** Thrown when a document is behind the family's extra lock and the passphrase was not entered on this device. */
export class LockedError extends Error {
  constructor(message = 'This document has an extra lock. Enter the family extra-lock passphrase to open it.') {
    super(message);
    this.name = 'LockedError';
  }
}

export class AccessDenied extends Error {
  constructor(msg = 'Access denied') {
    super(msg);
    this.name = 'AccessDenied';
  }
}

export interface BlobStore {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | undefined>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export class MemoryBlobStore implements BlobStore {
  private m = new Map<string, Uint8Array>();
  async put(k: string, b: Uint8Array) {
    this.m.set(k, b.slice());
  }
  async get(k: string) {
    const v = this.m.get(k);
    return v ? v.slice() : undefined;
  }
  async delete(k: string) {
    this.m.delete(k);
  }
  async keys() {
    return [...this.m.keys()];
  }
}

interface MemoryState {
  users: Record<string, string>; // email -> userId
  mfa?: Record<string, { factorId: string; secret: string; verified: boolean }>; // email -> authenticator app
  households: Record<string, Household>;
  access: Record<string, string[]>; // householdId -> emails
  tables: Record<string, Record<string, Row>>; // table -> id -> row
}

export interface MemoryBackendOptions {
  blobs?: BlobStore;
  /** Delivers OTP codes (in dev, into the in-app mailbox). */
  deliverOtp?: (email: string, code: string) => void | Promise<void>;
  now?: () => number;
  initial?: MemoryState;
  onPersist?: (state: MemoryState) => void;
}

export class MemoryBackend implements Backend {
  readonly kind = 'memory' as const;
  private state: MemoryState;
  private user: AuthUser | null = null;
  private otps = new Map<string, { hash: string; salt: string; exp: number; attempts: number }>();
  private signed = new Map<string, { path: string; exp: number; userEmail: string }>();
  private blobs: BlobStore;
  private now: () => number;

  constructor(private opts: MemoryBackendOptions = {}) {
    this.state = opts.initial ?? { users: {}, households: {}, access: {}, tables: {} };
    for (const t of TABLES) this.state.tables[t] ??= {};
    this.blobs = opts.blobs ?? new MemoryBlobStore();
    this.now = opts.now ?? (() => Date.now());
  }

  /** Another device talking to the same "server": shares all data, has its own sign-in session. */
  client(): MemoryBackend {
    const c = new MemoryBackend(this.opts);
    c.state = this.state;
    c.otps = this.otps;
    c.signed = this.signed;
    c.blobs = this.blobs;
    return c;
  }

  snapshot(): MemoryState {
    return JSON.parse(JSON.stringify(this.state));
  }

  private persist() {
    this.opts.onPersist?.(this.state);
  }

  // ---------- Auth (email OTP) ----------
  async requestOtp(email: string) {
    const e = email.trim().toLowerCase();
    const r = randomBytes(4);
    const n = r[0] * 16777216 + r[1] * 65536 + r[2] * 256 + r[3];
    const code = String(n % 1_000_000).padStart(6, '0');
    const salt = newSalt();
    this.otps.set(e, { hash: hashSecret(code, salt), salt, exp: this.now() + 10 * 60_000, attempts: 0 });
    await this.opts.deliverOtp?.(e, code);
  }

  async verifyOtp(email: string, code: string): Promise<AuthUser> {
    const e = email.trim().toLowerCase();
    const rec = this.otps.get(e);
    if (!rec) throw new AccessDenied('Request a new code');
    if (rec.exp < this.now()) {
      this.otps.delete(e);
      throw new AccessDenied('Code expired. Request a new code');
    }
    rec.attempts++;
    if (rec.attempts > 5) {
      this.otps.delete(e);
      throw new AccessDenied('Too many attempts. Request a new code');
    }
    if (hashSecret(code.trim(), rec.salt) !== rec.hash) throw new AccessDenied('Incorrect code');
    this.otps.delete(e);
    let userId = this.state.users[e];
    if (!userId) {
      userId = uid('usr');
      this.state.users[e] = userId;
      this.persist();
    }
    this.user = { userId, email: e, token: uid('tok'), aal: 'aal1' };
    return this.user;
  }

  // ---------- 2-step sign-in (TOTP) ----------
  async mfaStatus() {
    const u = this.requireUser();
    const f = this.state.mfa?.[u.email];
    const enabled = !!f?.verified;
    return { enabled, factorId: f?.factorId, needsCode: enabled && u.aal !== 'aal2' };
  }

  async mfaEnroll() {
    const u = this.requireUser();
    const cur = this.state.mfa?.[u.email];
    if (cur?.verified && u.aal !== 'aal2') throw new AccessDenied('Enter your app code first');
    const secret = newTotpSecret();
    const factorId = uid('mfa');
    (this.state.mfa ??= {})[u.email] = { factorId, secret, verified: false };
    this.persist();
    return { factorId, secret, uri: totpUri(secret, u.email) };
  }

  async mfaVerify(factorId: string, code: string) {
    const u = this.requireUser();
    const f = this.state.mfa?.[u.email];
    if (!f || f.factorId !== factorId) throw new AccessDenied('Set up the authenticator app again');
    if (!verifyTotp(f.secret, code, this.now())) throw new AccessDenied('That code is not right. Use the newest code in your app.');
    f.verified = true;
    this.user = { ...u, aal: 'aal2' };
    this.persist();
  }

  async mfaRemove(factorId: string) {
    const u = this.requireUser();
    const f = this.state.mfa?.[u.email];
    if (!f || f.factorId !== factorId) return;
    if (f.verified && u.aal !== 'aal2') throw new AccessDenied('Enter your app code first');
    delete this.state.mfa![u.email];
    this.persist();
  }

  async signOutOthers() {
    this.requireUser();
  }

  /** Restores a previously verified session (device keeps the token in secure storage). */
  resumeSession(user: AuthUser) {
    if (this.state.users[user.email] === user.userId) this.user = user;
  }

  async signOut() {
    this.user = null;
  }

  currentUser() {
    return this.user;
  }

  // ---------- RLS emulation ----------
  private requireUser(): AuthUser {
    if (!this.user) throw new AccessDenied('Not signed in');
    return this.user;
  }

  private canAccess(householdId: string, email?: string): boolean {
    const e = email ?? this.user?.email;
    if (!e) return false;
    return (this.state.access[householdId] ?? []).includes(e);
  }

  /** Like the server: an account with an authenticator app needs the app code in this sign-in. */
  private mfaBlocked() {
    const u = this.user;
    return !!u && !!this.state.mfa?.[u.email]?.verified && u.aal !== 'aal2';
  }

  private requireAccess(householdId: string) {
    this.requireUser();
    if (this.mfaBlocked()) throw new AccessDenied('Enter the code from your authenticator app');
    if (!this.canAccess(householdId)) throw new AccessDenied('This household is not yours');
  }

  async createHousehold(h: Household, admin: Row) {
    const u = this.requireUser();
    if (this.state.households[h.id]) throw new AccessDenied('Household exists');
    if (String(admin.email ?? '').toLowerCase() !== u.email || admin.role !== 'admin') throw new AccessDenied('The first admin must be the signed-in user');
    this.state.households[h.id] = JSON.parse(JSON.stringify(h));
    this.state.access[h.id] = [u.email];
    this.state.tables.members[admin.id] = JSON.parse(JSON.stringify({ ...admin, householdId: h.id }));
    this.persist();
  }

  async updateHousehold(h: Household) {
    this.requireAccess(h.id);
    this.state.households[h.id] = JSON.parse(JSON.stringify(h));
    this.persist();
  }

  async myHouseholds() {
    const u = this.requireUser();
    if (this.mfaBlocked()) return [];
    return Object.values(this.state.households)
      .filter((h) => this.canAccess(h.id, u.email))
      .map((h) => JSON.parse(JSON.stringify(h)));
  }

  async grantAccess(householdId: string, email: string) {
    this.requireAccess(householdId);
    const e = email.trim().toLowerCase();
    const list = (this.state.access[householdId] ??= []);
    if (!list.includes(e)) list.push(e);
    this.persist();
  }

  async revokeAccess(householdId: string, email: string) {
    this.requireAccess(householdId);
    const e = email.trim().toLowerCase();
    this.state.access[householdId] = (this.state.access[householdId] ?? []).filter((x) => x !== e);
    this.persist();
  }

  async list<T extends Row>(table: Table, householdId: string): Promise<T[]> {
    this.requireUser();
    // RLS: rows of other households are simply invisible.
    if (!this.canAccess(householdId) || this.mfaBlocked()) return [];
    return Object.values(this.state.tables[table])
      .filter((r) => r.householdId === householdId)
      .map((r) => JSON.parse(JSON.stringify(r)) as T);
  }

  async upsert(table: Table, row: Row) {
    this.requireAccess(row.householdId);
    const existing = this.state.tables[table][row.id];
    if (existing && existing.householdId !== row.householdId) throw new AccessDenied('Row belongs to another household');
    this.state.tables[table][row.id] = JSON.parse(JSON.stringify(row));
    this.persist();
  }

  async upsertMany(table: Table, rows: Row[]) {
    for (const r of rows) await this.upsert(table, r);
  }

  async remove(table: Table, householdId: string, id: string) {
    this.requireAccess(householdId);
    const r = this.state.tables[table][id];
    if (r && r.householdId === householdId) delete this.state.tables[table][id];
    this.persist();
  }

  // ---------- Private storage ----------
  private householdOfPath(path: string) {
    return path.split('/')[0];
  }

  async uploadFile(path: string, bytes: Uint8Array) {
    this.requireAccess(this.householdOfPath(path));
    if (bytes.length > 25 * 1024 * 1024 + 64) throw new Error('File exceeds 25 MB');
    await this.blobs.put(path, bytes);
  }

  async createSignedUrl(path: string, ttlSeconds: number) {
    const u = this.requireUser();
    this.requireAccess(this.householdOfPath(path));
    const token = uid('sig');
    this.signed.set(token, { path, exp: this.now() + ttlSeconds * 1000, userEmail: u.email });
    return `memory://storage/${encodeURIComponent(path)}?token=${token}`;
  }

  async downloadSigned(url: string) {
    const token = /token=([^&]+)/.exec(url)?.[1];
    const s = token ? this.signed.get(token) : undefined;
    if (!s) throw new AccessDenied('Invalid link');
    if (s.exp < this.now()) {
      this.signed.delete(token!);
      throw new AccessDenied('Link expired');
    }
    if (!this.canAccess(this.householdOfPath(s.path), s.userEmail)) throw new AccessDenied('Access revoked');
    const b = await this.blobs.get(s.path);
    if (!b) throw new Error('File not found');
    return b;
  }

  async removeFile(path: string) {
    this.requireAccess(this.householdOfPath(path));
    await this.blobs.delete(path);
  }

  /** Test/diagnostic helper: raw stored bytes (ciphertext), bypassing auth like a server admin would. */
  async rawBlob(path: string) {
    return this.blobs.get(path);
  }
}
