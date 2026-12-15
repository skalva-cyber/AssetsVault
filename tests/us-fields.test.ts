// Phase 3: fields, options and papers follow the asset's country (US / India / Global).
import { BUILTIN_CATEGORIES, isValidAba, isValidVin, localizeCategory } from '../src/core/categories';
import { seedMillerDemo } from '../src/core/seed';
import { demoHousehold, device, makeCloud, signIn } from './support/harness';

const cat = (id: string) => BUILTIN_CATEGORIES.find((c) => c.id === id)!;
const keys = (c: { fields: { key: string }[] }) => c.fields.map((f) => f.key);
const label = (c: { fields: { key: string; label: string }[] }, k: string) => c.fields.find((f) => f.key === k)?.label;

async function usHousehold() {
  const cloud = makeCloud();
  const svc = device(cloud);
  await signIn(cloud, svc, 'mike@example.com');
  await svc.createHousehold({ name: 'Miller family', region: 'US', regionSource: 'timezone', admin: { name: 'Mike Miller', relation: 'Husband', role: 'admin', email: 'mike@example.com' } });
  return svc;
}

describe('ABA routing number and VIN checks', () => {
  test('routing numbers pass only with the 3-7-1 checksum', () => {
    expect(isValidAba('021000021')).toBe(true);
    expect(isValidAba('011000015')).toBe(true);
    expect(isValidAba('021000022')).toBe(false);
    expect(isValidAba('12345678')).toBe(false);
    expect(isValidAba('000000000')).toBe(false);
    expect(isValidAba('02100002A')).toBe(false);
  });
  test('VINs pass only with 17 characters (no I, O, Q) and the right check digit', () => {
    expect(isValidVin('1HGCM82633A004352')).toBe(true);
    expect(isValidVin('1hgcm82633a004352')).toBe(true);
    expect(isValidVin('1M8GDM9AXKP042788')).toBe(true); // check digit X
    expect(isValidVin('1HGCM82643A004352')).toBe(false);
    expect(isValidVin('1HGCM82633A00435')).toBe(false);
    expect(isValidVin('1HGCM8263OA004352')).toBe(false);
  });
});

describe('a category as each country sees it', () => {
  test('US houses get APN, county, ZIP code, HOA and trust; not survey no. or sub-registrar', () => {
    const us = localizeCategory(cat('house'), 'US');
    expect(keys(us)).toEqual(expect.arrayContaining(['apn', 'county', 'hoa', 'titledIn', 'trustName']));
    expect(keys(us)).not.toEqual(expect.arrayContaining(['surveyNo']));
    expect(keys(us)).not.toContain('sro');
    expect(keys(us)).not.toContain('taluk');
    expect(label(us, 'pin')).toBe('ZIP code');
    expect(us.recommendedDocs).toEqual(['Deed', 'Property tax bill', 'Homeowners insurance']);
    expect(us.docTypes).toContain('Title insurance policy');
    expect(us.docTypes).not.toContain('Encumbrance certificate');
  });
  test('India keeps everything it had and sees no US-only fields or papers', () => {
    const india = localizeCategory(cat('land'), 'IN');
    expect(keys(india)).toEqual(expect.arrayContaining(['surveyNo', 'sro', 'taluk', 'district']));
    expect(keys(india)).not.toContain('apn');
    expect(label(india, 'pin')).toBe('PIN code');
    expect(india.recommendedDocs).toEqual(cat('land').recommendedDocs);
    expect(india.docTypes).not.toContain('Deed');
    const bank = localizeCategory(cat('bank'), 'IN');
    expect(keys(bank)).toContain('ifsc');
    expect(keys(bank)).not.toContain('routing');
    expect(bank.fields.find((f) => f.key === 'accountType')!.options).toEqual(['Savings', 'Current', 'NRE', 'NRO', 'Salary', 'Joint']);
  });
  test('US banks, brokerage, vehicles and loans', () => {
    const bank = localizeCategory(cat('bank'), 'US');
    expect(keys(bank)).toEqual(expect.arrayContaining(['routing', 'pod']));
    expect(keys(bank)).not.toContain('ifsc');
    expect(bank.fields.find((f) => f.key === 'accountType')!.options).toEqual(['Savings', 'Checking', 'High-yield savings', 'CD', 'Money market', 'Joint']);
    const demat = localizeCategory(cat('demat'), 'US');
    expect(demat.label).toBe('Brokerage & Retirement Accounts');
    expect(demat.fields.find((f) => f.key === 'accountKind')!.options).toEqual(expect.arrayContaining(['Traditional 401(k)', 'Roth IRA', '529 education plan', 'HSA']));
    expect(keys(demat)).not.toContain('dpId');
    expect(demat.docTypes).toEqual(expect.arrayContaining(['Form 1099-B', 'Form 1099-DIV', 'Form 5498', 'Beneficiary designation form']));
    expect(demat.recommendedDocs).toEqual([]);
    const car = localizeCategory(cat('vehicle'), 'US');
    expect(keys(car)).toEqual(expect.arrayContaining(['vin', 'registrationRenewal']));
    expect(keys(car)).not.toContain('pucExpiry');
    expect(label(car, 'regNo')).toBe('License plate');
    expect(car.recommendedDocs).toEqual(['Vehicle title', 'Auto insurance card']);
    const debt = localizeCategory(cat('liability'), 'US');
    expect(debt.fields.find((f) => f.key === 'loanType')!.options).toEqual(expect.arrayContaining(['Mortgage', 'HELOC', 'Auto loan', 'Federal student loan', 'Private student loan', 'Credit card']));
    expect(debt.fields.find((f) => f.key === 'loanType')!.options).not.toContain('Gold loan');
    expect(label(debt, 'emi')).toBe('Monthly payment');
  });
  test('Global families see the fields they saw before regions, and every option but US tax forms', () => {
    const g = localizeCategory(cat('house'), 'GLOBAL');
    expect(localizeCategory(cat('bank'), 'GLOBAL').fields.find((f) => f.key === 'accountType')!.options).toContain('Checking');
    expect(localizeCategory(cat('demat'), 'GLOBAL').docTypes).not.toContain('Form 1099-B');
    expect(keys(g)).toEqual(keys(cat('house')).filter((k) => !cat('house').fields.find((f) => f.key === k)!.region || cat('house').fields.find((f) => f.key === k)!.region === 'IN'));
    expect(g.recommendedDocs).toEqual(cat('house').recommendedDocs);
  });
  test('a field that already holds a value is never hidden', () => {
    const us = localizeCategory(cat('land'), 'US', { surveyNo: '123/4A' });
    expect(keys(us)).toContain('surveyNo');
    const india = localizeCategory(cat('vehicle'), 'IN', { vin: '1HGCM82633A004352' });
    expect(keys(india)).toContain('vin');
    const opt = localizeCategory(cat('bank'), 'US', { accountType: 'NRE' });
    expect(opt.fields.find((f) => f.key === 'accountType')!.options).toContain('NRE');
  });
});

describe('the vault picks fields by asset country', () => {
  test('in a US family, USD assets get US fields and INR assets get Indian fields', async () => {
    const svc = await usHousehold();
    expect(keys(svc.categoryFor({ categoryId: 'land', currency: 'USD' })!)).toContain('apn');
    const inr = svc.categoryFor({ categoryId: 'land', currency: 'INR' })!;
    expect(keys(inr)).toContain('surveyNo');
    expect(keys(inr)).not.toContain('apn');
    expect(svc.localCategories.find((c) => c.id === 'demat')!.label).toBe('Brokerage & Retirement Accounts');
  });
  test('in an Indian family, a US house (USD or country US) gets US fields', async () => {
    const { svc } = await demoHousehold();
    expect(keys(svc.categoryFor({ categoryId: 'house', currency: 'INR' })!)).toContain('surveyNo');
    expect(keys(svc.categoryFor({ categoryId: 'house', currency: 'USD' })!)).toContain('apn');
    expect(svc.localCategories.find((c) => c.id === 'demat')!.label).toBe('Stock / Demat Accounts');
  });
  test('a wrong routing number or VIN is refused with a clear message; good ones are tidied', async () => {
    const svc = await usHousehold();
    const me = svc.me!.id;
    await expect(svc.addAsset({ categoryId: 'bank', title: 'Checking', owners: [{ memberId: me, percent: 100 }], currency: 'USD', currentValue: 100, fields: { bank: 'Chase', routing: '021000022' } })).rejects.toThrow('This routing number is not valid');
    await expect(svc.addAsset({ categoryId: 'vehicle', title: 'Car', owners: [{ memberId: me, percent: 100 }], currency: 'USD', currentValue: 100, fields: { makeModel: 'Honda', vin: '1HGCM82643A004352' } })).rejects.toThrow('This VIN is not valid');
    const car = await svc.addAsset({ categoryId: 'vehicle', title: 'Car', owners: [{ memberId: me, percent: 100 }], currency: 'USD', currentValue: 100, fields: { makeModel: 'Honda', vin: '1hgcm 82633a004352' } });
    expect(car.fields.vin).toBe('1HGCM82633A004352');
  });
  test('missing papers for a US home are the US ones; the Miller sample is complete and valid', async () => {
    const svc = await usHousehold();
    await seedMillerDemo(svc);
    const home = svc.liveAssets().find((a) => a.categoryId === 'house')!;
    expect(home.fields.apn).toBeTruthy();
    expect(home.fields.titledIn).toBe('Revocable living trust');
    expect(svc.missingDocs(home).every((d) => ['Deed', 'Property tax bill', 'Homeowners insurance'].includes(d))).toBe(true);
    const car = svc.liveAssets().find((a) => a.categoryId === 'vehicle')!;
    expect(isValidVin(String(car.fields.vin))).toBe(true);
    expect(svc.missingDocs(car)).toEqual(expect.arrayContaining(['Vehicle title']));
    expect(svc.missingDocs(car)).not.toContain('RC');
    const k401 = svc.liveAssets().find((a) => a.fields.accountKind === 'Traditional 401(k)')!;
    expect(svc.categoryFor(k401)!.label).toBe('Brokerage & Retirement Accounts');
    expect(svc.missingDocs(k401)).toEqual([]);
  });
});
