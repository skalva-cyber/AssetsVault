// Smart fill: turn a sentence ("Add gold chain 40 grams worth 3 lakh for Lakshmi") or the text read from a
// document (an RC, a policy, a sale deed, a passbook...) into a pre-filled asset form. Pure functions, no UI.
import type { CategoryDef, Member } from './types';

export interface SmartFill {
  categoryId?: string;
  title?: string;
  currentValue?: number;
  ownerId?: string;
  fields: Record<string, string | number>;
  /** For documents: the document type to save the source file under, and what was read from it. */
  docType?: string;
  docNumber?: string;
  issueDate?: string;
  expiryDate?: string;
  /** Short list of what was understood, shown to the user before saving. */
  found: string[];
  /** Who understood it: the built-in rules, Claude or GitHub Models (through the server), or the on-device AI model. */
  readBy?: 'rules' | 'claude' | 'github' | 'device';
}

const NUM_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, twenty: 20, twentyfive: 25, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  half: 0.5, 'one and a half': 1.5, 'two and a half': 2.5, dedh: 1.5, dhai: 2.5, ek: 1, do: 2, teen: 3, char: 4, panch: 5, das: 10, bees: 20, pachas: 50,
};
const SCALE: [RegExp, number][] = [
  [/^(?:crore|crores|cr|करोड़)$/i, 1e7],
  [/^(?:lakh|lakhs|lac|lacs|लाख)$/i, 1e5],
  [/^(?:million|mn|millions)$/i, 1e6],
  [/^(?:billion|bn)$/i, 1e9],
  [/^(?:thousand|thousands|k|हज़ार|हजार|mil)$/i, 1e3],
];

/** Reads the first money amount in a sentence: "3 lakh", "₹2,50,000", "2.5 crore", "$1.2 million", "fifty thousand". */
export function parseAmount(text: string): number | undefined {
  const t = text.toLowerCase().replace(/(\d),(?=\d)/g, '$1');
  const re = /(?:₹|rs\.?|inr|\$|usd|€|eur|£|gbp|aed)?\s*(\d+(?:\.\d+)?|[a-z]+(?: and a half)?)\s*(crores?|cr|lakhs?|lacs?|millions?|mn|billion|bn|thousands?|k|करोड़|लाख|हज़ार|हजार|mil)?(?![a-z])/gi;
  let best: number | undefined;
  for (const m of t.matchAll(re)) {
    const raw = m[1];
    let n = /^\d/.test(raw) ? Number(raw) : NUM_WORDS[raw];
    if (n == null || Number.isNaN(n)) continue;
    const unit = m[2];
    const before = t.slice(Math.max(0, (m.index ?? 0) - 12), m.index ?? 0);
    const after = t.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 8);
    const hasMoneyMark = /₹|rs|inr|\$|usd|€|eur|£|gbp|aed/.test(m[0]) || /worth|value|valued|price|cost|of$|for$|amount|rupees|dollars/.test(before) || /rupees|dollars|euros|pounds|rs\b/.test(after);
    if (unit) {
      const s = SCALE.find(([r]) => r.test(unit));
      if (s) n *= s[1];
    } else if (!hasMoneyMark || /gram|gm|g\b|ct|carat|acre|sq|cent|year|%/.test(after)) continue;
    if (/gram|gm\b|carat|ct\b|acre|cents?\b|sq/.test(after) && !unit) continue;
    if (best == null || hasMoneyMark || unit) {
      best = n;
      if (hasMoneyMark || unit) break;
    }
  }
  return best;
}

// Words that point at a category, in English and the most common Indian words. First match wins.
const CATEGORY_WORDS: [string, RegExp][] = [
  ['diamond', /\b(diamond|solitaire|carat|gia|igi)\b/i],
  ['antique', /\b(antique|heirloom painting|old coin|vintage|idol|artefact|artifact|manuscript)\b/i],
  ['watch', /\b(watch|rolex|omega|titan|seiko|casio)\b/i],
  ['jewelry', /\b(gold|chain|necklace|bangle|bangles|earring|earrings|ring|jewel|jewellery|jewelry|mangalsutra|haar|kangan|silver|sona|chandi)\b/i],
  ['locker', /\b(locker)\b/i],
  ['vehicle', /\b(car|bike|scooter|motorcycle|tractor|truck|vehicle|registration certificate|form 23|chassis)\b/i],
  ['term_insurance', /\b(term (?:plan|insurance|policy)|term life)\b/i],
  ['accident_insurance', /\b(accident(?:al)? (?:insurance|policy|cover)|personal accident)\b/i],
  ['life_insurance', /\b(life insurance|lic|endowment|money back|ulip|policy)\b/i],
  ['demat', /\b(demat|shares|stocks|zerodha|groww|upstox|angel one|portfolio|mutual fund|cdsl|nsdl)\b/i],
  ['loan_company', /\b(loan|lent|deposit) (?:to|with) [a-z ]*(?:pvt|ltd|limited|company|traders|enterprises|llp)\b/i],
  ['loan_individual', /\b(lent|loan to|loan given|borrowed from me|promissory)\b/i],
  ['bank', /\b(bank account|savings account|current account|fixed deposit|\bfd\b|passbook|ifsc|sbi|hdfc|icici|axis|kotak|canara|pnb)\b/i],
  ['agri_land', /\b(agricultural|agri|farm|paddy|field|khet|kheti|crop|patta|adangal|7\/12|rtc)\b/i],
  ['apartment', /\b(flat|apartment|bhk|condo|society)\b/i],
  ['house', /\b(house|home|villa|bungalow|independent house|ghar)\b/i],
  ['land', /\b(plot|land|site|survey no|sale deed|encumbrance)\b/i],
  ['cash', /\b(cash|in hand|at home)\b/i],
];

export function guessCategory(text: string, categories: CategoryDef[]): string | undefined {
  const ids = new Set(categories.map((c) => c.id));
  // "22 carat gold chain" is jewellery, not a diamond: gold / silver / grams win unless a diamond is named.
  if (ids.has('jewelry') && /\b(gold|silver|grams?|gms?|chain|necklace|bangles?|sona|chandi)\b/i.test(text) && !/\b(diamond|solitaire|gia|igi)\b/i.test(text)) return 'jewelry';
  for (const [id, re] of CATEGORY_WORDS) if (ids.has(id) && re.test(text)) return id;
  const low = text.toLowerCase();
  const custom = categories.find((c) => low.includes(c.label.toLowerCase()) || low.includes(c.label.toLowerCase().replace(/s$/, '')));
  return custom?.id;
}

function findMember(text: string, members: Member[]): Member | undefined {
  const low = ` ${text.toLowerCase()} `;
  const byName = members.find((m) => new RegExp(`\\b${m.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(low));
  if (byName) return byName;
  const rel: [RegExp, RegExp][] = [
    [/\b(my )?(wife|spouse|patni|biwi)\b/, /wife/i],
    [/\b(my )?(husband|pati)\b/, /husband/i],
    [/\b(my )?(son|beta)\b/, /son/i],
    [/\b(my )?(daughter|beti)\b/, /daughter/i],
    [/\b(my )?(father|dad|papa)\b/, /father/i],
    [/\b(my )?(mother|mom|amma|maa)\b/, /mother/i],
  ];
  for (const [say, relation] of rel) if (say.test(low)) return members.find((m) => relation.test(m.relation));
  return undefined;
}

const cap = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase());

/**
 * One spoken or typed sentence → a pre-filled asset. Examples:
 *  "Add gold chain 40 grams 22 carat worth 3 lakh for Lakshmi"
 *  "SBI savings account ending 4321 with 2.5 lakh for my wife"
 *  "Honda City car registration TS09AB1234 worth 6 lakh"
 */
export function parseQuickAdd(sentence: string, categories: CategoryDef[], members: Member[]): SmartFill {
  const text = sentence.trim();
  const found: string[] = [];
  const fields: Record<string, string | number> = {};
  const categoryId = guessCategory(text, categories);
  const member = findMember(text, members);
  const value = parseAmount(text);
  // Title: drop command words, amounts, owner phrases and measures.
  let title = text
    .replace(/^(please\s+)?(add|record|save|new|create|enter)\s+(an?\s+|my\s+|our\s+)?/i, '')
    .replace(/\b(worth|valued at|value|of value|price|costing|cost)\b.*$/i, '')
    .replace(/\b(for|owned by|belongs to|in the name of)\s+(my\s+)?[a-z]+\b.*$/i, '')
    .replace(/(?:₹|rs\.?|inr|\$|€|£)\s*[\d,.]+\s*(crores?|lakhs?|thousand|k|million)?/gi, '')
    .replace(/\b\d+(?:\.\d+)?\s*(crores?|lakhs?|lacs?|thousand|million)\b/gi, '')
    .replace(/[,.;]+$/, '');
  title = cap(title.replace(/\s{2,}/g, ' ')) || 'New asset';
  const weight = text.match(/(\d+(?:\.\d+)?)\s*(?:grams?|gms?|g)\b/i);
  const carat = text.match(/(\d+(?:\.\d+)?)\s*(?:carats?|ct)\b/i);
  const purity = text.match(/\b(24|22|18|14)\s*(?:k|kt|carats?|karats?)\b/i);
  const last4 = text.match(/(?:ending|ends with|last four|last 4|xx+|\*+)\s*(\d{4})\b/i);
  const reg = text.match(/\b([A-Z]{2}\s?\d{1,2}\s?[A-Z]{1,3}\s?\d{3,4})\b/i);
  const area = text.match(/(\d+(?:\.\d+)?)\s*(acres?|guntas?|cents?|sq ?ft|square feet)\b/i);
  if (categoryId === 'jewelry') {
    if (weight) fields.weight = Number(weight[1]);
    if (purity) fields.purity = `${purity[1]}K`;
    const metal = /\bsilver|chandi\b/i.test(text) ? 'Silver' : /\bplatinum\b/i.test(text) ? 'Platinum' : /\bgold|sona\b/i.test(text) ? 'Gold' : undefined;
    if (metal) fields.metal = metal;
    const item = text.match(/\b(necklace|chain|bangle|ring|earrings?|bracelet|pendant|anklet|nose ?pin|mangalsutra)s?\b/i);
    if (item) fields.itemType = cap(item[1].replace(/s$/, ''));
  }
  if (categoryId === 'diamond' && carat) fields.carat = Number(carat[1]);
  if (categoryId === 'bank') {
    if (last4) fields.last4 = last4[1];
    const bank = text.match(/\b(SBI|HDFC|ICICI|Axis|Kotak|Canara|PNB|Bank of Baroda|Union Bank|IDFC FIRST|Yes Bank|IndusInd|Chase|Barclays|HSBC|Citi(?:bank)?|Wells Fargo|Bank of America)\b/i);
    if (bank) fields.bank = bank[1].length <= 4 ? bank[1].toUpperCase() : cap(bank[1]);
    if (/\bsavings\b/i.test(text)) fields.accountType = 'Savings';
    else if (/\bcurrent\b/i.test(text)) fields.accountType = 'Current';
  }
  if (categoryId === 'vehicle') {
    if (reg) fields.regNo = reg[1].toUpperCase().replace(/\s+/g, '');
    const type = /\b(bike|scooter|motorcycle|two.?wheeler)\b/i.test(text) ? 'Two-wheeler' : /\btractor\b/i.test(text) ? 'Tractor' : /\btruck\b/i.test(text) ? 'Truck' : /\bcar\b/i.test(text) ? 'Car' : undefined;
    if (type) fields.vehicleType = type;
  }
  if (['land', 'agri_land', 'house', 'apartment'].includes(categoryId ?? '') && area) {
    fields.area = Number(area[1]);
    const u = area[2].toLowerCase();
    fields.areaUnit = u.startsWith('acre') ? 'acres' : u.startsWith('gunta') ? 'guntas' : u.startsWith('cent') ? 'cents' : 'sq ft';
  }
  if (categoryId === 'loan_individual') {
    const who = text.match(/\b(?:to|lent)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/);
    if (who) fields.borrower = who[1];
    if (value != null) fields.principal = value;
  }
  if (categoryId) found.push(`Type: ${categories.find((c) => c.id === categoryId)?.label}`);
  if (value != null) found.push(`Value: ${value.toLocaleString('en-IN')}`);
  if (member) found.push(`Owner: ${member.name}`);
  for (const [k, v] of Object.entries(fields)) found.push(`${k}: ${v}`);
  return { categoryId, title, currentValue: categoryId?.startsWith('loan_') ? undefined : value, ownerId: member?.id, fields, found };
}

const DATE_RE = /\b(\d{1,2})[-/.](\d{1,2}|[A-Za-z]{3,9})[-/.](\d{2,4})\b/g;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function toIso(d: string, m: string, y: string): string | undefined {
  const mm = /^\d+$/.test(m) ? Number(m) : MONTHS.indexOf(m.slice(0, 3).toLowerCase()) + 1;
  let yy = Number(y);
  if (yy < 100) yy += yy > 60 ? 1900 : 2000;
  const dd = Number(d);
  if (!(mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31)) return undefined;
  return `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}
/** Finds a date written after one of the labels, e.g. "Valid till: 12/03/2031". */
function labelledDate(text: string, labels: RegExp): string | undefined {
  const m = text.match(new RegExp(`(?:${labels.source})[^\\n\\d]{0,25}(\\d{1,2})[-/.](\\d{1,2}|[A-Za-z]{3,9})[-/.](\\d{2,4})`, 'i'));
  return m ? toIso(m[1], m[2], m[3]) : undefined;
}
function labelled(text: string, labels: RegExp, value = '([A-Z0-9/\\-]*\\d[A-Z0-9/\\-]{2,24})'): string | undefined {
  const m = text.match(new RegExp(`(?:${labels.source})\\s*(?:no\\.?|number|#)?\\s*[:\\-]?\\s*${value}`, 'i'));
  return m?.[1];
}

/**
 * Text read from a document (PDF text or a photo after OCR) → which kind of asset it is and the fields it shows.
 * Never guesses a value it cannot see; the person checks everything before saving.
 */
export function guessFromDocumentText(raw: string, categories: CategoryDef[], members: Member[]): SmartFill {
  const text = raw.replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  const low = text.toLowerCase();
  const fields: Record<string, string | number> = {};
  const found: string[] = [];
  let categoryId: string | undefined;
  let docType: string | undefined;
  let title: string | undefined;
  let docNumber: string | undefined;
  let issueDate: string | undefined;
  let expiryDate: string | undefined;
  let value: number | undefined;

  if (/certificate of registration|registration certificate|form\s*23|chassis no|engine no/i.test(text)) {
    categoryId = 'vehicle';
    docType = 'RC';
    const reg = text.match(/(?:regn?\.?|registration)\s*(?:no\.?|number|mark)?\s*[:\-]?\s*([A-Z]{2}\s?\d{1,2}\s?[A-Z]{1,3}\s?\d{3,4})/i) ?? text.match(/\b([A-Z]{2}\s?\d{2}\s?[A-Z]{1,3}\s?\d{4})\b/);
    if (reg) fields.regNo = reg[1].toUpperCase().replace(/\s+/g, '');
    const mk = text.match(/(?:maker'?s? (?:name|class)|make|model)\s*[:\-]?\s*([A-Z][A-Za-z0-9 .\-]{2,30})/i);
    if (mk) fields.makeModel = mk[1].trim();
    fields.vehicleType = /motor ?cycle|scooter|two.?wheeler|m-cycle/i.test(text) ? 'Two-wheeler' : /tractor/i.test(text) ? 'Tractor' : 'Car';
    docNumber = fields.regNo as string | undefined;
    issueDate = labelledDate(text, /date of reg(?:istration)?|reg(?:n)?\.? date/);
    title = [fields.makeModel, fields.regNo].filter(Boolean).join(' ') || 'Vehicle';
  } else if (/policy\s*(?:no|number|schedule|document)|sum assured|premium/i.test(text)) {
    categoryId = /term/i.test(text) ? 'term_insurance' : /accident/i.test(text) ? 'accident_insurance' : 'life_insurance';
    docType = 'Policy document';
    const pol = labelled(text, /policy/);
    if (pol) fields.policyNo = pol;
    const ins = text.match(/\b(LIC|Life Insurance Corporation of India|HDFC Life|ICICI Prudential|SBI Life|Max Life|Tata AIA|Bajaj Allianz|Star Health|New India Assurance|Aditya Birla|Kotak Life|PNB MetLife|MetLife|Prudential|Allianz|AXA|Aviva|Zurich|State Farm|Northwestern Mutual|New York Life)\b/i);
    if (ins) fields.insurer = ins[1];
    const sa = text.match(/sum assured[^\d₹$]{0,20}((?:₹|rs\.?|\$)?\s*[\d,]+(?:\.\d+)?(?:\s*(?:lakh|crore))?)/i);
    if (sa) fields.sumAssured = parseAmount(/[a-z₹$]/i.test(sa[1]) ? sa[1] : `rs ${sa[1]}`) ?? 0;
    const pr = text.match(/premium[^\d₹$]{0,25}((?:₹|rs\.?|\$)?\s*[\d,]+(?:\.\d+)?)/i);
    if (pr) fields.premium = parseAmount(/[a-z₹$]/i.test(pr[1]) ? pr[1] : `rs ${pr[1]}`) ?? 0;
    const freq = text.match(/\b(monthly|quarterly|half[- ]yearly|yearly|annual)\b/i);
    if (freq) fields.premiumFrequency = /annual/i.test(freq[1]) ? 'Yearly' : cap(freq[1].replace(' ', '-').toLowerCase());
    const start = labelledDate(text, /commencement|start date|date of issue|issue date|risk start/);
    const end = labelledDate(text, /maturity|expiry|end date|valid (?:till|until|up ?to)/);
    if (start) fields.startDate = start;
    if (end) fields.maturityDate = end;
    const next = labelledDate(text, /next (?:premium )?due|due date/);
    if (next) fields.nextPremiumDate = next;
    docNumber = fields.policyNo as string | undefined;
    issueDate = start;
    expiryDate = end;
    title = [fields.insurer, categories.find((c) => c.id === categoryId)?.label.replace(/ Insurance$/, ''), 'policy'].filter(Boolean).join(' ');
  } else if (/grading report|diamond (?:dossier|report|certificate)|\bGIA\b|\bIGI\b|carat weight/i.test(text)) {
    categoryId = 'diamond';
    docType = 'Diamond grading certificate (GIA / IGI / HRD)';
    const lab = text.match(/\b(GIA|IGI|HRD|SGL)\b/);
    if (lab) fields.lab = lab[1];
    const ct = text.match(/carat weight\s*[:\-]?\s*(\d+(?:\.\d+)?)/i) ?? text.match(/(\d+\.\d+)\s*(?:carat|ct)\b/i);
    if (ct) fields.carat = Number(ct[1]);
    const col = text.match(/colou?r(?: grade)?\s*[:\-]?\s*([D-K])\b/i);
    if (col) fields.color = col[1].toUpperCase();
    const cl = text.match(/clarity(?: grade)?\s*[:\-]?\s*(FL|IF|VVS1|VVS2|VS1|VS2|SI1|SI2|I1)\b/i);
    if (cl) fields.clarity = cl[1].toUpperCase();
    const cut = text.match(/cut(?: grade)?\s*[:\-]?\s*(Excellent|Very Good|Good|Fair)/i);
    if (cut) fields.cut = cap(cut[1].toLowerCase());
    const shape = text.match(/shape(?: and cutting style)?\s*[:\-]?\s*(Round|Princess|Oval|Pear|Emerald|Cushion|Marquise|Heart)/i);
    if (shape) fields.shape = cap(shape[1].toLowerCase());
    const cert = labelled(text, /report|certificate/, '(\\d{6,12})');
    if (cert) fields.certNumber = cert;
    docNumber = cert;
    title = [fields.carat ? `${fields.carat} ct` : '', fields.shape ?? '', 'diamond'].filter(Boolean).join(' ');
  } else if (/passbook|account statement|statement of account|ifsc|savings account|account no/i.test(text)) {
    categoryId = 'bank';
    docType = 'Passbook / Statement';
    const bank = text.match(/\b(State Bank of India|SBI|HDFC Bank|ICICI Bank|Axis Bank|Kotak Mahindra Bank|Canara Bank|Punjab National Bank|Bank of Baroda|Union Bank of India|IDFC FIRST Bank|Yes Bank|IndusInd Bank|Indian Bank|Bank of India|Chase|HSBC|Barclays|Citibank)\b/i);
    if (bank) fields.bank = bank[1];
    const acct = text.match(/a\/?c(?:count)?\.?\s*(?:no\.?|number)?\s*[:\-]?\s*[X*\d\s-]*?(\d{4})\b/i);
    if (acct) fields.last4 = acct[1];
    const ifsc = text.match(/\b([A-Z]{4}0[A-Z0-9]{6})\b/);
    if (ifsc) fields.ifsc = ifsc[1];
    const br = text.match(/branch\s*(?:name)?\s*[:\-]?\s*([A-Z][A-Za-z .]{2,30})/i);
    if (br) fields.branch = br[1].trim();
    fields.accountType = /current account/i.test(text) ? 'Current' : /\bNRE\b/.test(text) ? 'NRE' : /\bNRO\b/.test(text) ? 'NRO' : 'Savings';
    const bal = text.match(/(?:closing|available|current)?\s*balance\s*[:\-]?\s*((?:₹|rs\.?|inr|\$)?\s*[\d,]+(?:\.\d{1,2})?)/i);
    if (bal) value = parseAmount(/[a-z₹$]/i.test(bal[1]) ? bal[1] : `rs ${bal[1]}`);
    title = [fields.bank, fields.accountType, fields.last4 ? `ending ${fields.last4}` : ''].filter(Boolean).join(' ');
  } else if (/sale deed|conveyance deed|title deed|deed of sale|encumbrance|patta|khata|adangal|7\/12|survey no|sy\.? no/i.test(text)) {
    const agri = /agricultur|patta|adangal|7\/12|cultivat|paddy|wet land|dry land/i.test(text);
    const flat = /\bflat\b|apartment|undivided share|uds\b|floor/i.test(text);
    const house = /\bhouse\b|building|residential house|door no/i.test(text);
    categoryId = agri ? 'agri_land' : flat ? 'apartment' : house ? 'house' : 'land';
    docType = /encumbrance/i.test(text) ? 'Encumbrance certificate' : /patta|khata/i.test(text) ? 'Patta / Khata' : 'Sale deed';
    const sy = text.match(/(?:survey|sy\.?|s\.?)\s*no\.?\s*[:\-]?\s*([0-9][0-9A-Za-z/\-]{0,15})/i);
    if (sy) fields.surveyNo = sy[1];
    const door = text.match(/(?:door|plot|house|flat)\s*no\.?\s*[:\-]?\s*([0-9][0-9A-Za-z/\-]{0,15})/i);
    if (door) fields.doorNo = door[1];
    const village = text.match(/village\s*[:\-]?\s*([A-Z][A-Za-z]{2,25})/i);
    if (village) fields.village = village[1];
    const district = text.match(/district\s*[:\-]?\s*([A-Z][A-Za-z]{2,25})/i);
    if (district) fields.district = district[1];
    const area = text.match(/(?:extent|area|measuring)[^\d]{0,15}(\d+(?:\.\d+)?)\s*(acres?|guntas?|cents?|sq\.? ?(?:ft|feet|yards?))/i);
    if (area) {
      fields.area = Number(area[1]);
      const u = area[2].toLowerCase();
      fields.areaUnit = u.startsWith('acre') ? 'acres' : u.startsWith('gunta') ? 'guntas' : u.startsWith('cent') ? 'cents' : 'sq ft';
    }
    const regno = text.match(/(?:document|doc\.?|registration)\s*no\.?\s*[:\-]?\s*(\d{1,6}\s*\/\s*\d{4})/i);
    if (regno) fields.regNo = regno[1].replace(/\s+/g, '');
    const sro = text.match(/(?:sub[- ]registrar(?:'s)?(?: office)?|SRO)\s*[:\-,]?\s*([A-Z][A-Za-z]{2,25})/i);
    if (sro) fields.sro = sro[1];
    const regDate = labelledDate(text, /registered on|date of registration|dated|date/);
    if (regDate) fields.regDate = regDate;
    const consid = text.match(/(?:consideration|sale price|for a sum of|market value)[^\d₹]{0,30}((?:₹|rs\.?)?\s*[\d,]+(?:\.\d+)?(?:\s*(?:lakh|crore))?)/i);
    if (consid) value = parseAmount(/[a-z₹$]/i.test(consid[1]) ? consid[1] : `rs ${consid[1]}`);
    docNumber = fields.regNo as string | undefined;
    issueDate = regDate;
    const kind = categories.find((c) => c.id === categoryId)?.label.replace(/s$/, '') ?? 'Property';
    title = [kind, fields.village ?? fields.district, fields.surveyNo ? `Sy. No. ${fields.surveyNo}` : ''].filter(Boolean).join(', ');
  } else if (/tax invoice|invoice|bill no|hallmark|bis|huid/i.test(text) && /gold|silver|jewel|22k|24k|18k|ornament|necklace|chain|bangle/i.test(text)) {
    categoryId = 'jewelry';
    docType = /hallmark|huid/i.test(text) && !/invoice/i.test(text) ? 'Hallmark certificate' : 'Bill / Invoice';
    const w = text.match(/(?:net|gross)?\s*(?:wt|weight)\.?\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(?:g|gm|gms|grams)?/i);
    if (w) fields.weight = Number(w[1]);
    const p = text.match(/\b(24|22|18|14)\s*(?:k|kt|karat|carat)\b/i);
    if (p) fields.purity = `${p[1]}K`;
    fields.metal = /silver/i.test(text) ? 'Silver' : /platinum/i.test(text) ? 'Platinum' : 'Gold';
    const item = text.match(/\b(necklace|chain|bangle|ring|earrings?|bracelet|pendant|mangalsutra)s?\b/i);
    if (item) fields.itemType = cap(item[1].replace(/s$/, ''));
    const shop = text.split('\n').map((l) => l.trim()).find((l) => /jewel|jewellers|gold|ornaments/i.test(l) && l.length < 50);
    if (shop) fields.shop = shop;
    const total = text.match(/(?:grand total|net amount|total amount|amount payable|total)\s*[:\-]?\s*((?:₹|rs\.?|inr)?\s*[\d,]+(?:\.\d{1,2})?)/i);
    if (total) value = parseAmount(/[a-z₹$]/i.test(total[1]) ? total[1] : `rs ${total[1]}`);
    issueDate = labelledDate(text, /invoice date|bill date|date/);
    title = [fields.purity, fields.metal, fields.itemType ?? 'jewellery'].filter(Boolean).join(' ');
  } else if (/locker/i.test(text)) {
    categoryId = 'locker';
    docType = 'Locker agreement';
    const no = labelled(text, /locker/, '([0-9A-Z\\-]{1,10})');
    if (no) fields.lockerNo = no;
    title = `Bank locker${no ? ` ${no}` : ''}`;
  } else if (/appraisal|provenance|antiquity|antique/i.test(text)) {
    categoryId = 'antique';
    docType = /provenance/i.test(text) ? 'Provenance / ownership history' : /antiquity/i.test(text) ? 'Antiquity registration certificate' : 'Appraisal / valuation certificate';
    const per = text.match(/(?:period|circa|c\.)\s*[:\-]?\s*([0-9A-Za-z ,\-]{3,30})/i);
    if (per) fields.period = per[1].trim();
    const ap = text.match(/(?:appraised|valued) by\s*[:\-]?\s*([A-Z][A-Za-z .&]{2,40})/i);
    if (ap) fields.appraisedBy = ap[1].trim();
    const v = text.match(/(?:appraised value|valuation|value)\s*[:\-]?\s*((?:₹|rs\.?|\$)?\s*[\d,]+(?:\.\d+)?(?:\s*(?:lakh|crore))?)/i);
    if (v) value = parseAmount(/[a-z₹$]/i.test(v[1]) ? v[1] : `rs ${v[1]}`);
    title = 'Antique';
  } else {
    categoryId = guessCategory(text, categories);
  }
  if (!expiryDate) expiryDate = labelledDate(text, /valid (?:till|until|up ?to)|expiry|expires/);
  // Whose document is it? Match any family member's full name on the page.
  const owner = members.find((m) => m.name.length > 2 && low.includes(m.name.toLowerCase()));
  if (categoryId) found.push(`Type: ${categories.find((c) => c.id === categoryId)?.label}`);
  if (docType) found.push(`Document: ${docType}`);
  if (value != null) found.push(`Value: ${value.toLocaleString('en-IN')}`);
  if (owner) found.push(`Owner: ${owner.name}`);
  for (const [k, v] of Object.entries(fields)) found.push(`${k}: ${v}`);
  return { categoryId, title: title ? cap(title) : undefined, currentValue: value, ownerId: owner?.id, fields, docType, docNumber, issueDate, expiryDate, found };
}
