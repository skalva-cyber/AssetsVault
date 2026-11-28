// Supabase Edge Function run by pg_cron at 03:30 UTC (= 09:00 IST) on 1 Jan/Apr/Jul/Oct.
// For each household with at least one addition or deletion in the quarter, it emails every member the list of assets and documents ADDED or DELETED
// in the previous quarter. It reads only the activity log (titles, values, who/when), so it never
// needs the family's encryption key. The in-app job (Reports > Run now) additionally attaches the
// full PDF and is what the automated tests exercise.
// Deploy: supabase functions deploy quarterly-summary --no-verify-jwt ; secrets RESEND_API_KEY, EMAIL_FROM, CRON_SECRET
import { createClient } from 'npm:@supabase/supabase-js@2';

const IST = 5.5 * 3600 * 1000;
function previousQuarter(now: Date) {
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

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== Deno.env.get('CRON_SECRET')) return new Response('Forbidden', { status: 403 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const q = previousQuarter(new Date());
  const { data: households } = await db.from('households').select('id, name, data');
  const results: unknown[] = [];
  for (const h of households ?? []) {
    if (h.data?.settings?.lastQuarterlyRun === q.key) continue;
    const [{ data: members }, { data: activity }, { data: assets }] = await Promise.all([
      db.from('members').select('data').eq('household_id', h.id),
      db.from('activity').select('data').eq('household_id', h.id).gte('data->>at', q.start.toISOString()).lt('data->>at', q.end.toISOString()),
      db.from('assets').select('data').eq('household_id', h.id),
    ]);
    const ms = (members ?? []).map((r: any) => r.data).filter((m: any) => !m.deletedAt);
    const name = (id: string) => ms.find((m: any) => m.id === id)?.name ?? 'Unknown';
    const to = new Set<string>();
    for (const m of ms) {
      if (m.email) to.add(m.email);
      else for (const g of (m.guardianIds?.length ? m.guardianIds : ms.filter((x: any) => x.role === 'admin').map((x: any) => x.id))) { const e = ms.find((x: any) => x.id === g)?.email; if (e) to.add(e); }
    }
    const acts = (activity ?? []).map((r: any) => r.data).filter((e: any) => ['asset', 'document'].includes(e.entityType));
    const added = acts.filter((e: any) => e.action === 'add');
    const deleted = acts.filter((e: any) => e.action === 'delete');
    const rate = (c: string) => (c === 'INR' ? 1 : h.data?.settings?.fxRates?.[c] ?? 1);
    const netWorth = (assets ?? []).map((r: any) => r.data).filter((a: any) => !a.deletedAt).reduce((s: number, a: any) => s + a.currentValue * rate(a.currency), 0);
    const prev = h.data?.settings?.netWorthSnapshots?.slice(-1)[0]?.value;
    const li = (e: any) => `<li>${esc(e.at.slice(0, 10).split('-').reverse().join('-'))} – ${esc(e.entityTitle)} (${esc(e.memberIds.map(name).join(' & '))})${e.value != null && e.entityType === 'asset' ? ' – ' + inr(e.value) : ''} by ${esc(name(e.actorId))}</li>`;
    const nothing = !added.length && !deleted.length;
    const saveRun = async () => {
      const settings = { ...(h.data?.settings ?? {}), lastQuarterlyRun: q.key, netWorthSnapshots: [...(h.data?.settings?.netWorthSnapshots ?? []), { quarter: q.key, value: Math.round(netWorth) }] };
      await db.from('households').update({ data: { ...h.data, settings } }).eq('id', h.id);
    };
    // No additions or deletions this quarter: send nothing, just record the run.
    if (nothing) { await saveRun(); results.push({ household: h.id, status: 'skipped-no-changes' }); continue; }
    const html = `<h2>${esc(h.name)} – Quarterly summary ${q.key}</h2><p><b>Family net worth: ${inr(netWorth)}</b>${prev != null ? `<br>Change since last quarter: ${inr(netWorth - prev)}` : ''}</p>` +
      (`<h3>Added (${added.length})</h3><ul>${added.map(li).join('')}</ul><h3>Deleted (${deleted.length})</h3><ul>${deleted.map(li).join('')}</ul>`) +
      '<p>Open AssetsVault > Reports for the PDF version.</p>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: Deno.env.get('EMAIL_FROM') ?? 'AssetsVault <onboarding@resend.dev>', to: [...to], subject: `${h.name}: quarterly summary ${q.key} – ${added.length} added, ${deleted.length} deleted`, html }),
    });
    if (res.ok) await saveRun();
    results.push({ household: h.id, status: res.status });
  }
  return Response.json({ quarter: q.key, results });
});
