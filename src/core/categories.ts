import { CategoryDef, FieldDef } from './types';

// Configuration-driven categories: adding a category or field needs no code changes elsewhere.

// Fields with region: 'IN' or 'US' show only for assets in that country (or when they already hold a value);
// labelUS is the wording for US assets. See localizeCategory below.
const address: FieldDef[] = [
  { key: 'doorNo', label: 'Door / Plot No', type: 'text', labelUS: 'House / unit number' },
  { key: 'street', label: 'Street', type: 'text' },
  { key: 'village', label: 'Village / Town', type: 'text', labelUS: 'City / town' },
  { key: 'taluk', label: 'Taluk / Mandal', type: 'text', region: 'IN' },
  { key: 'district', label: 'District', type: 'text', region: 'IN' },
  { key: 'county', label: 'County', type: 'text', region: 'US' },
  { key: 'state', label: 'State', type: 'text' },
  { key: 'pin', label: 'PIN code', type: 'text', labelUS: 'ZIP code' },
];

const propertyFields: FieldDef[] = [
  ...address,
  { key: 'surveyNo', label: 'Survey / Plot / Flat number', type: 'text', region: 'IN' },
  { key: 'apn', label: 'Parcel ID / APN', type: 'text', region: 'US' },
  { key: 'area', label: 'Area', type: 'number' },
  { key: 'areaUnit', label: 'Area unit', type: 'dropdown', options: ['acres', 'guntas', 'cents', 'sq ft', 'sq yd', 'hectares'] },
  { key: 'boundaries', label: 'Boundaries (N/S/E/W)', type: 'multiline', region: 'IN' },
  { key: 'mapLink', label: 'Map pin / link', type: 'link' },
  { key: 'regNo', label: 'Registration number', type: 'text', labelUS: 'Deed recording number' },
  { key: 'regDate', label: 'Registration date', type: 'date', labelUS: 'Deed recording date' },
  { key: 'sro', label: 'Sub-registrar office', type: 'text', region: 'IN' },
  { key: 'taxId', label: 'Property tax ID', type: 'text', labelUS: 'Property tax account number' },
  { key: 'titledIn', label: 'Titled in', type: 'dropdown', options: ['Individual name(s)', 'Joint with right of survivorship', 'Revocable living trust', 'LLC'], region: 'US' },
  { key: 'trustName', label: 'Trust name (if held in a trust)', type: 'text', region: 'US' },
  { key: 'hoa', label: 'HOA details (name, dues, contact)', type: 'multiline', region: 'US' },
];

const landDocs = [
  'Sale deed', 'Title deed', 'Deed', 'Title insurance policy', 'Property tax bill', 'Patta / Khata', 'Chitta / Adangal / 7-12 extract (RTC)', 'Encumbrance certificate',
  'Mutation record', 'Land tax receipt', 'Survey sketch / FMB', 'Conversion order', 'Partition / Settlement / Gift deed',
  'Will', 'Power of attorney', 'Photo', 'Other',
];
const homeDocs = [
  'Sale deed', 'Sale agreement', 'Allotment letter', 'Occupancy / Completion certificate', 'Approved building plan',
  'Property tax receipt', 'Society share certificate', 'Electricity / Water connection', 'Home loan closure / NOC',
  'Encumbrance certificate', 'Deed', 'Title insurance policy', 'Property tax bill', 'Homeowners insurance', 'HOA documents', 'Mortgage statement', 'Photo', 'Other',
];
const accountDocs = ['Passbook / Statement', 'Cheque leaf', 'Account opening form', 'CML / Holding statement', 'Nomination form', 'Beneficiary designation form', 'Form 1099-B', 'Form 1099-DIV', 'Form 1099-INT', 'Form 5498', 'Other'];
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
  { id: 'land', label: 'Lands', icon: '🗺️', group: 'property', fields: propertyFields, docTypes: landDocs, recommendedDocs: ['Sale deed', 'Encumbrance certificate', 'Patta / Khata'], recommendedDocsUS: ['Deed', 'Title insurance policy'] },
  { id: 'apartment', label: 'Apartments', icon: '🏢', group: 'property', fields: propertyFields, docTypes: homeDocs, recommendedDocs: ['Sale deed', 'Property tax receipt'], recommendedDocsUS: ['Deed', 'Property tax bill', 'Homeowners insurance'] },
  { id: 'house', label: 'Houses', icon: '🏠', group: 'property', fields: propertyFields, docTypes: homeDocs, recommendedDocs: ['Sale deed', 'Property tax receipt'], recommendedDocsUS: ['Deed', 'Property tax bill', 'Homeowners insurance'] },
  { id: 'agri_land', label: 'Agricultural Lands', icon: '🌾', group: 'property', fields: propertyFields, docTypes: landDocs, recommendedDocs: ['Sale deed', 'Patta / Khata', 'Chitta / Adangal / 7-12 extract (RTC)'], recommendedDocsUS: ['Deed', 'Property tax bill'] },
  {
    id: 'demat', label: 'Stock / Demat Accounts', labelUS: 'Brokerage & Retirement Accounts', icon: '📈', group: 'financial', docTypes: accountDocs, recommendedDocs: ['CML / Holding statement'], recommendedDocsUS: [],
    fields: [
      { key: 'broker', label: 'Broker', type: 'text', required: true, labelUS: 'Custodian / broker' },
      { key: 'accountKind', label: 'Account type', type: 'dropdown', options: ['Individual brokerage', 'Joint brokerage', 'Traditional 401(k)', 'Roth 401(k)', 'Traditional IRA', 'Roth IRA', 'Rollover IRA', '529 education plan', 'HSA'], region: 'US' },
      { key: 'clientId', label: 'Client ID', type: 'text', sensitive: true, labelUS: 'Account number' },
      { key: 'dpId', label: 'DP ID', type: 'text', sensitive: true, region: 'IN' },
      { key: 'beneficiaries', label: 'Primary / contingent beneficiaries', type: 'multiline', region: 'US' },
      { key: 'tod', label: 'Transfer-on-death (TOD) registration', type: 'boolean', region: 'US' },
      { key: 'loginLink', label: 'Broker login link', type: 'link' },
    ],
  },
  {
    id: 'bank', label: 'Bank Accounts', icon: '🏦', group: 'financial', docTypes: accountDocs, recommendedDocs: ['Passbook / Statement'],
    fields: [
      { key: 'bank', label: 'Bank', type: 'text', required: true },
      { key: 'branch', label: 'Branch', type: 'text' },
      { key: 'accountType', label: 'Account type', type: 'dropdown', options: ['Savings', 'Current', 'Checking', 'High-yield savings', 'CD', 'Money market', 'NRE', 'NRO', 'Salary', 'Joint'] },
      { key: 'last4', label: 'Account no. (last 4 digits only)', type: 'last4' },
      { key: 'ifsc', label: 'IFSC', type: 'text', region: 'IN' },
      { key: 'routing', label: 'ABA routing number (9 digits)', type: 'text', region: 'US', check: 'aba' },
      { key: 'pod', label: 'Payable-on-death (POD) beneficiary', type: 'text', region: 'US' },
      { key: 'maturityDate', label: 'CD maturity date', type: 'date', reminder: 'CD maturity', region: 'US' },
      { key: 'netBankingLink', label: 'Net banking link', type: 'link', labelUS: 'Online banking link' },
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
    id: 'vehicle', label: 'Vehicles', icon: '🚗', group: 'other', docTypes: ['RC', 'Vehicle title', 'Registration card', 'Insurance policy', 'Auto insurance card', 'PUC', 'Invoice', 'Loan NOC', 'Permit', 'Photo', 'Other'], recommendedDocs: ['RC', 'Insurance policy'], recommendedDocsUS: ['Vehicle title', 'Auto insurance card'],
    fields: [
      { key: 'vehicleType', label: 'Type', type: 'dropdown', options: ['Car', 'Two-wheeler', 'Tractor', 'Truck', 'Other'] },
      { key: 'makeModel', label: 'Make / Model', type: 'text', required: true },
      { key: 'regNo', label: 'Registration number', type: 'text', labelUS: 'License plate' },
      { key: 'vin', label: 'VIN (17 characters)', type: 'text', region: 'US', check: 'vin' },
      { key: 'insuranceExpiry', label: 'Insurance expiry', type: 'date', reminder: 'Vehicle insurance expiry' },
      { key: 'pucExpiry', label: 'PUC expiry', type: 'date', reminder: 'PUC expiry', region: 'IN' },
      { key: 'registrationRenewal', label: 'Registration renewal date', type: 'date', reminder: 'Registration renewal', region: 'US' },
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
      { key: 'loanType', label: 'Loan type', type: 'dropdown', options: ['Home loan', 'Mortgage', 'HELOC', 'Vehicle loan', 'Auto loan', 'Gold loan', 'Personal loan', 'Education loan', 'Federal student loan', 'Private student loan', 'Loan against property', 'Credit card', 'Other'] },
      { key: 'lender', label: 'Lender (bank / person)', type: 'text', required: true },
      { key: 'last4', label: 'Loan account no. (last 4 digits only)', type: 'last4' },
      { key: 'sanctioned', label: 'Amount borrowed', type: 'currency' },
      { key: 'interestRate', label: 'Interest rate (% per year)', type: 'percent' },
      { key: 'emi', label: 'EMI (monthly instalment)', type: 'currency', labelUS: 'Monthly payment' },
      { key: 'emiDate', label: 'Next EMI date', type: 'date', reminder: 'EMI due', labelUS: 'Next payment date' },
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
  state_id: ['State ID front', 'State ID back', 'Other'],
  member: ['Photo', 'PAN card', 'Aadhaar card', 'Other'],
};

export const IDENTITY_RECOMMENDED: Record<string, string[]> = {
  driving_licence: ['Driving licence front', 'Driving licence back'],
  passport: ['Passport first page', 'Passport last page'],
  state_id: ['State ID front', 'State ID back'],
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

// ---------------------------------------------------------------- regions

/** Papers, options and wording that belong to one country. */
const IN_ONLY = new Set([
  'Patta / Khata', 'Chitta / Adangal / 7-12 extract (RTC)', 'Encumbrance certificate', 'Mutation record', 'Survey sketch / FMB', 'Conversion order',
  'Society share certificate', 'Cheque leaf', 'CML / Holding statement', 'RC', 'PUC', 'Permit',
  'Current', 'NRE', 'NRO', 'Salary', 'guntas', 'cents', 'Gold loan', 'Loan against property', 'Home loan', 'Vehicle loan', 'Education loan',
]);
const US_ONLY = new Set([
  'Deed', 'Title insurance policy', 'Property tax bill', 'Homeowners insurance', 'HOA documents', 'Mortgage statement', 'Beneficiary designation form',
  'Form 1099-B', 'Form 1099-DIV', 'Form 1099-INT', 'Form 5498', 'Vehicle title', 'Registration card', 'Auto insurance card',
  'Checking', 'High-yield savings', 'CD', 'Money market', 'Mortgage', 'HELOC', 'Auto loan', 'Federal student loan', 'Private student loan',
]);

const US_TAX_FORMS = new Set(['Form 1099-B', 'Form 1099-DIV', 'Form 1099-INT', 'Form 5498']);

/**
 * A category as a family in that country sees it: US assets get Parcel ID / APN, ZIP code, ABA routing number, VIN,
 * 401(k) / IRA account types, US papers (deed, title insurance, 1099s, vehicle title) and US wording; India keeps
 * survey numbers, IFSC, RC and PUC. Global families see the fields they saw before regions, and every option and paper except US tax forms.
 * Fields that already hold a value always stay, so nothing typed is ever hidden.
 */
export function localizeCategory(cat: CategoryDef, region: 'US' | 'IN' | 'GLOBAL', values: Record<string, unknown> = {}): CategoryDef {
  if (cat.custom) return cat;
  const us = region === 'US';
  // Global families keep every option and paper except US tax forms (checking, CDs and mortgages exist everywhere).
  const keepItem = (x: string) => (us ? !IN_ONLY.has(x) : region === 'IN' ? !US_ONLY.has(x) : !US_TAX_FORMS.has(x));
  const has = (k: string) => values[k] !== undefined && values[k] !== '' && values[k] !== null;
  const fields = cat.fields
    .filter((f) => !f.region || (us ? f.region === 'US' : f.region === 'IN') || has(f.key))
    .map((f) => ({
      ...f,
      label: us && f.labelUS ? f.labelUS : f.label,
      ...(f.options ? { options: f.options.filter((o) => keepItem(o) || values[f.key] === o) } : {}),
    }));
  return {
    ...cat,
    label: us && cat.labelUS ? cat.labelUS : cat.label,
    fields,
    docTypes: cat.docTypes.filter(keepItem),
    recommendedDocs: us ? (cat.recommendedDocsUS ?? cat.recommendedDocs.filter(keepItem)) : cat.recommendedDocs,
  };
}

/** ABA routing number: 9 digits with the standard 3-7-1 checksum. */
export function isValidAba(v: string): boolean {
  const d = String(v).replace(/\s/g, '');
  if (!/^\d{9}$/.test(d)) return false;
  const n = d.split('').map(Number);
  const sum = 3 * (n[0] + n[3] + n[6]) + 7 * (n[1] + n[4] + n[7]) + (n[2] + n[5] + n[8]);
  return sum % 10 === 0 && sum > 0;
}

/** Vehicle identification number (ISO 3779, North American check digit in position 9). */
export function isValidVin(v: string): boolean {
  const s = String(v).toUpperCase().replace(/\s/g, '');
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(s)) return false;
  const map: Record<string, number> = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
  const w = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += (/\d/.test(s[i]) ? Number(s[i]) : map[s[i]]) * w[i];
  const c = sum % 11;
  return s[8] === (c === 10 ? 'X' : String(c));
}

/** Message for a US identifier that fails its check, or undefined when it is fine (or empty). */
export function fieldProblem(f: FieldDef, v: unknown): string | undefined {
  if (v === undefined || v === null || v === '' || !f.check) return undefined;
  if (f.check === 'aba' && !isValidAba(String(v))) return 'This routing number is not valid (9 digits, bank checksum)';
  if (f.check === 'vin' && !isValidVin(String(v))) return 'This VIN is not valid (17 characters, check digit)';
  return undefined;
}
