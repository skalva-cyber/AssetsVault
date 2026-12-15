// Everyday engagement (plan section 12d): quick-action launchers, the monthly refresh wizard, follow-up chips
// after a save, the Family Readiness Ring and "last updated by". Pure rules over the vault service, so the
// screens stay thin and everything here is covered by tests.
import { NO_NOMINEE } from './categories';
import { VaultService } from './service';
import { Asset } from './types';
import { daysBetween, formatMoney, istDateString } from './util';

// ---------------------------------------------------------------- quick actions

export interface QuickAction {
  id: 'loan' | 'gold' | 'deposit' | 'renewal' | 'snap';
  icon: string;
  label: string;
  /** Screen to open, with its parameters. */
  path: string;
  params?: Record<string, string>;
  /** Short helper line, e.g. today's gold rate. */
  hint?: string;
}

const LOAN_CATS = ['liability'];
const LENT_CATS = ['loan_individual', 'loan_company'];
/** Kinds of items whose balance drifts and should be refreshed every month. */
export const REFRESH_CATS = ['bank', 'cash', 'liability', ...LENT_CATS];

/** The five launchers at the top of the Family tab. Each opens the right screen with the right item. */
export function quickActions(svc: VaultService): QuickAction[] {
  const editable = svc.visibleAssets().filter((a) => svc.canEditAsset(a));
  const loans = editable.filter((a) => LOAN_CATS.includes(a.categoryId));
  const gold = svc.household?.settings.metalRates?.gold24;
  const soonest = svc
    .reminders(90)
    .filter((r) => (r.entityType === 'asset' && /premium|maturity|expiry|renewal/i.test(r.label)) || r.entityType === 'identity')
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const loan: QuickAction =
    loans.length === 1
      ? { id: 'loan', icon: '💰', label: 'Paid EMI / Loan update', path: `/asset/${loans[0].id}`, params: { refresh: '1' } }
      : loans.length > 1
        ? { id: 'loan', icon: '💰', label: 'Paid EMI / Loan update', path: '/refresh', params: { only: 'loans' } }
        : { id: 'loan', icon: '💰', label: 'Paid EMI / Loan update', path: '/asset/new', params: { categoryId: 'liability' } };
  const renewal: QuickAction = soonest
    ? soonest.entityType === 'identity'
      ? { id: 'renewal', icon: '📄', label: 'Renewed Policy / ID', path: `/member/${svc.identities.find((i) => i.id === soonest.entityId)?.memberId ?? ''}` }
      : { id: 'renewal', icon: '📄', label: 'Renewed Policy / ID', path: `/asset/${soonest.entityId}`, params: { refresh: '1' } }
    : { id: 'renewal', icon: '📄', label: 'Renewed Policy / ID', path: '/reminders' };
  return [
    loan,
    { id: 'gold', icon: '🪙', label: 'Bought Gold / Valuables', path: '/asset/new', params: { categoryId: 'jewelry' }, hint: gold ? `24K today ${formatMoney(gold)}/g` : undefined },
    { id: 'deposit', icon: '🏦', label: 'New FD / CD / Account', path: '/asset/new', params: { categoryId: 'bank' } },
    renewal,
    { id: 'snap', icon: '📸', label: 'Snap Receipt / Deed', path: '/asset/new' },
  ];
}

// ---------------------------------------------------------------- monthly refresh

export interface StaleItem {
  asset: Asset;
  days: number;
}

/** Bank, cash and loan items the person can edit whose value was last set more than `days` days ago, oldest first. */
export function staleItems(svc: VaultService, days = 30, only?: 'loans'): StaleItem[] {
  const cats = only === 'loans' ? [...LOAN_CATS, ...LENT_CATS] : REFRESH_CATS;
  return svc
    .visibleAssets()
    .filter((a) => cats.includes(a.categoryId) && svc.canEditAsset(a))
    .map((a) => ({ asset: a, days: svc.valueAsOf(a).days }))
    .filter((x) => x.days > days)
    .sort((a, b) => b.days - a.days);
}

/** The refresh wizard is offered when two or more items are more than 30 days old. */
export function shouldOfferRefresh(svc: VaultService): boolean {
  return staleItems(svc).length >= 2;
}

export type RefreshStep = { assetId: string; value: number } | { assetId: string; same: true } | { assetId: string; skip: true };

/**
 * Saves every card of the wizard, then sends the family ONE grouped email with all the changes
 * (instead of one per item). Returns how many values changed and how many were confirmed as still right.
 */
export async function finishRefresh(svc: VaultService, steps: RefreshStep[]): Promise<{ changed: number; confirmed: number; skipped: number }> {
  let changed = 0;
  let confirmed = 0;
  let skipped = 0;
  for (const s of steps) {
    const a = svc.asset(s.assetId);
    if (!a || a.deletedAt || !svc.canEditAsset(a) || 'skip' in s) {
      skipped++;
      continue;
    }
    if ('same' in s || Math.round(s.value * 100) === Math.round(a.currentValue * 100)) {
      await svc.confirmValue(a.id);
      confirmed++;
    } else {
      if (!Number.isFinite(s.value) || s.value < 0) throw new Error(`Enter a number for ${a.title}`);
      await svc.updateAsset(a.id, { currentValue: Math.round(s.value * 100) / 100 });
      changed++;
    }
  }
  // Changes by one person are grouped into a single family email; send it now rather than after the idle wait.
  await svc.flushAll();
  return { changed, confirmed, skipped };
}

// ---------------------------------------------------------------- follow-up chips after a save

export interface FollowUp {
  id: string;
  label: string;
  path: string;
  params?: Record<string, string>;
}

/** Suggestions shown right after a save: a house leads to its mortgage and insurance, jewellery to a locker. */
export function followUpsFor(svc: VaultService, a: Asset): FollowUp[] {
  const out: FollowUp[] = [];
  if (['house', 'apartment'].includes(a.categoryId)) {
    if (!svc.loansAgainst(a.id).length) out.push({ id: 'mortgage', label: '🧾 Add its mortgage / home loan', path: '/asset/new', params: { categoryId: 'liability' } });
    const hasCover = svc.documentsFor('asset', a.id).some((d) => /insurance/i.test(d.docType));
    if (!hasCover) out.push({ id: 'home-insurance', label: '🛡️ Add homeowners insurance', path: `/asset/${a.id}`, params: { addDoc: 'Homeowners insurance' } });
  }
  if (['jewelry', 'diamond', 'watch'].includes(a.categoryId)) {
    const inLocker = svc.liveAssets().some((x) => x.categoryId === 'locker' && (x.linkedAssetIds ?? []).includes(a.id));
    if (!inLocker) {
      const lockers = svc.visibleAssets().filter((x) => x.categoryId === 'locker');
      out.push(lockers.length ? { id: 'locker', label: '🔐 Keep it in a bank locker', path: `/asset/${lockers[0].id}` } : { id: 'locker', label: '🔐 Add the bank locker', path: '/asset/new', params: { categoryId: 'locker' } });
    }
  }
  return out;
}

// ---------------------------------------------------------------- Family Readiness Ring

export interface ReadinessSegment {
  id: 'assets' | 'proof' | 'ids' | 'nominee';
  label: string;
  percent: number;
  /** Where tapping the segment goes: the first thing still missing. */
  path: string;
  params?: Record<string, string>;
  missing: number;
}

/** Four checks, each 0-100%, and the average. */
export function familyReadiness(svc: VaultService): { percent: number; segments: ReadinessSegment[] } {
  const today = istDateString(svc.now());
  const assets = svc.visibleAssets();
  const pct = (good: number, total: number) => (total ? Math.round((good / total) * 100) : 0);

  // 1. Assets logged: every kind the family said it has (guided setup) has at least one item.
  const types = svc.household?.settings.setup?.types ?? [];
  const todo = svc.setupTodo();
  const logged: ReadinessSegment = types.length
    ? { id: 'assets', label: 'Assets logged', percent: pct(types.length - todo.length, types.length), missing: todo.length, path: '/asset/new', params: todo[0] ? { categoryId: todo[0] } : undefined }
    : { id: 'assets', label: 'Assets logged', percent: assets.length ? 100 : 0, missing: assets.length ? 0 : 1, path: '/asset/new' };

  // 2. Proof documents attached: every asset has its recommended papers.
  const rows = svc.documentChecklist().filter((r) => r.kind === 'asset');
  const lacking = rows.filter((r) => r.missing.length);
  const proof: ReadinessSegment = { id: 'proof', label: 'Proof documents attached', percent: rows.length ? pct(rows.length - lacking.length, rows.length) : 0, missing: lacking.length, path: lacking[0] ? `/asset/${lacking[0].id}` : '/checklist' };

  // 3. IDs valid: recorded licences and passports have not expired.
  const vis = new Set(svc.visibleMembers().map((m) => m.id));
  const ids = svc.identities.filter((i) => !i.deletedAt && vis.has(i.memberId));
  const expired = ids.filter((i) => i.expiryDate && i.expiryDate < today);
  const firstMember = svc.visibleMembers()[0]?.id ?? '';
  const idSeg: ReadinessSegment = { id: 'ids', label: 'IDs valid', percent: ids.length ? pct(ids.length - expired.length, ids.length) : 0, missing: ids.length ? expired.length : 1, path: `/member/${expired[0]?.memberId ?? (ids.length ? ids[0].memberId : firstMember)}` };

  // 4. Nominee ready: every asset that takes a nominee has one.
  const needs = assets.filter((a) => !svc.isLiability(a) && !NO_NOMINEE.includes(a.categoryId));
  const noNominee = needs.filter((a) => !a.nominee?.trim());
  const nominee: ReadinessSegment = { id: 'nominee', label: 'Nominee ready', percent: needs.length ? pct(needs.length - noNominee.length, needs.length) : 0, missing: noNominee.length, path: noNominee[0] ? `/asset/edit` : '/checklist', params: noNominee[0] ? { id: noNominee[0].id } : undefined };

  const segments = [logged, proof, idSeg, nominee];
  return { percent: Math.round(segments.reduce((s, x) => s + x.percent, 0) / segments.length), segments };
}

// ---------------------------------------------------------------- last updated by

/** "Last updated by Ravi · 2 hours ago" from the newest activity entry the person can see. */
export function lastUpdated(svc: VaultService): { name: string; at: string; text: string } | null {
  const e = svc.activityFor()[0];
  if (!e) return null;
  const name = svc.memberName(e.actorId);
  return { name, at: e.at, text: `Last updated by ${name} · ${relativeTime(e.at, svc.now())}` };
}

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", "4 days ago", "on 2 Dec 2026". */
export function relativeTime(iso: string, now: Date): string {
  const ms = now.getTime() - Date.parse(iso);
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} minute${min === 1 ? '' : 's'} ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = daysBetween(iso.slice(0, 10), now.toISOString().slice(0, 10));
  if (d <= 1) return 'yesterday';
  if (d < 30) return `${d} days ago`;
  return `on ${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
}
