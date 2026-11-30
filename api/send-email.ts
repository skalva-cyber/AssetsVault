// AssetsVault family change emails in cloud mode (Vercel Function). The signed-in person's Supabase session
// is checked with Supabase itself, and the recipients must be members of a household that person belongs to
// (read through Row Level Security with their own token), so it cannot be used to email anyone else.
// Sends through the same provider as the sign-in codes (Gmail, Brevo or Resend; see api/_mail.ts).
import { Attachment, json, provider, sameSite, sendMail } from './_mail';

const SB_URL = () => process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const SB_KEY = () => process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const LIMIT = 200; // emails per signed-in person per hour (per server instance)
const sent = new Map<string, number[]>();

function limited(user: string, now = Date.now()) {
  const list = (sent.get(user) ?? []).filter((t) => now - t < 3_600_000);
  list.push(now);
  sent.set(user, list);
  return list.length > LIMIT;
}

export async function GET() {
  return json({ enabled: provider() !== null && !!SB_URL() && !!SB_KEY() });
}

export async function POST(req: Request) {
  if (!sameSite(req)) return json({ error: 'forbidden' }, 403);
  const p = provider();
  const url = SB_URL();
  const key = SB_KEY();
  if (!p || !url || !key) return json({ error: 'email sending is not set up' }, 503);
  const auth = req.headers.get('authorization') ?? '';
  if (!/^Bearer\s+\S+/.test(auth)) return json({ error: 'not signed in' }, 401);
  const who = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, authorization: auth } });
  if (!who.ok) return json({ error: 'not signed in' }, 401);
  const user = await who.json();
  let msg: any;
  try {
    msg = await req.json();
  } catch {
    return json({ error: 'bad request' }, 400);
  }
  const acc = await fetch(`${url}/rest/v1/household_access?select=email`, { headers: { apikey: key, authorization: auth } });
  if (!acc.ok) return json({ error: 'could not check recipients' }, 500);
  const allowed = new Set(((await acc.json()) as { email: string }[]).map((r) => r.email.toLowerCase()));
  // Demo-family addresses (example.com/.org/.net) never get real email.
  const to = [...new Set((Array.isArray(msg?.to) ? msg.to : []).map((e: unknown) => String(e).trim().toLowerCase()))].filter((e) => allowed.has(e as string) && !/@example\.(com|org|net)$/i.test(e as string)) as string[];
  if (!to.length) return json({ error: 'No permitted recipients' }, 400);
  if (limited(String(user.id))) return json({ error: 'Too many emails. Try again later.' }, 429);
  const subject = String(msg.subject ?? '').slice(0, 300);
  const text = String(msg.text ?? '').slice(0, 100_000);
  const html = msg.html ? String(msg.html).slice(0, 300_000) : undefined;
  const attachments: Attachment[] = (Array.isArray(msg.attachments) ? msg.attachments : [])
    .filter((a: any) => a?.base64)
    .map((a: any) => ({ filename: String(a.filename ?? 'attachment'), base64: String(a.base64), mimeType: a.mimeType }));
  try {
    await sendMail(p, { to, subject, text, html, attachments });
  } catch (e) {
    const why = (e as Error).message;
    console.error('send-email failed', why);
    return json({ error: 'Could not send the email.', detail: why.slice(0, 240) }, 502);
  }
  return json({ sent: true, to });
}
