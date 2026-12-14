// Nominee hand-over: what the family's chosen nominee(s) need if something happens to the head of household.
// 1. A sealed hand-over pack: one HTML file, encrypted with a passphrase the family shares in person.
//    It opens in any browser, on any computer, without the app or an internet connection.
// 2. An inactivity check: if no admin opens AssetsVault for N days, admins are warned 14 days before,
//    then the nominees are emailed how to get the pack and where the originals are kept.
import { ALLOCATION_GROUPS } from './categories';
import { encryptBytes, deriveKey, newSalt } from './crypto';
import type { VaultService } from './service';
import { formatDate, formatMoneyAscii, toBase64, utf8Encode } from './util';

export interface Nominee {
  name: string;
  email: string;
  relation?: string;
  phone?: string;
  /** What this nominee may see in their own pack: allocation groups (property, valuables...). Empty = everything. */
  scope?: string[];
}

export interface HandoverSettings {
  nominees: Nominee[];
  /** Days without any admin opening the app before nominees are told. 0 = check switched off. */
  inactiveDays: number;
  /** Where the sealed pack and the original papers are kept, e.g. "Pack on the blue pen drive in the Godrej almirah; originals in SBI locker 214". */
  whereKept?: string;
  /** A personal note shown at the top of the pack. */
  note?: string;
  lastActiveAt?: string;
  warnedAt?: string;
  notifiedAt?: string;
  packCreatedAt?: string;
  /** Days-left level of the last warning sent (30, 14, 7 or 1). */
  warnedLevel?: number;
  /** "Pause while travelling": no warnings or nominee emails until this date. */
  pausedUntil?: string;
}

/** Admins are warned 30, 14, 7 and 1 day before the nominees are told. */
export const WARN_STEPS = [30, 14, 7, 1];
export const WARN_DAYS_BEFORE = WARN_STEPS[0];
export const PACK_ITERATIONS = 200_000;

export type InactivityStep = { kind: 'none' } | { kind: 'warn'; daysLeft: number; daysIdle: number; level: number } | { kind: 'notify'; daysIdle: number };

/**
 * Pure rule shared by the app and the server cron (supabase/functions/inactivity-check).
 * Escalating check-ins: admins are warned 30, 14, 7 and 1 day before, once per level, then nominees are told once.
 * While paused (travelling) nothing is sent, and the days away do not count.
 */
export function inactivityStep(h: HandoverSettings | undefined, now: Date): InactivityStep {
  if (!h || !h.inactiveDays || !h.nominees.length || !h.lastActiveAt) return { kind: 'none' };
  if (h.pausedUntil && h.pausedUntil > now.toISOString()) return { kind: 'none' };
  // Time spent paused does not count as inactivity.
  const from = h.pausedUntil && h.pausedUntil > h.lastActiveAt ? h.pausedUntil : h.lastActiveAt;
  const daysIdle = Math.floor((now.getTime() - new Date(from).getTime()) / 86_400_000);
  if (daysIdle >= h.inactiveDays) return h.notifiedAt && h.notifiedAt > h.lastActiveAt ? { kind: 'none' } : { kind: 'notify', daysIdle };
  const daysLeft = h.inactiveDays - daysIdle;
  const levels = WARN_STEPS.filter((s) => s < h.inactiveDays && daysLeft <= s);
  if (!levels.length) return { kind: 'none' };
  const level = Math.min(...levels);
  const warnedSince = h.warnedAt && h.warnedAt > h.lastActiveAt ? h.warnedLevel ?? WARN_STEPS[0] : null;
  if (warnedSince != null && warnedSince <= level) return { kind: 'none' };
  return { kind: 'warn', daysLeft, daysIdle, level };
}

export function nomineeEmail(familyName: string, adminNames: string, h: HandoverSettings, daysIdle: number) {
  const where = h.whereKept?.trim() || 'Ask the family where the sealed hand-over pack and the original papers are kept.';
  const text = [
    `Dear nominee,`,
    ``,
    `You are named as a nominee for the ${familyName} in AssetsVault, the family's record of everything it owns.`,
    `Nobody in charge of it (${adminNames}) has opened it for ${daysIdle} days, so, as they asked, we are letting you know how to find what the family owns.`,
    ``,
    `Where things are kept: ${where}`,
    ``,
    `The hand-over pack is one file named AssetsVault-handover-....html. Open it in any web browser and enter the pack passphrase the family gave you in person. It lists every asset, who owns it, its value, the nominee named on it, insurance and bank details, and copies of the documents.`,
    ``,
    `If everything is fine, any family admin can simply open AssetsVault and this message will not be sent again.`,
    ``,
    `This email never contains account numbers, ID numbers or documents.`,
  ].join('\n');
  return { subject: `AssetsVault: hand-over information for the ${familyName}`, text, html: `<pre style="font-family:system-ui;white-space:pre-wrap">${esc(text)}</pre>` };
}

export function adminWarningEmail(familyName: string, h: HandoverSettings, daysLeft: number) {
  const text = `Nobody has opened AssetsVault for the ${familyName} recently. If no admin opens it in the next ${daysLeft} days, your nominee(s) (${h.nominees.map((n) => n.name).join(', ')}) will be emailed how to find the hand-over pack. Open the app to reset this.`;
  return { subject: `AssetsVault: your nominees will be contacted in ${daysLeft} days`, text, html: `<p>${esc(text)}</p>` };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Everything the nominee needs, in plain data (the pack's encrypted content). */
export async function handoverData(svc: VaultService, opts: { includeFiles?: boolean; nominee?: Nominee } = {}) {
  const h = svc.household!;
  const hs = h.settings.handover;
  const members = svc.activeMembers.map((m) => ({ name: m.name, relation: m.relation, email: m.email ?? '', mobile: m.mobile ?? '' }));
  // Per-nominee scope: e.g. one child sees only the property.
  const scope = opts.nominee?.scope?.length ? new Set(opts.nominee.scope) : null;
  const inScope = (categoryId: string) => {
    if (!scope) return true;
    const g = svc.category(categoryId)?.group ?? 'other';
    return ALLOCATION_GROUPS.some((x) => scope.has(x.id) && x.groups.includes(g)) || (scope.has('debts') && g === 'liabilities');
  };
  const assets = svc.liveAssets().filter((a) => inScope(a.categoryId)).map((a) => {
    const cat = svc.category(a.categoryId);
    const details = (cat?.fields ?? [])
      .filter((f) => a.fields[f.key] != null && a.fields[f.key] !== '' && f.type !== 'file')
      .map((f) => ({ label: f.label, value: f.type === 'date' ? formatDate(String(a.fields[f.key])) : String(a.fields[f.key]) }));
    return {
      category: cat?.label ?? a.categoryId,
      icon: cat?.icon ?? '',
      title: a.title,
      owners: svc.ownersText(a.owners),
      value: (svc.isLiability(a) ? '-' : '') + formatMoneyAscii(svc.valueInBase(a)),
      nominee: a.nominee ?? '',
      notes: a.notes ?? '',
      details,
      documents: svc.documentsFor('asset', a.id).map((d) => ({ id: d.id, title: d.title, type: d.docType, fileName: d.fileName, mimeType: d.mimeType })),
    };
  });
  const ids = (scope ? [] : svc.identities.filter((i) => !i.deletedAt)).map((i) => ({ member: svc.memberName(i.memberId), kind: i.kind === 'passport' ? 'Passport' : i.kind === 'state_id' ? 'State ID' : 'Driving licence', number: i.number, expiry: i.expiryDate ? formatDate(i.expiryDate) : '' }));
  const files: Record<string, string> = {};
  if (opts.includeFiles) for (const a of assets) for (const d of a.documents) files[d.id] = toBase64((await svc.openDocument(d.id)).bytes);
  return {
    family: h.name,
    createdAt: svc.now().toISOString(),
    createdBy: svc.me?.name ?? '',
    note: hs?.note ?? '',
    whereKept: hs?.whereKept ?? '',
    nominees: hs?.nominees ?? [],
    preparedFor: opts.nominee?.name ?? '',
    total: scope ? formatMoneyAscii(svc.liveAssets().filter((a) => inScope(a.categoryId)).reduce((s, a) => s + svc.signedValue(a), 0)) : formatMoneyAscii(svc.netWorth()),
    members,
    assets,
    identities: ids,
    files,
  };
}

/**
 * The sealed pack: a single HTML page. Its content is AES-256-GCM encrypted with a key derived from the passphrase
 * (PBKDF2-SHA256, 200,000 rounds); the page decrypts it in the browser with the standard Web Crypto API.
 */
export async function buildHandoverPack(svc: VaultService, passphrase: string, opts: { includeFiles?: boolean; iterations?: number; nominee?: Nominee } = {}): Promise<string> {
  if (svc.me?.role !== 'admin') throw new Error('Only the head of household (an admin) can make the hand-over pack');
  if (passphrase.trim().length < 8) throw new Error('Use a pack passphrase of at least 8 characters');
  const data = await handoverData(svc, opts);
  const iterations = opts.iterations ?? PACK_ITERATIONS;
  const salt = newSalt();
  const key = deriveKey(passphrase, salt, iterations);
  const { nonce, ciphertext } = encryptBytes(key, utf8Encode(JSON.stringify(data)));
  const sealed = JSON.stringify({ v: 1, iterations, salt, nonce, data: toBase64(ciphertext) });
  return packHtml(data.family, sealed);
}

function packHtml(family: string, sealed: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AssetsVault hand-over pack</title>
<style>
body{margin:0;font:17px/1.5 system-ui,Segoe UI,Roboto,sans-serif;background:#F8F3EB;color:#13261C}
main{max-width:900px;margin:0 auto;padding:24px 16px}h1,h2{font-family:Georgia,serif;color:#164A32}
.card{background:#FFFDF8;border:1px solid #E7DDCD;border-radius:14px;padding:16px;margin:12px 0}
input,button{font:inherit;padding:12px 14px;border-radius:10px;border:1px solid #bbb;min-height:48px}button{background:#164A32;color:#fff;border:0;cursor:pointer}
table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:6px 8px;border-bottom:1px solid #eee;vertical-align:top}.sub{color:#5A6359;font-size:14px}
.err{color:#B3261E}a{color:#164A32}@media print{#unlock{display:none}}
</style></head><body><main>
<h1>AssetsVault hand-over pack</h1>
<p class="sub">${esc(family)} · Sealed with a passphrase. Nothing is sent anywhere: it opens on this computer only.</p>
<div id="unlock" class="card"><p>Enter the pack passphrase the family gave you:</p>
<form onsubmit="openPack(event)"><input id="pw" type="password" autocomplete="off" aria-label="Pack passphrase" style="width:60%"> <button>Open</button></form><p id="msg" class="err"></p></div>
<div id="out"></div></main>
<script id="sealed" type="application/json">${sealed.replace(/</g, '\\u003c')}</script>
<script>
const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const e=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
async function openPack(ev){ev.preventDefault();const m=document.getElementById('msg');m.textContent='Opening…';
try{const p=JSON.parse(document.getElementById('sealed').textContent);
const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(document.getElementById('pw').value),'PBKDF2',false,['deriveKey']);
const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:b64(p.salt),iterations:p.iterations,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt']);
const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64(p.nonce)},key,b64(p.data));
show(JSON.parse(new TextDecoder().decode(plain)));document.getElementById('unlock').remove();}
catch(err){m.textContent='That passphrase did not open the pack. Check it and try again.';}}
function show(d){let h='';
if(d.note)h+='<div class="card"><h2>A note from the family</h2><p>'+e(d.note).replace(/\\n/g,'<br>')+'</p></div>';
h+='<div class="card"><h2>Where things are kept</h2><p>'+e(d.whereKept||'Not written down.')+'</p><p class="sub">Prepared by '+e(d.createdBy)+(d.preparedFor?' for '+e(d.preparedFor):'')+' on '+e(d.createdAt.slice(0,10))+'. Total at that time: <b>'+e(d.total)+'</b></p></div>';
h+='<div class="card"><h2>Family members</h2><table>'+d.members.map(m=>'<tr><td>'+e(m.name)+'</td><td>'+e(m.relation)+'</td><td>'+e(m.email)+'</td><td>'+e(m.mobile)+'</td></tr>').join('')+'</table></div>';
const groups={};d.assets.forEach(a=>(groups[a.category]=groups[a.category]||[]).push(a));
h+='<h2>Everything the family owns ('+d.assets.length+')</h2>';
for(const [g,list] of Object.entries(groups)){h+='<div class="card"><h2>'+e(list[0].icon+' '+g)+'</h2>';
for(const a of list){h+='<p><b>'+e(a.title)+'</b> · '+e(a.value)+'<br><span class="sub">Owner(s): '+e(a.owners)+(a.nominee?' · Nominee: '+e(a.nominee):'')+'</span></p>';
if(a.details.length)h+='<table>'+a.details.map(x=>'<tr><td class="sub">'+e(x.label)+'</td><td>'+e(x.value)+'</td></tr>').join('')+'</table>';
if(a.notes)h+='<p class="sub">'+e(a.notes)+'</p>';
if(a.documents.length)h+='<p>Documents: '+a.documents.map(x=>d.files[x.id]?'<a download="'+e(x.fileName)+'" href="data:'+e(x.mimeType)+';base64,'+d.files[x.id]+'">'+e(x.title)+'</a>':e(x.title)+' (copy kept in the app)').join(' · ')+'</p>';}
h+='</div>';}
if(d.identities.length)h+='<div class="card"><h2>Licences and passports</h2><table>'+d.identities.map(i=>'<tr><td>'+e(i.member)+'</td><td>'+e(i.kind)+'</td><td>'+e(i.number)+'</td><td>'+e(i.expiry)+'</td></tr>').join('')+'</table></div>';
h+='<p class="sub">Tip: use your browser\\'s Print to keep a paper copy.</p>';
document.getElementById('out').innerHTML=h;}
</script></body></html>`;
}
