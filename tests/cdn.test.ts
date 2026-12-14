// The on-device AI and the photo reader come from a CDN. When it is blocked, the app must fall back to its rules
// within seconds, not after the 45-second AI time-out.
import { cdnReachable, resetCdnCheck } from '../src/lib/cdn';

const URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2/package.json';

describe('CDN check before loading the AI model or photo reader', () => {
  beforeEach(() => resetCdnCheck());

  test('a CDN that answers is used, and the answer is remembered', async () => {
    const f = jest.fn().mockResolvedValue({ ok: true });
    expect(await cdnReachable(URL, { fetchImpl: f as any })).toBe(true);
    expect(await cdnReachable(URL, { fetchImpl: f as any })).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][1]).toMatchObject({ method: 'HEAD', mode: 'no-cors' });
  });

  test('a blocked CDN (request refused) is reported at once', async () => {
    const f = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await cdnReachable(URL, { fetchImpl: f as any })).toBe(false);
  });

  test('a CDN that never answers gives up after the short time-out, and is retried a minute later', async () => {
    let t = 0;
    const hang = jest.fn((_u: string, init: RequestInit) => new Promise((_res, rej) => init.signal?.addEventListener('abort', () => rej(new Error('aborted')))));
    const start = Date.now();
    expect(await cdnReachable(URL, { fetchImpl: hang as any, timeoutMs: 50, now: () => t })).toBe(false);
    expect(Date.now() - start).toBeLessThan(2000);
    // Within the minute: remembered, no new request.
    t = 30_000;
    expect(await cdnReachable(URL, { fetchImpl: hang as any, timeoutMs: 50, now: () => t })).toBe(false);
    expect(hang).toHaveBeenCalledTimes(1);
    // After the minute: checked again.
    t = 61_000;
    const ok = jest.fn().mockResolvedValue({});
    expect(await cdnReachable(URL, { fetchImpl: ok as any, now: () => t })).toBe(true);
  });

  test('two callers at the same moment share one request', async () => {
    const f = jest.fn().mockResolvedValue({});
    const [a, b] = await Promise.all([cdnReachable(URL, { fetchImpl: f as any }), cdnReachable(URL, { fetchImpl: f as any })]);
    expect(a && b).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
