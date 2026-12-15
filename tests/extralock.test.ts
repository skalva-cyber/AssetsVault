// Extra lock (an optional passphrase only the family knows, for the most sensitive papers) and a new family key
// whenever an adult member is removed. Runs on the in-memory cloud and, where Postgres is installed, against the
// REAL Supabase security rules.
import { Backend, LockedError } from '../src/core/backend';
import { DevMailbox } from '../src/core/email';
import { exportJsonBackup, importJsonBackup } from '../src/core/exports';
import { VaultService } from '../src/core/service';
import { uploadToWeb } from '../src/core/upload';
import { utf8Decode, utf8Encode } from '../src/core/util';
import { Cloud, device, makeCloud, signIn } from './support/harness';
import { PgBackend, pgAvailable, PgServer, startPg } from './support/pgCloud';

const PASS = 'our-family-only-2026';
const dom = () => `x${Math.random().toString(36).slice(2, 8)}.example.com`;

/** A family made the way the app makes it today: simple sign-in, no family passphrase (autoKey). */
async function family(cloud: Cloud) {
  const d = dom();
  const ravi = device(cloud);
  await signIn(cloud, ravi, `ravi@${d}`);
  await ravi.createHousehold({ name: 'Kumar family', admin: { name: 'Ravi', relation: 'Husband', role: 'admin', email: `ravi@${d}` } });
  const arjun = await ravi.addMember({ name: 'Arjun', relation: 'Son', role: 'adult', email: `arjun@${d}`, canViewMemberIds: [ravi.me!.id] } as any);
  const asset = await ravi.addAsset({ categoryId: 'cash', title: 'Locker cash', owners: [{ memberId: ravi.me!.id, percent: 100 }], currentValue: 10, fields: { location: 'Home' } });
  return { ravi, arjunId: arjun.id, asset: asset.id, d };
}

async function openAs(cloud: Cloud, email: string) {
  const svc = device(cloud);
  await signIn(cloud, svc, email);
  const [h] = await svc.backend.myHouseholds();
  await svc.openHousehold(h.id);
  return svc;
}

const deed = (svc: VaultService, parentId: string, locked?: boolean, text?: string) =>
  svc.addDocument({ parentType: 'asset', parentId, docType: 'Deed', title: 'Sale deed', fileName: 'deed.txt', mimeType: 'text/plain', bytes: utf8Encode('PLOT 42 SALE DEED'), locked, text });

describe('extra lock for sensitive documents', () => {
  test('a locked document opens only with the passphrase, which is never stored', async () => {
    const cloud = makeCloud();
    const { ravi, asset, d } = await family(cloud);
    await expect(deed(ravi, asset, true)).rejects.toThrow(/extra-lock passphrase first/);
    await expect(ravi.setExtraLockPassphrase('short')).rejects.toThrow(/10 characters/);
    await ravi.setExtraLockPassphrase(PASS);
    expect(ravi.extraLockState()).toMatchObject({ enabled: true, unlocked: true, setBy: 'Ravi' });
    const doc = await deed(ravi, asset, true, 'plot 42 survey 118');
    const plain = await deed(ravi, asset, false);
    expect(doc.locked).toBe(true);
    expect(doc.keyId).toMatch(/^x1_/);
    expect(utf8Decode((await ravi.openDocument(doc.id)).bytes)).toBe('PLOT 42 SALE DEED');

    // Nothing that could open the file is saved anywhere: not in the family row, not in the stored file.
    const row = JSON.stringify((await cloud.backend.client().myHouseholds().catch(() => [])) ?? []);
    expect(row).not.toContain(PASS);
    const stored = JSON.stringify(ravi.household);
    expect(stored).not.toContain(PASS);

    // Another adult on another device: ordinary files open, the locked one needs the passphrase.
    const arjun = await openAs(cloud, `arjun@${d}`);
    expect(utf8Decode((await arjun.openDocument(plain.id)).bytes)).toBe('PLOT 42 SALE DEED');
    await expect(arjun.openDocument(doc.id)).rejects.toBeInstanceOf(LockedError);
    expect(arjun.documentText(arjun.documents.find((x) => x.id === doc.id)!)).toBe(''); // not even searchable
    expect(() => arjun.unlockExtra('wrong passphrase!')).toThrow(/Wrong extra-lock passphrase/);
    arjun.unlockExtra(PASS);
    expect(utf8Decode((await arjun.openDocument(doc.id)).bytes)).toBe('PLOT 42 SALE DEED');
    expect(arjun.documentText(arjun.documents.find((x) => x.id === doc.id)!)).toContain('survey 118');
    arjun.lockExtra();
    await expect(arjun.openDocument(doc.id)).rejects.toBeInstanceOf(LockedError);

    // The server's own copy plus the family row's autoKey is not enough: that is the point of the extra lock.
    const h = arjun.household!;
    expect(h.autoKey).toBeTruthy();
    expect(h.extraLock!.ring[0].wrapped).not.toContain(h.autoKey!);

    // Signing out forgets the unlocked keys.
    ravi.unlockExtra(PASS);
    await ravi.signOut();
    expect(ravi.extraLockState().unlocked).toBe(false);
  });

  test('only admins set it; changing it makes a new key and older locked files still open', async () => {
    const cloud = makeCloud();
    const { ravi, asset, d } = await family(cloud);
    await ravi.setExtraLockPassphrase(PASS);
    const first = await deed(ravi, asset, true);
    const arjun = await openAs(cloud, `arjun@${d}`);
    await expect(arjun.setExtraLockPassphrase('a-new-passphrase-99')).rejects.toThrow(/admin/i);
    await expect(ravi.setExtraLockPassphrase('a-new-passphrase-99')).rejects.toThrow(/current extra-lock passphrase/);
    await expect(ravi.setExtraLockPassphrase('a-new-passphrase-99', 'not it at all')).rejects.toThrow();
    await ravi.setExtraLockPassphrase('a-new-passphrase-99', PASS);
    const second = await deed(ravi, asset, true);
    expect(second.keyId).toMatch(/^x2_/);
    expect(second.keyId).not.toBe(first.keyId);
    await arjun.reload();
    expect(() => arjun.unlockExtra(PASS)).toThrow(/Wrong/);
    arjun.unlockExtra('a-new-passphrase-99');
    for (const id of [first.id, second.id]) expect(utf8Decode((await arjun.openDocument(id)).bytes)).toBe('PLOT 42 SALE DEED');
  });

  test('a file can be moved behind the lock and back, re-sealed each time', async () => {
    const cloud = makeCloud();
    const { ravi, asset, d } = await family(cloud);
    const doc = await deed(ravi, asset, false, 'searchable words');
    await expect(ravi.setDocumentLocked(doc.id, true)).rejects.toThrow(/extra-lock passphrase first/);
    await ravi.setExtraLockPassphrase(PASS);
    const locked = await ravi.setDocumentLocked(doc.id, true);
    expect(locked.locked).toBe(true);
    expect(locked.nonce).not.toBe(doc.nonce);
    const arjun = await openAs(cloud, `arjun@${d}`);
    await expect(arjun.openDocument(doc.id)).rejects.toBeInstanceOf(LockedError);
    const open = await ravi.setDocumentLocked(doc.id, false);
    expect(open.locked).toBeUndefined();
    await arjun.reload();
    expect(utf8Decode((await arjun.openDocument(doc.id)).bytes)).toBe('PLOT 42 SALE DEED');
    expect(arjun.documentText(arjun.documents.find((x) => x.id === doc.id)!)).toBe('searchable words');
  });

  test('a full backup needs the lock open, and a restore keeps the files locked', async () => {
    const cloud = makeCloud();
    const { ravi, asset } = await family(cloud);
    await ravi.setExtraLockPassphrase(PASS);
    const doc = await deed(ravi, asset, true);
    ravi.lockExtra();
    await expect(exportJsonBackup(ravi, { includeFiles: true })).rejects.toBeInstanceOf(LockedError);
    ravi.unlockExtra(PASS);
    const backup = await exportJsonBackup(ravi, { includeFiles: true, passphrase: 'backup-pass-1234', kdfIterations: 1000 });
    ravi.lockExtra();
    await expect(importJsonBackup(ravi, backup, 'backup-pass-1234')).rejects.toBeInstanceOf(LockedError);
    ravi.unlockExtra(PASS);
    await importJsonBackup(ravi, backup, 'backup-pass-1234');
    const back = ravi.documents.find((x) => x.id === doc.id)!;
    expect(back.locked).toBe(true);
    expect(back.keyId).toMatch(/^x/);
    ravi.lockExtra();
    await expect(ravi.openDocument(doc.id)).rejects.toBeInstanceOf(LockedError);

    // Into a new family without an extra lock: refused instead of quietly dropping the lock.
    const other = device(cloud);
    await signIn(cloud, other, 'meena@elsewhere.example.com');
    await other.createHousehold({ name: 'Other', admin: { name: 'Meena', relation: 'Self', role: 'admin', email: 'meena@elsewhere.example.com' } });
    await expect(importJsonBackup(other, backup, 'backup-pass-1234')).rejects.toThrow(/Set up the extra lock/);
  });
});

describe('new family key when an adult member is removed', () => {
  test('files added after the removal use a new key the removed member never had; older files still open for everyone', async () => {
    const cloud = makeCloud();
    const { ravi, arjunId, asset, d } = await family(cloud);
    const before = await deed(ravi, asset);
    const arjun = await openAs(cloud, `arjun@${d}`);
    const arjunKnew = { autoKey: arjun.household!.autoKey, k1: arjun.exportDataKey() };
    const meena = await ravi.addMember({ name: 'Meena', relation: 'Daughter', role: 'adult', email: `meena@${d}`, canViewMemberIds: [ravi.me!.id] } as any);
    const meenaSvc = await openAs(cloud, `meena@${d}`);

    await ravi.deleteMember(arjunId);
    const h = ravi.household!;
    expect(h.autoKey).not.toBe(arjunKnew.autoKey);
    expect(h.currentKeyId).toMatch(/^k2_/);
    const after = await deed(ravi, asset);
    expect(after.keyId).toBe(h.currentKeyId);

    // The removed member is shut out by the server, and even with the old secrets the new file does not open.
    expect((await arjun.backend.myHouseholds()).map((x) => x.id)).not.toContain(h.id);
    const blob = await cloud.blobs.get(after.storagePath);
    const { decryptBytes } = await import('../src/core/crypto');
    expect(() => decryptBytes(arjunKnew.k1, after.nonce, blob!)).toThrow();

    // Everyone else: old and new files open, on a fresh device and on a device restored from its saved session.
    await meenaSvc.reload();
    const fresh = await openAs(cloud, `meena@${d}`);
    for (const s of [meenaSvc, fresh]) for (const id of [before.id, after.id]) expect(utf8Decode((await s.openDocument(id)).bytes)).toBe('PLOT 42 SALE DEED');
    const restored = device(cloud);
    await signIn(cloud, restored, `meena@${d}`);
    await restored.openHousehold(h.id, { key: meenaSvc.exportDataKey(), ring: meenaSvc.exportKeyRing() });
    expect(utf8Decode((await restored.openDocument(after.id)).bytes)).toBe('PLOT 42 SALE DEED');
    // A session saved before the change (k1 only) still opens: the newer key is unwrapped with the family's secret.
    const old = device(cloud);
    await signIn(cloud, old, `meena@${d}`);
    await old.openHousehold(h.id, { key: arjunKnew.k1 });
    expect(utf8Decode((await old.openDocument(after.id)).bytes)).toBe('PLOT 42 SALE DEED');
    expect(meena.id).toBeTruthy();
  });

  test('removing a child (no sign-in) does not change the key', async () => {
    const cloud = makeCloud();
    const { ravi } = await family(cloud);
    const kid = await ravi.addMember({ name: 'Rohan', relation: 'Son', role: 'minor' } as any);
    await ravi.deleteMember(kid.id);
    expect(ravi.household!.currentKeyId).toBeUndefined();
  });

  test('Upload to web keeps a newer key made on the web, so files added there still open', async () => {
    const cloud = makeCloud(); // the laptop's own store
    const web = makeCloud(); // the website
    const { ravi, asset, d } = await family(cloud);
    const email = `ravi@${d}`;
    const webB: Backend = web.backend.client();
    await webB.requestOtp(email);
    await webB.verifyOtp(email, web.otps.get(email)!);
    await uploadToWeb(ravi, webB, { webUrl: 'https://x/', mode: 'merge' });
    // On the web: Arjun is removed (new key) and a file is added with it.
    const onWeb = new VaultService({ backend: webB, mail: new DevMailbox(), kdfIterations: 1000, appUrl: 'https://x/' });
    await onWeb.openHousehold(ravi.household!.id);
    await onWeb.deleteMember(onWeb.activeMembers.find((m) => m.name === 'Arjun')!.id);
    const webDoc = await deed(onWeb, asset);
    expect(webDoc.keyId).toMatch(/^k2_/);
    // The laptop (which still has Arjun and the old key) uploads again.
    const laptopDoc = await deed(ravi, asset);
    await uploadToWeb(ravi, webB, { webUrl: 'https://x/', mode: 'merge' });
    const check = new VaultService({ backend: webB, mail: new DevMailbox(), kdfIterations: 1000, appUrl: 'https://x/' });
    await check.openHousehold(ravi.household!.id);
    for (const id of [webDoc.id, laptopDoc.id]) expect(utf8Decode((await check.openDocument(id)).bytes)).toBe('PLOT 42 SALE DEED');
    // And the laptop now has the web's key too.
    expect(utf8Decode((await ravi.openDocument(laptopDoc.id)).bytes)).toBe('PLOT 42 SALE DEED');
    expect(Object.keys(ravi.exportKeyRing())).toContain(webDoc.keyId);
  });
});

let pg: PgServer | undefined;
const pgDescribe = pgAvailable() ? describe : describe.skip;
pgDescribe('on the real Supabase rules (Postgres)', () => {
  beforeAll(async () => {
    pg = await startPg();
  }, 120_000);
  afterAll(async () => pg?.stop());

  test('admin sets the extra lock and removes a member; the other adult still opens everything', async () => {
    const files = { files: new Map<string, Uint8Array>() };
    const d = dom();
    const mk = async (email: string) => {
      const b = new PgBackend(pg!, files);
      await b.verifyOtp(email);
      return new VaultService({ backend: b, mail: new DevMailbox(), kdfIterations: 1000, appUrl: 'https://x/' });
    };
    const ravi = await mk(`ravi@${d}`);
    await ravi.createHousehold({ name: 'Kumar family', admin: { name: 'Ravi', relation: 'Husband', role: 'admin', email: `ravi@${d}` } });
    const arjun = await ravi.addMember({ name: 'Arjun', relation: 'Son', role: 'adult', email: `arjun@${d}`, canViewMemberIds: [ravi.me!.id] } as any);
    await ravi.addMember({ name: 'Meena', relation: 'Daughter', role: 'adult', email: `meena@${d}`, canViewMemberIds: [ravi.me!.id] } as any);
    const asset = await ravi.addAsset({ categoryId: 'cash', title: 'Locker cash', owners: [{ memberId: ravi.me!.id, percent: 100 }], currentValue: 10, fields: { location: 'Home' } });
    await ravi.setExtraLockPassphrase(PASS);
    const locked = await deed(ravi, asset.id, true);
    // A non-admin cannot change the family row (keys, extra lock): the database refuses.
    const meena = await mk(`meena@${d}`);
    const [h] = await meena.backend.myHouseholds();
    await meena.openHousehold(h.id);
    await expect(meena.setExtraLockPassphrase('take-over-the-lock')).rejects.toThrow();
    await ravi.deleteMember(arjun.id);
    const after = await deed(ravi, asset.id);
    await meena.reload();
    const fresh = await mk(`meena@${d}`);
    await fresh.openHousehold(h.id);
    expect(utf8Decode((await fresh.openDocument(after.id)).bytes)).toBe('PLOT 42 SALE DEED');
    await expect(fresh.openDocument(locked.id)).rejects.toBeInstanceOf(LockedError);
    fresh.unlockExtra(PASS);
    expect(utf8Decode((await fresh.openDocument(locked.id)).bytes)).toBe('PLOT 42 SALE DEED');
  }, 120_000);
});
