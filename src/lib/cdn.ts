// Quick check that the CDN serving the on-device AI model and the photo reader (cdn.jsdelivr.net) can be reached.
// Office networks and strict privacy browsers often block it; then the app goes straight to its built-in rules
// instead of waiting up to 45 seconds for a download that will never finish.

const PROBE_MS = 4000;
/** A failed check is retried after this long (the person may have changed networks). */
const RETRY_MS = 60_000;

let known: { ok: boolean; at: number } | undefined;
let pending: Promise<boolean> | undefined;

/** Resolves true when `url` answers within 4 seconds. Never throws. Results are remembered (failures for a minute). */
export function cdnReachable(url: string, opts: { fetchImpl?: typeof fetch; timeoutMs?: number; now?: () => number } = {}): Promise<boolean> {
  const now = opts.now ?? Date.now;
  if (known && (known.ok || now() - known.at < RETRY_MS)) return Promise.resolve(known.ok);
  if (pending) return pending;
  const f = opts.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!f) return Promise.resolve(false);
  const ms = opts.timeoutMs ?? PROBE_MS;
  pending = new Promise<boolean>((resolve) => {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : undefined;
    const timer = setTimeout(() => {
      ctrl?.abort();
      resolve(false);
    }, ms);
    // 'no-cors' HEAD: we only need to know the server answered, not to read the reply.
    f(url, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: ctrl?.signal } as RequestInit).then(
      () => {
        clearTimeout(timer);
        resolve(true);
      },
      () => {
        clearTimeout(timer);
        resolve(false);
      },
    );
  }).then((ok) => {
    known = { ok, at: now() };
    pending = undefined;
    return ok;
  });
  return pending;
}

/** For tests. */
export function resetCdnCheck() {
  known = undefined;
  pending = undefined;
}
