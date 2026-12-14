// Region support: United States, India and Global families (dates, numbers, detection, SSN last 4, state ID,
// Miller sample family, country filter).
import { countryFrom } from '../api/geo';
import { assetCountry, cleanSsnLast4, detectRegion, maskSsn, regionFromCountry, regionFromDevice, setRegionOverride } from '../src/core/region';
import { seedMillerDemo, SAMPLE_TAG } from '../src/core/seed';
import { regionSettings } from '../src/core/service';
import { dateInputFormat, formatDate, formatDateTime, formatMoney, parseDate } from '../src/core/util';
import { demoHousehold, device, makeCloud, signIn } from './support/harness';

afterEach(() => setRegionOverride(undefined));

async function usHousehold(cloud = makeCloud()) {
  const svc = device(cloud);
  await signIn(cloud, svc, 'mike@example.com');
  await svc.createHousehold({ name: 'Miller family', region: 'US', regionSource: 'timezone', admin: { name: 'Mike Miller', relation: 'Husband', role: 'admin', email: 'mike@example.com' } });
  return { cloud, svc };
}

describe('detection on first sign-in', () => {
  test('a US time zone means United States, an Indian one India', () => {
    expect(detectRegion({ timeZone: 'America/Los_Angeles', languages: ['en-IN'] })).toEqual({ region: 'US', source: 'timezone' });
    expect(detectRegion({ timeZone: 'America/Indiana/Indianapolis' }).region).toBe('US');
    expect(detectRegion({ timeZone: 'Pacific/Honolulu' }).region).toBe('US');
    expect(detectRegion({ timeZone: 'Asia/Kolkata', languages: ['en-US'], country: 'US' })).toEqual({ region: 'IN', source: 'timezone' });
    expect(detectRegion({ timeZone: 'Asia/Calcutta' }).region).toBe('IN');
  });
  test('time zone wins over the server country (VPNs and travel)', () => {
    expect(detectRegion({ timeZone: 'America/Chicago', country: 'IN' }).region).toBe('US');
  });
  test('no clear time zone: an Indian language, then the server country, then en-US', () => {
    expect(detectRegion({ timeZone: 'UTC', languages: ['te'] })).toEqual({ region: 'IN', source: 'language' });
    expect(detectRegion({ timeZone: 'UTC', languages: ['en-IN'], country: 'US' })).toEqual({ region: 'IN', source: 'language' });
    expect(detectRegion({ timeZone: 'UTC', languages: ['en-US'], country: 'IN' })).toEqual({ region: 'IN', source: 'country' });
    expect(detectRegion({ timeZone: 'UTC', languages: ['en-US'], country: 'GB' })).toEqual({ region: 'GLOBAL', source: 'country' });
    expect(detectRegion({ timeZone: 'UTC', languages: ['en-US'], country: null })).toEqual({ region: 'US', source: 'language' });
    expect(detectRegion({ timeZone: 'Europe/London', languages: ['en-GB'] })).toEqual({ region: 'GLOBAL', source: 'default' });
    expect(detectRegion({})).toEqual({ region: 'GLOBAL', source: 'default' });
  });
  test('device signals and server country on their own', () => {
    expect(regionFromDevice({ timeZone: 'Asia/Dubai', languages: ['hi'] })).toEqual({ region: 'IN', strong: false });
    expect(regionFromDevice({ timeZone: 'Europe/Paris', languages: ['fr-FR'] })).toBeUndefined();
    expect(regionFromCountry('us')).toBe('US');
    expect(regionFromCountry('PR')).toBe('US');
    expect(regionFromCountry('IN')).toBe('IN');
    expect(regionFromCountry('DE')).toBe('GLOBAL');
    expect(regionFromCountry('')).toBeUndefined();
    expect(regionFromCountry('xyz')).toBeUndefined();
  });
  test('the /api/geo function returns only a 2-letter country', () => {
    expect(countryFrom(new Headers({ 'x-vercel-ip-country': 'US' }))).toBe('US');
    expect(countryFrom(new Headers({ 'x-vercel-ip-country': 'in' }))).toBe('IN');
    expect(countryFrom(new Headers({ 'x-vercel-ip-country': '<script>' }))).toBeNull();
    expect(countryFrom(new Headers())).toBeNull();
  });
});

describe('region profile', () => {
  test('a new US vault counts in dollars, with exchange rates re-based', async () => {
    const { svc } = await usHousehold();
    const s = svc.household!.settings;
    expect(svc.region).toBe('US');
    expect(s.baseCurrency).toBe('USD');
    expect(s.regionSource).toBe('timezone');
    expect(s.fxRates.USD).toBe(1);
    expect(s.fxRates.INR).toBeCloseTo(1 / 84, 6);
  });
  test('US: MM-DD-YYYY dates, 3-digit grouping (also for rupees), New York time in emails', async () => {
    await usHousehold();
    expect(formatDate('2026-12-31')).toBe('12-31-2026');
    expect(dateInputFormat()).toBe('MM-DD-YYYY');
    expect(parseDate('12-31-2026')).toBe('2026-12-31');
    expect(parseDate('31-12-2026')).toBeUndefined();
    expect(parseDate('2026-12-31')).toBe('2026-12-31');
    expect(formatMoney(1250000)).toBe('$1,250,000');
    expect(formatMoney(1250000, 'INR')).toBe('₹1,250,000');
    expect(formatDateTime('2026-12-14T20:30:00Z')).toBe('12-14-2026 15:30 EST');
  });
  test('India stays exactly as before: DD-MM-YYYY, lakh grouping, IST', async () => {
    await demoHousehold();
    expect(formatDate('2026-12-31')).toBe('31-12-2026');
    expect(parseDate('31-12-2026')).toBe('2026-12-31');
    expect(formatMoney(1250000)).toBe('₹12,50,000');
    expect(formatDateTime('2026-12-14T20:30:00Z')).toBe('15-12-2026 02:00 IST');
  });
  test('vaults made before regions: rupee families are India', async () => {
    const { svc } = await demoHousehold();
    const old = { ...svc.household!.settings };
    delete old.region;
    expect(regionSettings(old, 'IN', 'default').baseCurrency).toBe('INR');
    svc.household = { ...svc.household!, settings: old };
    expect(svc.region).toBe('IN');
  });
  test('admin switches the region: currency follows, values are kept', async () => {
    const { svc } = await demoHousehold();
    const before = svc.netWorth();
    await svc.setRegion('US');
    expect(svc.region).toBe('US');
    expect(svc.household!.settings.baseCurrency).toBe('USD');
    expect(svc.household!.settings.regionSource).toBe('manual');
    expect(svc.netWorth()).toBeCloseTo(before / 84, 0);
    expect(formatDate('2026-01-02')).toBe('01-02-2026');
    await svc.setRegion('IN');
    expect(svc.household!.settings.baseCurrency).toBe('INR');
    expect(svc.netWorth()).toBeCloseTo(before, -1);
    await svc.setRegion('GLOBAL', { keepCurrency: true });
    expect(svc.household!.settings.baseCurrency).toBe('INR');
    expect(formatDate('2026-01-02')).toBe('2026-01-02');
    expect(formatDateTime('2026-12-14T20:30:00Z')).toBe('2026-12-14 20:30 UTC');
  });
  test('only admins change the family region', async () => {
    const { cloud, svc } = await demoHousehold();
    const arjun = device(cloud);
    await signIn(cloud, arjun, 'arjun@example.com');
    await arjun.openHousehold(svc.household!.id, { key: svc.exportDataKey() });
    await expect(arjun.setRegion('US')).rejects.toThrow(/admin/i);
  });
  test("a member's device override changes only how dates and numbers look", async () => {
    const { svc } = await demoHousehold();
    setRegionOverride('US');
    expect(formatDate('2026-12-31')).toBe('12-31-2026');
    expect(formatMoney(1250000)).toBe('₹1,250,000');
    // Family emails keep the family's own region.
    expect(formatDateTime('2026-12-14T20:30:00Z')).toBe('15-12-2026 02:00 IST');
    expect(svc.household!.settings.baseCurrency).toBe('INR');
    setRegionOverride(undefined);
    expect(formatDate('2026-12-31')).toBe('31-12-2026');
  });
});

describe('US identity: SSN last 4 only, state ID', () => {
  test('SSN last 4 is validated and a full SSN is refused', () => {
    expect(cleanSsnLast4('1234')).toBe('1234');
    expect(cleanSsnLast4(' 1234 ')).toBe('1234');
    expect(cleanSsnLast4('***-**-1234')).toBe('1234');
    expect(cleanSsnLast4('')).toBeUndefined();
    expect(() => cleanSsnLast4('123-45-6789')).toThrow(/only the last 4/);
    expect(() => cleanSsnLast4('123456789')).toThrow(/never stores a full/);
    expect(() => cleanSsnLast4('12345')).toThrow(/only the last 4/);
    expect(() => cleanSsnLast4('123')).toThrow(/exactly 4/);
    expect(() => cleanSsnLast4('12a4')).toThrow();
    expect(maskSsn('1234')).toBe('•••-••-1234');
  });
  test('members keep only the last 4; a full SSN never reaches the database', async () => {
    const { svc } = await usHousehold();
    await expect(svc.addMember({ name: 'Sarah', relation: 'Wife', role: 'adult', email: 'sarah@example.com', ssnLast4: '123-45-6789' })).rejects.toThrow(/last 4/);
    await expect(svc.updateMember(svc.me!.id, { ssnLast4: '123456789' })).rejects.toThrow(/last 4/);
    const sarah = await svc.addMember({ name: 'Sarah', relation: 'Wife', role: 'adult', email: 'sarah@example.com', ssnLast4: '4417' });
    expect(sarah.ssnLast4).toBe('4417');
    await svc.updateMember(svc.me!.id, { ssnLast4: '***-**-2231' });
    expect(svc.me!.ssnLast4).toBe('2231');
    const rows = await svc.backend.list<any>('members', svc.household!.id);
    expect(rows.map((m) => m.ssnLast4 ?? null).sort()).toEqual(['2231', '4417']);
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain('123-45');
    expect(stored).not.toContain('"123456789"');
    // The change log masks it like PAN and Aadhaar.
    const log = svc.activity.find((a) => a.entityType === 'member' && a.changes.some((c) => c.field === 'SSN (last 4)'))!;
    expect(log.changes.find((c) => c.field === 'SSN (last 4)')!.to).not.toContain('2231');
    await svc.updateMember(svc.me!.id, { ssnLast4: '' });
    expect(svc.me!.ssnLast4).toBeUndefined();
  });
  test('state ID: number, issuing state, expiry reminders, copies', async () => {
    const { svc } = await usHousehold();
    const rec = await svc.saveIdentity(svc.me!.id, 'state_id', { number: 'D123-4567-8901', issuedBy: 'CA', expiryDate: '2027-03-01' });
    expect(rec.kind).toBe('state_id');
    expect(svc.missingIdentityDocs(rec)).toEqual(['State ID front', 'State ID back']);
    expect(svc.reminders(180).some((r) => r.label === 'State ID expiry')).toBe(true);
    expect(svc.documentChecklist().some((r) => /State ID/.test(r.title))).toBe(true);
  });
});

describe('Miller family US sample', () => {
  test('USD assets, all tagged as sample data, with SSN last 4 and a state ID', async () => {
    const { svc } = await usHousehold();
    await seedMillerDemo(svc);
    const live = svc.liveAssets();
    expect(live.length).toBe(11);
    expect(live.every((a) => a.tags.includes(SAMPLE_TAG) && a.currency === 'USD')).toBe(true);
    const titles = live.map((a) => a.title).join(' | ');
    for (const t of ['401(k)', 'Roth IRA', '529', 'High-yield savings', 'Mortgage', '20-year level term', 'Single-family home']) expect(titles).toContain(t);
    expect(svc.members.find((m) => m.name === 'Sarah Miller')!.ssnLast4).toBe('4417');
    expect(svc.identities.some((i) => i.kind === 'state_id')).toBe(true);
    // Net worth = owned - mortgage.
    expect(svc.netWorth()).toBe(485_000 - 268_000 + 12_480 + 35_000 + 214_500 + 68_200 + 41_300 + 24_000 + 6_500 + 1_500);
    expect(svc.members.every((m) => !m.email || m.email.endsWith('@example.com'))).toBe(true);
  });
});

describe('assets in more than one country', () => {
  test('country follows the asset currency (or an explicit country field)', () => {
    expect(assetCountry({ currency: 'USD' })).toBe('US');
    expect(assetCountry({ currency: 'INR' })).toBe('IN');
    expect(assetCountry({ currency: 'EUR' })).toBe('OTHER');
    expect(assetCountry({ currency: 'USD', fields: { country: 'India' } })).toBe('IN');
  });
  test('an Indian family in the US sees each country in its own currency and can filter by country', async () => {
    const { svc } = await demoHousehold();
    expect(svc.hasMixedCountries()).toBe(false);
    await svc.setRegion('US', { keepCurrency: true });
    const me = svc.me!.id;
    await svc.addAsset({ categoryId: 'bank', title: 'Chase checking', owners: [{ memberId: me, percent: 100 }], currentValue: 10_000, currency: 'USD', fields: { bank: 'Chase', last4: '4092' } });
    await svc.addAsset({ categoryId: 'demat', title: 'Fidelity 401(k)', owners: [{ memberId: me, percent: 100 }], currentValue: 50_000, currency: 'USD', fields: { broker: 'Fidelity' } });
    expect(svc.hasMixedCountries()).toBe(true);
    const rows = svc.countryTotals();
    expect(rows.find((r) => r.country === 'US')).toEqual({ country: 'US', count: 2, total: 60_000, currency: 'USD' });
    const india = rows.find((r) => r.country === 'IN')!;
    expect(india.currency).toBe('INR');
    expect(india.total + 60_000 * 84).toBe(Math.round(svc.netWorth()));
    expect(svc.search('', { country: 'US' }).assets.map((a) => a.title).sort()).toEqual(['Chase checking', 'Fidelity 401(k)']);
    expect(svc.search('', { country: 'IN' }).assets.length).toBe(india.count);
  });
});
