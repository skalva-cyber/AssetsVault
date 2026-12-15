// Statement forwarding (plan section 12e).
//
// Each family can turn on its own forwarding address, <alias>@<EXPO_PUBLIC_INBOUND_DOMAIN>. A family member
// forwards a bank or broker statement email there; the mail provider (Brevo, Postmark or Resend inbound)
// posts it to /api/inbound-email, which calls handleInbound() below.
//
// Rules it keeps:
// - Unknown address: 404. More than 30 forwarded emails for one family in an hour: 429.
// - Only an active adult or admin member of that family may forward. Anyone else: 403, nothing kept.
// - The statement is read with the same parser as the Statement Agent. Only the figures are kept, and
//   every account number is cut to its last 4 digits. The email body and attachments are never stored.
// - The result waits under "Needs you" (status pending_review). It is never applied on its own, even
//   when the family switched auto-apply on: an admin confirms every forwarded balance.
import type { VaultService } from './service';
import { agentState, INSTITUTIONS, InboxMessage, matchStatement, maskNumbers, parseMessage, saveState, StatementProposal } from './statements';
import type { ID, Member } from './types';
import { randomBytes, uid } from './util';

export const INBOUND_LIMIT_PER_HOUR = 30;

/** The mail domain for forwarding addresses, or undefined when none is connected yet. */
export function inboundDomain(): string | undefined {
  // Written out in full so Expo puts the value into the web build.
  const d = process.env.EXPO_PUBLIC_INBOUND_DOMAIN ?? '';
  return d.trim().toLowerCase() || undefined;
}

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '');
  return s || 'family';
}

export function newAlias(householdName: string, bytes: Uint8Array = randomBytes(4)): string {
  const token = Array.from(bytes.slice(0, 4), (b) => ALPHABET[b % ALPHABET.length]).join('');
  return `${slugify(householdName)}-${token}`;
}

/** The family's forwarding address, when it is on and a mail domain is connected. */
export function inboundAddress(svc: VaultService, domain = inboundDomain()): string | undefined {
  const alias = svc.household?.settings.inboundAlias;
  return alias && domain ? `${alias}@${domain}` : undefined;
}

function requireAdmin(svc: VaultService) {
  if (svc.me?.role !== 'admin') throw new Error('Only a family admin can change the forwarding address');
}

/** Turn forwarding on (keeps an existing address). Admins only. */
export async function enableForwarding(svc: VaultService): Promise<string> {
  requireAdmin(svc);
  const cur = svc.household!.settings.inboundAlias;
  if (cur) return cur;
  const alias = newAlias(svc.household!.name);
  await svc.updateSettings({ inboundAlias: alias });
  return alias;
}

/** A new address; the old one stops working at once. Admins only. */
export async function regenerateAlias(svc: VaultService): Promise<string> {
  requireAdmin(svc);
  const alias = newAlias(svc.household!.name);
  await svc.updateSettings({ inboundAlias: alias });
  return alias;
}

export async function disableForwarding(svc: VaultService) {
  requireAdmin(svc);
  await svc.updateSettings({ inboundAlias: undefined });
}

/** The alias part of the first recipient on the forwarding domain, lower-cased. */
export function aliasFromRecipients(recipients: string[], domain: string): string | undefined {
  const d = domain.toLowerCase();
  for (const r of recipients) {
    for (const m of String(r).toLowerCase().matchAll(/([a-z0-9._+-]+)@([a-z0-9.-]+)/g)) {
      if (m[2] === d) return m[1].split('+')[0];
    }
  }
  return undefined;
}

export function senderAddress(from: string): string {
  const m = /<([^>]+)>/.exec(from);
  return (m ? m[1] : from).trim().toLowerCase();
}

// ---------------------------------------------------------------- the webhook's side

/** What /api/inbound-email stores (one row of inbound_statements). Figures only. */
export interface InboundRow {
  id: ID;
  householdId: ID;
  receivedAt: string;
  createdAt: string;
  /** The forwarding member (an address of the family itself). */
  forwardedBy: string;
  /** The original sender, when the forward shows it (e.g. alerts@chase.com). */
  from: string;
  subject: string;
  result: 'statement' | 'unreadable';
  institution?: string;
  kind?: 'bank' | 'demat';
  last4?: string;
  clientId?: string;
  dpId?: string;
  balance?: number;
  asOf?: string;
  label?: string;
  note?: string;
  status: 'pending_review';
  autoApplied: false;
}

export interface InboundEmail {
  to: string[];
  from: string;
  subject: string;
  text: string;
  date?: string;
  attachments: { filename: string; mimeType: string; bytes: Uint8Array }[];
}

export interface InboundDeps {
  /** The family whose settings.inboundAlias equals the alias, with its members. */
  findHousehold(alias: string): Promise<{ id: ID; members: Member[] } | undefined>;
  /** How many rows that family received since the given time. */
  countSince(householdId: ID, sinceIso: string): Promise<number>;
  insert(row: InboundRow): Promise<void>;
  now?: () => Date;
}

export interface InboundResult {
  status: 200 | 202 | 403 | 404 | 422 | 429;
  body: { ok: boolean; error?: string; id?: ID; result?: InboundRow['result'] };
}

/** The original sender of a forwarded email, from the "From:" line the forward quotes. */
export function forwardedSender(text: string): string | undefined {
  const m = /^[ >]*From:\s*(.+)$/im.exec(text);
  return m ? m[1].trim() : undefined;
}

const tail4 = (s?: string) => (s ? s.replace(/[^0-9A-Za-z]/g, '').slice(-4) : undefined);

export async function handleInbound(mail: InboundEmail, domain: string, deps: InboundDeps): Promise<InboundResult> {
  const now = deps.now?.() ?? new Date();
  const alias = aliasFromRecipients(mail.to, domain);
  if (!alias) return { status: 404, body: { ok: false, error: 'unknown address' } };
  const hh = await deps.findHousehold(alias);
  if (!hh) return { status: 404, body: { ok: false, error: 'unknown address' } };
  const sender = senderAddress(mail.from);
  const member = hh.members.find((m) => !m.deletedAt && m.role !== 'minor' && (m.email ?? '').trim().toLowerCase() === sender);
  if (!member) return { status: 403, body: { ok: false, error: 'sender is not a member of this family' } };
  const since = new Date(now.getTime() - 3_600_000).toISOString();
  if ((await deps.countSince(hh.id, since)) >= INBOUND_LIMIT_PER_HOUR) return { status: 429, body: { ok: false, error: 'too many forwarded emails this hour' } };

  // Read it the way the Statement Agent does, with the original bank sender when the forward shows it.
  const original = forwardedSender(mail.text) ?? mail.from;
  const msg: InboxMessage = { id: uid('in'), from: original, subject: mail.subject.replace(/^\s*(fwd?|fw):\s*/i, ''), date: mail.date ?? now.toISOString(), text: mail.text, attachments: mail.attachments };
  const r = await parseMessage(msg);
  if (!r.ok && (r.reason === 'not-a-statement' || r.reason === 'unknown-institution')) {
    return { status: 422, body: { ok: false, error: 'This does not look like a bank or broker statement we can read' } };
  }
  const base = {
    id: uid('inb'),
    householdId: hh.id,
    receivedAt: msg.date,
    createdAt: now.toISOString(),
    forwardedBy: sender,
    from: senderAddress(original),
    subject: maskNumbers(msg.subject).slice(0, 140),
    status: 'pending_review' as const,
    autoApplied: false as const,
  };
  let row: InboundRow;
  if (r.ok) {
    const s = r.statement;
    row = { ...base, result: 'statement', institution: s.institution.name, kind: s.kind, last4: tail4(s.last4), clientId: tail4(s.clientId), dpId: tail4(s.dpId), balance: s.balance, asOf: s.asOf, label: s.label };
  } else {
    row = { ...base, result: 'unreadable', institution: r.institution?.name, kind: r.institution?.kind, note: r.detail ?? 'Found a statement but could not read a closing balance. Enter it yourself.' };
  }
  await deps.insert(row);
  return { status: 202, body: { ok: true, id: row.id, result: row.result } };
}

// ---------------------------------------------------------------- the app's side

/** Hash kept in the agent's processed list so a forwarded row is imported once. */
const rowKey = (id: ID) => `inbound:${id}`;

/**
 * Bring forwarded statements into the Statement Agent's "Needs you" list. Admins only (the rows are deleted
 * once imported). Nothing is applied: each one waits for an admin's OK, whatever auto-apply is set to.
 */
export async function importInbound(svc: VaultService): Promise<StatementProposal[]> {
  if (!svc.isOpen || svc.me?.role !== 'admin') return [];
  const rows = await svc.backend.list<InboundRow & { householdId: ID }>('inbound', svc.household!.id);
  if (!rows.length) return [];
  const st = agentState(svc);
  const seen = new Set(st.processed);
  const fresh: StatementProposal[] = [];
  for (const row of rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const key = rowKey(row.id);
    if (!seen.has(key)) {
      seen.add(key);
      st.processed.push(key);
      const inst = INSTITUTIONS.find((i) => i.name === row.institution);
      const base = { id: uid('stm'), messageHash: key, receivedAt: row.receivedAt, from: row.from, subject: row.subject, createdAt: svc.nowIso(), institution: row.institution, kind: row.kind, status: 'pending_review' as const, autoApplied: false as const, forwardedBy: row.forwardedBy };
      if (row.result === 'statement' && inst && row.balance != null && row.asOf) {
        const m = matchStatement(svc, { institution: inst, kind: row.kind ?? inst.kind, last4: row.last4, clientId: row.clientId, dpId: row.dpId, balance: row.balance, asOf: row.asOf, label: row.label ?? '' });
        const hint = row.last4 ? `ending ${row.last4}` : row.clientId ? `client ID …${row.clientId}` : row.dpId ? `DP / BO ID …${row.dpId}` : undefined;
        fresh.push({ ...base, accountHint: hint, balance: row.balance, asOf: row.asOf, assetId: m.asset?.id, assetTitle: m.asset?.title, oldValue: m.asset?.currentValue, confidence: m.confidence === 'high' ? 'medium' : m.confidence, note: `Forwarded by ${row.forwardedBy}. ${m.why}` });
      } else {
        fresh.push({ ...base, confidence: 'none', note: `Forwarded by ${row.forwardedBy}. ${row.note ?? 'Enter the closing balance yourself.'}` });
      }
    }
    try {
      await svc.backend.remove('inbound', svc.household!.id, row.id);
    } catch {
      /* removed on the next import */
    }
  }
  if (fresh.length) {
    st.proposals = [...fresh.reverse(), ...st.proposals];
    await saveState(svc, st);
  }
  return fresh;
}
