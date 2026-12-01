// Net worth statement on demand: a dated PDF listing what the family (or one member) owns and owes,
// for visa applications, loans and school fees. Masked numbers stay masked; no documents are included.
import { PdfWriter } from './pdf';
import type { VaultService } from './service';
import { formatDate, formatMoneyAscii, istDateString } from './util';

export async function buildNetWorthStatement(svc: VaultService, opts: { memberId?: string; purpose?: string } = {}): Promise<Uint8Array> {
  const h = svc.household!;
  const ids = opts.memberId ? [opts.memberId] : svc.visibleMembers().map((m) => m.id);
  const who = opts.memberId ? svc.memberName(opts.memberId) : h.name;
  const today = istDateString(svc.now());
  const w = await PdfWriter.create(`Net worth statement - ${who} - ${today}`);
  w.heading(`Statement of net worth: ${who}`);
  w.text(`As on ${formatDate(today)}. Prepared by ${svc.me?.name ?? ''} with AssetsVault. Values are the family's own estimates unless a document says otherwise.`);
  if (opts.purpose?.trim()) w.text(`Purpose: ${opts.purpose.trim()}`);
  w.gap();
  const worth = svc.worth(ids);
  w.text(`Total assets: ${formatMoneyAscii(worth.gross)}`, 12, true);
  w.text(`Total liabilities (loans taken): ${formatMoneyAscii(worth.debts)}`, 12, true);
  w.text(`Net worth: ${formatMoneyAscii(worth.net)}`, 14, true);
  w.gap(12);
  const idSet = new Set(ids);
  const rows = svc
    .liveAssets()
    .filter((a) => a.owners.some((o) => idSet.has(o.memberId)))
    .map((a) => {
      const share = a.owners.filter((o) => idSet.has(o.memberId)).reduce((s, o) => s + o.percent, 0);
      return { a, share, value: (svc.valueInBase(a) * share) / 100 };
    });
  for (const [label, list] of [
    ['Assets', rows.filter((r) => !svc.isLiability(r.a))],
    ['Liabilities', rows.filter((r) => svc.isLiability(r.a))],
  ] as const) {
    if (!list.length) continue;
    w.heading(label, 14);
    const cats = [...new Set(list.map((r) => r.a.categoryId))];
    for (const c of cats) {
      const cat = svc.category(c);
      const xs = list.filter((r) => r.a.categoryId === c);
      w.text(`${cat?.label ?? c} (${xs.length})`, 10, true);
      w.table(
        ['Item', 'Owner(s)', 'Share', 'Value as on', 'Value'],
        xs.map((r) => [r.a.title, svc.ownersText(r.a.owners), `${Math.round(r.share * 100) / 100}%`, formatDate(svc.valueAsOf(r.a).date), formatMoneyAscii(r.value)]),
        [175, 140, 45, 65, 90],
      );
    }
    w.text(`${label} total: ${formatMoneyAscii(list.reduce((s, r) => s + r.value, 0))}`, 11, true);
    w.gap();
  }
  const cover = svc.consolidated().insuranceCover;
  if (!opts.memberId && cover) w.text(`Insurance cover (sum assured, not counted above): ${formatMoneyAscii(cover)}`, 10);
  w.gap(16);
  w.text('Declaration: I confirm the above is a true statement of assets and liabilities to the best of my knowledge.', 10);
  w.gap(24);
  w.text('Signature: ______________________        Date: ____________', 10);
  w.gap();
  w.text('Full account, policy and ID numbers are never printed. Supporting documents are kept in AssetsVault.', 8);
  return w.save();
}
