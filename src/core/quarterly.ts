// Quarterly summary: on 1 Jan / 1 Apr / 1 Jul / 1 Oct at 09:00 IST every member receives a report
// of all assets and documents ADDED or DELETED in the previous quarter, with a PDF attached.
// If nothing was added or deleted, no email is sent; the report is only kept in the app.
import { PdfWriter } from './pdf';
import { round2, VaultService } from './service';
import { ActivityEntry, QuarterlyReport } from './types';
import { escapeHtml, formatDate, istDateString, formatDateTime, formatMoney, formatMoneyAscii, previousQuarter, QuarterInfo, quarterOf, toBase64, uid } from './util';

export function quarterlyDue(svc: VaultService, at = svc.now()): QuarterInfo | null {
  const cur = quarterOf(at);
  const runAt = cur.start.getTime() + 9 * 3600 * 1000; // 09:00 IST on the 1st
  const prev = previousQuarter(at);
  if (at.getTime() < runAt) return null;
  // Households created after this quarter's run never get a report for the quarter before they existed.
  if (svc.household && Date.parse(svc.household.createdAt) > runAt) return null;
  if (svc.household?.settings.lastQuarterlyRun === prev.key) return null;
  return prev;
}

export function collectQuarter(svc: VaultService, q: QuarterInfo) {
  const inPeriod = (e: ActivityEntry) => {
    const t = Date.parse(e.at);
    return t >= q.start.getTime() && t < q.end.getTime();
  };
  // svc.activity is newest first; reverse for a stable oldest-first order.
  const relevant = [...svc.activity].reverse().filter((e) => inPeriod(e) && (e.entityType === 'asset' || e.entityType === 'document'));
  const added = relevant.filter((e) => e.action === 'add').sort((a, b) => a.at.localeCompare(b.at));
  const deleted = relevant.filter((e) => e.action === 'delete').sort((a, b) => a.at.localeCompare(b.at));
  return { added, deleted };
}

function groupRows(svc: VaultService, entries: ActivityEntry[]) {
  // Grouped by member, then category.
  const groups = new Map<string, ActivityEntry[]>();
  for (const e of entries) {
    const member = e.memberIds.map((id) => svc.memberName(id)).join(' & ') || 'Household';
    const cat = e.categoryId ? svc.category(e.categoryId)?.label ?? 'Other' : e.entityType === 'document' ? 'Documents' : 'Other';
    const k = `${member} | ${cat}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

export async function buildQuarterlyPdf(svc: VaultService, r: Omit<QuarterlyReport, 'pdfBase64' | 'id'>): Promise<Uint8Array> {
  const w = await PdfWriter.create(`${svc.household!.name} quarterly summary ${r.quarter}`);
  w.heading(`${svc.household!.name} - Quarterly asset summary`);
  w.text(`Quarter ${r.quarter}: ${formatDate(istDateString(new Date(r.periodStart)))} to ${formatDate(istDateString(new Date(r.periodEnd)))} (IST). Generated ${formatDateTime(r.generatedAt)}.`);
  w.gap();
  w.text(`Current family net worth: ${formatMoneyAscii(r.netWorth)}`, 12, true);
  if (r.previousNetWorth != null) {
    const d = r.netWorth - r.previousNetWorth;
    w.text(`Change since last quarter: ${d >= 0 ? '+' : ''}${formatMoneyAscii(d)} (previous ${formatMoneyAscii(r.previousNetWorth)})`, 11);
  } else w.text('Change since last quarter: first report, no previous figure.', 11);
  w.gap(12);
  if (!r.added.length && !r.deleted.length) {
    w.heading('No changes this quarter', 14);
    w.text('No assets or documents were added or deleted during this quarter.');
  }
  for (const [label, list] of [
    ['Added', r.added],
    ['Deleted', r.deleted],
  ] as const) {
    if (!list.length) continue;
    w.heading(`${label} (${list.length})`, 14);
    for (const [group, rows] of groupRows(svc, list)) {
      w.text(group, 10, true);
      w.table(
        ['Date', 'Item', 'Type', 'Value', 'By'],
        rows.map((e) => [formatDate(e.at), e.entityTitle, e.entityType === 'document' ? 'Document' : 'Asset', e.value != null && e.entityType === 'asset' ? formatMoneyAscii(e.value) : '-', svc.memberName(e.actorId)]),
        [65, 200, 60, 95, 95],
      );
    }
  }
  w.gap();
  w.text('This report never includes full account numbers, ID numbers or document images.', 8);
  return w.save();
}

export async function runQuarterly(svc: VaultService, opts: { quarter?: QuarterInfo; manual?: boolean } = {}): Promise<QuarterlyReport> {
  if (!svc.isOpen) throw new Error('Unlock the vault first');
  const q = opts.quarter ?? previousQuarter(svc.now());
  const { added, deleted } = collectQuarter(svc, q);
  const netWorth = svc.netWorth();
  const snaps = svc.household!.settings.netWorthSnapshots ?? [];
  const prevKey = previousQuarter(q.start).key;
  const previousNetWorth = snaps.find((s) => s.quarter === prevKey)?.value ?? null;
  const base: Omit<QuarterlyReport, 'pdfBase64' | 'id'> = {
    householdId: svc.household!.id,
    quarter: q.key,
    periodStart: q.start.toISOString(),
    periodEnd: new Date(q.end.getTime() - 1).toISOString(),
    generatedAt: svc.now().toISOString(),
    netWorth,
    previousNetWorth,
    added,
    deleted,
  };
  const pdf = await buildQuarterlyPdf(svc, base);
  const pdfBase64 = toBase64(pdf);
  const nothing = !added.length && !deleted.length;
  const change = previousNetWorth != null ? netWorth - previousNetWorth : null;
  const subject = `${svc.household!.name}: quarterly summary ${q.key}${nothing ? ' – No changes this quarter' : ` – ${added.length} added, ${deleted.length} deleted`}${opts.manual ? ' (manual run)' : ''}`;
  const list = (title: string, xs: ActivityEntry[]) =>
    xs.length
      ? `<h3>${title} (${xs.length})</h3>` +
        groupRows(svc, xs)
          .map(([g, rows]) => `<p><b>${escapeHtml(g)}</b></p><ul>${rows.map((e) => `<li>${formatDate(e.at)} – ${escapeHtml(e.entityTitle)}${e.value != null && e.entityType === 'asset' ? ` – ${formatMoney(e.value)}` : ''} (by ${escapeHtml(svc.memberName(e.actorId))})</li>`).join('')}</ul>`)
          .join('')
      : '';
  const textList = (title: string, xs: ActivityEntry[]) =>
    xs.length ? `${title} (${xs.length}):\n` + groupRows(svc, xs).map(([g, rows]) => `  ${g}\n` + rows.map((e) => `   - ${formatDate(e.at)} ${e.entityTitle}${e.value != null && e.entityType === 'asset' ? ` ${formatMoney(e.value)}` : ''} (by ${svc.memberName(e.actorId)})`).join('\n')).join('\n') + '\n' : '';
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px"><h2 style="color:#0f5132">${escapeHtml(svc.household!.name)} – Quarterly summary ${q.key}</h2><p>${formatDate(istDateString(new Date(base.periodStart)))} to ${formatDate(istDateString(new Date(base.periodEnd)))}</p><p><b>Family net worth: ${formatMoney(netWorth)}</b>${change != null ? `<br>Change since last quarter: ${change >= 0 ? '+' : ''}${formatMoney(change)}` : ''}</p>${nothing ? '<h3>No changes this quarter</h3>' : list('Added', added) + list('Deleted', deleted)}<p>The full report is attached as a PDF and saved in the app under Reports.</p></div>`;
  const text = `${svc.household!.name} – Quarterly summary ${q.key}\nFamily net worth: ${formatMoney(netWorth)}${change != null ? `\nChange since last quarter: ${change >= 0 ? '+' : ''}${formatMoney(change)}` : ''}\n\n${nothing ? 'No changes this quarter\n' : textList('Added', added) + textList('Deleted', deleted)}\nThe full report is attached as a PDF.`;
  // Quarterly email goes out only when something was added or deleted in the quarter.
  // With no changes the report is still saved in the app (and the net-worth snapshot kept), but nobody is emailed.
  const email = nothing
    ? null
    : await svc.queueEmail({
        kind: 'quarterly',
        to: svc.recipients('quarterly'),
        subject,
        text,
        html,
        attachments: [{ filename: `AssetsVault-${q.key}.pdf`, contentType: 'application/pdf', base64: pdfBase64 }],
      });
  const report: QuarterlyReport = { ...base, id: uid('rpt'), pdfBase64, emailId: email?.id, emailSkipped: nothing };
  await svc.saveReport(report);
  const s = svc.household!.settings;
  const nextSnaps = [...(s.netWorthSnapshots ?? []).filter((x) => x.quarter !== q.key), { quarter: q.key, value: round2(netWorth) }];
  svc.household!.settings = { ...s, lastQuarterlyRun: opts.manual ? s.lastQuarterlyRun : q.key, netWorthSnapshots: nextSnaps };
  if (svc.me?.role === 'admin') await svc.saveHouseholdSilently();
  return report;
}

/** Wires the automatic schedule into svc.tick(). */
export function installQuarterlySchedule(svc: VaultService) {
  svc.runQuarterlyIfDue = async () => {
    if (!svc.isOpen || svc.me?.role !== 'admin') return null;
    const q = quarterlyDue(svc);
    if (!q) return null;
    return runQuarterly(svc, { quarter: q });
  };
}
