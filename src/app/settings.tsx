import React, { useEffect, useState } from 'react';
import { Btn, Card, Chips, Field, H, Row, Screen, T, Toggle, useGo } from '../components/ui';
import { CURRENCIES, currencySymbol, formatDateTime, formatMoney } from '../core/util';
import { aiEngine, aiEngineLabel, aiHelpOn, setAiHelp } from '../lib/ai';
import type { AiEngine } from '../core/aiFill';
import { LANGUAGES, t } from '../lib/i18n';
import { confirmAsync } from '../lib/platform';
import { wipeLocalData } from '../lib/runtime';
import { useVault } from '../lib/VaultContext';

export default function Settings() {
  const { svc, rt, signOut, showToast } = useVault();
  const go = useGo();
  const s = svc.household!.settings;
  const isAdmin = svc.me?.role === 'admin';
  const [threshold, setThreshold] = useState(s.secondAdminThreshold != null ? String(s.secondAdminThreshold) : '');
  // Exchange rates for the currencies this family's assets are held in (1 unit = x family currency).
  const used = [...new Set(['USD', 'INR', ...svc.assets.map((a) => a.currency)])].filter((c) => c && c !== s.baseCurrency).slice(0, 6);
  const [rates, setRates] = useState<Record<string, string>>(Object.fromEntries(used.map((c) => [c, s.fxRates[c] != null ? String(+s.fxRates[c].toPrecision(6)) : ''])));
  useEffect(() => {
    setRates(Object.fromEntries(used.map((c) => [c, s.fxRates[c] != null ? String(+s.fxRates[c].toPrecision(6)) : ''])));
    setThreshold(s.secondAdminThreshold != null ? String(s.secondAdminThreshold) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.baseCurrency]);
  const approvals = svc.pendingApprovals();
  const failed = svc.failedEmails();
  return (
    <Screen title={t('settings')}>
      <Card>
        <H>Signed in</H>
        <T>{svc.me?.name} · {svc.me?.email} · {svc.me?.role === 'admin' ? 'Admin' : 'Adult'}</T>
        <T sub>Backend: {rt?.mode === 'supabase' ? 'Supabase cloud' : 'Offline on this device (emails go to the Dev Mailbox)'}</T>
      </Card>
      {approvals.length ? (
        <Card testID="approvals">
          <H>Approvals waiting</H>
          {approvals.map((a) => (
            <Card key={a.id}>
              <T bold>{svc.memberName(a.requestedBy)} wants to {a.kind === 'delete_asset' ? 'delete' : 'remove'} “{a.targetTitle}”</T>
              <T sub>{formatDateTime(a.requestedAt)}</T>
              {isAdmin && a.requestedBy !== svc.me?.id ? (
                <Row>
                  <Btn small label="Approve" onPress={async () => { await svc.decideApproval(a.id, true); }} />
                  <Btn small kind="ghost" label="Reject" onPress={async () => { await svc.decideApproval(a.id, false); }} />
                </Row>
              ) : (
                <T sub>Needs a different admin.</T>
              )}
            </Card>
          ))}
        </Card>
      ) : null}
      {isAdmin && failed.length ? (
        <Card>
          <H>Failed emails</H>
          {failed.map((e) => (
            <Card key={e.id}>
              <T bold>{e.subject}</T>
              <T sub>To {e.to.join(', ')} · {e.attempts} attempts · {e.lastError}</T>
              <Btn small kind="secondary" label="Retry" onPress={() => svc.resendEmail(e.id)} />
            </Card>
          ))}
        </Card>
      ) : null}
      <Card>
        <H>{t('display')}</H>
        <Chips label={t('theme')} options={[{ id: 'system', label: 'Automatic' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }]} value={s.theme} onChange={(v) => svc.setLocalPreference({ theme: v as any })} testID="theme" />
        <Chips label={t('language')} options={LANGUAGES} value={s.language} onChange={(v) => svc.setLocalPreference({ language: v as any })} testID="language" />
        <Toggle label="Simple mode: bigger text and buttons, fewer choices" value={!!s.simple} onChange={(v) => svc.setLocalPreference({ simple: v })} testID="simple-mode" />
        <AiHelp />
        <T sub>Dates are shown as DD-MM-YYYY. Amounts are shown in the family currency, e.g. {formatMoney(1234567)}.</T>
      </Card>
      {isAdmin ? (
        <Card>
          <H>Household</H>
          <Btn kind="secondary" icon="👤" label="Add family member" onPress={() => go('/member/edit')} />
          <Btn kind="secondary" icon="🧩" label="Custom categories" onPress={() => go('/categories')} />
          <Btn kind="secondary" icon="🧭" label="Guided setup" onPress={() => go('/setup')} testID="go-setup" />
          <Btn kind="secondary" icon="🤝" label="Nominee hand-over" onPress={() => go('/handover')} testID="go-handover" />
          <Chips
            label="Remind me to back up every"
            options={[{ id: '0', label: 'Off' }, { id: '30', label: 'Month' }, { id: '90', label: '3 months' }]}
            value={String(svc.backupStatus().everyDays)}
            onChange={(v) => svc.setBackupEvery(Number(v))}
            testID="backup-every"
          />
          <Chips
            label={t('currency')}
            options={CURRENCIES.map((x) => ({ id: x, label: `${currencySymbol(x)} ${x}`.replace(/^(\S+) \1$/, '$1') }))}
            value={s.baseCurrency}
            testID="base-currency"
            onChange={async (v) => {
              try {
                await svc.setBaseCurrency(v);
                showToast(`Family currency is now ${v}. Totals are converted at your exchange rates.`);
              } catch (e: any) {
                showToast(e?.message ?? String(e));
              }
            }}
          />
          <Field label={`Second admin must approve deleting assets worth more than (${currencySymbol()}, blank = off)`} value={threshold} onChange={(v) => setThreshold(v.replace(/\D/g, ''))} keyboard="numeric" testID="threshold" />
          {used.map((c) => (
            <Field key={c} label={`${c} rate (${currencySymbol()} per 1 ${c})`} value={rates[c] ?? ''} onChange={(v) => setRates({ ...rates, [c]: v.replace(/[^0-9.]/g, '') })} keyboard="numeric" testID={`rate-${c}`} />
          ))}
          <Btn
            label="Save household settings"
            onPress={async () => {
              await svc.updateSettings({ secondAdminThreshold: threshold ? Number(threshold) : null, fxRates: { ...s.fxRates, ...Object.fromEntries(Object.entries(rates).filter(([, v]) => Number(v) > 0).map(([c, v]) => [c, Number(v)])) } });
              showToast('Saved');
            }}
          />
        </Card>
      ) : null}
      <Card>
        <H>Security</H>
        <T sub>Sign-in with a one-time code emailed to you (or your Google / Gmail account) · documents encrypted on the device (AES-256-GCM) · each family's data kept separate by the server · screenshots blocked on Android.</T>
      </Card>
      <Card>
        <H>Privacy (DPDP Act 2023)</H>
        <T sub>Your data is used only to track your family's assets. No ads, no third-party sharing, no medical data. Export everything any time from Export & import.</T>
        <Btn kind="secondary" icon="📤" label="Export my data" onPress={() => go('/exports')} />
        <Btn
          kind="danger"
          label="Delete all data from this device"
          onPress={async () => {
            if (!(await confirmAsync('Delete local data?', 'Removes the vault, documents and keys from this device. Cloud data (if any) is not affected.', 'Delete'))) return;
            await svc.signOut();
            await wipeLocalData();
            if (typeof window !== 'undefined' && (window as any).location) (window as any).location.reload();
          }}
        />
      </Card>
      <Btn kind="ghost" label={t('logOut')} onPress={signOut} testID="sign-out" />
    </Screen>
  );
}

/** AI help: Claude when the server has a key, else an on-device model, else rules only. */
function AiHelp() {
  const [on, setOn] = useState(aiHelpOn());
  const [engine, setEngine] = useState<AiEngine | undefined>();
  useEffect(() => {
    let live = true;
    aiEngine().then((e) => live && setEngine(e));
    return () => {
      live = false;
    };
  }, [on]);
  return (
    <>
      <Toggle
        label="AI help: understand sentences, documents and statements"
        value={on}
        onChange={(v) => {
          setAiHelp(v);
          setOn(v);
        }}
        testID="ai-help"
      />
      <T sub testID="ai-engine">{engine ? aiEngineLabel(engine) : '…'}</T>
      <T sub>If the app owner has added an AI key on the server (Claude by Anthropic, or GitHub Models), the text is sent there to be understood and is not stored. Otherwise a small AI model (Google's MobileBERT) runs in your browser, about 25 MB, downloaded once. Built-in rules always check the AI's answer, and the AI never updates a balance without your OK.</T>
    </>
  );
}
