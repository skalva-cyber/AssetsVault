// Stock quotes for the Stocks tab (Vercel Function). Free and key-less: Yahoo Finance's public chart endpoint,
// fetched here on the server because browsers can't call it directly (no CORS). Only ticker symbols are sent,
// never names, quantities or any other family data. Answers are cached for 5 minutes at the edge.
import { normalizeTicker, parseYahooChart, Quote } from '../src/core/stocks';

const HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const MAX = 40;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function json(data: unknown, status = 200, cache = 'no-store') {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } });
}

function sameSite(req: Request) {
  const origin = req.headers.get('origin');
  if (!origin) return true; // same-origin GETs and the installed desktop app send no Origin
  try {
    const o = new URL(origin).host;
    return o === new URL(req.url).host || o.endsWith('.vercel.app') || o === 'localhost' || o.startsWith('localhost:');
  } catch {
    return false;
  }
}

export async function quoteOne(symbol: string, fetcher: typeof fetch = fetch): Promise<Quote | null> {
  for (const host of HOSTS) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetcher(`${host}/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: ctl.signal });
      if (r.status === 404) return null; // unknown ticker: no point asking the other host
      if (!r.ok) continue;
      const q = parseYahooChart(await r.json());
      if (q) return { ...q, symbol };
    } catch {
      // try the next host
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export async function GET(req: Request) {
  if (!sameSite(req)) return json({ error: 'Not allowed' }, 403);
  const raw = new URL(req.url).searchParams.get('symbols') ?? '';
  const symbols = [...new Set(raw.split(',').map((s) => normalizeTicker(s)).filter((s): s is string => !!s))].slice(0, MAX);
  if (!symbols.length) return json({ error: 'Give one or more ticker symbols, e.g. ?symbols=AAPL,RELIANCE.NS' }, 400);
  const got = await Promise.all(symbols.map((s) => quoteOne(s)));
  const quotes: Record<string, Quote | null> = Object.fromEntries(symbols.map((s, i) => [s, got[i]]));
  const any = got.some(Boolean);
  return json(
    { source: 'Yahoo Finance (may be delayed)', fetchedAt: new Date().toISOString(), quotes },
    any ? 200 : 502,
    any ? 'public, max-age=60, s-maxage=300, stale-while-revalidate=600' : 'no-store',
  );
}
