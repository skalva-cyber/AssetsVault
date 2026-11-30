// Shared mail sender for the Vercel functions (sign-in codes and family change emails).
// Providers, first one configured wins: Gmail app password, Brevo, Resend. Keys never leave the server.
import nodemailer from 'nodemailer';

export type Provider = 'gmail' | 'brevo' | 'resend' | null;
export type Attachment = { filename: string; base64: string; mimeType?: string };
export type Mail = { to: string[]; subject: string; text: string; html?: string; attachments?: Attachment[] };

// Accept the common misspelling "BRAVO_" too, so a typo in the Vercel settings still works.
const BREVO_KEY = () => process.env.BREVO_API_KEY || process.env.BRAVO_API_KEY;
const BREVO_SENDER = () => process.env.BREVO_FROM || process.env.BRAVO_FROM;

export function provider(): Provider {
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) return 'gmail';
  if (BREVO_KEY() && BREVO_SENDER()) return 'brevo';
  if (process.env.RESEND_API_KEY && process.env.RESEND_FROM) return 'resend';
  return null;
}

export function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

export function sameSite(req: Request) {
  const origin = req.headers.get('origin');
  if (!origin) return true; // the installed desktop app sends no Origin
  try {
    const o = new URL(origin).host;
    return o === new URL(req.url).host || o.endsWith('.vercel.app') || o === 'localhost' || o.startsWith('localhost:');
  } catch {
    return false;
  }
}

/** Sends one email; throws with the provider's reason (never the key) on failure. */
export async function sendMail(p: Exclude<Provider, null>, m: Mail) {
  const atts = m.attachments ?? [];
  if (p === 'gmail') {
    const t = nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } });
    await t.sendMail({ from: `AssetsVault <${process.env.GMAIL_USER}>`, to: m.to, subject: m.subject, text: m.text, html: m.html, attachments: atts.map((a) => ({ filename: a.filename, content: Buffer.from(a.base64, 'base64'), contentType: a.mimeType })) });
  } else if (p === 'brevo') {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': String(BREVO_KEY()), 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: 'AssetsVault', email: BREVO_SENDER() },
        to: m.to.map((email) => ({ email })),
        subject: m.subject,
        textContent: m.text,
        htmlContent: m.html || `<pre style="font-family:Arial,sans-serif;white-space:pre-wrap">${m.text.replace(/[<&>]/g, (c) => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' })[c]!)}</pre>`,
        ...(atts.length ? { attachment: atts.map((a) => ({ name: a.filename, content: a.base64 })) } : {}),
      }),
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
      body: JSON.stringify({ from: process.env.RESEND_FROM, to: m.to, subject: m.subject, text: m.text, html: m.html, attachments: atts.map((a) => ({ filename: a.filename, content: a.base64 })) }),
    });
    if (!r.ok) throw new Error(`resend ${r.status}`);
  }
}
