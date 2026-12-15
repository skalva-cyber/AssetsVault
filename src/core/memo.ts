// Small keyed cache for figures that are costly to rebuild on every screen draw (plan section 2b):
// the 12-month net-worth series, country totals and the consolidated view. The key carries the data version,
// the exchange rates and the family currency, so any change to assets, rates or currency gives a fresh result.

export class Memo {
  private stamp = '';
  private hits = new Map<string, unknown>();
  /** How many results were rebuilt (for tests). */
  misses = 0;

  /** Returns the cached value for `key` under `stamp`, or builds it. A new stamp empties the cache. */
  get<T>(stamp: string, key: string, build: () => T): T {
    if (stamp !== this.stamp) {
      this.stamp = stamp;
      this.hits.clear();
    }
    if (this.hits.has(key)) return this.hits.get(key) as T;
    const v = build();
    this.misses++;
    this.hits.set(key, v);
    return v;
  }

  clear() {
    this.stamp = '';
    this.hits.clear();
  }
}

/** A short, stable fingerprint of the exchange-rate table (order-independent). */
export function fxFingerprint(rates: Record<string, number> | undefined): string {
  if (!rates) return '-';
  return Object.keys(rates)
    .sort()
    .map((k) => `${k}=${rates[k]}`)
    .join(',');
}

/** Long lists (activity, emails) are shown 50 at a time, with a "Show more" button (plan section 2b). */
export const PAGE_SIZE = 50;

/** The first `pages` pages of a list, and whether more remain. */
export function firstPages<T>(list: T[], pages: number, size = PAGE_SIZE): { shown: T[]; more: number } {
  const n = Math.max(1, pages) * size;
  return { shown: list.slice(0, n), more: Math.max(0, list.length - n) };
}
