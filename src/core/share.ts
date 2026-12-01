// Secure share link for one asset or one document (for a lawyer, a bank, a buyer).
// The item is encrypted on this device with a passcode (PBKDF2-SHA256 + AES-256-GCM) and only that
// encrypted copy is uploaded. The link carries a time-limited download address after "#", which browsers
// never send to any server; the passcode is told to the person separately. When the link expires (or is
// revoked) the encrypted copy can no longer be downloaded.
import { deriveKey, encryptBytes, newSalt } from './crypto';
import type { VaultService } from './service';
import { ShareLink } from './types';
import { formatDate, formatMoneyAscii, toBase64, uid, utf8Encode } from './util';

export const SHARE_ITERATIONS = 200_000;
export const SHARE_MAX_DAYS = 30;

export interface SharePayload {
  family: string;
  from: string;
  title: string;
  createdAt: string;
  expiresAt: string;
  asset?: { category: string; title: string; value: string; details: { label: string; value: string }[]; notes: string };
  files: { title: string; type: string; fileName: string; mimeType: string; base64: string }[];
}

export async function sharePayload(svc: VaultService, kind: 'asset' | 'document', targetId: string, expiresAt: string, opts: { includeFiles?: boolean } = {}): Promise<SharePayload> {
  const base = { family: svc.household!.name, from: svc.me?.name ?? '', createdAt: svc.nowIso(), expiresAt };
  if (kind === 'document') {
    const { doc, bytes } = await svc.openDocument(targetId);
    return { ...base, title: doc.title, files: [{ title: doc.title, type: doc.docType, fileName: doc.fileName, mimeType: doc.mimeType, base64: toBase64(bytes) }] };
  }
  const a = svc.asset(targetId);
  if (!a || !svc.canViewAsset(a)) throw new Error('Asset not found');
  const cat = svc.category(a.categoryId);
  // Masked fields (account, policy, certificate numbers) are never shared.
  const details = (cat?.fields ?? [])
    .filter((f) => !f.sensitive && f.type !== 'last4' && f.type !== 'file' && a.fields[f.key] != null && a.fields[f.key] !== '')
    .map((f) => ({ label: f.label, value: f.type === 'date' ? formatDate(String(a.fields[f.key])) : String(a.fields[f.key]) }));
  const files = [];
  if (opts.includeFiles !== false)
    for (const d of svc.documentsFor('asset', a.id)) {
      const { bytes } = await svc.openDocument(d.id);
      files.push({ title: d.title, type: d.docType, fileName: d.fileName, mimeType: d.mimeType, base64: toBase64(bytes) });
    }
  return { ...base, title: a.title, asset: { category: cat?.label ?? '', title: a.title, value: formatMoneyAscii(svc.valueInBase(a)), details, notes: a.notes ?? '' }, files };
}

export function sealPayload(payload: SharePayload, passcode: string, iterations = SHARE_ITERATIONS): string {
  if (passcode.trim().length < 6) throw new Error('Use a passcode of at least 6 characters');
  const salt = newSalt();
  const key = deriveKey(passcode, salt, iterations);
  const { nonce, ciphertext } = encryptBytes(key, utf8Encode(JSON.stringify(payload)));
  return JSON.stringify({ v: 1, iterations, salt, nonce, expiresAt: payload.expiresAt, data: toBase64(ciphertext) });
}

/**
 * Makes the share. With the cloud backend the encrypted copy is uploaded and a link is returned;
 * otherwise (offline mode) only the sealed file is returned, to send by email or WhatsApp.
 */
export async function createShare(
  svc: VaultService,
  input: { kind: 'asset' | 'document'; targetId: string; passcode: string; days: number; includeFiles?: boolean; viewerUrl: string; iterations?: number },
): Promise<{ share?: ShareLink; link?: string; sealed: string; html: string }> {
  if (svc.me?.role !== 'admin') throw new Error('Only admins can share items outside the family');
  if (!(input.days >= 1 && input.days <= SHARE_MAX_DAYS)) throw new Error(`Choose 1 to ${SHARE_MAX_DAYS} days`);
  const expiresAt = new Date(svc.now().getTime() + input.days * 86_400_000).toISOString();
  const payload = await sharePayload(svc, input.kind, input.targetId, expiresAt, input);
  const sealed = sealPayload(payload, input.passcode, input.iterations);
  const html = shareHtml(sealed);
  let link: string | undefined;
  let share: ShareLink | undefined;
  if (svc.backend.kind === 'supabase') {
    const id = uid('shr');
    const storagePath = `${svc.household!.id}/${id}`;
    await svc.backend.uploadFile(storagePath, utf8Encode(sealed));
    const signed = await svc.backend.createSignedUrl(storagePath, input.days * 86_400);
    link = `${input.viewerUrl}#u=${encodeURIComponent(signed)}`;
    share = { id, title: payload.title, kind: input.kind, targetId: input.targetId, storagePath, expiresAt, createdBy: svc.me!.id, createdAt: svc.nowIso() };
    await svc.updateSettings({ shares: [share, ...(svc.household!.settings.shares ?? [])].slice(0, 50) });
  }
  return { share, link, sealed, html };
}

/** Stops a link working straight away by deleting the encrypted copy. */
export async function revokeShare(svc: VaultService, id: string) {
  const list = svc.household!.settings.shares ?? [];
  const s = list.find((x) => x.id === id);
  if (!s) return;
  await svc.backend.removeFile(s.storagePath).catch(() => {});
  await svc.updateSettings({ shares: list.map((x) => (x.id === id ? { ...x, revokedAt: svc.nowIso() } : x)) });
}

/** The same viewer as public/share.html, with the sealed item inside (for sending as a file). */
export function shareHtml(sealed: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shared from AssetsVault</title>
<style>${SHARE_CSS}</style></head><body><main><h1>Shared from AssetsVault</h1><div id="app"></div></main>
<script id="sealed" type="application/json">${sealed.replace(/</g, '\\u003c')}</script><script>${SHARE_JS}</script></body></html>`;
}

export const SHARE_CSS = `body{margin:0;font:17px/1.5 system-ui,Segoe UI,Roboto,sans-serif;background:#F8F3EB;color:#13261C}main{max-width:820px;margin:0 auto;padding:24px 16px}h1,h2{font-family:Georgia,serif;color:#164A32}.card{background:#FFFDF8;border:1px solid #E7DDCD;border-radius:14px;padding:16px;margin:12px 0}input,button{font:inherit;padding:12px 14px;border-radius:10px;border:1px solid #bbb;min-height:48px}button{background:#164A32;color:#fff;border:0;cursor:pointer}table{width:100%;border-collapse:collapse}td{padding:6px 8px;border-bottom:1px solid #eee;vertical-align:top}.sub{color:#5A6359;font-size:14px}.err{color:#B3261E}a{color:#164A32}`;

/** Viewer script: gets the sealed item (inline, or from the link after "#u="), asks for the passcode, decrypts with Web Crypto. */
export const SHARE_JS = `
const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const e=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
const app=document.getElementById('app');
async function sealed(){const el=document.getElementById('sealed');if(el&&el.textContent.trim().startsWith('{'))return JSON.parse(el.textContent);
const u=new URLSearchParams(location.hash.slice(1)).get('u');if(!u)throw new Error('This link is incomplete.');
const r=await fetch(u);if(!r.ok)throw new Error('This link has expired or was withdrawn by the family.');return JSON.parse(await r.text());}
function ask(msg){app.innerHTML='<div class="card"><p>Enter the passcode the family gave you:</p><form id="f"><input id="pw" type="password" autocomplete="off" aria-label="Passcode" style="width:60%"> <button>Open</button></form><p id="msg" class="err">'+e(msg||'')+'</p></div>';
document.getElementById('f').onsubmit=open;}
async function open(ev){ev.preventDefault();const m=document.getElementById('msg');m.textContent='Opening…';
try{const p=await sealed();if(p.expiresAt&&new Date(p.expiresAt)<new Date())throw new Error('This link has expired.');
const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(document.getElementById('pw').value),'PBKDF2',false,['deriveKey']);
const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:b64(p.salt),iterations:p.iterations,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt']);
let plain;try{plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64(p.nonce)},key,b64(p.data));}catch(x){throw new Error('That passcode did not open it. Check it and try again.');}
show(JSON.parse(new TextDecoder().decode(plain)));}catch(err){m.textContent=err.message;}}
function show(d){let h='<div class="card"><h2>'+e(d.title)+'</h2><p class="sub">Shared by '+e(d.from)+' ('+e(d.family)+'). Available until '+e(d.expiresAt.slice(0,10))+'.</p>';
if(d.asset){h+='<p>'+e(d.asset.category)+' · <b>'+e(d.asset.value)+'</b></p>';if(d.asset.details.length)h+='<table>'+d.asset.details.map(x=>'<tr><td class="sub">'+e(x.label)+'</td><td>'+e(x.value)+'</td></tr>').join('')+'</table>';if(d.asset.notes)h+='<p class="sub">'+e(d.asset.notes)+'</p>';}
h+='</div>';if(d.files.length)h+='<div class="card"><h2>Documents</h2>'+d.files.map(f=>'<p><a download="'+e(f.fileName)+'" href="data:'+e(f.mimeType)+';base64,'+f.base64+'">⬇ '+e(f.title)+'</a> <span class="sub">'+e(f.type)+'</span></p>').join('')+'</div>';
h+='<p class="sub">Opened on this device only. Nothing was sent anywhere.</p>';app.innerHTML=h;}
ask();`;
