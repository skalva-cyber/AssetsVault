// "Upload to web": the family kept on the laptop is copied into the person's web account.
// Runs against the in-memory cloud and, where Postgres is installed, against the REAL Supabase security rules.
import { Backend } from '../src/core/backend';
import { DevMailbox } from '../src/core/email';
import { checkUploadEmail, mergeChoice, stamp, uploadToWeb, webTarget } from '../src/core/upload';
import { VaultService } from '../src/core/service';
import { demoHousehold, makeCloud, newHousehold } from './support/harness';
import { seedDemo } from '../src/core/seed';
import { PgBackend, pgAvailable, PgServer, startPg } from './support/pgCloud';

const WEB = 'https://assetsvault.vercel.app/';

type Web = { signIn(email: string): Promise<Backend> };

function memoryWeb(): Web {
  const cloud = makeCloud();
  return {
    async signIn(email) {
      const b = cloud.backend.client();
      await b.requestOtp(email);
      await b.verifyOtp(email, cloud.otps.get(email)!);
      return b;
    },
  };
}

let pg: PgServer | undefined;
const files = { files: new Map<string, Uint8Array>() };
function pgWeb(): Web {
  return {
    async signIn(email) {
      const b = new PgBackend(pg!, files);
      await b.verifyOtp(email);
      return b;
    },
  };
}

/** Opens the web family the way the website does after sign-in. */
async function openOnWeb(b: Backend, passphrase: string | null = 'family-secret-123') {
  const svc = new VaultService({ backend: b, mail: new DevMailbox(), kdfIterations: 1000, appUrl: WEB });
  const [h] = await b.myHouseholds();
  await svc.openHousehold(h.id, { passphrase: passphrase ?? undefined });
  return svc;
}

/** A demo family on the laptop with addresses unique to this test (the Postgres cloud is shared by all tests). */
async function laptopFamily() {
  const dom = `t${Math.random().toString(36).slice(2, 8)}.example.com`;
  const email = `ravi@${dom}`;
  const svc = await newHousehold(makeCloud(), email);
  const ids = await seedDemo(svc, { emailDomain: dom });
  return { laptop: svc, ids, email, dom };
}

const kinds: [string, () => Web][] = [['in-memory cloud', memoryWeb]];
if (pgAvailable()) kinds.push(['real Supabase rules (Postgres)', pgWeb]);

beforeAll(async () => {
  if (pgAvailable()) pg = await startPg();
}, 120_000);
afterAll(() => pg?.stop());

describe.each(kinds)('Upload to web (%s)', (_name, makeWeb) => {
  test('first upload creates the web family, copies every item and document, and emails the link with sign-in steps (no password)', async () => {
    const { laptop, email, dom } = await laptopFamily();
    const web = makeWeb();
    const cloud = await web.signIn(email);
    expect((await webTarget(laptop, cloud)).kind).toBe('new');
    const mail = new DevMailbox();
    const r = await uploadToWeb(laptop, cloud, { mail, webUrl: WEB });
    expect(r.kind).toBe('new');
    expect(r.files).toBe(laptop.documents.filter((d) => d.storagePath).length);
    expect(r.emailed).toBe(true);

    // The website opens the same family with the same passphrase and sees the same items.
    const site = await openOnWeb(await web.signIn(email));
    expect(site.household!.id).toBe(laptop.household!.id);
    expect(site.liveAssets().length).toBe(laptop.liveAssets().length);
    expect(site.activeMembers.length).toBe(laptop.activeMembers.length);
    expect(site.netWorth()).toBe(laptop.netWorth());
    const d = laptop.documents.find((x) => !x.deletedAt)!;
    expect(Buffer.from((await site.openDocument(d.id)).bytes)).toEqual(Buffer.from((await laptop.openDocument(d.id)).bytes));

    // Other adults can sign in on the web too.
    const wife = await openOnWeb(await web.signIn(`lakshmi@${dom}`));
    expect(wife.me!.name).toBe('Lakshmi');

    const m = mail.messages[0];
    expect(m.to).toEqual([email]);
    expect(m.subject).toMatch(/web account is ready/);
    expect(m.text).toContain(WEB);
    expect(m.text).toContain(`Sign-in email: ${email}`);
    expect(m.text).toMatch(/Password: none/);
    expect(m.text).not.toMatch(/family-secret-123/);
  });

  test('uploading again updates the same web family: merge keeps web-only items and newer web edits; replace makes an exact copy', async () => {
    const { laptop, ids, email } = await laptopFamily();
    const web = makeWeb();
    await uploadToWeb(laptop, await web.signIn(email), { webUrl: WEB });

    // Changes on the website.
    const site = await openOnWeb(await web.signIn(email));
    const webOnly = await site.addAsset({ categoryId: 'cash', title: 'Cash added on the web', owners: [{ memberId: site.me!.id, percent: 100 }], currentValue: 5000, fields: { location: 'Home safe' } });
    const [a1, a2] = laptop.liveAssets();
    // Laptop edits a1; the web edits a2 later than the laptop does.
    await laptop.updateAsset(a1.id, { currentValue: 111 });
    await laptop.updateAsset(a2.id, { currentValue: 222 });
    await new Promise((res) => setTimeout(res, 5));
    await site.updateAsset(a2.id, { currentValue: 999 });

    const cloud = await web.signIn(email);
    expect((await webTarget(laptop, cloud)).kind).toBe('same');
    const r = await uploadToWeb(laptop, cloud, { webUrl: WEB, now: () => new Date() });
    expect(r.kind).toBe('same');
    expect(r.files).toBe(0); // documents already online are not sent again
    expect(r.keptNewerOnWeb).toBeGreaterThan(0);
    await site.reload();
    expect(site.asset(a1.id)!.currentValue).toBe(111);
    expect(site.asset(a2.id)!.currentValue).toBe(999);
    expect(site.asset(webOnly.id)).toBeTruthy();
    expect((await web.signIn(email)).myHouseholds().then((h) => h.length)).resolves.toBe(1);

    const r2 = await uploadToWeb(laptop, await web.signIn(email), { webUrl: WEB, mode: 'replace' });
    expect(r2.removed).toBeGreaterThan(0);
    await site.reload();
    expect(site.asset(webOnly.id)).toBeUndefined();
    expect(site.asset(a2.id)!.currentValue).toBe(222);
    expect(site.liveAssets().length).toBe(laptop.liveAssets().length);
    expect(ids.wife).toBeTruthy();
  });

  test('merge compares each side with the last upload, so a laptop clock that runs ahead cannot overwrite newer web edits', async () => {
    const { laptop, email } = await laptopFamily();
    (laptop as any).now = () => new Date('2027-06-01T00:00:00Z'); // laptop clock six months fast
    const [a1, a2] = laptop.liveAssets();
    await laptop.updateAsset(a1.id, { currentValue: 101 });
    const web = makeWeb();
    const r1 = await uploadToWeb(laptop, await web.signIn(email), { webUrl: WEB });
    expect(r1.base[`assets:${a1.id}`]).toBe(stamp(laptop.asset(a1.id) as any));

    // The web edits a2 (its real clock is far behind the laptop's); the laptop edits a1 again.
    const site = await openOnWeb(await web.signIn(email));
    await site.updateAsset(a2.id, { currentValue: 555 });
    (laptop as any).now = () => new Date('2027-06-02T00:00:00Z');
    await laptop.updateAsset(a1.id, { currentValue: 202 });

    // Without the base the laptop's later-looking stamp would win; with it, the web edit is kept and the laptop edit goes up.
    const r2 = await uploadToWeb(laptop, await web.signIn(email), { webUrl: WEB, base: r1.base });
    expect(r2.conflicts).toBe(0);
    await site.reload();
    expect(site.asset(a2.id)!.currentValue).toBe(555);
    expect(site.asset(a1.id)!.currentValue).toBe(202);

    // Changed on both sides since the last upload: a conflict, counted, and the later edit wins.
    await site.updateAsset(a1.id, { currentValue: 303 });
    (laptop as any).now = () => new Date('2027-06-03T00:00:00Z');
    await laptop.updateAsset(a1.id, { currentValue: 404 });
    const r3 = await uploadToWeb(laptop, await web.signIn(email), { webUrl: WEB, base: r2.base });
    expect(r3.conflicts).toBe(1);
    await site.reload();
    expect(site.asset(a1.id)!.currentValue).toBe(404);
  });

  test('deletions travel both ways in merge: nothing deleted on the web or on the laptop comes back, and web-only items stay', async () => {
    const { laptop, email } = await laptopFamily();
    const clock = { t: Date.parse('2026-11-28T06:00:00Z') };
    (laptop as any).now = () => new Date(clock.t);
    const web = makeWeb();
    const r1 = await uploadToWeb(laptop, await web.signIn(email), { webUrl: WEB });
    const site = await openOnWeb(await web.signIn(email));
    const cheap = [...laptop.liveAssets()].sort((a, b) => a.currentValue - b.currentValue);
    const [onWeb, onLaptop, purged] = cheap;

    // Deleted on the web after the upload; the laptop copy is untouched.
    await site.deleteAsset(onWeb.id);
    // Deleted on the laptop (to Recently deleted), and another deleted and then emptied from the bin for good.
    clock.t += 60_000;
    await laptop.deleteAsset(purged.id);
    clock.t += 31 * 86_400_000;
    await laptop.purgeBin();
    expect(laptop.asset(purged.id)).toBeUndefined();
    await laptop.deleteAsset(onLaptop.id);
    // Made on the web.
    const webOnly = await site.addAsset({ categoryId: 'cash', title: 'Cash added on the web', owners: [{ memberId: site.me!.id, percent: 100 }], currentValue: 5000, fields: { location: 'Home safe' } });

    const r2 = await uploadToWeb(laptop, await web.signIn(email), { webUrl: WEB, base: r1.base });
    await site.reload();
    expect(site.asset(onWeb.id)?.deletedAt).toBeTruthy(); // not resurrected by the laptop's older copy
    expect(site.asset(onLaptop.id)?.deletedAt).toBeTruthy(); // the laptop's deletion reached the web
    expect(site.asset(purged.id)).toBeUndefined(); // removed for good on the laptop: removed on the web too
    expect(r2.removed).toBeGreaterThanOrEqual(1);
    expect(site.asset(webOnly.id)?.deletedAt).toBeFalsy(); // made on the web: kept

    // A later upload still keeps the web-only item.
    await uploadToWeb(laptop, await web.signIn(email), { webUrl: WEB, base: r2.base });
    await site.reload();
    expect(site.asset(webOnly.id)?.deletedAt).toBeFalsy();
  });

  test('a web account that already has its own family gets the laptop data added into it', async () => {
    const { laptop, email } = await laptopFamily();
    const web = makeWeb();
    const b = await web.signIn(email);
    const first = new VaultService({ backend: b, mail: new DevMailbox(), kdfIterations: 1000, appUrl: WEB });
    await first.createHousehold({ name: 'Made on the web', admin: { name: 'Ravi', relation: 'Self', role: 'admin', email } });
    await first.addAsset({ categoryId: 'cash', title: 'Web cash', owners: [{ memberId: first.me!.id, percent: 100 }], currentValue: 10, fields: { location: 'Home safe' } });

    const cloud = await web.signIn(email);
    expect((await webTarget(laptop, cloud)).kind).toBe('other');
    const r = await uploadToWeb(laptop, cloud, { webUrl: WEB });
    expect(r.kind).toBe('other');
    const site = await openOnWeb(await web.signIn(email), null);
    expect(site.household!.name).toBe('Made on the web');
    expect(site.liveAssets().length).toBe(laptop.liveAssets().length + 1);
    const d = laptop.documents.find((x) => !x.deletedAt)!;
    const copy = site.documents.find((x) => x.title === d.title && !x.deletedAt)!;
    expect(Buffer.from((await site.openDocument(copy.id)).bytes)).toEqual(Buffer.from((await laptop.openDocument(d.id)).bytes));
  });
});

describe('Upload to web: three-way merge rule', () => {
  const row = (updatedAt: string, deletedAt?: string) => ({ id: 'x', updatedAt, deletedAt } as any);
  test('decides by what changed since the last upload, not by whose clock is later', () => {
    const b = '2026-12-01T00:00:00.000Z';
    // Only the laptop changed, even though its clock reads earlier than the web copy.
    expect(mergeChoice(row('2026-11-01T00:00:00.000Z'), row(b), b)).toEqual({ keep: 'laptop', conflict: false });
    // Only the web changed, even though the laptop clock reads later.
    expect(mergeChoice(row(b), row('2026-11-01T00:00:00.000Z'), b)).toEqual({ keep: 'web', conflict: false });
    // Both changed: conflict, later stamp wins.
    expect(mergeChoice(row('2026-12-03T00:00:00.000Z'), row('2026-12-02T00:00:00.000Z'), b)).toEqual({ keep: 'laptop', conflict: true });
    // No base (first upload): later stamp wins.
    expect(mergeChoice(row('2026-12-03T00:00:00.000Z'), row('2026-12-04T00:00:00.000Z'))).toEqual({ keep: 'web', conflict: false });
    // A deletion counts as a change.
    expect(stamp(row(b, '2026-12-05T00:00:00.000Z'))).toBe('2026-12-05T00:00:00.000Z');
    expect(mergeChoice(row(b), row(b, '2026-12-05T00:00:00.000Z'), b).keep).toBe('web');
  });
});

describe('Upload to web: designated email', () => {
  test('must be an admin of the laptop family; adults cannot upload', async () => {
    const { svc, cloud } = await demoHousehold();
    expect(checkUploadEmail(svc, ' Ravi@Example.com ')).toBe('ravi@example.com');
    expect(checkUploadEmail(svc, 'lakshmi@example.com')).toBe('lakshmi@example.com');
    expect(() => checkUploadEmail(svc, 'arjun@example.com')).toThrow(/family admin/);
    expect(() => checkUploadEmail(svc, 'stranger@example.com')).toThrow(/family admin/);
    expect(() => checkUploadEmail(svc, 'not-an-email')).toThrow(/valid email/);
    const arjun = new VaultService({ backend: cloud.backend.client(), mail: cloud.mail, kdfIterations: 1000 });
    await arjun.requestOtp('arjun@example.com');
    await arjun.verifyOtp('arjun@example.com', cloud.otps.get('arjun@example.com')!);
    await arjun.openHousehold(svc.household!.id, { passphrase: 'family-secret-123' });
    expect(() => checkUploadEmail(arjun, 'ravi@example.com')).toThrow(/Only a family admin/);
  });

  test('the web account must be signed in as that admin', async () => {
    const { svc } = await newHousehold(makeCloud()).then((s) => ({ svc: s }));
    const web = memoryWeb();
    await expect(uploadToWeb(svc, await web.signIn('someone@example.com'), { webUrl: WEB })).rejects.toThrow(/family admin/);
  });
});

describe('Laptop vault encrypted at rest', () => {
  test('values are sealed with the device key, old plain values still read, and a wrong or missing key cannot open them', () => {
    const { sealString, unsealString, isSealed, generateDataKey } = require('../src/core/crypto');
    const key = generateDataKey();
    const v = JSON.stringify({ households: { hh_1: { name: 'Kalva' } } });
    const s = sealString(key, v);
    expect(isSealed(s)).toBe(true);
    expect(s).not.toContain('Kalva');
    expect(unsealString(key, s)).toBe(v);
    expect(unsealString(key, v)).toBe(v); // saved before sealing: read as is
    expect(() => unsealString(null, s)).toThrow(/locked/);
    expect(() => unsealString(generateDataKey(), s)).toThrow();
  });

  test('the upload screen texts are translated, values filled in', () => {
    const { tr } = require('../src/lib/i18n');
    expect(tr('Last upload: 14-12-2026 to ravi@example.com', 'hi')).toBe('पिछला अपलोड: 14-12-2026, ravi@example.com पर');
    expect(tr('Your web account is ready. 42 items and 3 document files sent.', 'es')).toBe('Su cuenta web está lista. Se enviaron 42 elementos y 3 archivos de documentos.');
    expect(tr('Upload to web', 'te')).toBe('వెబ్‌కు అప్‌లోడ్ చేయండి');
  });
});

describe('Download everything (Excel)', () => {
  test('one workbook with every asset, member, ID record, document, reminder and the log; full numbers only for admins', async () => {
    const XLSX = require('xlsx');
    const { exportEverythingXlsx } = require('../src/core/exports');
    const { svc, cloud } = await demoHousehold();
    await svc.updateMember(svc.me!.id, { pan: 'ABCPK1234F' });
    const wb = XLSX.read(exportEverythingXlsx(svc, { full: true }), { type: 'array' });
    for (const s of ['Summary', 'All assets', 'Members', 'ID records', 'Documents', 'Loan repayments', 'Value history', 'Reminders', 'Custom categories', 'Activity log', 'Bin (deleted)']) expect(wb.SheetNames).toContain(s);
    const rows = (n: string) => XLSX.utils.sheet_to_json(wb.Sheets[n]);
    expect(rows('All assets').length).toBe(svc.liveAssets().length);
    expect(rows('Documents').length).toBe(svc.documents.filter((d) => !d.deletedAt).length);
    expect(rows('Members').find((m: any) => m.Name === 'Ravi').PAN).toBe('ABCPK1234F');
    // Every category with assets has its own sheet too.
    const cats = new Set(svc.liveAssets().map((a) => svc.category(a.categoryId)!.label));
    for (const c of cats) expect(wb.SheetNames.some((n: string) => n.startsWith(c.replace(/[\\/?*[\]:]/g, ' ').slice(0, 27)))).toBe(true);

    // An adult (not admin) gets masked numbers even when asking for full.
    const arjun = new VaultService({ backend: cloud.backend.client(), mail: cloud.mail, kdfIterations: 1000 });
    await arjun.requestOtp('arjun@example.com');
    await arjun.verifyOtp('arjun@example.com', cloud.otps.get('arjun@example.com')!);
    await arjun.openHousehold(svc.household!.id, { passphrase: 'family-secret-123' });
    const wb2 = XLSX.read(exportEverythingXlsx(arjun, { full: true }), { type: 'array' });
    const ravi = XLSX.utils.sheet_to_json(wb2.Sheets['Members']).find((m: any) => m.Name === 'Ravi');
    if (ravi) expect(ravi.PAN).not.toBe('ABCPK1234F');
  });
});

describe('Times on screen use the device time zone', () => {
  test('the same instant shows in each family member’s own zone, with its name', () => {
    const { formatLocalDateTime, formatDateTime } = require('../src/core/util');
    const at = '2026-12-14T20:11:00Z';
    expect(formatLocalDateTime(at, 'America/Indiana/Indianapolis')).toBe('14-12-2026 15:11 EST');
    expect(formatLocalDateTime(at, 'Asia/Kolkata')).toBe('15-12-2026 01:41 IST');
    expect(formatLocalDateTime(at, 'UTC')).toBe('14-12-2026 20:11 UTC');
    expect(formatLocalDateTime(at, 'Australia/Sydney')).toBe('15-12-2026 07:11 GMT+11');
    expect(formatLocalDateTime('not a date')).toBe('');
    // Emails and reports, made once for the whole family, keep the fixed IST form.
    expect(formatDateTime(at)).toBe('15-12-2026 01:41 IST');
  });
});
