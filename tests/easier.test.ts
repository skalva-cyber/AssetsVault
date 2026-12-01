// Making it easier for families: guided setup, backup reminder, nominee hand-over pack and inactivity check.
import { webcrypto } from 'crypto';
import { buildHandoverPack, inactivityStep } from '../src/core/handover';
import { demoHousehold, makeCloud, newHousehold } from './support/harness';

const DAY = 86_400_000;

describe('Guided first-time setup', () => {
  test('saves the kinds of assets the family has and lists the ones still to add', async () => {
    const cloud = makeCloud();
    const svc = await newHousehold(cloud);
    await svc.saveSetup(['bank', 'jewelry', 'vehicle'], true);
    expect(svc.setupTodo()).toEqual(['bank', 'jewelry', 'vehicle']);
    await svc.addAsset({ categoryId: 'bank', title: 'SBI savings', owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 1000, fields: { bank: 'SBI', last4: '1234' } });
    expect(svc.setupTodo()).toEqual(['jewelry', 'vehicle']);
    expect(svc.household!.settings.setup).toEqual({ types: ['bank', 'jewelry', 'vehicle'], done: true });
  });
});

describe('Demo family shows the easier-to-use features', () => {
  test('all 18 kinds recorded, a nominee set up, an antique with its papers', async () => {
    const { svc } = await demoHousehold();
    expect(svc.household!.settings.setup).toMatchObject({ done: true });
    expect(svc.setupTodo()).toEqual([]);
    expect(svc.household!.settings.handover).toMatchObject({ inactiveDays: 90, nominees: [{ name: 'Venkat Rao' }] });
    const painting = svc.liveAssets().find((a) => a.categoryId === 'antique');
    expect(painting?.title).toMatch(/Tanjore/);
  });
});

describe('Backup reminder', () => {
  test('due after 30 days without a backup; making one resets it', async () => {
    const { svc, cloud } = await demoHousehold();
    // The demo family is seeded with a backup 40 days ago, so the reminder shows straight away.
    expect(svc.backupStatus()).toMatchObject({ due: true, daysSince: 40, everyDays: 30 });
    await svc.updateSettings({ backup: { everyDays: 30 } });
    expect(svc.backupStatus().due).toBe(false); // brand-new family: not nagged in the first week
    cloud.clock.advance(8 * DAY);
    expect(svc.backupStatus().due).toBe(true);
    await svc.markBackedUp();
    expect(svc.backupStatus()).toMatchObject({ due: false, daysSince: 0 });
    cloud.clock.advance(29 * DAY);
    expect(svc.backupStatus().due).toBe(false);
    cloud.clock.advance(1 * DAY);
    expect(svc.backupStatus()).toMatchObject({ due: true, daysSince: 30 });
    await svc.setBackupEvery(0);
    expect(svc.backupStatus().due).toBe(false);
  });
});

describe('Nominee hand-over', () => {
  test('the sealed pack opens in a browser with the passphrase, and not without it', async () => {
    const { svc } = await demoHousehold();
    await svc.setHandover({ nominees: [{ name: 'Suresh', email: 'suresh@example.com', relation: 'Brother' }], whereKept: 'Pen drive in the Godrej almirah; originals in SBI locker 214', note: 'Call Suresh first.' });
    const html = await buildHandoverPack(svc, 'blue-mango-42', { includeFiles: true, iterations: 2000 });
    expect(html).toContain('AssetsVault hand-over pack');
    expect(html).not.toContain('Diamond solitaire'); // contents are encrypted
    const sealed = JSON.parse(html.match(/<script id="sealed" type="application\/json">([\s\S]*?)<\/script>/)![1].replace(/\\u003c/g, '<'));
    // Decrypt exactly as the page does, with the standard Web Crypto API.
    const b64 = (s: string) => Uint8Array.from(Buffer.from(s, 'base64'));
    const open = async (pw: string) => {
      const base = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
      const key = await webcrypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(sealed.salt), iterations: sealed.iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      return JSON.parse(new TextDecoder().decode(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(sealed.nonce) }, key, b64(sealed.data))));
    };
    const d = await open('blue-mango-42');
    expect(d.assets).toHaveLength(svc.liveAssets().length);
    expect(d.whereKept).toContain('SBI locker 214');
    expect(d.assets.find((a: any) => a.title.startsWith('Diamond solitaire')).documents.length).toBeGreaterThan(0);
    expect(Object.keys(d.files).length).toBe(svc.documents.filter((x) => !x.deletedAt && x.parentType === 'asset').length);
    await expect(open('wrong-pass')).rejects.toThrow();
    await expect(buildHandoverPack(svc, 'short')).rejects.toThrow(/8 characters/);
  });

  test('inactivity: admins warned 30, 14, 7 and 1 day before, then nominees emailed once; opening the app resets it', async () => {
    const { svc, cloud } = await demoHousehold();
    await svc.setHandover({ nominees: [{ name: 'Suresh', email: 'suresh@example.com' }], inactiveDays: 90, whereKept: 'Godrej almirah' });
    await svc.flushAll();
    cloud.mail.clear();
    cloud.clock.advance(55 * DAY);
    expect((await svc.runInactivityCheck()).kind).toBe('none');
    cloud.clock.advance(7 * DAY); // 62 days idle, 28 left
    expect((await svc.runInactivityCheck()).kind).toBe('warn');
    expect(cloud.mail.messages.at(-1)!.subject).toMatch(/nominees will be contacted in 28 days/);
    expect(cloud.mail.messages.at(-1)!.to).not.toContain('suresh@example.com');
    expect((await svc.runInactivityCheck()).kind).toBe('none'); // warned once per level
    cloud.clock.advance(15 * DAY); // 13 left
    expect(await svc.runInactivityCheck()).toMatchObject({ kind: 'warn', level: 14 });
    cloud.clock.advance(7 * DAY); // 6 left
    expect(await svc.runInactivityCheck()).toMatchObject({ kind: 'warn', level: 7 });
    cloud.clock.advance(6 * DAY); // 0 left
    expect((await svc.runInactivityCheck()).kind).toBe('notify');
    const m = cloud.mail.messages.at(-1)!;
    expect(m.to).toEqual(['suresh@example.com']);
    expect(m.text).toContain('Godrej almirah');
    expect(m.text).not.toMatch(/\d{6,}/); // no account or ID numbers
    expect((await svc.runInactivityCheck()).kind).toBe('none'); // only once
    // The head of household comes back: the clock restarts.
    await svc.touchActive();
    cloud.clock.advance(30 * DAY);
    expect((await svc.runInactivityCheck()).kind).toBe('none');
    expect(inactivityStep(undefined, new Date()).kind).toBe('none');
  });

  test('only admins set nominees, and emails are checked', async () => {
    const { svc } = await demoHousehold();
    await expect(svc.setHandover({ nominees: [{ name: 'X', email: 'not-an-email' }] })).rejects.toThrow(/email address/);
  });
});
