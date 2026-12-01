// Live exchange rates and metal spot prices from a free, key-less public feed (fawazahmed0 currency-api,
// daily, published on jsDelivr with a Cloudflare Pages mirror). Only currency codes are sent, never family data.
import { TROY_OUNCE_G } from './service';

export const RATE_SOURCES = (base: string) => [
  `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${base.toLowerCase()}.json`,
  `https://latest.currency-api.pages.dev/v1/currencies/${base.toLowerCase()}.json`,
];
export const RATE_SOURCE_NAME = 'currency-api (daily reference rates)';

export interface LiveRates {
  date: string;
  /** 1 unit of each currency = x family currency. */
  fx: Record<string, number>;
  /** Spot price per gram in the family currency. */
  metals: { gold24?: number; silver?: number; platinum?: number };
}

/** Turns the feed's "1 base = n units" table into what the app stores. */
export function parseRates(json: any, base: string, wanted: string[]): LiveRates {
  const table = json?.[base.toLowerCase()];
  if (!table || typeof table !== 'object') throw new Error('The rates service sent something unexpected');
  const fx: Record<string, number> = {};
  for (const c of wanted) {
    const n = Number(table[c.toLowerCase()]);
    if (c !== base && n > 0) fx[c] = Math.round((1 / n) * 1e6) / 1e6;
  }
  const perGram = (code: string) => {
    const n = Number(table[code]);
    return n > 0 ? Math.round((1 / n / TROY_OUNCE_G) * 100) / 100 : undefined;
  };
  return { date: String(json.date ?? ''), fx, metals: { gold24: perGram('xau'), silver: perGram('xag'), platinum: perGram('xpt') } };
}

export async function fetchLiveRates(base: string, wanted: string[], fetcher: typeof fetch = fetch): Promise<LiveRates> {
  let last: unknown;
  for (const url of RATE_SOURCES(base)) {
    try {
      const r = await fetcher(url);
      if (!r.ok) throw new Error(`Rates service answered ${r.status}`);
      return parseRates(await r.json(), base, wanted);
    } catch (e) {
      last = e;
    }
  }
  throw new Error(`Could not get today's rates. Check the internet connection, or type them in. (${(last as Error)?.message ?? ''})`);
}
