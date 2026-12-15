// Plan sections 2b, 12d and 12e: faster crypto and cached totals, home nudges, maturity-day actions,
// gold / silver rate alerts, and statements forwarded by email.
import { POST, normalize, secretFrom } from '../api/inbound-email';
import { decryptBytes, deriveKey, encryptBytes, generateDataKey, newSalt, unwrapKey, wrapKey } from '../src/core/crypto';
import { familyReadiness, finishRefresh, followUpsFor, lastUpdated, quickActions, relativeTime, shouldOfferRefresh, staleItems } from '../src/core/engagement';
import { decryptBytesAsync, deriveKeyAsync, encryptBytesAsync, forceFallback, nativeSubtle, unwrapKeyAsync } from '../src/core/fastcrypto';
import { aliasFromRecipients, enableForwarding, handleInbound, importInbound, inboundAddress, InboundDeps, InboundEmail, InboundRow, newAlias, regenerateAlias } from '../src/core/inbound';
import { firstPages, fxFingerprint } from '../src/core/memo';
import { dismissSpike, metalSpikes, applyRevalue } from '../src/core/rates';
import { maturityItems, maturityLink, resolveMaturity, runMaturityEmails } from '../src/core/reminders';
import { agentState, applyProposal, setAutoApply } from '../src/core/statements';
import { PdfWriter } from '../src/core/pdf';
import { Member } from '../src/core/types';
import { demoHousehold, makeCloud } from './support/harness';

const byTitle = (svc: any, t: string) => svc.assets.find((a: any) => a.title === t)!;

async function chasePdf() {
  const w = await PdfWriter.create('statement');
  for (const l of ['JPMorgan Chase Bank, N.A.', 'November 01, 2026 through November 30, 2026', 'Account Number: 000000123454092', 'CHECKING SUMMARY', 'Beginning Balance $10,215.30', 'Deposits and Additions 6,400.00', 'Ending Balance $12,910.07']) w.text(l);
  return { filename: 'statement.pdf', mimeType: 'application/pdf', bytes: await w.save() };
}
const hdfcText = 'From: HDFC Bank <estatement@hdfcbank.net>\nSubject: Your account statement\n\nStatement for account 50100012345678 for 01/10/2026 to 31/10/2026. Opening balance INR 1,00,000.00. Closing balance as on 31-Oct-2026: INR 2,26,940.15';

// ---------------------------------------------------------------- 2b

describe('2b: faster crypto with the same file format', () => {
  afterEach(() => forceFallback(false));
  test('native Web Crypto is available here and both engines read each other’s files', async () => {
    expect(nativeSubtle()).not.toBeNull();
    const key = generateDataKey();
    const plain = new TextEncoder().encode('deed of the Tenali house');
    const a = await encryptBytesAsync(key, plain);
    expect(decryptBytes(key, a.nonce, a.ciphertext)).toEqual(plain);
    const b = encryptBytes(key, plain);
    expect(await decryptBytesAsync(key, b.nonce, b.ciphertext)).toEqual(plain);
    forceFallback(true);
    expect(await decryptBytesAsync(key, a.nonce, a.ciphertext)).toEqual(plain);
  });
  test('the passphrase key and the wrapped key match the @noble result', async () => {
    const salt = newSalt();
    expect(await deriveKeyAsync('family-secret-123', salt, 1000)).toEqual(deriveKey('family-secret-123', salt, 1000));
    const dk = generateDataKey();
    const wrapped = wrapKey(dk, 'family-secret-123', salt, 1000);
    expect(await unwrapKeyAsync(wrapped, 'family-secret-123', salt)).toEqual(unwrapKey(wrapped, 'family-secret-123', salt));
    await expect(unwrapKeyAsync(wrapped, 'wrong', salt)).rejects.toThrow('Wrong family passphrase');
  });
  test('totals are worked out once per change, and lists show 50 at a time', async () => {
    const { svc } = await demoHousehold();
    const before = svc.memo.misses;
    const t1 = svc.consolidated().total;
    const mid = svc.memo.misses;
    expect(svc.consolidated().total).toBe(t1);
    expect(svc.memo.misses).toBe(mid); // second call came from the cache
    expect(mid).toBeGreaterThan(before);
    await svc.updateAsset(byTitle(svc, 'HDFC Savings – Kondapur').id, { currentValue: 310_000 });
    expect(svc.consolidated().total).toBe(t1 + 100_000);
    expect(fxFingerprint({ USD: 83 })).not.toBe(fxFingerprint({ USD: 84 }));
    const list = Array.from({ length: 120 }, (_, i) => i);
    expect(firstPages(list, 1)).toEqual({ shown: list.slice(0, 50), more: 70 });
    expect(firstPages(list, 3).more).toBe(0);
  });
});

// ---------------------------------------------------------------- 12d

describe('12d: home nudges', () => {
  test('quick actions open the right screens', async () => {
    const { svc } = await demoHousehold();
    const qa = quickActions(svc);
    expect(qa.map((a) => a.id)).toEqual(['loan', 'gold', 'deposit', 'renewal', 'snap']);
    expect(qa.find((a) => a.id === 'gold')!.params).toEqual({ categoryId: 'jewelry' });
  });
  test('monthly refresh: offered for old balances, one family email for the whole run', async () => {
    const { svc, cloud } = await demoHousehold();
    expect(shouldOfferRefresh(svc)).toBe(false);
    cloud.clock.advance(40 * 86_400_000);
    const stale = staleItems(svc);
    expect(stale.length).toBeGreaterThanOrEqual(2);
    expect(shouldOfferRefresh(svc)).toBe(true);
    await svc.flushAll();
    const sentBefore = cloud.mail.messages.length;
    const [first, second, ...rest] = stale;
    const r = await finishRefresh(svc, [{ assetId: first.asset.id, value: first.asset.currentValue + 1000 }, { assetId: second.asset.id, same: true }, ...rest.map((x) => ({ assetId: x.asset.id, skip: true as const }))]);
    expect(r).toEqual({ changed: 1, confirmed: 1, skipped: rest.length });
    expect(cloud.mail.messages.length - sentBefore).toBe(1);
    expect(staleItems(svc).map((x) => x.asset.id)).not.toContain(first.asset.id);
    expect(staleItems(svc).map((x) => x.asset.id)).not.toContain(second.asset.id);
  });
  test('follow-ups after saving a flat and jewellery; readiness ring; last updated', async () => {
    const { svc } = await demoHousehold();
    const flat = byTitle(svc, 'Flat 302, Green Meadows, Hyderabad');
    const ids = followUpsFor(svc, flat).map((f) => f.id);
    expect(ids).toContain('home-insurance');
    const r = familyReadiness(svc);
    expect(r.segments.map((s) => s.id)).toEqual(['assets', 'proof', 'ids', 'nominee']);
    expect(r.percent).toBeGreaterThanOrEqual(0);
    expect(r.percent).toBeLessThanOrEqual(100);
    expect(lastUpdated(svc)!.text).toMatch(/^Last updated by Ravi · /);
    const now = new Date('2026-12-15T12:00:00Z');
    expect(relativeTime('2026-12-15T11:59:30Z', now)).toBe('just now');
    expect(relativeTime('2026-12-15T09:00:00Z', now)).toBe('3 hours ago');
  });
});

// ---------------------------------------------------------------- 12e maturity

describe('12e: maturity-day actions', () => {
  async function onMaturityDay() {
    const d = await demoHousehold();
    d.cloud.clock.set('2027-03-01T06:00:00Z');
    return d;
  }
  test('an email goes out once on the day, with a link to the maturity card', async () => {
    const { svc, cloud } = await onMaturityDay();
    const sbi = byTitle(svc, 'SBI Savings – Tenali');
    expect(maturityItems(svc).find((m) => m.assetId === sbi.id)!.daysLeft).toBe(0);
    expect(await runMaturityEmails(svc)).toBeGreaterThanOrEqual(1);
    expect(await runMaturityEmails(svc)).toBe(0);
    await svc.flushAll();
    const mail = cloud.mail.messages.find((m) => m.subject.includes('FD 1 year'))!;
    expect(mail.text).toContain(maturityLink(svc, { assetId: sbi.id, itemId: 'fd1' }));
    expect(mail.text).toContain('?action=maturity&item=fd1');
  });
  test('renewed: new date and amount, account value follows the difference', async () => {
    const { svc } = await onMaturityDay();
    const sbi = byTitle(svc, 'SBI Savings – Tenali');
    await expect(resolveMaturity(svc, sbi.id, 'fd1', 'renewed', { newDate: '2027-02-01' })).rejects.toThrow('after today');
    const { asset } = await resolveMaturity(svc, sbi.id, 'fd1', 'renewed', { newDate: '2028-03-01', amount: 321_000 });
    expect(asset.subItems!.find((s) => s.id === 'fd1')).toMatchObject({ maturityDate: '2028-03-01', amount: 321_000 });
    expect(asset.currentValue).toBe(sbi.currentValue + 21_000);
  });
  test('moved: the amount goes to the other account and the FD is closed', async () => {
    const { svc } = await onMaturityDay();
    const sbi = byTitle(svc, 'SBI Savings – Tenali');
    const hdfc = byTitle(svc, 'HDFC Savings – Kondapur');
    const r = await resolveMaturity(svc, sbi.id, 'fd1', 'moved', { toAssetId: hdfc.id });
    expect(r.target!.currentValue).toBe(hdfc.currentValue + 300_000);
    expect(r.asset.subItems ?? []).toHaveLength(0);
    expect(r.asset.currentValue).toBe(sbi.currentValue - 300_000);
  });
  test('closed: the FD is paid into its own account; a policy is marked and set to 0', async () => {
    const { svc, cloud } = await onMaturityDay();
    const sbi = byTitle(svc, 'SBI Savings – Tenali');
    const r = await resolveMaturity(svc, sbi.id, 'fd1', 'closed');
    expect(r.asset.subItems ?? []).toHaveLength(0);
    expect(r.asset.currentValue).toBe(sbi.currentValue);
    cloud.clock.set('2033-12-28T06:00:00Z');
    const lic = byTitle(svc, 'LIC Jeevan Anand');
    const p = await resolveMaturity(svc, lic.id, 'policy', 'closed', { amount: 1_400_000 });
    expect(p.asset.currentValue).toBe(0);
    expect(p.asset.fields.maturityAction).toBe('closed');
    expect(maturityItems(svc).some((m) => m.assetId === lic.id)).toBe(false);
  });
});

// ---------------------------------------------------------------- 12e rate spikes

describe('12e: gold rate alerts', () => {
  test('shows above 2% (up or down), not at 1.5%, and only with weight-based jewellery', async () => {
    const { svc } = await demoHousehold();
    await svc.setMetalRates({ gold24: 10_000, silver: 100 });
    expect(metalSpikes(svc, { gold24: 10_150 })).toHaveLength(0);
    const up = metalSpikes(svc, { gold24: 10_210 });
    expect(up).toHaveLength(1);
    expect(up[0].changePct).toBe(2.1);
    expect(up[0].message).toMatch(/^Gold is up 2.1%/);
    expect(metalSpikes(svc, { gold24: 9_790 })[0].changePct).toBe(-2.1);
    await dismissSpike(svc, up[0].id);
    expect(metalSpikes(svc, { gold24: 10_210 })).toHaveLength(0);
    expect(metalSpikes(svc, { gold24: 10_400 })).toHaveLength(1);
    const n = await applyRevalue(svc, { gold24: 10_400 });
    expect(n).toBeGreaterThan(0);
    expect(metalSpikes(svc, { gold24: 10_400 })).toHaveLength(0);
  });
  test('no banner when no jewellery is valued by weight', async () => {
    const { svc } = await demoHousehold();
    for (const a of svc.assets.filter((x) => x.categoryId === 'jewelry')) await svc.updateAsset(a.id, { fields: { ...a.fields, weight: 0 } });
    await svc.setMetalRates({ gold24: 10_000, silver: 100 });
    expect(metalSpikes(svc, { gold24: 10_500, silver: 120 })).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- 12e inbound

describe('12e: statements forwarded by email', () => {
  const DOMAIN = 'vault.getassetsvault.com';
  function deps(members: Member[], store: InboundRow[] = [], recent = 0): InboundDeps {
    return {
      findHousehold: async (alias) => (alias === 'kumar-ab3x' ? { id: 'hh1', members } : undefined),
      countSince: async () => recent,
      insert: async (row) => void store.push(row),
      now: () => new Date('2026-12-15T10:00:00Z'),
    };
  }
  const mail = (from: string, over: Partial<InboundEmail> = {}): InboundEmail => ({ to: [`Kumar-AB3X@${DOMAIN}`], from, subject: 'Fwd: Your account statement', text: hdfcText, attachments: [], ...over });

  test('addresses: slug plus a 4-character token, matched case-insensitively', () => {
    expect(newAlias('Ravi Kumar family', new Uint8Array([0, 1, 2, 3]))).toBe('ravi-kumar-family-abcd');
    expect(aliasFromRecipients(['"Vault" <Kumar-AB3X+x@vault.getassetsvault.com>'], DOMAIN)).toBe('kumar-ab3x');
    expect(aliasFromRecipients(['someone@else.com'], DOMAIN)).toBeUndefined();
  });

  test('unknown address 404, stranger or minor 403, rate limit 429', async () => {
    const { svc } = await demoHousehold();
    const members = svc.members;
    expect((await handleInbound(mail('ravi@example.com', { to: [`nobody@${DOMAIN}`] }), DOMAIN, deps(members))).status).toBe(404);
    expect((await handleInbound(mail('Mallory <mallory@evil.com>'), DOMAIN, deps(members))).status).toBe(403);
    expect((await handleInbound(mail('meera@example.com'), DOMAIN, deps(members))).status).toBe(403);
    expect((await handleInbound(mail('arjun@example.com'), DOMAIN, deps(members, [], 30))).status).toBe(429);
    expect((await handleInbound(mail('arjun@example.com', { text: 'Lunch on Sunday?', subject: 'Fwd: lunch' }), DOMAIN, deps(members))).status).toBe(422);
  });

  test('a forwarded HDFC email and a Chase PDF go to Needs you, masked, never auto-applied', async () => {
    const { svc } = await demoHousehold();
    const store: InboundRow[] = [];
    const r1 = await handleInbound(mail('Lakshmi <lakshmi@example.com>'), DOMAIN, deps(svc.members, store));
    expect(r1.status).toBe(202);
    const r2 = await handleInbound(mail('ravi@example.com', { subject: 'Fwd: Your Chase statement is ready', text: 'From: Chase <no.reply.alerts@chase.com>\nYour statement is attached.', attachments: [await chasePdf()] }), DOMAIN, deps(svc.members, store));
    expect(r2.status).toBe(202);
    expect(store.map((r) => [r.institution, r.last4, r.balance, r.status, r.autoApplied])).toEqual([
      ['HDFC Bank', '5678', 226940.15, 'pending_review', false],
      ['Chase', '4092', 12910.07, 'pending_review', false],
    ]);
    const json = JSON.stringify(store);
    expect(json).not.toContain('50100012345678');
    expect(json).not.toContain('000000123454092');
  });

  test('the app imports them once, as pending review, even with auto-apply on', async () => {
    const { svc } = await demoHousehold();
    await setAutoApply(svc, true);
    const store: InboundRow[] = [];
    await handleInbound(mail('lakshmi@example.com'), DOMAIN, { ...deps(svc.members, store), findHousehold: async () => ({ id: svc.household!.id, members: svc.members }) });
    for (const row of store) await svc.backend.upsert('inbound', row as any);
    const hdfc = byTitle(svc, 'HDFC Savings – Kondapur');
    const fresh = await importInbound(svc);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatchObject({ status: 'pending_review', autoApplied: false, assetId: hdfc.id, balance: 226940.15 });
    expect(fresh[0].confidence).not.toBe('high');
    expect(svc.asset(hdfc.id)!.currentValue).toBe(210_000); // untouched until an admin says OK
    expect(await svc.backend.list('inbound', svc.household!.id)).toHaveLength(0);
    expect(await importInbound(svc)).toHaveLength(0);
    await applyProposal(svc, fresh[0].id);
    expect(svc.asset(hdfc.id)!.currentValue).toBe(226940.15);
    expect(agentState(svc).proposals.find((p) => p.id === fresh[0].id)!.status).toBe('applied');
  });

  test('admins turn the address on and can replace it', async () => {
    const { svc } = await demoHousehold();
    expect(inboundAddress(svc, DOMAIN)).toBeUndefined();
    const a = await enableForwarding(svc);
    expect(inboundAddress(svc, DOMAIN)).toBe(`${a}@${DOMAIN}`);
    expect(a).toMatch(/^ravi-kumar-family-[a-z2-9]{4}$/);
    const b = await regenerateAlias(svc);
    expect(b).not.toBe(a);
    expect(inboundAddress(svc, '')).toBeUndefined(); // no mail domain connected
  });
});

describe('api/inbound-email', () => {
  const env = { ...process.env };
  let inserted: any[] = [];
  let members: Member[] = [];
  beforeAll(async () => {
    members = (await demoHousehold(makeCloud())).svc.members;
  });
  beforeEach(() => {
    inserted = [];
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';
    process.env.INBOUND_EMAIL_SECRET = 'hook-secret-123';
    process.env.INBOUND_EMAIL_DOMAIN = 'vault.getassetsvault.com';
    (globalThis as any).fetch = jest.fn(async (url: string, init: any) => {
      if (url.includes('/rest/v1/households')) return new Response(JSON.stringify(url.includes('kumar-ab3x') ? [{ id: 'hh1' }] : []));
      if (url.includes('/rest/v1/members')) return new Response(JSON.stringify(members.map((m) => ({ data: m }))));
      if (url.includes('/rest/v1/inbound_statements') && init?.method === 'POST') {
        inserted.push(JSON.parse(init.body));
        return new Response(null, { status: 201 });
      }
      if (url.includes('/rest/v1/inbound_statements')) return new Response('[]', { headers: { 'content-range': '0-0/2' } });
      return new Response('{}', { status: 404 });
    });
  });
  afterAll(() => {
    process.env = env;
  });
  const postmark = (from: string) => ({ From: from, To: 'kumar-ab3x@vault.getassetsvault.com', Subject: 'Fwd: Your account statement', TextBody: hdfcText, Attachments: [] });
  const req = (body: any, headers: Record<string, string>) => new Request('https://assetsvault.vercel.app/api/inbound-email', { method: 'POST', headers, body: JSON.stringify(body) });

  test('checks the webhook secret', async () => {
    expect((await POST(req(postmark('ravi@example.com'), { 'x-inbound-secret': 'nope' }))).status).toBe(401);
    expect((await POST(req(postmark('ravi@example.com'), {}))).status).toBe(401);
    expect(inserted).toHaveLength(0);
    expect(secretFrom(new Request('https://x/api/inbound-email?secret=s1'))).toBe('s1');
    expect(secretFrom(new Request('https://x/', { headers: { authorization: `Basic ${Buffer.from('inbound:s2').toString('base64')}` } }))).toBe('s2');
  });
  test('turned off until it is set up', async () => {
    delete process.env.INBOUND_EMAIL_SECRET;
    expect((await POST(req(postmark('ravi@example.com'), { 'x-inbound-secret': 'hook-secret-123' }))).status).toBe(503);
  });
  test('rejects senders who are not adult members', async () => {
    expect((await POST(req(postmark('stranger@evil.com'), { authorization: 'Bearer hook-secret-123' }))).status).toBe(403);
    expect(inserted).toHaveLength(0);
  });
  test('stores a forwarded HDFC statement as Needs you, masked and not auto-applied', async () => {
    const r = await POST(req(postmark('Ravi <ravi@example.com>'), { 'x-inbound-secret': 'hook-secret-123' }));
    expect(r.status).toBe(202);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ household_id: 'hh1', data: { status: 'pending_review', autoApplied: false, last4: '5678', balance: 226940.15, institution: 'HDFC Bank' } });
    expect(JSON.stringify(inserted)).not.toContain('50100012345678');
  });
  test('reads Brevo and Resend payload shapes too', () => {
    expect(normalize({ items: [{ From: { Address: 'a@b.com' }, To: [{ Address: 'x@vault.getassetsvault.com' }], Subject: 's', RawTextBody: 't' }] })).toMatchObject({ from: 'a@b.com', to: ['x@vault.getassetsvault.com'], text: 't' });
    expect(normalize({ type: 'email.received', data: { from: 'a@b.com', to: ['x@vault.getassetsvault.com'], subject: 's', text: 't' } })).toMatchObject({ from: 'a@b.com', subject: 's' });
  });
});
