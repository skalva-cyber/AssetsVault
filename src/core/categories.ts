import { CategoryDef, FieldDef } from './types';

// Configuration-driven categories: adding a category or field needs no code changes elsewhere.

const address: FieldDef[] = [
  { key: 'doorNo', label: 'Door / Plot No', type: 'text' },
  { key: 'street', label: 'Street', type: 'text' },
  { key: 'village', label: 'Village / Town', type: 'text' },
  { key: 'taluk', label: 'Taluk / Mandal', type: 'text' },
  { key: 'district', label: 'District', type: 'text' },
  { key: 'state', label: 'State', type: 'text' },
  { key: 'pin', label: 'PIN code', type: 'text' },
];

const propertyFields: FieldDef[] = [
  ...address,
  { key: 'surveyNo', label: 'Survey / Plot / Flat number', type: 'text' },
  { key: 'area', label: 'Area', type: 'number' },
  { key: 'areaUnit', label: 'Area unit', type: 'dropdown', options: ['acres', 'guntas', 'cents', 'sq ft', 'sq yd', 'hectares'] },
  { key: 'boundaries', label: 'Boundaries (N/S/E/W)', type: 'multiline' },
  { key: 'mapLink', label: 'Map pin / link', type: 'link' },
  { key: 'regNo', label: 'Registration number', type: 'text' },
  { key: 'regDate', label: 'Registration date', type: 'date' },
  { key: 'sro', label: 'Sub-registrar office', type: 'text' },
  { key: 'taxId', label: 'Property tax ID', type: 'text' },
];

const landDocs = [
  'Sale deed', 'Title deed', 'Patta / Khata', 'Chitta / Adangal / 7-12 extract (RTC)', 'Encumbrance certificate',
  'Mutation record', 'Land tax receipt', 'Survey sketch / FMB', 'Conversion order', 'Partition / Settlement / Gift deed',
  'Will', 'Power of attorney', 'Photo', 'Other',
];
const homeDocs = [
  'Sale deed', 'Sale agreement', 'Allotment letter', 'Occupancy / Completion certificate', 'Approved building plan',
  'Property tax receipt', 'Society share certificate', 'Electricity / Water connection', 'Home loan closure / NOC',
  'Encumbrance certificate', 'Photo', 'Other',
];
const accountDocs = ['Passbook / Statement', 'Cheque leaf', 'Account opening form', 'CML / Holding statement', 'Nomination form', 'Other'];
const loanDocs = ['Promissory note', 'Loan agreement', 'Cheque / Post-dated cheque', 'Acknowledgement', 'Repayment receipt', 'Other'];
const valuableDocs = ['Bill / Invoice', 'Hallmark certificate', 'Valuation certificate', 'Warranty card', 'Inheritance document', 'Photo', 'Other'];
const insuranceDocs = ['Policy document', 'Premium receipt', 'Nominee form', 'Other'];

const insuranceFields: FieldDef[] = [
  { key: 'insurer', label: 'Insurer', type: 'text', required: true },
  { key: 'policyNo', label: 'Policy number', type: 'text', sensitive: true },
  { key: 'insuredMemberId', label: 'Insured member', type: 'text', placeholder: 'Member name' },
  { key: 'sumAssured', label: 'Sum assured', type: 'currency' },
  { key: 'premium', label: 'Premium', type: 'currency' },
  { key: 'premiumFrequency', label: 'Premium frequency', type: 'dropdown', options: ['Monthly', 'Quarterly', 'Half-yearly', 'Yearly', 'Single'] },
  { key: 'nextPremiumDate', label: 'Next premium due', type: 'date', reminder: 'Premium due' },
  { key: 'startDate', label: 'Start date', type: 'date' },
  { key: 'maturityDate', label: 'Maturity / End date', type: 'date', reminder: 'Policy maturity' },
];

export const BUILTIN_CATEGORIES: CategoryDef[] = [
  { id: 'land', label: 'Lands', icon: '🗺️', group: 'property', fields: propertyFields, docTypes: landDocs, recommendedDocs: ['Sale deed', 'Encumbrance certificate', 'Patta / Khata'] },
  { id: 'apartment', label: 'Apartments', icon: '🏢', group: 'property', fields: propertyFields, docTypes: homeDocs, recommendedDocs: ['Sale deed', 'Property tax receipt'] },
  { id: 'house', label: 'Houses', icon: '🏠', group: 'property', fields: propertyFields, docTypes: homeDocs, recommendedDocs: ['Sale deed', 'Property tax receipt'] },
  { id: 'agri_land', label: 'Agricultural Lands', icon: '🌾', group: 'property', fields: propertyFields, docTypes: landDocs, recommendedDocs: ['Sale deed', 'Patta / Khata', 'Chitta / Adangal / 7-12 extract (RTC)'] },
  {
    id: 'demat', label: 'Stock / Demat Accounts', icon: '📈', group: 'financial', docTypes: accountDocs, recommendedDocs: ['CML / Holding statement'],
    fields: [
      { key: 'broker', label: 'Broker', type: 'text', required: true },
      { key: 'clientId', label: 'Client ID', type: 'text', sensitive: true },
      { key: 'dpId', label: 'DP ID', type: 'text', sensitive: true },
      { key: 'loginLink', label: 'Broker login link', type: 'link' },
      { key: 'holdings', label: 'Shares held (one per line: ticker, quantity)', type: 'multiline', placeholder: 'RELIANCE.NS, 50\nAAPL, 10', hint: 'Use the Yahoo Finance symbol: add .NS for NSE or .BO for BSE (e.g. TCS.NS); US shares as they are (e.g. AAPL). These show on the Stocks tab with today\'s price.' },
    ],
  },
  {
    id: 'bank', label: 'Bank Accounts', icon: '🏦', group: 'financial', docTypes: accountDocs, recommendedDocs: ['Passbook / Statement'],
    fields: [
      { key: 'bank', label: 'Bank', type: 'text', required: true },
      { key: 'branch', label: 'Branch', type: 'text' },
      { key: 'accountType', label: 'Account type', type: 'dropdown', options: ['Savings', 'Current', 'NRE', 'NRO', 'Salary', 'Joint'] },
      { key: 'last4', label: 'Account no. (last 4 digits only)', type: 'last4' },
      { key: 'ifsc', label: 'IFSC', type: 'text' },
      { key: 'netBankingLink', label: 'Net banking link', type: 'link' },
    ],
  },
  {
    id: 'loan_individual', label: 'Loans Given to Individuals', icon: '🤝', group: 'loans', docTypes: loanDocs, recommendedDocs: ['Promissory note'],
    fields: [
      { key: 'borrower', label: 'Borrower name', type: 'text', required: true },
      { key: 'address', label: 'Address', type: 'multiline' },
      { key: 'phone', label: 'Phone', type: 'phone' },
      { key: 'principal', label: 'Amount lent', type: 'currency' },
      { key: 'loanDate', label: 'Date lent', type: 'date' },
      { key: 'interestRate', label: 'Interest rate (% per year)', type: 'percent' },
      { key: 'dueDate', label: 'Due date', type: 'date', reminder: 'Loan due' },
    ],
  },
  {
    id: 'loan_company', label: 'Loans Given to Companies', icon: '🏭', group: 'loans', docTypes: loanDocs, recommendedDocs: ['Loan agreement'],
    fields: [
      { key: 'company', label: 'Company name', type: 'text', required: true },
      { key: 'contactPerson', label: 'Contact person', type: 'text' },
      { key: 'address', label: 'Address', type: 'multiline' },
      { key: 'phone', label: 'Phone', type: 'phone' },
      { key: 'principal', label: 'Amount lent', type: 'currency' },
      { key: 'terms', label: 'Terms', type: 'multiline' },
      { key: 'interestRate', label: 'Interest rate (% per year)', type: 'percent' },
      { key: 'dueDate', label: 'Due date', type: 'date', reminder: 'Loan due' },
    ],
  },
  {
    id: 'jewelry', label: 'Jewelry', icon: '💍', group: 'valuables', docTypes: valuableDocs, recommendedDocs: ['Photo', 'Bill / Invoice'],
    fields: [
      { key: 'itemType', label: 'Type', type: 'dropdown', options: ['Necklace', 'Chain', 'Bangle', 'Ring', 'Earrings', 'Coin / Bar', 'Other'] },
      { key: 'metal', label: 'Metal', type: 'dropdown', options: ['Gold', 'Silver', 'Platinum', 'Diamond', 'Other'] },
      { key: 'weight', label: 'Weight (grams)', type: 'number' },
      { key: 'purity', label: 'Purity', type: 'dropdown', options: ['24K', '22K', '18K', '14K', '925', 'Other'] },
      { key: 'shop', label: 'Shop (if purchased)', type: 'text' },
    ],
  },
  {
    id: 'diamond', label: 'Diamonds', icon: '💎', group: 'valuables',
    docTypes: ['Diamond grading certificate (GIA / IGI / HRD)', 'Bill / Invoice', 'Valuation certificate', 'Insurance', 'Inheritance document', 'Photo', 'Other'],
    recommendedDocs: ['Diamond grading certificate (GIA / IGI / HRD)', 'Bill / Invoice'],
    fields: [
      { key: 'itemType', label: 'Item', type: 'dropdown', options: ['Loose stone', 'Solitaire ring', 'Ring', 'Necklace', 'Earrings', 'Bracelet / Bangle', 'Pendant', 'Nose pin', 'Other'] },
      { key: 'carat', label: 'Total carat weight (ct)', type: 'number' },
      { key: 'stones', label: 'Number of stones', type: 'number' },
      { key: 'shape', label: 'Shape', type: 'dropdown', options: ['Round', 'Princess', 'Oval', 'Pear', 'Emerald', 'Cushion', 'Marquise', 'Heart', 'Other'] },
      { key: 'cut', label: 'Cut', type: 'dropdown', options: ['Excellent', 'Very Good', 'Good', 'Fair'] },
      { key: 'color', label: 'Colour grade', type: 'dropdown', options: ['D', 'E', 'F', 'G', 'H', 'I', 'J', 'K or lower', 'Fancy colour'] },
      { key: 'clarity', label: 'Clarity', type: 'dropdown', options: ['FL', 'IF', 'VVS1', 'VVS2', 'VS1', 'VS2', 'SI1', 'SI2', 'I1 or lower'] },
      { key: 'origin', label: 'Natural or lab-grown', type: 'dropdown', options: ['Natural', 'Lab-grown'] },
      { key: 'lab', label: 'Certified by', type: 'dropdown', options: ['GIA', 'IGI', 'HRD', 'SGL', 'Not certified', 'Other'] },
      { key: 'certNumber', label: 'Certificate number', type: 'text', sensitive: true },
      { key: 'setIn', label: 'Set in (metal)', type: 'dropdown', options: ['Gold', 'White gold', 'Platinum', 'Silver', 'Not set'] },
      { key: 'shop', label: 'Shop (if purchased)', type: 'text' },
    ],
  },
  {
    id: 'antique', label: 'Antiques', icon: '🏺', group: 'valuables',
    docTypes: ['Photo', 'Appraisal / valuation certificate', 'Provenance / ownership history', 'Antiquity registration certificate', 'Bill / Invoice', 'Insurance', 'Inheritance document', 'Other'],
    recommendedDocs: ['Photo', 'Appraisal / valuation certificate'],
    fields: [
      { key: 'itemType', label: 'Item', type: 'dropdown', options: ['Furniture', 'Painting / Artwork', 'Sculpture / Idol', 'Coins / Banknotes', 'Stamps', 'Clock', 'Silverware / Brassware', 'Ceramics / Porcelain', 'Textile / Carpet', 'Manuscript / Book', 'Jewellery (antique)', 'Other'] },
      { key: 'period', label: 'Age or period (e.g. c. 1890, Mughal era)', type: 'text' },
      { key: 'origin', label: 'Origin / maker', type: 'text' },
      { key: 'material', label: 'Material', type: 'text' },
      { key: 'condition', label: 'Condition', type: 'dropdown', options: ['Excellent', 'Good', 'Fair', 'Needs restoration'] },
      { key: 'appraisedBy', label: 'Appraised by', type: 'text' },
      { key: 'registration', label: 'Antiquity registration number (if any)', type: 'text', sensitive: true },
      { key: 'location', label: 'Kept at', type: 'text' },
    ],
  },
  {
    id: 'watch', label: 'Watches', icon: '⌚', group: 'valuables', docTypes: valuableDocs, recommendedDocs: ['Photo', 'Warranty card'],
    fields: [
      { key: 'brand', label: 'Brand', type: 'text', required: true },
      { key: 'model', label: 'Model', type: 'text' },
      { key: 'serial', label: 'Serial number', type: 'text', sensitive: true },
      { key: 'shop', label: 'Shop (if purchased)', type: 'text' },
    ],
  },
  {
    id: 'locker', label: 'Bank Lockers', icon: '🔐', group: 'valuables', docTypes: ['Locker agreement', 'Rent receipt', 'Contents list', 'Other'], recommendedDocs: ['Locker agreement'],
    fields: [
      { key: 'bank', label: 'Bank', type: 'text', required: true },
      { key: 'branch', label: 'Branch', type: 'text' },
      { key: 'address', label: 'Branch address', type: 'multiline' },
      { key: 'lockerNo', label: 'Locker number', type: 'text', sensitive: true },
      { key: 'keyHolder', label: 'Key holder', type: 'text' },
      { key: 'rent', label: 'Annual rent', type: 'currency' },
      { key: 'renewalDate', label: 'Rent renewal date', type: 'date', reminder: 'Locker rent due' },
    ],
  },
  {
    id: 'cash', label: 'Cash Balance', icon: '💵', group: 'financial', docTypes: ['Photo', 'Other'], recommendedDocs: [],
    fields: [
      { key: 'location', label: 'Location / description', type: 'text', required: true },
      { key: 'lastUpdated', label: 'Last counted on', type: 'date' },
    ],
  },
  {
    id: 'vehicle', label: 'Vehicles', icon: '🚗', group: 'other', docTypes: ['RC', 'Insurance policy', 'PUC', 'Invoice', 'Loan NOC', 'Permit', 'Photo', 'Other'], recommendedDocs: ['RC', 'Insurance policy'],
    fields: [
      { key: 'vehicleType', label: 'Type', type: 'dropdown', options: ['Car', 'Two-wheeler', 'Tractor', 'Truck', 'Other'] },
      { key: 'makeModel', label: 'Make / Model', type: 'text', required: true },
      { key: 'regNo', label: 'Registration number', type: 'text' },
      { key: 'insuranceExpiry', label: 'Insurance expiry', type: 'date', reminder: 'Vehicle insurance expiry' },
      { key: 'pucExpiry', label: 'PUC expiry', type: 'date', reminder: 'PUC expiry' },
    ],
  },
  { id: 'term_insurance', label: 'Term Insurance', icon: '🛡️', group: 'insurance', fields: insuranceFields, docTypes: insuranceDocs, recommendedDocs: ['Policy document'] },
  { id: 'accident_insurance', label: 'Accidental Insurance', icon: '🩹', group: 'insurance', fields: insuranceFields, docTypes: insuranceDocs, recommendedDocs: ['Policy document'] },
  { id: 'life_insurance', label: 'Life Insurance', icon: '☂️', group: 'insurance', fields: insuranceFields, docTypes: insuranceDocs, recommendedDocs: ['Policy document'] },
  {
    // A debt the family owes. Its outstanding amount is subtracted from net worth, and it can be linked
    // to the asset it is secured against (a home loan against a flat, a gold loan against jewellery).
    id: 'liability', label: 'Loans Taken (Debts)', icon: '🧾', group: 'liabilities', isLiabilityLike: true,
    docTypes: ['Loan sanction letter', 'Loan agreement', 'Repayment schedule', 'Loan statement', 'Loan closure / NOC', 'Other'],
    recommendedDocs: ['Loan sanction letter'],
    fields: [
      { key: 'loanType', label: 'Loan type', type: 'dropdown', options: ['Home loan', 'Vehicle loan', 'Gold loan', 'Personal loan', 'Education loan', 'Loan against property', 'Credit card', 'Other'] },
      { key: 'lender', label: 'Lender (bank / person)', type: 'text', required: true },
      { key: 'last4', label: 'Loan account no. (last 4 digits only)', type: 'last4' },
      { key: 'sanctioned', label: 'Amount borrowed', type: 'currency' },
      { key: 'interestRate', label: 'Interest rate (% per year)', type: 'percent' },
      { key: 'emi', label: 'EMI (monthly instalment)', type: 'currency' },
      { key: 'emiDate', label: 'Next EMI date', type: 'date', reminder: 'EMI due' },
      { key: 'endDate', label: 'Loan end date', type: 'date', reminder: 'Loan ends' },
    ],
  },
];

/** Groups shown together in the allocation chart. */
export const ALLOCATION_GROUPS: { id: string; label: string; groups: CategoryDef['group'][] }[] = [
  { id: 'property', label: 'Property', groups: ['property'] },
  { id: 'valuables', label: 'Gold & valuables', groups: ['valuables'] },
  { id: 'financial', label: 'Bank, stocks & cash', groups: ['financial', 'insurance'] },
  { id: 'loans', label: 'Money lent', groups: ['loans'] },
  { id: 'other', label: 'Vehicles & other', groups: ['other', 'custom'] },
];

/** Insurance sum-assured is a cover, not an asset you own; net worth uses currentValue (e.g. surrender value). */
export const INSURANCE_GROUP = 'insurance';

export const IDENTITY_DOC_TYPES: Record<string, string[]> = {
  driving_licence: ['Driving licence front', 'Driving licence back', 'Other'],
  passport: ['Passport first page', 'Passport last page', 'Other'],
  member: ['Photo', 'PAN card', 'Aadhaar card', 'Other'],
};

export const IDENTITY_RECOMMENDED: Record<string, string[]> = {
  driving_licence: ['Driving licence front', 'Driving licence back'],
  passport: ['Passport first page', 'Passport last page'],
};

export function allCategories(custom: CategoryDef[]): CategoryDef[] {
  return [...BUILTIN_CATEGORIES, ...custom];
}

export function findCategory(custom: CategoryDef[], id: string): CategoryDef | undefined {
  return allCategories(custom).find((c) => c.id === id);
}

export const CUSTOM_FIELD_TYPES = ['text', 'number', 'date', 'currency', 'phone', 'email', 'link', 'file', 'dropdown'] as const;

/** Bank accounts and loans are opened or lent, not bought, inherited or gifted: their form has no acquisition section (nominee is kept). */
export const NO_ACQUISITION = ['bank', 'loan_individual', 'loan_company', 'liability'];

/** Loans taken are debts, not things to hand over: no nominee and no acquisition section. */
export const NO_NOMINEE = ['liability'];

/** Inherited or gifted items rarely have a purchase bill: these are not counted as missing for them. */
export const BILL_DOCS = ['Bill / Invoice', 'Invoice'];

/**
 * Ready-made custom categories for the target users who track stock rather than family assets:
 * builders (flats per site), landowners (plots per layout) and jewellers (stock items).
 * `groupKey` names the field that groups units (site / layout) and `statusKey` the sold / unsold field,
 * which drive the "Site A: 12 of 40 flats unsold" summary.
 */
export interface CategoryTemplate {
  id: string;
  label: string;
  icon: string;
  audience: string;
  unit: string;
  groupKey: string;
  statusKey: string;
  fields: FieldDef[];
  docTypes: string[];
  recommendedDocs: string[];
}

const UNIT_STATUS = ['Unsold', 'Booked', 'Sold'];
export const CATEGORY_TEMPLATES: CategoryTemplate[] = [
  {
    id: 'tpl_site_flats', label: 'Construction site flats', icon: '🏗️', audience: 'Builders', unit: 'flats', groupKey: 'site', statusKey: 'status',
    fields: [
      { key: 'site', label: 'Site / project', type: 'text', required: true },
      { key: 'unitNo', label: 'Flat number', type: 'text' },
      { key: 'floor', label: 'Floor', type: 'number' },
      { key: 'area', label: 'Area (sq ft)', type: 'number' },
      { key: 'facing', label: 'Facing', type: 'dropdown', options: ['East', 'West', 'North', 'South', 'Other'] },
      { key: 'status', label: 'Status', type: 'dropdown', options: UNIT_STATUS },
      { key: 'buyer', label: 'Buyer name', type: 'text' },
      { key: 'buyerPhone', label: 'Buyer phone', type: 'phone' },
      { key: 'bookingAmount', label: 'Booking amount', type: 'currency' },
      { key: 'salePrice', label: 'Sale price', type: 'currency' },
    ],
    docTypes: ['Approved building plan', 'Allotment letter', 'Sale agreement', 'Sale deed', 'Booking receipt', 'Photo', 'Other'],
    recommendedDocs: ['Approved building plan'],
  },
  {
    id: 'tpl_layout_plots', label: 'Layout plots', icon: '📐', audience: 'Landowners', unit: 'plots', groupKey: 'layout', statusKey: 'status',
    fields: [
      { key: 'layout', label: 'Layout / venture', type: 'text', required: true },
      { key: 'unitNo', label: 'Plot number', type: 'text' },
      { key: 'surveyNo', label: 'Survey number', type: 'text' },
      { key: 'size', label: 'Size', type: 'number' },
      { key: 'sizeUnit', label: 'Size unit', type: 'dropdown', options: ['sq yd', 'sq ft', 'sq m', 'cents', 'guntas', 'acres'] },
      { key: 'facing', label: 'Facing', type: 'dropdown', options: ['East', 'West', 'North', 'South', 'Other'] },
      { key: 'status', label: 'Status', type: 'dropdown', options: UNIT_STATUS },
      { key: 'buyer', label: 'Buyer name', type: 'text' },
      { key: 'buyerPhone', label: 'Buyer phone', type: 'phone' },
      { key: 'salePrice', label: 'Sale price', type: 'currency' },
    ],
    docTypes: ['Layout approval', 'Sale deed', 'Sale agreement', 'Encumbrance certificate', 'Survey sketch / FMB', 'Photo', 'Other'],
    recommendedDocs: ['Layout approval'],
  },
  {
    id: 'tpl_jewellery_stock', label: 'Jewellery stock', icon: '🪙', audience: 'Jewellers', unit: 'items', groupKey: 'counter', statusKey: 'status',
    fields: [
      { key: 'counter', label: 'Counter / tray', type: 'text' },
      { key: 'sku', label: 'SKU / tag number', type: 'text', required: true },
      { key: 'itemType', label: 'Type', type: 'dropdown', options: ['Necklace', 'Chain', 'Bangle', 'Ring', 'Earrings', 'Coin / Bar', 'Other'] },
      { key: 'metal', label: 'Metal', type: 'dropdown', options: ['Gold', 'Silver', 'Platinum', 'Diamond', 'Other'] },
      { key: 'purity', label: 'Purity', type: 'dropdown', options: ['24K', '22K', '18K', '14K', '925', 'Other'] },
      { key: 'weight', label: 'Net weight (grams)', type: 'number' },
      { key: 'grossWeight', label: 'Gross weight (grams)', type: 'number' },
      { key: 'makingCharges', label: 'Making charges', type: 'currency' },
      { key: 'stones', label: 'Stone details', type: 'text' },
      { key: 'status', label: 'Status', type: 'dropdown', options: ['In stock', 'Reserved', 'Sold'] },
      { key: 'supplier', label: 'Supplier', type: 'text' },
    ],
    docTypes: ['Hallmark certificate', 'Purchase invoice', 'Photo', 'Other'],
    recommendedDocs: ['Photo', 'Hallmark certificate'],
  },
];

/** Statuses that count as "still to sell". */
export const OPEN_STATUSES = ['Unsold', 'In stock'];
