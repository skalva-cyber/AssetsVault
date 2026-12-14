// Country of the visitor as Vercel's edge sees it (x-vercel-ip-country), used only to suggest a region
// (United States, India or Global) when a family vault is first created and the device's own time zone and
// language don't settle it. Returns only the 2-letter country: no IP address, city or other location is sent or kept.

export function countryFrom(headers: Headers): string | null {
  const c = (headers.get('x-vercel-ip-country') ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : null;
}

export async function GET(req: Request) {
  return new Response(JSON.stringify({ country: countryFrom(req.headers) }), { headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' } });
}
