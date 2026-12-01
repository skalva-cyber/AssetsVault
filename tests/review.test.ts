// The 24 improvements from the 1 December 2026 review (debts, charts, valuation, security, stock, reminders...).
import { webcrypto } from 'crypto';
import { CATEGORY_TEMPLATES } from '../src/core/categories';
import { buildHandoverPack, handoverData, inactivityStep } from '../src/core/handover';
import { icsEvent } from '../src/core/ics';
import { buildNetWorthStatement } from '../src/core/networth';
import { parseRates } from '../src/core/rates';
import { createShare, sealPayload, sharePayload } from '../src/core/share';
import { totp, verifyTotp } from '../src/core/totp';
import { demoHousehold, makeCloud, newHousehold, pdfText, signIn, device } from './support/harness';

const DAY = 86_400_000;

describe('1. Debts (loans taken) are subtracted from net worth', () => {
  test('a home loan against the flat lowers net worth and shows under the flat', async () => {
    const { svc } = await demoHousehold();
    const before = svc.netWorth();
    const flat = svc.liveAssets().find((a) => a.title.startsWith('Flat 302'))!;
    const loan = await svc.addAsset({ categoryId: 'liability', title: 'SBI home loan', owners: flat.owners, currentValue: 3_000_000, linkedAssetIds: [flat.id], nominee: 'x', acquisitionType: 'Purchased', fields: { loanType: 'Home loan', lender: 'SBI', emiDate: '2026-12-05' } });
    expect(loan.nominee).toBeUndefined(); // debts have no nominee
    expect(svc.netWorth()).toBe(before - 3_000_000);
    const c = svc.consolidated();
    expect(c).toMatchObject({ gross: before, debts: 3_000_000, total: before - 3_000_000 });
    expect(c.byCategory.some((b) => b.category.id === 'liability')).toBe(false);
    expect(svc.loansAgainst(flat.id).map((l) => l.title)).toEqual(['SBI home loan']);
    expect(svc.reminders(60).some((r) => r.label === 'EMI due')).toBe(true);
    expect(svc.nomineeReadiness().rows.some((r) => r.asset.id === loan.id)).toBe(false);
  });
});

describe('2. Net worth over time and allocation', () => {
  test('series is rebuilt from value history; allocation adds up to 100%', async () => {
    const { svc, cloud } = await demoHousehold();
    const now = svc.netWorth();
    cloud.clock.advance(40 * DAY);
    const flat = svc.liveAssets().find((a) => a.title.startsWith('Flat 302'))!;
    await svc.updateAsset(flat.id, { currentValue: flat.currentValue + 500_000 });
    const s = svc.netWorthSeries(4);
    expect(s).toHaveLength(4);
    expect(s.at(-1)!.value).toBe(now + 500_000);
    expect(s[0].value).toBe(0); // before the family existed
    const alloc = svc.allocation();
    expect(Math.round(alloc.reduce((t, a) => t + a.percent, 0))).toBe(100);
    expect(alloc.find((a) => a.id === 'property')!.value).toBeGreaterThan(0);
  });
});

describe('3. Value date and gain since purchase', () => {
  test('flat bought for 62 lakh, now 95 lakh: +53%', async () => {
    const { svc, cloud } = await demoHousehold();
    const flat = svc.liveAssets().find((a) => a.title.startsWith('Flat 302'))!;
    expect(svc.gain(flat)).toMatchObject({ amount: 3_300_000, percent: 53.2 });
    expect(svc.gain(flat)!.perYear).toBeGreaterThan(3);
    cloud.clock.advance(100 * DAY);
    expect(svc.valueAsOf(flat).days).toBe(100);
    await svc.confirmValue(flat.id);
    expect(svc.valueAsOf(svc.asset(flat.id)!).days).toBe(0);
  });
});

describe('4. Gold, silver and diamonds valued from today\'s rate', () => {
  test('weight × purity × rate, and one tap re-values all', async () => {
    const { svc } = await demoHousehold();
    await svc.setMetalRates({ gold24: 8000, silver: 100, diamondPerCarat: 100_000, labDiamondPerCarat: 20_000 });
    const gold = svc.liveAssets().find((a) => a.categoryId === 'jewelry' && Number(a.fields.weight) > 0 && a.fields.purity === '22K')!;
    const est = svc.estimateValue(gold)!;
    expect(est.value).toBe(Math.round(Number(gold.fields.weight) * 0.916 * 8000));
    const n = await svc.revalueFromRates();
    expect(n).toBeGreaterThan(0);
    expect(svc.asset(gold.id)!.currentValue).toBe(est.value);
    expect(svc.estimateValue(svc.liveAssets().find((a) => a.categoryId === 'bank')!)).toBeNull();
  });
  test('live rates feed: currencies and metal spot prices per gram', () => {
    const r = parseRates({ date: '2026-12-01', inr: { usd: 0.0119, eur: 0.0110, xau: 0.0000045, xag: 0.00035 } }, 'INR', ['USD', 'EUR', 'INR']);
    expect(r.fx.USD).toBeCloseTo(84.03, 1);
    expect(r.fx.INR).toBeUndefined();
    expect(r.metals.gold24).toBeCloseTo(1 / 0.0000045 / 31.1035, 0);
  });
});

describe('5. 2-step sign-in with an authenticator app', () => {
  test('after the email code the app code is needed before any data is visible', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    const b = svc.backend;
    const e = await b.mfaEnroll!();
    await expect(b.mfaVerify!(e.factorId, '000000')).rejects.toThrow(/not right/);
    await b.mfaVerify!(e.factorId, totp(e.secret, cloud.clock.t));
    expect((await b.mfaStatus!()).enabled).toBe(true);
    // Sign in again on another device: email code alone shows nothing.
    const other = device(cloud);
    await signIn(cloud, other, 'ravi@example.com');
    expect(await other.backend.myHouseholds()).toEqual([]);
    expect(await other.backend.mfaStatus!()).toMatchObject({ needsCode: true });
    await other.backend.mfaVerify!(e.factorId, totp(e.secret, cloud.clock.t));
    expect((await other.backend.myHouseholds()).length).toBe(1);
    expect(verifyTotp(e.secret, totp(e.secret, cloud.clock.t - 30_000), cloud.clock.t)).toBe(true);
  });
  test('the device list remembers where the member signed in', async () => {
    const { svc } = await demoHousehold();
    await svc.recordDevice('dev_a', 'Chrome on Windows');
    await svc.recordDevice('dev_b', 'Safari on iPhone / iPad');
    expect(svc.me!.devices!.map((d) => d.label)).toEqual(['Safari on iPhone / iPad', 'Chrome on Windows']);
    await svc.forgetDevice('dev_a');
    expect(svc.me!.devices!.length).toBe(1);
  });
});

describe('6-8. Builders, landowners and jewellers', () => {
  test('templates, bulk add and "Site A: 18 of 20 flats unsold"', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    const cat = await svc.addTemplateCategory('tpl_site_flats');
    expect(await svc.addTemplateCategory('tpl_site_flats')).toBe(cat); // only once
    const flats = await svc.bulkAdd({ categoryId: cat.id, title: '', owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 4_500_000, fields: { site: 'Site A', status: 'Unsold' } }, { from: 101, to: 120, titlePattern: 'Site A flat {n}', unitField: 'unitNo' });
    expect(flats).toHaveLength(20);
    expect(flats[3].fields.unitNo).toBe('104');
    await svc.updateAsset(flats[0].id, { fields: { status: 'Sold' } });
    await svc.updateAsset(flats[1].id, { fields: { status: 'Booked' } });
    const sum = svc.stockSummary().find((r) => r.group === 'Site A')!;
    expect(sum).toMatchObject({ total: 20, open: 18, sold: 1, booked: 1, unit: 'flats', openValue: 18 * 4_500_000 });
    await expect(svc.bulkAdd({ categoryId: cat.id, title: '', owners: [{ memberId: svc.me!.id, percent: 100 }] }, { from: 1, to: 500, titlePattern: 'x {n}' })).rejects.toThrow(/200/);
    for (const t of CATEGORY_TEMPLATES) expect(t.fields.some((f) => f.key === t.statusKey)).toBe(true);
  });
});

describe('11. "Not needed" documents', () => {
  test('gifted jewellery needs no bill; the family can mark others not needed', async () => {
    const { svc } = await demoHousehold();
    const necklace = svc.liveAssets().find((a) => a.categoryId === 'jewelry' && (a.acquisitionType === 'Gifted' || a.acquisitionType === 'Inherited'))!;
    expect(svc.missingDocs(necklace)).not.toContain('Bill / Invoice');
    const bank = svc.liveAssets().find((a) => a.categoryId === 'bank' && svc.missingDocs(a).length)!;
    if (bank) {
      const d = svc.missingDocs(bank)[0];
      await svc.setDocNotNeeded(bank.id, d);
      expect(svc.missingDocs(svc.asset(bank.id)!)).not.toContain(d);
    }
  });
});

describe('15. Daily digest', () => {
  test('a digest member gets one email a day instead of one per change', async () => {
    const { svc, cloud } = await demoHousehold();
    await svc.flushAll();
    const lakshmi = svc.activeMembers.find((m) => m.name === 'Lakshmi')!;
    await svc.updateMember(lakshmi.id, { notificationPrefs: { updates: true, digest: true } });
    await svc.flushAll();
    cloud.mail.clear();
    const flat = svc.liveAssets().find((a) => a.title.startsWith('Flat 302'))!;
    await svc.updateAsset(flat.id, { notes: 'Painted in 2026' });
    await svc.flushAll();
    expect(cloud.mail.messages.at(-1)!.to).not.toContain(lakshmi.email);
    expect(await svc.runDigests()).toBe(1);
    const d = cloud.mail.messages.at(-1)!;
    expect(d.to).toEqual([lakshmi.email]);
    expect(d.subject).toMatch(/daily summary/);
    expect(d.text).toContain('Flat 302');
    expect(await svc.runDigests()).toBe(0); // once a day
    cloud.clock.advance(DAY);
    expect(await svc.runDigests()).toBe(0); // nothing new
  });
});

describe('17-18. Reminders: custom, calendar, done and snooze, document expiry emails', () => {
  test('custom yearly reminder moves on when marked done; snooze hides it', async () => {
    const { svc } = await demoHousehold();
    const r = await svc.addCustomReminder({ title: 'Property tax', date: '2026-12-20', repeat: 'yearly' });
    let hit = svc.reminders(400).find((x) => x.customId === r.id)!;
    expect(hit.date).toBe('2026-12-20');
    await svc.markReminderDone(hit.id);
    hit = svc.reminders(400).find((x) => x.customId === r.id)!;
    expect(hit.date).toBe('2027-12-20');
    await svc.snoozeReminder(hit.id, 7);
    expect(svc.reminders(400).find((x) => x.customId === r.id)).toBeUndefined();
    const ics = icsEvent({ id: r.id, title: 'Property tax', date: '2026-12-20', repeat: 'yearly' });
    expect(ics).toContain('DTSTART;VALUE=DATE:20261220');
    expect(ics).toContain('RRULE:FREQ=YEARLY');
  });
  test('documents with an expiry date are emailed a month before', async () => {
    const { svc, cloud } = await demoHousehold();
    const car = svc.liveAssets().find((a) => a.categoryId === 'vehicle')!;
    await svc.addDocument({ parentType: 'asset', parentId: car.id, docType: 'PUC', title: 'PUC 2026', fileName: 'puc.pdf', mimeType: 'application/pdf', bytes: new Uint8Array([1, 2, 3]), expiryDate: '2026-12-20' });
    await svc.flushAll();
    cloud.mail.clear();
    await svc.runExpiryReminders();
    expect(cloud.mail.messages.some((m) => /PUC 2026.*expires on 20-12-2026/.test(m.subject))).toBe(true);
    const n = cloud.mail.messages.length;
    await svc.runExpiryReminders();
    expect(cloud.mail.messages.length).toBe(n); // once
  });
});

describe('19. Search inside document text', () => {
  test('text read from a document is stored encrypted and found by search', async () => {
    const { svc, cloud } = await demoHousehold();
    const land = svc.liveAssets().find((a) => a.categoryId === 'agri_land')!;
    const d = await svc.addDocument({ parentType: 'asset', parentId: land.id, docType: 'Other', title: 'Old letter', fileName: 'l.jpg', mimeType: 'image/jpeg', bytes: new Uint8Array([9, 9]), text: 'Revenue record for survey number 4471/B in Kolakaluru' });
    const raw = JSON.stringify(cloud.backend.snapshot().tables.documents[d.id]);
    expect(raw).not.toContain('4471/B'); // never stored readable
    const r = svc.search('4471/b');
    expect(r.documents.map((x) => x.id)).toEqual([d.id]);
    expect(r.snippet(r.documents[0])).toContain('4471/B');
    expect(svc.search('', { incomplete: true }).assets.length).toBeGreaterThan(0);
  });
});

describe('20. Nominee check-ins: pause while travelling, per-nominee scope', () => {
  test('paused: nothing is sent and the time away does not count', () => {
    const h = { nominees: [{ name: 'S', email: 's@x.com' }], inactiveDays: 90, lastActiveAt: '2026-01-01T00:00:00Z', pausedUntil: '2026-05-01T00:00:00Z' };
    expect(inactivityStep(h, new Date('2026-04-20T00:00:00Z')).kind).toBe('none');
    expect(inactivityStep(h, new Date('2026-05-10T00:00:00Z')).kind).toBe('none');
    expect(inactivityStep(h, new Date('2026-07-05T00:00:00Z'))).toMatchObject({ kind: 'warn', level: 30 });
  });
  test('a nominee scoped to property sees only property in their pack', async () => {
    const { svc } = await demoHousehold();
    const data = await handoverData(svc, { nominee: { name: 'Arjun', email: 'a@x.com', scope: ['property'] } });
    expect(data.assets.length).toBeGreaterThan(0);
    expect(data.assets.every((a) => ['Lands', 'Apartments', 'Houses', 'Agricultural Lands'].includes(a.category))).toBe(true);
    expect(data.identities).toEqual([]);
    expect(data.preparedFor).toBe('Arjun');
    (globalThis as any).crypto ??= webcrypto;
    const html = await buildHandoverPack(svc, 'pack-pass-123', { nominee: { name: 'Arjun', email: 'a@x.com', scope: ['property'] }, iterations: 1000 });
    expect(html).toContain('AssetsVault hand-over pack');
  });
});

describe('16. Secure share link', () => {
  test('sealed with a passcode; masked numbers left out; only admins', async () => {
    const { svc } = await demoHousehold();
    const bank = svc.liveAssets().find((a) => a.categoryId === 'bank')!;
    const p = await sharePayload(svc, 'asset', bank.id, '2026-12-08T00:00:00Z');
    expect(JSON.stringify(p.asset)).not.toContain(String(bank.fields.last4));
    const sealed = JSON.parse(sealPayload(p, 'lawyer-2026', 1000));
    expect(sealed.data).not.toContain(bank.title);
    // Decrypt like the viewer page does (Web Crypto).
    const subtle = webcrypto.subtle;
    const b64 = (s: string) => Uint8Array.from(Buffer.from(s, 'base64'));
    const base = await subtle.importKey('raw', new TextEncoder().encode('lawyer-2026'), 'PBKDF2', false, ['deriveKey']);
    const key = await subtle.deriveKey({ name: 'PBKDF2', salt: b64(sealed.salt), iterations: sealed.iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const plain = JSON.parse(new TextDecoder().decode(await subtle.decrypt({ name: 'AES-GCM', iv: b64(sealed.nonce) }, key, b64(sealed.data))));
    expect(plain.title).toBe(bank.title);
    const r = await createShare(svc, { kind: 'asset', targetId: bank.id, passcode: 'lawyer-2026', days: 7, viewerUrl: 'https://x/share.html', iterations: 1000 });
    expect(r.html).toContain('Shared from AssetsVault');
    expect(r.link).toBeUndefined(); // offline mode: file only
  });
});

describe('23. Per-member permissions', () => {
  test('view-only members cannot change anything; hide values is admin-set', async () => {
    const { svc, cloud } = await demoHousehold();
    const arjun = svc.activeMembers.find((m) => m.name === 'Arjun')!;
    await svc.updateMember(arjun.id, { viewOnly: true, hideValues: true });
    const a = device(cloud);
    await signIn(cloud, a, arjun.email!);
    await a.openHousehold(svc.household!.id, { passphrase: 'family-secret-123' });
    expect(a.hideValues).toBe(true);
    await expect(a.addAsset({ categoryId: 'cash', title: 'Wallet', owners: [{ memberId: arjun.id, percent: 100 }], currentValue: 10, fields: { location: 'Home' } })).rejects.toThrow(/own/);
    await expect(a.updateMember(arjun.id, { viewOnly: false })).rejects.toThrow(/admins/);
  });
});

describe('24. Net worth statement PDF', () => {
  test('dated statement with assets, liabilities and net worth', async () => {
    const { svc } = await demoHousehold();
    await svc.addAsset({ categoryId: 'liability', title: 'HDFC car loan', owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 400_000, fields: { lender: 'HDFC' } });
    const text = pdfText(await buildNetWorthStatement(svc, { purpose: 'Visa application' }));
    expect(text).toMatch(/Statement of net worth/);
    expect(text).toMatch(/Liabilities/);
    expect(text).toMatch(/HDFC car loan/);
    expect(text).toMatch(/Visa application/);
  });
});
