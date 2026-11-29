// AssetsVault sign-in code sender (Vercel Function). Emails the 6-digit sign-in code to the person's real inbox,
// so the code is no longer shown on screen. Two ways to send, set in the Vercel project's environment variables:
//   1. Gmail:  GMAIL_USER + GMAIL_APP_PASSWORD (a Google "app password", not the normal password).
//   2. Brevo:  BREVO_API_KEY + BREVO_FROM (free, 300 emails a day; BREVO_FROM must be a sender verified in Brevo).
//   3. Resend: RESEND_API_KEY + RESEND_FROM (needs a verified sending domain to reach other people's inboxes).
// With neither set, GET reports { enabled: false } and the app keeps its offline in-app mailbox.
// Only a fixed message with a 6-digit code can be sent, only from this site, and each address is rate-limited.
import nodemailer from 'nodemailer';

const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/;
const CODE_RE = /^\d{6}$/;
const LIMIT = 5; // codes per address per window
const WINDOW_MS = 10 * 60_000;
const recent = new Map<string, number[]>();

type Provider = 'gmail' | 'brevo' | 'resend' | null;
// Accept the common misspelling "BRAVO_" too, so a typo in the Vercel settings still works.
const BREVO_KEY = () => process.env.BREVO_API_KEY || process.env.BRAVO_API_KEY;
const BREVO_SENDER = () => process.env.BREVO_FROM || process.env.BRAVO_FROM;
function provider(): Provider {
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) return 'gmail';
  if (BREVO_KEY() && BREVO_SENDER()) return 'brevo';
  if (process.env.RESEND_API_KEY && process.env.RESEND_FROM) return 'resend';
  return null;
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

function sameSite(req: Request) {
  const origin = req.headers.get('origin');
  if (!origin) return true; // the installed desktop app sends no Origin
  try {
    const o = new URL(origin).host;
    return o === new URL(req.url).host || o.endsWith('.vercel.app') || o === 'localhost' || o.startsWith('localhost:');
  } catch {
    return false;
  }
}

/** True when this address has asked for too many codes recently (per server instance). */
export function rateLimited(email: string, now = Date.now()) {
  const list = (recent.get(email) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= LIMIT) {
    recent.set(email, list);
    return true;
  }
  list.push(now);
  recent.set(email, list);
  return false;
}

export function message(code: string) {
  const subject = `${code} is your AssetsVault sign-in code`;
  const text = `Your AssetsVault sign-in code is ${code}.\n\nIt expires in 10 minutes. If you did not try to sign in, you can ignore this email.`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1f2937">
<p>Your AssetsVault sign-in code is</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px;margin:12px 0">${code}</p>
<p>It expires in 10 minutes. If you did not try to sign in, you can ignore this email.</p></div>`;
  return { subject, text, html };
}

export async function GET() {
  return json({ enabled: provider() !== null });
}

export async function POST(req: Request) {
  if (!sameSite(req)) return json({ error: 'forbidden' }, 403);
  const p = provider();
  if (!p) return json({ error: 'email sending is not set up' }, 503);
  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad request' }, 400);
  }
  const email = String(body?.email ?? '').trim().toLowerCase();
  const code = String(body?.code ?? '');
  if (!EMAIL_RE.test(email) || email.length > 254 || !CODE_RE.test(code)) return json({ error: 'bad request' }, 400);
  if (rateLimited(email)) return json({ error: 'Too many codes. Wait 10 minutes and try again.' }, 429);
  const { subject, text, html } = message(code);
  try {
    if (p === 'gmail') {
      const t = nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } });
      await t.sendMail({ from: `AssetsVault <${process.env.GMAIL_USER}>`, to: email, subject, text, html });
    } else if (p === 'brevo') {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': String(BREVO_KEY()), 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: { name: 'AssetsVault', email: BREVO_SENDER() }, to: [{ email }], subject, textContent: text, htmlContent: html }),
      });
      if (!r.ok) {
        let why = '';
        try {
          why = String((await r.json()).message ?? '').slice(0, 200);
        } catch {}
        throw new Error(`brevo ${r.status} ${why}`.trim());
      }
    } else {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: process.env.RESEND_FROM, to: [email], subject, text, html }),
      });
      if (!r.ok) throw new Error(`resend ${r.status}`);
    }
  } catch (e) {
    const why = (e as Error).message;
    console.error('send-code failed', why);
    // The provider's reason (never the key) helps the owner fix the setup.
    return json({ error: 'Could not send the email. Try again.', detail: why.slice(0, 240) }, 502);
  }
  return json({ sent: true });
}
