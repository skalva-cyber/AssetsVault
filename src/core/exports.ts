// Exports: PDF asset statement, Excel (one sheet per category), CSV, JSON backup (optionally
// encrypted), and a ZIP of all documents organised as Member/Category/Asset. Plus imports.
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { LockedError, Row } from './backend';
import { decryptWithPassphrase, encryptWithPassphrase } from './crypto';
import { PdfWriter } from './pdf';
import { kindLabel, loanOutstanding, ownerIds, VaultService } from './service';
import { Asset, CategoryDef, VaultDocument } from './types';
import { formatDate, formatDateTime, formatMoneyAscii, fromBase64, mask, parseDate, toBase64, utf8Decode, utf8Encode, uid } from './util';

export interface ExportScope {
  memberId?: string;
  categoryId?: string;
}

function scopedAssets(svc: VaultService, scope: ExportScope): Asset[] {
  return svc.visibleAssets(scope.memberId).filter((a) => !scope.categoryId || a.categoryId === scope.categoryId);
}

function scopeLabel(svc: VaultService, scope: ExportScope) {
  const parts = [scope.memberId ? svc.memberName(scope.memberId) : 'Whole family'];
  if (scope.categoryId) parts.push(svc.category(scope.categoryId)?.label ?? '');
  return parts.join(' - ');
}

/** Flat row for spreadsheets/CSV. Sensitive fields are masked. */
function assetRow(svc: VaultService, a: Asset, cat: CategoryDef, scope: ExportScope) {
  const share = scope.memberId ? a.owners.find((o) => o.memberId === scope.memberId)?.percent ?? 0 : 100;
  const row: Record<string, string | number> = {
    ID: a.id,
    Title: a.title,
    Category: cat.label,
    Owners: svc.ownersText(a.owners),
    Currency: a.currency,
    'Current value': a.currentValue,
    'Value (INR, share)': Math.round((svc.valueInBase(a) * share) / 100),
    'Acquisition type': a.acquisitionType ?? '',
    'Acquired from': a.acquiredFrom ?? '',
    'Acquisition value': a.acquisitionValue ?? '',
    'Acquisition date': formatDate(a.acquisitionDate),
    Nominee: a.nominee ?? '',
    Tags: a.tags.join(', '),
    Links: a.links.join(' '),
    Notes: a.notes ?? '',
    Documents: svc.documentsFor('asset', a.id).length,
    'Missing documents': svc.missingDocs(a).join(', '),
  };
  for (const f of cat.fields) {
    const v = a.fields[f.key];
    row[f.label] = v === undefined ? '' : f.sensitive ? mask(String(v)) : f.type === 'date' ? formatDate(String(v)) : (v as any);
  }
  if (a.categoryId.startsWith('loan_')) row['Outstanding'] = loanOutstanding(a);
  row['Updated'] = formatDateTime(a.updatedAt);
  return row;
}

export function exportCsv(svc: VaultService, scope: ExportScope = {}): string {
  const rows = scopedAssets(svc, scope).map((a) => assetRow(svc, a, svc.category(a.categoryId)!, scope));
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    // Neutralise spreadsheet formula injection.
    const safe = /^[=+\-@]/.test(s) && isNaN(Number(s)) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return '﻿' + [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\r\n');
}

export function exportXlsx(svc: VaultService, scope: ExportScope = {}): Uint8Array {
  const wb = XLSX.utils.book_new();
  const assets = scopedAssets(svc, scope);
  const summary = svc.categories
    .map((c) => {
      const list = assets.filter((a) => a.categoryId === c.id);
      return { Category: c.label, Items: list.length, 'Value (INR)': Math.round(list.reduce((s, a) => s + svc.valueInBase(a), 0)) };
    })
    .filter((r) => r.Items > 0);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary.length ? summary : [{ Category: 'No assets', Items: 0, 'Value (INR)': 0 }]), 'Summary');
  const used = new Set<string>(['Summary']);
  for (const c of svc.categories) {
    const list = assets.filter((a) => a.categoryId === c.id);
    if (!list.length) continue;
    let name = c.label.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    while (used.has(name)) name = name.slice(0, 28) + uid().slice(0, 3);
    used.add(name);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(list.map((a) => assetRow(svc, a, c, scope))), name);
  }
  const members = svc.visibleMembers().map((m) => ({
    Name: m.name,
    Relation: m.relation,
    Role: m.role,
    Email: m.email ?? '',
    'Driving licence': mask(svc.identitiesFor(m.id).find((i) => i.kind === 'driving_licence')?.number),
    'DL expiry': formatDate(svc.identitiesFor(m.id).find((i) => i.kind === 'driving_licence')?.expiryDate),
    Passport: mask(svc.identitiesFor(m.id).find((i) => i.kind === 'passport')?.number),
    'Passport expiry': formatDate(svc.identitiesFor(m.id).find((i) => i.kind === 'passport')?.expiryDate),
    // US families: state ID and SSN last 4 (masked), only when someone has them.
    ...(svc.identities.some((i) => !i.deletedAt && i.kind === 'state_id')
      ? { 'State ID': mask(svc.identitiesFor(m.id).find((i) => i.kind === 'state_id')?.number), 'State ID expiry': formatDate(svc.identitiesFor(m.id).find((i) => i.kind === 'state_id')?.expiryDate) }
      : {}),
    ...(svc.members.some((x) => x.ssnLast4) ? { 'SSN (last 4)': m.ssnLast4 ? `•••-••-${m.ssnLast4}` : '' } : {}),
    [`Net worth (${svc.household?.settings.baseCurrency ?? 'INR'})`]: Math.round(svc.netWorth([m.id])),
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(members), 'Members');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}

/**
 * "Download everything" as ONE Excel workbook: every item this person can see, on separate sheets.
 * Admins get full numbers (PAN, Aadhaar, account and ID numbers); everyone else sees them masked, as on screen.
 * Document files themselves are not inside a spreadsheet: they are listed here, and the ZIP export holds them.
 */
export function exportEverythingXlsx(svc: VaultService, opts: { full?: boolean } = {}): Uint8Array {
  const full = !!opts.full && svc.me?.role === 'admin';
  const show = (v: unknown, sensitive?: boolean) => (v === undefined || v === null ? '' : sensitive && !full ? mask(String(v)) : String(v));
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  const sheet = (title: string, rows: Record<string, unknown>[], empty: string) => {
    let name = title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    while (used.has(name)) name = name.slice(0, 27) + uid().slice(0, 4);
    used.add(name);
    // Neutralise spreadsheet formula injection in typed text.
    const safe = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && /^[=+\-@]/.test(v) && isNaN(Number(v)) ? `'${v}` : v])));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(safe.length ? safe : [{ Note: empty }]), name);
  };
  const members = svc.visibleMembers();
  const memberIds = new Set(members.map((m) => m.id));
  const assets = svc.visibleAssets();
  const live = (x: { deletedAt?: string | null }) => !x.deletedAt;
  const docs = svc.documents.filter((d) => live(d) && svc.canViewDocument(d));
  const base = svc.household!.settings.baseCurrency;
  const assetFields = (a: Asset, c: CategoryDef) => {
    const row: Record<string, unknown> = {};
    for (const f of c.fields) {
      const v = a.fields[f.key];
      row[f.label] = v === undefined ? '' : f.type === 'date' ? formatDate(String(v)) : f.sensitive ? show(v, true) : (v as any);
    }
    return row;
  };
  const assetBase = (a: Asset) => ({
    ID: a.id,
    Title: a.title,
    Category: svc.category(a.categoryId)?.label ?? a.categoryId,
    Owners: svc.ownersText(a.owners),
    Currency: a.currency,
    'Current value': a.currentValue,
    [`Value (${base})`]: Math.round(svc.valueInBase(a)),
    'Owed (debt)': svc.isLiability(a) ? 'Yes' : '',
    'Acquisition type': a.acquisitionType ?? '',
    'Acquired from': a.acquiredFrom ?? '',
    'Acquisition value': a.acquisitionValue ?? '',
    'Acquisition date': formatDate(a.acquisitionDate),
    Nominee: a.nominee ?? '',
    Tags: a.tags.join(', '),
    Links: a.links.join(' '),
    Notes: a.notes ?? '',
    Documents: svc.documentsFor('asset', a.id).length,
    'Missing documents': svc.missingDocs(a).join(', '),
    ...(a.categoryId.startsWith('loan_') ? { Outstanding: loanOutstanding(a) } : {}),
    'Added on': formatDateTime(a.createdAt),
    'Updated on': formatDateTime(a.updatedAt),
  });

  sheet('Summary', [
    { Item: 'Family', Value: svc.household!.name },
    { Item: 'Downloaded on', Value: formatDateTime(svc.nowIso()) },
    { Item: 'Downloaded by', Value: svc.me?.name ?? '' },
    { Item: 'Family currency', Value: base },
    { Item: `Net worth (${base})`, Value: Math.round(svc.netWorth()) },
    { Item: 'Members', Value: members.filter(live).length },
    { Item: 'Assets', Value: assets.length },
    { Item: 'Documents', Value: docs.length },
    { Item: 'Numbers', Value: full ? 'Shown in full (admin download)' : 'Masked' },
    ...svc.categories
      .map((c) => ({ c, list: assets.filter((a) => a.categoryId === c.id) }))
      .filter((x) => x.list.length)
      .map((x) => ({ Item: `${x.c.label} (${x.list.length})`, Value: Math.round(x.list.reduce((t, a) => t + svc.valueInBase(a), 0)) })),
  ], 'Nothing yet');
  sheet('All assets', assets.map((a) => ({ ...assetBase(a), ...assetFields(a, svc.category(a.categoryId)!) })), 'No assets yet');
  for (const c of svc.categories) {
    const list = assets.filter((a) => a.categoryId === c.id);
    if (list.length) sheet(c.label, list.map((a) => ({ ...assetBase(a), ...assetFields(a, c) })), '');
  }
  sheet('Members', members.filter(live).map((m) => ({
    Name: m.name,
    Relation: m.relation,
    Role: m.role,
    'Date of birth': formatDate(m.dob),
    Email: m.email ?? '',
    Mobile: m.mobile ?? '',
    PAN: show(m.pan, true),
    Aadhaar: show(m.aadhaar, true),
    Guardians: (m.guardianIds ?? []).map((g) => svc.memberName(g)).join(', '),
    [`Net worth (${base})`]: Math.round(svc.netWorth([m.id])),
    'View only': m.viewOnly ? 'Yes' : '',
  })), 'No members');
  sheet('ID records', svc.identities.filter((i) => live(i) && memberIds.has(i.memberId)).map((i) => ({
    Member: svc.memberName(i.memberId),
    Kind: i.kind === 'passport' ? 'Passport' : 'Driving licence',
    Number: show(i.number, true),
    'Issued by': i.issuedBy ?? '',
    'Vehicle classes': i.vehicleClasses ?? '',
    'File number': i.fileNumber ?? '',
    'Issue date': formatDate(i.issueDate),
    'Expiry date': formatDate(i.expiryDate),
  })), 'No driving licence or passport details yet');
  const docParent = (d: VaultDocument) =>
    d.parentType === 'asset' ? svc.asset(d.parentId)?.title ?? '' : d.parentType === 'member' ? svc.memberName(d.parentId) : (() => { const i = svc.identities.find((x) => x.id === d.parentId); return i ? `${svc.memberName(i.memberId)} - ${i.kind === 'passport' ? 'Passport' : 'Driving licence'}` : ''; })();
  sheet('Documents', docs.map((d) => ({
    'Attached to': docParent(d),
    Title: d.title,
    'Document type': d.docType,
    'Document number': show(d.docNumber),
    'Issue date': formatDate(d.issueDate),
    'Expiry date': formatDate(d.expiryDate),
    'File name': d.fileName,
    'Size (KB)': Math.round(d.size / 1024),
    Uploaded: formatDateTime(d.uploadedAt),
    'Uploaded by': svc.memberName(d.uploadedBy),
    Notes: d.notes ?? '',
  })), 'No documents yet');
  sheet('Loan repayments', assets.flatMap((a) => (a.repayments ?? []).map((r) => ({ Loan: a.title, Date: formatDate(r.date), Amount: r.amount, Note: r.note ?? '' }))), 'No repayments recorded');
  sheet('Value history', assets.flatMap((a) => (a.valueHistory ?? []).map((v) => ({ Asset: a.title, Date: formatDate(v.date), Value: v.value }))), 'No value history yet');
  sheet('Reminders', svc.reminders(3650).map((r) => ({ Date: formatDate(r.date), 'Days left': r.daysLeft, What: r.label, For: r.title, Members: r.memberIds.map((m) => svc.memberName(m)).join(', ') })), 'No reminders');
  sheet('Custom categories', svc.customCategories.filter(live as any).map((c: any) => ({ Category: c.label, Fields: (c.fields ?? []).map((f: any) => f.label).join(', ') })), 'No custom categories');
  sheet('Activity log', svc.activityFor().map((e) => ({ When: formatDateTime(e.at), Who: svc.memberName(e.actorId), Action: e.action, What: e.entityType, Title: e.entityTitle, Changes: e.changes.map((c) => `${c.field}: ${c.from} -> ${c.to}`).join('; ') })), 'No activity yet');
  sheet('Bin (deleted)', svc.bin().map((x: any) => ({ Title: x.title ?? x.name ?? '', Deleted: formatDateTime(x.deletedAt) })), 'The bin is empty');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

export async function exportPdfStatement(svc: VaultService, scope: ExportScope = {}): Promise<Uint8Array> {
  const assets = scopedAssets(svc, scope);
  const w = await PdfWriter.create(`${svc.household!.name} asset statement`);
  w.heading(`${svc.household!.name} - Asset statement`);
  w.text(`Scope: ${scopeLabel(svc, scope)}. Generated ${formatDateTime(svc.now().toISOString())} by ${svc.me!.name}.`);
  const total = scope.memberId ? svc.netWorth([scope.memberId]) : assets.reduce((s, a) => s + svc.valueInBase(a), 0);
  w.text(`Total value: ${formatMoneyAscii(total)} (${assets.length} assets; joint assets counted once${scope.memberId ? ', member share only' : ''})`, 12, true);
  w.gap(10);
  if (!scope.memberId && !scope.categoryId) {
    w.heading('By member', 13);
    w.table(['Member', 'Relation', 'Net worth'], svc.visibleMembers().map((m) => [m.name, m.relation, formatMoneyAscii(svc.netWorth([m.id]))]), [200, 150, 165]);
  }
  for (const c of svc.categories) {
    const list = assets.filter((a) => a.categoryId === c.id);
    if (!list.length) continue;
    w.heading(`${c.label} (${list.length})`, 13);
    w.table(
      ['Title', 'Owners', 'Key details', 'Value', 'Docs'],
      list.map((a) => [
        a.title,
        svc.ownersText(a.owners),
        c.fields
          .filter((f) => a.fields[f.key] !== undefined && a.fields[f.key] !== '' && f.type !== 'multiline')
          .slice(0, 4)
          .map((f) => `${f.label}: ${f.sensitive || f.type === 'last4' ? mask(String(a.fields[f.key])) : f.type === 'date' ? formatDate(String(a.fields[f.key])) : a.fields[f.key]}`)
          .join('; '),
        formatMoneyAscii(a.currentValue, a.currency),
        String(svc.documentsFor('asset', a.id).length),
      ]),
      [120, 110, 175, 80, 30],
    );
  }
  w.text('Account numbers, ID numbers and other sensitive values are masked in this statement.', 8);
  return w.save();
}

/** ZIP of decrypted documents organised as Member/Category/Asset/file, plus an index. */
export async function exportDocumentsZip(svc: VaultService, scope: ExportScope = {}): Promise<{ bytes: Uint8Array; count: number }> {
  const zip = new JSZip();
  const safe = (s: string) => s.replace(/[\\/:*?"<>|]/g, '_').trim() || 'untitled';
  const index: string[] = ['Path,Document type,Title,Document number,Expiry'];
  let count = 0;
  const used = new Set<string>();
  const add = async (folder: string, d: (typeof svc.documents)[number]) => {
    const { bytes } = await svc.openDocument(d.id);
    let path = `${folder}/${safe(d.docType)} - ${safe(d.fileName)}`;
    while (used.has(path)) path = path.replace(/(\.[^.]*)?$/, `_${uid().slice(0, 4)}$1`);
    used.add(path);
    zip.file(path, bytes);
    index.push([path, d.docType, d.title, d.docNumber ? mask(d.docNumber) : '', formatDate(d.expiryDate)].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','));
    count++;
  };
  for (const a of scopedAssets(svc, scope)) {
    const cat = svc.category(a.categoryId)!;
    const owners = scope.memberId ? [scope.memberId] : ownerIds(a);
    const ownerFolder = owners.length > 1 ? `Joint (${owners.map((id) => svc.memberName(id)).join(' & ')})` : svc.memberName(owners[0]);
    for (const d of svc.documentsFor('asset', a.id)) await add(`${safe(ownerFolder)}/${safe(cat.label)}/${safe(a.title)}`, d);
  }
  if (!scope.categoryId) {
    const members = scope.memberId ? svc.visibleMembers().filter((m) => m.id === scope.memberId) : svc.visibleMembers();
    for (const m of members) {
      for (const d of svc.documentsFor('member', m.id)) await add(`${safe(m.name)}/Profile`, d);
      for (const i of svc.identitiesFor(m.id))
        for (const d of svc.documentsFor('identity', i.id)) await add(`${safe(m.name)}/Identity/${kindLabel(i.kind)}`, d);
    }
  }
  zip.file('INDEX.csv', '﻿' + index.join('\r\n'));
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { bytes, count };
}

export interface BackupFile {
  format: 'familyvault-backup-v1';
  exportedAt: string;
  household: { id: string; name: string; settings: any };
  tables: Record<string, Row[]>;
  /** Documents re-encrypted with the backup passphrase (optional) */
  files?: Record<string, string>;
}

export async function exportJsonBackup(svc: VaultService, opts: { passphrase?: string; includeFiles?: boolean; kdfIterations?: number } = {}): Promise<string> {
  if (svc.me?.role !== 'admin') throw new Error('Only admins can export a full backup');
  const b: BackupFile = {
    format: 'familyvault-backup-v1',
    exportedAt: svc.now().toISOString(),
    household: { id: svc.household!.id, name: svc.household!.name, settings: svc.household!.settings },
    tables: {
      members: svc.members as any,
      assets: svc.assets as any,
      documents: svc.documents as any,
      identities: svc.identities as any,
      categories: svc.customCategories as any,
      activity: svc.activity as any,
    },
  };
  if (opts.includeFiles) {
    b.files = {};
    for (const d of svc.documents.filter((x) => !x.deletedAt)) b.files[d.id] = toBase64((await svc.openDocument(d.id)).bytes);
  }
  const json = JSON.stringify(b);
  if (!opts.passphrase) return json;
  return encryptWithPassphrase(json, opts.passphrase, opts.kdfIterations);
}

/** Restores a backup into the currently open household (merges by id). */
export async function importJsonBackup(svc: VaultService, payload: string, passphrase?: string) {
  if (svc.me?.role !== 'admin') throw new Error('Only admins can restore a backup');
  let json = payload;
  if (payload.includes('familyvault-encrypted-v1')) {
    if (!passphrase) throw new Error('This backup is encrypted. Enter its passphrase');
    json = utf8Decode(decryptWithPassphrase(payload, passphrase));
  }
  const b = JSON.parse(json) as BackupFile;
  if (b.format !== 'familyvault-backup-v1') throw new Error('Not a AssetsVault backup');
  // Restoring into a different household (e.g. a new account): give every row a fresh id and
  // remap all references, so ids never collide with the original household's rows.
  if (b.household.id !== svc.household!.id) {
    const map = new Map<string, string>();
    const here = new Map(svc.activeMembers.filter((m) => m.email).map((m) => [m.email!, m.id]));
    for (const rows of Object.values(b.tables)) for (const r of rows) map.set(r.id, here.get((r as any).email) ?? uid(String(r.id).split('_')[0] || 'id'));
    const remap = (v: any): any => (typeof v === 'string' ? map.get(v) ?? v : Array.isArray(v) ? v.map(remap) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, remap(x)])) : v);
    for (const t of Object.keys(b.tables)) b.tables[t] = b.tables[t].map((r) => ({ ...remap(r), householdId: svc.household!.id }));
    if (b.files) b.files = Object.fromEntries(Object.entries(b.files).map(([k, v]) => [map.get(k) ?? k, v]));
    // Skip members whose email already exists here (e.g. the restoring admin).
    b.tables.members = (b.tables.members ?? []).filter((m: any) => !m.email || !here.has(m.email));
  }
  const counts: Record<string, number> = {};
  // Documents with files need re-encryption under this household's key.
  const docs = (b.tables.documents ?? []) as any[];
  const docRows: Row[] = [];
  for (const d of docs) {
    const file = b.files?.[d.id];
    if (file) {
      // A file that was behind the extra lock stays behind it: the lock must be open here to restore it.
      if (d.locked && !svc.household!.extraLock) throw new LockedError('This backup has extra-locked documents. Set up the extra lock in this family (Settings > Security) first, then restore.');
      if (d.locked && !svc.extraLockState().unlocked) throw new LockedError('This backup has extra-locked documents. Open the extra lock (Settings > Security) first, then restore.');
      const { nonce, ciphertext, keyId, locked } = svc.encryptBlob(fromBase64(file), { locked: !!d.locked });
      const storagePath = `${svc.household!.id}/${d.id}`;
      await svc.backend.uploadFile(storagePath, ciphertext);
      const sameKeys = d.householdId === svc.household!.id;
      docRows.push({ ...d, nonce, storagePath, householdId: svc.household!.id, keyId: keyId === 'k1' ? undefined : keyId, locked: locked || undefined, ...(sameKeys ? {} : { textIndex: undefined }) });
    } else if (d.householdId === svc.household!.id) docRows.push(d);
  }
  for (const t of ['members', 'assets', 'identities', 'categories', 'activity'] as const) {
    const rows = b.tables[t] ?? [];
    await svc.importRows(t, rows);
    counts[t] = rows.length;
  }
  await svc.importRows('documents', docRows);
  counts.documents = docRows.length;
  for (const m of (b.tables.members ?? []) as any[]) if (m.email && m.role !== 'minor' && !m.deletedAt) await svc.backend.grantAccess(svc.household!.id, m.email);
  await svc.reload();
  return counts;
}

/** Excel import template: one sheet per category with its columns. */
export function excelTemplate(svc: VaultService): Uint8Array {
  const wb = XLSX.utils.book_new();
  const info = [
    { Instructions: 'Fill one row per asset in the sheet of its category. Owners: "Name 50%, Name 50%" (must total 100%). Dates: DD-MM-YYYY.' },
    { Instructions: `Members: ${svc.activeMembers.map((m) => m.name).join(', ')}` },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(info), 'README');
  for (const c of svc.categories) {
    const headers = ['Title', 'Owners', 'Current value', 'Currency', 'Acquisition type', 'Acquired from', 'Acquisition date', 'Nominee', 'Notes', ...c.fields.filter((f) => f.type !== 'file').map((f) => f.label)];
    const ws = XLSX.utils.aoa_to_sheet([headers]);
    XLSX.utils.book_append_sheet(wb, ws, c.label.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  }
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

export async function importExcel(svc: VaultService, bytes: Uint8Array) {
  const wb = XLSX.read(bytes, { type: 'array' });
  const results: { sheet: string; row: number; ok: boolean; error?: string }[] = [];
  for (const c of svc.categories) {
    const ws = wb.Sheets[c.label.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!String(r.Title ?? '').trim()) continue;
      try {
        const owners = String(r.Owners || svc.me!.name)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => {
            const m = /^(.*?)(?:\s+(\d+(?:\.\d+)?)%)?$/.exec(s)!;
            const mem = svc.activeMembers.find((x) => x.name.toLowerCase() === m[1].trim().toLowerCase());
            if (!mem) throw new Error(`Unknown member "${m[1]}"`);
            return { memberId: mem.id, percent: m[2] ? Number(m[2]) : 0 };
          });
        if (owners.length === 1 && !owners[0].percent) owners[0].percent = 100;
        const fields: Record<string, any> = {};
        for (const f of c.fields) {
          const v = r[f.label];
          if (v === '' || v === undefined) continue;
          fields[f.key] = f.type === 'date' ? parseDate(String(v)) ?? String(v) : ['number', 'currency', 'percent'].includes(f.type) ? Number(v) : String(v);
        }
        await svc.addAsset({
          categoryId: c.id,
          title: String(r.Title),
          owners,
          currentValue: Number(r['Current value'] || 0),
          currency: String(r.Currency || 'INR'),
          acquisitionType: (r['Acquisition type'] || undefined) as any,
          acquiredFrom: r['Acquired from'] || undefined,
          acquisitionDate: r['Acquisition date'] ? parseDate(String(r['Acquisition date'])) : undefined,
          nominee: r.Nominee || undefined,
          notes: r.Notes || undefined,
          fields,
        });
        results.push({ sheet: c.label, row: i + 2, ok: true });
      } catch (e: any) {
        results.push({ sheet: c.label, row: i + 2, ok: false, error: e.message });
      }
    }
  }
  return results;
}

export { utf8Encode };
