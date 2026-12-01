// Supabase Edge Function run daily by pg_cron (04:00 UTC). For each family that named nominees
// (Settings > Nominee hand-over), if no admin has opened AssetsVault for the chosen number of days, it emails
// the admins 30, 14, 7 and 1 day before, then the nominees, telling them where the sealed hand-over pack and originals are kept.
// Nothing is sent while the family has paused the check (travelling); the days away do not count.
// It never sends account numbers, ID numbers or documents. Same rule as src/core/handover.ts (inactivityStep).
// Deploy: supabase functions deploy inactivity-check --no-verify-jwt ; secrets RESEND_API_KEY, EMAIL_FROM, CRON_SECRET
import { createClient } from 'npm:@supabase/supabase-js@2';

const WARN_STEPS = [30, 14, 7, 1];
const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

async function send(to: string[], subject: string, text: string) {
  if (!to.length) return;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: Deno.env.get('EMAIL_FROM'), to, subject, text, html: `<pre style="font-family:system-ui;white-space:pre-wrap">${esc(text)}</pre>` }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
}

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== Deno.env.get('CRON_SECRET')) return new Response('Forbidden', { status: 403 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: households } = await db.from('households').select('id, name, data');
  const now = Date.now();
  const results: unknown[] = [];
  for (const h of households ?? []) {
    const hs = h.data?.settings?.handover;
    if (!hs?.inactiveDays || !hs.nominees?.length || !hs.lastActiveAt) continue;
    if (hs.pausedUntil && Date.parse(hs.pausedUntil) > now) continue;
    const from = hs.pausedUntil && hs.pausedUntil > hs.lastActiveAt ? hs.pausedUntil : hs.lastActiveAt;
    const idle = Math.floor((now - Date.parse(from)) / 86_400_000);
    const left = hs.inactiveDays - idle;
    const levels = WARN_STEPS.filter((s) => s < hs.inactiveDays && left <= s);
    const level = levels.length ? Math.min(...levels) : null;
    const warnedSince = hs.warnedAt && hs.warnedAt > hs.lastActiveAt ? hs.warnedLevel ?? WARN_STEPS[0] : null;
    const { data: members } = await db.from('members').select('data').eq('household_id', h.id);
    const admins = (members ?? []).map((r: any) => r.data).filter((m: any) => !m.deletedAt && m.role === 'admin');
    const next = { ...hs };
    if (idle >= hs.inactiveDays && !(hs.notifiedAt && hs.notifiedAt > hs.lastActiveAt)) {
      const where = hs.whereKept || 'Ask the family where the sealed hand-over pack and the original papers are kept.';
      await send(hs.nominees.map((n: any) => n.email), `AssetsVault: hand-over information for the ${h.name}`,
        `Dear nominee,\n\nYou are named as a nominee for the ${h.name} in AssetsVault. Nobody in charge of it (${admins.map((a: any) => a.name).join(', ')}) has opened it for ${idle} days, so, as they asked, we are letting you know how to find what the family owns.\n\nWhere things are kept: ${where}\n\nOpen the hand-over pack (AssetsVault-handover-....html) in any web browser with the passphrase the family gave you in person.\n\nThis email never contains account numbers, ID numbers or documents.`);
      next.notifiedAt = new Date(now).toISOString();
      results.push({ household: h.id, status: 'nominees-emailed', idle });
    } else if (idle < hs.inactiveDays && level != null && (warnedSince == null || warnedSince > level)) {
      await send(admins.map((a: any) => a.email).filter(Boolean), `AssetsVault: your nominees will be contacted in ${left} days`,
        `Nobody has opened AssetsVault for the ${h.name} recently. If no admin opens it in the next ${left} days, your nominee(s) will be emailed how to find the hand-over pack. Open the app to reset this.`);
      next.warnedAt = new Date(now).toISOString();
      next.warnedLevel = level;
      results.push({ household: h.id, status: 'admins-warned', idle });
    } else continue;
    await db.from('households').update({ data: { ...h.data, settings: { ...h.data.settings, handover: next } } }).eq('id', h.id);
  }
  return Response.json({ ok: true, results });
});
