// Which AI reads sentences, documents and statements, and how to call it.
// 1. Through the app's own server (/api/ai): Claude when the owner has set ANTHROPIC_API_KEY on Vercel, or
//    GitHub Models (free, rate-limited) when GITHUB_MODELS_TOKEN is set.
// 2. Otherwise a small open model that runs in the browser: all-MiniLM-L6-v2 (Microsoft's MiniLM, trained for
//    sentence similarity by the sentence-transformers team), run with Transformers.js, downloaded once (about 23 MB)
//    and cached. It compares the text with a description of each kind of asset and each document type.
// 3. The built-in rules always run too, and fill anything the AI leaves empty.
// Settings > "AI help" can switch the AI off; then only the rules are used.
import { Platform } from 'react-native';
import { aiToStatement, categoriesForAi, categoryHint, mergeAiAsset, pickDeviceCategory, similarity, type AiAsset, type AiEngine, type AiStatement } from '../core/aiFill';
import type { SmartFill } from '../core/smartfill';
import { INSTITUTIONS, type InboxMessage, type ParsedStatement } from '../core/statements';
import type { CategoryDef, Member } from '../core/types';

import { cdnReachable } from './cdn';

const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2';
const DEVICE_MODEL = 'Xenova/all-MiniLM-L6-v2';
const PREF_KEY = 'av.aiHelp';
const isWeb = Platform.OS === 'web' && typeof window !== 'undefined';

let serverState: Promise<{ enabled: boolean; provider?: 'claude' | 'github' | null; model: string | null }> | undefined;
let devicePipe: Promise<any> | undefined;

/** Base URL of the site's API: the site itself on the web; on the Windows/desktop app (app://assetsvault)
 *  the app's own origin, whose /api/* the desktop shell forwards to the live site (no cross-site request). */
export function apiBase(): string {
  if (!isWeb) return 'https://assetsvault.vercel.app';
  const { protocol, origin } = window.location;
  if (protocol === 'app:') return origin;
  return protocol === 'http:' || protocol === 'https:' ? origin : 'https://assetsvault.vercel.app';
}

export function aiHelpOn(): boolean {
  try {
    return isWeb ? window.localStorage.getItem(PREF_KEY) !== 'off' : true;
  } catch {
    return true;
  }
}

export function setAiHelp(on: boolean) {
  try {
    if (isWeb) window.localStorage.setItem(PREF_KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: stays on for this visit */
  }
}

async function serverStatus() {
  serverState ??= withTimeout(fetch(`${apiBase()}/api/ai`, { cache: 'no-store' }), 6000)
    .then((r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() : { enabled: false, model: null }))
    .catch(() => ({ enabled: false, model: null }));
  return serverState;
}

/** Which engine will be used right now. */
export async function aiEngine(): Promise<AiEngine> {
  if (!aiHelpOn()) return 'off';
  const st = await serverStatus();
  if (st.enabled) return st.provider === 'github' ? 'github' : 'claude';
  return isWeb ? 'device' : 'off';
}

export function aiEngineLabel(e: AiEngine): string {
  return e === 'claude' ? 'Claude (Anthropic), through this app’s server' : e === 'github' ? 'GitHub Models, through this app’s server' : e === 'device' ? 'On-device AI model (runs in your browser)' : 'Off: built-in rules only';
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('AI timed out')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function postAi<T>(body: unknown): Promise<T | undefined> {
  return withTimeout(postAiRaw<T>(body), 30_000);
}

async function postAiRaw<T>(body: unknown): Promise<T | undefined> {
  const r = await fetch(`${apiBase()}/api/ai`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) return undefined;
  const j = await r.json();
  return j?.ok ? (j.result as T) : undefined;
}

async function loadDeviceModel() {
  devicePipe ??= (async () => {
    // Loaded at run time from the CDN so the app bundle stays small; the model files are cached by the browser.
    const load = new Function('u', 'return import(u)') as (u: string) => Promise<any>;
    const tf = await load(TRANSFORMERS);
    return tf.pipeline('feature-extraction', DEVICE_MODEL);
  })();
  try {
    return await devicePipe;
  } catch (e) {
    devicePipe = undefined;
    throw e;
  }
}

let deviceReady = false;

/** Start downloading the on-device model in the background (the Add asset screen calls this). */
export function warmUpAi() {
  aiEngine()
    .then((e) => (e === 'device' ? loadDeviceModel().then(() => (deviceReady = true)) : undefined))
    .catch(() => undefined);
}

/**
 * The on-device model (sentence similarity) fills what the rules could not: the kind of asset when no keyword matched, and the
 * document type of an uploaded document. The rules' own answers are kept (they are exact keyword matches).
 */
async function deviceAsset(text: string, rules: SmartFill, categories: CategoryDef[], members: Member[]): Promise<SmartFill> {
  const needCategory = !rules.categoryId;
  const isDoc = text.length > 80;
  if (!needCategory && (!isDoc || rules.docType)) return rules;
  const embed = await loadDeviceModel();
  deviceReady = true;
  const vecs = async (texts: string[]): Promise<number[][]> => (await embed(texts, { pooling: 'mean', normalize: true })).tolist();
  const [v] = await vecs([text.slice(0, 1000)]);
  let categoryId = rules.categoryId;
  if (needCategory) {
    const cv = await vecs(categories.map(categoryHint));
    categoryId = pickDeviceCategory(categories.map((c, i) => ({ id: c.id, score: similarity(v, cv[i]) })), 0.2, 0.04);
  }
  let docType = rules.docType;
  const cat = categories.find((c) => c.id === categoryId);
  if (cat && !docType && isDoc && cat.docTypes.length > 1) {
    const dv = await vecs(cat.docTypes);
    const best = pickDeviceCategory(cat.docTypes.map((d, i) => ({ id: d, score: similarity(v, dv[i]) })), 0.25, 0.04);
    if (best) docType = best;
  }
  if (categoryId === rules.categoryId && docType === rules.docType) return rules;
  const ai: AiAsset = { categoryId: categoryId ?? null, title: null, owner: null, currentValue: null, fields: [], docType: docType ?? null, docNumber: null, issueDate: null, expiryDate: null };
  return mergeAiAsset(rules, ai, categories, members, 'device');
}

/**
 * Improve the rules' reading of a sentence or a document with AI. Never throws: if the AI is off, offline or
 * unsure, the rules' reading comes back unchanged.
 */
export async function aiFillAsset(text: string, source: 'sentence' | 'document', rules: SmartFill, categories: CategoryDef[], members: Member[], onStatus?: (s: string) => void): Promise<SmartFill> {
  const base = { ...rules, readBy: rules.readBy ?? 'rules' } as SmartFill;
  try {
    const engine = await aiEngine();
    if (engine === 'claude' || engine === 'github') {
      onStatus?.(engine === 'claude' ? 'Claude is reading it…' : 'The AI is reading it…');
      const ai = await postAi<AiAsset>({ task: 'asset', text: text.slice(0, 20_000), source, categories: categoriesForAi(categories), members: members.map((m) => m.name), today: new Date().toISOString().slice(0, 10) });
      if (ai) return mergeAiAsset(base, ai, categories, members, engine);
    }
    if (engine !== 'off') {
      // Don't make the person wait for the first download when the rules already understood it.
      if (!deviceReady && base.categoryId && source === 'sentence') {
        warmUpAi();
        return base;
      }
      // Blocked or offline CDN: answer with the rules now rather than after the 45-second time-out.
      if (!deviceReady && !(await cdnReachable(`${TRANSFORMERS}/package.json`))) return base;
      onStatus?.(deviceReady ? 'The on-device AI is reading it…' : 'The on-device AI is reading it… (first time: downloading the model)');
      return await withTimeout(deviceAsset(text, base, categories, members), 45_000);
    }
  } catch {
    /* fall through to the rules */
  }
  return base;
}

/** AI reader for statement emails the rules could not read (server AI only; the on-device model can't read figures). */
export async function statementAiReader(): Promise<((msg: InboxMessage, text: string) => Promise<ParsedStatement | undefined>) | undefined> {
  const e = await aiEngine();
  if (e !== 'claude' && e !== 'github') return undefined;
  return async (msg, text) => {
    const ai = await postAi<AiStatement>({ task: 'statement', text, from: msg.from.slice(0, 300), subject: msg.subject.slice(0, 500), institutions: INSTITUTIONS.map((i) => i.name), today: new Date().toISOString().slice(0, 10) });
    return ai ? aiToStatement(ai, msg.date) : undefined;
  };
}
