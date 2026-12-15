// "Upload to web": copies the family vault kept on this laptop into the person's web account (the cloud vault),
// creating the web family the first time, then emails the designated address the web link and how to sign in.
//
// The laptop copy stays the main copy. The first upload creates the web family with the SAME family id and the
// SAME wrapped data key, so every document is uploaded exactly as it is stored on the laptop (still encrypted)
// and later uploads update the same web family instead of making a second one.
//
//  - merge (default): a three-way merge against what both sides held after the last upload (the "sync base", kept on
//    the laptop). An item changed only on the laptop is copied up, whatever the two clocks say; an item changed only on
//    the web keeps the web version; an item changed on both is a conflict, and the later edit wins (conflicts are
//    counted and shown). Deletions travel as tombstones (deletedAt), so an item deleted on either side stays deleted
//    unless the other side edited it afterwards. An item the laptop removed for good (bin emptied) is removed on the
//    web too, unless the web changed it since the last upload. Items created on the web are kept. Without a sync base
//    (first upload, or an older app) the later timestamp wins.
//  - replace: the web family becomes an exact copy of the laptop (items only on the web are removed).
//
// If the web account already has a DIFFERENT family (made on the website), the laptop data is added into that family
// through the backup/restore path (new ids, documents re-encrypted with that family's key).
import { AccessDenied, Backend, Row, Table } from './backend';
import { EmailTransport } from './email';
import { VaultService } from './service';
import { Household } from './types';
import { isValidEmail } from './util';

export type UploadMode = 'merge' | 'replace';

/** What the web account holds before an upload (shown on the confirm step). */
export interface WebTarget {
  /** 'new': no family online yet; 'same': this laptop family was uploaded before; 'other': a different family made on the web. */
  kind: 'new' | 'same' | 'other';
  household?: Household;
  /** Items in the web family now (assets / documents), for the confirm text. */
  assets?: number;
  documents?: number;
}

export interface UploadResult {
  kind: WebTarget['kind'];
  householdId: string;
  /** Rows written per table. */
  counts: Record<string, number>;
  /** Document files copied. */
  files: number;
  /** Web items removed: web-only items (replace), or items the laptop removed for good (merge). */
  removed: number;
  /** Web items kept because they were changed on the web (merge only). */
  keptNewerOnWeb: number;
  /** Items changed on BOTH the laptop and the web since the last upload; the later edit was kept (merge only). */
  conflicts: number;
  /** What both sides hold after this upload: pass it back as `base` next time (store it on the laptop). */
  base: SyncBase;
  emailed: boolean;
  emailError?: string;
}

// Order matters: members first (household access and owners), documents after the assets they belong to.
const TABLES: Table[] = ['members', 'categories', 'assets', 'identities', 'documents', 'activity', 'reports', 'approvals'];
/** Tables where "replace" removes web-only items (history tables, such as the activity log, are kept). */
const REPLACEABLE = new Set<Table>(['members', 'categories', 'assets', 'identities', 'documents']);

/** The admins of the laptop family that can be the web account (must have an email). */
export function uploadEmailChoices(local: VaultService): string[] {
  return local.activeMembers.filter((m) => m.role === 'admin' && m.email).map((m) => m.email!.toLowerCase());
}

/** Checks the designated email before any code is sent: it must be an admin of this family on the laptop. */
export function checkUploadEmail(local: VaultService, email: string): string {
  const e = email.trim().toLowerCase();
  if (!isValidEmail(e)) throw new Error('Enter a valid email address');
  if (local.me?.role !== 'admin') throw new AccessDenied('Only a family admin can upload the family to the web');
  if (!uploadEmailChoices(local).includes(e)) throw new Error('Use the email of a family admin. To use a new address, first put it in that admin\'s profile.');
  return e;
}

/** Looks at the signed-in web account: is there a family online yet? */
export async function webTarget(local: VaultService, cloud: Backend): Promise<WebTarget> {
  if (!cloud.currentUser()) throw new AccessDenied('Sign in to the web account first');
  const hs = await cloud.myHouseholds();
  const same = hs.find((h) => h.id === local.household!.id);
  const pick = same ?? hs[0];
  if (!pick) return { kind: 'new' };
  const [assets, documents] = await Promise.all([cloud.list<Row>('assets', pick.id), cloud.list<Row>('documents', pick.id)]);
  return {
    kind: same ? 'same' : 'other',
    household: pick,
    assets: assets.filter((a) => !a.deletedAt).length,
    documents: documents.filter((d) => !d.deletedAt).length,
  };
}

/**
 * Per item, the change stamp both sides agreed on after the last upload: `${table}:${id}` -> stamp.
 * Comparing each side against this base (not the two clocks against each other) means a laptop whose clock is
 * wrong cannot silently overwrite newer web edits, nor lose its own edits to an older web copy.
 */
export type SyncBase = Record<string, string>;

/** The latest change stamp of a row: its last edit, or its deletion if that came later. */
export function stamp(r: Row): string {
  const s = [r.updatedAt, r.deletedAt, r.at, r.decidedAt, r.requestedAt, r.createdAt, r.uploadedAt].filter((x) => typeof x === 'string' && x) as string[];
  return s.length ? s.reduce((a, b) => (b > a ? b : a)) : '';
}

export type MergeChoice = 'laptop' | 'web' | 'same';
/**
 * Three-way choice for one item that exists on both sides. `base` is the stamp both held after the last upload.
 * Returns which copy to keep and whether it was a conflict (both changed).
 */
export function mergeChoice(laptop: Row, web: Row, base?: string): { keep: MergeChoice; conflict: boolean } {
  const sl = stamp(laptop);
  const sw = stamp(web);
  if (sl === sw) return { keep: 'same', conflict: false };
  if (base !== undefined) {
    const webChanged = sw !== base;
    const laptopChanged = sl !== base;
    if (!webChanged) return { keep: 'laptop', conflict: false };
    if (!laptopChanged) return { keep: 'web', conflict: false };
    return { keep: sw > sl ? 'web' : 'laptop', conflict: true };
  }
  return { keep: sw > sl ? 'web' : 'laptop', conflict: false };
}

/**
 * Copies the open laptop family into the signed-in web account.
 * `local` must be open (signed in on the laptop as an admin); `cloud` must be signed in as the designated email.
 */
export async function uploadToWeb(
  local: VaultService,
  cloud: Backend,
  opts: { mode?: UploadMode; mail?: EmailTransport; webUrl: string; now?: () => Date; onProgress?: (msg: string) => void; base?: SyncBase },
): Promise<UploadResult> {
  const mode = opts.mode ?? 'merge';
  const say = opts.onProgress ?? (() => {});
  const user = cloud.currentUser();
  if (!user) throw new AccessDenied('Sign in to the web account first');
  const email = checkUploadEmail(local, user.email);
  const h = local.household!;
  const admin = local.activeMembers.find((m) => m.role === 'admin' && m.email?.toLowerCase() === email)!;
  const target = await webTarget(local, cloud);
  const result: UploadResult = { kind: target.kind, householdId: h.id, counts: {}, files: 0, removed: 0, keptNewerOnWeb: 0, conflicts: 0, base: {}, emailed: false };
  // A base from an earlier upload only applies to the same web family.
  const oldBase: SyncBase = target.kind === 'same' ? (opts.base ?? {}) : {};
  const base: SyncBase = {};
  const nowIso = () => (opts.now?.() ?? new Date()).toISOString();
  /** Takes an item off the web the way the app does: people and ID records are marked removed, the rest deleted. */
  const removeOnWeb = async (t: Table, w: Row) => {
    if (t === 'members' || t === 'identities') {
      await cloud.upsertMany(t, [{ ...w, deletedAt: nowIso(), householdId: h.id }]);
    } else {
      if (t === 'documents' && w.storagePath) await cloud.removeFile(String(w.storagePath)).catch(() => {});
      await cloud.remove(t, h.id, String(w.id));
    }
  };

  if (target.kind === 'other') {
    // A family already made on the website: add the laptop data into it (backup -> restore, merges by id/email).
    say('Adding your laptop data to your web family…');
    const web = new VaultService({ backend: cloud, mail: { name: 'none', send: async () => ({ id: 'none' }) }, appUrl: opts.webUrl, now: opts.now });
    await web.openHousehold(target.household!.id);
    if (web.me?.role !== 'admin') throw new AccessDenied('This web account is not an admin of its web family');
    // Loaded only here: exports.ts pulls in the spreadsheet and ZIP libraries, which the app does not need at start.
    const { exportJsonBackup, importJsonBackup } = await import('./exports');
    const backup = await exportJsonBackup(local, { includeFiles: true });
    result.counts = await importJsonBackup(web, backup);
    result.files = local.documents.filter((d) => !d.deletedAt).length;
    result.householdId = web.household!.id;
  } else {
    if (target.kind === 'new') {
      say('Creating your web account’s family…');
      // Same id and same wrapped key: the web family opens with the same sign-in (and passphrase, if any).
      await cloud.createHousehold(JSON.parse(JSON.stringify(h)), { ...admin, householdId: h.id } as unknown as Row);
    } else {
      // Keep any newer family key or extra lock made on the web, so its files still open after the upload.
      const merged = await local.mergeKeysFrom(target.household!);
      await cloud.updateHousehold(JSON.parse(JSON.stringify(merged)));
    }
    for (const t of TABLES) {
      say(`Uploading ${t}…`);
      const mine: Row[] = (await local.backend.list<Row>(t, h.id)).map((r) => ({ ...r, householdId: h.id }));
      const theirs = new Map((await cloud.list<Row>(t, h.id)).map((r) => [r.id, r]));
      // The activity log is append-only online: only entries not online yet are added.
      let rows = t === 'activity' ? mine.filter((r) => !theirs.has(r.id)) : mine;
      if (mode === 'merge' && t !== 'activity') {
        rows = [];
        for (const r of mine) {
          const key = `${t}:${r.id}`;
          const w = theirs.get(r.id);
          if (!w) {
            rows.push(r);
            continue;
          }
          const { keep, conflict } = mergeChoice(r, w, oldBase[key]);
          if (conflict) result.conflicts++;
          if (keep === 'web') {
            result.keptNewerOnWeb++;
            // Changed only on the web: the laptop still holds the old base. After a conflict there is no common base.
            if (!conflict && oldBase[key] !== undefined) base[key] = oldBase[key];
          } else rows.push(r);
        }
      }
      if (t === 'documents') {
        for (const d of rows) {
          if (!d.storagePath) continue;
          const w = theirs.get(d.id);
          if (w && w.nonce === d.nonce && w.storagePath === d.storagePath) continue; // same file already online
          const bytes = await local.backend.downloadSigned(await local.backend.createSignedUrl(String(d.storagePath), 300));
          await cloud.uploadFile(String(d.storagePath), bytes);
          result.files++;
        }
      }
      await cloud.upsertMany(t, rows);
      result.counts[t] = rows.length;
      if (t !== 'activity') for (const r of rows) base[`${t}:${r.id}`] = stamp(r);
      if (REPLACEABLE.has(t)) {
        const keep = new Set(mine.map((r) => r.id));
        for (const [id, w] of theirs) {
          if (keep.has(id) || w.deletedAt) continue;
          if (t === 'members' && String(w.email ?? '').toLowerCase() === email) continue; // never remove yourself
          if (mode === 'merge') {
            // Online only. Removed for good on the laptop (it was in the last upload) and untouched on the web since:
            // remove it on the web too, so it does not come back. Anything else (made or changed on the web) is kept.
            const b = oldBase[`${t}:${id}`];
            if (b === undefined || stamp(w) !== b) continue;
          }
          await removeOnWeb(t, w);
          result.removed++;
        }
      }
    }
    result.base = base;
    // Every adult with an email can sign in to the web family too.
    for (const m of local.activeMembers) if (m.email && m.role !== 'minor') await cloud.grantAccess(h.id, m.email.toLowerCase());
  }

  if (opts.mail) {
    try {
      await opts.mail.send(webAccountEmail({ email, familyName: h.name, webUrl: opts.webUrl, kind: target.kind, passphrase: !h.autoKey, assets: local.liveAssets().length, documents: local.documents.filter((d) => !d.deletedAt).length }));
      result.emailed = true;
    } catch (e: any) {
      result.emailError = String(e?.message ?? e);
    }
  }
  return result;
}

/** The email sent to the designated address: the web link and how to sign in (an emailed code, never a password). */
export function webAccountEmail(p: { email: string; familyName: string; webUrl: string; kind: WebTarget['kind']; passphrase: boolean; assets: number; documents: number }) {
  const url = p.webUrl.replace(/\/?$/, '/');
  const created = p.kind === 'new';
  const subject = created ? `Your AssetsVault web account is ready: ${p.familyName}` : `Your laptop vault was uploaded to AssetsVault: ${p.familyName}`;
  const lines = [
    created ? `Your AssetsVault web account has been created and your family "${p.familyName}" was copied to it from your laptop.` : `Your family "${p.familyName}" was copied from your laptop to your AssetsVault web account.`,
    '',
    `Uploaded: ${p.assets} asset(s) and ${p.documents} document(s).`,
    '',
    `Web link: ${url}`,
    `Sign-in email: ${p.email}`,
    'Password: none. AssetsVault never uses passwords. On the sign-in page enter this email and press "Email me a code"; a 6-digit code arrives in this inbox. Gmail users can also press "Continue with Google".',
    ...(p.passphrase ? ['Your family passphrase is the same as on the laptop. It is never sent by email.'] : []),
    '',
    'Your laptop copy stays on the laptop. Press "Upload to web" again any time to send the latest changes.',
    'If you did not ask for this, ignore this email: nobody can sign in without the code sent to this inbox.',
  ];
  const esc = (s: string) => s.replace(/[<&>"]/g, (c) => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' })[c]!);
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">
<p>${esc(lines[0])}</p><p>${esc(lines[2])}</p>
<p><a href="${esc(url)}" style="background:#164A32;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open AssetsVault on the web</a></p>
<p><b>Web link:</b> <a href="${esc(url)}">${esc(url)}</a><br><b>Sign-in email:</b> ${esc(p.email)}<br><b>Password:</b> none. Enter this email on the sign-in page and press "Email me a code"; a 6-digit code arrives in this inbox. Gmail users can also press "Continue with Google".</p>
${p.passphrase ? '<p>Your family passphrase is the same as on the laptop. It is never sent by email.</p>' : ''}
<p style="color:#555">Your laptop copy stays on the laptop. Press "Upload to web" again any time to send the latest changes.<br>If you did not ask for this, ignore this email: nobody can sign in without the code sent to this inbox.</p></div>`;
  return { to: [p.email], subject, text: lines.join('\n'), html };
}
