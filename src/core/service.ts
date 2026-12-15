// VaultService: all business rules of the app. UI screens call this; it is fully unit tested.
import { AccessDenied, Backend, LockedError, Row, Table } from './backend';
import { ALLOCATION_GROUPS, BILL_DOCS, BUILTIN_CATEGORIES, CATEGORY_TEMPLATES, fieldProblem, findCategory, IDENTITY_RECOMMENDED, localizeCategory, INSURANCE_GROUP, NO_NOMINEE, OPEN_STATUSES } from './categories';
import { decryptBytes, encryptBytes, generateDataKey, KDF_ITERATIONS, newSalt, unwrapKey, wrapKey } from './crypto';
import { EmailTransport } from './email';
import { decryptBytesAsync, encryptBytesAsync, unwrapKeyAsync } from './fastcrypto';
import { fxFingerprint, Memo } from './memo';
import {
  Action,
  ActivityEntry,
  Approval,
  Asset,
  CategoryDef,
  Change,
  CustomReminder,
  DocParentType,
  EmailMessage,
  EntityType,
  Household,
  HouseholdSettings,
  IdentityKind,
  IdentityRecord,
  Member,
  MetalRates,
  Owner,
  QuarterlyReport,
  VaultDocument,
} from './types';
import {
  addMonths,
  daysBetween,
  escapeHtml,
  fromBase64,
  formatDate,
  formatDateTime,
  formatMoney,
  isValidEmail,
  istDateString,
  mask,
  randomBytes,
  toBase64,
  uid,
  useBaseCurrencyFrom,
  utf8Decode,
  utf8Encode,
} from './util';
import { useLanguageFrom } from '../lib/i18n';
import { AssetCountry, assetCountry, cleanSsnLast4, inferRegion, isRegionCode, RegionCode, REGIONS, useRegionFrom } from './region';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const BIN_RETENTION_DAYS = 30;
/** An instant email goes out once the editor has been idle this long (+ ≤5 s scheduler tick = under 1 minute)... */
export const EMAIL_IDLE_MS = 45_000;
/** ...and edits by one person are grouped into one email for at most this window. */
export const EMAIL_BATCH_WINDOW_MS = 10 * 60_000;
export const EMAIL_MAX_RETRIES = 3;
export const SIGNED_URL_TTL_S = 60;

export interface VaultConfig {
  backend: Backend;
  mail: EmailTransport;
  now?: () => Date;
  appUrl?: string;
  kdfIterations?: number;
  onChange?: () => void;
}

export interface MemberInput {
  name: string;
  relation: string;
  role: Member['role'];
  dob?: string;
  email?: string;
  mobile?: string;
  pan?: string;
  aadhaar?: string;
  /** US: last 4 digits of the SSN only (a full SSN is refused). */
  ssnLast4?: string;
  guardianIds?: string[];
  canViewMemberIds?: string[];
  notificationPrefs?: Member['notificationPrefs'];
  viewOnly?: boolean;
  hideValues?: boolean;
}

export interface AssetInput {
  categoryId: string;
  title: string;
  owners: Owner[];
  currentValue?: number;
  currency?: string;
  acquisitionValue?: number;
  acquisitionDate?: string;
  acquisitionType?: Asset['acquisitionType'];
  acquiredFrom?: string;
  nominee?: string;
  notes?: string;
  tags?: string[];
  links?: string[];
  fields?: Asset['fields'];
  repayments?: Asset['repayments'];
  subItems?: Asset['subItems'];
  linkedAssetIds?: string[];
  notApplicableDocs?: string[];
}

export interface DocumentInput {
  parentType: DocParentType;
  parentId: string;
  docType: string;
  title: string;
  docNumber?: string;
  issueDate?: string;
  expiryDate?: string;
  notes?: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  pages?: number;
  /** Text read from the document (kept encrypted, used by search). */
  text?: string;
  /** Seal with the extra-lock key (needs the family's extra-lock passphrase to open). */
  locked?: boolean;
}

export interface Reminder {
  id: string;
  date: string;
  daysLeft: number;
  label: string;
  title: string;
  memberIds: string[];
  entityType: EntityType | 'custom';
  entityId: string;
  /** Repeating custom reminders: the base reminder id (state is kept per occurrence id). */
  customId?: string;
}

/** Purity of each karat / fineness as a fraction of pure metal. */
export const PURITY: Record<string, number> = { '24K': 1, '22K': 0.916, '18K': 0.75, '14K': 0.585, '925': 0.925 };
/** Grams in one troy ounce (metal spot prices are quoted per ounce). */
export const TROY_OUNCE_G = 31.1035;

interface PendingBatch {
  actorId: string;
  first: number;
  last: number;
  entries: ActivityEntry[];
}

const DEFAULT_SETTINGS: HouseholdSettings = {
  baseCurrency: 'INR',
  fxRates: { INR: 1, USD: 84, EUR: 90, GBP: 106, AED: 23, SGD: 62 },
  secondAdminThreshold: null,
  language: 'en',
  theme: 'system',
  netWorthSnapshots: [],
};

/** New-vault settings for a region: its currency (exchange rates re-based so 1 unit of it = 1) and the region itself. */
export function regionSettings(base: HouseholdSettings, region: RegionCode, source: HouseholdSettings['regionSource']): HouseholdSettings {
  const cur = REGIONS[region].currency;
  const old = { ...base.fxRates, [base.baseCurrency]: 1 };
  const out: HouseholdSettings = { ...base, region, regionSource: source };
  if (cur !== base.baseCurrency && old[cur]) {
    const pivot = old[cur];
    out.fxRates = Object.fromEntries(Object.entries(old).map(([c, r]) => [c, Math.round((r / pivot) * 1e6) / 1e6]));
    out.fxRates[cur] = 1;
    out.baseCurrency = cur;
  }
  return out;
}

/** Kinds of items whose balance drifts and should be refreshed every month (same list as engagement.ts). */
const REFRESH_CATEGORY_IDS = ['bank', 'cash', 'liability', 'loan_individual', 'loan_company'];

export class VaultService {
  readonly backend: Backend;
  readonly mail: EmailTransport;
  now: () => Date;
  appUrl: string;
  private kdfIterations: number;
  onChange?: () => void;

  household?: Household;
  me?: Member;
  /** The family key new files are sealed with (the current key of the ring). */
  private key?: Uint8Array;
  /** Every family key this device has unwrapped, by id ("k1" = the first key). */
  private keys = new Map<string, Uint8Array>();
  /** Extra-lock keys, only while unlocked on this device (never saved). */
  private lockKeys = new Map<string, Uint8Array>();
  /** The secret that wraps the family keys (autoKey or the older family passphrase), kept in memory only. */
  private wrapSecret?: string;

  members: Member[] = [];
  assets: Asset[] = [];
  documents: VaultDocument[] = [];
  identities: IdentityRecord[] = [];
  activity: ActivityEntry[] = [];
  emails: EmailMessage[] = [];
  reports: QuarterlyReport[] = [];
  approvals: Approval[] = [];
  customCategories: CategoryDef[] = [];

  private pending = new Map<string, PendingBatch>();
  private retryAt = new Map<string, number>();
  private version = 0;
  /** Cached totals (net-worth series, country totals, consolidated view), keyed by data version + rates + currency. */
  readonly memo = new Memo();

  constructor(cfg: VaultConfig) {
    this.backend = cfg.backend;
    this.mail = cfg.mail;
    this.now = cfg.now ?? (() => new Date());
    this.appUrl = cfg.appUrl ?? 'assetsvault://';
    this.kdfIterations = cfg.kdfIterations ?? KDF_ITERATIONS;
    this.onChange = cfg.onChange;
    if (cfg.backend) this.makeCurrent();
  }

  get rev() {
    return this.version;
  }

  /** Tell the screens something changed (also used by the statement agent). */
  /** Amounts and labels follow this family's currency and language (the service in use registers itself). */
  makeCurrent() {
    useBaseCurrencyFrom(() => this.household?.settings.baseCurrency);
    useLanguageFrom(() => this.household?.settings.language);
    useRegionFrom(() => (this.household ? inferRegion(this.household.settings) : undefined));
  }

  /** The family's region (United States, India or Global); vaults made before regions follow their currency. */
  get region(): RegionCode {
    return inferRegion(this.household?.settings);
  }

  /**
   * Admin: change the family's region. The family currency moves to the region's currency too (when it has an
   * exchange rate), unless keepCurrency is set, e.g. an Indian family living in the US that keeps counting in rupees.
   */
  async setRegion(code: RegionCode, opts: { keepCurrency?: boolean } = {}) {
    this.requireAdmin();
    if (!isRegionCode(code)) throw new Error('Unknown region');
    const cur = REGIONS[code].currency;
    if (!opts.keepCurrency && cur !== this.household!.settings.baseCurrency && this.household!.settings.fxRates[cur]) await this.setBaseCurrency(cur);
    await this.updateSettings({ region: code, regionSource: 'manual' });
  }

  /** Cache stamp: data version, exchange rates, family currency, signed-in member and today's date. */
  private memoStamp() {
    const s = this.household?.settings;
    return `${this.version}:${fxFingerprint(s?.fxRates)}:${s?.baseCurrency ?? ''}:${this.me?.id ?? ''}:${this.now().toISOString().slice(0, 10)}`;
  }

  /** Assets per country (from each asset's currency), each total in that country's own currency. */
  countryTotals(memberIds?: string[]): { country: AssetCountry; count: number; total: number; currency: string }[] {
    return this.memo.get(this.memoStamp(), `country:${memberIds?.join(',') ?? '*'}`, () => this.countryTotalsNow(memberIds));
  }

  private countryTotalsNow(memberIds?: string[]): { country: AssetCountry; count: number; total: number; currency: string }[] {
    const list = this.liveAssets().filter((a) => this.canViewAsset(a) && (!memberIds || a.owners.some((o) => memberIds.includes(o.memberId))));
    const base = this.household?.settings.baseCurrency ?? 'INR';
    const rates = { ...(this.household?.settings.fxRates ?? {}), [base]: 1 };
    const out = new Map<AssetCountry, { country: AssetCountry; count: number; total: number; currency: string }>();
    for (const a of list) {
      const c = assetCountry(a);
      const currency = c === 'US' ? 'USD' : c === 'IN' ? 'INR' : base;
      const row = out.get(c) ?? { country: c, count: 0, total: 0, currency };
      row.count++;
      row.total += this.signedValue(a) / (rates[currency] ?? 1);
      out.set(c, row);
    }
    return [...out.values()].map((r) => ({ ...r, total: Math.round(r.total) })).sort((a, b) => a.country.localeCompare(b.country));
  }

  /** True when the family has assets in both the US and India (shows the country filter). */
  hasMixedCountries(): boolean {
    const set = new Set(this.liveAssets().filter((a) => this.canViewAsset(a)).map((a) => assetCountry(a)));
    return set.has('US') && set.has('IN');
  }

  changed() {
    if (this.household) this.makeCurrent();
    this.version++;
    this.onChange?.();
  }

  nowIso() {
    return this.now().toISOString();
  }

  // ======================= Auth & household =======================

  requestOtp(email: string) {
    if (!isValidEmail(email)) throw new Error('Enter a valid email address');
    return this.backend.requestOtp(email);
  }

  async verifyOtp(email: string, code: string) {
    await this.backend.verifyOtp(email, code);
    return this.backend.myHouseholds();
  }

  get isOpen() {
    return !!this.household && !!this.key && !!this.me;
  }

  async createHousehold(input: { name: string; passphrase?: string; admin: MemberInput; region?: RegionCode; regionSource?: HouseholdSettings['regionSource'] }) {
    const user = this.backend.currentUser();
    if (!user) throw new AccessDenied('Sign in first');
    // No passphrase = simple sign-in: the app generates the secret and keeps it with the household.
    const autoKey = input.passphrase ? undefined : toBase64(randomBytes(32));
    const passphrase = input.passphrase ?? autoKey!;
    if (passphrase.length < 8) throw new Error('Family passphrase must be at least 8 characters');
    const key = generateDataKey();
    const salt = newSalt();
    const h: Household = {
      id: uid('hh'),
      name: input.name.trim() || 'My Family',
      createdAt: this.nowIso(),
      keySalt: salt,
      ...(autoKey ? { autoKey } : {}),
      wrappedKey: wrapKey(key, passphrase, salt, autoKey ? 1000 : this.kdfIterations),
      settings: regionSettings(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), input.region ?? 'IN', input.regionSource ?? 'default'),
    };
    this.household = h;
    this.key = key;
    this.keys = new Map([['k1', key]]);
    this.lockKeys = new Map();
    this.wrapSecret = passphrase;
    const admin = this.buildMember({ ...input.admin, role: 'admin', email: input.admin.email ?? user.email });
    await this.backend.createHousehold(h, admin as unknown as Row);
    this.members = [admin];
    this.me = admin;
    this.assets = [];
    this.documents = [];
    this.identities = [];
    this.activity = [];
    this.emails = [];
    this.reports = [];
    this.approvals = [];
    this.customCategories = [];
    this.changed();
    return h;
  }

  /** Opens a household with the family passphrase (or a cached data key). */
  async openHousehold(householdId: string, secret: { passphrase?: string; key?: Uint8Array; ring?: Record<string, Uint8Array> } = {}) {
    const user = this.backend.currentUser();
    if (!user) throw new AccessDenied('Sign in first');
    const hs = await this.backend.myHouseholds();
    const h = hs.find((x) => x.id === householdId);
    if (!h) throw new AccessDenied('This household is not yours');
    const wrapSecret = secret.passphrase ?? h.autoKey;
    // Native Web Crypto where available, so the 100,000-round key derivation does not freeze the screen.
    const k1 = secret.key ?? (await unwrapKeyAsync(h.wrappedKey, wrapSecret ?? '', h.keySalt));
    const keys = new Map<string, Uint8Array>([['k1', k1]]);
    for (const r of h.keyRing ?? []) {
      const saved = secret.ring?.[r.id];
      if (saved) keys.set(r.id, saved);
      else if (wrapSecret !== undefined) keys.set(r.id, await unwrapKeyAsync(r.wrapped, wrapSecret, h.keySalt));
    }
    const current = keys.get(h.currentKeyId ?? 'k1');
    // A saved session from before a key change, on a passphrase vault: the passphrase is needed again.
    if (!current) throw new Error('Wrong family passphrase');
    this.household = h;
    this.key = current;
    this.keys = keys;
    this.lockKeys = new Map();
    this.wrapSecret = wrapSecret;
    await this.reload();
    const me = this.members.find((m) => !m.deletedAt && m.email?.toLowerCase() === user.email);
    if (!me) {
      this.household = undefined;
      this.key = undefined;
      this.keys = new Map();
      throw new AccessDenied('Your email is not a member of this household');
    }
    if (me.role === 'minor') throw new AccessDenied('Minors are managed by their parents and cannot sign in');
    this.me = me;
    this.resumePendingNotifications();
    await this.touchActive().catch(() => {});
    this.changed();
    return h;
  }

  /** The first family key ("k1"), for restoring a saved session on this device. */
  exportDataKey(): Uint8Array {
    this.requireOpen();
    return this.keys.get('k1')!.slice();
  }

  /** The newer family keys (never the extra-lock keys), for restoring a saved session on this device. */
  exportKeyRing(): Record<string, Uint8Array> {
    this.requireOpen();
    return Object.fromEntries([...this.keys].filter(([id]) => id !== 'k1').map(([id, k]) => [id, k.slice()]));
  }

  /** The key a document (or its read text) was sealed with. Extra-locked files need the passphrase first. */
  private keyFor(keyId: string | undefined): Uint8Array {
    const id = keyId ?? 'k1';
    if (id.startsWith('x')) {
      const k = this.lockKeys.get(id);
      if (!k) throw new LockedError();
      return k;
    }
    const k = this.keys.get(id);
    if (!k) throw new Error('This document was sealed with a key this device does not have. Sign out and sign in again.');
    return k;
  }

  private currentKeyId() {
    return this.household?.currentKeyId ?? 'k1';
  }

  /**
   * The family row to send to the web when uploading from the laptop: the laptop's keys plus any newer family key the
   * web family made (after a member was removed there), all wrapped with the laptop's secret, so files sealed on
   * either side still open. The laptop's own family row is updated the same way.
   */
  async mergeKeysFrom(web: Household): Promise<Household> {
    this.requireOpen();
    const h = this.household!;
    if (this.wrapSecret === undefined) throw new Error('Sign in again before uploading');
    const webSecret = web.autoKey ?? (h.autoKey ? undefined : this.wrapSecret);
    const missing = (web.keyRing ?? []).filter((r) => !this.keys.has(r.id));
    let next = h;
    if (missing.length) {
      if (webSecret === undefined || web.keySalt !== h.keySalt) throw new Error('The web family has a newer family key that this laptop cannot open. Sign in on the web and download its data first.');
      const keys = new Map(this.keys);
      for (const r of missing) keys.set(r.id, unwrapKey(r.wrapped, webSecret, web.keySalt));
      const iterations = h.autoKey ? 1000 : this.kdfIterations;
      const webCurrent = web.currentKeyId ?? 'k1';
      // The newer of the two current keys is used for files added from now on (ids carry their order).
      const order = (id: string) => Number(id.slice(1).split('_')[0]) || 1;
      const currentKeyId = order(webCurrent) > order(h.currentKeyId ?? 'k1') ? webCurrent : h.currentKeyId;
      next = { ...h, keyRing: [...keys].filter(([id]) => id !== 'k1').map(([id, k]) => ({ id, wrapped: wrapKey(k, this.wrapSecret!, h.keySalt, iterations) })), currentKeyId };
      this.keys = keys;
      this.key = keys.get(currentKeyId ?? 'k1');
    }
    // Extra lock: keep the one whose key ring holds the other's keys (a changed passphrase keeps the older keys).
    const a = h.extraLock, b = web.extraLock;
    if (a && b && a.salt !== b.salt) {
      const aHasB = b.ring.every((r) => a.ring.some((x) => x.id === r.id));
      const bHasA = a.ring.every((r) => b.ring.some((x) => x.id === r.id));
      if (bHasA && !aHasB) next = { ...next, extraLock: b };
      else if (!aHasB) throw new Error('The extra lock was set up separately on this laptop and on the web, so the upload stopped and nothing was changed.');
    } else if (!a && b) next = { ...next, extraLock: b };
    if (next !== h) {
      await this.backend.updateHousehold(next);
      this.household = next;
      this.changed();
    }
    return next;
  }

  // ======================= Extra lock (passphrase only the family knows) =======================

  /** Whether the family has an extra-lock passphrase, and whether it is unlocked on this device now. */
  extraLockState() {
    const x = this.household?.extraLock;
    return { enabled: !!x, unlocked: !!x && this.lockKeys.has(x.currentId), setBy: x ? this.memberName(x.setBy) : undefined, setAt: x?.setAt };
  }

  /**
   * Sets up the extra lock (admins only). Documents marked "extra lock" are then sealed with a key that only this
   * passphrase unwraps; the passphrase is never stored or sent. Changing it (pass `current`) makes a NEW key for
   * files added from now on and re-wraps the older lock keys with the new passphrase.
   */
  async setExtraLockPassphrase(passphrase: string, current?: string) {
    const me = this.requireAdmin();
    if (passphrase.length < 10) throw new Error('Use at least 10 characters for the extra-lock passphrase');
    const h = this.household!;
    let older: [string, Uint8Array][] = [];
    if (h.extraLock) {
      if (current === undefined) throw new Error('Enter the current extra-lock passphrase to change it');
      older = h.extraLock.ring.map((r) => [r.id, unwrapKey(r.wrapped, current, h.extraLock!.salt)] as [string, Uint8Array]);
      if (current === passphrase) throw new Error('Choose a different passphrase');
    }
    const salt = newSalt();
    const id = `x${(h.extraLock?.ring.length ?? 0) + 1}_${uid('k').slice(-6)}`;
    const fresh = generateDataKey();
    const all: [string, Uint8Array][] = [...older, [id, fresh]];
    const extraLock = { salt, ring: all.map(([rid, k]) => ({ id: rid, wrapped: wrapKey(k, passphrase, salt, this.kdfIterations) })), currentId: id, setBy: me.id, setAt: this.nowIso() };
    this.household = { ...h, extraLock };
    await this.backend.updateHousehold(this.household);
    this.lockKeys = new Map(all);
    await this.log(h.extraLock ? 'update' : 'add', 'settings', h.id, 'Extra-lock passphrase', [], [{ field: 'Extra lock', from: h.extraLock ? 'set' : '', to: h.extraLock ? 'changed (new key for new files)' : 'set' }]);
    this.changed();
  }

  /** Unlocks extra-locked documents on this device until sign-out or lockExtra(). */
  unlockExtra(passphrase: string) {
    this.requireOpen();
    const x = this.household?.extraLock;
    if (!x) throw new Error('The family has no extra-lock passphrase yet');
    const keys = new Map<string, Uint8Array>();
    try {
      for (const r of x.ring) keys.set(r.id, unwrapKey(r.wrapped, passphrase, x.salt));
    } catch {
      throw new Error('Wrong extra-lock passphrase');
    }
    this.lockKeys = keys;
    this.changed();
  }

  lockExtra() {
    this.lockKeys = new Map();
    this.textCache.clear();
    this.changed();
  }

  /** Puts an existing document behind the extra lock (or takes it out): the file is re-sealed with the other key. */
  async setDocumentLocked(id: string, locked: boolean) {
    this.requireOpen();
    const d = this.documents.find((x) => x.id === id && !x.deletedAt);
    if (!d) throw new Error('Document not found');
    if (!this.canEditDocParent(d.parentType, d.parentId)) throw new AccessDenied('You cannot change this document');
    if (!!d.locked === locked) return d;
    const x = this.household?.extraLock;
    if (locked && !x) throw new Error('Set up the extra-lock passphrase first (Settings > Security)');
    const plain = decryptBytes(this.keyFor(d.keyId), d.nonce, await this.backend.downloadSigned(await this.backend.createSignedUrl(d.storagePath, SIGNED_URL_TTL_S)));
    const text = this.documentText(d);
    const keyId = locked ? x!.currentId : this.currentKeyId();
    const { nonce, ciphertext } = encryptBytes(this.keyFor(keyId), plain);
    await this.backend.uploadFile(d.storagePath, ciphertext);
    const next: VaultDocument = { ...d, nonce, keyId, locked: locked || undefined, textIndex: text ? this.sealText(text, keyId) : undefined, updatedAt: this.nowIso() };
    await this.backend.upsert('documents', next as unknown as Row);
    this.documents = this.documents.map((y) => (y.id === id ? next : y));
    await this.log('update', 'document', id, `${d.title} (${this.docParentTitle(d.parentType, d.parentId)})`, this.docOwners(d), [{ field: 'Extra lock', from: locked ? 'off' : 'on', to: locked ? 'on' : 'off' }], this.parentAsset(d));
    this.changed();
    return next;
  }

  /**
   * A new family key, used for every file added from now on; all keys are re-wrapped with a fresh secret, so
   * someone who learnt the old secret (a removed member) cannot read files added later. Older files keep their key.
   */
  async rotateFamilyKey(): Promise<string> {
    this.requireAdmin();
    const h = this.household!;
    if (this.wrapSecret === undefined) throw new Error('Sign in again before changing the family key');
    // Simple sign-in vaults get a fresh autoKey; older passphrase vaults keep their passphrase (it is not stored).
    const secret = h.autoKey ? toBase64(randomBytes(32)) : this.wrapSecret;
    const iterations = h.autoKey ? 1000 : this.kdfIterations;
    const id = `k${(h.keyRing?.length ?? 0) + 2}_${uid('k').slice(-6)}`;
    const fresh = generateDataKey();
    const keys = new Map(this.keys);
    keys.set(id, fresh);
    const next: Household = {
      ...h,
      ...(h.autoKey ? { autoKey: secret } : {}),
      wrappedKey: wrapKey(keys.get('k1')!, secret, h.keySalt, iterations),
      keyRing: [...keys].filter(([kid]) => kid !== 'k1').map(([kid, k]) => ({ id: kid, wrapped: wrapKey(k, secret, h.keySalt, iterations) })),
      currentKeyId: id,
    };
    await this.backend.updateHousehold(next);
    this.household = next;
    this.keys = keys;
    this.key = fresh;
    this.wrapSecret = secret;
    this.changed();
    return id;
  }

  async reload() {
    const hid = this.requireHousehold();
    const [members, assets, documents, identities, activity, emails, reports, approvals, categories] = await Promise.all([
      this.backend.list<any>('members', hid),
      this.backend.list<any>('assets', hid),
      this.backend.list<any>('documents', hid),
      this.backend.list<any>('identities', hid),
      this.backend.list<any>('activity', hid),
      this.backend.list<any>('emails', hid),
      this.backend.list<any>('reports', hid),
      this.backend.list<any>('approvals', hid),
      this.backend.list<any>('categories', hid),
    ]);
    this.members = members;
    this.assets = assets;
    this.documents = documents;
    this.identities = identities;
    this.activity = activity.sort((a: ActivityEntry, b: ActivityEntry) => b.at.localeCompare(a.at));
    this.emails = emails.sort((a: EmailMessage, b: EmailMessage) => b.createdAt.localeCompare(a.createdAt));
    this.reports = reports.sort((a: QuarterlyReport, b: QuarterlyReport) => b.quarter.localeCompare(a.quarter));
    this.approvals = approvals;
    this.customCategories = categories;
    if (this.me) this.me = this.members.find((m) => m.id === this.me!.id) ?? this.me;
    await this.refreshKeys().catch((e) => console.warn('Family keys not refreshed', e));
    this.changed();
  }

  /** Picks up a family key or extra lock that an admin changed on another device. */
  private async refreshKeys() {
    const h = (await this.backend.myHouseholds()).find((x) => x.id === this.household?.id);
    if (!h || !this.household) return;
    const secret = h.autoKey ?? (this.household.autoKey ? undefined : this.wrapSecret);
    for (const r of h.keyRing ?? []) if (!this.keys.has(r.id) && secret !== undefined) this.keys.set(r.id, await unwrapKeyAsync(r.wrapped, secret, h.keySalt));
    this.household = h;
    this.wrapSecret = secret;
    this.key = this.keys.get(h.currentKeyId ?? 'k1') ?? this.key;
    // Unlocked extra-lock keys stay valid (a new passphrase only re-wraps them); a newer key needs the passphrase.
    if (h.extraLock && this.lockKeys.size && !this.lockKeys.has(h.extraLock.currentId)) this.lockKeys = new Map();
  }

  async signOut() {
    await this.flushAll();
    await this.backend.signOut();
    this.household = undefined;
    this.key = undefined;
    this.keys = new Map();
    this.lockKeys = new Map();
    this.wrapSecret = undefined;
    this.textCache.clear();
    this.me = undefined;
    this.members = [];
    this.assets = [];
    this.documents = [];
    this.identities = [];
    this.activity = [];
    this.emails = [];
    this.reports = [];
    this.approvals = [];
    this.customCategories = [];
    this.changed();
  }

  private requireHousehold(): string {
    if (!this.household) throw new AccessDenied('No household open');
    return this.household.id;
  }

  private requireOpen(): Member {
    if (!this.isOpen) throw new AccessDenied('Unlock the vault first');
    return this.me!;
  }

  private requireAdmin(): Member {
    const me = this.requireOpen();
    if (me.role !== 'admin') throw new AccessDenied('Only household admins can do this');
    return me;
  }

  async updateSettings(patch: Partial<HouseholdSettings>) {
    this.requireAdmin();
    this.household = { ...this.household!, settings: { ...this.household!.settings, ...patch } };
    await this.backend.updateHousehold(this.household);
    this.changed();
  }

  /** Change the family's currency. Exchange rates are re-based so every asset keeps its value. */
  async setBaseCurrency(code: string) {
    this.requireAdmin();
    const st = this.household!.settings;
    if (code === st.baseCurrency) return;
    const old = { ...st.fxRates, [st.baseCurrency]: 1 };
    const pivot = old[code];
    if (!pivot) throw new Error(`Add an exchange rate for ${code} first`);
    const fxRates: Record<string, number> = {};
    for (const [c, r] of Object.entries(old)) fxRates[c] = r / pivot;
    fxRates[code] = 1;
    const t = st.secondAdminThreshold;
    await this.updateSettings({ baseCurrency: code, fxRates, secondAdminThreshold: t == null ? t : Math.round(t / pivot) });
  }

  /** Personal display preferences (theme/language) any member may change on their device. */
  async setLocalPreference(patch: Pick<Partial<HouseholdSettings>, 'theme' | 'language' | 'simple'>) {
    this.requireOpen();
    this.household = { ...this.household!, settings: { ...this.household!.settings, ...patch } };
    if (this.me!.role === 'admin') await this.backend.updateHousehold(this.household);
    this.changed();
  }

  // ======================= Guided setup, backups, hand-over =======================

  /** Saves the guided first-time setup (which kinds of assets the family has). */
  async saveSetup(types: string[], done: boolean, profile?: string) {
    const p = profile ?? this.household?.settings.setup?.profile;
    await this.updateSettings({ setup: { types, done, ...(p ? { profile: p } : {}) } });
  }

  /** Asset kinds chosen in setup that have no asset yet (shown as "still to add" on the Family tab). */
  setupTodo(): string[] {
    const types = this.household?.settings.setup?.types ?? [];
    const have = new Set(this.liveAssets().map((a) => a.categoryId));
    return types.filter((t) => !have.has(t) && this.category(t));
  }

  backupStatus(): { everyDays: number; lastAt?: string; daysSince: number | null; due: boolean } {
    const b = this.household?.settings.backup ?? { everyDays: 30 };
    const since = b.lastAt ? Math.floor((this.now().getTime() - new Date(b.lastAt).getTime()) / 86_400_000) : null;
    const created = this.household ? Math.floor((this.now().getTime() - new Date(this.household.createdAt).getTime()) / 86_400_000) : 0;
    const due = b.everyDays > 0 && this.liveAssets().length > 0 && (since == null ? created >= 7 : since >= b.everyDays);
    return { everyDays: b.everyDays, lastAt: b.lastAt, daysSince: since, due };
  }

  async setBackupEvery(days: number) {
    await this.updateSettings({ backup: { ...(this.household!.settings.backup ?? { everyDays: 30 }), everyDays: days } });
  }

  /** Called after a backup file was made. */
  async markBackedUp() {
    if (this.me?.role !== 'admin') return;
    await this.updateSettings({ backup: { ...(this.household!.settings.backup ?? { everyDays: 30 }), lastAt: this.nowIso() } });
  }

  async setHandover(patch: Partial<import('./handover').HandoverSettings>) {
    this.requireAdmin();
    const cur = this.household!.settings.handover ?? { nominees: [], inactiveDays: 90 };
    const next = { ...cur, ...patch, lastActiveAt: cur.lastActiveAt ?? this.nowIso() };
    for (const n of next.nominees) if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(n.email)) throw new Error(`Check the email address for ${n.name || 'the nominee'}`);
    await this.updateSettings({ handover: next });
  }

  /**
   * The inactivity rule (core/handover.ts). The server runs this daily for every family
   * (supabase/functions/inactivity-check): it warns the admins 30, 14, 7 and 1 day before, then emails the nominees.
   * It never runs when an admin opens the app, because opening the app is the sign that all is well.
   */
  async runInactivityCheck() {
    const h = this.household;
    if (!h?.settings.handover) return { kind: 'none' as const };
    const { inactivityStep, nomineeEmail, adminWarningEmail } = await import('./handover');
    const hs = { ...h.settings.handover };
    const step = inactivityStep(hs, this.now());
    if (step.kind === 'notify') {
      const admins = this.activeMembers.filter((m) => m.role === 'admin');
      await this.queueEmail({ kind: 'reminder', to: hs.nominees.map((n) => n.email), ...nomineeEmail(h.name, admins.map((m) => m.name).join(', '), hs, step.daysIdle) });
      hs.notifiedAt = this.nowIso();
    } else if (step.kind === 'warn') {
      await this.queueEmail({ kind: 'reminder', to: this.activeMembers.filter((m) => m.role === 'admin' && m.email).map((m) => m.email!), ...adminWarningEmail(h.name, hs, step.daysLeft) });
      hs.warnedAt = this.nowIso();
      hs.warnedLevel = step.level;
    }
    if (step.kind !== 'none') {
      this.household = { ...h, settings: { ...h.settings, handover: hs } };
      await this.backend.updateHousehold(this.household);
      this.changed();
    }
    return step;
  }

  /** An admin opened the vault: restart the inactivity clock (saved at most every 6 hours). */
  async touchActive() {
    const h = this.household;
    const hs = h?.settings.handover;
    if (!h || !hs || this.me?.role !== 'admin') return;
    if (hs.lastActiveAt && this.now().getTime() - new Date(hs.lastActiveAt).getTime() < 6 * 3600_000) return;
    this.household = { ...h, settings: { ...h.settings, handover: { ...hs, lastActiveAt: this.nowIso() } } };
    await this.backend.updateHousehold(this.household);
  }

  // ======================= Categories =======================

  get categories(): CategoryDef[] {
    return [...BUILTIN_CATEGORIES, ...this.customCategories.filter((c) => !(c as any).deletedAt)];
  }

  /** Categories with the family's country wording (e.g. "Brokerage & Retirement Accounts" for US families). */
  get localCategories(): CategoryDef[] {
    const r = this.household ? this.region : 'IN';
    return this.categories.map((c) => localizeCategory(c, r));
  }

  category(id: string) {
    return findCategory(this.customCategories, id);
  }

  /**
   * Which country's fields an asset gets: its country field, else its currency (USD = US, INR = India).
   * A Global family's USD assets stay Global unless marked as US, since many families abroad keep USD as base.
   */
  regionForAsset(a: { currency?: string; fields?: Record<string, unknown> }): RegionCode {
    const fam = this.household ? this.region : 'IN';
    const c = assetCountry(a);
    if (c === 'OTHER') return fam === 'IN' ? 'GLOBAL' : fam;
    const explicit = a.fields?.country !== undefined && a.fields?.country !== '';
    if (!explicit && fam === 'GLOBAL') return 'GLOBAL';
    return c;
  }

  /** The category as this asset's country sees it (US: APN, ZIP, routing number, VIN, 401(k)/IRA, deed and 1099 papers). */
  categoryFor(a: { categoryId: string; currency?: string; fields?: Record<string, unknown> }): CategoryDef | undefined {
    const cat = this.category(a.categoryId);
    return cat && localizeCategory(cat, this.regionForAsset(a), a.fields ?? {});
  }

  async addCustomCategory(def: Omit<CategoryDef, 'id' | 'custom' | 'householdId' | 'group'> & { id?: string }) {
    this.requireAdmin();
    if (!def.label.trim()) throw new Error('Category name is required');
    const keys = new Set<string>();
    for (const f of def.fields) {
      if (!f.key || keys.has(f.key)) throw new Error(`Duplicate or empty field key: ${f.key}`);
      keys.add(f.key);
    }
    const c: CategoryDef & { householdId: string } = {
      ...def,
      id: def.id ?? uid('cat'),
      group: 'custom',
      custom: true,
      householdId: this.household!.id,
      docTypes: def.docTypes.length ? def.docTypes : ['Document', 'Photo', 'Other'],
    };
    await this.backend.upsert('categories', c as unknown as Row);
    this.customCategories.push(c);
    await this.log('add', 'category', c.id, c.label, [], []);
    this.changed();
    return c;
  }

  /** Deletes a custom category (built-in ones cannot be deleted). Refused while any asset still uses it. */
  async deleteCustomCategory(id: string) {
    this.requireAdmin();
    const c = this.customCategories.find((x) => x.id === id && !(x as any).deletedAt);
    if (!c) throw new Error('Only custom categories can be deleted');
    const inUse = this.assets.filter((a) => !a.deletedAt && a.categoryId === id).length;
    if (inUse) throw new Error(`“${c.label}” still has ${inUse} asset${inUse === 1 ? '' : 's'}. Move or delete ${inUse === 1 ? 'it' : 'them'} first.`);
    const t = this.nowIso();
    const next = { ...c, deletedAt: t, updatedAt: t } as CategoryDef & { householdId: string };
    await this.backend.upsert('categories', next as unknown as Row);
    this.customCategories = this.customCategories.map((x) => (x.id === id ? next : x));
    await this.log('delete', 'category', c.id, c.label, [], []);
    this.changed();
  }

  // ======================= Members =======================

  private buildMember(input: MemberInput): Member {
    const t = this.nowIso();
    return {
      id: uid('mem'),
      householdId: this.household!.id,
      name: input.name.trim(),
      relation: input.relation.trim(),
      role: input.role,
      dob: input.dob,
      email: input.email?.trim().toLowerCase() || undefined,
      mobile: input.mobile,
      pan: input.pan,
      aadhaar: input.aadhaar,
      ...(input.ssnLast4 ? { ssnLast4: cleanSsnLast4(input.ssnLast4) } : {}),
      guardianIds: input.guardianIds,
      canViewMemberIds: input.canViewMemberIds ?? [],
      notificationPrefs: input.notificationPrefs ?? { updates: true },
      ...(input.viewOnly ? { viewOnly: true } : {}),
      ...(input.hideValues ? { hideValues: true } : {}),
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
    };
  }

  get activeMembers(): Member[] {
    return this.members.filter((m) => !m.deletedAt);
  }

  /** Members whose tab the current user can open. */
  visibleMembers(): Member[] {
    const me = this.requireOpen();
    if (me.role === 'admin') return this.activeMembers;
    const ids = new Set([me.id, ...(me.canViewMemberIds ?? [])]);
    // Adults also see minors they are guardian of.
    this.activeMembers.forEach((m) => m.guardianIds?.includes(me.id) && ids.add(m.id));
    return this.activeMembers.filter((m) => ids.has(m.id));
  }

  /** Members the current user may record as an asset's owner: everyone for admins; otherwise themselves and the minors they are guardian of. */
  ownerChoices(): Member[] {
    const me = this.requireOpen();
    if (me.role === 'admin') return this.activeMembers;
    return this.activeMembers.filter((m) => m.id === me.id || m.guardianIds?.includes(me.id));
  }

  member(id: string) {
    return this.members.find((m) => m.id === id);
  }

  memberName(id?: string) {
    return this.members.find((m) => m.id === id)?.name ?? 'Unknown';
  }

  async addMember(input: MemberInput) {
    this.requireAdmin();
    if (!input.name.trim()) throw new Error('Name is required');
    if (input.role !== 'minor' && !isValidEmail(input.email)) throw new Error('Adults need an email address for notifications');
    if (input.email && !isValidEmail(input.email)) throw new Error('Enter a valid email address');
    if (input.email && this.activeMembers.some((m) => m.email === input.email!.trim().toLowerCase()))
      throw new Error('Another member already uses this email');
    const m = this.buildMember(input);
    if (m.role === 'minor' && !m.guardianIds?.length) m.guardianIds = this.activeMembers.filter((x) => x.role === 'admin').map((x) => x.id);
    await this.backend.upsert('members', m as unknown as Row);
    if (m.email && m.role !== 'minor') await this.backend.grantAccess(m.householdId, m.email);
    this.members.push(m);
    await this.log('add', 'member', m.id, m.name, [m.id], [{ field: 'Relation', from: '', to: m.relation }]);
    this.changed();
    return m;
  }

  async updateMember(id: string, patch: Partial<MemberInput>) {
    const me = this.requireOpen();
    const old = this.member(id);
    if (!old || old.deletedAt) throw new Error('Member not found');
    if (me.role !== 'admin' && me.id !== id) throw new AccessDenied('You can only edit your own profile');
    if (me.role !== 'admin' && (patch.role || patch.canViewMemberIds || patch.viewOnly !== undefined || patch.hideValues !== undefined)) throw new AccessDenied('Only admins can change roles and access');
    if (patch.viewOnly && old.role === 'admin') throw new Error('An admin cannot be view-only');
    if (patch.email !== undefined && patch.email && !isValidEmail(patch.email)) throw new Error('Enter a valid email address');
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<MemberInput>;
    // Only the last 4 digits of an SSN are kept; an empty value removes it.
    if (clean.ssnLast4 !== undefined) clean.ssnLast4 = cleanSsnLast4(clean.ssnLast4);
    const next: Member = { ...old, ...clean, email: clean.email !== undefined ? clean.email.trim().toLowerCase() || undefined : old.email, updatedAt: this.nowIso() } as Member;
    if (next.role !== 'minor' && !next.email) throw new Error('Adults need an email address for notifications');
    if (next.role === 'admin' && old.role !== 'admin' && !next.email) throw new Error('Admins need an email address');
    if (old.role === 'admin' && next.role !== 'admin' && this.activeMembers.filter((m) => m.role === 'admin').length < 2)
      throw new Error('The household needs at least one admin');
    if (me.role !== 'admin' && old.email !== next.email) throw new AccessDenied('Ask a household admin to change your sign-in email');
    await this.backend.upsert('members', next as unknown as Row);
    // Sign-in access only changes when the email or the minor/adult role changes (and only admins may grant it).
    const hadAccess = !!old.email && old.role !== 'minor';
    const hasAccess = !!next.email && next.role !== 'minor';
    if (hadAccess && (!hasAccess || old.email !== next.email)) await this.backend.revokeAccess(next.householdId, old.email!);
    if (hasAccess && (!hadAccess || old.email !== next.email)) await this.backend.grantAccess(next.householdId, next.email!);
    this.members = this.members.map((m) => (m.id === id ? next : m));
    if (this.me?.id === id) this.me = next;
    const changes = diffObjects(old as any, next as any, ['name', 'relation', 'role', 'dob', 'email', 'mobile', 'pan', 'aadhaar', 'ssnLast4', 'viewOnly', 'hideValues'], {
      pan: true,
      aadhaar: true,
      ssnLast4: true,
    });
    if (changes.length) await this.log('update', 'member', id, next.name, [id], changes);
    this.changed();
    return next;
  }

  async deleteMember(id: string): Promise<{ pendingApproval?: Approval }> {
    const me = this.requireAdmin();
    const m = this.member(id);
    if (!m || m.deletedAt) throw new Error('Member not found');
    if (m.id === me.id) throw new Error('You cannot delete yourself');
    if (this.liveAssets().some((a) => a.owners.some((o) => o.memberId === id)))
      throw new Error(`Reassign ${m.name}'s assets to another member first`);
    if (this.needsSecondAdmin()) return { pendingApproval: await this.requestApproval('delete_member', id, m.name) };
    await this.doDeleteMember(id);
    return {};
  }

  private async doDeleteMember(id: string) {
    const m = this.member(id)!;
    const next = { ...m, deletedAt: this.nowIso(), updatedAt: this.nowIso() };
    await this.backend.upsert('members', next as unknown as Row);
    if (m.email) await this.backend.revokeAccess(m.householdId, m.email);
    this.members = this.members.map((x) => (x.id === id ? next : x));
    await this.log('delete', 'member', id, m.name, [id], []);
    // An adult who could sign in may have kept the family key: files added from now on use a new one.
    if (m.email && m.role !== 'minor') await this.rotateFamilyKey().catch((e) => console.warn('Family key not changed', e));
    this.changed();
  }

  // ======================= Permissions =======================

  canViewAsset(a: Asset): boolean {
    const visible = new Set(this.visibleMembers().map((m) => m.id));
    return a.owners.some((o) => visible.has(o.memberId));
  }

  canEditAsset(a: Pick<Asset, 'owners'>): boolean {
    const me = this.requireOpen();
    if (me.viewOnly) return false;
    if (me.role === 'admin') return true;
    const guardianOf = new Set(this.activeMembers.filter((m) => m.guardianIds?.includes(me.id)).map((m) => m.id));
    return a.owners.length > 0 && a.owners.every((o) => o.memberId === me.id || guardianOf.has(o.memberId)) ;
  }

  // ======================= Assets =======================

  liveAssets(): Asset[] {
    return this.assets.filter((a) => !a.deletedAt);
  }

  /** Assets the current user may see, optionally for one member. */
  visibleAssets(memberId?: string): Asset[] {
    return this.liveAssets().filter((a) => this.canViewAsset(a) && (!memberId || a.owners.some((o) => o.memberId === memberId)));
  }

  asset(id: string) {
    return this.assets.find((a) => a.id === id);
  }

  validateOwners(owners: Owner[]) {
    if (!owners.length) throw new Error('Choose at least one owner');
    const seen = new Set<string>();
    for (const o of owners) {
      const m = this.member(o.memberId);
      if (!m || m.deletedAt) throw new Error('Owner is not a member of this household');
      if (seen.has(o.memberId)) throw new Error('Each owner can appear only once');
      seen.add(o.memberId);
      if (!(o.percent > 0 && o.percent <= 100)) throw new Error('Ownership % must be between 0 and 100');
    }
    const total = owners.reduce((s, o) => s + o.percent, 0);
    if (Math.abs(total - 100) > 0.01) throw new Error(`Ownership must total 100% (now ${round2(total)}%)`);
  }

  private normaliseAsset(a: Asset): Asset {
    const cat = this.category(a.categoryId);
    if (!cat) throw new Error('Unknown category');
    // Bank account: only last 4 digits are ever stored.
    if (a.fields.last4 !== undefined && a.fields.last4 !== '') {
      const digits = String(a.fields.last4).replace(/\D/g, '');
      a.fields.last4 = digits.slice(-4);
    }
    if (a.categoryId === 'loan_individual' || a.categoryId === 'loan_company') {
      a.currentValue = loanOutstanding(a);
    }
    for (const f of cat.fields) {
      if (f.required && (a.fields[f.key] === undefined || a.fields[f.key] === '')) throw new Error(`${f.label} is required`);
      const problem = fieldProblem(f, a.fields[f.key]);
      if (problem) throw new Error(problem);
    }
    if (typeof a.fields.vin === 'string') a.fields.vin = a.fields.vin.toUpperCase().replace(/\s/g, '');
    if (typeof a.fields.routing === 'string') a.fields.routing = a.fields.routing.replace(/\s/g, '');
    return a;
  }

  async addAsset(input: AssetInput): Promise<Asset> {
    const me = this.requireOpen();
    if (!input.title?.trim()) throw new Error('Title is required');
    this.validateOwners(input.owners);
    if (!this.canEditAsset({ owners: input.owners })) throw new AccessDenied('You can only add assets you own');
    const t = this.nowIso();
    const a = this.normaliseAsset({
      id: uid('ast'),
      householdId: this.household!.id,
      categoryId: input.categoryId,
      title: input.title.trim(),
      owners: input.owners.map((o) => ({ ...o })),
      currentValue: input.currentValue ?? 0,
      currency: input.currency ?? this.household!.settings.baseCurrency,
      acquisitionValue: input.acquisitionValue,
      acquisitionDate: input.acquisitionDate,
      acquisitionType: input.acquisitionType,
      acquiredFrom: input.acquiredFrom,
      nominee: NO_NOMINEE.includes(input.categoryId) ? undefined : input.nominee,
      notes: input.notes,
      tags: input.tags ?? [],
      links: input.links ?? [],
      fields: { ...(input.fields ?? {}) },
      repayments: input.repayments ?? [],
      subItems: input.subItems ?? [],
      linkedAssetIds: input.linkedAssetIds ?? [],
      notApplicableDocs: input.notApplicableDocs ?? [],
      valueHistory: [],
      createdBy: me.id,
      createdAt: t,
      updatedBy: me.id,
      updatedAt: t,
      deletedAt: null,
    });
    a.valueHistory = [{ date: t, value: a.currentValue }];
    await this.backend.upsert('assets', a as unknown as Row);
    this.assets.push(a);
    await this.log('add', 'asset', a.id, a.title, ownerIds(a), [{ field: 'Value', from: '', to: formatMoney(a.currentValue, a.currency) }], a);
    this.changed();
    return a;
  }

  async updateAsset(id: string, patch: Partial<AssetInput>): Promise<Asset> {
    const me = this.requireOpen();
    const old = this.asset(id);
    if (!old || old.deletedAt) throw new Error('Asset not found');
    if (!this.canEditAsset(old)) throw new AccessDenied('You can only edit your own assets');
    if (patch.owners) {
      this.validateOwners(patch.owners);
      if (!this.canEditAsset({ owners: patch.owners })) throw new AccessDenied('Only admins can assign assets to other members');
    }
    const next = this.normaliseAsset({
      ...JSON.parse(JSON.stringify(old)),
      ...JSON.parse(JSON.stringify(patch)),
      fields: { ...old.fields, ...(patch.fields ?? {}) },
      updatedBy: me.id,
      updatedAt: this.nowIso(),
    });
    if (next.currentValue !== old.currentValue) next.valueHistory = [...old.valueHistory, { date: next.updatedAt, value: next.currentValue }];
    const changes = this.diffAsset(old, next);
    if (!changes.length) return old;
    await this.backend.upsert('assets', next as unknown as Row);
    this.assets = this.assets.map((a) => (a.id === id ? next : a));
    const action: Action = patch.owners && changes.some((c) => c.field === 'Owners') && changes.length === 1 ? 'reassign' : 'update';
    await this.log(action, 'asset', id, next.title, unique([...ownerIds(old), ...ownerIds(next)]), changes, next);
    this.changed();
    return next;
  }

  reassignAsset(id: string, owners: Owner[]) {
    return this.updateAsset(id, { owners });
  }

  /**
   * Head of household: hand assets from one member to another in one step, without re-entering anything.
   * The asset keeps its details, documents and history; the receiving member takes over the giver's share.
   * All assets of `fromMemberId` are moved unless `assetIds` limits it. Returns how many were moved.
   */
  async transferAssets(fromMemberId: string, toMemberId: string, assetIds?: string[]): Promise<number> {
    this.requireAdmin();
    if (fromMemberId === toMemberId) throw new Error('Pick a different member to transfer to');
    if (!this.activeMembers.some((m) => m.id === toMemberId)) throw new Error('That member is not in the household');
    const list = this.liveAssets().filter((a) => a.owners.some((o) => o.memberId === fromMemberId) && (!assetIds || assetIds.includes(a.id)));
    for (const a of list) {
      const merged = new Map<string, number>();
      for (const o of a.owners) {
        const id = o.memberId === fromMemberId ? toMemberId : o.memberId;
        merged.set(id, (merged.get(id) ?? 0) + o.percent);
      }
      await this.updateAsset(a.id, { owners: [...merged].map(([memberId, percent]) => ({ memberId, percent })) });
    }
    return list.length;
  }

  async addRepayment(assetId: string, r: { date: string; amount: number; note?: string }) {
    const a = this.asset(assetId);
    if (!a) throw new Error('Asset not found');
    if (!(r.amount > 0)) throw new Error('Repayment amount must be positive');
    return this.updateAsset(assetId, { repayments: [...(a.repayments ?? []), { id: uid('rep'), ...r }] });
  }

  private diffAsset(old: Asset, next: Asset): Change[] {
    const cat = this.category(next.categoryId)!;
    const out: Change[] = [];
    const push = (field: string, a: string, b: string) => a !== b && out.push({ field, from: a, to: b });
    push('Title', old.title, next.title);
    push('Value', formatMoney(old.currentValue, old.currency), formatMoney(next.currentValue, next.currency));
    push('Owners', this.ownersText(old.owners), this.ownersText(next.owners));
    push('Nominee', old.nominee ?? '', next.nominee ?? '');
    push('Acquisition', `${old.acquisitionType ?? ''} ${old.acquiredFrom ?? ''}`.trim(), `${next.acquisitionType ?? ''} ${next.acquiredFrom ?? ''}`.trim());
    push('Acquisition value', old.acquisitionValue != null ? formatMoney(old.acquisitionValue, old.currency) : '', next.acquisitionValue != null ? formatMoney(next.acquisitionValue, next.currency) : '');
    push('Notes', old.notes ?? '', next.notes ?? '');
    push('Tags', old.tags.join(', '), next.tags.join(', '));
    push('Links', old.links.join(', '), next.links.join(', '));
    push('Repayments', String(old.repayments?.length ?? 0), String(next.repayments?.length ?? 0));
    push('FD/RD items', String(old.subItems?.length ?? 0), String(next.subItems?.length ?? 0));
    push('Linked items', String(old.linkedAssetIds?.length ?? 0), String(next.linkedAssetIds?.length ?? 0));
    push('Documents not needed', (old.notApplicableDocs ?? []).join(', '), (next.notApplicableDocs ?? []).join(', '));
    for (const f of cat.fields) {
      const a = old.fields[f.key];
      const b = next.fields[f.key];
      if (String(a ?? '') === String(b ?? '')) continue;
      if (f.sensitive || f.type === 'last4') out.push({ field: f.label, from: a ? mask(String(a)) : '', to: b ? mask(String(b)) : '' });
      else
        out.push({
          field: f.label,
          from: fmtField(f.type, a),
          to: fmtField(f.type, b),
        });
    }
    return out;
  }

  ownersText(owners: Owner[]) {
    return owners.map((o) => `${this.memberName(o.memberId)} ${round2(o.percent)}%`).join(', ');
  }

  async deleteAsset(id: string): Promise<{ pendingApproval?: Approval }> {
    this.requireOpen();
    const a = this.asset(id);
    if (!a || a.deletedAt) throw new Error('Asset not found');
    if (!this.canEditAsset(a)) throw new AccessDenied('You can only delete your own assets');
    const th = this.household!.settings.secondAdminThreshold;
    if (th != null && this.valueInBase(a) >= th && this.needsSecondAdmin())
      return { pendingApproval: await this.requestApproval('delete_asset', id, a.title) };
    await this.doDeleteAsset(id);
    return {};
  }

  private async doDeleteAsset(id: string) {
    const me = this.requireOpen();
    const a = this.asset(id)!;
    const t = this.nowIso();
    // updatedAt moves too, so the deletion counts as the item's latest change when laptop and web copies are merged.
    const next = { ...a, deletedAt: t, deletedBy: me.id, updatedAt: t };
    await this.backend.upsert('assets', next as unknown as Row);
    this.assets = this.assets.map((x) => (x.id === id ? next : x));
    await this.log('delete', 'asset', id, a.title, ownerIds(a), [{ field: 'Value', from: formatMoney(a.currentValue, a.currency), to: '' }], a);
    this.changed();
  }

  async restoreAsset(id: string) {
    this.requireOpen();
    const a = this.asset(id);
    if (!a || !a.deletedAt) throw new Error('Nothing to restore');
    if (!this.canEditAsset(a)) throw new AccessDenied('You can only restore your own assets');
    if (a.owners.some((o) => this.member(o.memberId)?.deletedAt)) throw new Error('An owner was removed; restore needs reassignment by an admin');
    const next = { ...a, deletedAt: null, deletedBy: undefined, updatedAt: this.nowIso() };
    await this.backend.upsert('assets', next as unknown as Row);
    this.assets = this.assets.map((x) => (x.id === id ? next : x));
    await this.log('restore', 'asset', id, a.title, ownerIds(a), [], a);
    this.changed();
  }

  /** Items in the Recently Deleted bin (assets and documents), newest first. */
  bin() {
    const items: { type: 'asset' | 'document'; id: string; title: string; deletedAt: string; daysLeft: number }[] = [];
    const now = this.nowIso();
    for (const a of this.assets)
      if (a.deletedAt && this.canViewAsset(a)) items.push({ type: 'asset', id: a.id, title: a.title, deletedAt: a.deletedAt, daysLeft: BIN_RETENTION_DAYS - daysBetween(a.deletedAt, now) });
    for (const d of this.documents)
      if (d.deletedAt && this.canViewDocument(d)) items.push({ type: 'document', id: d.id, title: d.title, deletedAt: d.deletedAt, daysLeft: BIN_RETENTION_DAYS - daysBetween(d.deletedAt, now) });
    return items.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  /** Permanently removes bin items older than 30 days (runs on app open / daily cron). */
  async purgeBin() {
    if (this.requireOpen().role !== 'admin') return 0; // only admins hard-delete
    const now = this.nowIso();
    let n = 0;
    for (const d of [...this.documents]) {
      if (d.deletedAt && daysBetween(d.deletedAt, now) >= BIN_RETENTION_DAYS) {
        await this.backend.removeFile(d.storagePath);
        await this.backend.remove('documents', d.householdId, d.id);
        this.documents = this.documents.filter((x) => x.id !== d.id);
        n++;
      }
    }
    for (const a of [...this.assets]) {
      if (a.deletedAt && daysBetween(a.deletedAt, now) >= BIN_RETENTION_DAYS) {
        for (const d of this.documents.filter((x) => x.parentType === 'asset' && x.parentId === a.id)) {
          await this.backend.removeFile(d.storagePath);
          await this.backend.remove('documents', d.householdId, d.id);
          this.documents = this.documents.filter((x) => x.id !== d.id);
        }
        await this.backend.remove('assets', a.householdId, a.id);
        this.assets = this.assets.filter((x) => x.id !== a.id);
        n++;
      }
    }
    if (n) this.changed();
    return n;
  }

  // ======================= Values & net worth =======================

  valueInBase(a: Asset): number {
    const rates = this.household?.settings.fxRates ?? DEFAULT_SETTINGS.fxRates;
    const rate = a.currency === (this.household?.settings.baseCurrency ?? 'INR') ? 1 : rates[a.currency] ?? 1;
    return a.currentValue * rate;
  }

  /** A loan taken (debt): subtracted from net worth. */
  isLiability(a: Pick<Asset, 'categoryId'>): boolean {
    return !!this.category(a.categoryId)?.isLiabilityLike;
  }

  /** Value with its sign: debts count negative. */
  signedValue(a: Asset): number {
    return this.isLiability(a) ? -this.valueInBase(a) : this.valueInBase(a);
  }

  /**
   * Net worth = what is owned minus what is owed (loans taken). Joint items count once, split by ownership %.
   * Insurance "sum assured" is cover, so only its currentValue (e.g. surrender value) counts.
   */
  netWorth(memberIds?: string[]): number {
    return this.worth(memberIds).net;
  }

  /** Assets, debts and net worth for some members (all when omitted), joint items split by %. */
  worth(memberIds?: string[], assets: Asset[] = this.liveAssets(), valueOf: (a: Asset) => number = (a) => this.valueInBase(a)) {
    const filter = memberIds ? new Set(memberIds) : null;
    let gross = 0;
    let debts = 0;
    for (const a of assets) {
      const debt = this.isLiability(a);
      for (const o of a.owners) {
        if (filter && !filter.has(o.memberId)) continue;
        const v = (valueOf(a) * o.percent) / 100;
        if (debt) debts += v;
        else gross += v;
      }
    }
    return { gross: round2(gross), debts: round2(debts), net: round2(gross - debts) };
  }

  /** Loans taken that are secured against this asset (e.g. the home loan on a flat). */
  loansAgainst(assetId: string): Asset[] {
    return this.liveAssets().filter((l) => this.isLiability(l) && l.linkedAssetIds?.includes(assetId));
  }

  /**
   * Net worth month by month, rebuilt from every asset's value history (when it was added, each value
   * change, and when it was deleted), so the chart works from the first day without stored snapshots.
   */
  netWorthSeries(months = 12, memberIds?: string[]): { date: string; value: number; gross: number; debts: number }[] {
    return this.memo.get(this.memoStamp(), `series:${months}:${memberIds?.join(',') ?? '*'}`, () => this.netWorthSeriesNow(months, memberIds));
  }

  private netWorthSeriesNow(months: number, memberIds?: string[]): { date: string; value: number; gross: number; debts: number }[] {
    const now = this.now();
    const ids = memberIds ?? this.visibleMembers().map((m) => m.id);
    const out: { date: string; value: number; gross: number; debts: number }[] = [];
    for (let i = months - 1; i >= 0; i--) {
      // End of each month (today for the current month).
      const d = i === 0 ? now : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i + 1, 0, 23, 59, 59));
      const at = d.toISOString();
      const alive = this.assets.filter((a) => a.createdAt <= at && (!a.deletedAt || a.deletedAt > at));
      const valueAt = (a: Asset) => {
        let v = a.valueHistory[0]?.value ?? a.currentValue;
        for (const h of a.valueHistory) if (h.date <= at) v = h.value;
        const rates = this.household?.settings.fxRates ?? DEFAULT_SETTINGS.fxRates;
        return v * (a.currency === (this.household?.settings.baseCurrency ?? 'INR') ? 1 : rates[a.currency] ?? 1);
      };
      const w = this.worth(ids, alive, valueAt);
      out.push({ date: at.slice(0, 10), value: w.net, gross: w.gross, debts: w.debts });
    }
    return out;
  }

  /** Share of each kind of asset (property, gold, financial...) in what the family owns. */
  allocation(memberIds?: string[]) {
    const ids = new Set(memberIds ?? this.visibleMembers().map((m) => m.id));
    const sums = new Map<string, number>();
    for (const a of this.liveAssets()) {
      if (this.isLiability(a)) continue;
      const g = this.category(a.categoryId)?.group ?? 'other';
      const bucket = ALLOCATION_GROUPS.find((x) => x.groups.includes(g))?.id ?? 'other';
      const share = a.owners.filter((o) => ids.has(o.memberId)).reduce((s, o) => s + o.percent, 0);
      if (share) sums.set(bucket, (sums.get(bucket) ?? 0) + (this.valueInBase(a) * share) / 100);
    }
    const total = [...sums.values()].reduce((s, v) => s + v, 0);
    return ALLOCATION_GROUPS.map((g) => ({ id: g.id, label: g.label, value: round2(sums.get(g.id) ?? 0), percent: total ? Math.round(((sums.get(g.id) ?? 0) / total) * 1000) / 10 : 0 })).filter((x) => x.value > 0);
  }

  /** When the value was last set or confirmed, and how many days ago. */
  valueAsOf(a: Asset): { date: string; days: number } {
    const date = a.valueHistory.at(-1)?.date ?? a.updatedAt;
    return { date, days: Math.max(0, daysBetween(date.slice(0, 10), istDateString(this.now()))) };
  }

  /** Gain since it was bought (or received), when the acquisition value is known. */
  gain(a: Asset): { amount: number; percent: number; perYear?: number } | null {
    if (this.isLiability(a) || a.acquisitionValue == null || !(a.acquisitionValue > 0)) return null;
    const amount = round2(a.currentValue - a.acquisitionValue);
    const percent = Math.round((amount / a.acquisitionValue) * 1000) / 10;
    let perYear: number | undefined;
    if (a.acquisitionDate) {
      const years = daysBetween(a.acquisitionDate, istDateString(this.now())) / 365.25;
      if (years >= 1 && a.currentValue > 0) perYear = Math.round((Math.pow(a.currentValue / a.acquisitionValue, 1 / years) - 1) * 1000) / 10;
    }
    return { amount, percent, perYear };
  }

  /** "The value is still right": records today as the value date without changing it. */
  async confirmValue(id: string) {
    const a = this.asset(id);
    if (!a || a.deletedAt) throw new Error('Asset not found');
    if (!this.canEditAsset(a)) throw new AccessDenied('You can only edit your own assets');
    const next: Asset = { ...a, valueHistory: [...a.valueHistory, { date: this.nowIso(), value: a.currentValue }], updatedBy: this.me!.id, updatedAt: this.nowIso() };
    await this.backend.upsert('assets', next as unknown as Row);
    this.assets = this.assets.map((x) => (x.id === id ? next : x));
    this.changed();
    return next;
  }

  // ======================= Metal rates & automatic valuation =======================

  /**
   * Value from weight × purity × today's rate (gold, silver, platinum) or carats × rate (diamonds).
   * Returns null when the item has no weight or no rate has been set.
   */
  estimateValue(a: Asset, rates: MetalRates | undefined = this.household?.settings.metalRates): { value: number; basis: string } | null {
    if (!rates) return null;
    const f = a.fields;
    const isJewel = a.categoryId === 'jewelry' || a.categoryId === 'tpl_jewellery_stock';
    if (isJewel) {
      const grams = Number(f.weight ?? 0);
      const metal = String(f.metal ?? 'Gold');
      const purity = PURITY[String(f.purity ?? '')] ?? (metal === 'Silver' ? 0.925 : metal === 'Gold' ? 0.916 : 1);
      const rate = metal === 'Silver' ? rates.silver : metal === 'Platinum' ? rates.platinum : metal === 'Gold' ? rates.gold24 : undefined;
      if (!(grams > 0) || !rate) return null;
      return { value: Math.round(grams * purity * rate), basis: `${grams} g × ${String(f.purity ?? '')} (${Math.round(purity * 1000) / 10}%) × ${formatMoney(rate)}/g` };
    }
    if (a.categoryId === 'diamond') {
      const ct = Number(f.carat ?? 0);
      const rate = f.origin === 'Lab-grown' ? rates.labDiamondPerCarat : rates.diamondPerCarat;
      if (!(ct > 0) || !rate) return null;
      return { value: Math.round(ct * rate), basis: `${ct} ct × ${formatMoney(rate)}/ct` };
    }
    return null;
  }

  async setMetalRates(rates: MetalRates) {
    await this.updateSettings({ metalRates: { ...(this.household!.settings.metalRates ?? {}), ...rates, updatedAt: this.nowIso() } });
  }

  /** Re-values every jewellery / diamond item that has a weight, from today's rates. Returns how many changed. */
  async revalueFromRates(): Promise<number> {
    this.requireOpen();
    let n = 0;
    for (const a of this.visibleAssets()) {
      const est = this.estimateValue(a);
      if (!est || !this.canEditAsset(a) || Math.abs(est.value - this.valueInBase(a)) < 1) continue;
      await this.updateAsset(a.id, { currentValue: a.currency === this.household!.settings.baseCurrency ? est.value : round2(est.value / (this.household!.settings.fxRates[a.currency] ?? 1)) });
      n++;
    }
    return n;
  }

  /** Saves exchange rates fetched from a rates service (1 unit of each currency = x family currency). */
  async setLiveFxRates(rates: Record<string, number>, source: string) {
    const clean = Object.fromEntries(Object.entries(rates).filter(([, v]) => Number.isFinite(v) && v > 0));
    await this.updateSettings({ fxRates: { ...this.household!.settings.fxRates, ...clean, [this.household!.settings.baseCurrency]: 1 }, fxUpdatedAt: this.nowIso(), fxSource: source });
  }

  /** Consolidated view for the current user: joint assets counted once, split by %. */
  consolidated() {
    return this.memo.get(this.memoStamp(), 'consolidated', () => this.consolidatedNow());
  }

  private consolidatedNow() {
    const visible = this.visibleMembers();
    const ids = visible.map((m) => m.id);
    const byMember = visible.map((m) => ({ member: m, value: this.netWorth([m.id]) }));
    const byCategoryMap = new Map<string, number>();
    const idSet = new Set(ids);
    for (const a of this.liveAssets()) {
      if (this.isLiability(a)) continue;
      const share = a.owners.filter((o) => idSet.has(o.memberId)).reduce((s, o) => s + o.percent, 0);
      if (!share) continue;
      byCategoryMap.set(a.categoryId, (byCategoryMap.get(a.categoryId) ?? 0) + (this.valueInBase(a) * share) / 100);
    }
    const byCategory = [...byCategoryMap.entries()]
      .map(([categoryId, value]) => ({ category: this.category(categoryId)!, value: round2(value) }))
      .sort((a, b) => b.value - a.value);
    const assetCount = this.liveAssets().filter((a) => a.owners.some((o) => idSet.has(o.memberId))).length;
    const insuranceCover = this.liveAssets()
      .filter((a) => this.category(a.categoryId)?.group === INSURANCE_GROUP && a.owners.some((o) => idSet.has(o.memberId)))
      .reduce((s, a) => s + Number(a.fields.sumAssured ?? 0), 0);
    const w = this.worth(ids);
    const loans = this.liveAssets().filter((a) => this.isLiability(a) && a.owners.some((o) => idSet.has(o.memberId)));
    return { total: w.net, gross: w.gross, debts: w.debts, loans, byMember, byCategory: byCategory.filter((b) => b.value > 0), zeroValue: byCategory.filter((b) => b.value <= 0), assetCount, insuranceCover };
  }

  // ======================= Documents =======================

  documentsFor(parentType: DocParentType, parentId: string, includeDeleted = false) {
    return this.documents.filter((d) => d.parentType === parentType && d.parentId === parentId && (includeDeleted || !d.deletedAt));
  }

  private docOwners(d: Pick<VaultDocument, 'parentType' | 'parentId'>): string[] {
    if (d.parentType === 'asset') {
      const a = this.asset(d.parentId);
      return a ? ownerIds(a) : [];
    }
    if (d.parentType === 'identity') {
      const i = this.identities.find((x) => x.id === d.parentId);
      return i ? [i.memberId] : [];
    }
    return [d.parentId];
  }

  canViewDocument(d: Pick<VaultDocument, 'parentType' | 'parentId'>) {
    const visible = new Set(this.visibleMembers().map((m) => m.id));
    return this.docOwners(d).some((id) => visible.has(id));
  }

  private canEditDocParent(parentType: DocParentType, parentId: string) {
    const me = this.requireOpen();
    if (me.viewOnly) return false;
    if (me.role === 'admin') return true;
    const owners = this.docOwners({ parentType, parentId });
    return owners.length > 0 && this.canEditAsset({ owners: owners.map((memberId) => ({ memberId, percent: 0 })) });
  }

  private docParentTitle(parentType: DocParentType, parentId: string) {
    if (parentType === 'asset') return this.asset(parentId)?.title ?? 'Asset';
    if (parentType === 'identity') {
      const i = this.identities.find((x) => x.id === parentId);
      return i ? `${this.memberName(i.memberId)} – ${kindLabel(i.kind)}` : 'Identity';
    }
    return this.memberName(parentId);
  }

  async addDocument(input: DocumentInput): Promise<VaultDocument> {
    const me = this.requireOpen();
    if (!input.bytes?.length) throw new Error('The file is empty');
    if (input.bytes.length > MAX_FILE_BYTES) throw new Error('Files must be 25 MB or smaller');
    if (!this.canEditDocParent(input.parentType, input.parentId)) throw new AccessDenied('You cannot add documents here');
    if (input.parentType === 'asset' && !this.asset(input.parentId)) throw new Error('Asset not found');
    if (!input.title.trim()) throw new Error('Document title is required');
    const id = uid('doc');
    const storagePath = `${this.household!.id}/${id}`;
    if (input.locked && !this.household!.extraLock) throw new Error('Set up the extra-lock passphrase first (Settings > Security)');
    const keyId = input.locked ? this.household!.extraLock!.currentId : this.currentKeyId();
    const { nonce, ciphertext } = await encryptBytesAsync(this.keyFor(keyId), input.bytes);
    await this.backend.uploadFile(storagePath, ciphertext);
    const d: VaultDocument = {
      id,
      householdId: this.household!.id,
      parentType: input.parentType,
      parentId: input.parentId,
      docType: input.docType || 'Other',
      title: input.title.trim(),
      docNumber: input.docNumber,
      issueDate: input.issueDate,
      expiryDate: input.expiryDate,
      notes: input.notes,
      fileName: input.fileName,
      mimeType: input.mimeType,
      size: input.bytes.length,
      storagePath,
      nonce,
      ...(keyId !== 'k1' ? { keyId } : {}),
      ...(input.locked ? { locked: true } : {}),
      pages: input.pages,
      textIndex: input.text?.trim() ? this.sealText(input.text, keyId) : undefined,
      uploadedBy: me.id,
      uploadedAt: this.nowIso(),
      deletedAt: null,
    };
    await this.backend.upsert('documents', d as unknown as Row);
    this.documents.push(d);
    const parent = this.docParentTitle(d.parentType, d.parentId);
    await this.log('add', 'document', d.id, `${d.title} (${parent})`, this.docOwners(d), [{ field: 'Document type', from: '', to: d.docType }], this.parentAsset(d));
    this.changed();
    return d;
  }

  private sealText(text: string, keyId = this.currentKeyId()) {
    const { nonce, ciphertext } = encryptBytes(this.keyFor(keyId), utf8Encode(text.slice(0, 20000)));
    return { nonce, data: toBase64(ciphertext), ...(keyId !== 'k1' ? { keyId } : {}) };
  }

  private textCache = new Map<string, string>();
  /** The document's text read by OCR (decrypted on this device only). */
  documentText(d: VaultDocument): string {
    if (!d.textIndex || !this.key) return '';
    const k = `${d.id}:${d.textIndex.nonce}`;
    let t = this.textCache.get(k);
    if (t == null) {
      const id = d.textIndex.keyId ?? 'k1';
      // Text of a locked document stays unreadable (and unsearchable) until the extra lock is opened.
      if (id.startsWith('x') && !this.lockKeys.has(id)) return '';
      try {
        t = utf8Decode(decryptBytes(this.keyFor(id), d.textIndex.nonce, fromBase64(d.textIndex.data)));
      } catch {
        t = '';
      }
      this.textCache.set(k, t);
    }
    return t;
  }

  /** Saves the text read from a document so search can find words inside it. */
  async setDocumentText(id: string, text: string) {
    const d = this.documents.find((x) => x.id === id && !x.deletedAt);
    if (!d) throw new Error('Document not found');
    if (!this.canEditDocParent(d.parentType, d.parentId)) throw new AccessDenied('You cannot edit this document');
    const next = { ...d, textIndex: text.trim() ? this.sealText(text, d.keyId ?? 'k1') : undefined, updatedAt: this.nowIso() };
    await this.backend.upsert('documents', next as unknown as Row);
    this.documents = this.documents.map((x) => (x.id === id ? next : x));
    this.changed();
  }

  private parentAsset(d: VaultDocument) {
    return d.parentType === 'asset' ? this.asset(d.parentId) : undefined;
  }

  async updateDocumentMeta(id: string, patch: Partial<Pick<VaultDocument, 'title' | 'docType' | 'docNumber' | 'issueDate' | 'expiryDate' | 'notes'>>) {
    this.requireOpen();
    const d = this.documents.find((x) => x.id === id && !x.deletedAt);
    if (!d) throw new Error('Document not found');
    if (!this.canEditDocParent(d.parentType, d.parentId)) throw new AccessDenied('You cannot edit this document');
    const next = { ...d, ...patch, updatedAt: this.nowIso() };
    const changes = diffObjects(d as any, next as any, ['title', 'docType', 'docNumber', 'issueDate', 'expiryDate', 'notes'], { docNumber: true });
    if (!changes.length) return d;
    await this.backend.upsert('documents', next as unknown as Row);
    this.documents = this.documents.map((x) => (x.id === id ? next : x));
    await this.log('update', 'document', id, `${next.title} (${this.docParentTitle(d.parentType, d.parentId)})`, this.docOwners(d), changes, this.parentAsset(d));
    this.changed();
    return next;
  }

  /** Decrypts a document through a short-lived signed URL. Requires a signed-in household member. */
  async openDocument(id: string): Promise<{ doc: VaultDocument; bytes: Uint8Array }> {
    this.requireOpen();
    const d = this.documents.find((x) => x.id === id);
    if (!d) throw new Error('Document not found');
    if (!this.canViewDocument(d)) throw new AccessDenied('You do not have access to this document');
    const key = this.keyFor(d.keyId); // throws LockedError before anything is downloaded
    const url = await this.backend.createSignedUrl(d.storagePath, SIGNED_URL_TTL_S);
    const enc = await this.backend.downloadSigned(url);
    return { doc: d, bytes: await decryptBytesAsync(key, d.nonce, enc) };
  }

  async deleteDocument(id: string) {
    const me = this.requireOpen();
    const d = this.documents.find((x) => x.id === id && !x.deletedAt);
    if (!d) throw new Error('Document not found');
    if (!this.canEditDocParent(d.parentType, d.parentId)) throw new AccessDenied('You cannot delete this document');
    const t = this.nowIso();
    const next = { ...d, deletedAt: t, deletedBy: me.id, updatedAt: t };
    await this.backend.upsert('documents', next as unknown as Row);
    this.documents = this.documents.map((x) => (x.id === id ? next : x));
    await this.log('delete', 'document', id, `${d.title} (${this.docParentTitle(d.parentType, d.parentId)})`, this.docOwners(d), [{ field: 'Document type', from: d.docType, to: '' }], this.parentAsset(d));
    this.changed();
  }

  async restoreDocument(id: string) {
    this.requireOpen();
    const d = this.documents.find((x) => x.id === id && x.deletedAt);
    if (!d) throw new Error('Nothing to restore');
    if (!this.canEditDocParent(d.parentType, d.parentId)) throw new AccessDenied('You cannot restore this document');
    const next = { ...d, deletedAt: null, deletedBy: undefined, updatedAt: this.nowIso() };
    await this.backend.upsert('documents', next as unknown as Row);
    this.documents = this.documents.map((x) => (x.id === id ? next : x));
    await this.log('restore', 'document', id, d.title, this.docOwners(d), [], this.parentAsset(d));
    this.changed();
  }

  missingDocs(a: Asset): string[] {
    const cat = this.categoryFor(a);
    if (!cat) return [];
    const have = new Set(this.documentsFor('asset', a.id).map((d) => d.docType));
    const na = new Set(this.notNeededDocs(a));
    return cat.recommendedDocs.filter((t) => !have.has(t) && !na.has(t));
  }

  /** Documents not needed for this asset: marked by the family, plus the bill for inherited or gifted items. */
  notNeededDocs(a: Asset): string[] {
    const auto = a.acquisitionType === 'Inherited' || a.acquisitionType === 'Gifted' ? BILL_DOCS : [];
    return [...new Set([...(a.notApplicableDocs ?? []), ...auto])];
  }

  /** Marks one recommended document as not needed for an asset (or needed again). */
  async setDocNotNeeded(assetId: string, docType: string, notNeeded = true) {
    const a = this.asset(assetId);
    if (!a) throw new Error('Asset not found');
    const cur = new Set(a.notApplicableDocs ?? []);
    if (notNeeded) cur.add(docType);
    else cur.delete(docType);
    return this.updateAsset(assetId, { notApplicableDocs: [...cur] });
  }

  missingIdentityDocs(i: IdentityRecord): string[] {
    const have = new Set(this.documentsFor('identity', i.id).map((d) => d.docType));
    return (IDENTITY_RECOMMENDED[i.kind] ?? []).filter((t) => !have.has(t));
  }

  /** Document checklist across everything the user can see. */
  documentChecklist() {
    const rows: { kind: 'asset' | 'identity'; id: string; title: string; memberIds: string[]; have: number; missing: string[]; notNeeded: string[] }[] = [];
    for (const a of this.visibleAssets()) rows.push({ kind: 'asset', id: a.id, title: a.title, memberIds: ownerIds(a), have: this.documentsFor('asset', a.id).length, missing: this.missingDocs(a), notNeeded: this.notNeededDocs(a).filter((d) => this.categoryFor(a)?.recommendedDocs.includes(d)) });
    const vis = new Set(this.visibleMembers().map((m) => m.id));
    for (const i of this.identities.filter((x) => !x.deletedAt && vis.has(x.memberId)))
      rows.push({ kind: 'identity', id: i.id, title: `${this.memberName(i.memberId)} – ${kindLabel(i.kind)}`, memberIds: [i.memberId], have: this.documentsFor('identity', i.id).length, missing: this.missingIdentityDocs(i), notNeeded: [] });
    return rows;
  }

  /** Nominee readiness: an asset is "ready" when it has a nominee and all recommended documents. */
  nomineeReadiness(memberId?: string) {
    const rows = this.visibleAssets(memberId).filter((a) => !this.isLiability(a)).map((a) => {
      const missing = this.missingDocs(a);
      const checks = { nominee: !!a.nominee?.trim(), documents: missing.length === 0, value: a.currentValue > 0 };
      return { asset: a, checks, missing, ready: checks.nominee && checks.documents };
    });
    const ready = rows.filter((r) => r.ready).length;
    return { rows, ready, total: rows.length, percent: rows.length ? Math.round((ready / rows.length) * 100) : 100 };
  }

  // ======================= Identity (DL / passport) =======================

  identitiesFor(memberId: string) {
    return this.identities.filter((i) => i.memberId === memberId && !i.deletedAt);
  }

  async saveIdentity(memberId: string, kind: IdentityKind, data: Partial<Omit<IdentityRecord, 'id' | 'householdId' | 'memberId' | 'kind'>>) {
    const me = this.requireOpen();
    const m = this.member(memberId);
    if (!m || m.deletedAt) throw new Error('Member not found');
    const guardian = m.guardianIds?.includes(me.id);
    if (me.role !== 'admin' && me.id !== memberId && !guardian) throw new AccessDenied('You can only edit your own identity documents');
    const existing = this.identities.find((i) => i.memberId === memberId && i.kind === kind && !i.deletedAt);
    const t = this.nowIso();
    if (!existing) {
      if (!data.number?.trim()) throw new Error('Number is required');
      const rec: IdentityRecord = { id: uid('idn'), householdId: this.household!.id, memberId, kind, number: data.number.trim(), issuedBy: data.issuedBy, vehicleClasses: data.vehicleClasses, fileNumber: data.fileNumber, issueDate: data.issueDate, expiryDate: data.expiryDate, createdAt: t, updatedAt: t, deletedAt: null };
      await this.backend.upsert('identities', rec as unknown as Row);
      this.identities.push(rec);
      await this.log('add', 'identity', rec.id, `${m.name} – ${kindLabel(kind)}`, [memberId], [{ field: 'Number', from: '', to: mask(rec.number) }, { field: 'Expiry', from: '', to: formatDate(rec.expiryDate) }]);
      this.changed();
      return rec;
    }
    const next = { ...existing, ...data, updatedAt: t } as IdentityRecord;
    const changes = diffObjects(existing as any, next as any, ['number', 'issuedBy', 'vehicleClasses', 'fileNumber', 'issueDate', 'expiryDate'], { number: true, fileNumber: true });
    if (!changes.length) return existing;
    await this.backend.upsert('identities', next as unknown as Row);
    this.identities = this.identities.map((i) => (i.id === next.id ? next : i));
    await this.log('update', 'identity', next.id, `${m.name} – ${kindLabel(kind)}`, [memberId], changes);
    this.changed();
    return next;
  }

  async deleteIdentity(id: string) {
    const me = this.requireOpen();
    const rec = this.identities.find((i) => i.id === id && !i.deletedAt);
    if (!rec) throw new Error('Not found');
    const m = this.member(rec.memberId);
    if (me.role !== 'admin' && me.id !== rec.memberId && !m?.guardianIds?.includes(me.id)) throw new AccessDenied('Not allowed');
    const t = this.nowIso();
    const next = { ...rec, deletedAt: t, updatedAt: t };
    await this.backend.upsert('identities', next as unknown as Row);
    this.identities = this.identities.map((i) => (i.id === id ? next : i));
    await this.log('delete', 'identity', id, `${this.memberName(rec.memberId)} – ${kindLabel(rec.kind)}`, [rec.memberId], []);
    this.changed();
  }

  // ======================= Approvals (second admin) =======================

  private needsSecondAdmin() {
    return this.household!.settings.secondAdminThreshold != null && this.activeMembers.filter((m) => m.role === 'admin' && m.email).length >= 2;
  }

  private async requestApproval(kind: Approval['kind'], targetId: string, targetTitle: string) {
    const me = this.requireOpen();
    const ap: Approval = { id: uid('apr'), householdId: this.household!.id, kind, targetId, targetTitle, requestedBy: me.id, requestedAt: this.nowIso(), status: 'pending' };
    await this.backend.upsert('approvals', ap as unknown as Row);
    this.approvals.push(ap);
    const admins = this.activeMembers.filter((m) => m.role === 'admin' && m.id !== me.id && m.email).map((m) => m.email!);
    const what = kind === 'delete_asset' ? 'delete the asset' : 'remove the member';
    await this.queueEmail({
      kind: 'approval',
      to: admins,
      subject: `Approval needed: ${me.name} wants to ${what} "${targetTitle}"`,
      text: `${me.name} asked to ${what} "${targetTitle}". Open AssetsVault > Settings > Approvals to approve or reject.\n${this.appUrl}approvals`,
      html: `<p><b>${escapeHtml(me.name)}</b> asked to ${what} "<b>${escapeHtml(targetTitle)}</b>".</p><p><a href="${this.appUrl}approvals">Open approvals in AssetsVault</a></p>`,
    });
    this.changed();
    return ap;
  }

  pendingApprovals() {
    return this.approvals.filter((a) => a.status === 'pending');
  }

  async decideApproval(id: string, approve: boolean) {
    const me = this.requireAdmin();
    const ap = this.approvals.find((a) => a.id === id);
    if (!ap || ap.status !== 'pending') throw new Error('Approval not found');
    if (ap.requestedBy === me.id) throw new AccessDenied('A different admin must approve this');
    const next: Approval = { ...ap, status: approve ? 'approved' : 'rejected', decidedBy: me.id, decidedAt: this.nowIso() };
    await this.backend.upsert('approvals', next as unknown as Row);
    this.approvals = this.approvals.map((a) => (a.id === id ? next : a));
    if (approve) {
      if (ap.kind === 'delete_asset') await this.doDeleteAsset(ap.targetId);
      else await this.doDeleteMember(ap.targetId);
    }
    this.changed();
    return next;
  }

  // ======================= Activity log =======================

  private async log(action: Action, entityType: EntityType, entityId: string, entityTitle: string, memberIds: string[], changes: Change[], asset?: Asset) {
    const me = this.requireOpen();
    const e: ActivityEntry = {
      id: uid('act'),
      householdId: this.household!.id,
      at: this.nowIso(),
      actorId: me.id,
      action,
      entityType,
      entityId,
      entityTitle,
      categoryId: asset?.categoryId,
      memberIds,
      value: asset ? round2(this.valueInBase(asset)) : undefined,
      changes,
    };
    await this.backend.upsert('activity', e as unknown as Row);
    this.activity.unshift(e);
    this.enqueueNotification(e);
  }

  activityFor(memberId?: string) {
    const vis = new Set(this.visibleMembers().map((m) => m.id));
    return this.activity.filter((e) => (memberId ? e.memberIds.includes(memberId) : e.memberIds.length === 0 || e.memberIds.some((id) => vis.has(id))));
  }

  // ======================= Instant notifications =======================

  private enqueueNotification(e: ActivityEntry) {
    if (e.action === 'purge') return;
    const nowMs = this.now().getTime();
    const b = this.pending.get(e.actorId);
    if (b && nowMs - b.first < EMAIL_BATCH_WINDOW_MS) {
      b.entries.push(e);
      b.last = nowMs;
    } else {
      if (b) void this.flushBatch(b); // window full: send what we have
      this.pending.set(e.actorId, { actorId: e.actorId, first: nowMs, last: nowMs, entries: [e] });
    }
  }

  /** Called every few seconds by the app (and by the scheduler in production). */
  async tick() {
    const nowMs = this.now().getTime();
    for (const b of [...this.pending.values()]) {
      if (nowMs - b.last >= EMAIL_IDLE_MS || nowMs - b.first >= EMAIL_BATCH_WINDOW_MS) await this.flushBatch(b);
    }
    await this.retryFailedEmails();
    await this.runQuarterlyIfDue();
    await this.runDigests().catch(() => 0);
  }

  // ======================= Daily digest =======================

  /** Members who get one email a day with all additions and edits, instead of one email per change. */
  digestMembers(): Member[] {
    return this.activeMembers.filter((m) => m.email && m.notificationPrefs?.digest && m.notificationPrefs?.updates !== false);
  }

  /**
   * Sends each digest member one email covering the changes since their last digest (at most once a day).
   * Changes still waiting to be grouped are left for the next run. Deletions are always emailed straight away too.
   */
  async runDigests(): Promise<number> {
    if (!this.isOpen) return 0;
    const nowMs = this.now().getTime();
    let sent = 0;
    for (const m of this.digestMembers()) {
      const tag = `[digest:${m.id}]`;
      const last = this.emails.find((e) => e.kind === 'digest' && e.text.includes(tag));
      if (last && nowMs - Date.parse(last.createdAt) < 24 * 3600_000) continue;
      const since = last?.createdAt ?? m.updatedAt;
      const vis = new Set(this.activeMembers.map((x) => x.id));
      const entries = this.activity.filter((e) => (last ? e.at > since : e.at >= since) && e.action !== 'purge' && (e.memberIds.length === 0 || e.memberIds.some((id) => vis.has(id)))).reverse();
      if (!entries.length) continue;
      const lines = entries.map((e) => `• ${formatDateTime(e.at)} ${this.memberName(e.actorId)} ${verb(e.action)} ${entityLabel(e.entityType)} "${e.entityTitle}"` + e.changes.map((c) => `\n   ${c.field}: ${c.from || '—'} → ${c.to || '—'}`).join(''));
      // Their own bank, cash and loan balances that are over a month old, each with a one-tap update link.
      const stale = this.liveAssets()
        .filter((a) => REFRESH_CATEGORY_IDS.includes(a.categoryId) && a.owners.some((o) => o.memberId === m.id) && this.valueAsOf(a).days > 30)
        .slice(0, 10);
      const staleText = stale.length ? `\n\nBalances to update (over a month old):\n${stale.map((a) => `• ${a.title}: ${this.refreshLink(a.id)}`).join('\n')}` : '';
      const staleHtml = stale.length ? `<p><b>Balances to update</b> (over a month old):</p><ul>${stale.map((a) => `<li><a href="${escapeHtml(this.refreshLink(a.id))}">${escapeHtml(a.title)}</a></li>`).join('')}</ul>` : '';
      await this.queueEmail({
        kind: 'digest',
        to: [m.email!],
        subject: `${this.household!.name}: daily summary – ${entries.length} change${entries.length === 1 ? '' : 's'}`,
        text: `Changes in ${this.household!.name} since ${formatDateTime(since)}:\n\n${lines.join('\n')}${staleText}\n\nYou chose one email a day in your member settings.\n${this.appUrl}activity\n${tag}`,
        html: `<div style="font-family:Arial,sans-serif;font-size:15px"><h2 style="color:#0f5132">${escapeHtml(this.household!.name)} – daily summary</h2><ul>${entries.map((e) => `<li>${escapeHtml(formatDateTime(e.at))} <b>${escapeHtml(this.memberName(e.actorId))}</b> ${verb(e.action)} ${entityLabel(e.entityType)} “${escapeHtml(e.entityTitle)}”${e.changes.length ? `<br><small>${e.changes.map((c) => `${escapeHtml(c.field)}: ${escapeHtml(c.from || '—')} → ${escapeHtml(c.to || '—')}`).join('; ')}</small>` : ''}</li>`).join('')}</ul>${staleHtml}<p><a href="${this.appUrl}activity">Open the activity log</a></p><span style="display:none">${tag}</span></div>`,
      });
      sent++;
    }
    return sent;
  }

  /**
   * Alerts are durable: if the app was closed before a batch was emailed, the changes this user
   * made that no email has reported yet are queued again (the activity log is the source of truth).
   */
  resumePendingNotifications() {
    const me = this.me;
    if (!me) return 0;
    const reported = new Set(this.emails.flatMap((e) => e.activityIds ?? []));
    const queued = new Set([...this.pending.values()].flatMap((b) => b.entries.map((e) => e.id)));
    const missed = this.activity
      .filter((e) => e.actorId === me.id && e.action !== 'purge' && !reported.has(e.id) && !queued.has(e.id))
      .sort((a, b) => a.at.localeCompare(b.at));
    if (!missed.length) return 0;
    const existing = this.pending.get(me.id);
    const first = Date.parse(missed[0].at);
    const last = Date.parse(missed[missed.length - 1].at);
    if (existing) existing.entries.unshift(...missed);
    else this.pending.set(me.id, { actorId: me.id, first, last, entries: missed });
    return missed.length;
  }

  /** Sends all pending batches now (e.g. on sign-out or app backgrounding). */
  async flushAll() {
    for (const b of [...this.pending.values()]) await this.flushBatch(b);
  }

  get pendingNotificationCount() {
    return [...this.pending.values()].reduce((s, b) => s + b.entries.length, 0);
  }

  /** All members get emails; minors without an email go to their guardians (or admins). */
  recipients(kind: 'update' | 'delete' | 'quarterly'): string[] {
    const out = new Set<string>();
    const admins = this.activeMembers.filter((m) => m.role === 'admin');
    for (const m of this.activeMembers) {
      if (m.email) {
        if (kind === 'update' && m.notificationPrefs?.updates === false) continue;
        // Members who chose the daily digest get additions and edits once a day instead.
        if (kind === 'update' && m.notificationPrefs?.digest) continue;
        out.add(m.email);
      } else {
        const guardians = (m.guardianIds?.length ? m.guardianIds.map((id) => this.member(id)!).filter(Boolean) : admins).filter((g) => !g.deletedAt);
        guardians.forEach((g) => g.email && !(kind === 'update' && (g.notificationPrefs?.digest || g.notificationPrefs?.updates === false)) && out.add(g.email));
      }
    }
    return [...out];
  }

  private async flushBatch(b: PendingBatch) {
    if (this.pending.get(b.actorId) === b) this.pending.delete(b.actorId);
    if (!b.entries.length) return;
    const actor = this.memberName(b.actorId);
    const hasDelete = b.entries.some((e) => e.action === 'delete');
    const to = unique([...this.recipients(hasDelete ? 'delete' : 'update'), ...(hasDelete ? [] : [])]);
    const first = b.entries[0];
    const subject =
      b.entries.length === 1
        ? `${this.household!.name}: ${actor} ${verb(first.action)} ${entityLabel(first.entityType)} "${first.entityTitle}"`
        : `${this.household!.name}: ${actor} made ${b.entries.length} changes`;
    const lines: string[] = [];
    const rows: string[] = [];
    for (const e of b.entries) {
      const who = e.memberIds.map((id) => this.memberName(id)).join(', ') || '—';
      const cat = e.categoryId ? this.category(e.categoryId)?.label ?? '' : entityLabel(e.entityType);
      const link = this.deepLink(e);
      lines.push(`• ${verb(e.action).toUpperCase()} ${entityLabel(e.entityType)}: ${e.entityTitle}\n  Member: ${who} | Category: ${cat} | When: ${formatDateTime(e.at)}\n` + e.changes.map((c) => `  ${c.field}: ${c.from || '—'} → ${c.to || '—'}`).join('\n') + `\n  Open: ${link}`);
      rows.push(
        `<tr><td style="padding:8px;border-bottom:1px solid #eee"><b>${escapeHtml(verb(e.action))}</b> ${escapeHtml(entityLabel(e.entityType))}<br><b>${escapeHtml(e.entityTitle)}</b><br><small>${escapeHtml(who)} · ${escapeHtml(cat)} · ${escapeHtml(formatDateTime(e.at))}</small>` +
          (e.changes.length ? `<ul>${e.changes.map((c) => `<li>${escapeHtml(c.field)}: ${escapeHtml(c.from || '—')} → <b>${escapeHtml(c.to || '—')}</b></li>`).join('')}</ul>` : '') +
          `<a href="${escapeHtml(link)}">Open in app</a></td></tr>`,
      );
    }
    const text = `${actor} made ${b.entries.length} change(s) in ${this.household!.name}:\n\n${lines.join('\n\n')}\n\nFor your security this email never contains full account numbers, ID numbers or document images.`;
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px"><h2 style="color:#0f5132">${escapeHtml(this.household!.name)} – AssetsVault</h2><p><b>${escapeHtml(actor)}</b> made ${b.entries.length} change(s):</p><table style="border-collapse:collapse;width:100%">${rows.join('')}</table><p style="color:#666;font-size:12px">For your security this email never contains full account numbers, ID numbers or document images.</p></div>`;
    await this.queueEmail({ kind: 'instant', to, subject, text, html, activityIds: b.entries.map((e) => e.id) });
  }

  /** Opens the asset with a focused "new balance" card (plan section 12d). */
  refreshLink(assetId: string) {
    return `${this.appUrl}asset/${assetId}?refresh=1`;
  }

  deepLink(e: Pick<ActivityEntry, 'entityType' | 'entityId'>) {
    const d = e.entityType === 'document' ? this.documents.find((x) => x.id === e.entityId) : undefined;
    if (e.entityType === 'asset') return `${this.appUrl}asset/${e.entityId}`;
    if (d?.parentType === 'asset') return `${this.appUrl}asset/${d.parentId}`;
    if (e.entityType === 'identity') {
      const i = this.identities.find((x) => x.id === e.entityId);
      return `${this.appUrl}member/${i?.memberId ?? ''}`;
    }
    if (e.entityType === 'member') return `${this.appUrl}member/${e.entityId}`;
    return `${this.appUrl}activity`;
  }

  // ======================= Email outbox with retries =======================

  async queueEmail(msg: Pick<EmailMessage, 'kind' | 'to' | 'subject' | 'text' | 'html'> & { attachments?: EmailMessage['attachments']; activityIds?: string[] }) {
    const em: EmailMessage = {
      id: uid('eml'),
      householdId: this.household!.id,
      to: unique(msg.to),
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
      attachments: msg.attachments ?? [],
      kind: msg.kind,
      activityIds: msg.activityIds,
      status: 'queued',
      attempts: 0,
      createdAt: this.nowIso(),
    };
    this.emails.unshift(em);
    if (!em.to.length) {
      // Nobody to notify (e.g. a one-member household): record it so it is not retried.
      em.status = 'sent';
      em.lastError = 'No recipients';
      await this.backend.upsert('emails', em as unknown as Row);
      return em;
    }
    await this.deliver(em);
    return em;
  }

  private async deliver(em: EmailMessage) {
    em.attempts++;
    try {
      await this.mail.send({ to: em.to, subject: em.subject, text: em.text, html: em.html, attachments: em.attachments });
      em.status = 'sent';
      em.sentAt = this.nowIso();
      em.lastError = undefined;
      this.retryAt.delete(em.id);
    } catch (err: any) {
      em.lastError = String(err?.message ?? err);
      if (em.attempts > EMAIL_MAX_RETRIES) {
        em.status = 'failed';
        this.retryAt.delete(em.id);
      } else {
        em.status = 'queued';
        this.retryAt.set(em.id, this.now().getTime() + 30_000 * em.attempts);
      }
    }
    // Store without the bulky attachment to keep the outbox light.
    await this.backend.upsert('emails', { ...em, attachments: em.attachments.map((a) => ({ ...a, base64: '' })) } as unknown as Row);
    this.changed();
  }

  private async retryFailedEmails() {
    const nowMs = this.now().getTime();
    for (const em of this.emails) {
      if (em.status !== 'queued') continue;
      const at = this.retryAt.get(em.id) ?? 0;
      if (at <= nowMs) await this.deliver(em);
    }
  }

  failedEmails() {
    return this.emails.filter((e) => e.status === 'failed');
  }

  async resendEmail(id: string) {
    this.requireAdmin();
    const em = this.emails.find((e) => e.id === id);
    if (!em) throw new Error('Email not found');
    em.attempts = 0;
    em.status = 'queued';
    await this.deliver(em);
  }

  // ======================= Reminders =======================

  reminders(horizonDays = 180): Reminder[] {
    const today = istDateString(this.now());
    const out: Reminder[] = [];
    const push = (date: string | undefined, label: string, title: string, memberIds: string[], entityType: EntityType, entityId: string) => {
      if (!date) return;
      const days = daysBetween(today, date);
      if (days <= horizonDays && days >= -30) out.push({ id: `${entityId}:${label}`, date, daysLeft: days, label, title, memberIds, entityType, entityId });
    };
    for (const a of this.visibleAssets()) {
      const cat = this.category(a.categoryId);
      for (const f of cat?.fields ?? []) {
        // A policy whose maturity was already recorded (renewed / moved / closed) needs no reminder.
        if (f.key === 'maturityDate' && a.fields.maturityAction) continue;
        if (f.reminder) push(a.fields[f.key] as string, f.reminder, a.title, ownerIds(a), 'asset', a.id);
      }
      // Fixed / recurring deposits on a bank account: one reminder each on its maturity date (plan section 12e).
      for (const s of a.subItems ?? []) {
        if (!s.maturityDate) continue;
        const days = daysBetween(today, s.maturityDate);
        if (days <= horizonDays && days >= -30) out.push({ id: `${a.id}:${s.id}:maturity`, date: s.maturityDate, daysLeft: days, label: `${s.kind === 'RD' ? 'RD' : 'FD'} maturity`, title: `${a.title} – ${s.label}`, memberIds: ownerIds(a), entityType: 'asset', entityId: a.id });
      }
    }
    const vis = new Set(this.visibleMembers().map((m) => m.id));
    for (const i of this.identities.filter((x) => !x.deletedAt && vis.has(x.memberId)))
      push(i.expiryDate, `${kindLabel(i.kind)} expiry`, this.memberName(i.memberId), [i.memberId], 'identity', i.id);
    for (const d of this.documents.filter((x) => !x.deletedAt && x.expiryDate && this.canViewDocument(x)))
      push(d.expiryDate, 'Document expiry', `${d.title} (${this.docParentTitle(d.parentType, d.parentId)})`, this.docOwners(d), 'document', d.id);
    for (const c of this.household?.settings.customReminders ?? []) {
      if (c.memberIds.length && !c.memberIds.some((id) => vis.has(id))) continue;
      // Repeating reminders: the next occurrence that is not marked done.
      let date = c.date;
      for (let k = 0; k < 400 && c.repeat !== 'none'; k++) {
        const done = this.household?.settings.reminderState?.[`${c.id}@${date}`]?.doneAt;
        if (!done && daysBetween(today, date) >= -30) break;
        date = addMonths(date, c.repeat === 'monthly' ? 1 : 12);
      }
      const days = daysBetween(today, date);
      if (days <= horizonDays && days >= -30) out.push({ id: c.repeat === 'none' ? c.id : `${c.id}@${date}`, date, daysLeft: days, label: c.title, title: c.notes ?? '', memberIds: c.memberIds, entityType: 'custom', entityId: c.id, customId: c.id });
    }
    const state = this.household?.settings.reminderState ?? {};
    return out
      .filter((r) => !state[r.id]?.doneAt && !(state[r.id]?.snoozeUntil && state[r.id]!.snoozeUntil! > today))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  /** Reminders marked done (kept for the record). */
  doneReminders() {
    return Object.entries(this.household?.settings.reminderState ?? {}).filter(([, v]) => v.doneAt).map(([id, v]) => ({ id, doneAt: v.doneAt! }));
  }

  async addCustomReminder(input: { title: string; date: string; repeat?: CustomReminder['repeat']; memberIds?: string[]; notes?: string }) {
    const me = this.requireAdmin();
    if (!input.title.trim()) throw new Error('Give the reminder a name');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error('Choose a date');
    const r: CustomReminder = { id: uid('rem'), title: input.title.trim(), date: input.date, repeat: input.repeat ?? 'none', memberIds: input.memberIds ?? [], notes: input.notes?.trim() || undefined, createdBy: me.id };
    await this.updateSettings({ customReminders: [...(this.household!.settings.customReminders ?? []), r] });
    return r;
  }

  async deleteCustomReminder(id: string) {
    this.requireAdmin();
    await this.updateSettings({ customReminders: (this.household!.settings.customReminders ?? []).filter((r) => r.id !== id) });
  }

  /** Marks a reminder done (a repeating one moves on to its next date). */
  async markReminderDone(id: string, done = true) {
    this.requireAdmin();
    const st = { ...(this.household!.settings.reminderState ?? {}) };
    if (done) st[id] = { ...st[id], doneAt: this.nowIso() };
    else delete st[id];
    await this.updateSettings({ reminderState: st });
  }

  /** Hides a reminder for some days. */
  async snoozeReminder(id: string, days: number) {
    this.requireAdmin();
    const until = istDateString(new Date(this.now().getTime() + days * 86_400_000));
    await this.updateSettings({ reminderState: { ...(this.household!.settings.reminderState ?? {}), [id]: { snoozeUntil: until } } });
  }

  /**
   * Licence / passport expiry emails at 6, 3 and 1 month before expiry.
   * Idempotent: each threshold is emailed once (tracked in the email outbox).
   */
  async runExpiryReminders() {
    this.requireOpen();
    const today = istDateString(this.now());
    let sent = 0;
    for (const i of this.identities.filter((x) => !x.deletedAt && x.expiryDate)) {
      for (const months of [6, 3, 1]) {
        const trigger = addMonths(i.expiryDate!, -months);
        if (today < trigger || today > i.expiryDate!) continue;
        // Only the tightest threshold that applies today.
        const tighter = [3, 1].filter((x) => x < months).some((x) => today >= addMonths(i.expiryDate!, -x));
        if (tighter) continue;
        const tag = `[expiry:${i.id}:${months}m]`;
        if (this.emails.some((e) => e.kind === 'reminder' && e.text.includes(tag))) continue;
        const m = this.member(i.memberId)!;
        const to = unique([...(m.email ? [m.email] : (m.guardianIds ?? []).map((g) => this.member(g)?.email).filter(Boolean) as string[]), ...this.activeMembers.filter((x) => x.role === 'admin' && x.email).map((x) => x.email!)]);
        await this.queueEmail({
          kind: 'reminder',
          to,
          subject: `${m.name}'s ${kindLabel(i.kind)} expires on ${formatDate(i.expiryDate)} (${months} month${months > 1 ? 's' : ''} left)`,
          text: `${m.name}'s ${kindLabel(i.kind)} (${mask(i.number)}) expires on ${formatDate(i.expiryDate)}. Please plan the renewal.\n${this.appUrl}member/${m.id}\n${tag}`,
          html: `<p><b>${escapeHtml(m.name)}</b>'s ${kindLabel(i.kind)} (${escapeHtml(mask(i.number))}) expires on <b>${formatDate(i.expiryDate)}</b>. Please plan the renewal.</p><p><a href="${this.appUrl}member/${m.id}">Open in app</a></p><span style="display:none">${tag}</span>`,
        });
        sent++;
      }
    }
    // Documents with an expiry date (insurance papers, PUC, agreements...): one email a month before.
    for (const d of this.documents.filter((x) => !x.deletedAt && x.expiryDate)) {
      const trigger = addMonths(d.expiryDate!, -1);
      if (today < trigger || today > d.expiryDate!) continue;
      const tag = `[docexpiry:${d.id}:${d.expiryDate}]`;
      if (this.emails.some((e) => e.kind === 'reminder' && e.text.includes(tag))) continue;
      const what = `${d.title} (${this.docParentTitle(d.parentType, d.parentId)})`;
      await this.queueEmail({
        kind: 'reminder',
        to: this.recipients('delete'),
        subject: `${what} expires on ${formatDate(d.expiryDate)}`,
        text: `${what} expires on ${formatDate(d.expiryDate)}. Please plan the renewal and add the new copy.\n${this.appUrl}doc/${d.id}\n${tag}`,
        html: `<p><b>${escapeHtml(what)}</b> expires on <b>${formatDate(d.expiryDate)}</b>. Please plan the renewal and add the new copy.</p><p><a href="${this.appUrl}doc/${d.id}">Open in app</a></p><span style="display:none">${tag}</span>`,
      });
      sent++;
    }
    return sent;
  }

  // ======================= Search =======================

  search(q: string, opts: { categoryId?: string; memberId?: string; sort?: 'value' | 'title' | 'updated'; incomplete?: boolean; country?: AssetCountry } = {}) {
    const query = q.trim().toLowerCase();
    const assets = this.visibleAssets(opts.memberId).filter((a) => (!opts.categoryId || a.categoryId === opts.categoryId) && (!opts.country || assetCountry(a) === opts.country) && (!opts.incomplete || this.missingDocs(a).length > 0 || (!this.isLiability(a) && !a.nominee)));
    const matchAsset = (a: Asset) => {
      if (!query) return true;
      const cat = this.category(a.categoryId);
      const hay = [a.title, a.notes, a.nominee, a.tags.join(' '), cat?.label, ...a.owners.map((o) => this.memberName(o.memberId))];
      for (const f of cat?.fields ?? []) if (!f.sensitive && f.type !== 'last4') hay.push(String(a.fields[f.key] ?? ''));
      return hay.some((h) => h && h.toLowerCase().includes(query));
    };
    const assetHits = assets.filter(matchAsset);
    const docHits = this.documents.filter(
      (d) => !d.deletedAt && this.canViewDocument(d) && !!query && [d.title, d.docNumber, d.docType, d.fileName, d.notes, this.documentText(d)].some((h) => h && h.toLowerCase().includes(query)),
    );
    const memberHits = this.visibleMembers().filter((m) => !!query && [m.name, m.relation].some((h) => h.toLowerCase().includes(query)));
    const sort = opts.sort ?? 'updated';
    assetHits.sort((a, b) => (sort === 'value' ? this.valueInBase(b) - this.valueInBase(a) : sort === 'title' ? a.title.localeCompare(b.title) : b.updatedAt.localeCompare(a.updatedAt)));
    /** Where inside a document's text the words were found (a short snippet). */
    const snippet = (d: VaultDocument) => {
      const t = this.documentText(d);
      const i = t.toLowerCase().indexOf(query);
      return i < 0 ? '' : `…${t.slice(Math.max(0, i - 30), i + query.length + 40).replace(/\s+/g, ' ').trim()}…`;
    };
    return { assets: assetHits, documents: docHits, members: memberHits, snippet };
  }

  // ======================= Templates, bulk add and stock summary =======================

  /** Creates one of the ready-made categories (builders, landowners, jewellers), once. */
  async addTemplateCategory(templateId: string): Promise<CategoryDef> {
    const t = CATEGORY_TEMPLATES.find((x) => x.id === templateId);
    if (!t) throw new Error('Unknown template');
    const existing = this.customCategories.find((c) => c.id === t.id && !(c as any).deletedAt);
    if (existing) return existing;
    const old = this.customCategories.find((c) => c.id === t.id);
    if (old) {
      // Deleted earlier: bring it back.
      const back = { ...old, deletedAt: undefined } as CategoryDef & { householdId: string };
      await this.backend.upsert('categories', back as unknown as Row);
      this.customCategories = this.customCategories.map((c) => (c.id === t.id ? back : c));
      this.changed();
      return back;
    }
    return this.addCustomCategory({ id: t.id, label: t.label, icon: t.icon, fields: t.fields, docTypes: t.docTypes, recommendedDocs: t.recommendedDocs });
  }

  /**
   * Adds many similar units at once, e.g. "Site A, flats 101 to 120, unsold".
   * Numbers run from `from` to `to`; `{n}` in the title is replaced by each number.
   */
  async bulkAdd(base: AssetInput, opts: { from: number; to: number; titlePattern: string; unitField?: string }): Promise<Asset[]> {
    const count = opts.to - opts.from + 1;
    if (!Number.isInteger(opts.from) || !Number.isInteger(opts.to) || count < 1) throw new Error('Enter a number range, e.g. 101 to 120');
    if (count > 200) throw new Error('Add at most 200 at a time');
    if (!opts.titlePattern.includes('{n}')) throw new Error('Put {n} in the name where the number goes');
    const out: Asset[] = [];
    for (let n = opts.from; n <= opts.to; n++) {
      out.push(await this.addAsset({ ...base, title: opts.titlePattern.replace('{n}', String(n)), fields: { ...(base.fields ?? {}), ...(opts.unitField ? { [opts.unitField]: String(n) } : {}) } }));
    }
    return out;
  }

  /** "Site A: 12 of 40 flats unsold" for every category that has a status field (builders, landowners, jewellers). */
  stockSummary() {
    const rows: { categoryId: string; icon: string; label: string; group: string; unit: string; total: number; open: number; booked: number; sold: number; openValue: number }[] = [];
    for (const cat of this.categories) {
      const statusField = cat.fields.find((f) => f.key === 'status' && f.type === 'dropdown');
      if (!statusField) continue;
      const t = CATEGORY_TEMPLATES.find((x) => x.id === cat.id);
      const groupKey = t?.groupKey ?? cat.fields.find((f) => /site|layout|project|venture|counter/i.test(f.key + f.label))?.key;
      const list = this.visibleAssets().filter((a) => a.categoryId === cat.id);
      const groups = new Map<string, Asset[]>();
      for (const a of list) {
        const g = String((groupKey && a.fields[groupKey]) || cat.label);
        groups.set(g, [...(groups.get(g) ?? []), a]);
      }
      for (const [g, xs] of groups) {
        const st = (a: Asset) => String(a.fields.status ?? statusField.options?.[0] ?? '');
        const open = xs.filter((a) => OPEN_STATUSES.includes(st(a)) || !a.fields.status);
        rows.push({
          categoryId: cat.id, icon: cat.icon, label: cat.label, group: g, unit: t?.unit ?? 'items', total: xs.length, open: open.length,
          booked: xs.filter((a) => /booked|reserved/i.test(st(a))).length, sold: xs.filter((a) => /^sold$/i.test(st(a))).length,
          openValue: round2(open.reduce((s, a) => s + this.valueInBase(a), 0)),
        });
      }
    }
    return rows.sort((a, b) => a.label.localeCompare(b.label) || a.group.localeCompare(b.group));
  }

  // ======================= Devices (sign-in history) =======================

  /** Remembers this device for the signed-in member (shown in Settings > Security). Saved quietly, no email. */
  async recordDevice(deviceId: string, label: string) {
    const me = this.me;
    if (!me || !deviceId) return;
    const t = this.nowIso();
    const list = [...(me.devices ?? [])];
    const i = list.findIndex((d) => d.id === deviceId);
    if (i >= 0 && Date.parse(t) - Date.parse(list[i].lastAt) < 6 * 3600_000) return;
    const entry = i >= 0 ? { ...list[i], label, lastAt: t } : { id: deviceId, label, firstAt: t, lastAt: t };
    if (i >= 0) list.splice(i, 1);
    const next: Member = { ...me, devices: [entry, ...list].slice(0, 10) };
    await this.backend.upsert('members', next as unknown as Row);
    this.members = this.members.map((m) => (m.id === me.id ? next : m));
    this.me = next;
  }

  async forgetDevice(deviceId: string) {
    const me = this.requireOpen();
    const next: Member = { ...me, devices: (me.devices ?? []).filter((d) => d.id !== deviceId) };
    await this.backend.upsert('members', next as unknown as Row);
    this.members = this.members.map((m) => (m.id === me.id ? next : m));
    this.me = next;
    this.changed();
  }

  /** True when amounts should be hidden on this member's screens. */
  get hideValues() {
    return !!this.me?.hideValues;
  }

  // ======================= Quarterly (implemented in quarterly.ts) =======================
  runQuarterlyIfDue: () => Promise<QuarterlyReport | null> = async () => null;

  async saveReport(r: QuarterlyReport) {
    await this.backend.upsert('reports', { ...r } as unknown as Row);
    this.reports = [r, ...this.reports.filter((x) => x.id !== r.id)].sort((a, b) => b.quarter.localeCompare(a.quarter));
    this.changed();
  }

  async saveHouseholdSilently() {
    await this.backend.updateHousehold(this.household!);
  }

  // ======================= Import helpers (used by exports.ts) =======================

  async importRows(table: Table, rows: Row[]) {
    this.requireAdmin();
    await this.backend.upsertMany(table, rows.map((r) => ({ ...r, householdId: this.household!.id })));
  }

  decryptBlob(d: VaultDocument, enc: Uint8Array) {
    return decryptBytes(this.keyFor(d.keyId), d.nonce, enc);
  }

  /** Seals a restored file: behind the extra lock when it was locked and the lock is open here, else the family key. */
  encryptBlob(bytes: Uint8Array, opts: { locked?: boolean } = {}) {
    const x = this.household?.extraLock;
    const keyId = opts.locked && x && this.lockKeys.has(x.currentId) ? x.currentId : this.currentKeyId();
    return { ...encryptBytes(this.keyFor(keyId), bytes), keyId, locked: keyId.startsWith('x') };
  }
}

// ---------------- helpers ----------------

export function ownerIds(a: Pick<Asset, 'owners'>) {
  return a.owners.map((o) => o.memberId);
}

export function loanOutstanding(a: Pick<Asset, 'fields' | 'repayments'>) {
  const principal = Number(a.fields.principal ?? 0);
  const repaid = (a.repayments ?? []).reduce((s, r) => s + Number(r.amount || 0), 0);
  return round2(Math.max(0, principal - repaid));
}

/** Simple interest accrued to `asOf`, for display only. */
export function loanInterestAccrued(a: Pick<Asset, 'fields'>, asOf: string) {
  const p = Number(a.fields.principal ?? 0);
  const r = Number(a.fields.interestRate ?? 0);
  const d = a.fields.loanDate as string | undefined;
  if (!p || !r || !d) return 0;
  return round2((p * r * Math.max(0, daysBetween(d, asOf))) / 36500);
}

function unique<T>(xs: T[]) {
  return [...new Set(xs)];
}

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function verb(a: Action) {
  return { add: 'added', update: 'updated', delete: 'deleted', restore: 'restored', purge: 'purged', reassign: 'reassigned' }[a];
}

function entityLabel(t: EntityType) {
  return { asset: 'asset', document: 'document', identity: 'identity record', member: 'member', category: 'category', settings: 'settings' }[t];
}

export function kindLabel(k: IdentityKind) {
  return k === 'passport' ? 'Passport' : k === 'state_id' ? 'State ID' : 'Driving licence';
}

function fmtField(type: string, v: unknown) {
  if (v === undefined || v === null || v === '') return '';
  if (type === 'currency') return formatMoney(Number(v));
  if (type === 'date') return formatDate(String(v));
  if (type === 'boolean') return v ? 'Yes' : 'No';
  return String(v);
}

const LABELS: Record<string, string> = {
  name: 'Name', relation: 'Relation', role: 'Role', dob: 'Date of birth', email: 'Email', mobile: 'Mobile', pan: 'PAN', aadhaar: 'Aadhaar', ssnLast4: 'SSN (last 4)',
  title: 'Title', docType: 'Document type', docNumber: 'Document number', issueDate: 'Issue date', expiryDate: 'Expiry date', notes: 'Notes',
  number: 'Number', issuedBy: 'Issued by', vehicleClasses: 'Vehicle classes', fileNumber: 'File number',
};

function diffObjects(a: Record<string, any>, b: Record<string, any>, keys: string[], sensitive: Record<string, boolean>): Change[] {
  const out: Change[] = [];
  for (const k of keys) {
    const x = a[k] ?? '';
    const y = b[k] ?? '';
    if (String(x) === String(y)) continue;
    const f = (v: any) => (sensitive[k] ? (v ? mask(String(v)) : '') : /date|dob/i.test(k) ? formatDate(String(v)) : String(v));
    out.push({ field: LABELS[k] ?? k, from: f(x), to: f(y) });
  }
  return out;
}
