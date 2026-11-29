// Sends the 6-digit sign-in code to the person's real inbox through the site's /api/send-code function,
// when the owner has set up Gmail or Resend on Vercel. Otherwise the offline in-app mailbox is used.
import { isDemoAddress } from '../core/demoAddress';
import { apiBase } from './ai';

let status: Promise<boolean> | undefined;

/** Whether real sign-in emails are switched on for this site (checked once per visit). */
export function realCodeEmail(): Promise<boolean> {
  status ??= fetch(`${apiBase()}/api/send-code`, { cache: 'no-store' })
    .then(async (r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? !!(await r.json()).enabled : false))
    .catch(() => false);
  return status;
}


/** Emails the code. Returns true when sent, false when real email is off; throws with a readable message on failure. */
export async function sendCodeEmail(email: string, code: string): Promise<boolean> {
  if (isDemoAddress(email) || !(await realCodeEmail())) return false;
  const r = await fetch(`${apiBase()}/api/send-code`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, code }),
  });
  if (r.ok) return true;
  let msg = 'Could not send the email. Try again.';
  try {
    msg = (await r.json()).error || msg;
  } catch {}
  throw new Error(msg);
}
