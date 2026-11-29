// AI help for "say it / snap it" and the statement agent.
// The AI (Claude on the server, or a small model on the device) only proposes values. Everything it returns is
// checked here against the app's own categories, members, dropdown options and institutions before it reaches
// a form, and an AI-read statement balance is never applied without the person's OK.
import type { SmartFill } from './smartfill';
import { INSTITUTIONS, type Institution, type ParsedStatement } from './statements';
import type { CategoryDef, Member } from './types';

export type AiEngine = 'claude' | 'github' | 'device' | 'off';

/** What the server returns for an asset (sentence or document). */
export interface AiAsset {
  categoryId: string | null;
  title: string | null;
  owner: string | null;
  currentValue: number | null;
  fields: { key: string; value: string | number }[];
  docType: string | null;
  docNumber: string | null;
  issueDate: string | null;
  expiryDate: string | null;
}

/** What the server returns for a statement email. */
export interface AiStatement {
  isStatement: boolean;
  institution: string | null;
  kind: 'bank' | 'demat' | null;
  last4: string | null;
  clientId: string | null;
  closingBalance: number | null;
  asOf: string | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string | null | undefined) => (s && ISO.test(s) && !Number.isNaN(Date.parse(s)) ? s : undefined);

/** The categories as the AI sees them: ids, labels, fields (with dropdown options) and document types. */
export function categoriesForAi(categories: CategoryDef[]) {
  return categories.map((c) => ({
    id: c.id,
    label: c.label,
    docTypes: c.docTypes,
    fields: c.fields.map((f) => ({ key: f.key, label: f.label, type: f.type, ...(f.options ? { options: f.options } : {}) })),
  }));
}

function labelFor(categories: CategoryDef[], categoryId: string | undefined, key: string) {
  return categories.find((c) => c.id === categoryId)?.fields.find((f) => f.key === key)?.label ?? key;
}

/**
 * Combine the rules' reading with the AI's. The AI's answer wins where it is valid (it understands wording the
 * rules don't), and the rules fill whatever the AI left empty. Invalid AI values are dropped, not trusted.
 */
export function mergeAiAsset(rules: SmartFill, ai: AiAsset, categories: CategoryDef[], members: Member[], engine: AiEngine = 'claude'): SmartFill {
  const cat = ai.categoryId ? categories.find((c) => c.id === ai.categoryId) : undefined;
  const categoryId = cat?.id ?? rules.categoryId;
  const category = categories.find((c) => c.id === categoryId);
  const owner = ai.owner ? members.find((m) => m.name.toLowerCase() === ai.owner!.trim().toLowerCase()) : undefined;
  const value = typeof ai.currentValue === 'number' && Number.isFinite(ai.currentValue) && ai.currentValue >= 0 && ai.currentValue < 1e13 ? ai.currentValue : undefined;

  // Rule fields only carry over when the category did not change; AI fields must belong to the category.
  const fields: Record<string, string | number> = categoryId === rules.categoryId ? { ...rules.fields } : {};
  const aiKeys: string[] = [];
  for (const { key, value: v } of ai.fields ?? []) {
    const def = category?.fields.find((f) => f.key === key);
    if (!def || v === '' || v == null) continue;
    if (def.type === 'dropdown') {
      const opt = def.options?.find((o) => o.toLowerCase() === String(v).trim().toLowerCase());
      if (!opt) continue;
      fields[key] = opt;
    } else if (['number', 'currency', 'percent'].includes(def.type)) {
      const n = typeof v === 'number' ? v : Number(String(v).replace(/[,₹\s]/g, ''));
      if (!Number.isFinite(n)) continue;
      fields[key] = n;
    } else if (def.type === 'date') {
      const d = validDate(String(v));
      if (!d) continue;
      fields[key] = d;
    } else fields[key] = String(v).slice(0, 300);
    aiKeys.push(key);
  }
  const docType = ai.docType && category?.docTypes.includes(ai.docType) ? ai.docType : rules.docType;

  const out: SmartFill = {
    categoryId,
    title: (ai.title?.trim() || rules.title)?.slice(0, 120),
    currentValue: value ?? rules.currentValue,
    ownerId: owner?.id ?? rules.ownerId,
    fields,
    docType,
    docNumber: ai.docNumber?.trim() || rules.docNumber,
    issueDate: validDate(ai.issueDate) ?? rules.issueDate,
    expiryDate: validDate(ai.expiryDate) ?? rules.expiryDate,
    found: [],
    readBy: engine === 'off' ? rules.readBy : engine,
  };
  if (category) out.found.push(`Type: ${category.label}`);
  if (out.currentValue != null) out.found.push(`Value: ${out.currentValue.toLocaleString('en-IN')}`);
  const m = members.find((x) => x.id === out.ownerId);
  if (m) out.found.push(`Owner: ${m.name}`);
  for (const [k, v] of Object.entries(fields)) out.found.push(`${labelFor(categories, categoryId, k)}: ${v}`);
  if (out.docNumber) out.found.push(`Number: ${out.docNumber}`);
  if (out.expiryDate) out.found.push(`Expiry: ${out.expiryDate}`);
  return out;
}

/** Plain-English descriptions the on-device model compares a sentence or document with (custom categories use their label and fields). */
const CATEGORY_HINTS: Record<string, string> = {
  land: 'Land or plot: a piece of land, site, plot, survey number, layout plot in a town',
  agri_land: 'Agricultural land: farm land, acres, fields, crops, paddy, patta, pattadar passbook',
  apartment: 'Apartment: a flat in a building or society, BHK, tower, floor',
  house: 'House: an independent house, villa, home, bungalow, building we own',
  demat: 'Shares and mutual funds: stocks, demat account, broker, portfolio, Zerodha, Groww',
  bank: 'Bank account: savings account, current account, fixed deposit, balance in a bank, passbook',
  loan_individual: 'Money lent to a person: a loan given to a friend or relative who will pay back, hand loan, promissory note',
  loan_company: 'Money lent to a company: a loan or deposit given to a business or firm',
  jewelry: 'Jewellery: gold or silver ornaments like bangles, chains, necklaces, earrings, rings',
  diamond: 'Diamond: a loose diamond or diamond ring, carat, cut, clarity, GIA or IGI certificate',
  antique: 'Antique or artwork: an old painting, idol, heirloom object, collectible',
  watch: 'Watch: a wrist watch like Rolex, Titan, Omega',
  locker: 'Bank locker: a safe deposit locker in a bank, locker number, locker key',
  cash: 'Cash at home: money kept in cash, notes, cash balance',
  vehicle: 'Vehicle: a car, motorbike, scooter, bike, truck, registration RC',
  term_insurance: 'Term insurance: a term life plan that pays only on death, sum assured',
  accident_insurance: 'Accident insurance: personal accident cover, accidental death or disability policy',
  life_insurance: 'Life insurance: an endowment or money-back policy, LIC policy, maturity value',
};

export function categoryHint(c: CategoryDef): string {
  return CATEGORY_HINTS[c.id] ?? `${c.label}: ${c.fields.map((f) => f.label).join(', ')}`;
}

/** Cosine similarity of two normalised vectors. */
export function similarity(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length && i < b.length; i++) s += a[i] * b[i];
  return s;
}

/** Category scores from an on-device zero-shot model: take the top one only when it is clearly ahead. */
export function pickDeviceCategory(scores: { id: string; score: number }[], minScore = 0.35, minLead = 0.1): string | undefined {
  const s = [...scores].sort((a, b) => b.score - a.score);
  if (!s.length || s[0].score < minScore) return undefined;
  if (s[1] && s[0].score - s[1].score < minLead) return undefined;
  return s[0].id;
}

function institutionByName(name: string | null): Institution | undefined {
  if (!name) return undefined;
  const n = name.trim().toLowerCase();
  return INSTITUTIONS.find((i) => i.name.toLowerCase() === n || i.aliases.includes(n));
}

/** Turn the AI's reading of a statement email into a statement the matcher can use, or nothing if it doesn't hold up. */
export function aiToStatement(ai: AiStatement, receivedAt: string): ParsedStatement | undefined {
  if (!ai.isStatement) return undefined;
  const inst = institutionByName(ai.institution);
  if (!inst) return undefined;
  const bal = ai.closingBalance;
  if (typeof bal !== 'number' || !Number.isFinite(bal) || Math.abs(bal) >= 1e13) return undefined;
  const last4 = ai.last4 && /^\d{4}$/.test(ai.last4.trim()) ? ai.last4.trim() : undefined;
  const clientId = ai.clientId && /^[A-Za-z0-9-]{3,20}$/.test(ai.clientId.trim()) ? ai.clientId.trim() : undefined;
  const asOf = validDate(ai.asOf) ?? receivedAt.slice(0, 10);
  // A statement can't be dated after it arrived.
  if (asOf > receivedAt.slice(0, 10)) return undefined;
  return { institution: inst, kind: inst.kind, last4, clientId, balance: bal, asOf, label: 'Read by AI' };
}
