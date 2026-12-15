import React, { useEffect, useState } from 'react';
import { Btn, Card, Chips, Field, H, Row, Screen, T, Toggle, useGo } from '../components/ui';
import { ForwardingCard } from '../components/ForwardingCard';
import { CURRENCIES, currencySymbol, formatDate, formatLocalDateTime, formatMoney } from '../core/util';
import { currentProfile, REGION_CODES, REGIONS, RegionCode, regionOverride } from '../core/region';
import { saveRegionOverride } from '../lib/region';
import { aiEngine, aiEngineLabel, aiHelpOn, setAiHelp } from '../lib/ai';
import type { AiEngine } from '../core/aiFill';
import { LANGUAGES, t } from '../lib/i18n';
import { confirmAsync } from '../lib/platform';
import { wipeLocalData } from '../lib/runtime';
import { useVault } from '../lib/VaultContext';
import { SecuritySettings } from '../components/Security';
import { WebUpload } from '../components/WebUpload';
import { fetchLiveRates, RATE_SOURCE_NAME } from '../core/rates';
import { tr, trf } from '../lib/i18n';
import { useLocalSearchParams } from 'expo-router';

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
  const p = useLocalSearchParams<{ tab?: string }>();
  // One long page split into four sections: You / Household / Security / Data.
  const [tab, setTab] = useState<'you' | 'household' | 'security' | 'data'>((p.tab as any) ?? 'you');
  const mr = s.metalRates ?? {};
  const [metal, setMetal] = useState<Record<string, string>>({});
  const mv = (k: keyof typeof mr) => metal[k] ?? (mr[k] != null ? String(mr[k]) : '');
  return (
    <Screen title={t('settings')}>
      <Chips
        options={[
          { id: 'you', label: '👤 You' },
          ...(isAdmin ? [{ id: 'household', label: '🏠 Household' }] : []),
          { id: 'security', label: '🔐 Security' },
          { id: 'data', label: '💾 Data' },
        ]}
        value={tab}
        onChange={(v) => setTab(v as any)}
        testID="settings-tab"
      />
      {tab === 'you' ? (
        <Card>
          <H>Signed in</H>
          <T>{svc.me?.name} · {svc.me?.email} · {svc.me?.role === 'admin' ? 'Admin' : 'Adult'}</T>
          <T sub>Backend: {rt?.mode === 'supabase' ? 'Web account (Supabase cloud)' : rt?.storage === 'laptop' && rt.encryptedAtRest ? 'On this laptop, encrypted (Settings > Data > Upload to web copies it to your web account)' : 'Offline on this device (emails go to Sample emails)'}</T>
        </Card>
      ) : null}
      {approvals.length ? (
        <Card testID="approvals">
          <H>Approvals waiting</H>
          {approvals.map((a) => (
            <Card key={a.id}>
              <T bold>{svc.memberName(a.requestedBy)} wants to {a.kind === 'delete_asset' ? 'delete' : 'remove'} “{a.targetTitle}”</T>
              <T sub>{formatLocalDateTime(a.requestedAt)}</T>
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
      {isAdmin && failed.length && tab === 'data' ? (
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
      {tab === 'you' ? (
      <Card>
        <H>{t('display')}</H>
        <Chips label={t('theme')} options={[{ id: 'system', label: 'Automatic' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }]} value={s.theme} onChange={(v) => svc.setLocalPreference({ theme: v as any })} testID="theme" />
        <Chips label={t('language')} options={LANGUAGES} value={s.language} onChange={(v) => svc.setLocalPreference({ language: v as any })} testID="language" />
        <Toggle label="Simple mode: bigger text and buttons, fewer choices" value={!!s.simple} onChange={(v) => svc.setLocalPreference({ simple: v })} testID="simple-mode" />
        <AiHelp />
        <DeviceRegion />
      </Card>
      ) : null}
      {isAdmin && tab === 'household' ? (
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
          <FamilyRegion />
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
          {s.fxUpdatedAt ? (
            <T sub testID="fx-updated" raw>
              {tr('Rates fetched')} {formatLocalDateTime(s.fxUpdatedAt)} · {s.fxSource}
            </T>
          ) : null}
          <Btn
            small
            kind="secondary"
            icon="🌐"
            label="Get today's exchange rates"
            testID="fetch-fx"
            onPress={async () => {
              const live = await fetchLiveRates(s.baseCurrency, [...new Set([...CURRENCIES, ...svc.assets.map((a) => a.currency)])]);
              await svc.setLiveFxRates(live.fx, `${RATE_SOURCE_NAME}, ${live.date}`);
              setRates(Object.fromEntries(used.map((c) => [c, live.fx[c] != null ? String(+live.fx[c].toPrecision(6)) : rates[c] ?? ''])));
              showToast('Exchange rates updated');
            }}
          />
          <Btn
            label="Save household settings"
            onPress={async () => {
              await svc.updateSettings({ secondAdminThreshold: threshold ? Number(threshold) : null, fxRates: { ...s.fxRates, ...Object.fromEntries(Object.entries(rates).filter(([, v]) => Number(v) > 0).map(([c, v]) => [c, Number(v)])) } });
              showToast('Saved');
            }}
          />
        </Card>
      ) : null}
      {isAdmin && tab === 'household' ? <ForwardingCard /> : null}
      {isAdmin && tab === 'household' ? (
        <Card testID="metal-rates">
          <H>Gold, silver and diamond rates</H>
          <T sub>Jewellery is valued from its weight × purity × today's rate, and diamonds from carats × rate. Rates are per gram (per carat for diamonds) in the family currency. Shop rates include making charges and taxes, so type your jeweller's rate if you prefer.</T>
          {(
            [
              ['gold24', 'Gold 24K (per gram)'],
              ['silver', 'Silver (per gram)'],
              ['platinum', 'Platinum (per gram)'],
              ['diamondPerCarat', 'Natural diamond (per carat)'],
              ['labDiamondPerCarat', 'Lab-grown diamond (per carat)'],
            ] as const
          ).map(([k, label]) => (
            <Field key={k} label={`${label} ${currencySymbol()}`} value={mv(k)} onChange={(v) => setMetal({ ...metal, [k]: v.replace(/[^0-9.]/g, '') })} keyboard="numeric" testID={`metal-${k}`} />
          ))}
          {mr.updatedAt ? (
            <T sub raw>
              {tr('Last updated')} {formatLocalDateTime(mr.updatedAt)}
              {mr.source ? ` · ${mr.source}` : ''}
            </T>
          ) : null}
          <Row wrap>
            <Btn
              small
              kind="secondary"
              icon="🌐"
              label="Get today's spot prices"
              testID="fetch-metals"
              onPress={async () => {
                const live = await fetchLiveRates(s.baseCurrency, []);
                setMetal({ ...metal, ...Object.fromEntries(Object.entries(live.metals).filter(([, v]) => v).map(([k, v]) => [k, String(v)])) });
                showToast('Spot prices filled in. Check them, then save.');
              }}
            />
            <Btn
              small
              label="Save rates and re-value jewellery"
              testID="save-metals"
              onPress={async () => {
                const keys = ['gold24', 'silver', 'platinum', 'diamondPerCarat', 'labDiamondPerCarat'] as const;
                const next = Object.fromEntries(keys.filter((k) => Number(mv(k)) > 0).map((k) => [k, Number(mv(k))]));
                await svc.setMetalRates({ ...next, source: Object.keys(metal).length ? 'Entered or fetched today' : mr.source });
                const n = await svc.revalueFromRates();
                setMetal({});
                showToast(`Rates saved. ${n} item(s) re-valued.`);
              }}
            />
          </Row>
        </Card>
      ) : null}
      {tab === 'security' ? <SecuritySettings /> : null}
      {tab === 'data' ? <WebUpload /> : null}
      {tab === 'data' ? (
      <Card>
        <H>Privacy (DPDP Act 2023)</H>
        <T sub>Your data is used only to track your family's assets. No ads, no third-party sharing, no medical data. Export everything any time from Export & import.</T>
        <Btn kind="secondary" icon="📤" label="Export my data" onPress={() => go('/exports')} />
        <Btn kind="secondary" icon="📥" label="Download everything (Excel)" onPress={() => go('/exports')} testID="settings-export-everything" />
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
      ) : null}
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
      <T sub>If the app owner has added an AI key on the server (Claude by Anthropic, or GitHub Models), the text is sent there to be understood and is not stored. Otherwise a small AI model (Microsoft's MiniLM) runs in your browser, about 25 MB, downloaded once. Built-in rules always check the AI's answer, and the AI never updates a balance without your OK.</T>
    </>
  );
}

/** Settings > You: how dates and numbers look on THIS device (follows the family unless changed here). */
function DeviceRegion() {
  const { svc, showToast } = useVault();
  const [over, setOver] = useState<RegionCode | 'family'>(regionOverride() ?? 'family');
  const fam = REGIONS[svc.region];
  const prof = currentProfile();
  return (
    <>
      <Chips
        label="Dates and numbers on this device"
        options={[{ id: 'family', label: trf('Same as family ({region})', { region: `${fam.flag} ${tr(fam.label)}` }) }, ...REGION_CODES.map((r) => ({ id: r, label: `${REGIONS[r].flag} ${REGIONS[r].label}` }))]}
        value={over}
        testID="device-region"
        onChange={async (v) => {
          setOver(v as any);
          await saveRegionOverride(v === 'family' ? undefined : (v as RegionCode));
          svc.changed();
          showToast(v === 'family' ? 'This device follows the family region' : trf('This device shows dates as {format}', { format: REGIONS[v as RegionCode].dateFormat }));
        }}
      />
      <T sub testID="region-sample">{trf('Dates are shown as {format}, e.g. {date}. Amounts are shown in the family currency, e.g. {amount}.', { format: prof.dateFormat, date: formatDate('2026-12-31'), amount: formatMoney(1234567) })}</T>
    </>
  );
}

/** Settings > Household (admins): the family's region. Moves the family currency to the region's currency too. */
function FamilyRegion() {
  const { svc, showToast } = useVault();
  const [keep, setKeep] = useState(false);
  return (
    <>
      <Chips
        label="Family region"
        options={REGION_CODES.map((r) => ({ id: r, label: `${REGIONS[r].flag} ${REGIONS[r].label}` }))}
        value={svc.region}
        testID="family-region"
        onChange={async (v) => {
          await svc.setRegion(v as RegionCode, { keepCurrency: keep });
          const p = REGIONS[v as RegionCode];
          showToast(trf('Region is now {region}: dates as {format}, family currency {currency}', { region: tr(p.label), format: p.dateFormat, currency: svc.household!.settings.baseCurrency }));
        }}
      />
      <Toggle label="Keep the current family currency when the region changes" value={keep} onChange={setKeep} testID="region-keep-currency" />
      <T sub>Region sets how dates and numbers look for everyone, which ID fields are offered (SSN last 4 and state ID in the US; PAN and Aadhaar in India) and the time zone of family emails. Each member can still change how dates look on their own device.</T>
    </>
  );
}
