// Maturity-day actions (plan section 12e). Fixed and recurring deposits (FD / RD items on a bank account),
// certificates of deposit (a bank account of type CD with a maturity date) and insurance policies with a
// maturity date get a reminder and, on the day, one email that opens the asset with a "Maturity action" card:
// Renewed, Moved to another account, or Closed / Redeemed.
import { INSURANCE_GROUP } from './categories';
import { ownerIds, round2, VaultService } from './service';
import { Asset } from './types';
import { addMonths, daysBetween, escapeHtml, formatDate, formatMoney, istDateString } from './util';

export type MaturityKind = 'FD' | 'RD' | 'CD' | 'Policy';

export interface MaturityItem {
  assetId: string;
  /** Sub-item id for an FD / RD, 'cd' for a CD account, 'policy' for an insurance policy. */
  itemId: string;
  kind: MaturityKind;
  title: string;
  date: string;
  amount: number;
  daysLeft: number;
}

export function isInsurance(svc: VaultService, a: Asset) {
  return svc.category(a.categoryId)?.group === INSURANCE_GROUP;
}

/** Everything with a maturity date that has not been dealt with yet, soonest first. */
export function maturityItems(svc: VaultService, assets: Asset[] = svc.visibleAssets()): MaturityItem[] {
  const today = istDateString(svc.now());
  const out: MaturityItem[] = [];
  for (const a of assets) {
    for (const s of a.subItems ?? []) {
      if (s.maturityDate) out.push({ assetId: a.id, itemId: s.id, kind: s.kind === 'RD' ? 'RD' : 'FD', title: `${a.title} – ${s.label}`, date: s.maturityDate, amount: s.amount, daysLeft: daysBetween(today, s.maturityDate) });
    }
    const md = a.fields.maturityDate ? String(a.fields.maturityDate) : '';
    if (!md || a.fields.maturityAction) continue;
    if (a.categoryId === 'bank' && a.fields.accountType === 'CD') out.push({ assetId: a.id, itemId: 'cd', kind: 'CD', title: a.title, date: md, amount: a.currentValue, daysLeft: daysBetween(today, md) });
    else if (isInsurance(svc, a)) out.push({ assetId: a.id, itemId: 'policy', kind: 'Policy', title: a.title, date: md, amount: Number(a.fields.sumAssured ?? a.currentValue ?? 0), daysLeft: daysBetween(today, md) });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}

/** One maturity item by asset and item id. */
export function maturityItem(svc: VaultService, assetId: string, itemId: string): MaturityItem | undefined {
  const a = svc.asset(assetId);
  return a ? maturityItems(svc, [a]).find((m) => m.itemId === itemId) : undefined;
}

/** The link in the maturity email: opens the asset with the Maturity action card. */
export function maturityLink(svc: VaultService, m: Pick<MaturityItem, 'assetId' | 'itemId'>) {
  return `${svc.appUrl}asset/${m.assetId}?action=maturity&item=${encodeURIComponent(m.itemId)}`;
}

function recipientsFor(svc: VaultService, a: Asset): string[] {
  const out = new Set<string>();
  const admins = svc.activeMembers.filter((m) => m.role === 'admin');
  for (const id of ownerIds(a)) {
    const m = svc.member(id);
    if (!m || m.deletedAt) continue;
    if (m.email) out.add(m.email);
    else for (const g of m.guardianIds?.length ? m.guardianIds.map((x) => svc.member(x)).filter(Boolean) : admins) if (g?.email && !g.deletedAt) out.add(g.email);
  }
  for (const m of admins) if (m.email) out.add(m.email);
  return [...out];
}

/**
 * On the maturity day (or within a week after, if the app was not opened that day) emails the owners and admins
 * once per item, with a link straight to the Maturity action card. Safe to run again: each email carries a tag.
 */
export async function runMaturityEmails(svc: VaultService): Promise<number> {
  let sent = 0;
  for (const m of maturityItems(svc, svc.liveAssets())) {
    if (m.daysLeft > 0 || m.daysLeft < -7) continue;
    const tag = `[maturity:${m.assetId}:${m.itemId}:${m.date}]`;
    if (svc.emails.some((e) => e.kind === 'reminder' && e.text.includes(tag))) continue;
    const a = svc.asset(m.assetId)!;
    const link = maturityLink(svc, m);
    const what = m.kind === 'Policy' ? 'policy' : m.kind;
    await svc.queueEmail({
      kind: 'reminder',
      to: recipientsFor(svc, a),
      subject: `${m.title} ${m.daysLeft === 0 ? 'matures today' : `matured on ${formatDate(m.date)}`}`,
      text: `${m.title} (${what}, ${formatMoney(m.amount, a.currency)}) ${m.daysLeft === 0 ? 'matures today' : `matured on ${formatDate(m.date)}`}.\nTell the family what happened to it: renewed, moved to another account, or closed / redeemed.\n${link}\n${tag}`,
      html: `<p><b>${escapeHtml(m.title)}</b> (${what}, ${escapeHtml(formatMoney(m.amount, a.currency))}) ${m.daysLeft === 0 ? 'matures <b>today</b>' : `matured on <b>${formatDate(m.date)}</b>`}.</p><p>Tell the family what happened to it: renewed, moved to another account, or closed / redeemed.</p><p><a href="${link}">Record what happened</a></p><span style="display:none">${tag}</span>`,
    });
    sent++;
  }
  return sent;
}

export type MaturityAction = 'renewed' | 'moved' | 'closed';

/**
 * Records what happened on maturity:
 *  - renewed: the item gets its new maturity date (and amount, if it changed);
 *  - moved: the money is added to another account and the item is closed;
 *  - closed: the item is closed (an FD / RD is paid into its own account; a CD or policy is set to 0 and marked).
 * Every change goes through the normal asset update, so it is logged and emailed like any edit.
 */
export async function resolveMaturity(
  svc: VaultService,
  assetId: string,
  itemId: string,
  action: MaturityAction,
  opts: { newDate?: string; amount?: number; toAssetId?: string } = {},
): Promise<{ asset: Asset; target?: Asset }> {
  const a = svc.asset(assetId);
  if (!a || a.deletedAt) throw new Error('Asset not found');
  if (!svc.canEditAsset(a)) throw new Error('You can only update your own assets');
  const m = maturityItem(svc, assetId, itemId);
  if (!m) throw new Error('Nothing is waiting to mature on this asset');
  const amount = opts.amount != null ? round2(opts.amount) : m.amount;
  if (!(amount >= 0) || !Number.isFinite(amount)) throw new Error('Enter the amount as a number');
  const today = istDateString(svc.now());
  const isSub = m.kind === 'FD' || m.kind === 'RD';

  if (action === 'renewed') {
    const next = opts.newDate ?? addMonths(m.date, 12);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) throw new Error('Choose the new maturity date');
    if (next <= m.date || next <= today) throw new Error('The new maturity date must be after today');
    if (isSub) {
      const subs = (a.subItems ?? []).map((s) => (s.id === itemId ? { ...s, maturityDate: next, amount } : s));
      const diff = amount - m.amount;
      return { asset: await svc.updateAsset(a.id, { subItems: subs, ...(diff ? { currentValue: round2(a.currentValue + diff) } : {}) }) };
    }
    return { asset: await svc.updateAsset(a.id, { fields: { ...a.fields, maturityDate: next }, ...(m.kind === 'CD' && opts.amount != null ? { currentValue: amount } : {}) }) };
  }

  let target: Asset | undefined;
  if (action === 'moved') {
    target = svc.asset(opts.toAssetId ?? '');
    if (!target || target.deletedAt) throw new Error('Pick the account the money went to');
    if (target.id === a.id && !isSub) throw new Error('Pick a different account');
    if (svc.isLiability(target)) throw new Error('Pick a bank or cash account, not a loan');
    if (!svc.canEditAsset(target)) throw new Error('You can only move money into your own accounts');
  }
  const note = `${m.kind === 'Policy' ? 'Policy' : m.kind} matured on ${formatDate(m.date)}: ${action === 'moved' ? `${formatMoney(amount, a.currency)} moved to ${target!.title}` : 'closed / redeemed'}`;
  let updated: Asset;
  if (isSub) {
    const subs = (a.subItems ?? []).filter((s) => s.id !== itemId);
    // An FD / RD is counted in its account's balance. Closed / redeemed pays out into the same account, so the
    // balance stays; moved to another account takes the amount out of this one.
    const stays = action === 'closed' || target!.id === a.id;
    updated = await svc.updateAsset(a.id, { subItems: subs, currentValue: stays ? a.currentValue : round2(Math.max(0, a.currentValue - m.amount)), notes: [a.notes, note].filter(Boolean).join('\n') });
  } else {
    updated = await svc.updateAsset(a.id, { currentValue: 0, fields: { ...a.fields, maturityAction: action, maturedOn: m.date }, notes: [a.notes, note].filter(Boolean).join('\n') });
  }
  if (target && target.id !== a.id) {
    const fx = svc.household!.settings.fxRates;
    const base = svc.household!.settings.baseCurrency;
    const inTarget = a.currency === target.currency ? amount : round2((amount * (a.currency === base ? 1 : fx[a.currency] ?? 1)) / (target.currency === base ? 1 : fx[target.currency] ?? 1));
    target = await svc.updateAsset(target.id, { currentValue: round2(target.currentValue + inTarget) });
  } else if (target) target = updated;
  return { asset: updated, target };
}
