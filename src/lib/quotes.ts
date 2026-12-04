// Gets stock prices for the Stocks tab from the app's own server (/api/quotes), keeps the last good answer
// on this device, and falls back to it (marked with its time) when the feed can't be reached.
import type { Quote } from '../core/stocks';
import { apiBase } from './ai';
import { kv } from './platform';

const KEY = 'av.quotes.v1';
const FRESH_MS = 5 * 60 * 1000;

interface Cached {
  quote: Quote;
  at: string; // when we fetched it
}

export interface QuoteResult {
  quotes: Record<string, Quote | null>;
  /** When each shown quote was fetched (ISO). */
  fetchedAt: Record<string, string>;
  /** True when some prices are from an earlier fetch because the feed failed now. */
  stale: boolean;
  /** True when the feed could not be reached at all this time. */
  offline: boolean;
}

async function readCache(): Promise<Record<string, Cached>> {
  try {
    return JSON.parse((await kv.get(KEY)) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export async function getQuotes(symbols: string[], opts: { force?: boolean; fetcher?: typeof fetch; now?: () => number } = {}): Promise<QuoteResult> {
  const now = opts.now ?? Date.now;
  const fetcher = opts.fetcher ?? fetch;
  const cache = await readCache();
  const out: QuoteResult = { quotes: {}, fetchedAt: {}, stale: false, offline: false };
  const need = opts.force ? symbols : symbols.filter((s) => !cache[s] || now() - Date.parse(cache[s].at) > FRESH_MS);
  let live: Record<string, Quote | null> = {};
  if (need.length) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetcher(`${apiBase()}/api/quotes?symbols=${need.map(encodeURIComponent).join(',')}`, { signal: ctl.signal });
      const j: any = await r.json().catch(() => ({}));
      live = j && typeof j.quotes === 'object' && j.quotes ? j.quotes : {};
      if (!r.ok && !Object.values(live).some(Boolean)) out.offline = true;
    } catch {
      out.offline = true;
    } finally {
      clearTimeout(timer);
    }
  }
  const at = new Date(now()).toISOString();
  for (const s of symbols) {
    const q = live[s];
    if (q && q.price > 0) {
      out.quotes[s] = q;
      out.fetchedAt[s] = at;
      cache[s] = { quote: q, at };
    } else if (cache[s]) {
      out.quotes[s] = cache[s].quote;
      out.fetchedAt[s] = cache[s].at;
      if (need.includes(s)) out.stale = true;
    } else {
      out.quotes[s] = null;
    }
  }
  await kv.set(KEY, JSON.stringify(cache));
  return out;
}

/** Forget saved prices (on log out). */
export async function clearQuoteCache() {
  await kv.remove(KEY);
}
