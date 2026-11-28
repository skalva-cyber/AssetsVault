// Quick add (voice or one typed line) and "fill from a document".
import { BUILTIN_CATEGORIES } from '../src/core/categories';
import { guessFromDocumentText, parseAmount, parseQuickAdd } from '../src/core/smartfill';
import { demoHousehold } from './support/harness';

const cats = BUILTIN_CATEGORIES;

describe('Amounts in everyday words', () => {
  test.each([
    ['worth 3 lakh', 300000], ['₹2,50,000', 250000], ['value 2.5 crore', 25000000], ['$1.2 million', 1200000],
    ['worth fifty thousand', 50000], ['Rs. 75,000', 75000], ['5 लाख', 500000], ['40 grams worth 3 lakh', 300000],
  ])('%s', (s, n) => expect(parseAmount(s)).toBe(n));
  test('weights and carats are not money', () => expect(parseAmount('40 grams 22 carat')).toBeUndefined());
});

describe('Quick add from one sentence', () => {
  test('jewellery with weight, purity, value and owner', async () => {
    const { svc } = await demoHousehold();
    const r = parseQuickAdd('Add gold chain 40 grams 22 karat worth 3 lakh for Lakshmi', cats, svc.activeMembers);
    expect(r.categoryId).toBe('jewelry');
    expect(r.currentValue).toBe(300000);
    expect(svc.member(r.ownerId!)!.name).toBe('Lakshmi');
    expect(r.fields).toMatchObject({ weight: 40, purity: '22K', metal: 'Gold', itemType: 'Chain' });
    expect(r.title).toBe('Gold chain 40 grams 22 karat');
  });
  test('bank account by relation ("my wife")', async () => {
    const { svc } = await demoHousehold();
    const r = parseQuickAdd('SBI savings account ending 4321 with 2.5 lakh for my wife', cats, svc.activeMembers);
    expect(r.categoryId).toBe('bank');
    expect(r.fields).toMatchObject({ bank: 'SBI', last4: '4321', accountType: 'Savings' });
    expect(r.currentValue).toBe(250000);
    expect(svc.member(r.ownerId!)!.relation).toBe('Wife');
  });
  test('vehicle with registration number', () => {
    const r = parseQuickAdd('Honda City car TS09AB1234 worth 6 lakh', cats, []);
    expect(r.categoryId).toBe('vehicle');
    expect(r.fields).toMatchObject({ regNo: 'TS09AB1234', vehicleType: 'Car' });
    expect(r.currentValue).toBe(600000);
  });
  test('agricultural land with area, and an antique', () => {
    const r = parseQuickAdd('Paddy field 2.5 acres in Tenali worth 45 lakh', cats, []);
    expect(r.categoryId).toBe('agri_land');
    expect(r.fields).toMatchObject({ area: 2.5, areaUnit: 'acres' });
    expect(parseQuickAdd('Antique teak almirah from grandfather worth 2 lakh', cats, []).categoryId).toBe('antique');
  });
});

describe('Fill from a document', () => {
  test('"22 carat gold chain" is jewellery, not a diamond', () => {
    const r = parseQuickAdd('Gold chain 40 grams 22 carat worth 3 lakh for Lakshmi', cats, []);
    expect(r.categoryId).toBe('jewelry');
    expect(r.currentValue).toBe(300000);
    expect(r.fields).toMatchObject({ weight: 40, purity: '22K', metal: 'Gold' });
  });
  test('vehicle RC', () => {
    const r = guessFromDocumentText('FORM 23\nCERTIFICATE OF REGISTRATION\nRegn. No: TS 09 EK 4321\nDate of Reg: 14/02/2019\nMaker\'s Name: HONDA CITY VX\nChassis No: MA1234', cats, []);
    expect(r.categoryId).toBe('vehicle');
    expect(r.docType).toBe('RC');
    expect(r.fields.regNo).toBe('TS09EK4321');
    expect(r.issueDate).toBe('2019-02-14');
  });
  test('life insurance policy', () => {
    const r = guessFromDocumentText('LIC Policy Schedule\nPolicy No: 712345678\nSum Assured: Rs. 25,00,000\nPremium: 48,500 Yearly\nDate of Commencement: 01-04-2015\nDate of Maturity: 01-04-2040', cats, []);
    expect(r.categoryId).toBe('life_insurance');
    expect(r.fields).toMatchObject({ policyNo: '712345678', insurer: 'LIC', sumAssured: 2500000, premium: 48500, premiumFrequency: 'Yearly', startDate: '2015-04-01', maturityDate: '2040-04-01' });
  });
  test('sale deed of agricultural land, owner found by name', async () => {
    const { svc } = await demoHousehold();
    const r = guessFromDocumentText('SALE DEED\nThis deed of sale executed in favour of Ravi Kumar\nagricultural wet land Survey No: 214/2 Village: Tenali District: Guntur\nextent of 2.5 acres\nfor a sum of Rs. 45,00,000\nDocument No 1234/2015 registered on 12-06-2015 Sub-Registrar Tenali', cats, svc.activeMembers);
    expect(r.categoryId).toBe('agri_land');
    expect(r.docType).toBe('Sale deed');
    expect(r.fields).toMatchObject({ surveyNo: '214/2', village: 'Tenali', district: 'Guntur', area: 2.5, areaUnit: 'acres', regNo: '1234/2015' });
    expect(r.currentValue).toBe(4500000);
    expect(svc.member(r.ownerId!)!.name).toBe('Ravi');
  });
  test('GIA diamond report and a bank passbook', () => {
    const d = guessFromDocumentText('GIA Diamond Grading Report\nGIA Report Number 2201234567\nShape and Cutting Style: Round Brilliant\nCarat Weight: 0.90 carat\nColor Grade: F\nClarity Grade: VS1\nCut Grade: Excellent', cats, []);
    expect(d.categoryId).toBe('diamond');
    expect(d.fields).toMatchObject({ lab: 'GIA', carat: 0.9, color: 'F', clarity: 'VS1', cut: 'Excellent', shape: 'Round', certNumber: '2201234567' });
    const b = guessFromDocumentText('State Bank of India\nSAVINGS ACCOUNT PASSBOOK\nA/c No: XXXXXXX4321\nIFSC: SBIN0001234\nBranch: Kondapur\nBalance: 2,26,940.15', cats, []);
    expect(b.categoryId).toBe('bank');
    expect(b.fields).toMatchObject({ bank: 'State Bank of India', last4: '4321', ifsc: 'SBIN0001234', accountType: 'Savings' });
    expect(b.currentValue).toBe(226940.15);
  });
  test('jewellery invoice', () => {
    const r = guessFromDocumentText('Tanishq Jewellers\nTAX INVOICE\nInvoice Date: 05/11/2024\n22K Gold Necklace Net Wt: 32.5 g\nGrand Total: Rs. 2,45,600.00', cats, []);
    expect(r.categoryId).toBe('jewelry');
    expect(r.fields).toMatchObject({ weight: 32.5, purity: '22K', metal: 'Gold', itemType: 'Necklace' });
    expect(r.currentValue).toBe(245600);
  });
});
