// Feature and unit tests beyond the acceptance criteria.
import { AccessDenied } from '../src/core/backend';
import { decryptBytes, encryptBytes, encryptWithPassphrase, decryptWithPassphrase, generateDataKey, hashSecret, newSalt, unwrapKey, wrapKey } from '../src/core/crypto';
import { excelTemplate, importExcel } from '../src/core/exports';
import { imagesToPdf } from '../src/core/pdf';
import { loanInterestAccrued } from '../src/core/service';
import { fromBase64, formatDate, formatMoney, mask, nextQuarterlyRun, parseDate, quarterOf, toBase64, utf8Decode, utf8Encode } from '../src/core/util';
import { Clock, demoHousehold, device, makeCloud, newHousehold, pdfPages, readXlsxWithOpenpyxl, signIn } from './support/harness';
import * as XLSX from 'xlsx';

describe('formatting and helpers', () => {
  test('Indian money grouping and DD-MM-YYYY', () => {
    expect(formatMoney(12345678)).toBe('₹1,23,45,678');
    expect(formatMoney(999)).toBe('₹999');
    expect(formatMoney(-150000)).toBe('-₹1,50,000');
    expect(formatMoney(1234567, 'USD')).toBe('$1,234,567');
    expect(formatDate('2026-11-28')).toBe('28-11-2026');
    expect(parseDate('28-11-2026')).toBe('2026-11-28');
    expect(parseDate('31-02-2026')).toBeUndefined();
  });
  test('masking keeps last 4 only', () => {
    expect(mask('AP0720150012345')).toBe('••••••••2345');
    expect(mask('1234')).toBe('•••4');
  });
  test('base64 and utf8 round trips', () => {
    const s = 'తెలుగు हिन्दी ₹ 😀';
    expect(utf8Decode(utf8Encode(s))).toBe(s);
    const b = new Uint8Array(1000).map((_, i) => (i * 37) % 256);
    expect(fromBase64(toBase64(b))).toEqual(b);
    expect(toBase64(utf8Encode(s))).toBe(Buffer.from(s).toString('base64'));
  });
  test('quarters and schedule are in IST', () => {
    expect(quarterOf(new Date('2026-03-31T18:29:00Z')).key).toBe('2026-Q1'); // 23:59 IST 31 Mar
    expect(quarterOf(new Date('2026-03-31T18:30:00Z')).key).toBe('2026-Q2'); // 00:00 IST 1 Apr
    expect(nextQuarterlyRun(new Date('2026-11-28T00:00:00Z')).toISOString()).toBe('2027-01-01T03:30:00.000Z'); // 09:00 IST
  });
});

describe('encryption', () => {
  test('AES-GCM round trip and tamper detection', () => {
    const key = generateDataKey();
    const { nonce, ciphertext } = encryptBytes(key, utf8Encode('deed'));
    expect(utf8Decode(decryptBytes(key, nonce, ciphertext))).toBe('deed');
    ciphertext[0] ^= 1;
    expect(() => decryptBytes(key, nonce, ciphertext)).toThrow();
  });
  test('key wrapping with passphrase', () => {
    const key = generateDataKey();
    const salt = newSalt();
    const w = wrapKey(key, 'correct horse', salt, 1000);
    expect(unwrapKey(w, 'correct horse', salt)).toEqual(key);
    expect(() => unwrapKey(w, 'wrong', salt)).toThrow(/Wrong family passphrase/);
  });
  test('passphrase encryption and secret hashing', () => {
    const enc = encryptWithPassphrase('hello', 'pw', 1000);
    expect(utf8Decode(decryptWithPassphrase(enc, 'pw'))).toBe('hello');
    const salt = newSalt();
    expect(hashSecret('1234', salt)).toBe(hashSecret('1234', salt));
    expect(hashSecret('1234', salt)).not.toBe(hashSecret('1235', salt));
  });
});

describe('auth', () => {
  test('OTP: wrong code, attempt limit and expiry', async () => {
    const cloud = makeCloud();
    const svc = device(cloud);
    await svc.requestOtp('a@example.com');
    await expect(svc.verifyOtp('a@example.com', '000000x')).rejects.toThrow(/Incorrect/);
    for (let i = 0; i < 4; i++) await svc.verifyOtp('a@example.com', 'bad').catch(() => {});
    await expect(svc.verifyOtp('a@example.com', cloud.otps.get('a@example.com')!)).rejects.toThrow(/Too many/);
    await svc.requestOtp('a@example.com');
    cloud.clock.advance(11 * 60_000);
    await expect(svc.verifyOtp('a@example.com', cloud.otps.get('a@example.com')!)).rejects.toThrow(/expired/);
  });
  test('minors cannot sign in; removed members lose access', async () => {
    const { cloud, svc } = await demoHousehold();
    const meeraDevice = device(cloud);
    const hs = await signIn(cloud, meeraDevice, 'meera@example.com');
    expect(hs).toHaveLength(0); // minors are never granted login access
    const arjun = svc.activeMembers.find((m) => m.name === 'Arjun')!;
    const vehicle = svc.liveAssets().find((a) => a.owners[0].memberId === arjun.id && a.categoryId === 'vehicle')!;
    const bank = svc.liveAssets().find((a) => a.owners[0].memberId === arjun.id && a.categoryId === 'bank')!;
    await expect(svc.deleteMember(arjun.id)).rejects.toThrow(/Reassign/);
    await svc.reassignAsset(vehicle.id, [{ memberId: svc.me!.id, percent: 100 }]);
    await svc.reassignAsset(bank.id, [{ memberId: svc.me!.id, percent: 100 }]);
    await svc.deleteMember(arjun.id);
    const d = device(cloud);
    expect(await signIn(cloud, d, 'arjun@example.com')).toHaveLength(0);
  });
});

describe('roles and privacy', () => {
  test('adults edit their own assets and see others only when granted', async () => {
    const { cloud, svc } = await demoHousehold();
    const arjun = svc.activeMembers.find((m) => m.name === 'Arjun')!;
    const priya = svc.activeMembers.find((m) => m.name === 'Priya')!;
    const d = device(cloud);
    const hs = await signIn(cloud, d, 'arjun@example.com');
    await d.openHousehold(hs[0].id, { passphrase: 'family-secret-123' });
    expect(d.visibleMembers().map((m) => m.name)).toEqual(['Arjun']);
    expect(d.visibleAssets().every((a) => a.owners.some((o) => o.memberId === arjun.id))).toBe(true);
    const flat = svc.liveAssets().find((a) => a.title.startsWith('Flat'))!;
    await expect(d.updateAsset(flat.id, { currentValue: 1 })).rejects.toBeInstanceOf(AccessDenied);
    await expect(d.openDocument(svc.documentsFor('asset', flat.id)[0].id)).rejects.toBeInstanceOf(AccessDenied);
    await expect(d.addAsset({ categoryId: 'cash', title: 'x', owners: [{ memberId: priya.id, percent: 100 }], fields: { location: 'x' } })).rejects.toBeInstanceOf(AccessDenied);
    const mine = await d.addAsset({ categoryId: 'cash', title: 'Wallet', owners: [{ memberId: arjun.id, percent: 100 }], currentValue: 500, fields: { location: 'Hostel' } });
    expect(d.visibleAssets().map((a) => a.id)).toContain(mine.id);
    await expect(d.addMember({ name: 'x', relation: 'x', role: 'adult', email: 'x@example.com' })).rejects.toThrow(/admins/);
    // Admin grants view access to Priya's assets
    await svc.updateMember(arjun.id, { canViewMemberIds: [priya.id] });
    await d.reload();
    expect(d.visibleMembers().map((m) => m.name).sort()).toEqual(['Arjun', 'Priya']);
  });

  test('a household always keeps an admin', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    await expect(svc.updateMember(svc.me!.id, { role: 'adult' })).rejects.toThrow(/at least one admin/);
  });
});

describe('assets', () => {
  test('loans: outstanding auto-calculated from repayments; interest accrued', async () => {
    const { svc } = await demoHousehold();
    const loan = svc.liveAssets().find((a) => a.categoryId === 'loan_individual')!;
    expect(loan.currentValue).toBe(150_000);
    await svc.addRepayment(loan.id, { date: '2026-06-01', amount: 25_000 });
    expect(svc.asset(loan.id)!.currentValue).toBe(125_000);
    expect(loanInterestAccrued(loan, '2026-06-01')).toBe(18000);
  });
  test('value history and bank last-4 only', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    const a = await svc.addAsset({ categoryId: 'bank', title: 'SBI', owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 100, fields: { bank: 'SBI', last4: '3020 1234 5678' } });
    expect(a.fields.last4).toBe('5678');
    cloud.clock.advance(86400_000);
    await svc.updateAsset(a.id, { currentValue: 150 });
    expect(svc.asset(a.id)!.valueHistory.map((v) => v.value)).toEqual([100, 150]);
  });
  test('multi-currency values convert to INR', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    await svc.addAsset({ categoryId: 'demat', title: 'US stocks', owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 1000, currency: 'USD', fields: { broker: 'IBKR' } });
    expect(svc.netWorth()).toBe(84_000);
  });
  test('required fields are enforced', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    await expect(svc.addAsset({ categoryId: 'bank', title: 'x', owners: [{ memberId: svc.me!.id, percent: 100 }] })).rejects.toThrow(/Bank is required/);
  });
});

describe('reminders, search and checklists', () => {
  test('reminders include premiums, renewals, loans, PUC, licence and passport', async () => {
    const { svc } = await demoHousehold();
    const labels = new Set(svc.reminders(400).map((r) => r.label));
    for (const l of ['Premium due', 'Locker rent due', 'Loan due', 'PUC expiry', 'Vehicle insurance expiry', 'Driving licence expiry', 'Passport expiry', 'Document expiry']) expect(labels).toContain(l);
  });
  test('licence/passport expiry emails at 6, 3 and 1 month, once each', async () => {
    const cloud = makeCloud(new Clock('2026-01-01T05:00:00Z'));
    const svc = await newHousehold(cloud);
    await svc.saveIdentity(svc.me!.id, 'passport', { number: 'Z1234567', expiryDate: '2026-12-31' });
    await svc.flushAll();
    const sent = () => cloud.mail.messages.filter((m) => m.subject.includes('expires')).map((m) => m.subject);
    expect(await svc.runExpiryReminders()).toBe(0);
    cloud.clock.set('2026-07-01T05:00:00Z');
    expect(await svc.runExpiryReminders()).toBe(1);
    expect(await svc.runExpiryReminders()).toBe(0);
    cloud.clock.set('2026-10-02T05:00:00Z');
    await svc.runExpiryReminders();
    cloud.clock.set('2026-12-01T05:00:00Z');
    await svc.runExpiryReminders();
    expect(sent()).toEqual([expect.stringContaining('6 months'), expect.stringContaining('3 months'), expect.stringContaining('1 month left')]);
    expect(cloud.mail.messages.at(-1)!.text).not.toContain('Z1234567');
  });
  test('global search covers assets, document titles and numbers but not hidden values', async () => {
    const { svc } = await demoHousehold();
    expect(svc.search('tenali').assets.length).toBeGreaterThanOrEqual(3);
    expect(svc.search('1234/1998').documents.map((d) => d.title)).toContain('Sale deed 1998');
    expect(svc.search('AB1234').assets).toHaveLength(0); // sensitive client id not searchable
    expect(svc.search('', { categoryId: 'bank', sort: 'value' }).assets[0].title).toBe('SBI Savings – Tenali');
  });
  test('document checklist and nominee readiness', async () => {
    const { svc } = await demoHousehold();
    const rows = svc.documentChecklist();
    expect(rows.find((r) => r.title === 'Paddy field, Tenali')!.missing).toContain('Chitta / Adangal / 7-12 extract (RTC)');
    const r = svc.nomineeReadiness();
    expect(r.total).toBe(svc.liveAssets().length);
    expect(r.percent).toBeGreaterThan(0);
    expect(r.percent).toBeLessThan(100);
  });
});

describe('import / scans', () => {
  test('Excel template → import creates assets', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    const tpl = excelTemplate(svc);
    expect(Object.keys(readXlsxWithOpenpyxl(tpl))).toContain('Bank Accounts');
    const wb = XLSX.read(tpl, { type: 'array' });
    XLSX.utils.sheet_add_aoa(wb.Sheets['Bank Accounts'], [['Canara savings', 'Ravi 100%', 5000, 'INR', '', '', '01-02-2020', 'Lakshmi', '', 'Canara Bank', 'MG Road', 'Savings', '9988']], { origin: 'A2' });
    XLSX.utils.sheet_add_aoa(wb.Sheets['Cash Balance'], [['Bad row', 'Nobody 100%', 1]], { origin: 'A2' });
    const res = await importExcel(svc, new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })));
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect(res.find((r) => !r.ok)!.error).toMatch(/Unknown member/);
    const a = svc.liveAssets()[0];
    expect(a.fields.bank).toBe('Canara Bank');
    expect(a.acquisitionDate).toBe('2020-02-01');
  });
  test('multi-page scans become one PDF', async () => {
    const png = fromBase64('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGO4st6cJMQwqmFUw/DVAACXu7oQdGllFwAAAABJRU5ErkJggg==');
    const pdf = await imagesToPdf([{ bytes: png, mimeType: 'image/png' }, { bytes: png, mimeType: 'image/png' }, { bytes: png, mimeType: 'image/png' }]);
    expect(pdfPages(pdf)).toBe(3);
  });
});

describe('durable alerts', () => {
  test('changes made just before the app closed are still emailed after reopening', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    await svc.addMember({ name: 'Lakshmi', relation: 'Wife', role: 'admin', email: 'lakshmi@example.com' });
    await svc.flushAll();
    cloud.mail.clear();
    await svc.addAsset({ categoryId: 'cash', title: 'Closed too soon', owners: [{ memberId: svc.me!.id, percent: 100 }], fields: { location: 'x' } });
    // App is killed before the 60 s batching window ends: a fresh device session opens the vault.
    const hid = svc.household!.id;
    const again = device(cloud);
    await signIn(cloud, again, 'ravi@example.com');
    await again.openHousehold(hid, { passphrase: 'family-secret-123' });
    cloud.clock.advance(60_000);
    await again.tick();
    expect(cloud.mail.messages).toHaveLength(1);
    expect(cloud.mail.messages[0].subject).toContain('Closed too soon');
    // Not sent twice.
    const third = device(cloud);
    await signIn(cloud, third, 'ravi@example.com');
    await third.openHousehold(hid, { passphrase: 'family-secret-123' });
    cloud.clock.advance(60_000);
    await third.tick();
    expect(cloud.mail.messages).toHaveLength(1);
  });
});

describe('Simple sign-in (email code only, no passphrase or PIN)', () => {
  test('a family created without a passphrase can be opened by any member after the email code, and documents still decrypt', async () => {
    const cloud = makeCloud();
    const ravi = device(cloud);
    await signIn(cloud, ravi, 'ravi.kumar@gmail.com');
    await ravi.createHousehold({ name: 'Kumar family', admin: { name: 'Ravi', relation: 'Husband', role: 'admin', email: 'ravi.kumar@gmail.com' } });
    await ravi.addMember({ name: 'Lakshmi', relation: 'Wife', role: 'admin', email: 'lakshmi@example.com' });
    const asset = await ravi.addAsset({ categoryId: 'land', title: 'Plot', owners: [{ memberId: ravi.me!.id, percent: 100 }], currentValue: 100, fields: { address: 'Guntur' } } as any);
    const doc = await ravi.addDocument({ parentType: 'asset', parentId: asset.id, docType: 'Sale deed', title: 'Deed', fileName: 'deed.txt', mimeType: 'text/plain', bytes: new TextEncoder().encode('SALE DEED') } as any);
    // Stored blob is ciphertext.
    expect(new TextDecoder().decode(await cloud.blobs.get(doc.storagePath))).not.toContain('SALE DEED');

    const lakshmi = device(cloud);
    const hs = await signIn(cloud, lakshmi, 'lakshmi@example.com');
    expect(hs).toHaveLength(1);
    expect(hs[0].autoKey).toBeTruthy();
    await lakshmi.openHousehold(hs[0].id); // no passphrase
    const opened = await lakshmi.openDocument(doc.id);
    expect(new TextDecoder().decode(opened.bytes)).toBe('SALE DEED');

    // Someone outside the family still cannot see it.
    const stranger = device(cloud);
    expect(await signIn(cloud, stranger, 'stranger@gmail.com')).toHaveLength(0);
  });
});
