// Monthly balance refresh (plan section 12d): one card per bank, cash or loan balance that is over a month old.
// Type the new figure, or confirm it is unchanged, then "Update & Next". Everything is saved at the end and the
// family gets one email with all the changes.
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Btn, Card, Empty, Field, H, Progress, Row, Screen, T } from '../components/ui';
import { finishRefresh, RefreshStep, staleItems } from '../core/engagement';
import { currencySymbol, formatDate, formatMoney } from '../core/util';
import { useVault } from '../lib/VaultContext';

export default function Refresh() {
  const { svc, showToast } = useVault();
  const router = useRouter();
  const { only } = useLocalSearchParams<{ only?: string }>();
  const items = useMemo(() => staleItems(svc, 30, only === 'loans' ? 'loans' : undefined), []); // fixed list for this run
  const [i, setI] = useState(0);
  const [steps, setSteps] = useState<RefreshStep[]>([]);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);

  const finish = async (all: RefreshStep[]) => {
    setBusy(true);
    try {
      const r = await finishRefresh(svc, all);
      showToast(`${r.changed} updated, ${r.confirmed} still right${r.skipped ? `, ${r.skipped} skipped` : ''}. The family gets one email.`);
      router.back();
    } catch (e: any) {
      showToast(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };
  const next = (step: RefreshStep) => {
    const all = [...steps, step];
    setSteps(all);
    setValue('');
    if (i + 1 >= items.length) void finish(all);
    else setI(i + 1);
  };

  if (!items.length) {
    return (
      <Screen title="Refresh balances">
        <Empty text="Every bank, cash and loan balance was updated in the last month." />
      </Screen>
    );
  }
  const cur = items[i];
  const num = Number(value.replace(/[^\d.-]/g, ''));
  return (
    <Screen title="Refresh balances">
      <T sub testID="refresh-progress" raw>
        {i + 1} of {items.length}
      </T>
      <Progress percent={(i / items.length) * 100} />
      <Card testID={`refresh-card-${cur.asset.id}`}>
        <H>{cur.asset.title}</H>
        <T sub raw>
          Now {formatMoney(cur.asset.currentValue, cur.asset.currency)} · last set {formatDate(svc.valueAsOf(cur.asset).date)} ({cur.days} days ago)
        </T>
        <Field label={`New balance (${currencySymbol(cur.asset.currency)})`} value={value} onChange={setValue} keyboard="numeric" autoFocus testID="refresh-value" />
        <Row wrap>
          <Btn icon="✅" label="Update & Next" busy={busy} disabled={!value.trim() || !Number.isFinite(num)} testID="refresh-next" onPress={() => next({ assetId: cur.asset.id, value: num })} />
          <Btn kind="secondary" label="Still the same" busy={busy} testID="refresh-same" onPress={() => next({ assetId: cur.asset.id, same: true })} />
          <Btn kind="ghost" label="Skip" busy={busy} testID="refresh-skip" onPress={() => next({ assetId: cur.asset.id, skip: true })} />
        </Row>
      </Card>
    </Screen>
  );
}
