// Cards on an asset's page opened from a nudge (plan sections 12d and 12e):
//  ?refresh=1         a focused "new balance" card (from the monthly refresh offer, quick actions or digest links)
//  ?action=maturity   what happened when an FD / RD / CD or policy matured (renewed, moved, closed)
//  ?saved=1           follow-up suggestions right after a new asset was saved
//  ?addDoc=<type>     a hint to add that document (e.g. Homeowners insurance)
import React, { useState } from 'react';
import { followUpsFor } from '../core/engagement';
import { maturityItem, maturityItems, resolveMaturity } from '../core/reminders';
import { Asset } from '../core/types';
import { currencySymbol, formatDate, formatMoney } from '../core/util';
import { useVault } from '../lib/VaultContext';
import { Btn, Card, Chips, DateField, Field, H, Row, T, useGo } from './ui';

export function RefreshValueCard({ a }: { a: Asset }) {
  const { svc, showToast } = useVault();
  const [value, setValue] = useState('');
  const [done, setDone] = useState(false);
  if (done || !svc.canEditAsset(a)) return null;
  const num = Number(value.replace(/[^\d.-]/g, ''));
  return (
    <Card testID="refresh-value-card">
      <H>🔄 Update the balance</H>
      <T sub raw>Now {formatMoney(a.currentValue, a.currency)}, set {formatDate(svc.valueAsOf(a).date.slice(0, 10))}</T>
      <Field label={`New balance (${currencySymbol(a.currency)})`} value={value} onChange={setValue} keyboard="numeric" autoFocus testID="refresh-one-value" />
      <Row wrap>
        <Btn small icon="✅" label="Save" disabled={!value.trim() || !Number.isFinite(num) || num < 0} testID="refresh-one-save" onPress={async () => { try { await svc.updateAsset(a.id, { currentValue: Math.round(num * 100) / 100 }); setDone(true); showToast('Saved. Family members will be emailed.'); } catch (e: any) { showToast(e?.message ?? String(e)); } }} />
        <Btn small kind="ghost" label="Still the same" testID="refresh-one-same" onPress={async () => { await svc.confirmValue(a.id); setDone(true); showToast('Value date updated'); }} />
      </Row>
    </Card>
  );
}

export function MaturityActionCard({ a, itemId }: { a: Asset; itemId?: string }) {
  const { svc, showToast } = useVault();
  const m = itemId ? maturityItem(svc, a.id, itemId) : maturityItems(svc, [a])[0];
  const [action, setAction] = useState<'renewed' | 'moved' | 'closed' | undefined>();
  const [newDate, setNewDate] = useState<string | undefined>();
  const [amount, setAmount] = useState(m ? String(m.amount) : '');
  const [to, setTo] = useState<string | undefined>();
  const [done, setDone] = useState<string | null>(null);
  if (done) return <Card testID="maturity-done"><T bold>✅ {done}</T></Card>;
  if (!m || !svc.canEditAsset(a)) return null;
  const targets = svc.visibleAssets().filter((x) => x.id !== a.id && !x.deletedAt && !svc.isLiability(x) && svc.canEditAsset(x) && ['bank', 'cash', 'demat', 'mutual_fund'].includes(x.categoryId));
  const amt = Number(amount.replace(/[^\d.-]/g, ''));
  const save = async () => {
    try {
      const r = await resolveMaturity(svc, a.id, m.itemId, action!, { newDate, amount: Number.isFinite(amt) ? amt : undefined, toAssetId: to });
      setDone(action === 'renewed' ? `Renewed until ${formatDate(newDate!)}` : action === 'moved' ? `Moved to ${r.target?.title}` : 'Marked as closed');
      showToast('Saved. Family members will be emailed.');
    } catch (e: any) {
      showToast(e?.message ?? String(e));
    }
  };
  return (
    <Card testID="maturity-action">
      <H>⏰ {m.title} {m.daysLeft < 0 ? 'matured' : m.daysLeft === 0 ? 'matures today' : `matures ${formatDate(m.date)}`}</H>
      <T sub raw>{m.kind} · {formatMoney(m.amount, a.currency)} · {formatDate(m.date)}. What happened to it?</T>
      <Chips
        options={[
          { id: 'renewed', label: '🔁 Renewed' },
          { id: 'moved', label: '➡️ Moved to another account' },
          { id: 'closed', label: '✅ Closed / Redeemed' },
        ]}
        value={action}
        onChange={(v) => setAction(v as any)}
        testID="maturity-choice"
      />
      {action === 'renewed' ? <DateField label="New maturity date" value={newDate} onChange={setNewDate} testID="maturity-new-date" /> : null}
      {action ? <Field label={`Amount (${currencySymbol(a.currency)})`} value={amount} onChange={setAmount} keyboard="numeric" testID="maturity-amount" /> : null}
      {action === 'moved' ? (targets.length ? <Chips label="Moved to" options={targets.map((x) => ({ id: x.id, label: x.title }))} value={to} onChange={setTo} testID="maturity-target" /> : <T sub>Add the account it went to first.</T>) : null}
      {action ? <Btn icon="💾" label="Save" disabled={(action === 'renewed' && !newDate) || (action === 'moved' && !to)} testID="maturity-save" onPress={save} /> : null}
    </Card>
  );
}

export function FollowUpChips({ a }: { a: Asset }) {
  const { svc } = useVault();
  const go = useGo();
  const [hidden, setHidden] = useState(false);
  const items = followUpsFor(svc, a);
  if (hidden || !items.length) return null;
  return (
    <Card testID="follow-ups">
      <T bold>Saved. Want to add what usually goes with it?</T>
      <Row wrap>
        {items.map((f) => (
          <Btn key={f.id} small kind="secondary" label={f.label} testID={`follow-${f.id}`} onPress={() => go(f.path, f.params)} />
        ))}
        <Btn small kind="ghost" label="Not now" onPress={() => setHidden(true)} />
      </Row>
    </Card>
  );
}

export function AddDocHint({ docType }: { docType: string }) {
  return (
    <Card testID="add-doc-hint">
      <T bold raw>📎 Add the {docType} below: attach the policy or declaration page under Documents.</T>
    </Card>
  );
}
