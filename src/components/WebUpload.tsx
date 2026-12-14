// Settings > Data > "Upload to web": copies the family kept on this laptop to the person's web account.
// 1. Pick the designated email (a family admin). 2. A 6-digit code is emailed to it (this also creates the web
// account the first time). 3. Confirm what happens to anything already online. 4. Upload, then the designated
// email gets the web link and how to sign in. No password is ever made or sent.
import React, { useEffect, useState } from 'react';
import { EdgeFunctionTransport } from '../core/email';
import { checkUploadEmail, SyncBase, uploadEmailChoices, UploadMode, UploadResult, uploadToWeb, webTarget, WebTarget } from '../core/upload';
import { formatLocalDateTime } from '../core/util';
import { apiBase } from '../lib/ai';
import { kv } from '../lib/platform';
import { cloudConfigured, isDesktop, makeCloudBackend, switchStorage, webPortalUrl } from '../lib/runtime';
import { useVault } from '../lib/VaultContext';
import { Btn, Card, Chips, Field, H, T } from './ui';
import type { SupabaseBackend } from '../backend/supabase';

const LAST_KEY = 'av.webUpload.v1';
/** What laptop and web both held after the last upload, per family (used for the three-way merge). */
const baseKey = (householdId: string) => `av.webUpload.base.${householdId}`;
type Last = { email: string; at: string; householdId: string };

let cloudConn: SupabaseBackend | null = null;
function cloud() {
  cloudConn ??= makeCloudBackend();
  return cloudConn;
}

export function WebUpload() {
  const { svc, rt, showToast } = useVault();
  const choices = uploadEmailChoices(svc);
  const [email, setEmail] = useState((svc.me?.email ?? choices[0] ?? '').toLowerCase());
  const [step, setStep] = useState<'email' | 'code' | 'mfa' | 'confirm' | 'busy' | 'done'>('email');
  const [code, setCode] = useState('');
  const [factorId, setFactorId] = useState('');
  const [target, setTarget] = useState<WebTarget | null>(null);
  const [mode, setMode] = useState<UploadMode>('merge');
  const [progress, setProgress] = useState('');
  const [result, setResult] = useState<UploadResult | null>(null);
  const [last, setLast] = useState<Last | null>(null);

  useEffect(() => {
    void kv.get(LAST_KEY).then((v) => v && setLast(JSON.parse(v)));
  }, []);

  if (!rt || rt.mode !== 'local' || !cloudConfigured()) return null;
  if (svc.me?.role !== 'admin') {
    return (
      <Card testID="web-upload">
        <H>Upload to web</H>
        <T sub>Only a family admin can upload this family to the web portal.</T>
      </Card>
    );
  }

  /** Signed in to the web account as the chosen email: look at what is online and ask to confirm. */
  const review = async () => {
    const st = await cloud().mfaStatus().catch(() => null);
    if (st?.needsCode && st.factorId) {
      setFactorId(st.factorId);
      setStep('mfa');
      return;
    }
    setTarget(await webTarget(svc, cloud()));
    setMode('merge');
    setStep('confirm');
  };

  const start = async () => {
    const e = checkUploadEmail(svc, email);
    setEmail(e);
    // Still signed in to this web account from an earlier upload: no new code needed.
    const u = await cloud().restore().catch(() => null);
    if (u?.email === e) return review();
    if (u) await cloud().signOut().catch(() => {});
    await cloud().requestOtp(e);
    setCode('');
    setStep('code');
  };

  const upload = async () => {
    setStep('busy');
    try {
      const mail = new EdgeFunctionTransport(`${apiBase()}/api`, () => cloud().accessToken());
      const bk = baseKey(svc.household!.id);
      const saved = await kv.get(bk).catch(() => null);
      const base: SyncBase | undefined = saved ? JSON.parse(saved) : undefined;
      const r = await uploadToWeb(svc, cloud(), { mode, mail, webUrl: webPortalUrl(), onProgress: setProgress, base });
      if (r.kind !== 'other') await kv.set(bk, JSON.stringify(r.base));
      const l = { email, at: new Date().toISOString(), householdId: r.householdId };
      await kv.set(LAST_KEY, JSON.stringify(l));
      setLast(l);
      setResult(r);
      setStep('done');
    } catch (e: any) {
      setStep('confirm');
      throw e;
    }
  };

  const local = { assets: svc.liveAssets().length, documents: svc.documents.filter((d) => !d.deletedAt).length };
  return (
    <Card testID="web-upload">
      <H>☁️ Upload to web</H>
      <T sub>{isDesktop() ? 'Your family is kept on this laptop.' : 'This family is kept in this browser.'} Upload copies it to your web account, so you can also open it at {webPortalUrl()} from any phone or computer. The first upload creates the web account and emails you the link and how to sign in. Your laptop copy stays here.</T>
      {rt.encryptedAtRest ? <T sub>🔒 On this laptop the vault is encrypted with a key that only your Windows account can unlock.</T> : null}
      {last ? <T sub testID="web-upload-last">Last upload: {formatLocalDateTime(last.at)} to {last.email}</T> : null}

      {step === 'email' ? (
        <>
          {choices.length > 1 ? <Chips label="Designated email (a family admin)" options={choices.map((c) => ({ id: c, label: c }))} value={email} onChange={setEmail} testID="upload-email-chips" /> : null}
          <Field label="Designated email" value={email} onChange={setEmail} keyboard="email-address" testID="upload-email" hint="The web account is made for this email. The link and sign-in steps are sent here." />
          <Btn icon="☁️" label="Upload to web" onPress={start} testID="upload-start" />
        </>
      ) : null}

      {step === 'code' ? (
        <>
          <T>We emailed a 6-digit code to {email}. Enter it to confirm the address and open (or create) your web account.</T>
          <Field label="6-digit code" value={code} onChange={setCode} keyboard="numeric" testID="upload-code" autoFocus />
          <Btn
            label="Confirm code"
            onPress={async () => {
              await cloud().verifyOtp(email, code);
              await review();
            }}
            testID="upload-verify"
          />
          <Btn kind="ghost" label="Use another email" onPress={() => setStep('email')} />
        </>
      ) : null}

      {step === 'mfa' ? (
        <>
          <T>This web account has 2-step sign-in. Enter the code from your authenticator app.</T>
          <Field label="App code" value={code} onChange={setCode} keyboard="numeric" testID="upload-mfa" />
          <Btn
            label="Confirm code"
            onPress={async () => {
              await cloud().mfaVerify(factorId, code);
              await review();
            }}
          />
        </>
      ) : null}

      {step === 'confirm' && target ? (
        <>
          {target.kind === 'new' ? (
            <T testID="upload-plan">No family online yet for {email}. Your web account's family “{svc.household!.name}” will be created with {local.assets} assets and {local.documents} documents from this laptop.</T>
          ) : target.kind === 'same' ? (
            <>
              <T testID="upload-plan">Your web family “{target.household!.name}” has {target.assets} assets and {target.documents} documents. This laptop has {local.assets} assets and {local.documents} documents.</T>
              <Chips
                label="What should happen to the web copy?"
                options={[
                  { id: 'merge', label: 'Merge (recommended)' },
                  { id: 'replace', label: 'Replace with laptop copy' },
                ]}
                value={mode}
                onChange={setMode}
                testID="upload-mode"
              />
              <T sub>{mode === 'merge' ? 'Laptop changes are copied up. Anything added on the web, or changed there since your last upload, is kept. Items deleted on either side stay deleted.' : 'The web copy becomes exactly the laptop copy. Assets and documents that exist only on the web are removed.'}</T>
            </>
          ) : (
            <T testID="upload-plan">{email} already has a family on the web, “{target.household!.name}” ({target.assets} assets). The {local.assets} assets and {local.documents} documents from this laptop will be added to it. Nothing online is removed.</T>
          )}
          <Btn icon="☁️" label={target.kind === 'new' ? 'Create web account and upload' : 'Upload now'} onPress={upload} testID="upload-confirm" />
          <Btn kind="ghost" label="Cancel" onPress={() => setStep('email')} />
        </>
      ) : null}

      {step === 'busy' ? <T testID="upload-progress">{progress || 'Uploading…'}</T> : null}

      {step === 'done' && result ? (
        <>
          <T bold testID="upload-done">
            {result.kind === 'new' ? 'Your web account is ready.' : 'Uploaded to your web account.'} {Object.values(result.counts).reduce((a, b) => a + b, 0)} items and {result.files} document files sent.
          </T>
          {result.emailed ? <T sub>We emailed {email} the web link and how to sign in (email + 6-digit code; no password).</T> : <T sub>The upload worked, but the email could not be sent{result.emailError ? `: ${result.emailError}` : ''}. Sign in at {webPortalUrl()} with {email}.</T>}
          {result.removed ? <T sub testID="upload-removed">{result.removed} item(s) were removed on the web.</T> : null}
          {result.keptNewerOnWeb ? <T sub>{result.keptNewerOnWeb} item(s) changed on the web since your last upload were kept.</T> : null}
          {result.conflicts ? <T sub testID="upload-conflicts">{result.conflicts} item(s) were changed on both the laptop and the web since your last upload. The later edit was kept; check them on the web.</T> : null}
          <Btn kind="secondary" icon="🌐" label="Open the web portal" onPress={() => { if (typeof window !== 'undefined') window.open(webPortalUrl(), '_blank'); }} />
          <Btn kind="ghost" label="Done" onPress={() => { setStep('email'); showToast('Upload finished'); }} />
        </>
      ) : null}

      {isDesktop() ? <Btn kind="ghost" small label="Use my web account in this app instead" onPress={() => switchStorage('web')} testID="use-web-account" /> : null}
    </Card>
  );
}
