// AssetsVault AI helper (Vercel Function). Reads a sentence, a document's text or a statement email and returns
// the fields as JSON. Uses Claude when ANTHROPIC_API_KEY is set in the Vercel project, otherwise GitHub Models
// (free, rate-limited) when GITHUB_MODELS_TOKEN is set; with neither, the app uses its on-device model and rules.
// Keys never reach the browser. Nothing sent here is stored.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';

const MODEL = process.env.ASSETSVAULT_AI_MODEL || 'claude-opus-5-5';
const MAX_TEXT = 20_000;
// Owner's rule: no models from Chinese companies. Only these makers are allowed; anything else falls back to the default.
const GH_ALLOWED = ['openai/', 'microsoft/', 'meta/', 'mistral-ai/'];
const GH_DEFAULT = 'openai/gpt-4.1-mini';
const GH_PICK = process.env.GITHUB_MODELS_MODEL ?? '';
const GH_MODEL = GH_ALLOWED.some((p) => GH_PICK.startsWith(p)) ? GH_PICK : GH_DEFAULT;
const GH_URL = 'https://models.github.ai/inference/chat/completions';

function provider(): 'claude' | 'github' | null {
  if (process.env.ANTHROPIC_API_KEY) return 'claude';
  if (process.env.GITHUB_MODELS_TOKEN) return 'github';
  return null;
}

const Field = z.object({ key: z.string(), label: z.string(), type: z.string(), options: z.array(z.string()).optional() });
const Category = z.object({ id: z.string(), label: z.string(), fields: z.array(Field), docTypes: z.array(z.string()).optional() });
const Body = z.discriminatedUnion('task', [
  z.object({ task: z.literal('asset'), text: z.string().min(1).max(MAX_TEXT), source: z.enum(['sentence', 'document']), categories: z.array(Category).max(60), members: z.array(z.string()).max(30), today: z.string() }),
  z.object({ task: z.literal('statement'), text: z.string().min(1).max(MAX_TEXT), from: z.string().max(300), subject: z.string().max(500), institutions: z.array(z.string()).max(60), today: z.string() }),
]);

const AssetOut = z.object({
  categoryId: z.string().nullable(),
  title: z.string().nullable(),
  owner: z.string().nullable(),
  currentValue: z.number().nullable(),
  fields: z.array(z.object({ key: z.string(), value: z.union([z.string(), z.number()]) })),
  docType: z.string().nullable(),
  docNumber: z.string().nullable(),
  issueDate: z.string().nullable(),
  expiryDate: z.string().nullable(),
});
const StatementOut = z.object({
  isStatement: z.boolean(),
  institution: z.string().nullable(),
  kind: z.enum(['bank', 'demat']).nullable(),
  last4: z.string().nullable(),
  clientId: z.string().nullable(),
  closingBalance: z.number().nullable(),
  asOf: z.string().nullable(),
});

const ASSET_PROMPT = `You fill in an asset form for a family asset-tracking app (tracking only, no money moves).
Read the user's input and return ONLY one JSON object, no prose, with exactly these keys:
{"categoryId": string|null, "title": string|null, "owner": string|null, "currentValue": number|null, "fields": [{"key": string, "value": string|number}], "docType": string|null, "docNumber": string|null, "issueDate": "YYYY-MM-DD"|null, "expiryDate": "YYYY-MM-DD"|null}
Rules:
- categoryId must be one of the category ids given, or null if unsure.
- owner must be exactly one of the family member names given, or null.
- currentValue is the asset's present value in the family's currency as a plain number (3 lakh = 300000, 2.5 crore = 25000000). Never use an account number, policy number or year as a value.
- fields only uses keys of the chosen category; for dropdown fields use one of its options exactly.
- docType (documents only) must be one of the chosen category's docTypes. docNumber is the document's own number (registration, policy, certificate number).
- Use null when something is not stated. Do not guess.`;

const STATEMENT_PROMPT = `You read one email (and the text of its PDF) for a family asset-tracking app and decide whether it is a periodic account statement from a bank, broker or depository.
Transaction alerts, OTPs, UPI/NEFT/IMPS messages, offers and newsletters are NOT statements.
Return ONLY one JSON object, no prose:
{"isStatement": boolean, "institution": string|null, "kind": "bank"|"demat"|null, "last4": string|null, "clientId": string|null, "closingBalance": number|null, "asOf": "YYYY-MM-DD"|null}
- institution must be one of the institution names given, or null.
- closingBalance is the CLOSING balance (bank) or total holdings value (broker/depository) as a plain number, never the opening balance, a date or an account number. "Dr" means negative.
- last4 is the last 4 digits of the account number if shown. clientId is the broker client ID / UCC or DP / BO ID if shown.
- asOf is the statement date or the end of the statement period.
- Use null when something is not stated. Do not guess.`;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

function sameSite(req: Request) {
  const origin = req.headers.get('origin');
  if (!origin) return true; // same-origin GETs and the installed desktop app send no Origin
  try {
    const o = new URL(origin).host;
    return o === new URL(req.url).host || o.endsWith('.vercel.app') || o === 'localhost' || o.startsWith('localhost:');
  } catch {
    return false;
  }
}

function firstJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON in reply');
  return JSON.parse(text.slice(start, end + 1));
}

export async function GET() {
  const p = provider();
  return json({ enabled: !!p, provider: p, model: p === 'claude' ? MODEL : p === 'github' ? GH_MODEL : null });
}

/** GitHub Models: OpenAI-style chat completions with a GitHub token that has the "Models: read" permission. */
async function askGithub(system: string, user: string): Promise<{ text: string; model: string }> {
  const r = await fetch(GH_URL, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${process.env.GITHUB_MODELS_TOKEN}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ model: GH_MODEL, temperature: 0, max_tokens: 2000, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
  });
  if (r.status === 429) throw Object.assign(new Error('busy'), { status: 429 });
  if (!r.ok) throw Object.assign(new Error(`GitHub Models ${r.status}`), { status: r.status });
  const j: any = await r.json();
  return { text: String(j?.choices?.[0]?.message?.content ?? ''), model: String(j?.model ?? GH_MODEL) };
}

export async function POST(req: Request) {
  const p = provider();
  if (!p) return json({ error: 'AI is not set up on this server' }, 501);
  if (!sameSite(req)) return json({ error: 'Not allowed' }, 403);
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  const user =
    body.task === 'asset'
      ? `Today: ${body.today}\nInput type: ${body.source}\nFamily members: ${JSON.stringify(body.members)}\nCategories: ${JSON.stringify(body.categories)}\n\nInput:\n<<<\n${body.text}\n>>>`
      : `Today: ${body.today}\nInstitutions: ${JSON.stringify(body.institutions)}\nFrom: ${body.from}\nSubject: ${body.subject}\n\nEmail and attachment text:\n<<<\n${body.text}\n>>>`;
  const system = body.task === 'asset' ? ASSET_PROMPT : STATEMENT_PROMPT;
  const Out = body.task === 'asset' ? AssetOut : StatementOut;
  if (p === 'github') {
    try {
      const { text, model } = await askGithub(system, user);
      const parsed = Out.safeParse(firstJson(text));
      if (!parsed.success) return json({ error: 'The AI reply was not in the expected shape' }, 502);
      return json({ ok: true, provider: 'github', model, result: parsed.data });
    } catch (e: any) {
      return json({ error: e?.status === 429 ? 'AI is busy, try again in a minute' : 'AI could not read this' }, e?.status === 429 ? 429 : 502);
    }
  }
  const client = new Anthropic();
  try {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system,
      messages: [{ role: 'user', content: user }],
    });
    if (res.stop_reason === 'refusal') return json({ error: 'The AI declined to read this' }, 422);
    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const parsed = Out.safeParse(firstJson(text));
    if (!parsed.success) return json({ error: 'The AI reply was not in the expected shape' }, 502);
    return json({ ok: true, provider: 'claude', model: res.model, result: parsed.data });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'AI is busy, try again in a minute' }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'The AI key on the server is not valid' }, 502);
    if (e instanceof Anthropic.APIError) return json({ error: `AI error ${e.status}` }, 502);
    return json({ error: 'AI could not read this' }, 502);
  }
}
