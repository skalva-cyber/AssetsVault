// Supabase Edge Function run by Supabase Cron at 03:30 UTC (= 09:00 IST) on 1 Jan/Apr/Jul/Oct.
// For each household with at least one addition or deletion in the quarter, it emails every member the list of assets
// and documents ADDED or DELETED in the previous quarter. A quiet quarter is recorded but nobody is emailed.
// It reads only the activity log (titles, values, who/when), so it never needs the family's encryption key.
// The in-app job (Reports > Run now) additionally attaches the full PDF. Both record settings.lastQuarterlyRun,
// so a quarter is never sent twice.
//
// One file, so it can be pasted into Supabase Dashboard > Edge Functions > Deploy a new function > Via Editor.
// Name: quarterly-summary. Verify JWT: OFF (the cron call proves itself with the x-cron-secret header).
// Secrets (Edge Functions > Secrets): CRON_SECRET (any long random text, also put in the cron job's header),
// BREVO_API_KEY + BREVO_FROM (same values as in Vercel; RESEND_API_KEY + EMAIL_FROM also work).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from 'npm:@supabase/supabase-js@2';

declare const Deno: any;

const IST = 5.5 * 3600 * 1000;
export function previousQuarter(now: Date) {
  const ist = new Date(now.getTime() + IST);
  let y = ist.getUTCFullYear();
  let q = Math.floor(ist.getUTCMonth() / 3) - 1;
  if (q < 0) { q = 3; y--; }
  const start = new Date(Date.UTC(y, q * 3, 1) - IST);
  const end = new Date(Date.UTC(q === 3 ? y + 1 : y, q === 3 ? 0 : q * 3 + 3, 1) - IST);
  return { key: `${y}-Q${q + 1}`, start, end };
}
const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

type Env = (name: string) => string | undefined;
type Mail = { to: string[]; subject: string; html: string };

/** Sends through Brevo (preferred, same as the website) or Resend. Returns the HTTP status. */
export async function sendMail(env: Env, f: typeof fetch, m: Mail): Promise<number> {
  const brevoKey = env('BREVO_API_KEY') ?? env('BRAVO_API_KEY');
  const brevoFrom = env('BREVO_FROM') ?? env('BRAVO_FROM');
  if (brevoKey && brevoFrom) {
    const r = await f('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': brevoKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: 'AssetsVault', email: brevoFrom }, to: m.to.map((email) => ({ email })), subject: m.subject, htmlContent: m.html }),
    });
    return r.status;
  }
  const resend = env('RESEND_API_KEY');
  if (resend) {
    const r = await f('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resend}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env('EMAIL_FROM') ?? 'AssetsVault <onboarding@resend.dev>', to: m.to, subject: m.subject, html: m.html }),
    });
    return r.status;
  }
  return 0; // no email provider configured
}

/** The whole job, given a Supabase client with the service role, the secrets and fetch. */
export async function runQuarterly(db: any, env: Env, f: typeof fetch, now = new Date()) {
  const q = previousQuarter(now);
  const { data: households, error } = await db.from('households').select('id, name, data');
  if (error) throw new Error(`households: ${error.message}`);
  const results: { household: string; status: string | number }[] = [];
  for (const h of households ?? []) {
    if (h.data?.settings?.lastQuarterlyRun === q.key) { results.push({ household: h.id, status: 'already-done' }); continue; }
    // A family created after the quarter ended has nothing to report for it.
    if (h.data?.createdAt && h.data.createdAt >= q.end.toISOString()) { results.push({ household: h.id, status: 'skipped-new-family' }); continue; }
    const [{ data: members }, { data: activity }, { data: assets }] = await Promise.all([
      db.from('members').select('data').eq('household_id', h.id),
      db.from('activity').select('data').eq('household_id', h.id).gte('data->>at', q.start.toISOString()).lt('data->>at', q.end.toISOString()),
      db.from('assets').select('data').eq('household_id', h.id),
    ]);
    const ms = (members ?? []).map((r: any) => r.data).filter((m: any) => !m.deletedAt);
    const name = (id: string) => ms.find((m: any) => m.id === id)?.name ?? 'Unknown';
    const to = new Set<string>();
    for (const m of ms) {
      if (m.email) to.add(String(m.email).toLowerCase());
      else for (const g of (m.guardianIds?.length ? m.guardianIds : ms.filter((x: any) => x.role === 'admin').map((x: any) => x.id))) { const e = ms.find((x: any) => x.id === g)?.email; if (e) to.add(String(e).toLowerCase()); }
    }
    const acts = (activity ?? []).map((r: any) => r.data).filter((e: any) => ['asset', 'document'].includes(e.entityType));
    const added = acts.filter((e: any) => e.action === 'add');
    const deleted = acts.filter((e: any) => e.action === 'delete');
    const rate = (c: string) => (c === 'INR' ? 1 : h.data?.settings?.fxRates?.[c] ?? 1);
    const live = (assets ?? []).map((r: any) => r.data).filter((a: any) => !a.deletedAt);
    // Loans Taken (debts) are subtracted, as in the app.
    const netWorth = live.reduce((s: number, a: any) => s + (a.categoryId === 'liability' ? -1 : 1) * (Number(a.currentValue) || 0) * rate(a.currency), 0);
    const prev = h.data?.settings?.netWorthSnapshots?.slice(-1)[0]?.value;
    const li = (e: any) => `<li>${esc(e.at.slice(0, 10).split('-').reverse().join('-'))} – ${esc(e.entityTitle)} (${esc((e.memberIds ?? []).map(name).join(' & '))})${e.value != null && e.entityType === 'asset' ? ' – ' + inr(e.value) : ''} by ${esc(name(e.actorId))}</li>`;
    const saveRun = async () => {
      const settings = { ...(h.data?.settings ?? {}), lastQuarterlyRun: q.key, netWorthSnapshots: [...(h.data?.settings?.netWorthSnapshots ?? []), { quarter: q.key, value: Math.round(netWorth) }] };
      await db.from('households').update({ data: { ...h.data, settings } }).eq('id', h.id);
    };
    // No additions or deletions this quarter: send nothing, just record the run.
    if (!added.length && !deleted.length) { await saveRun(); results.push({ household: h.id, status: 'skipped-no-changes' }); continue; }
    if (!to.size) { results.push({ household: h.id, status: 'no-recipients' }); continue; }
    const html = `<h2>${esc(h.name)} – Quarterly summary ${q.key}</h2><p><b>Family net worth: ${inr(netWorth)}</b>${prev != null ? `<br>Change since last quarter: ${inr(netWorth - prev)}` : ''}</p>` +
      `<h3>Added (${added.length})</h3><ul>${added.map(li).join('')}</ul><h3>Deleted (${deleted.length})</h3><ul>${deleted.map(li).join('')}</ul>` +
      '<p>Open AssetsVault > Reports for the PDF version.</p>';
    const status = await sendMail(env, f, { to: [...to], subject: `${h.name}: quarterly summary ${q.key} – ${added.length} added, ${deleted.length} deleted`, html });
    if (status >= 200 && status < 300) await saveRun();
    results.push({ household: h.id, status: status || 'no-email-provider' });
  }
  return { quarter: q.key, results };
}

export async function handle(req: Request, env: Env, f: typeof fetch = fetch, makeDb = (url: string, key: string) => createClient(url, key)) {
  const secret = env('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('Forbidden', { status: 403 });
  const db = makeDb(env('SUPABASE_URL')!, env('SUPABASE_SERVICE_ROLE_KEY')!);
  try {
    return Response.json(await runQuarterly(db, env, f));
  } catch (e: any) {
    return Response.json({ error: String(e?.message ?? e) }, { status: 500 });
  }
}

if (typeof Deno !== 'undefined') Deno.serve((req: Request) => handle(req, (n) => Deno.env.get(n)));
