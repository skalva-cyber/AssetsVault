// Statement agent: reads bank and demat / broker statement emails, finds the closing balance or
// holdings value, matches it to the right asset and updates the asset's current value.
//
// Rules it keeps:
// - Read only. It never sends, deletes or changes an email, and never moves money (tracking only).
// - It keeps only the figures it extracts (institution, last 4 digits / client ID, balance, date)
//   and a one-way hash of each message id. Email bodies and attachments are never stored.
// - Only a "high" confidence match (institution AND account number / client ID agree) is applied
//   automatically, and only when the family has that switched on. Everything else waits for review.
// - Every applied update goes through the normal asset update, so all family members are emailed.
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef } from 'pdf-lib';
import { sha256 } from '@noble/hashes/sha256';
import { VaultService } from './service';
import { Asset, ID } from './types';
import { formatMoney, uid, utf8Decode, utf8Encode } from './util';

const sha256Hex = (b: Uint8Array) => Array.from(sha256(b), (x) => x.toString(16).padStart(2, '0')).join('');

// ---------------------------------------------------------------- institutions

export type StatementKind = 'bank' | 'demat';

export interface Institution {
  key: string;
  name: string;
  kind: StatementKind;
  /** Sender domains (the part after @, or a parent domain of it). */
  domains: string[];
  /** Lower-case names that appear in asset fields (Bank / Broker) or in the email. */
  aliases: string[];
  /** Consolidated account statements cover every demat account a PAN holds. */
  consolidated?: boolean;
  /** US banks and brokers write dates month first (11/30/2026) and amounts in dollars. Default: India. */
  country?: 'US' | 'IN';
}

export const INSTITUTIONS: Institution[] = [
  { key: 'sbi', name: 'State Bank of India', kind: 'bank', domains: ['sbi.co.in', 'onlinesbi.sbi', 'sbi.bank.in'], aliases: ['state bank of india', 'sbi'] },
  { key: 'hdfc', name: 'HDFC Bank', kind: 'bank', domains: ['hdfcbank.net', 'hdfcbank.com', 'hdfcbank.bank.in'], aliases: ['hdfc bank', 'hdfc'] },
  { key: 'icici', name: 'ICICI Bank', kind: 'bank', domains: ['icicibank.com', 'icici.bank.in'], aliases: ['icici bank', 'icici'] },
  { key: 'axis', name: 'Axis Bank', kind: 'bank', domains: ['axisbank.com', 'axis.bank.in'], aliases: ['axis bank', 'axis'] },
  { key: 'kotak', name: 'Kotak Mahindra Bank', kind: 'bank', domains: ['kotak.com', 'kotak.bank.in'], aliases: ['kotak mahindra bank', 'kotak bank', 'kotak'] },
  { key: 'pnb', name: 'Punjab National Bank', kind: 'bank', domains: ['pnb.co.in', 'pnb.bank.in'], aliases: ['punjab national bank', 'pnb'] },
  { key: 'bob', name: 'Bank of Baroda', kind: 'bank', domains: ['bankofbaroda.com', 'bankofbaroda.co.in', 'bankofbaroda.bank.in'], aliases: ['bank of baroda', 'bob'] },
  { key: 'canara', name: 'Canara Bank', kind: 'bank', domains: ['canarabank.com', 'canarabank.in', 'canarabank.bank.in'], aliases: ['canara bank', 'canara'] },
  { key: 'union', name: 'Union Bank of India', kind: 'bank', domains: ['unionbankofindia.co.in', 'unionbankofindia.bank.in'], aliases: ['union bank of india', 'union bank'] },
  { key: 'idfc', name: 'IDFC FIRST Bank', kind: 'bank', domains: ['idfcfirstbank.com', 'idfcfirst.bank.in'], aliases: ['idfc first bank', 'idfc first', 'idfc'] },
  { key: 'yes', name: 'Yes Bank', kind: 'bank', domains: ['yesbank.in', 'yes.bank.in'], aliases: ['yes bank'] },
  { key: 'indusind', name: 'IndusInd Bank', kind: 'bank', domains: ['indusind.com', 'indusind.bank.in'], aliases: ['indusind bank', 'indusind'] },
  { key: 'indiapost', name: 'India Post', kind: 'bank', domains: ['indiapost.gov.in', 'ippbonline.com'], aliases: ['india post', 'post office', 'ippb'] },
  { key: 'zerodha', name: 'Zerodha', kind: 'demat', domains: ['zerodha.com', 'zerodha.net'], aliases: ['zerodha', 'kite'] },
  { key: 'groww', name: 'Groww', kind: 'demat', domains: ['groww.in'], aliases: ['groww'] },
  { key: 'upstox', name: 'Upstox', kind: 'demat', domains: ['upstox.com'], aliases: ['upstox', 'rksv'] },
  { key: 'angel', name: 'Angel One', kind: 'demat', domains: ['angelone.in', 'angelbroking.com'], aliases: ['angel one', 'angel broking', 'angel'] },
  { key: 'icicidirect', name: 'ICICI Direct', kind: 'demat', domains: ['icicisecurities.com', 'icicidirect.com'], aliases: ['icici direct', 'icicidirect', 'icici securities'] },
  { key: 'hdfcsec', name: 'HDFC Securities', kind: 'demat', domains: ['hdfcsec.com'], aliases: ['hdfc securities', 'hdfcsec'] },
  { key: 'kotaksec', name: 'Kotak Securities', kind: 'demat', domains: ['kotaksecurities.com'], aliases: ['kotak securities'] },
  { key: '5paisa', name: '5paisa', kind: 'demat', domains: ['5paisa.com'], aliases: ['5paisa'] },
  { key: 'motilal', name: 'Motilal Oswal', kind: 'demat', domains: ['motilaloswal.com'], aliases: ['motilal oswal', 'motilal'] },
  { key: 'cdsl', name: 'CDSL (consolidated statement)', kind: 'demat', domains: ['cdslindia.com', 'cdslstatement.com'], aliases: ['cdsl', 'central depository services'], consolidated: true },
  { key: 'nsdl', name: 'NSDL (consolidated statement)', kind: 'demat', domains: ['nsdl.co.in', 'nsdl.com'], aliases: ['nsdl', 'national securities depository'], consolidated: true },
  // United States. Each is covered by sample-statement tests (tests/us-statements.test.ts); "Stock / Demat Accounts"
  // holds brokerage and retirement accounts (401(k), IRA). Not yet checked against real statements.
  { key: 'chase', name: 'Chase', kind: 'bank', country: 'US', domains: ['chase.com', 'jpmorgan.com'], aliases: ['jpmorgan chase bank', 'jpmorgan chase', 'chase bank', 'chase'] },
  { key: 'bofa', name: 'Bank of America', kind: 'bank', country: 'US', domains: ['bankofamerica.com', 'bofa.com'], aliases: ['bank of america', 'bofa'] },
  { key: 'wellsfargo', name: 'Wells Fargo', kind: 'bank', country: 'US', domains: ['wellsfargo.com'], aliases: ['wells fargo bank', 'wells fargo'] },
  { key: 'citi', name: 'Citibank', kind: 'bank', country: 'US', domains: ['citi.com', 'citibank.com'], aliases: ['citibank', 'citi'] },
  { key: 'capitalone', name: 'Capital One', kind: 'bank', country: 'US', domains: ['capitalone.com'], aliases: ['capital one 360', 'capital one'] },
  { key: 'fidelity', name: 'Fidelity', kind: 'demat', country: 'US', domains: ['fidelity.com', 'fmr.com'], aliases: ['fidelity investments', 'fidelity'] },
  { key: 'vanguard', name: 'Vanguard', kind: 'demat', country: 'US', domains: ['vanguard.com'], aliases: ['vanguard'] },
  { key: 'schwab', name: 'Charles Schwab', kind: 'demat', country: 'US', domains: ['schwab.com'], aliases: ['charles schwab', 'schwab'] },
];

/** Gmail search used to find candidate emails (read-only scope). */
export function gmailQuery(days = 120): string {
  const froms = INSTITUTIONS.flatMap((i) => i.domains).join(' OR ');
  return `newer_than:${days}d from:(${froms}) (statement OR "e-statement" OR "holding" OR "holdings" OR "portfolio" OR "closing balance" OR CAS)`;
}

function senderDomain(from: string): string {
  const m = /@([A-Za-z0-9.-]+)/.exec(from);
  return (m ? m[1] : '').toLowerCase();
}

export function institutionFor(from: string, text: string): Institution | undefined {
  const d = senderDomain(from);
  const byDomain = INSTITUTIONS.find((i) => i.domains.some((x) => d === x || d.endsWith('.' + x)));
  if (byDomain) return byDomain;
  // Forwarded or uploaded statements: fall back to the name in the text (longest alias first).
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ')} `;
  const hits = INSTITUTIONS.flatMap((i) => i.aliases.filter((a) => a.length > 3).map((a) => ({ i, a }))).filter(({ a }) => t.includes(` ${a} `));
  hits.sort((x, y) => y.a.length - x.a.length);
  return hits[0]?.i;
}

/** Does an asset's Bank / Broker field name this institution? */
export function assetMatchesInstitution(asset: Asset, inst: Institution): boolean {
  const raw = String(inst.kind === 'bank' ? asset.fields.bank ?? '' : asset.fields.broker ?? '').toLowerCase();
  const v = ` ${raw.replace(/[^a-z0-9 ]+/g, ' ')} `;
  return inst.aliases.some((a) => v.includes(` ${a} `)) || v.trim() === inst.name.toLowerCase();
}

// ---------------------------------------------------------------- PDF text

/**
 * Text of a PDF's pages. Works for ordinary text PDFs; returns encrypted=true for password-protected ones.
 * Fonts that carry a /ToUnicode map (embedded subset fonts with 2-byte glyph codes, as most bank and broker
 * statements use) are decoded through that map, so their text is read correctly instead of as glyph numbers.
 */
export async function extractPdfText(bytes: Uint8Array): Promise<{ text: string; encrypted: boolean }> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    return { text: '', encrypted: false };
  }
  if (doc.isEncrypted) return { text: '', encrypted: true };
  const out: string[] = [];
  const lookup = (o: unknown) => (o instanceof PDFRef ? doc.context.lookup(o) : o);
  const cmapCache = new Map<unknown, ToUnicode | undefined>();
  for (const page of doc.getPages()) {
    const fonts = new Map<string, ToUnicode>();
    try {
      const res = page.node.Resources();
      const fontDict = res ? lookup(res.get(PDFName.of('Font'))) : undefined;
      if (fontDict instanceof PDFDict) {
        for (const [name, ref] of fontDict.entries()) {
          if (!cmapCache.has(ref)) {
            const f = lookup(ref);
            const tu = f instanceof PDFDict ? lookup(f.get(PDFName.of('ToUnicode'))) : undefined;
            let map: ToUnicode | undefined;
            if (tu instanceof PDFRawStream) {
              try {
                map = parseToUnicode(latin1(decodePDFRawStream(tu).decode()));
              } catch {
                map = undefined;
              }
            }
            cmapCache.set(ref, map);
          }
          const map = cmapCache.get(ref);
          if (map) fonts.set(name.decodeText(), map);
        }
      }
    } catch {
      /* no usable font resources: read the strings as they are */
    }
    const contents = page.node.get(PDFName.of('Contents'));
    const refs = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
    for (const r of refs) {
      const obj = lookup(r);
      if (!(obj instanceof PDFRawStream)) continue;
      let data: Uint8Array;
      try {
        data = decodePDFRawStream(obj).decode();
      } catch {
        continue;
      }
      out.push(textFromContentStream(data, fonts));
    }
  }
  return { text: out.join('\n'), encrypted: false };
}

function latin1(b: Uint8Array) {
  let s = '';
  for (const c of b) s += String.fromCharCode(c);
  return s;
}

/** A font's /ToUnicode map: glyph code (as a hex string of `bytes` bytes) -> text. */
export interface ToUnicode {
  bytes: number;
  map: Map<string, string>;
}

function utf16hex(h: string): string {
  let s = '';
  for (let i = 0; i + 3 < h.length; i += 4) s += String.fromCharCode(parseInt(h.slice(i, i + 4), 16));
  return s;
}

/** Reads the bfchar / bfrange sections of a ToUnicode CMap. */
export function parseToUnicode(src: string): ToUnicode {
  const map = new Map<string, string>();
  let bytes = 0;
  const cs = /begincodespacerange\s*<([0-9A-Fa-f]+)>/.exec(src);
  if (cs) bytes = cs[1].length / 2;
  const norm = (h: string) => h.toUpperCase();
  for (const block of src.match(/beginbfchar([\s\S]*?)endbfchar/g) ?? []) {
    for (const m of block.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g)) {
      map.set(norm(m[1]), utf16hex(m[2]));
      bytes ||= m[1].length / 2;
    }
  }
  for (const block of src.match(/beginbfrange([\s\S]*?)endbfrange/g) ?? []) {
    for (const m of block.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<([0-9A-Fa-f]*)>|\[([^\]]*)\])/g)) {
      const width = m[1].length;
      const lo = parseInt(m[1], 16);
      const hi = parseInt(m[2], 16);
      bytes ||= width / 2;
      if (hi - lo > 0xffff) continue;
      const list = m[5] ? [...m[5].matchAll(/<([0-9A-Fa-f]*)>/g)].map((x) => x[1]) : undefined;
      for (let c = lo; c <= hi; c++) {
        const key = norm(c.toString(16).padStart(width, '0'));
        if (list) {
          if (list[c - lo] !== undefined) map.set(key, utf16hex(list[c - lo]));
        } else {
          // Destination increments its last UTF-16 unit.
          const dst = m[4];
          const head = dst.slice(0, -4);
          const last = parseInt(dst.slice(-4), 16) + (c - lo);
          map.set(key, utf16hex(head + last.toString(16).padStart(4, '0')));
        }
      }
    }
  }
  return { bytes: bytes || 1, map };
}

function decodeWith(raw: string, font: ToUnicode | undefined): string {
  if (!font) return raw;
  let s = '';
  for (let i = 0; i + font.bytes <= raw.length; i += font.bytes) {
    let key = '';
    for (let j = 0; j < font.bytes; j++) key += raw.charCodeAt(i + j).toString(16).padStart(2, '0');
    const t = font.map.get(key.toUpperCase());
    // A code the map does not list: keep a 1-byte code as it is (usually plain ASCII); drop unknown 2-byte glyphs.
    s += t ?? (font.bytes === 1 ? raw[i] : '');
  }
  return s;
}

function textFromContentStream(data: Uint8Array, fonts: Map<string, ToUnicode> = new Map()): string {
  const src = latin1(data);
  let out = '';
  // Strings in (literal) or <hex> form, font changes (/F1 12 Tf), and the operators that move to a new line.
  const re = /\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]*>|\/([^\s/\[\]()<>{}%]+)\s+[-+\d.]+\s+Tf\b|\b(?:Tj|TJ|Td|TD|T\*|Tm|ET|')(?![A-Za-z])/g;
  let m: RegExpExecArray | null;
  let line = '';
  let font: ToUnicode | undefined;
  while ((m = re.exec(src))) {
    const tok = m[0];
    if (m[1] !== undefined) {
      font = fonts.get(m[1]);
    } else if (tok[0] === '(') {
      const raw = tok.slice(1, -1).replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, e: string) => {
        if (/^[0-7]+$/.test(e)) return String.fromCharCode(parseInt(e, 8));
        return ({ n: '\n', r: '', t: ' ', b: '', f: '', '(': '(', ')': ')', '\\': '\\' } as Record<string, string>)[e] ?? e;
      });
      line += decodeWith(raw, font);
    } else if (tok[0] === '<') {
      const hex = tok.slice(1, -1).replace(/\s+/g, '');
      let raw = '';
      for (let i = 0; i + 1 < hex.length; i += 2) raw += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
      line += decodeWith(raw, font);
    } else if (tok === 'Td' || tok === 'TD' || tok === 'T*' || tok === 'Tm' || tok === 'ET' || tok === "'") {
      if (line.trim()) out += line + '\n';
      line = '';
    } else if (tok === 'TJ' || tok === 'Tj') {
      line += ' ';
    }
  }
  if (line.trim()) out += line + '\n';
  return out.replace(/[ \t]+/g, ' ');
}

// ---------------------------------------------------------------- parsing

export interface InboxAttachment {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface InboxMessage {
  /** The mail provider's message id (only its hash is kept). */
  id: string;
  from: string;
  subject: string;
  /** ISO date the email was received. */
  date: string;
  text: string;
  attachments: InboxAttachment[];
}

export interface ParsedStatement {
  institution: Institution;
  kind: StatementKind;
  /** Last 4 digits of the bank account, when the statement shows them. */
  last4?: string;
  /** Broker client ID / UCC, or demat BO / DP ID, when shown. */
  clientId?: string;
  dpId?: string;
  balance: number;
  /** Statement date (ISO yyyy-mm-dd). */
  asOf: string;
  label: string;
  fromAttachment?: string;
}

export type ParseOutcome =
  | { ok: true; statement: ParsedStatement }
  | { ok: false; reason: 'not-a-statement' | 'unknown-institution' | 'no-balance' | 'password-protected'; institution?: Institution; detail?: string };

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

/** dd-mm-yyyy (mm-dd-yyyy for US statements), dd/mm/yy, dd Mon yyyy, Mon dd, yyyy, yyyy-mm-dd → yyyy-mm-dd */
export function parseStatementDate(s: string, order: 'DMY' | 'MDY' = 'DMY'): string | undefined {
  const t = s.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})$/.exec(t);
  if (m) return order === 'MDY' ? iso(year(+m[3]), +m[1], +m[2]) : iso(year(+m[3]), +m[2], +m[1]);
  m = /^(\d{1,2})[-/. ]?([A-Za-z]{3,9})[-/., ]+(\d{2,4})$/.exec(t);
  if (m) {
    const mo = MONTHS[m[2].slice(0, 4).toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mo) return iso(year(+m[3]), mo, +m[1]);
  }
  m = /^([A-Za-z]{3,9})[ .]+(\d{1,2}),?[ ]+(\d{4})$/.exec(t);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return iso(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
  return undefined;
}
const year = (y: number) => (y < 100 ? 2000 + y : y);
function iso(y: number, mo: number, d: number) {
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y > 1990 && y < 2100)) return undefined;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const DATE_RE = /(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[-/ ]?(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[-/, ]+\d{2,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.? \d{1,2},? \d{4})/i;

/** An Indian or international amount with a currency sign, comma grouping or decimals. Returns rupees. */
// The lookahead stops a date such as 31.10.2026 or 31-10-2026 being read as 31.10 or 31.
const AMOUNT_RE = /(?:(₹|rs\.?|inr|usd|us\$|\$)\s*)?(-)?\s*((?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?)\s*(cr|dr|lakh|lakhs|crore|crores)?(?:\/-)?\.?(?![\d/-]|\.\d|,\d|[a-z])/gi;

function amountsIn(seg: string, kind: StatementKind): { value: number; index: number }[] {
  const out: { value: number; index: number }[] = [];
  AMOUNT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = AMOUNT_RE.exec(seg))) {
    const [, cur, minus, num, suffix] = m;
    // The character just before the match (a match may start with spaces, which count as a gap).
    const before = /^\s/.test(m[0]) ? ' ' : seg.slice(Math.max(0, m.index - 1), m.index);
    if (/[\d/.-]/.test(before) && !cur) continue;
    const hasSign = !!cur || num.includes(',') || num.includes('.');
    if (!hasSign) continue; // bare numbers are usually dates, counts or account numbers
    let v = parseFloat(num.replace(/,/g, ''));
    const sfx = (suffix ?? '').toLowerCase();
    if (sfx.startsWith('lakh')) v *= 100_000;
    // "Cr" means credit on a bank statement, but crore on a portfolio statement (₹1.25 Cr).
    if (sfx.startsWith('crore') || (sfx === 'cr' && kind === 'demat')) v *= 10_000_000;
    if (minus || sfx === 'dr') v = -v;
    if (Number.isFinite(v)) out.push({ value: Math.round(v * 100) / 100, index: m.index });
  }
  return out;
}

function firstAmountAfter(text: string, from: number, kind: StatementKind, window = 90): number | undefined {
  return amountsIn(text.slice(from, from + window), kind)[0]?.value;
}

/**
 * Summary tables put the labels on one line and the figures on the next, e.g.
 * "Opening Balance  Dr Count  Cr Count  Debits  Credits  Closing Bal" then "2,10,000.00  12  8  45,000.00  61,940.15  2,26,940.15".
 * Read the figure in the same column as the label.
 */
/** Returns the figure, undefined when this isn't a table, or null for a table whose columns can't be lined up (skip it rather than guess). */
function amountInTable(text: string, labelIdx: number, label: string, kind: StatementKind): number | null | undefined {
  const lineStart = text.lastIndexOf('\n', labelIdx) + 1;
  const lineEnd = text.indexOf('\n', labelIdx);
  if (lineEnd < 0) return undefined;
  const header = text.slice(lineStart, lineEnd);
  if (!/opening|debit|credit|withdraw|deposit|\bdate\b/i.test(header.slice(0, labelIdx - lineStart))) return undefined;
  // A figure on the same line after the label means it isn't a header row.
  if (amountsIn(header.slice(labelIdx - lineStart + label.length), kind).length) return undefined;
  const rest = text.slice(lineEnd + 1);
  // A transaction table (Date ... Balance): the closing balance is the balance on the last dated row.
  if (/\bdate\b/i.test(header)) {
    const rows = rest.split('\n').map((l) => l.trim()).filter(Boolean);
    let last: string | undefined;
    for (const r of rows) {
      if (new RegExp('^' + DATE_RE.source, 'i').test(r)) last = r;
      else if (last) break;
    }
    return last ? (amountsIn(last, kind).slice(-1)[0]?.value ?? null) : null;
  }
  const valuesLine = rest.split('\n').find((l) => l.trim()) ?? '';
  const cols = header.split(/\s{2,}|\t|\|/).map((c) => c.trim()).filter(Boolean);
  const cells = valuesLine.split(/\s{2,}|\t|\|/).map((c) => c.trim()).filter(Boolean);
  const col = cols.findIndex((c) => c.toLowerCase().includes(label));
  if (cols.length > 1 && col >= 0 && cols.length === cells.length) return amountsIn(` ${cells[col]}`, kind)[0]?.value ?? null;
  // Columns not separable: when the label ends the header row, the closing figure ends the next row.
  if (/[a-z.]\s*$/i.test(header) && header.trim().toLowerCase().replace(/[.:\s]+$/, '').endsWith(label)) return amountsIn(valuesLine, kind).slice(-1)[0]?.value ?? null;
  return null;
}

const BANK_LABELS = ['closing balance', 'ending balance', 'closing bal', 'clos bal', 'balance as on', 'balance as of', 'available balance', 'avl bal', 'avbl bal', 'ledger balance', 'total balance'];
const DEMAT_LABELS = ['ending account value', 'total account value', 'ending value', 'total portfolio value', 'account value', 'net worth', 'closing value', 'total holdings value', 'portfolio value', 'total value of holdings', 'holdings value', 'holding value', 'total holding value', 'total market value', 'market value of holdings', 'consolidated portfolio valuation', 'total value', 'current value', 'net asset value'];

function findLabelledAmount(text: string, labels: string[], kind: StatementKind): { value: number; label: string } | undefined {
  const lower = text.toLowerCase();
  const hits: { idx: number; label: string; rank: number }[] = [];
  labels.forEach((label, rank) => {
    for (let idx = lower.indexOf(label); idx >= 0; idx = lower.indexOf(label, idx + 1)) hits.push({ idx, label, rank });
  });
  // Bank: the figure written last is the closing one (opening ... closing, or a summary after the transactions).
  // Portfolio: the most specific label wins (labels are listed most specific first), then the last one.
  hits.sort((a, b) => (kind === 'bank' ? b.idx - a.idx || a.rank - b.rank : a.rank - b.rank || b.idx - a.idx));
  for (const h of hits) {
    const t = amountInTable(text, h.idx, h.label, kind);
    if (t === null) continue;
    const v = t ?? firstAmountAfter(text, h.idx + h.label.length, kind);
    if (v !== undefined) return { value: v, label: h.label };
  }
  // No "closing balance" wording: use the Balance column of a transaction table (Date ... Balance).
  if (kind === 'bank') {
    const m = /^.*\bdate\b.*\bbalance\b[ \t.:]*$/im.exec(text);
    if (m) {
      const idx = m.index + m[0].toLowerCase().lastIndexOf('balance');
      const v = amountInTable(text, idx, 'balance', kind);
      if (typeof v === 'number') return { value: v, label: 'balance' };
    }
  }
  return undefined;
}

function findAccountHints(text: string) {
  const out: { last4?: string; clientId?: string; dpId?: string } = {};
  const acct =
    /(?:a\/c|acct|account)\s*(?:no\.?|number|#)?\s*[:\-]?\s*(?:ending(?: with)?|ending in)?\s*[xX*•.]*\s*(\d[\d -]{2,20}\d)/i.exec(text) ||
    /(?:ending(?: with| in)?)\s*[xX*]*\s*(\d{4})\b/i.exec(text) ||
    /[xX*]{2,}\s*(\d{4})\b/.exec(text) ||
    // US style "360 Performance Savings...7781"
    /[A-Za-z)](?:\.{3}|…)\s*(\d{4})\b/.exec(text);
  if (acct) out.last4 = acct[1].replace(/\D/g, '').slice(-4);
  const client = /(?:client\s*(?:id|code)|ucc|trading\s*(?:id|code))\s*[:\-]?\s*([A-Z0-9]{4,12})\b/i.exec(text);
  if (client) out.clientId = client[1].toUpperCase();
  const dp = /(?:bo\s*id|dp\s*id|demat\s*(?:a\/c|account)(?:\s*no\.?)?)\s*[:\-]?\s*(IN\d{6}|\d{8,16})\b/i.exec(text);
  if (dp) out.dpId = dp[1].toUpperCase();
  return out;
}

/** US brokers name the account by its number (Fidelity "Z12-345678", Schwab "1234-5678", Vanguard "12345678"). */
function findUsBrokerAccount(text: string): string | undefined {
  const m = /account\s*(?:number|no\.?|#)?\s*[:\-]?\s*([A-Z]{0,3}\d[\d-]{4,14}\d)\b/i.exec(text);
  return m ? m[1].toUpperCase().replace(/-/g, '') : undefined;
}

function findAsOf(text: string, order: 'DMY' | 'MDY' = 'DMY'): string | undefined {
  // "November 1-30, 2026" (one month, US style): read it as its last day.
  text = text.replace(/\b([A-Za-z]{3,9})\.? (\d{1,2}) ?[-–] ?(\d{1,2}),? (\d{4})\b/g, '$1 $2, $4 to $1 $3, $4');
  const lower = text.toLowerCase();
  for (const label of ['closing balance as on', 'balance as on', 'balance as of', 'as on', 'as of', 'statement date', 'statement period', 'period', 'through', 'to date', ' to ']) {
    let idx = lower.lastIndexOf(label);
    while (idx >= 0) {
      const seg = text.slice(idx + label.length, idx + label.length + 60);
      // For "period 01-07-2026 to 30-09-2026" take the later date.
      const dates = [...seg.matchAll(new RegExp(DATE_RE.source, 'gi'))].map((m) => parseStatementDate(m[1].replace(/,/g, ', ').replace(/\s+/g, ' '), order)).filter(Boolean) as string[];
      if (dates.length) return dates.sort().slice(-1)[0];
      idx = lower.lastIndexOf(label, idx - 1);
    }
  }
  // No label: the latest date written anywhere in the text.
  const any = [...text.matchAll(new RegExp(DATE_RE.source, 'gi'))].map((m) => parseStatementDate(m[1].replace(/,/g, ', ').replace(/\s+/g, ' '), order)).filter(Boolean) as string[];
  return any.length ? any.sort().slice(-1)[0] : undefined;
}

const STATEMENT_WORDS = /statement|e-?stmt|holding|portfolio|closing balance|balance as on|consolidated account|\bcas\b|avl bal|available balance/i;
// A transaction alert or OTP mentions a balance too, but it isn't a statement.
const ALERT_WORDS = /\bzelle\b|\byou (?:sent|received)\b|\bdirect deposit\b|\bdebit card\b|\bcard ending\b|\botp\b|one[- ]time password|transaction alert|\btxn\b|has been (debited|credited)|\b(debited|credited) (from|to|with|by)\b|\bupi\b|\bneft\b|\bimps\b/i;
const STRONG_STATEMENT = /statement|e-?stmt|holdings?\b|portfolio|consolidated account|\bcas\b/i;

/** The email's text plus the text of its PDF / text attachments (what an AI reader is given). */
export async function messageText(msg: InboxMessage): Promise<{ text: string; locked: boolean }> {
  const parts = [`${msg.subject}\n${msg.text}`];
  let locked = false;
  for (const a of msg.attachments) {
    if (a.mimeType === 'application/pdf' || /\.pdf$/i.test(a.filename)) {
      const r = await extractPdfText(a.bytes);
      if (r.encrypted) locked = true;
      else if (r.text.trim()) parts.push(`--- ${a.filename} ---\n${r.text}`);
    } else if (/^text\//.test(a.mimeType)) parts.push(`--- ${a.filename} ---\n${utf8Decode(a.bytes)}`);
  }
  return { text: parts.join('\n').slice(0, 20_000), locked };
}

/** Optional AI reader for emails the rules could not read (see core/aiFill.ts). */
export type StatementAiReader = (msg: InboxMessage, text: string) => Promise<ParsedStatement | undefined>;

/** Read one email (and its PDF attachments) and pull out the statement figures. */
export async function parseMessage(msg: InboxMessage): Promise<ParseOutcome> {
  const pieces: { text: string; attachment?: string }[] = [{ text: `${msg.subject}\n${msg.text}` }];
  let locked = false;
  for (const a of msg.attachments) {
    const isPdf = a.mimeType === 'application/pdf' || /\.pdf$/i.test(a.filename);
    if (isPdf) {
      const r = await extractPdfText(a.bytes);
      if (r.encrypted) locked = true;
      else if (r.text.trim()) pieces.push({ text: r.text, attachment: a.filename });
    } else if (/^text\//.test(a.mimeType)) pieces.push({ text: utf8Decode(a.bytes), attachment: a.filename });
  }
  const all = pieces.map((p) => p.text).join('\n');
  if (!STATEMENT_WORDS.test(all)) return { ok: false, reason: 'not-a-statement' };
  if (ALERT_WORDS.test(`${msg.subject}\n${msg.text}`) && !STRONG_STATEMENT.test(msg.subject) && msg.attachments.length === 0) return { ok: false, reason: 'not-a-statement' };
  const inst = institutionFor(msg.from, all);
  if (!inst) return { ok: false, reason: 'unknown-institution' };
  const labels = inst.kind === 'bank' ? BANK_LABELS : DEMAT_LABELS;
  // Attachments first: the PDF is the statement itself; the email body is often just a cover note.
  for (const p of [...pieces.slice(1), pieces[0]]) {
    const hit = findLabelledAmount(p.text, labels, inst.kind);
    if (!hit) continue;
    const hints = { ...findAccountHints(all), ...findAccountHints(p.text) };
    const us = inst.country === 'US';
    if (us && inst.kind === 'demat' && !hints.clientId) {
      const acct = findUsBrokerAccount(p.text) ?? findUsBrokerAccount(all);
      if (acct) hints.clientId = acct;
    }
    const order = us ? 'MDY' : 'DMY';
    const asOf = findAsOf(p.text, order) ?? findAsOf(all, order) ?? msg.date.slice(0, 10);
    return { ok: true, statement: { institution: inst, kind: inst.kind, ...hints, balance: hit.value, asOf, label: hit.label, fromAttachment: p.attachment } };
  }
  if (locked) return { ok: false, reason: 'password-protected', institution: inst, detail: 'The statement PDF is password-protected. Open it and enter the closing balance yourself.' };
  // Without a statement subject or a statement attachment this is most likely a newsletter or offer: skip it quietly.
  if (!/statement|e-?stmt|holding|\bcas\b/i.test(msg.subject) && pieces.length === 1) return { ok: false, reason: 'not-a-statement' };
  return { ok: false, reason: 'no-balance', institution: inst };
}

// ---------------------------------------------------------------- matching

export type Confidence = 'high' | 'medium' | 'none';

export function matchStatement(svc: VaultService, s: ParsedStatement): { asset?: Asset; confidence: Confidence; candidates: Asset[]; why: string } {
  const cat = s.kind === 'bank' ? 'bank' : 'demat';
  const all = svc.assets.filter((a) => !a.deletedAt && a.categoryId === cat);
  const sameInst = s.institution.consolidated ? all : all.filter((a) => assetMatchesInstitution(a, s.institution));
  if (s.kind === 'bank' && s.last4) {
    const exact = sameInst.filter((a) => String(a.fields.last4 ?? '').slice(-4) === s.last4);
    if (exact.length === 1) return { asset: exact[0], confidence: 'high', candidates: all, why: `${s.institution.name} account ending ${s.last4}` };
  }
  if (s.kind === 'demat' && (s.clientId || s.dpId)) {
    const ids = [s.clientId, s.dpId].filter(Boolean).map((x) => String(x).toUpperCase());
    const exact = sameInst.filter((a) => {
      const own = [a.fields.clientId, a.fields.dpId].filter(Boolean).map((x) => String(x).toUpperCase().replace(/[\s-]/g, ''));
      return own.some((o) => ids.some((i) => i === o || i.endsWith(o) || o.endsWith(i)));
    });
    if (exact.length === 1) return { asset: exact[0], confidence: 'high', candidates: all, why: `${s.institution.name} client / DP ID ${ids[0]}` };
  }
  if (!s.institution.consolidated && sameInst.length === 1) {
    const hasConflict = s.kind === 'bank' && s.last4 && sameInst[0].fields.last4 && String(sameInst[0].fields.last4).slice(-4) !== s.last4;
    if (!hasConflict) return { asset: sameInst[0], confidence: 'medium', candidates: all, why: `Only ${s.institution.name} ${s.kind === 'bank' ? 'account' : 'demat account'} in the vault` };
  }
  return { confidence: 'none', candidates: all, why: sameInst.length ? `${sameInst.length} ${s.institution.name} accounts, the statement doesn't say which` : `No ${s.institution.name} ${s.kind === 'bank' ? 'account' : 'demat account'} in the vault` };
}

// ---------------------------------------------------------------- the agent

/** pending_review: a statement a family member forwarded by email. It always waits for an admin's OK. */
export type ProposalStatus = 'applied' | 'review' | 'pending_review' | 'unmatched' | 'unchanged' | 'ignored' | 'older' | 'unreadable';

export interface StatementProposal {
  id: ID;
  messageHash: string;
  receivedAt: string;
  from: string;
  subject: string;
  institution?: string;
  kind?: StatementKind;
  accountHint?: string;
  balance?: number;
  asOf?: string;
  assetId?: ID;
  assetTitle?: string;
  oldValue?: number;
  confidence: Confidence;
  status: ProposalStatus;
  note: string;
  createdAt: string;
  decidedAt?: string;
  decidedBy?: ID;
  /** Set on forwarded statements (always false: never applied without an admin). */
  autoApplied?: false;
  forwardedBy?: string;
}

export interface StatementAgentState {
  autoApply: boolean;
  lastRunAt?: string;
  lastSource?: string;
  /** sha-256 of message ids already read, newest last (capped). */
  processed: string[];
  proposals: StatementProposal[];
  /** Statement date last applied per asset, so an older statement never overwrites a newer one. */
  lastAsOf: Record<ID, string>;
}

export interface MailSource {
  /** Shown in the app, e.g. "Gmail (ravi@gmail.com)" or "Demo inbox". */
  label: string;
  list(): Promise<InboxMessage[]>;
}

const MAX_PROCESSED = 1000;
const MAX_PROPOSALS = 200;

export function agentState(svc: VaultService): StatementAgentState {
  const s = svc.household?.settings.statementAgent;
  return { autoApply: s?.autoApply ?? true, lastRunAt: s?.lastRunAt, lastSource: s?.lastSource, processed: s?.processed ?? [], proposals: s?.proposals ?? [], lastAsOf: s?.lastAsOf ?? {} };
}

export async function saveState(svc: VaultService, state: StatementAgentState) {
  state.processed = state.processed.slice(-MAX_PROCESSED);
  state.proposals = state.proposals.slice(0, MAX_PROPOSALS);
  svc.household!.settings = { ...svc.household!.settings, statementAgent: state };
  await svc.saveHouseholdSilently();
  svc.changed();
}

function requireAdmin(svc: VaultService) {
  if (svc.me?.role !== 'admin') throw new Error('Only a family admin can run the statement agent');
}

export async function setAutoApply(svc: VaultService, on: boolean) {
  requireAdmin(svc);
  const st = agentState(svc);
  st.autoApply = on;
  await saveState(svc, st);
}

function hint(s: ParsedStatement) {
  if (s.last4) return `ending ${s.last4}`;
  if (s.clientId) return `client ID ${s.clientId}`;
  if (s.dpId) return `DP / BO ID …${s.dpId.slice(-4)}`;
  return undefined;
}

/** Account-like numbers in a subject line are cut to their last 4 digits before anything is kept. */
export function maskNumbers(s: string) {
  return s.replace(/[Xx*•\d][Xx*•\d -]{4,}\d/g, (m) => '…' + m.replace(/\D/g, '').slice(-4));
}

export interface AgentRunResult {
  read: number;
  statements: number;
  applied: number;
  review: number;
  unmatched: number;
  proposals: StatementProposal[];
}

/**
 * Read new emails from the source, turn statements into proposals, and apply high-confidence ones
 * when auto-apply is on. Messages already read are skipped, so running it again is safe.
 */
export async function runStatementAgent(svc: VaultService, source: MailSource, opts: { ai?: StatementAiReader } = {}): Promise<AgentRunResult> {
  if (!svc.isOpen) throw new Error('Open the vault first');
  requireAdmin(svc);
  const st = agentState(svc);
  const seen = new Set(st.processed);
  const messages = await source.list();
  const fresh: StatementProposal[] = [];
  let read = 0;
  for (const msg of messages.sort((a, b) => a.date.localeCompare(b.date))) {
    const h = sha256Hex(utf8Encode(`${svc.household!.id}:${msg.id}`));
    if (seen.has(h)) continue;
    seen.add(h);
    st.processed.push(h);
    read++;
    let r = await parseMessage(msg);
    let byAi = false;
    // The rules could not read it: let the AI try (it never applies a balance on its own; see below).
    if (!r.ok && opts.ai && (r.reason === 'no-balance' || r.reason === 'unknown-institution')) {
      try {
        const { text, locked } = await messageText(msg);
        const s = locked && text.length < 200 ? undefined : await opts.ai(msg, text);
        if (s) {
          r = { ok: true, statement: s };
          byAi = true;
        }
      } catch {
        /* AI unavailable: keep the rules' answer */
      }
    }
    const base = { id: uid('stm'), messageHash: h, receivedAt: msg.date, from: msg.from.replace(/^.*<([^>]+)>.*$/, '$1'), subject: maskNumbers(msg.subject).slice(0, 140), createdAt: svc.nowIso() };
    if (!r.ok) {
      if (r.reason === 'not-a-statement' || r.reason === 'unknown-institution') continue; // not ours: nothing kept
      const inst = r.institution;
      const same = inst ? svc.assets.filter((a) => !a.deletedAt && a.categoryId === (inst.kind === 'bank' ? 'bank' : 'demat') && assetMatchesInstitution(a, inst)) : [];
      const only = same.length === 1 ? same[0] : undefined;
      fresh.push({ ...base, institution: inst?.name, kind: inst?.kind, assetId: only?.id, assetTitle: only?.title, oldValue: only?.currentValue, confidence: 'none', status: 'unreadable', note: r.detail ?? 'Found a statement but could not read a closing balance. Enter it yourself.' });
      continue;
    }
    const s = r.statement;
    const m = matchStatement(svc, s);
    if (byAi) {
      // An AI reading is never applied automatically: it always waits for the person's OK.
      if (m.confidence === 'high') m.confidence = 'medium';
      m.why = `Read by AI: please check the figure before updating. ${m.why}`;
    }
    const p: StatementProposal = {
      ...base,
      institution: s.institution.name,
      kind: s.kind,
      accountHint: hint(s),
      balance: s.balance,
      asOf: s.asOf,
      assetId: m.asset?.id,
      assetTitle: m.asset?.title,
      oldValue: m.asset?.currentValue,
      confidence: m.confidence,
      status: m.asset ? 'review' : 'unmatched',
      note: m.why,
    };
    if (m.asset) {
      const last = st.lastAsOf[m.asset.id];
      if (last && s.asOf < last) {
        p.status = 'older';
        p.note = `Older than the statement already applied (${last})`;
      } else if (Math.round(m.asset.currentValue) === Math.round(s.balance)) {
        p.status = 'unchanged';
        p.note = 'Balance already up to date';
        st.lastAsOf[m.asset.id] = s.asOf;
      }
    }
    fresh.push(p);
  }
  // Newest statement per asset wins; earlier ones in the same run are marked older.
  const newestByAsset = new Map<string, StatementProposal>();
  for (const p of fresh) if (p.assetId && p.status === 'review') {
    const cur = newestByAsset.get(p.assetId);
    if (!cur || (p.asOf ?? '') >= (cur.asOf ?? '')) {
      if (cur) Object.assign(cur, { status: 'older', note: 'A newer statement for this account arrived in the same check' });
      newestByAsset.set(p.assetId, p);
    } else Object.assign(p, { status: 'older', note: 'A newer statement for this account arrived in the same check' });
  }
  st.proposals = [...fresh.reverse(), ...st.proposals];
  st.lastRunAt = svc.nowIso();
  st.lastSource = source.label;
  await saveState(svc, st);
  let applied = 0;
  if (st.autoApply) {
    for (const p of fresh) if (p.status === 'review' && p.confidence === 'high') {
      try {
        await applyProposal(svc, p.id);
        applied++;
      } catch {
        /* left for review, e.g. no permission to edit that asset */
      }
    }
  }
  const final = agentState(svc).proposals.filter((p) => fresh.some((f) => f.id === p.id));
  return { read, statements: final.length, applied, review: final.filter((p) => p.status === 'review').length, unmatched: final.filter((p) => p.status === 'unmatched').length, proposals: final };
}

/** Apply one proposal (optionally to an asset the person picked) by updating the asset's value. */
export async function applyProposal(svc: VaultService, proposalId: ID, assetId?: ID, balance?: number): Promise<Asset> {
  requireAdmin(svc);
  const st = agentState(svc);
  const p = st.proposals.find((x) => x.id === proposalId);
  if (!p) throw new Error('Statement not found');
  if (balance != null) {
    if (!Number.isFinite(balance)) throw new Error('Enter the closing balance as a number');
    p.balance = Math.round(balance * 100) / 100;
  }
  if (p.balance == null) throw new Error('Enter the closing balance from the statement');
  const target = svc.asset(assetId ?? p.assetId ?? '');
  if (!target || target.deletedAt) throw new Error('Pick the account this statement belongs to');
  const updated = await svc.updateAsset(target.id, { currentValue: p.balance });
  const st2 = agentState(svc);
  const q = st2.proposals.find((x) => x.id === proposalId)!;
  Object.assign(q, { balance: p.balance, status: 'applied', assetId: target.id, assetTitle: target.title, oldValue: target.currentValue, decidedAt: svc.nowIso(), decidedBy: svc.me?.id, note: `${formatMoney(target.currentValue)} → ${formatMoney(p.balance)}` });
  if (q.asOf && (!st2.lastAsOf[target.id] || q.asOf >= st2.lastAsOf[target.id])) st2.lastAsOf[target.id] = q.asOf;
  await saveState(svc, st2);
  return updated;
}

export async function ignoreProposal(svc: VaultService, proposalId: ID) {
  requireAdmin(svc);
  const st = agentState(svc);
  const p = st.proposals.find((x) => x.id === proposalId);
  if (!p) throw new Error('Statement not found');
  Object.assign(p, { status: 'ignored', decidedAt: svc.nowIso(), decidedBy: svc.me?.id });
  await saveState(svc, st);
}

/** A statement the person pastes or uploads themselves (for example a password-protected PDF they opened). */
export function manualMessage(input: { text?: string; file?: InboxAttachment; from?: string }, now: Date): InboxMessage {
  return {
    id: `manual:${now.getTime()}:${uid()}`,
    from: input.from ?? 'you',
    subject: input.file ? `Uploaded ${input.file.filename}` : 'Pasted statement',
    date: now.toISOString(),
    text: input.text ?? '',
    attachments: input.file ? [input.file] : [],
  };
}

// ---------------------------------------------------------------- Gmail (read-only)

type Fetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

function b64urlToBytes(s: string): Uint8Array {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = typeof atob === 'function' ? atob(b + '==='.slice((b.length + 3) % 4)) : Buffer.from(b, 'base64').toString('binary');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function htmlToText(html: string) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#8377;|&#x20b9;/gi, '₹')
    .replace(/[ \t]+/g, ' ');
}

/**
 * Gmail with the read-only scope (gmail.readonly). The access token comes from the person's own
 * Google sign-in in the browser and is never stored by AssetsVault.
 */
export class GmailSource implements MailSource {
  constructor(private token: string, public label: string, private fetchImpl: Fetch = (input: any, init?: any) => (globalThis as any).fetch(input, init), private days = 120, private max = 50) {}

  private async get(path: string) {
    const res = await this.fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { Authorization: `Bearer ${this.token}` } });
    if (res.status === 401) throw new Error('Gmail sign-in expired. Connect Gmail again.');
    if (!res.ok) throw new Error(`Gmail returned ${res.status}`);
    return res.json();
  }

  async list(): Promise<InboxMessage[]> {
    const q = encodeURIComponent(gmailQuery(this.days));
    const listing = await this.get(`messages?q=${q}&maxResults=${this.max}`);
    const out: InboxMessage[] = [];
    for (const { id } of listing.messages ?? []) {
      const m = await this.get(`messages/${id}?format=full`);
      const headers: Record<string, string> = {};
      for (const h of m.payload?.headers ?? []) headers[String(h.name).toLowerCase()] = h.value;
      let plain = '';
      let html = '';
      const attachments: InboxAttachment[] = [];
      const walk = async (part: any) => {
        if (!part) return;
        const mime = String(part.mimeType ?? '');
        if (part.filename && (mime === 'application/pdf' || /\.pdf$/i.test(part.filename))) {
          const data = part.body?.data ?? (part.body?.attachmentId ? (await this.get(`messages/${id}/attachments/${part.body.attachmentId}`)).data : undefined);
          if (data) attachments.push({ filename: part.filename, mimeType: 'application/pdf', bytes: b64urlToBytes(data) });
        } else if (mime === 'text/plain' && part.body?.data) plain += utf8Decode(b64urlToBytes(part.body.data)) + '\n';
        else if (mime === 'text/html' && part.body?.data) html += utf8Decode(b64urlToBytes(part.body.data)) + '\n';
        for (const p of part.parts ?? []) await walk(p);
      };
      await walk(m.payload);
      out.push({ id: m.id, from: headers.from ?? '', subject: headers.subject ?? '', date: new Date(Number(m.internalDate) || Date.parse(headers.date ?? '') || Date.now()).toISOString(), text: plain || htmlToText(html), attachments });
    }
    return out;
  }
}
