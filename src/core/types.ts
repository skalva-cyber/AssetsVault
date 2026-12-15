// Core domain types for AssetsVault (Personal Finance Manager).
// Tracking only: no trading, payments or money movement. No medical data.

export type ID = string;
export type ISODate = string; // YYYY-MM-DD or full ISO timestamp

export type Role = 'admin' | 'adult' | 'minor';

export interface Household {
  id: ID;
  name: string;
  createdAt: ISODate;
  /** Household data key wrapped with the family passphrase (server only ever sees this). */
  wrappedKey: string;
  keySalt: string;
  /** Set when the family chose simple sign-in (email code only, no family passphrase): the app keeps
   *  the secret that unlocks the document key with the household, protected by Row Level Security. */
  autoKey?: string;
  /**
   * Newer document keys, wrapped with the same secret as wrappedKey (autoKey or family passphrase). The key in
   * wrappedKey is "k1". A new key is made whenever an adult member is removed, and new files use `currentKeyId`,
   * so a removed member cannot read files added after they left. Older files keep the key they were sealed with.
   */
  keyRing?: { id: string; wrapped: string }[];
  currentKeyId?: string;
  /**
   * Extra lock: documents sealed with a key that only the extra-lock passphrase unwraps. The passphrase is never
   * stored or sent anywhere; the server only holds these wrapped keys. Changing the passphrase adds a new key.
   */
  extraLock?: { salt: string; ring: { id: string; wrapped: string }[]; currentId: string; setBy: ID; setAt: ISODate };
  settings: HouseholdSettings;
}

export interface HouseholdSettings {
  baseCurrency: string; // 'INR'
  /** United States, India or Global: how dates and numbers look, and which ID fields are offered (see core/region.ts). */
  region?: import('./region').RegionCode;
  /** How the region was chosen when the vault was made (device time zone, language, server country, or by hand). */
  regionSource?: 'timezone' | 'language' | 'country' | 'default' | 'manual';
  fxRates: Record<string, number>; // 1 unit of currency = x baseCurrency
  /** Deleting an asset above this value (base currency) or any member needs a second admin. null = off */
  secondAdminThreshold: number | null;
  language: import('../lib/i18n').Lang;
  theme: 'system' | 'light' | 'dark';
  lastQuarterlyRun?: string; // e.g. "2026-Q3"
  netWorthSnapshots: { quarter: string; value: number }[];
  /** Statement agent state: settings, proposals and hashes of emails already read (see core/statements.ts). */
  statementAgent?: import('./statements').StatementAgentState;
  /** Simple mode: bigger text and buttons, fewer choices (a display preference, like theme and language). */
  simple?: boolean;
  /** Guided first-time setup: the kinds of assets this family said it has, and whether setup was finished. */
  setup?: { done: boolean; types: string[]; profile?: string };
  /** Backup reminder: how often (days) and when the last backup file was made. */
  backup?: { everyDays: number; lastAt?: string };
  /** Nominee hand-over pack and inactivity check (see core/handover.ts). */
  handover?: import('./handover').HandoverSettings;
  /** Today's metal and diamond rates (family currency) used to value jewellery by weight. */
  metalRates?: MetalRates;
  /** When the exchange rates were last fetched automatically, and from where. */
  fxUpdatedAt?: string;
  fxSource?: string;
  /** Reminders the family added by hand (property tax, FD maturity, SIP review...). */
  customReminders?: CustomReminder[];
  /** Done / snoozed state of reminders, by reminder id. */
  reminderState?: Record<string, { doneAt?: string; snoozeUntil?: string }>;
  /** Secure share links made for one asset or document (only the encrypted copy is uploaded). */
  shares?: ShareLink[];
  /** Nudges the family dismissed, e.g. "Gold:7135" for a gold-rate spike banner (see core/rates.ts). */
  nudges?: { dismissed?: string[] };
  /** Local part of the family's statement-forwarding address, e.g. "kumar-7k2q" (see core/inbound.ts). */
  inboundAlias?: string;
}

export interface MetalRates {
  /** Price of 1 gram of 24K (pure) gold. */
  gold24?: number;
  /** Price of 1 gram of pure silver. */
  silver?: number;
  /** Price of 1 gram of platinum. */
  platinum?: number;
  /** Price of 1 carat of natural diamond (an average; certificates vary a lot). */
  diamondPerCarat?: number;
  /** Price of 1 carat of lab-grown diamond. */
  labDiamondPerCarat?: number;
  updatedAt?: string;
  source?: string;
}

export interface CustomReminder {
  id: string;
  title: string;
  date: ISODate;
  repeat: 'none' | 'monthly' | 'yearly';
  memberIds: ID[];
  notes?: string;
  createdBy: ID;
}

export interface ShareLink {
  id: string;
  title: string;
  kind: 'asset' | 'document';
  targetId: ID;
  storagePath: string;
  expiresAt: string;
  createdBy: ID;
  createdAt: string;
  revokedAt?: string;
}

export interface Member {
  id: ID;
  householdId: ID;
  name: string;
  relation: string; // Husband, Wife, Son, Daughter, Father...
  role: Role;
  dob?: ISODate;
  email?: string;
  mobile?: string;
  photoDocId?: ID;
  pan?: string; // stored, always masked on screen
  aadhaar?: string;
  /** US: only the LAST 4 digits of the Social Security number. A full SSN is never accepted or stored. */
  ssnLast4?: string;
  /** For minors without email: which members receive their notifications (defaults to admins). */
  guardianIds?: ID[];
  /** For adults: which other members' assets they may view (granted by admin). */
  canViewMemberIds?: ID[];
  notificationPrefs: { updates: boolean; digest?: boolean }; // delete alerts and quarterly summary cannot be turned off
  /** Can look but not add, edit or delete anything (set by an admin). */
  viewOnly?: boolean;
  /** Amounts are hidden on this member's screens (e.g. young adults). */
  hideValues?: boolean;
  /** Devices this member signed in on (most recent first, at most 10). */
  devices?: { id: string; label: string; firstAt: ISODate; lastAt: ISODate }[];
  createdAt: ISODate;
  updatedAt: ISODate;
  deletedAt?: ISODate | null;
}

export type FieldType =
  | 'text'
  | 'multiline'
  | 'number'
  | 'currency'
  | 'percent'
  | 'date'
  | 'phone'
  | 'email'
  | 'link'
  | 'dropdown'
  | 'boolean'
  | 'file'
  | 'last4';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  required?: boolean;
  sensitive?: boolean; // masked in lists and emails
  placeholder?: string;
  /** Field whose date drives a reminder */
  reminder?: string;
  /** Shown only for assets in this country (US or India); other countries' fields still show when they hold a value. */
  region?: 'US' | 'IN';
  /** Wording for US assets (e.g. "ZIP code" for "PIN code"). */
  labelUS?: string;
  /** Validation for US identifiers: ABA routing number checksum, VIN check digit. */
  check?: 'aba' | 'vin';
}

export interface CategoryDef {
  id: string;
  label: string;
  icon: string; // emoji, keeps it dependency free and elderly-friendly
  group: 'property' | 'financial' | 'loans' | 'valuables' | 'other' | 'insurance' | 'liabilities' | 'custom';
  fields: FieldDef[];
  docTypes: string[];
  /** Doc types that should be present; drives the "missing documents" indicator. */
  recommendedDocs: string[];
  /** Documents to look for on US assets (default: recommendedDocs without India-only papers). */
  recommendedDocsUS?: string[];
  /** Name of the category for US families (e.g. "Brokerage & Retirement Accounts"). */
  labelUS?: string;
  /** A debt (loan taken): its value is subtracted from net worth. */
  isLiabilityLike?: boolean;
  custom?: boolean;
  householdId?: ID;
}

export interface Owner {
  memberId: ID;
  percent: number;
}

export type AcquisitionType = 'Purchased' | 'Inherited' | 'Gifted';

export interface Repayment {
  id: ID;
  date: ISODate;
  amount: number;
  note?: string;
}

export interface Asset {
  id: ID;
  householdId: ID;
  categoryId: string;
  title: string;
  owners: Owner[];
  currentValue: number;
  currency: string;
  acquisitionValue?: number;
  acquisitionDate?: ISODate;
  acquisitionType?: AcquisitionType;
  acquiredFrom?: string;
  nominee?: string;
  notes?: string;
  tags: string[];
  links: string[];
  fields: Record<string, string | number | boolean | undefined>;
  repayments?: Repayment[];
  subItems?: { id: ID; label: string; kind: string; amount: number; maturityDate?: ISODate }[];
  linkedAssetIds?: ID[]; // locker contents; for a loan taken: the asset(s) it is secured against
  /** Document types the family marked "not needed" for this asset (e.g. no bill for inherited jewellery). */
  notApplicableDocs?: string[];
  valueHistory: { date: ISODate; value: number }[];
  createdBy: ID;
  createdAt: ISODate;
  updatedBy: ID;
  updatedAt: ISODate;
  deletedAt?: ISODate | null;
  deletedBy?: ID;
}

export type DocParentType = 'asset' | 'identity' | 'member';

export interface VaultDocument {
  id: ID;
  householdId: ID;
  parentType: DocParentType;
  parentId: ID;
  docType: string;
  title: string;
  docNumber?: string;
  issueDate?: ISODate;
  expiryDate?: ISODate;
  notes?: string;
  fileName: string;
  mimeType: string;
  size: number;
  /** Storage path of the ENCRYPTED blob: <householdId>/<docId> */
  storagePath: string;
  nonce: string; // base64 AES-GCM nonce
  pages?: number;
  /** Text read from the document (OCR), encrypted with the household key, so it can be searched. */
  textIndex?: { nonce: string; data: string; keyId?: string };
  uploadedBy: ID;
  uploadedAt: ISODate;
  /** Key the file was sealed with: absent = "k1" (the first family key); "x…" = an extra-lock key. */
  keyId?: string;
  /** Set when the file is behind the extra-lock passphrase. */
  locked?: boolean;
  /** Last change to the record (details, read text, delete or restore); used when laptop and web copies are merged. */
  updatedAt?: ISODate;
  deletedAt?: ISODate | null;
  deletedBy?: ID;
}

/** state_id: a US state ID card (non-driver ID); a US driver's license is a driving_licence with the state in issuedBy. */
export type IdentityKind = 'driving_licence' | 'passport' | 'state_id';

export interface IdentityRecord {
  id: ID;
  householdId: ID;
  memberId: ID;
  kind: IdentityKind;
  number: string; // masked on screen and never emailed
  issuedBy?: string; // state/RTO or place of issue; for a US state ID or license, the issuing state
  vehicleClasses?: string;
  fileNumber?: string;
  issueDate?: ISODate;
  expiryDate?: ISODate;
  createdAt: ISODate;
  updatedAt: ISODate;
  deletedAt?: ISODate | null;
}

export type EntityType = 'asset' | 'document' | 'identity' | 'member' | 'category' | 'settings';
export type Action = 'add' | 'update' | 'delete' | 'restore' | 'purge' | 'reassign';

export interface Change {
  field: string;
  from: string;
  to: string;
}

export interface ActivityEntry {
  id: ID;
  householdId: ID;
  at: ISODate;
  actorId: ID;
  action: Action;
  entityType: EntityType;
  entityId: ID;
  entityTitle: string;
  categoryId?: string;
  memberIds: ID[]; // members the change concerns (owners)
  value?: number; // base-currency value at the time
  changes: Change[];
}

export type EmailStatus = 'queued' | 'sent' | 'failed';

export interface EmailAttachment {
  filename: string;
  contentType: string;
  base64: string;
}

export interface EmailMessage {
  id: ID;
  householdId: ID;
  to: string[];
  subject: string;
  text: string;
  html: string;
  attachments: EmailAttachment[];
  kind: 'instant' | 'quarterly' | 'reminder' | 'otp' | 'approval' | 'digest';
  /** Activity entries this email reports (instant emails); used to resume unsent alerts after a restart. */
  activityIds?: ID[];
  status: EmailStatus;
  attempts: number;
  lastError?: string;
  createdAt: ISODate;
  sentAt?: ISODate;
}

export interface QuarterlyReport {
  id: ID;
  householdId: ID;
  quarter: string; // 2026-Q3
  periodStart: ISODate;
  periodEnd: ISODate;
  generatedAt: ISODate;
  netWorth: number;
  previousNetWorth: number | null;
  added: ActivityEntry[];
  deleted: ActivityEntry[];
  pdfBase64: string;
  emailId?: ID;
  /** True when the quarter had no additions or deletions, so no email was sent. */
  emailSkipped?: boolean;
}

export interface Approval {
  id: ID;
  householdId: ID;
  kind: 'delete_asset' | 'delete_member';
  targetId: ID;
  targetTitle: string;
  requestedBy: ID;
  requestedAt: ISODate;
  status: 'pending' | 'approved' | 'rejected';
  decidedBy?: ID;
  decidedAt?: ISODate;
}

export interface Session {
  userEmail: string;
  householdId: ID;
  memberId: ID;
  token: string;
  expiresAt: number;
}
