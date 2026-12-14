// Region on this device: the saved "dates and numbers" override, and first-sign-in detection.
import { detectRegion, deviceSignals, isRegionCode, RegionCode, setRegionOverride } from '../core/region';
import { apiBase } from './ai';
import { kv } from './platform';

export const REGION_OVERRIDE_KEY = 'av.region.override';

/** Loads this device's own choice (Settings > You) at start-up. */
export async function loadRegionOverride() {
  try {
    const v = await kv.get(REGION_OVERRIDE_KEY);
    setRegionOverride(isRegionCode(v) ? v : undefined);
  } catch {
    setRegionOverride(undefined);
  }
}

/** Saves (or clears, with undefined) this device's own region for dates and numbers. */
export async function saveRegionOverride(r: RegionCode | undefined) {
  setRegionOverride(r);
  if (r) await kv.set(REGION_OVERRIDE_KEY, r);
  else await kv.remove(REGION_OVERRIDE_KEY);
}

/** Country the site's server sees for this visitor (Vercel's x-vercel-ip-country), or null. Never waits more than 2.5 s. */
export async function serverCountry(timeoutMs = 2500): Promise<string | null> {
  try {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    const timer = setTimeout(() => ctl?.abort(), timeoutMs);
    const r = await fetch(`${apiBase()}/api/geo`, { cache: 'no-store', signal: ctl?.signal });
    clearTimeout(timer);
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return null;
    const j = await r.json();
    return typeof j?.country === 'string' && /^[A-Z]{2}$/i.test(j.country) ? j.country.toUpperCase() : null;
  } catch {
    return null;
  }
}

/** Region for a new family vault: device time zone and language first; the server is asked only when they don't settle it. */
export async function detectRegionNow(): Promise<ReturnType<typeof detectRegion>> {
  const dev = deviceSignals();
  const quick = detectRegion(dev);
  if (quick.source === 'timezone' || (quick.source === 'language' && quick.region === 'IN')) return quick;
  return detectRegion({ ...dev, country: await serverCountry() });
}
