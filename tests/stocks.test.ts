import { GET, quoteOne } from '../api/quotes';
import { collectHoldings, dayChange, formatPrice, normalizeTicker, parseHoldings, parseYahooChart } from '../src/core/stocks';
import { BUILTIN_CATEGORIES } from '../src/core/categories';
import { tr } from '../src/lib/i18n';

const store = new Map<string, string>();
jest.mock('../src/lib/platform', () => ({
  kv: {
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => void store.set(k, v),
    remove: async (k: string) => void store.delete(k),
  },
}));
jest.mock('../src/lib/ai', () => ({ apiBase: () => 'https://assetsvault.vercel.app' }));
import { clearQuoteCache, getQuotes } from '../src/lib/quotes';

// Trimmed copy of a real Yahoo Finance answer (RELIANCE.NS, range=5d, 2026-12-03): the latest bar has no close yet.
const RELIANCE = {
  chart: {
    result: [
      {
        meta: { currency: 'INR', symbol: 'RELIANCE.NS', fullExchangeName: 'NSE', regularMarketTime: 1796291999, regularMarketPrice: 1335.7, longName: 'Reliance Industries Limited', chartPreviousClose: 1382.6 },
        timestamp: [1795751100, 1796010300, 1796096700, 1796183100, 1796269500],
        indicators: { quote: [{ close: [1382.5999755859375, 1383.4000244140625, 1369.0999755859375, 1349.0999755859375, null] }] },
      },
    ],
  },
};
const chart = (symbol: string, price: number, prevClose: number, currency = 'USD') => ({
  chart: { result: [{ meta: { symbol, currency, regularMarketPrice: price, regularMarketTime: 1796291999 }, timestamp: [1, 2], indicators: { quote: [{ close: [prevClose, price] }] } }] },
});

describe('Stocks: reading "Shares held"', () => {
  test('one holding per line, many separators, quantities with commas', () => {
    expect(parseHoldings('RELIANCE.NS, 50\naapl 10\nNSE:TCS : 1,000\nBRK-B\t3\n^NSEI\nINFY.NS x 25 shares')).toEqual([
      { ticker: 'RELIANCE.NS', quantity: 50 },
      { ticker: 'AAPL', quantity: 10 },
      { ticker: 'TCS', quantity: 1000 },
      { ticker: 'BRK-B', quantity: 3 },
      { ticker: '^NSEI', quantity: 0 },
      { ticker: 'INFY.NS', quantity: 25 },
    ]);
  });
  test('the same ticker twice is added up; junk lines are skipped', () => {
    expect(parseHoldings('AAPL, 5\n\n  \n!!!\naapl,2.5')).toEqual([{ ticker: 'AAPL', quantity: 7.5 }]);
    expect(parseHoldings(undefined)).toEqual([]);
    expect(parseHoldings(42)).toEqual([]);
  });
  test('ticker check', () => {
    expect(normalizeTicker(' hdfcbank.ns ')).toBe('HDFCBANK.NS');
    expect(normalizeTicker('a/b')).toBeNull();
    expect(normalizeTicker('')).toBeNull();
    expect(normalizeTicker('X'.repeat(30))).toBeNull();
  });
  test('holdings are gathered across demat accounts only, with accounts and owners', () => {
    const a = (id: string, categoryId: string, title: string, holdings: string, memberId: string, deletedAt?: string) =>
      ({ id, categoryId, title, owners: [{ memberId, percent: 100 }], fields: { holdings }, deletedAt }) as any;
    const rows = collectHoldings([
      a('1', 'demat', 'Zerodha demat', 'RELIANCE.NS, 400\nTCS.NS, 120', 'ravi'),
      a('2', 'demat', 'Groww demat', 'RELIANCE.NS, 100\nAAPL, 5', 'lakshmi'),
      a('3', 'bank', 'SBI', 'AAPL, 1000', 'ravi'),
      a('4', 'demat', 'Old', 'AAPL, 1000', 'ravi', '2026-01-01'),
    ]);
    expect(rows).toEqual([
      { ticker: 'AAPL', quantity: 5, accounts: ['Groww demat'], memberIds: ['lakshmi'] },
      { ticker: 'RELIANCE.NS', quantity: 500, accounts: ['Zerodha demat', 'Groww demat'], memberIds: ['ravi', 'lakshmi'] },
      { ticker: 'TCS.NS', quantity: 120, accounts: ['Zerodha demat'], memberIds: ['ravi'] },
    ]);
  });
  test('the demat category has the optional field, translated in every language', () => {
    const f = BUILTIN_CATEGORIES.find((c) => c.id === 'demat')!.fields.find((x) => x.key === 'holdings')!;
    expect(f.required).toBeFalsy();
    expect(f.type).toBe('multiline');
    for (const l of ['hi', 'te', 'ta', 'kn', 'es', 'fr', 'de', 'pt', 'zh'] as const) {
      expect(tr(f.label, l)).not.toBe(f.label);
      expect(tr(f.hint!, l)).not.toBe(f.hint);
      expect(tr('📈 Stocks', l)).not.toBe('📈 Stocks');
      expect(tr('Price unavailable', l)).not.toBe('Price unavailable');
    }
  });
});

describe('Stocks: prices and the change since yesterday', () => {
  test('a real Yahoo answer: yesterday is the close before the latest bar, not the 5-day-old close', () => {
    const q = parseYahooChart(RELIANCE)!;
    expect(q).toMatchObject({ symbol: 'RELIANCE.NS', currency: 'INR', price: 1335.7, previousClose: 1349.1, name: 'Reliance Industries Limited', exchange: 'NSE' });
    expect(dayChange(q)).toEqual({ amount: -13.4, percent: -0.99 });
  });
  test('previousClose in the answer wins when it is there', () => {
    const j = chart('AAPL', 200, 190);
    (j.chart.result[0].meta as any).previousClose = 195;
    expect(parseYahooChart(j)!.previousClose).toBe(195);
    expect(dayChange(parseYahooChart(j))).toEqual({ amount: 5, percent: 2.56 });
  });
  test('missing or broken answers give no quote and no change, never NaN', () => {
    expect(parseYahooChart({})).toBeNull();
    expect(parseYahooChart({ chart: { result: [{ meta: { regularMarketPrice: 0 } }] } })).toBeNull();
    const q = parseYahooChart({ chart: { result: [{ meta: { symbol: 'X', regularMarketPrice: 10 }, timestamp: [1, 2], indicators: { quote: [{ close: [null, 10] }] } }] } })!;
    expect(q.previousClose).toBeNull();
    expect(dayChange(q)).toBeNull();
    expect(dayChange(null)).toBeNull();
  });
  test('prices are shown with decimals and the currency', () => {
    expect(formatPrice(1335.7, 'INR')).toBe('₹1,335.70');
    expect(formatPrice(-13.4, 'INR')).toBe('-₹13.40');
    expect(formatPrice(0.1234, 'USD')).toBe('$0.1234');
    expect(formatPrice(12, 'CHF')).toBe('CHF 12.00');
    expect(formatPrice(510000, 'INR')).toBe('₹5,10,000.00');
    expect(formatPrice(510000, 'USD')).toBe('$510,000.00');
  });
});

describe('Stocks: the /api/quotes server', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });
  test('sends only ticker symbols to Yahoo and returns quotes, cached at the edge', async () => {
    const asked: string[] = [];
    global.fetch = jest.fn(async (url: any) => {
      asked.push(String(url));
      if (String(url).includes('NOPE')) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify(chart('AAPL', 200, 190)), { status: 200 });
    }) as any;
    const r = await GET(new Request('https://assetsvault.vercel.app/api/quotes?symbols=aapl,NOPE,bad/one,AAPL'));
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toContain('s-maxage=300');
    const j: any = await r.json();
    expect(j.quotes.AAPL).toMatchObject({ symbol: 'AAPL', price: 200, previousClose: 190 });
    expect(j.quotes.NOPE).toBeNull();
    expect(Object.keys(j.quotes)).toEqual(['AAPL', 'NOPE']);
    expect(asked).toHaveLength(2);
    for (const u of asked) expect(u).toMatch(/^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/(AAPL|NOPE)\?range=5d&interval=1d$/);
  });
  test('tries the second Yahoo host, and says 502 (not cached) when the feed is down', async () => {
    let n = 0;
    global.fetch = jest.fn(async (url: any) => {
      n++;
      if (String(url).startsWith('https://query1')) return new Response('busy', { status: 429 });
      return new Response(JSON.stringify(chart('AAPL', 50, 40)), { status: 200 });
    }) as any;
    expect((await quoteOne('AAPL'))!.price).toBe(50);
    expect(n).toBe(2);
    global.fetch = jest.fn(async () => {
      throw new Error('offline');
    }) as any;
    const r = await GET(new Request('https://assetsvault.vercel.app/api/quotes?symbols=AAPL'));
    expect(r.status).toBe(502);
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
  test('refuses other websites and empty requests', async () => {
    expect((await GET(new Request('https://assetsvault.vercel.app/api/quotes?symbols=AAPL', { headers: { origin: 'https://evil.example' } }))).status).toBe(403);
    expect((await GET(new Request('https://assetsvault.vercel.app/api/quotes?symbols=,,'))).status).toBe(400);
  });
});

describe('Stocks: prices on this device', () => {
  beforeEach(async () => {
    await clearQuoteCache();
  });
  const ok = (quotes: any) => jest.fn(async () => new Response(JSON.stringify({ quotes }), { status: 200 })) as any;
  test('fresh prices are reused for 5 minutes, then fetched again', async () => {
    let t = Date.parse('2026-12-04T05:00:00Z');
    const now = () => t;
    const f1 = ok({ AAPL: { symbol: 'AAPL', price: 200, previousClose: 190 } });
    expect((await getQuotes(['AAPL'], { fetcher: f1, now })).quotes.AAPL!.price).toBe(200);
    expect(f1).toHaveBeenCalledWith('https://assetsvault.vercel.app/api/quotes?symbols=AAPL', expect.anything());
    const f2 = ok({ AAPL: { symbol: 'AAPL', price: 201, previousClose: 190 } });
    t += 60_000;
    expect((await getQuotes(['AAPL'], { fetcher: f2, now })).quotes.AAPL!.price).toBe(200);
    expect(f2).not.toHaveBeenCalled();
    t += 5 * 60_000;
    expect((await getQuotes(['AAPL'], { fetcher: f2, now })).quotes.AAPL!.price).toBe(201);
  });
  test('when the feed is down: last saved price is shown and marked; with none it is unavailable, not blank', async () => {
    const now = () => Date.parse('2026-12-04T05:00:00Z');
    await getQuotes(['AAPL'], { fetcher: ok({ AAPL: { symbol: 'AAPL', price: 200, previousClose: 190 } }), now });
    const down = jest.fn(async () => {
      throw new Error('offline');
    }) as any;
    const r = await getQuotes(['AAPL', 'TCS.NS'], { fetcher: down, now, force: true });
    expect(r.offline).toBe(true);
    expect(r.stale).toBe(true);
    expect(r.quotes.AAPL!.price).toBe(200);
    expect(r.fetchedAt.AAPL).toBe('2026-12-04T05:00:00.000Z');
    expect(r.quotes['TCS.NS']).toBeNull();
  });
  test('log out forgets saved prices', async () => {
    await getQuotes(['AAPL'], { fetcher: ok({ AAPL: { symbol: 'AAPL', price: 200, previousClose: 190 } }) });
    expect(store.size).toBe(1);
    await clearQuoteCache();
    expect(store.size).toBe(0);
  });
});
