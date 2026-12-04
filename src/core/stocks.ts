// Stocks tab: the shares the family holds (typed on each Stock / Demat account as "ticker, quantity" lines),
// with today's price and the change from yesterday's close. Tracking only; nothing is ever bought or sold.
import type { Asset } from './types';

export interface Holding {
  ticker: string;
  quantity: number;
}

export interface HoldingRow {
  ticker: string;
  quantity: number;
  /** Which demat accounts hold it, e.g. "Zerodha demat". */
  accounts: string[];
  /** Member ids that own those accounts. */
  memberIds: string[];
}

export interface Quote {
  symbol: string;
  name?: string;
  currency?: string;
  price: number;
  previousClose: number | null;
  /** When the price was set (ISO). */
  time?: string;
  exchange?: string;
}

// Yahoo-style symbols: letters, digits and . - ^ = & (e.g. AAPL, RELIANCE.NS, BRK-B, ^NSEI, 500325.BO).
const TICKER = /^[A-Z0-9^][A-Z0-9.\-=&]{0,19}$/;

export function normalizeTicker(raw: string): string | null {
  const t = String(raw ?? '').trim().toUpperCase().replace(/^NSE:/, '').replace(/^BSE:/, '');
  return TICKER.test(t) ? t : null;
}

/**
 * Reads the "Shares held" field: one holding per line, "TICKER, quantity" (comma, space, tab, colon or x between).
 * Lines that don't make sense are skipped, so a half-typed field never breaks the tab.
 */
export function parseHoldings(text: unknown): Holding[] {
  if (typeof text !== 'string' || !text.trim()) return [];
  const out = new Map<string, number>();
  for (const line of text.split(/[\n;]+/)) {
    const m = line.trim().replace(/^(NSE|BSE)\s*:\s*/i, '').match(/^([A-Za-z0-9^][A-Za-z0-9.\-=&]*)(.*)$/);
    if (!m) continue;
    const ticker = normalizeTicker(m[1]);
    if (!ticker) continue;
    const num = m[2].match(/[0-9][0-9,]*(?:\.[0-9]+)?/);
    const qty = num ? Number(num[0].replace(/,/g, '')) : 0;
    out.set(ticker, (out.get(ticker) ?? 0) + (Number.isFinite(qty) ? qty : 0));
  }
  return [...out].map(([ticker, quantity]) => ({ ticker, quantity }));
}

/** Adds up holdings across the demat accounts the signed-in person may see. */
export function collectHoldings(assets: Asset[]): HoldingRow[] {
  const rows = new Map<string, HoldingRow>();
  for (const a of assets) {
    if (a.categoryId !== 'demat' || a.deletedAt) continue;
    for (const h of parseHoldings(a.fields?.holdings)) {
      const r = rows.get(h.ticker) ?? { ticker: h.ticker, quantity: 0, accounts: [], memberIds: [] };
      r.quantity += h.quantity;
      if (!r.accounts.includes(a.title)) r.accounts.push(a.title);
      for (const o of a.owners ?? []) if (!r.memberIds.includes(o.memberId)) r.memberIds.push(o.memberId);
      rows.set(h.ticker, r);
    }
  }
  return [...rows.values()].sort((x, y) => x.ticker.localeCompare(y.ticker));
}

/** Change from yesterday's close to the current price. Null when either price is missing. */
export function dayChange(q: Pick<Quote, 'price' | 'previousClose'> | null | undefined): { amount: number; percent: number } | null {
  if (!q || !(q.price > 0) || !(Number(q.previousClose) > 0)) return null;
  const prev = Number(q.previousClose);
  const amount = q.price - prev;
  return { amount: round(amount, 4), percent: round((amount / prev) * 100, 2) };
}

/**
 * Turns Yahoo Finance's chart answer (v8/finance/chart/SYMBOL?range=5d&interval=1d) into a Quote.
 * Yesterday's close is meta.previousClose when given, else the daily close before the latest bar.
 * (chartPreviousClose is the close before the whole 5-day window, so it is only used for a 1-day range.)
 */
export function parseYahooChart(json: any): Quote | null {
  const r = json?.chart?.result?.[0];
  const m = r?.meta;
  const price = Number(m?.regularMarketPrice);
  if (!m || !(price > 0)) return null;
  let prev: number | null = Number(m.previousClose) > 0 ? Number(m.previousClose) : null;
  if (prev == null) {
    const ts: number[] = Array.isArray(r.timestamp) ? r.timestamp : [];
    const closes: (number | null)[] = r.indicators?.quote?.[0]?.close ?? [];
    if (ts.length >= 2 && Number(closes[ts.length - 2]) > 0) prev = Number(closes[ts.length - 2]);
    else if (ts.length <= 1 && Number(m.chartPreviousClose) > 0) prev = Number(m.chartPreviousClose);
  }
  return {
    symbol: String(m.symbol ?? '').toUpperCase(),
    name: m.longName || m.shortName || undefined,
    currency: m.currency || undefined,
    price: round(price, 4),
    previousClose: prev != null ? round(prev, 4) : null,
    time: Number(m.regularMarketTime) > 0 ? new Date(Number(m.regularMarketTime) * 1000).toISOString() : undefined,
    exchange: m.fullExchangeName || m.exchangeName || undefined,
  };
}

/** Price with 2 decimals (more for penny stocks) and the currency's symbol; Indian digit grouping for rupees. */
export function formatPrice(value: number, currency?: string): string {
  const sym: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', JPY: '¥', CAD: 'C$', AUD: 'A$', SGD: 'S$', NZD: 'NZ$', GBp: 'GBp ' };
  const digits = Math.abs(value) < 1 && value !== 0 ? 4 : 2;
  const n = Math.abs(value).toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const s = currency ? sym[currency] ?? `${currency} ` : '';
  return `${value < 0 ? '-' : ''}${s}${n}`;
}

function round(n: number, d: number) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
