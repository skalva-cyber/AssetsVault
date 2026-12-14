// Region profiles: how amounts and dates look for a family (United States, India, or anywhere else).
// The family's region is kept with the household (set once at first sign-in, changeable by an admin).
// Any member can override how dates and numbers look on their own device (Settings > You).
// Region never changes what is stored: dates stay YYYY-MM-DD and amounts stay numbers.

export type RegionCode = 'US' | 'IN' | 'GLOBAL';
export type DateOrder = 'MDY' | 'DMY' | 'YMD';

export interface RegionProfile {
  code: RegionCode;
  label: string;
  flag: string;
  /** Family currency a new vault starts with (one of the app's 15 currencies). */
  currency: string;
  /** How dates are written: MM-DD-YYYY (US), DD-MM-YYYY (India) or YYYY-MM-DD (global). */
  dateOrder: DateOrder;
  dateFormat: string;
  /** Lakh/crore grouping (12,34,567) for rupee amounts, or groups of 3 (1,234,567). */
  grouping: 'lakh-crore' | 'standard';
  /** Time zone used for times in family emails and reports (screens use the device's own zone). */
  timeZone: string;
  /** Short name shown after a time in emails, when the zone has no common abbreviation. */
  zoneLabel?: string;
}

export const REGIONS: Record<RegionCode, RegionProfile> = {
  US: { code: 'US', label: 'United States', flag: '🇺🇸', currency: 'USD', dateOrder: 'MDY', dateFormat: 'MM-DD-YYYY', grouping: 'standard', timeZone: 'America/New_York' },
  IN: { code: 'IN', label: 'India', flag: '🇮🇳', currency: 'INR', dateOrder: 'DMY', dateFormat: 'DD-MM-YYYY', grouping: 'lakh-crore', timeZone: 'Asia/Kolkata', zoneLabel: 'IST' },
  GLOBAL: { code: 'GLOBAL', label: 'Global', flag: '🌐', currency: 'USD', dateOrder: 'YMD', dateFormat: 'YYYY-MM-DD', grouping: 'standard', timeZone: 'UTC', zoneLabel: 'UTC' },
};
export const REGION_CODES: RegionCode[] = ['US', 'IN', 'GLOBAL'];

export function isRegionCode(x: unknown): x is RegionCode {
  return x === 'US' || x === 'IN' || x === 'GLOBAL';
}

/** Time zones of the 50 states and DC (IANA names, including old aliases browsers may still report). */
export const US_TIMEZONES = new Set([
  'America/New_York', 'America/Detroit', 'America/Kentucky/Louisville', 'America/Kentucky/Monticello', 'America/Louisville',
  'America/Indiana/Indianapolis', 'America/Indianapolis', 'America/Indiana/Vincennes', 'America/Indiana/Winamac', 'America/Indiana/Marengo',
  'America/Indiana/Petersburg', 'America/Indiana/Vevay', 'America/Fort_Wayne', 'America/Chicago', 'America/Indiana/Tell_City', 'America/Indiana/Knox',
  'America/Knox_IN', 'America/Menominee', 'America/North_Dakota/Center', 'America/North_Dakota/New_Salem', 'America/North_Dakota/Beulah',
  'America/Denver', 'America/Boise', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'America/Juneau', 'America/Sitka',
  'America/Metlakatla', 'America/Yakutat', 'America/Nome', 'America/Adak', 'Pacific/Honolulu',
  'US/Eastern', 'US/Central', 'US/Mountain', 'US/Pacific', 'US/Alaska', 'US/Hawaii', 'US/Arizona', 'US/Michigan', 'US/East-Indiana', 'US/Indiana-Starke', 'US/Aleutian',
]);
export const INDIA_TIMEZONES = new Set(['Asia/Kolkata', 'Asia/Calcutta']);
/** Languages of India the app speaks; with no country part (e.g. "te") they point to India. */
const INDIAN_LANGS = new Set(['hi', 'te', 'ta', 'kn', 'ml', 'mr', 'bn', 'gu', 'pa', 'or', 'as', 'ur']);

export interface DetectInput {
  /** The device's time zone, e.g. Intl.DateTimeFormat().resolvedOptions().timeZone. */
  timeZone?: string;
  /** navigator.languages, most preferred first. */
  languages?: readonly string[];
  /** Two-letter country from the site's server (Vercel's x-vercel-ip-country header), when it could be asked. */
  country?: string | null;
}

/** What the device itself says (time zone first, then language). undefined when the device gives no clear answer. */
export function regionFromDevice(input: Pick<DetectInput, 'timeZone' | 'languages'>): { region: RegionCode; strong: boolean } | undefined {
  const tz = input.timeZone ?? '';
  if (INDIA_TIMEZONES.has(tz)) return { region: 'IN', strong: true };
  if (US_TIMEZONES.has(tz)) return { region: 'US', strong: true };
  for (const raw of input.languages ?? []) {
    const [lang, country] = raw.replace('_', '-').split('-').map((p) => p.toLowerCase());
    if (country === 'in' || (!country && INDIAN_LANGS.has(lang))) return { region: 'IN', strong: false };
    // en-US is the default language of most browsers worldwide, so it is a weak sign on its own.
    if (country === 'us') return { region: 'US', strong: false };
  }
  return undefined;
}

export function regionFromCountry(country?: string | null): RegionCode | undefined {
  const c = (country ?? '').trim().toUpperCase();
  if (c === 'US' || c === 'PR' || c === 'GU' || c === 'VI' || c === 'AS' || c === 'MP') return 'US';
  if (c === 'IN') return 'IN';
  if (/^[A-Z]{2}$/.test(c)) return 'GLOBAL';
  return undefined;
}

/**
 * Picks a region for a new family vault. Order: a US or Indian time zone on the device, an Indian language,
 * then the country the site's server sees, then an en-US style language, otherwise Global.
 * The person can change it before the vault is created and any time later in Settings.
 */
export function detectRegion(input: DetectInput): { region: RegionCode; source: 'timezone' | 'language' | 'country' | 'default' } {
  const dev = regionFromDevice(input);
  if (dev?.strong) return { region: dev.region, source: 'timezone' };
  if (dev?.region === 'IN') return { region: 'IN', source: 'language' };
  const byCountry = regionFromCountry(input.country);
  if (byCountry) return { region: byCountry, source: 'country' };
  if (dev) return { region: dev.region, source: 'language' };
  return { region: 'GLOBAL', source: 'default' };
}

/** The device's time zone and languages (empty when the platform can't tell). */
export function deviceSignals(): Pick<DetectInput, 'timeZone' | 'languages'> {
  let timeZone: string | undefined;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timeZone = undefined;
  }
  const nav = (globalThis as any).navigator;
  const languages: string[] = nav?.languages?.length ? [...nav.languages] : nav?.language ? [nav.language] : [];
  return { timeZone, languages };
}

/** A family vault made before regions existed: rupee families are India, the rest Global. */
export function inferRegion(settings: { region?: RegionCode; baseCurrency?: string } | undefined): RegionCode {
  if (settings?.region && isRegionCode(settings.region)) return settings.region;
  return settings?.baseCurrency === 'INR' || !settings?.baseCurrency ? 'IN' : settings.baseCurrency === 'USD' ? 'US' : 'GLOBAL';
}

// ---------------------------------------------------------------- the region in use

let householdRegion: () => RegionCode | undefined = () => undefined;
let deviceOverride: RegionCode | undefined;

/** The vault service registers where the family's region lives (like the family currency). */
export function useRegionFrom(fn: () => RegionCode | undefined) {
  householdRegion = fn;
}
/** This device's own choice for dates and numbers (Settings > You). undefined = follow the family. */
export function setRegionOverride(r: RegionCode | undefined) {
  deviceOverride = r;
}
export function regionOverride(): RegionCode | undefined {
  return deviceOverride;
}
/** Region that decides how dates and numbers look right now. */
export function currentRegion(): RegionCode {
  return deviceOverride ?? householdRegion() ?? 'IN';
}
export function currentProfile(): RegionProfile {
  return REGIONS[currentRegion()];
}
/** The family's own region (ignores this device's override); used for emails sent to everyone. */
export function familyRegion(): RegionCode {
  return householdRegion() ?? 'IN';
}

/** Country an asset belongs to, for families with assets in more than one country (from its currency). */
export type AssetCountry = 'US' | 'IN' | 'OTHER';
export function assetCountry(a: { currency?: string; fields?: Record<string, unknown> }): AssetCountry {
  const c = String(a.fields?.country ?? '').trim().toUpperCase();
  if (c === 'US' || c === 'USA' || c === 'UNITED STATES') return 'US';
  if (c === 'IN' || c === 'INDIA') return 'IN';
  if (a.currency === 'USD') return 'US';
  if (a.currency === 'INR') return 'IN';
  return 'OTHER';
}

// ---------------------------------------------------------------- US identity

/** Only the last 4 digits of a Social Security number are ever kept. Returns the 4 digits, or throws. */
export function cleanSsnLast4(input?: string | null): string | undefined {
  const raw = String(input ?? '').trim();
  if (!raw) return undefined;
  const digits = raw.replace(/\D/g, '');
  if (digits.length > 4 || /[^\d\s•*xX-]/.test(raw)) throw new Error('Enter only the last 4 digits of the SSN. AssetsVault never stores a full Social Security number.');
  if (!/^\d{4}$/.test(digits)) throw new Error('SSN last 4 must be exactly 4 digits');
  return digits;
}

export function maskSsn(last4?: string): string {
  return last4 ? `•••-••-${last4}` : '';
}

/** US states, DC and territories, for the issuing state of a state ID or driver's license. */
export const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS',
  'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV',
  'WI', 'WY', 'PR', 'GU', 'VI', 'AS', 'MP',
];
