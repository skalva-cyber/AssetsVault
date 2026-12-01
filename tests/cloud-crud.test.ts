// Every add / edit / delete in the app, run against the REAL Supabase security rules (a local Postgres
// with the migrations applied). Catches errors that only happen on the cloud vault, such as
// "new row violates row-level security policy". Skipped where Postgres is not installed.
import { BUILTIN_CATEGORIES } from '../src/core/categories';
import { DevMailbox } from '../src/core/email';
import { seedDemo } from '../src/core/seed';
import { VaultService } from '../src/core/service';
import { utf8Encode } from '../src/core/util';
import { PgBackend, pgAvailable, PgServer, startPg } from './support/pgCloud';

const d = pgAvailable() ? describe : describe.skip;

d('cloud vault: add, edit and delete on every tab under the real security rules', () => {
  let pg: PgServer;
  const files = { files: new Map<string, Uint8Array>() };
  const mail = new DevMailbox(() => Date.now());
  const failures: string[] = [];
  const backends: PgBackend[] = [];

  const device = async (email: string) => {
    const b = new PgBackend(pg, files);
    backends.push(b);
    const svc = new VaultService({ backend: b, mail, kdfIterations: 1000, appUrl: 'assetsvault://' });
    await svc.requestOtp(email);
    await svc.verifyOtp(email, '000000');
    return svc;
  };
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e: any) {
      failures.push(`${name}: ${e.message}`);
    }
  };

  beforeAll(async () => {
    pg = await startPg();
  }, 120_000);
  afterAll(() => pg?.stop());

  test('admin, adult and second admin can do everything their role allows', async () => {
    // ---------- Admin (Ravi) sets up the family with sample data ----------
    const admin = await device('ravi@example.com');
    const h = await admin.createHousehold({ name: 'Kalva', passphrase: 'family-secret-123', admin: { name: 'Ravi', relation: 'Husband', role: 'admin', email: 'ravi@example.com' } });
    const ids = await seedDemo(admin);
    const me = admin.me!.id;

    // ---------- Profile (the reported bug) ----------
    await step('admin saves own profile unchanged', () => admin.updateMember(me, { name: 'Ravi', relation: 'Husband', role: 'admin', email: 'ravi@example.com' }));
    await step('admin edits own name and mobile', () => admin.updateMember(me, { name: 'Ravi K', mobile: '+91 90000 00000' }));
    await step('admin edits wife profile', () => admin.updateMember(ids.wife, { name: 'Lakshmi K', pan: 'ABCPL1234K', aadhaar: '123412341234' }));
    await step('admin edits a minor', () => admin.updateMember(ids.children[2], { name: 'Kiran K', dob: '2010-11-03' }));
    await step('admin changes a child email', () => admin.updateMember(ids.children[0], { email: 'arjun.new@example.com' }));
    await step('admin changes the email back', () => admin.updateMember(ids.children[0], { email: 'arjun@example.com' }));
    await step('admin toggles email alerts', () => admin.updateMember(me, { notificationPrefs: { updates: false } }));
    await step('admin toggles digest', () => admin.updateMember(me, { notificationPrefs: { updates: true, digest: true } }));
    await step('admin sets view only', () => admin.updateMember(ids.children[1], { viewOnly: true }));
    await step('admin clears view only', () => admin.updateMember(ids.children[1], { viewOnly: false }));
    await step('admin hides amounts', () => admin.updateMember(ids.children[1], { hideValues: true }));
    await step('admin shows amounts', () => admin.updateMember(ids.children[1], { hideValues: false }));
    await step('admin lets a child see a sibling', () => admin.updateMember(ids.children[0], { canViewMemberIds: [ids.children[1]] }));
    await step('admin sets guardians', () => admin.updateMember(ids.children[4], { guardianIds: [me, ids.wife] }));
    await step('admin promotes minor to adult', () => admin.updateMember(ids.children[3], { role: 'adult' }));
    await step('admin demotes back to minor', () => admin.updateMember(ids.children[3], { role: 'minor' }));
    await step('device list', () => admin.recordDevice('dev1', 'Chrome on Windows'));
    await step('forget device', () => admin.forgetDevice('dev1'));

    // ---------- Members: add and delete ----------
    let tmp = '';
    await step('add member', async () => (tmp = (await admin.addMember({ name: 'Temp', relation: 'Other', role: 'adult', email: 'temp@example.com' })).id));
    await step('edit new member', () => admin.updateMember(tmp, { name: 'Temp 2' }));
    await step('delete member', () => admin.deleteMember(tmp));

    // ---------- Identities ----------
    let dl = '';
    await step('add driving licence', async () => (dl = (await admin.saveIdentity(me, 'driving_licence', { number: 'AP0920110012345', expiryDate: '2030-01-01' } as any)).id));
    await step('edit driving licence', () => admin.saveIdentity(me, 'driving_licence', { number: 'AP0920110012346', expiryDate: '2031-01-01' } as any));
    await step('delete driving licence', () => admin.deleteIdentity(dl));

    // ---------- Assets of every kind ----------
    for (const c of BUILTIN_CATEGORIES) {
      const fields: Record<string, string> = {};
      c.fields.filter((f) => f.required).forEach((f) => (fields[f.key] = 'x'));
      let id = '';
      await step(`add ${c.id}`, async () => (id = (await admin.addAsset({ categoryId: c.id, title: `T ${c.label}`, owners: [{ memberId: me, percent: 100 }], currentValue: 1000, fields })).id));
      if (!id) continue;
      await step(`edit ${c.id}`, () => admin.updateAsset(id, { title: `T2 ${c.label}`, currentValue: 2000 }));
      await step(`confirm value ${c.id}`, () => admin.confirmValue(id));
      let doc = '';
      await step(`add doc ${c.id}`, async () => (doc = (await admin.addDocument({ parentType: 'asset', parentId: id, docType: c.docTypes[0], title: 'Doc', fileName: 'a.txt', mimeType: 'text/plain', bytes: utf8Encode('hello') })).id));
      if (doc) {
        await step(`open doc ${c.id}`, () => admin.openDocument(doc));
        await step(`edit doc ${c.id}`, () => admin.updateDocumentMeta(doc, { title: 'Doc 2', docNumber: '42' }));
        await step(`delete doc ${c.id}`, () => admin.deleteDocument(doc));
        await step(`restore doc ${c.id}`, () => admin.restoreDocument(doc));
      }
      await step(`not-needed ${c.id}`, () => admin.setDocNotNeeded(id, c.docTypes[c.docTypes.length - 1]));
      await step(`delete ${c.id}`, () => admin.deleteAsset(id));
      await step(`restore ${c.id}`, () => admin.restoreAsset(id));
      await step(`delete again ${c.id}`, () => admin.deleteAsset(id));
    }
    await step('empty recently deleted', () => admin.purgeBin());

    // Loans: repayments
    await step('loan repayment', async () => {
      const loan = admin.liveAssets().find((a) => a.categoryId.startsWith('loan'))!;
      await admin.addRepayment(loan.id, { date: '2026-11-01', amount: 100 });
    });
    // Transfers
    await step('transfer assets', () => admin.transferAssets(ids.children[0], ids.wife));
    await step('transfer back', () => admin.transferAssets(ids.wife, ids.children[0], admin.liveAssets().filter((a) => a.title.includes('Arjun')).map((a) => a.id)));

    // ---------- Custom categories & templates ----------
    let cat = '';
    await step('add custom category', async () => (cat = (await admin.addCustomCategory({ label: 'Art', icon: '🎨', fields: [], docTypes: [] } as any)).id));
    await step('delete custom category', () => admin.deleteCustomCategory(cat));
    await step('add template category', () => admin.addTemplateCategory('tpl_site_flats'));

    // ---------- Reminders ----------
    let rem = '';
    await step('add reminder', async () => {
      await admin.addCustomReminder({ title: 'Renew', date: '2027-01-01' });
      rem = (admin.household!.settings.customReminders ?? []).slice(-1)[0]?.id ?? '';
    });
    await step('mark reminder done', () => admin.markReminderDone(rem));
    await step('snooze reminder', () => admin.snoozeReminder(rem, 7));
    await step('delete reminder', () => admin.deleteCustomReminder(rem));

    // ---------- Settings ----------
    await step('settings', () => admin.updateSettings({ secondAdminThreshold: null }));
    await step('currency', () => admin.setBaseCurrency('USD').catch((e) => (/exchange rate/.test(e.message) ? undefined : Promise.reject(e))));
    await step('backup every', () => admin.setBackupEvery(14));
    await step('mark backed up', () => admin.markBackedUp());
    await step('handover', () => admin.setHandover({ nominees: [{ name: 'Venkat', email: 'venkat@example.com' } as any], inactiveDays: 90 }));
    await step('metal rates', () => admin.setMetalRates({ gold24: 7000 } as any));
    await step('revalue', () => admin.revalueFromRates());
    await step('theme', () => admin.setLocalPreference({ theme: 'dark' } as any));
    await step('setup', () => admin.saveSetup(['apartment'], true));
    await step('make Arjun a guardian of Rohan', () => admin.updateMember(ids.children[4], { guardianIds: [me, ids.children[0]] }));
    await step('send emails', () => admin.flushAll());

    // ---------- Adult member (Arjun) on their own device ----------
    const adult = await device('arjun@example.com');
    await step('adult opens vault', () => adult.openHousehold(h.id, { passphrase: 'family-secret-123' }));
    if (adult.isOpen) {
      const a = adult.me!.id;
      await step('adult saves own profile unchanged', () => adult.updateMember(a, { name: adult.me!.name, relation: 'Son', email: adult.me!.email }));
      await step('adult edits own mobile', () => adult.updateMember(a, { mobile: '+91 91111 11111' }));
      await step('adult toggles own email alerts', () => adult.updateMember(a, { notificationPrefs: { updates: false } }));
      await step('adult device list', () => adult.recordDevice('dev2', 'Phone'));
      await step('adult forget device', () => adult.forgetDevice('dev2'));
      await step('adult theme', () => adult.setLocalPreference({ theme: 'dark' } as any));
      let own = '';
      await step('adult adds own asset', async () => (own = (await adult.addAsset({ categoryId: 'cash', title: 'Wallet', owners: [{ memberId: a, percent: 100 }], currentValue: 10, fields: { location: 'Home' } })).id));
      await step('adult edits own asset', () => adult.updateAsset(own, { currentValue: 20 }));
      let doc = '';
      await step('adult adds doc', async () => (doc = (await adult.addDocument({ parentType: 'asset', parentId: own, docType: 'Photo', title: 'p', fileName: 'p.txt', mimeType: 'text/plain', bytes: utf8Encode('x') })).id));
      await step('adult deletes doc', () => adult.deleteDocument(doc));
      await step('adult adds own licence', () => adult.saveIdentity(a, 'passport', { number: 'Z1234567', expiryDate: '2030-01-01' } as any));
      await step('adult deletes own asset', () => adult.deleteAsset(own));
      await step('adult restores own asset', () => adult.restoreAsset(own));
      // Guardian of a minor: may add the child's assets, documents and ID details.
      const kid = ids.children[4];
      let kidAsset = '';
      await step('guardian adds child asset', async () => (kidAsset = (await adult.addAsset({ categoryId: 'cash', title: 'Piggy bank', owners: [{ memberId: kid, percent: 100 }], currentValue: 5, fields: { location: 'Home' } })).id));
      await step('guardian edits child asset', () => adult.updateAsset(kidAsset, { currentValue: 6 }));
      await step('guardian deletes child asset', () => adult.deleteAsset(kidAsset));
      await step('guardian adds child passport', () => adult.saveIdentity(kid, 'passport', { number: 'K1234567', expiryDate: '2030-01-01' } as any));
      await step('guardian adds child profile doc', () => adult.addDocument({ parentType: 'member', parentId: kid, docType: 'Photo', title: 'photo', fileName: 'p.txt', mimeType: 'text/plain', bytes: utf8Encode('x') }));
      // The owner picker offers a guardian only themselves and the children they look after.
      expect(adult.ownerChoices().map((m) => m.id).sort()).toEqual([a, kid].sort());
      expect(admin.ownerChoices().length).toBe(admin.activeMembers.length);
      // Refused with a clear message (not a database error).
      await expect(adult.updateMember(a, { email: 'other@example.com' })).rejects.toThrow(/admin/);
      await expect(adult.updateMember(kid, { name: 'x' })).rejects.toThrow(/own profile/);
      await expect(adult.updateMember(a, { viewOnly: true })).rejects.toThrow(/admins/);
      await step('adult send emails', () => adult.flushAll());
    }

    // ---------- Second admin (Lakshmi) and approvals ----------
    const wife = await device('lakshmi@example.com');
    await step('second admin opens', () => wife.openHousehold(h.id, { passphrase: 'family-secret-123' }));
    if (wife.isOpen) {
      await step('second admin edits own profile', () => wife.updateMember(wife.me!.id, { mobile: '+91 92222 22222' }));
      await step('turn on two-admin rule', () => admin.updateSettings({ secondAdminThreshold: 1 }));
      await admin.reload();
      await wife.reload();
      let pending: any;
      await step('request delete with approval', async () => (pending = (await admin.deleteAsset(admin.liveAssets()[0].id)).pendingApproval));
      await wife.reload();
      if (pending) await step('second admin approves', () => wife.decideApproval(pending.id, true));
    }

    const silent = backends.flatMap((b) => b.silent).filter((s) => !(s.op === 'delete' && s.table === 'household_access'));
    expect({ failures, silent }).toEqual({ failures: [], silent: [] });
  }, 300_000);
});
