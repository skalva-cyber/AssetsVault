// Acceptance criteria from the build spec, one describe block each.
import JSZip from 'jszip';
import { AccessDenied } from '../src/core/backend';
import { BUILTIN_CATEGORIES } from '../src/core/categories';
import { exportCsv, exportDocumentsZip, exportJsonBackup, exportPdfStatement, exportXlsx, importJsonBackup } from '../src/core/exports';
import { runQuarterly } from '../src/core/quarterly';
import { EMAIL_BATCH_WINDOW_MS } from '../src/core/service';
import { utf8Encode } from '../src/core/util';
import { Clock, demoHousehold, device, makeCloud, MIN, newHousehold, pdfPages, pdfText, readXlsxWithOpenpyxl, signIn, unzipList } from './support/harness';

describe('AC1: adding a member creates their tab; consolidated totals update; joint assets not double-counted', () => {
  test('new member gets a tab immediately and totals update', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    expect(svc.visibleMembers().map((m) => m.name)).toEqual(['Ravi']);
    const wife = await svc.addMember({ name: 'Lakshmi', relation: 'Wife', role: 'admin', email: 'lakshmi@example.com' });
    expect(svc.visibleMembers().map((m) => m.id)).toContain(wife.id);
    expect(svc.consolidated().total).toBe(0);
    await svc.addAsset({ categoryId: 'cash', title: 'Cash', owners: [{ memberId: wife.id, percent: 100 }], currentValue: 1000, fields: { location: 'Home' } });
    expect(svc.consolidated().total).toBe(1000);
    expect(svc.consolidated().byMember.find((b) => b.member.id === wife.id)!.value).toBe(1000);
  });

  test('joint asset is counted once and split by %', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    const w = await svc.addMember({ name: 'Lakshmi', relation: 'Wife', role: 'admin', email: 'lakshmi@example.com' });
    await svc.addAsset({ categoryId: 'apartment', title: 'Flat', owners: [{ memberId: svc.me!.id, percent: 60 }, { memberId: w.id, percent: 40 }], currentValue: 10_000_000 });
    const c = svc.consolidated();
    expect(c.total).toBe(10_000_000);
    expect(c.byMember.map((b) => b.value).sort()).toEqual([4_000_000, 6_000_000]);
    expect(c.byMember.reduce((s, b) => s + b.value, 0)).toBe(c.total);
    expect(c.byCategory[0].value).toBe(10_000_000);
  });

  test('ownership must total 100%', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    const w = await svc.addMember({ name: 'Lakshmi', relation: 'Wife', role: 'admin', email: 'l@example.com' });
    await expect(svc.addAsset({ categoryId: 'cash', title: 'x', owners: [{ memberId: svc.me!.id, percent: 50 }, { memberId: w.id, percent: 40 }], fields: { location: 'a' } })).rejects.toThrow(/total 100%/);
  });

  test('demo family: 7 tabs + consolidated equals sum of members', async () => {
    const { svc } = await demoHousehold();
    expect(svc.visibleMembers()).toHaveLength(7);
    const c = svc.consolidated();
    expect(Math.round(c.byMember.reduce((s, b) => s + b.value, 0))).toBe(Math.round(c.total));
    const naive = svc.liveAssets().reduce((s, a) => s + a.currentValue * a.owners.length, 0);
    expect(c.total).toBeLessThan(naive); // joint assets would be double counted naively
  });
});

describe('AC2: every category supports multiple documents; files inaccessible without login', () => {
  test.each(BUILTIN_CATEGORIES.map((c) => [c.id]))('category %s: add, view and delete several documents', async (categoryId) => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    const cat = svc.category(categoryId)!;
    const fields: Record<string, string> = {};
    cat.fields.filter((f) => f.required).forEach((f) => (fields[f.key] = 'x'));
    const a = await svc.addAsset({ categoryId, title: `Test ${cat.label}`, owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 100, fields });
    const contents = ['first', 'second', 'third'].map((s) => utf8Encode(`${categoryId} document ${s}`));
    const docs = [];
    for (let i = 0; i < 3; i++)
      docs.push(await svc.addDocument({ parentType: 'asset', parentId: a.id, docType: cat.docTypes[i % cat.docTypes.length], title: `Doc ${i}`, fileName: `d${i}.txt`, mimeType: 'text/plain', bytes: contents[i] }));
    expect(svc.documentsFor('asset', a.id)).toHaveLength(3);
    for (let i = 0; i < 3; i++) expect((await svc.openDocument(docs[i].id)).bytes).toEqual(contents[i]);
    await svc.deleteDocument(docs[1].id);
    expect(svc.documentsFor('asset', a.id)).toHaveLength(2);
    await svc.restoreDocument(docs[1].id);
    expect(svc.documentsFor('asset', a.id)).toHaveLength(3);
  });

  test('custom category with custom fields supports documents too', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    const c = await svc.addCustomCategory({ label: 'Gold bonds', icon: '🪙', fields: [{ key: 'series', label: 'Series', type: 'text' }, { key: 'units', label: 'Units', type: 'number' }, { key: 'kind', label: 'Kind', type: 'dropdown', options: ['SGB', 'ETF'] }], docTypes: [], recommendedDocs: [] });
    const a = await svc.addAsset({ categoryId: c.id, title: 'SGB 2023', owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 5000, fields: { series: '2023-24 S3', units: 10, kind: 'SGB' } });
    const d = await svc.addDocument({ parentType: 'asset', parentId: a.id, docType: 'Document', title: 'Certificate', fileName: 'c.txt', mimeType: 'text/plain', bytes: utf8Encode('cert') });
    expect((await svc.openDocument(d.id)).bytes).toEqual(utf8Encode('cert'));
  });

  test('files are encrypted at rest and unreadable without login', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    const a = await svc.addAsset({ categoryId: 'land', title: 'Land', owners: [{ memberId: svc.me!.id, percent: 100 }] });
    const secret = utf8Encode('SALE DEED: survey 214/2B, owner Ravi');
    const d = await svc.addDocument({ parentType: 'asset', parentId: a.id, docType: 'Sale deed', title: 'Deed', fileName: 'deed.txt', mimeType: 'text/plain', bytes: secret });
    const raw = (await cloud.backend.rawBlob(d.storagePath))!;
    expect(Buffer.from(raw).toString('utf8')).not.toContain('SALE DEED');
    expect(raw.length).toBe(secret.length + 16); // AES-GCM tag

    // A signed URL is short lived.
    const url = await svc.backend.createSignedUrl(d.storagePath, 60);
    cloud.clock.advance(61_000);
    await expect(svc.backend.downloadSigned(url)).rejects.toThrow(/expired/);

    await svc.signOut();
    await expect(svc.backend.createSignedUrl(d.storagePath, 60)).rejects.toBeInstanceOf(AccessDenied);
    await expect(svc.openDocument(d.id)).rejects.toBeInstanceOf(AccessDenied);
    // An outsider who signs in cannot reach the file either.
    const outsider = device(cloud);
    await signIn(cloud, outsider, 'stranger@example.com');
    await expect(outsider.backend.createSignedUrl(d.storagePath, 60)).rejects.toBeInstanceOf(AccessDenied);
    await expect(outsider.backend.uploadFile(d.storagePath, new Uint8Array([1]))).rejects.toBeInstanceOf(AccessDenied);
  });

  test('25 MB limit and missing-documents indicator', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    const a = await svc.addAsset({ categoryId: 'agri_land', title: 'Field', owners: [{ memberId: svc.me!.id, percent: 100 }] });
    expect(svc.missingDocs(a)).toEqual(['Sale deed', 'Patta / Khata', 'Chitta / Adangal / 7-12 extract (RTC)']);
    await expect(svc.addDocument({ parentType: 'asset', parentId: a.id, docType: 'Sale deed', title: 'Big', fileName: 'b.pdf', mimeType: 'application/pdf', bytes: new Uint8Array(25 * 1024 * 1024 + 1) })).rejects.toThrow(/25 MB/);
    await svc.addDocument({ parentType: 'asset', parentId: a.id, docType: 'Sale deed', title: 'Deed', fileName: 'd.pdf', mimeType: 'application/pdf', bytes: new Uint8Array(25 * 1024 * 1024) });
    expect(svc.missingDocs(a)).toEqual(['Patta / Khata', 'Chitta / Adangal / 7-12 extract (RTC)']);
  });

  test('identity records (DL and passport) take document copies', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    const dl = await svc.saveIdentity(svc.me!.id, 'driving_licence', { number: 'AP0720150012345', expiryDate: '2030-01-01' });
    expect(svc.missingIdentityDocs(dl)).toEqual(['Driving licence front', 'Driving licence back']);
    for (const t of ['Driving licence front', 'Driving licence back'])
      await svc.addDocument({ parentType: 'identity', parentId: dl.id, docType: t, title: t, fileName: 'x.png', mimeType: 'image/png', bytes: utf8Encode(t) });
    expect(svc.missingIdentityDocs(dl)).toEqual([]);
  });
});

describe('AC3: add/edit/delete emails all members within 1 minute; bulk edits produce one email', () => {
  async function family() {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    const w = await svc.addMember({ name: 'Lakshmi', relation: 'Wife', role: 'admin', email: 'lakshmi@example.com' });
    const kid = await svc.addMember({ name: 'Arjun', relation: 'Son', role: 'adult', email: 'arjun@example.com' });
    const minor = await svc.addMember({ name: 'Rohan', relation: 'Son', role: 'minor' });
    await svc.flushAll();
    cloud.mail.clear();
    return { cloud, svc, w, kid, minor };
  }
  const everyone = ['ravi@example.com', 'lakshmi@example.com', 'arjun@example.com'];

  test.each(['add', 'update', 'delete'])('%s → one email to every member within 60 s', async (op) => {
    const { cloud, svc } = await family();
    const a = await svc.addAsset({ categoryId: 'bank', title: 'SBI', owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 1000, fields: { bank: 'SBI', last4: '123456789' } });
    if (op !== 'add') {
      await svc.flushAll();
      cloud.mail.clear();
      if (op === 'update') await svc.updateAsset(a.id, { currentValue: 2000 });
      else await svc.deleteAsset(a.id);
    }
    expect(cloud.mail.messages).toHaveLength(0);
    cloud.clock.advance(60_000);
    await svc.tick();
    expect(cloud.mail.messages).toHaveLength(1);
    const m = cloud.mail.messages[0];
    expect([...m.to].sort()).toEqual([...everyone].sort());
    expect(m.subject).toContain('Ravi');
    expect(m.text).toContain('SBI');
    if (op === 'update') expect(m.text).toMatch(/₹1,000 → ₹2,000/);
    expect(m.text).toContain('assetsvault://asset/');
    expect(m.text).not.toContain('123456789'); // never full account numbers
  });

  test('bulk edits by one person within 10 minutes produce ONE email', async () => {
    const { cloud, svc } = await family();
    for (let i = 0; i < 12; i++) {
      await svc.addAsset({ categoryId: 'cash', title: `Envelope ${i}`, owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 100 * i, fields: { location: 'Locker' } });
      cloud.clock.advance(20_000);
      await svc.tick();
    }
    expect(cloud.mail.messages).toHaveLength(0);
    cloud.clock.advance(60_000);
    await svc.tick();
    expect(cloud.mail.messages).toHaveLength(1);
    expect(cloud.mail.messages[0].subject).toContain('12 changes');
  });

  test('a batch never waits longer than 10 minutes', async () => {
    const { cloud, svc } = await family();
    const start = cloud.clock.t;
    while (cloud.clock.t - start < EMAIL_BATCH_WINDOW_MS + MIN) {
      await svc.addAsset({ categoryId: 'cash', title: 'Tick', owners: [{ memberId: svc.me!.id, percent: 100 }], fields: { location: 'x' } });
      cloud.clock.advance(30_000);
      await svc.tick();
    }
    expect(cloud.mail.messages.length).toBeGreaterThanOrEqual(1);
  });

  test('minors without email are notified through their parents; sensitive IDs never emailed', async () => {
    const { cloud, svc, minor } = await family();
    await svc.saveIdentity(minor.id, 'passport', { number: 'Z9988776', expiryDate: '2030-01-01' });
    await svc.flushAll();
    const m = cloud.mail.messages[0];
    expect(m.to).toEqual(expect.arrayContaining(['ravi@example.com', 'lakshmi@example.com']));
    expect(m.text).not.toContain('Z9988776');
    expect(m.text).toContain('8776');
  });

  test('members can turn off update emails but never delete alerts', async () => {
    const { cloud, svc, kid } = await family();
    await svc.updateMember(kid.id, { notificationPrefs: { updates: false } });
    const a = await svc.addAsset({ categoryId: 'cash', title: 'Cash', owners: [{ memberId: svc.me!.id, percent: 100 }], fields: { location: 'x' } });
    await svc.flushAll();
    expect(cloud.mail.messages.at(-1)!.to).not.toContain('arjun@example.com');
    await svc.deleteAsset(a.id);
    await svc.flushAll();
    expect(cloud.mail.messages.at(-1)!.to).toContain('arjun@example.com');
  });

  test('failed emails are retried 3 times then shown to the admin', async () => {
    const { cloud, svc } = await family();
    cloud.mail.failNext = 2;
    await svc.addAsset({ categoryId: 'cash', title: 'Cash', owners: [{ memberId: svc.me!.id, percent: 100 }], fields: { location: 'x' } });
    await svc.flushAll();
    expect(cloud.mail.messages).toHaveLength(0);
    for (let i = 0; i < 3; i++) {
      cloud.clock.advance(2 * MIN);
      await svc.tick();
    }
    expect(cloud.mail.messages).toHaveLength(1);
    expect(svc.failedEmails()).toHaveLength(0);

    cloud.mail.failNext = 10;
    await svc.addAsset({ categoryId: 'cash', title: 'Cash 2', owners: [{ memberId: svc.me!.id, percent: 100 }], fields: { location: 'x' } });
    await svc.flushAll();
    for (let i = 0; i < 5; i++) {
      cloud.clock.advance(5 * MIN);
      await svc.tick();
    }
    const failed = svc.failedEmails();
    expect(failed).toHaveLength(1);
    expect(failed[0].attempts).toBe(4); // first try + 3 retries
    cloud.mail.failNext = 0;
    await svc.resendEmail(failed[0].id);
    expect(svc.failedEmails()).toHaveLength(0);
  });
});

describe('AC4: a deleted asset appears in the bin and can be restored', () => {
  test('soft delete, restore, and purge after 30 days', async () => {
    const { cloud, svc } = await demoHousehold();
    const flat = svc.liveAssets().find((a) => a.title.startsWith('Flat 302'))!;
    const before = svc.consolidated().total;
    await svc.deleteAsset(flat.id);
    expect(svc.liveAssets().some((a) => a.id === flat.id)).toBe(false);
    expect(svc.consolidated().total).toBe(before - flat.currentValue);
    expect(svc.bin().map((b) => b.id)).toContain(flat.id);
    expect(svc.bin().find((b) => b.id === flat.id)!.daysLeft).toBe(30);
    await svc.restoreAsset(flat.id);
    expect(svc.consolidated().total).toBe(before);
    expect(svc.documentsFor('asset', flat.id)).toHaveLength(3); // documents come back with it

    await svc.deleteAsset(flat.id);
    cloud.clock.advance(29 * 86400_000);
    expect(await svc.purgeBin()).toBe(0);
    cloud.clock.advance(1 * 86400_000);
    expect(await svc.purgeBin()).toBe(1);
    expect(svc.asset(flat.id)).toBeUndefined();
    expect(svc.bin().some((b) => b.id === flat.id)).toBe(false);
  });

  test('deletes above the threshold need a second admin', async () => {
    const { cloud, svc } = await demoHousehold();
    await svc.updateSettings({ secondAdminThreshold: 1_000_000 });
    const flat = svc.liveAssets().find((a) => a.title.startsWith('Flat 302'))!;
    const res = await svc.deleteAsset(flat.id);
    expect(res.pendingApproval).toBeDefined();
    expect(svc.asset(flat.id)!.deletedAt).toBeFalsy();
    await expect(svc.decideApproval(res.pendingApproval!.id, true)).rejects.toThrow(/different admin/);
    // Lakshmi approves from her phone.
    const lakshmi = device(cloud);
    const hs = await signIn(cloud, lakshmi, 'lakshmi@example.com');
    await lakshmi.openHousehold(hs[0].id, { passphrase: 'family-secret-123' });
    await lakshmi.decideApproval(res.pendingApproval!.id, true);
    await svc.reload();
    expect(svc.asset(flat.id)!.deletedAt).toBeTruthy();
  });
});

describe('AC5: the quarterly job can be triggered manually and produces the correct email and PDF', () => {
  test('manual run for the previous quarter', async () => {
    const cloud = makeCloud(new Clock('2026-08-10T05:00:00Z')); // Q3 2026
    const svc = await newHousehold(cloud);
    const w = await svc.addMember({ name: 'Lakshmi', relation: 'Wife', role: 'admin', email: 'lakshmi@example.com' });
    await svc.addMember({ name: 'Rohan', relation: 'Son', role: 'minor' });
    const land = await svc.addAsset({ categoryId: 'land', title: 'Plot 45', owners: [{ memberId: w.id, percent: 100 }], currentValue: 2_500_000 });
    await svc.addDocument({ parentType: 'asset', parentId: land.id, docType: 'Sale deed', title: 'Plot deed', fileName: 'd.pdf', mimeType: 'application/pdf', bytes: utf8Encode('x') });
    const gold = await svc.addAsset({ categoryId: 'jewelry', title: 'Gold chain', owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 150_000 });
    await svc.deleteAsset(gold.id);
    await svc.flushAll();
    cloud.clock.set('2026-10-05T05:00:00Z'); // now in Q4 → previous quarter is Q3
    await svc.addAsset({ categoryId: 'cash', title: 'Q4 cash', owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 1, fields: { location: 'x' } });
    cloud.mail.clear();
    const r = await runQuarterly(svc, { manual: true });
    expect(r.quarter).toBe('2026-Q3');
    expect(r.added.map((e) => e.entityTitle)).toEqual(['Plot 45', 'Plot deed (Plot 45)', 'Gold chain']);
    expect(r.deleted.map((e) => e.entityTitle)).toEqual(['Gold chain']);
    const em = cloud.mail.messages.find((m) => m.subject.includes('quarterly'))!;
    expect([...em.to].sort()).toEqual(['lakshmi@example.com', 'ravi@example.com']);
    expect(em.subject).toContain('3 added, 1 deleted');
    expect(em.attachments![0].filename).toBe('AssetsVault-2026-Q3.pdf');
    const pdf = Buffer.from(em.attachments![0].base64, 'base64');
    const text = pdfText(pdf);
    expect(text).toContain('Quarterly asset summary');
    expect(text).toContain('Plot 45');
    expect(text).toContain('Gold chain');
    expect(text).toContain('Lakshmi | Lands');
    expect(text).toMatch(/Rs\. 25,00,001/); // current net worth
    expect(svc.reports[0].quarter).toBe('2026-Q3');
  });

  test('No email when a quarter has no additions or deletions; change since last quarter', async () => {
    const cloud = makeCloud(new Clock('2026-05-10T05:00:00Z'));
    const svc = await newHousehold(cloud);
    await svc.addAsset({ categoryId: 'cash', title: 'Cash', owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 1000, fields: { location: 'x' } });
    cloud.clock.set('2026-07-01T03:30:00Z'); // 09:00 IST 1 Jul
    await svc.tick();
    expect(svc.reports[0].quarter).toBe('2026-Q2');
    cloud.clock.set('2026-10-01T03:29:00Z'); // 08:59 IST → not yet
    await svc.tick();
    expect(svc.reports).toHaveLength(1);
    cloud.clock.set('2026-10-01T03:30:00Z');
    await svc.tick();
    expect(svc.reports[0].quarter).toBe('2026-Q3');
    // Q2 had an addition, so it was emailed. Q3 had no additions or deletions, so no email at all.
    expect(cloud.mail.messages.some((m) => m.subject.includes('2026-Q2'))).toBe(true);
    expect(cloud.mail.messages.some((m) => m.subject.includes('2026-Q3'))).toBe(false);
    expect(svc.reports[0].emailSkipped).toBe(true);
    expect(svc.reports[0].emailId).toBeUndefined();
    expect(pdfText(Buffer.from(svc.reports[0].pdfBase64, 'base64'))).toContain('No changes this quarter');
    expect(svc.reports[0].previousNetWorth).toBe(1000);
    await svc.tick(); // idempotent
    expect(svc.reports).toHaveLength(2);
  });
});

describe('AC6: exports open correctly in PDF readers, Excel and as ZIP with all documents', () => {
  test('PDF statement opens in poppler', async () => {
    const { svc } = await demoHousehold();
    const pdf = await exportPdfStatement(svc);
    expect(pdfPages(pdf)).toBeGreaterThanOrEqual(2);
    const t = pdfText(pdf);
    expect(t).toContain('Asset statement');
    expect(t).toContain('Paddy field, Tenali');
    expect(t).not.toContain('00001234'); // masked
    const member = await exportPdfStatement(svc, { memberId: svc.me!.id });
    expect(pdfText(member)).toContain('Scope: Ravi');
  });

  test('Excel has one sheet per category and opens with openpyxl', async () => {
    const { svc } = await demoHousehold();
    const sheets = readXlsxWithOpenpyxl(exportXlsx(svc));
    const used = new Set(svc.liveAssets().map((a) => svc.category(a.categoryId)!.label));
    for (const label of used) expect(Object.keys(sheets)).toContain(label.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
    expect(Object.keys(sheets)).toEqual(expect.arrayContaining(['Summary', 'Members']));
    const bank = sheets['Bank Accounts'];
    expect(bank[0]).toContain('Title');
    expect(JSON.stringify(bank)).not.toContain('00001234');
  });

  test('ZIP contains every document organised as Member/Category/Asset', async () => {
    const { svc } = await demoHousehold();
    const { bytes, count } = await exportDocumentsZip(svc);
    const live = svc.documents.filter((d) => !d.deletedAt).length;
    expect(count).toBe(live);
    const { ok, entries: all } = unzipList(bytes);
    const entries = all.filter((e) => !e.endsWith('/'));
    expect(ok).toBe(true);
    expect(entries.filter((e) => e !== 'INDEX.csv')).toHaveLength(live);
    expect(entries).toContain('Ravi/Agricultural Lands/Paddy field, Tenali/Sale deed - Sale deed 1998.pdf');
    expect(entries.some((e) => e.startsWith('Joint (Ravi & Lakshmi)/Apartments/'))).toBe(true);
    expect(entries.some((e) => e.startsWith('Ravi/Identity/Passport/'))).toBe(true);
    // Files are decrypted, valid PDFs.
    const zip = await JSZip.loadAsync(bytes);
    const deed = await zip.file('Ravi/Agricultural Lands/Paddy field, Tenali/Sale deed - Sale deed 1998.pdf')!.async('uint8array');
    expect(pdfText(deed)).toContain('Sale deed 1998');
  });

  test('CSV and encrypted JSON backup round-trip into a new household', async () => {
    const { cloud, svc } = await demoHousehold();
    const csv = exportCsv(svc);
    expect(csv.split('\r\n').length).toBe(svc.liveAssets().length + 1);
    const backup = await exportJsonBackup(svc, { passphrase: 'backup-pass-1', includeFiles: true, kdfIterations: 1000 });
    expect(backup).not.toContain('Paddy');
    const other = await newHousehold(cloud, 'new@example.com', 'Restored');
    await expect(importJsonBackup(other, backup, 'wrong')).rejects.toThrow(/Wrong backup passphrase/);
    const counts = await importJsonBackup(other, backup, 'backup-pass-1');
    expect(counts.assets).toBe(svc.assets.length);
    const deed = other.documents.find((d) => d.title === 'Sale deed 1998')!;
    expect(pdfText((await other.openDocument(deed.id)).bytes)).toContain('Sale deed 1998');
  });
});

describe('AC7: one household can never access another household\'s data', () => {
  test('rows, files and writes are isolated', async () => {
    const cloud = makeCloud();
    const a = await newHousehold(cloud, 'ravi@example.com', 'A');
    const asset = await a.addAsset({ categoryId: 'cash', title: 'A secret cash', owners: [{ memberId: a.me!.id, percent: 100 }], currentValue: 5, fields: { location: 'x' } });
    const doc = await a.addDocument({ parentType: 'asset', parentId: asset.id, docType: 'Photo', title: 'p', fileName: 'p.txt', mimeType: 'text/plain', bytes: utf8Encode('secret') });
    const hA = a.household!.id;

    const b = await newHousehold(cloud, 'mallory@example.com', 'B');
    // b's device is now signed in as mallory
    for (const t of ['members', 'assets', 'documents', 'activity', 'emails'] as const) expect(await b.backend.list(t, hA)).toEqual([]);
    expect((await b.backend.myHouseholds()).map((h) => h.id)).toEqual([b.household!.id]);
    await expect(b.openHousehold(hA, { passphrase: 'family-secret-123' })).rejects.toBeInstanceOf(AccessDenied);
    await expect(b.backend.upsert('assets', { ...asset, title: 'hacked' })).rejects.toBeInstanceOf(AccessDenied);
    await expect(b.backend.upsert('assets', { ...asset, householdId: b.household!.id })).rejects.toBeInstanceOf(AccessDenied);
    await expect(b.backend.remove('assets', hA, asset.id)).rejects.toBeInstanceOf(AccessDenied);
    await expect(b.backend.createSignedUrl(doc.storagePath, 60)).rejects.toBeInstanceOf(AccessDenied);
    await expect(b.backend.grantAccess(hA, 'mallory@example.com')).rejects.toBeInstanceOf(AccessDenied);
    expect(b.liveAssets()).toHaveLength(0);
  });

  test('wrong family passphrase cannot unlock documents', async () => {
    const cloud = makeCloud();
    const a = await newHousehold(cloud);
    await a.addMember({ name: 'Lakshmi', relation: 'Wife', role: 'admin', email: 'lakshmi@example.com' });
    const l = device(cloud);
    const hs = await signIn(cloud, l, 'lakshmi@example.com');
    await expect(l.openHousehold(hs[0].id, { passphrase: 'guess' })).rejects.toThrow(/Wrong family passphrase/);
  });
});
