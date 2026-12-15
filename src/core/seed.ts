// Demo data: Husband, Wife and 5 children, assets in every category, with sample documents.
import { PdfWriter } from './pdf';
import { VaultService } from './service';
import { fromBase64 } from './util';

// 8x8 gold-coloured PNG used as a sample "photo".
const SAMPLE_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGO4st6cJMQwqmFUw/DVAACXu7oQdGllFwAAAABJRU5ErkJggg==';

async function samplePdf(title: string, lines: string[]) {
  const w = await PdfWriter.create(title);
  w.heading('SAMPLE DOCUMENT - FOR DEMO ONLY', 12);
  w.heading(title, 16);
  lines.forEach((l) => w.text(l, 11));
  return w.save();
}

export interface DemoIds {
  husband: string;
  wife: string;
  children: string[];
}

/** Seeds the currently open household (the signed-in user must be the admin "husband"). */
export async function seedDemo(svc: VaultService, opts: { emailDomain?: string } = {}): Promise<DemoIds> {
  const dom = opts.emailDomain ?? 'example.com';
  const husband = svc.me!;
  const wife = await svc.addMember({ name: 'Lakshmi', relation: 'Wife', role: 'admin', email: `lakshmi@${dom}`, dob: '1980-08-21', mobile: '+91 98480 22222', pan: 'ABCPL1234K' });
  const kids = [
    await svc.addMember({ name: 'Arjun', relation: 'Son', role: 'adult', email: `arjun@${dom}`, dob: '2002-01-10' }),
    await svc.addMember({ name: 'Priya', relation: 'Daughter', role: 'adult', email: `priya@${dom}`, dob: '2005-05-18' }),
    await svc.addMember({ name: 'Kiran', relation: 'Son', role: 'minor', dob: '2010-11-02' }),
    await svc.addMember({ name: 'Meera', relation: 'Daughter', role: 'minor', email: `meera@${dom}`, dob: '2013-03-30' }),
    await svc.addMember({ name: 'Rohan', relation: 'Son', role: 'minor', dob: '2017-07-07' }),
  ];
  const H = husband.id;
  const W = wife.id;
  const doc = async (assetId: string, docType: string, title: string, lines: string[] = [], extra: Record<string, string> = {}) =>
    svc.addDocument({ parentType: 'asset', parentId: assetId, docType, title, fileName: `${title}.pdf`, mimeType: 'application/pdf', bytes: await samplePdf(title, lines), ...extra });
  const photo = (assetId: string, title: string) =>
    svc.addDocument({ parentType: 'asset', parentId: assetId, docType: 'Photo', title, fileName: `${title}.png`, mimeType: 'image/png', bytes: fromBase64(SAMPLE_PNG) });

  const land = await svc.addAsset({
    categoryId: 'agri_land', title: 'Paddy field, Tenali', owners: [{ memberId: H, percent: 100 }], currentValue: 4_500_000, acquisitionType: 'Inherited', acquiredFrom: 'Father (late Sri Venkat Rao)', acquisitionDate: '1998-04-12', nominee: 'Lakshmi',
    fields: { village: 'Kolakaluru', taluk: 'Tenali', district: 'Guntur', state: 'Andhra Pradesh', pin: '522301', surveyNo: '214/2B', area: 3.5, areaUnit: 'acres', regNo: '1234/1998', sro: 'Tenali SRO', boundaries: 'N: canal, S: road, E: Ramaiah land, W: temple land' },
  });
  await doc(land.id, 'Sale deed', 'Sale deed 1998', ['Survey 214/2B, Kolakaluru', 'Registered at Tenali SRO'], { docNumber: '1234/1998' });
  await doc(land.id, 'Patta / Khata', 'Pattadar passbook');
  await doc(land.id, 'Encumbrance certificate', 'EC 1998-2025');

  const plot = await svc.addAsset({ categoryId: 'land', title: 'Residential plot, Amaravati', owners: [{ memberId: H, percent: 50 }, { memberId: W, percent: 50 }], currentValue: 6_000_000, acquisitionType: 'Purchased', acquisitionValue: 2_500_000, acquisitionDate: '2015-02-01', nominee: 'Arjun', fields: { village: 'Thullur', district: 'Guntur', state: 'Andhra Pradesh', surveyNo: 'Plot 45', area: 267, areaUnit: 'sq yd' } });
  await doc(plot.id, 'Sale deed', 'Plot sale deed');

  const flat = await svc.addAsset({ categoryId: 'apartment', title: 'Flat 302, Green Meadows, Hyderabad', owners: [{ memberId: H, percent: 50 }, { memberId: W, percent: 50 }], currentValue: 9_500_000, acquisitionType: 'Purchased', acquisitionValue: 6_200_000, acquisitionDate: '2016-09-15', nominee: 'Priya', fields: { doorNo: '302', street: 'Road No. 5, Kondapur', village: 'Hyderabad', district: 'Rangareddy', state: 'Telangana', pin: '500084', area: 1450, areaUnit: 'sq ft', taxId: 'PTIN-1190045678' } });
  await doc(flat.id, 'Sale deed', 'Flat sale deed');
  await doc(flat.id, 'Property tax receipt', 'Property tax 2025-26');
  await doc(flat.id, 'Occupancy / Completion certificate', 'Occupancy certificate');

  await svc.addAsset({ categoryId: 'house', title: 'Ancestral house, Tenali', owners: [{ memberId: H, percent: 100 }], currentValue: 3_800_000, acquisitionType: 'Inherited', acquiredFrom: 'Father', fields: { doorNo: '12-4-56', street: 'Bose Road', village: 'Tenali', district: 'Guntur', state: 'Andhra Pradesh', pin: '522201' } });

  const sb = await svc.addAsset({ categoryId: 'bank', title: 'SBI Savings – Tenali', owners: [{ memberId: H, percent: 100 }], currentValue: 425_000, nominee: 'Lakshmi', fields: { bank: 'State Bank of India', branch: 'Tenali Main', accountType: 'Savings', last4: '00001234', ifsc: 'SBIN0000812', netBankingLink: 'https://onlinesbi.sbi' }, subItems: [{ id: 'fd1', label: 'FD 1 year', kind: 'FD', amount: 300_000, maturityDate: '2027-03-01' }] });
  await doc(sb.id, 'Passbook / Statement', 'SBI passbook first page');
  await svc.addAsset({ categoryId: 'bank', title: 'HDFC Savings – Kondapur', owners: [{ memberId: W, percent: 100 }], currentValue: 210_000, fields: { bank: 'HDFC Bank', branch: 'Kondapur', accountType: 'Savings', last4: '5678', ifsc: 'HDFC0001234' } });
  await svc.addAsset({ categoryId: 'bank', title: 'Arjun – ICICI Savings', owners: [{ memberId: kids[0].id, percent: 100 }], currentValue: 45_000, fields: { bank: 'ICICI Bank', accountType: 'Savings', last4: '9012' } });

  const demat = await svc.addAsset({ categoryId: 'demat', title: 'Zerodha demat', owners: [{ memberId: H, percent: 100 }], currentValue: 1_850_000, nominee: 'Lakshmi', fields: { broker: 'Zerodha', clientId: 'AB1234', dpId: '12081600', loginLink: 'https://kite.zerodha.com' } });
  await doc(demat.id, 'CML / Holding statement', 'CML copy');
  await svc.addAsset({ categoryId: 'demat', title: 'Groww demat', owners: [{ memberId: W, percent: 100 }], currentValue: 640_000, fields: { broker: 'Groww', clientId: 'GW99887' } });

  const loan = await svc.addAsset({ categoryId: 'loan_individual', title: 'Loan to Suresh (cousin)', owners: [{ memberId: H, percent: 100 }], fields: { borrower: 'Suresh Babu', address: 'Vijayawada', phone: '+91 90000 11111', principal: 200_000, loanDate: '2025-06-01', interestRate: 9, dueDate: '2026-12-31' }, repayments: [{ id: 'r1', date: '2025-12-01', amount: 50_000 }] });
  await doc(loan.id, 'Promissory note', 'Promissory note – Suresh');
  await svc.addAsset({ categoryId: 'loan_company', title: 'Deposit with Sri Sai Traders', owners: [{ memberId: W, percent: 100 }], fields: { company: 'Sri Sai Traders Pvt Ltd', contactPerson: 'Mr. Rao', phone: '+91 91111 22222', principal: 500_000, interestRate: 12, dueDate: '2027-05-01', terms: 'Interest paid quarterly' } });

  const neck = await svc.addAsset({ categoryId: 'jewelry', title: 'Gold necklace (wedding)', owners: [{ memberId: W, percent: 100 }], currentValue: 720_000, acquisitionType: 'Gifted', acquiredFrom: 'Parents', fields: { itemType: 'Necklace', metal: 'Gold', weight: 96, purity: '22K' } });
  await photo(neck.id, 'Necklace photo');
  await doc(neck.id, 'Valuation certificate', 'Valuation 2025');
  const bangles = await svc.addAsset({ categoryId: 'jewelry', title: 'Gold bangles (set of 4)', owners: [{ memberId: W, percent: 100 }], currentValue: 540_000, acquisitionType: 'Purchased', acquisitionValue: 300_000, fields: { itemType: 'Bangle', metal: 'Gold', weight: 72, purity: '22K', shop: 'Tanishq' } });
  const ring = await svc.addAsset({ categoryId: 'diamond', title: 'Diamond solitaire ring (anniversary)', owners: [{ memberId: W, percent: 100 }], currentValue: 450_000, acquisitionType: 'Purchased', acquisitionValue: 310_000, acquisitionDate: '2020-02-14', fields: { itemType: 'Solitaire ring', carat: 0.9, stones: 1, shape: 'Round', cut: 'Excellent', color: 'F', clarity: 'VS1', origin: 'Natural', lab: 'GIA', certNumber: '2201234567', setIn: 'Platinum', shop: 'Tanishq, Hyderabad' } });
  await doc(ring.id, 'Diamond grading certificate (GIA / IGI / HRD)', 'GIA certificate 2201234567', ['Shape: Round brilliant', 'Carat: 0.90', 'Colour: F', 'Clarity: VS1', 'Cut: Excellent']);
  await photo(ring.id, 'Solitaire ring photo');
  const painting = await svc.addAsset({ categoryId: 'antique', title: "Tanjore painting (grandfather's)", owners: [{ memberId: H, percent: 100 }], currentValue: 263_000, acquisitionType: 'Inherited', acquiredFrom: 'Grandfather', nominee: 'Arjun', fields: { itemType: 'Painting / Artwork', period: 'c. 1890', origin: 'Thanjavur, Tamil Nadu', material: 'Gold leaf and stones on wood', condition: 'Good', appraisedBy: 'Heritage Art Valuers, Chennai', location: 'Living room, Hyderabad flat' } });
  await doc(painting.id, 'Appraisal / valuation certificate', 'Valuation certificate 2025', ['Tanjore painting, c. 1890', 'Appraised value: Rs 2,63,000']);
  await photo(painting.id, 'Tanjore painting photo');
  const watch = await svc.addAsset({ categoryId: 'watch', title: 'Titan Edge (anniversary)', owners: [{ memberId: H, percent: 100 }], currentValue: 35_000, acquisitionType: 'Purchased', fields: { brand: 'Titan', model: 'Edge', serial: 'TE12345678' } });
  await photo(watch.id, 'Watch photo');
  const locker = await svc.addAsset({ categoryId: 'locker', title: 'SBI locker, Tenali', owners: [{ memberId: H, percent: 50 }, { memberId: W, percent: 50 }], currentValue: 0, linkedAssetIds: [neck.id, bangles.id], fields: { bank: 'State Bank of India', branch: 'Tenali Main', lockerNo: 'L-117', keyHolder: 'Ravi & Lakshmi', rent: 4_500, renewalDate: '2027-01-15' } });
  await doc(locker.id, 'Locker agreement', 'Locker agreement');

  await svc.addAsset({ categoryId: 'cash', title: 'Cash at home', owners: [{ memberId: H, percent: 100 }], currentValue: 85_000, fields: { location: 'Bedroom almirah', lastUpdated: '2026-11-01' } });
  const car = await svc.addAsset({ categoryId: 'vehicle', title: 'Maruti Brezza', owners: [{ memberId: H, percent: 100 }], currentValue: 780_000, fields: { vehicleType: 'Car', makeModel: 'Maruti Suzuki Brezza ZXi', regNo: 'AP 07 CK 1234', insuranceExpiry: '2027-02-10', pucExpiry: '2027-01-05' } });
  await doc(car.id, 'RC', 'RC book');
  await doc(car.id, 'Insurance policy', 'Car insurance 2026', [], { expiryDate: '2027-02-10' });
  await svc.addAsset({ categoryId: 'vehicle', title: 'Honda Activa', owners: [{ memberId: kids[0].id, percent: 100 }], currentValue: 55_000, fields: { vehicleType: 'Two-wheeler', makeModel: 'Honda Activa 6G', regNo: 'TS 09 EX 4321', pucExpiry: '2026-12-20' } });

  const term = await svc.addAsset({ categoryId: 'term_insurance', title: 'HDFC Click 2 Protect', owners: [{ memberId: H, percent: 100 }], currentValue: 0, nominee: 'Lakshmi', fields: { insurer: 'HDFC Life', policyNo: 'TP99887766', insuredMemberId: 'Ravi', sumAssured: 10_000_000, premium: 18_500, premiumFrequency: 'Yearly', nextPremiumDate: '2027-01-20', startDate: '2019-01-20', maturityDate: '2049-01-20' } });
  await doc(term.id, 'Policy document', 'Term policy bond');
  await svc.addAsset({ categoryId: 'life_insurance', title: 'LIC Jeevan Anand', owners: [{ memberId: W, percent: 100 }], currentValue: 260_000, nominee: 'Priya', fields: { insurer: 'LIC of India', policyNo: '512345678', sumAssured: 1_000_000, premium: 24_000, premiumFrequency: 'Yearly', nextPremiumDate: '2026-12-28', startDate: '2012-12-28', maturityDate: '2033-12-28' } });
  await svc.addAsset({ categoryId: 'accident_insurance', title: 'Group personal accident', owners: [{ memberId: kids[1].id, percent: 100 }], currentValue: 0, fields: { insurer: 'New India Assurance', policyNo: 'PA44556', sumAssured: 500_000, premium: 750, premiumFrequency: 'Yearly', nextPremiumDate: '2027-04-01' } });
  await svc.addAsset({ categoryId: 'bank', title: 'Sukanya Samriddhi – Meera', owners: [{ memberId: kids[3].id, percent: 100 }], currentValue: 180_000, fields: { bank: 'India Post', accountType: 'Savings', last4: '4455' } });
  await svc.addAsset({ categoryId: 'jewelry', title: 'Silver anklets (Rohan naming ceremony)', owners: [{ memberId: kids[4].id, percent: 100 }], currentValue: 12_000, acquisitionType: 'Gifted', acquiredFrom: 'Grandmother', fields: { itemType: 'Other', metal: 'Silver', weight: 120, purity: '925' } });

  const dl = await svc.saveIdentity(H, 'driving_licence', { number: 'AP0720150012345', issuedBy: 'RTO Guntur', vehicleClasses: 'LMV, MCWG', issueDate: '2015-03-01', expiryDate: '2027-05-15' });
  await svc.addDocument({ parentType: 'identity', parentId: dl.id, docType: 'Driving licence front', title: 'DL front', fileName: 'dl-front.pdf', mimeType: 'application/pdf', bytes: await samplePdf('Driving licence front', ['Sample']) });
  const pp = await svc.saveIdentity(H, 'passport', { number: 'Z1234567', issuedBy: 'Hyderabad', fileNumber: 'HY1067123456789', issueDate: '2017-06-01', expiryDate: '2027-05-31' });
  await svc.addDocument({ parentType: 'identity', parentId: pp.id, docType: 'Passport first page', title: 'Passport first page', fileName: 'passport-1.pdf', mimeType: 'application/pdf', bytes: await samplePdf('Passport first page', ['Sample']) });
  await svc.saveIdentity(W, 'passport', { number: 'Z7654321', issuedBy: 'Hyderabad', issueDate: '2018-02-10', expiryDate: '2028-02-09' });
  await svc.saveIdentity(W, 'driving_licence', { number: 'TS0920180098765', issuedBy: 'RTO Kondapur', vehicleClasses: 'LMV', expiryDate: '2026-12-30' });
  await svc.saveIdentity(kids[0].id, 'driving_licence', { number: 'TS0920210011122', issuedBy: 'RTO Kondapur', vehicleClasses: 'MCWG, LMV', expiryDate: '2041-01-09' });
  await svc.saveIdentity(kids[1].id, 'passport', { number: 'W1122334', issuedBy: 'Hyderabad', expiryDate: '2033-06-01' });

  // Easier-to-use features, already set up so the demo shows them working.
  const ALL_KINDS = ['land', 'apartment', 'house', 'agri_land', 'demat', 'bank', 'loan_individual', 'loan_company', 'jewelry', 'diamond', 'antique', 'watch', 'locker', 'cash', 'vehicle', 'term_insurance', 'accident_insurance', 'life_insurance'];
  await svc.saveSetup(ALL_KINDS.filter((k) => svc.category(k)), true);
  await svc.setHandover({
    nominees: [{ name: 'Venkat Rao', relation: 'Brother', email: `venkat@${dom}` }],
    inactiveDays: 90,
    whereKept: 'Hand-over pack on the blue pen drive in the bedroom almirah; original papers in SBI locker L-117, Tenali',
    note: 'Everything we own is listed here, with copies of the papers. Please help Lakshmi and the children.',
  });
  // Last backup 40 days ago with a monthly reminder, so the Family tab shows "Time for a backup".
  await svc.updateSettings({ backup: { everyDays: 30, lastAt: new Date(svc.now().getTime() - 40 * 86_400_000).toISOString() } });

  // Demo seeding produces many changes; send them now as one grouped email.
  await svc.flushAll();
  return { husband: H, wife: W, children: kids.map((k) => k.id) };
}

/**
 * US sample family ("Miller family"), offered only when the family's region is the United States.
 * Everything is clearly sample data: tagged "Sample data", example.com emails, made-up numbers, and
 * every sample document says "SAMPLE DOCUMENT - FOR DEMO ONLY". The signed-in user is the admin ("husband").
 */
export const SAMPLE_TAG = 'Sample data';
export async function seedMillerDemo(svc: VaultService, opts: { emailDomain?: string } = {}): Promise<DemoIds> {
  const dom = opts.emailDomain ?? 'example.com';
  const husband = svc.me!;
  const wife = await svc.addMember({ name: 'Sarah Miller', relation: 'Wife', role: 'admin', email: `sarah.miller@${dom}`, dob: '1984-06-12', mobile: '+1 317 555 0142', ssnLast4: '4417' });
  const kids = [
    await svc.addMember({ name: 'Emma Miller', relation: 'Daughter', role: 'adult', email: `emma.miller@${dom}`, dob: '2005-09-03' }),
    await svc.addMember({ name: 'Jake Miller', relation: 'Son', role: 'minor', dob: '2012-02-20' }),
  ];
  const H = husband.id;
  const W = wife.id;
  const both = [{ memberId: H, percent: 50 }, { memberId: W, percent: 50 }];
  const base = { tags: [SAMPLE_TAG], notes: 'Sample data (Miller family demo). Delete it any time.', currency: 'USD' };
  const doc = async (assetId: string, docType: string, title: string, lines: string[] = [], extra: Record<string, string> = {}) =>
    svc.addDocument({ parentType: 'asset', parentId: assetId, docType, title, fileName: `${title}.pdf`, mimeType: 'application/pdf', bytes: await samplePdf(title, ['Miller family - sample data', ...lines]), ...extra });

  const home = await svc.addAsset({
    ...base, categoryId: 'house', title: 'Single-family home, Carmel IN', owners: both, currentValue: 485_000, acquisitionType: 'Purchased', acquisitionValue: 360_000, acquisitionDate: '2018-05-30', nominee: 'Sarah Miller',
    fields: { doorNo: '1234', street: 'Maple Grove Dr (sample address)', village: 'Carmel', county: 'Hamilton County', state: 'Indiana', pin: '46032', apn: '29-00-00-000.000 (sample)', area: 2400, areaUnit: 'sq ft', taxId: 'Sample tax account 1001', titledIn: 'Revocable living trust', trustName: 'Miller Family Revocable Trust (sample)', hoa: 'Maple Grove HOA (sample), $45 a month' },
  });
  await doc(home.id, 'Title deed', 'Warranty deed 2018', ['Recorded with the County Recorder (sample)']);
  await doc(home.id, 'Property tax receipt', 'Property tax 2026');
  await svc.addAsset({ ...base, categoryId: 'liability', title: 'Mortgage – 30-year fixed', owners: both, currentValue: 268_000, linkedAssetIds: [home.id], fields: { loanType: 'Mortgage', lender: 'Chase', last4: '7720', sanctioned: 320_000, interestRate: 4.1, emi: 1_890, emiDate: '2027-01-01', endDate: '2048-06-01' } });

  const checking = await svc.addAsset({ ...base, categoryId: 'bank', title: 'Chase Total Checking', owners: both, currentValue: 12_480, nominee: 'Sarah Miller', fields: { bank: 'Chase', branch: 'Carmel, IN', accountType: 'Checking', last4: '4092', routing: '021000021', pod: 'Sarah Miller', netBankingLink: 'https://www.chase.com' } });
  await doc(checking.id, 'Passbook / Statement', 'Chase statement Nov 2026');
  await svc.addAsset({ ...base, categoryId: 'bank', title: 'High-yield savings (Capital One 360)', owners: both, currentValue: 35_000, fields: { bank: 'Capital One', accountType: 'High-yield savings', last4: '7781' } });
  await svc.addAsset({ ...base, categoryId: 'demat', title: '401(k) – Fidelity', owners: [{ memberId: H, percent: 100 }], currentValue: 214_500, nominee: 'Sarah Miller', fields: { broker: 'Fidelity', accountKind: 'Traditional 401(k)', beneficiaries: 'Primary: Sarah Miller 100%. Contingent: Emma and Jake Miller 50% each.', clientId: 'Z12345678', loginLink: 'https://www.fidelity.com' } });
  await svc.addAsset({ ...base, categoryId: 'demat', title: 'Roth IRA – Vanguard', owners: [{ memberId: W, percent: 100 }], currentValue: 68_200, nominee: husband.name, fields: { broker: 'Vanguard', accountKind: 'Roth IRA', beneficiaries: `Primary: ${husband.name} 100%`, clientId: '87654321' } });
  await svc.addAsset({ ...base, categoryId: 'demat', title: '529 college savings – Emma & Jake', owners: both, currentValue: 41_300, fields: { broker: 'Charles Schwab', accountKind: '529 education plan', clientId: '24681357' } });
  const term = await svc.addAsset({ ...base, categoryId: 'term_insurance', title: '20-year level term life', owners: [{ memberId: H, percent: 100 }], currentValue: 0, nominee: 'Sarah Miller', fields: { insurer: 'Sample Life Insurance Co.', policyNo: 'TL-00098765', insuredMemberId: husband.name, sumAssured: 1_000_000, premium: 620, premiumFrequency: 'Yearly', nextPremiumDate: '2027-03-15', startDate: '2018-03-15', maturityDate: '2038-03-15' } });
  await doc(term.id, 'Policy document', 'Term life policy');
  await svc.addAsset({ ...base, categoryId: 'vehicle', title: 'Honda CR-V', owners: [{ memberId: W, percent: 100 }], currentValue: 24_000, fields: { vehicleType: 'Car', makeModel: 'Honda CR-V EX', regNo: 'SAMPLE1 (Indiana)', vin: '1HGCM82633A004352', insuranceExpiry: '2027-04-30', registrationRenewal: '2027-06-30' } });
  await svc.addAsset({ ...base, categoryId: 'jewelry', title: 'Engagement ring', owners: [{ memberId: W, percent: 100 }], currentValue: 6_500, acquisitionType: 'Gifted', acquiredFrom: husband.name, fields: { itemType: 'Ring', metal: 'Platinum' } });
  await svc.addAsset({ ...base, categoryId: 'cash', title: 'Emergency cash at home', owners: [{ memberId: H, percent: 100 }], currentValue: 1_500, fields: { location: 'Home safe' } });

  const dl = await svc.saveIdentity(H, 'driving_licence', { number: 'S000-0000-0000', issuedBy: 'IN', vehicleClasses: 'Class C', issueDate: '2021-07-01', expiryDate: '2027-07-01' });
  await svc.addDocument({ parentType: 'identity', parentId: dl.id, docType: 'Driving licence front', title: "Driver's license front", fileName: 'dl-front.pdf', mimeType: 'application/pdf', bytes: await samplePdf("Driver's license front", ['Sample']) });
  await svc.saveIdentity(H, 'passport', { number: '000000000', issuedBy: 'U.S. Department of State', issueDate: '2019-04-10', expiryDate: '2029-04-09' });
  await svc.saveIdentity(W, 'state_id', { number: 'ID-0000-1111', issuedBy: 'IN', issueDate: '2022-01-15', expiryDate: '2028-01-15' });
  await svc.saveIdentity(kids[0].id, 'driving_licence', { number: 'S000-2222-3333', issuedBy: 'IN', vehicleClasses: 'Class C', expiryDate: '2029-09-03' });

  await svc.saveSetup(['house', 'liability', 'bank', 'demat', 'term_insurance', 'vehicle', 'jewelry', 'cash'].filter((k) => svc.category(k)), true);
  await svc.flushAll();
  return { husband: H, wife: W, children: kids.map((k) => k.id) };
}
