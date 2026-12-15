// Statement forwarding webhook (plan section 12e). The mail provider's inbound feature (Brevo, Postmark or
// Resend) posts each email sent to <alias>@<INBOUND_EMAIL_DOMAIN> here. The request must carry the shared secret
// INBOUND_EMAIL_SECRET (header x-inbound-secret, Authorization: Bearer, Basic auth password, or ?secret=).
// The service key is used only on the server, to find the family by its alias and to store the figures.
// Rules (src/core/inbound.ts): unknown address 404, sender not an adult member 403, 30 per family per hour 429.
// Nothing is applied: each forwarded statement waits under "Needs you" for an admin.
import { handleInbound, InboundEmail, InboundRow } from '../src/core/inbound';
import type { Member } from '../src/core/types';
import { json } from './_mail';

const SB_URL = () => process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = () => process.env.SUPABASE_SERVICE_ROLE_KEY;
const SECRET = () => process.env.INBOUND_EMAIL_SECRET;
const DOMAIN = () => (process.env.INBOUND_EMAIL_DOMAIN || process.env.EXPO_PUBLIC_INBOUND_DOMAIN || '').toLowerCase();

function sameSecret(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function secretFrom(req: Request): string {
  const h = req.headers;
  const direct = h.get('x-inbound-secret') ?? h.get('x-webhook-secret');
  if (direct) return direct;
  const auth = h.get('authorization') ?? '';
  const bearer = /^Bearer\s+(.+)$/i.exec(auth);
  if (bearer) return bearer[1].trim();
  const basic = /^Basic\s+(.+)$/i.exec(auth);
  if (basic) {
    const decoded = Buffer.from(basic[1], 'base64').toString('utf8');
    return decoded.slice(decoded.indexOf(':') + 1);
  }
  return new URL(req.url).searchParams.get('secret') ?? '';
}

const list = (v: unknown): string[] => {
  if (!v) return [];
  if (Array.isArray(v)) return v.flatMap((x) => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? [String((x as any).Email ?? (x as any).email ?? (x as any).Address ?? (x as any).address ?? '')] : []));
  return String(v).split(',');
};

/** Postmark, Brevo (items[0]) and Resend inbound payloads, as one shape. */
export function normalize(body: any): InboundEmail {
  const m = Array.isArray(body?.items) ? body.items[0] : body?.data ?? body;
  const to = [...list(m?.To ?? m?.to), ...list(m?.OriginalRecipient), ...list(m?.Recipients ?? m?.recipients), ...list(m?.ToFull)];
  const fromRaw = m?.FromFull?.Email ?? m?.From?.Address ?? m?.from?.address ?? m?.From ?? m?.from ?? '';
  const atts = (m?.Attachments ?? m?.attachments ?? []) as any[];
  return {
    to,
    from: typeof fromRaw === 'string' ? fromRaw : String(fromRaw?.email ?? ''),
    subject: String(m?.Subject ?? m?.subject ?? '').slice(0, 300),
    text: String(m?.TextBody ?? m?.RawTextBody ?? m?.text ?? m?.ExtractedMarkdownMessage ?? '').slice(0, 200_000),
    date: m?.Date ? new Date(m.Date).toISOString() : m?.created_at ?? undefined,
    attachments: atts
      .filter((a) => a && (a.Content ?? a.content))
      .slice(0, 5)
      .map((a) => ({ filename: String(a.Name ?? a.filename ?? 'attachment'), mimeType: String(a.ContentType ?? a.content_type ?? a.contentType ?? 'application/octet-stream'), bytes: new Uint8Array(Buffer.from(String(a.Content ?? a.content), 'base64')) })),
  };
}

export async function POST(req: Request) {
  const secret = SECRET();
  const url = SB_URL();
  const key = SERVICE_KEY();
  const domain = DOMAIN();
  if (!secret || !url || !key || !domain) return json({ error: 'statement forwarding is not set up' }, 503);
  if (!sameSecret(secretFrom(req), secret)) return json({ error: 'forbidden' }, 401);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad request' }, 400);
  }
  const headers = { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' };
  const rest = (path: string, init?: RequestInit) => fetch(`${url}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init?.headers ?? {}) } });
  const r = await handleInbound(normalize(body), domain, {
    async findHousehold(alias) {
      const h = await rest(`households?select=id&data->settings->>inboundAlias=eq.${encodeURIComponent(alias)}&limit=1`);
      const rows = h.ok ? ((await h.json()) as { id: string }[]) : [];
      if (!rows[0]) return undefined;
      const m = await rest(`members?select=data&household_id=eq.${encodeURIComponent(rows[0].id)}`);
      const members = m.ok ? ((await m.json()) as { data: Member }[]).map((x) => x.data) : [];
      return { id: rows[0].id, members };
    },
    async countSince(householdId, since) {
      const c = await rest(`inbound_statements?select=id&household_id=eq.${encodeURIComponent(householdId)}&created_at=gte.${encodeURIComponent(since)}`, { headers: { prefer: 'count=exact', range: '0-0' } });
      const total = Number((c.headers.get('content-range') ?? '').split('/')[1]);
      return Number.isFinite(total) ? total : 0;
    },
    async insert(row: InboundRow) {
      const res = await rest('inbound_statements', { method: 'POST', body: JSON.stringify({ id: row.id, household_id: row.householdId, data: row }), headers: { prefer: 'return=minimal' } });
      if (!res.ok) throw new Error(`could not store the statement (${res.status})`);
    },
  });
  return json(r.body, r.status);
}
