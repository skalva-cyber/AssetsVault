// Small, dependency-free helpers that work in Node, browsers and Hermes.
import { DateOrder, REGIONS, RegionCode, currentProfile, familyRegion } from './region';

let randomSource: (n: number) => Uint8Array = (n) => {
  const out = new Uint8Array(n);
  const c: any = (globalThis as any).crypto;
  if (!c?.getRandomValues) throw new Error('No secure random source available');
  c.getRandomValues(out);
  return out;
};

export function setRandomSource(fn: (n: number) => Uint8Array) {
  randomSource = fn;
}

export function randomBytes(n: number): Uint8Array {
  return randomSource(n);
}

export function uid(prefix = ''): string {
  const b = randomBytes(12);
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return prefix ? `${prefix}_${s}` : s;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rem = bytes.length - i;
  if (rem === 1) {
    const n = bytes[i] << 16;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + '==';
  } else if (rem === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + '=';
  }
  return out;
}

const B64_LOOKUP: Record<string, number> = {};
for (let i = 0; i < B64.length; i++) B64_LOOKUP[B64[i]] = i;
B64_LOOKUP['-'] = 62;
B64_LOOKUP['_'] = 63;

export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/\-_]/g, '');
  const len = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(len);
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_LOOKUP[clean[i]] ?? 0;
    const b = B64_LOOKUP[clean[i + 1]] ?? 0;
    const c = B64_LOOKUP[clean[i + 2]];
    const d = B64_LOOKUP[clean[i + 3]];
    const n = (a << 18) | (b << 12) | ((c ?? 0) << 6) | (d ?? 0);
    if (o < len) out[o++] = (n >> 16) & 255;
    if (c !== undefined && o < len) out[o++] = (n >> 8) & 255;
    if (d !== undefined && o < len) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

export function utf8Encode(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(out);
}

export function utf8Decode(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; ) {
    const c = b[i++];
    let cp: number;
    if (c < 0x80) cp = c;
    else if (c < 0xe0) cp = ((c & 31) << 6) | (b[i++] & 63);
    else if (c < 0xf0) cp = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else cp = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    s += String.fromCodePoint(cp);
  }
  return s;
}

/** Indian digit grouping: 12,34,56,789 */
/** Currencies a family can keep its vault in (and that single assets can be held in). */
export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'CAD', 'AUD', 'JPY', 'CNY', 'SAR', 'CHF', 'ZAR', 'NZD', 'MYR'];
const SYMBOLS: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'AED ', SGD: 'S$', CAD: 'C$', AUD: 'A$', JPY: '¥', CNY: 'CN¥', SAR: 'SAR ', CHF: 'CHF ', ZAR: 'R ', NZD: 'NZ$', MYR: 'RM ' };
const ASCII: Record<string, string> = { INR: 'Rs. ', USD: '$', EUR: 'EUR ', GBP: 'GBP ', JPY: 'JPY ', CNY: 'CNY ' };

let baseCurrency: () => string = () => 'INR';
/** The vault service registers where the family's currency lives; amounts without a currency are shown in it. */
export function useBaseCurrencyFrom(fn: () => string | undefined) {
  baseCurrency = () => fn() ?? 'INR';
}
export function currentBaseCurrency(): string {
  return baseCurrency();
}
export function currencySymbol(currency = baseCurrency()): string {
  return (SYMBOLS[currency] ?? currency + ' ').trim();
}

function grouped(v: number, currency: string): string {
  const s = String(v);
  // Lakh/crore grouping only for rupees, and only when the region uses it (an India family, or no region yet).
  if (currency !== 'INR' || currentProfile().grouping !== 'lakh-crore') return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (s.length <= 3) return s;
  // Indian grouping: 12,34,567
  return `${s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${s.slice(-3)}`;
}

export function formatMoney(value: number, currency = baseCurrency()): string {
  const neg = value < 0;
  return `${neg ? '-' : ''}${SYMBOLS[currency] ?? currency + ' '}${grouped(Math.round(Math.abs(value)), currency)}`;
}

/** Same as formatMoney but with an ASCII currency code; for PDF fonts lacking the ₹ glyph. */
export function formatMoneyAscii(value: number, currency = baseCurrency()): string {
  const neg = value < 0;
  const sym = SYMBOLS[currency] ?? currency + ' ';
  const prefix = ASCII[currency] ?? (/^[\x20-\x7e]*$/.test(sym) ? sym : currency + ' ');
  return `${neg ? '-' : ''}${prefix}${grouped(Math.round(Math.abs(value)), currency)}`;
}

/** A stored date (YYYY-MM-DD) as the region writes it: DD-MM-YYYY (India), MM-DD-YYYY (US) or YYYY-MM-DD (global). */
export function formatDate(iso?: string | null, order: DateOrder = currentProfile().dateOrder): string {
  if (!iso) return '';
  const d = iso.slice(0, 10).split('-');
  if (d.length !== 3) return iso;
  if (order === 'MDY') return `${d[1]}-${d[2]}-${d[0]}`;
  if (order === 'YMD') return `${d[0]}-${d[1]}-${d[2]}`;
  return `${d[2]}-${d[1]}-${d[0]}`;
}

/** How a person should type a date in the region in use, e.g. "MM-DD-YYYY". */
export function dateInputFormat(order: DateOrder = currentProfile().dateOrder): string {
  return order === 'MDY' ? 'MM-DD-YYYY' : order === 'YMD' ? 'YYYY-MM-DD' : 'DD-MM-YYYY';
}

/**
 * Parses a typed date into YYYY-MM-DD; returns undefined when invalid. YYYY-MM-DD is always accepted.
 * Otherwise day and month follow the region in use: MM-DD-YYYY in the US, DD-MM-YYYY elsewhere.
 */
export function parseDate(input: string, order: DateOrder = currentProfile().dateOrder): string | undefined {
  const t = input.trim();
  let y: number, m: number, d: number;
  let mm = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t);
  if (mm) {
    const us = order === 'MDY';
    d = +(us ? mm[2] : mm[1]);
    m = +(us ? mm[1] : mm[2]);
    y = +mm[3];
  } else if ((mm = /^(\d{4})-(\d{2})-(\d{2})/.exec(t))) {
    y = +mm[1];
    m = +mm[2];
    d = +mm[3];
  } else return undefined;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return undefined;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** The device's own time zone (IANA name such as "America/Indiana/Indianapolis"); UTC if it cannot be read. */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Date and time in the given time zone (default: this device's), as the region's date (e.g. DD-MM-YYYY) HH:MM plus the zone's short name,
 * e.g. "14-12-2026 15:11 EST". For what a person sees on screen; families live in many countries.
 */
/** A short, familiar name for the zone at that instant (EST, IST, CET, GST…); "GMT+4" style when no locale has one. */
function zoneName(d: Date, timeZone: string): string {
  let fallback = '';
  for (const locale of ['en-US', 'en-GB', 'en-IN']) {
    const n = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? '';
    if (n && !/^GMT[+-]/.test(n)) return n;
    fallback ||= n;
  }
  return fallback;
}

export function formatLocalDateTime(iso: string, timeZone: string = deviceTimeZone()): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
    const v = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    // Day, month and year in the order of the region in use (DD-MM-YYYY, MM-DD-YYYY or YYYY-MM-DD).
    return `${formatDate(`${v('year')}-${v('month')}-${v('day')}`)} ${v('hour')}:${v('minute')} ${zoneName(d, timeZone)}`.trim();
  } catch {
    return formatDateTime(iso);
  }
}

/**
 * Date and time for family emails, reports and exports, made once for everyone: in the family region's time zone
 * (IST for India, New York time for the US, UTC for global families), with the region's date order.
 */
export function formatDateTime(iso: string, region: RegionCode = familyRegion()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const prof = REGIONS[region];
  if (region === 'IN') {
    const t = new Date(new Date(iso).getTime() + IST_OFFSET_MS);
    return `${p(t.getUTCDate())}-${p(t.getUTCMonth() + 1)}-${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())} IST`;
  }
  const at = new Date(iso);
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: prof.timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }).formatToParts(at);
    const v = (k: string) => parts.find((x) => x.type === k)?.value ?? '';
    const zone = prof.zoneLabel ?? v('timeZoneName');
    return `${formatDate(`${v('year')}-${v('month')}-${v('day')}`, prof.dateOrder)} ${v('hour')}:${v('minute')} ${zone}`.trim();
  } catch {
    return `${formatDate(at.toISOString(), prof.dateOrder)} ${p(at.getUTCHours())}:${p(at.getUTCMinutes())} UTC`;
  }
}

/** Masks all but the last 4 characters. */
export function mask(value?: string | null, visible = 4): string {
  if (!value) return '';
  const v = String(value).replace(/\s+/g, '');
  if (v.length <= visible) return '•'.repeat(Math.max(0, v.length - 1)) + v.slice(-1);
  return '•'.repeat(Math.min(8, v.length - visible)) + v.slice(-visible);
}

export const IST_OFFSET_MS = 5.5 * 3600 * 1000;

export interface QuarterInfo {
  key: string; // 2026-Q3
  start: Date; // inclusive, UTC instant of 00:00 IST
  end: Date; // exclusive
}

/** Quarter (calendar, IST) containing the given instant. */
export function quarterOf(at: Date): QuarterInfo {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const q = Math.floor(ist.getUTCMonth() / 3);
  const start = new Date(Date.UTC(y, q * 3, 1) - IST_OFFSET_MS);
  const end = new Date(Date.UTC(q === 3 ? y + 1 : y, q === 3 ? 0 : q * 3 + 3, 1) - IST_OFFSET_MS);
  return { key: `${y}-Q${q + 1}`, start, end };
}

export function previousQuarter(at: Date): QuarterInfo {
  const cur = quarterOf(at);
  return quarterOf(new Date(cur.start.getTime() - 1000));
}

/** Next scheduled quarterly run: 1 Jan/Apr/Jul/Oct 09:00 IST, strictly after `at`. */
export function nextQuarterlyRun(at: Date): Date {
  const cur = quarterOf(at);
  const thisRun = new Date(cur.start.getTime() + 9 * 3600 * 1000);
  if (thisRun.getTime() > at.getTime()) return thisRun;
  return new Date(cur.end.getTime() + 9 * 3600 * 1000);
}

export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, d));
  return dt.toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(fromIso.slice(0, 10) + 'T00:00:00Z');
  const b = Date.parse(toIso.slice(0, 10) + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}

export function istDateString(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function isValidEmail(e?: string): boolean {
  return !!e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
}
