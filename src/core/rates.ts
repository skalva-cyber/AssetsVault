// Live exchange rates and metal spot prices from a free, key-less public feed (fawazahmed0 currency-api,
// daily, published on jsDelivr with a Cloudflare Pages mirror). Only currency codes are sent, never family data.
import { TROY_OUNCE_G } from './service';
import type { VaultService } from './service';
import type { Asset, MetalRates } from './types';
import { formatMoney } from './util';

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

// ---------------------------------------------------------------- rate-spike nudge (plan section 12e)


/** Gold or silver moving more than this since the family's saved rate shows the "re-value" banner. */
export const SPIKE_THRESHOLD = 0.02;

export interface MetalSpike {
  metal: 'Gold' | 'Silver';
  key: 'gold24' | 'silver';
  from: number;
  to: number;
  /** Signed change in percent, one decimal (e.g. 2.1 or -3.4). */
  changePct: number;
  items: Asset[];
  /** Estimated change in the family's value for these items at the new rate. */
  delta: number;
  /** Identifies this spike so a dismissal hides only this one. */
  id: string;
  message: string;
}

/** Jewellery, coins and bars valued by weight for a metal (the items a rate change moves). */
export function weightItems(svc: VaultService, metal: 'Gold' | 'Silver'): Asset[] {
  return svc.visibleAssets().filter((a) => (a.categoryId === 'jewelry' || a.categoryId === 'tpl_jewellery_stock') && Number(a.fields.weight ?? 0) > 0 && String(a.fields.metal ?? 'Gold') === metal);
}

/**
 * Compares today's spot prices with the rates the family last saved. A move of more than 2% (up or down) in gold
 * or silver, when the family has jewellery of that metal valued by weight, gives a banner. Dismissed ones stay hidden.
 */
export function metalSpikes(svc: VaultService, today: LiveRates['metals'], opts: { includeDismissed?: boolean } = {}): MetalSpike[] {
  const saved = svc.household?.settings.metalRates;
  if (!saved) return [];
  const dismissed = new Set(svc.household?.settings.nudges?.dismissed ?? []);
  const out: MetalSpike[] = [];
  for (const [metal, key] of [['Gold', 'gold24'], ['Silver', 'silver']] as const) {
    const from = saved[key];
    const to = today[key];
    if (!from || !to) continue;
    const change = (to - from) / from;
    if (Math.abs(change) <= SPIKE_THRESHOLD) continue;
    const items = weightItems(svc, metal);
    if (!items.length) continue;
    const id = `${metal}:${to}`;
    if (dismissed.has(id) && !opts.includeDismissed) continue;
    const next: MetalRates = { ...saved, [key]: to };
    const delta = Math.round(items.reduce((s, a) => s + ((svc.estimateValue(a, next)?.value ?? 0) - (svc.estimateValue(a, saved)?.value ?? 0)), 0));
    const pct = Math.round(change * 1000) / 10;
    const up = pct > 0;
    const word = metal.toLowerCase();
    out.push({
      metal,
      key,
      from,
      to,
      changePct: pct,
      items,
      delta,
      id,
      message: `${metal} is ${up ? 'up' : 'down'} ${Math.abs(pct)}% since you last valued your ${word} (${formatMoney(from)} → ${formatMoney(to)} per gram). Your ${items.length} ${word} item${items.length === 1 ? '' : 's'} may be worth ${formatMoney(Math.abs(delta))} ${up ? 'more' : 'less'}.`,
    });
  }
  return out;
}

/** What "Re-value jewellery at today's rate" would change: each item's value now and at the new rate. */
export function revaluePreview(svc: VaultService, today: LiveRates['metals']): { asset: Asset; from: number; to: number }[] {
  const next: MetalRates = { ...(svc.household?.settings.metalRates ?? {}), ...clean(today) };
  return svc
    .visibleAssets()
    .filter((a) => svc.canEditAsset(a))
    .map((a) => ({ asset: a, from: svc.valueInBase(a), to: svc.estimateValue(a, next)?.value }))
    .filter((r): r is { asset: Asset; from: number; to: number } => r.to != null && Math.abs(r.to - r.from) >= 1);
}

function clean(m: LiveRates['metals']): Partial<MetalRates> {
  return Object.fromEntries(Object.entries(m).filter(([, v]) => typeof v === 'number' && v > 0));
}

/** Saves today's rates, re-values every jewellery item in one step and sends the family one grouped email. */
export async function applyRevalue(svc: VaultService, today: LiveRates['metals'], source = RATE_SOURCE_NAME): Promise<number> {
  await svc.setMetalRates({ ...clean(today), source });
  const n = await svc.revalueFromRates();
  await svc.flushAll();
  return n;
}

/** Hides one spike banner (until the rate moves to a different value). */
export async function dismissSpike(svc: VaultService, id: string) {
  const cur = svc.household?.settings.nudges?.dismissed ?? [];
  await svc.updateSettings({ nudges: { ...(svc.household?.settings.nudges ?? {}), dismissed: [...cur.filter((x) => x !== id), id].slice(-20) } });
}
