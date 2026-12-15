import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Linking, View } from 'react-native';
import { DocumentList } from '../../components/DocumentList';
import { Badge, Btn, Card, Chips, DateField, Empty, Field, H, Money, Row, Screen, Spark, T, useGo, useMoney } from '../../components/ui';
import { ShareCard } from '../../components/ShareCard';
import { AddDocHint, FollowUpChips, MaturityActionCard, RefreshValueCard } from '../../components/AssetNudges';
import { NO_NOMINEE } from '../../core/categories';
import { tr } from '../../lib/i18n';
import { loanInterestAccrued } from '../../core/service';
import { formatDate, formatLocalDateTime, formatMoney, istDateString, mask } from '../../core/util';
import { confirmAsync } from '../../lib/platform';
import { useVault } from '../../lib/VaultContext';

export default function AssetDetail() {
  const { svc, showToast } = useVault();
  const { id, refresh, action, item, saved, addDoc } = useLocalSearchParams<{ id: string; refresh?: string; action?: string; item?: string; saved?: string; addDoc?: string }>();
  const go = useGo();
  const router = useRouter();
  const a = svc.asset(id);
  const [moveTo, setMoveTo] = useState<string | undefined>();
  const [rep, setRep] = useState({ amount: '', date: istDateString(svc.now()) as string | undefined });
  if (!a || !svc.canViewAsset(a)) return <Screen title="Asset"><Empty text="This asset is not available." /></Screen>;
  const cat = svc.categoryFor(a)!;
  const canEdit = svc.canEditAsset(a) && !a.deletedAt;
  const isLoan = a.categoryId.startsWith('loan_');
  const money = useMoney();
  const debt = svc.isLiability(a);
  const asOf = svc.valueAsOf(a);
  const gain = svc.gain(a);
  const est = svc.estimateValue(a);
  const loans = svc.loansAgainst(a.id);
  const history = svc.activity.filter((e) => e.entityId === a.id || (e.entityType === 'document' && svc.documents.find((d) => d.id === e.entityId)?.parentId === a.id)).slice(0, 15);

  return (
    <Screen title={a.title}>
      {a.deletedAt ? (
        <Card>
          <T bold>🗑️ This asset is in Recently Deleted.</T>
          <Btn label="Restore" onPress={async () => { await svc.restoreAsset(a.id); showToast('Restored'); }} testID="restore-asset" />
        </Card>
      ) : null}
      <Card>
        <T sub bold>
          {cat.icon} {cat.label}
        </T>
        <T size={22} bold testID="asset-heading">{a.title}</T>
        {debt ? <T sub bold>Still owed</T> : null}
        <Money value={a.currentValue} currency={a.currency} size={28} bold testID="asset-value-display" color={debt ? '#B3261E' : undefined} />
        {a.currency !== svc.household?.settings.baseCurrency ? <T sub raw>≈ {money(svc.valueInBase(a))}</T> : null}
        <Row wrap>
          <T sub testID="value-as-of" raw>
            {tr('Value as of')} {formatDate(asOf.date.slice(0, 10))}
            {asOf.days > 0 ? ` (${asOf.days} ${tr('days ago')})` : ''}
          </T>
          {canEdit && asOf.days >= 30 ? <Btn small kind="ghost" label="Still right" testID="confirm-value" onPress={async () => { await svc.confirmValue(a.id); showToast('Value date updated'); }} /> : null}
        </Row>
        {gain ? (
          <T bold color={gain.amount >= 0 ? '#1E7B34' : '#B3261E'} testID="asset-gain" raw>
            {gain.amount >= 0 ? '▲' : '▼'} {money(Math.abs(gain.amount))} ({gain.amount >= 0 ? '+' : ''}
            {gain.percent}%) {tr('since it was acquired')}
            {gain.perYear != null ? ` · ${gain.perYear}% ${tr('a year')}` : ''}
          </T>
        ) : null}
        {loans.length ? (
          <T sub testID="equity" raw>
            {tr('Loans against it')}: {money(loans.reduce((t, l) => t + svc.valueInBase(l), 0))} · {tr('your equity')} {money(svc.valueInBase(a) - loans.reduce((t, l) => t + svc.valueInBase(l), 0))}
          </T>
        ) : null}
        <Row wrap>
          {a.owners.map((o) => (
            <Badge key={o.memberId} label={`${svc.memberName(o.memberId)} ${o.percent}%`} />
          ))}
          {a.acquisitionType ? <Badge label={`${a.acquisitionType}${a.acquiredFrom ? ` from ${a.acquiredFrom}` : ''}`} /> : null}
          {NO_NOMINEE.includes(a.categoryId) ? null : a.nominee ? <Badge label={`Nominee: ${a.nominee}`} tone="ok" /> : <Badge label="No nominee" tone="warn" />}
        </Row>
      </Card>
      {canEdit && refresh === '1' ? <RefreshValueCard a={a} /> : null}
      {canEdit && action === 'maturity' ? <MaturityActionCard a={a} itemId={item} /> : null}
      {canEdit && saved === '1' ? <FollowUpChips a={a} /> : null}
      {canEdit && addDoc ? <AddDocHint docType={String(addDoc)} /> : null}

      {est && Math.abs(est.value - svc.valueInBase(a)) >= 1 ? (
        <Card testID="estimate-card">
          <T bold raw>
            ✨ {tr("At today's rate")}: {money(est.value)}
          </T>
          <T sub raw>{est.basis}</T>
          {canEdit ? <Btn small kind="secondary" label="Use this value" testID="use-estimate" onPress={async () => { await svc.updateAsset(a.id, { currentValue: est.value }); showToast('Value updated from today’s rate'); }} /> : null}
        </Card>
      ) : null}

      {loans.length || (debt && a.linkedAssetIds?.length) ? (
        <Card testID="linked-loans">
          <H>{debt ? 'Secured against' : 'Loans against this'}</H>
          {(debt ? (a.linkedAssetIds ?? []).map((x) => svc.asset(x)).filter(Boolean) : loans).map((x) => (
            <Btn key={x!.id} kind="ghost" icon={debt ? '🏠' : '🧾'} label={`${x!.title} · ${money(svc.valueInBase(x!))}`} onPress={() => go(`/asset/${x!.id}`)} />
          ))}
        </Card>
      ) : null}

      <DocumentList parentType="asset" parentId={a.id} recommended={cat.recommendedDocs} canEdit={canEdit} notNeeded={svc.notNeededDocs(a)} />

      <Card>
        <H>Details</H>
        {cat.fields.map((f) => {
          const v = a.fields[f.key];
          if (v === undefined || v === '') return null;
          const shown = f.sensitive || f.type === 'last4' ? mask(String(v)) : f.type === 'date' ? formatDate(String(v)) : f.type === 'currency' ? formatMoney(Number(v)) : String(v);
          return (
            <Row key={f.key} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <T sub style={{ flex: 1 }}>{f.label}</T>
              <T color={f.type === 'link' ? '#3B82C4' : undefined} style={{ flex: 1.4, textAlign: 'right' }}>{shown}</T>
            </Row>
          );
        })}
        {a.acquisitionValue != null ? <Row style={{ justifyContent: 'space-between' }}><T sub>Acquisition value</T><T>{formatMoney(a.acquisitionValue, a.currency)}</T></Row> : null}
        {a.acquisitionDate ? <Row style={{ justifyContent: 'space-between' }}><T sub>Acquired on</T><T>{formatDate(a.acquisitionDate)}</T></Row> : null}
        {a.notes ? <T>📝 {a.notes}</T> : null}
        {a.tags.length ? <Row wrap>{a.tags.map((t) => <Badge key={t} label={`#${t}`} />)}</Row> : null}
        {[...a.links, ...cat.fields.filter((f) => f.type === 'link' && a.fields[f.key]).map((f) => String(a.fields[f.key]))].map((l) => (
          <Btn key={l} small kind="ghost" icon="🔗" label={l.replace(/^https?:\/\//, '').slice(0, 40)} onPress={() => Linking.openURL(/^https?:/.test(l) ? l : `https://${l}`)} />
        ))}
      </Card>

      {a.subItems?.length ? (
        <Card>
          <H>Fixed / recurring deposits</H>
          {a.subItems.map((s) => (
            <Row key={s.id} style={{ justifyContent: 'space-between' }}>
              <T>{s.kind} · {s.label}{s.maturityDate ? ` · matures ${formatDate(s.maturityDate)}` : ''}</T>
              <T bold>{formatMoney(s.amount)}</T>
            </Row>
          ))}
        </Card>
      ) : null}

      {a.linkedAssetIds?.length && !debt ? (
        <Card>
          <H>Locker contents</H>
          {a.linkedAssetIds.map((lid) => {
            const x = svc.asset(lid);
            return x ? <Btn key={lid} kind="ghost" label={x.title} onPress={() => go(`/asset/${lid}`)} /> : null;
          })}
        </Card>
      ) : null}

      {isLoan ? (
        <Card>
          <H>Repayments</H>
          <Row style={{ justifyContent: 'space-between' }}><T sub>Amount lent</T><T>{formatMoney(Number(a.fields.principal ?? 0))}</T></Row>
          <Row style={{ justifyContent: 'space-between' }}><T sub>Outstanding (auto)</T><T bold testID="loan-outstanding">{formatMoney(a.currentValue)}</T></Row>
          <Row style={{ justifyContent: 'space-between' }}><T sub>Interest accrued to date (simple)</T><T>{formatMoney(loanInterestAccrued(a, istDateString(svc.now())))}</T></Row>
          {(a.repayments ?? []).map((r) => (
            <Row key={r.id} style={{ justifyContent: 'space-between' }}>
              <T>{formatDate(r.date)} {r.note ? `· ${r.note}` : ''}</T>
              <T>{formatMoney(r.amount)}</T>
            </Row>
          ))}
          {canEdit ? (
            <Row wrap>
              <View style={{ flexGrow: 1, flexBasis: 140 }}>
                <Field label="Repayment amount" value={rep.amount} onChange={(v) => setRep({ ...rep, amount: v.replace(/[^0-9.]/g, '') })} keyboard="numeric" testID="repay-amount" />
              </View>
              <View style={{ flexGrow: 1, flexBasis: 160 }}>
                <DateField label="Date" value={rep.date} onChange={(v) => setRep({ ...rep, date: v })} />
              </View>
              <Btn
                label="Add repayment"
                testID="add-repayment"
                onPress={async () => {
                  await svc.addRepayment(a.id, { amount: Number(rep.amount), date: rep.date ?? istDateString(svc.now()) });
                  setRep({ ...rep, amount: '' });
                }}
              />
            </Row>
          ) : null}
        </Card>
      ) : null}

      {a.valueHistory.length > 1 ? (
        <Card>
          <H>Value history</H>
          <Spark values={a.valueHistory.map((v) => v.value)} />
          {a.valueHistory.slice(-8).reverse().map((v, i) => (
            <Row key={v.date + i} style={{ justifyContent: 'space-between' }}>
              <T sub raw>{formatDate(v.date)}</T>
              <T raw>{money(v.value, a.currency)}</T>
            </Row>
          ))}
        </Card>
      ) : null}

      <Card>
        <H>Activity</H>
        {history.map((e) => (
          <T key={e.id} sub testID="asset-activity-line" raw>
            {[formatLocalDateTime(e.at), `${svc.memberName(e.actorId)} ${tr(ACTION_WORD[e.action] ?? e.action)} ${e.entityType === 'document' ? tr('document') : ''} “${e.entityTitle}”`.replace(/\s+/g, ' '), e.changes.map((c) => `${c.field}: ${c.from || '—'} → ${c.to || '—'}`).join('; ')].filter(Boolean).join(' · ')}
          </T>
        ))}
        <T sub>
          Created by {svc.memberName(a.createdBy)} on {formatDate(a.createdAt)} · updated by {svc.memberName(a.updatedBy)} on {formatDate(a.updatedAt)}
        </T>
      </Card>

      {svc.me?.role === 'admin' && !a.deletedAt ? <ShareCard kind="asset" targetId={a.id} title={a.title} /> : null}
      {canEdit && svc.me?.role === 'admin' ? (
        <Card testID="transfer-card">
          <H>Transfer to another member</H>
          <T sub>The whole asset moves with its details, documents and history. Nothing needs to be typed again, and every member is emailed.</T>
          <Chips options={svc.activeMembers.filter((m) => !(a.owners.length === 1 && a.owners[0].memberId === m.id)).map((m) => ({ id: m.id, label: m.name }))} value={moveTo} onChange={setMoveTo} testID="transfer-to" />
          <Btn
            kind="secondary"
            icon="➡️"
            label={moveTo ? `Transfer to ${svc.memberName(moveTo)}` : 'Pick who receives it'}
            disabled={!moveTo}
            testID="transfer-asset"
            onPress={async () => {
              if (!moveTo) return;
              if (!(await confirmAsync('Transfer asset?', `"${a.title}" will belong to ${svc.memberName(moveTo)} (100%).`, 'Transfer'))) return;
              await svc.updateAsset(a.id, { owners: [{ memberId: moveTo, percent: 100 }] });
              showToast(`Transferred to ${svc.memberName(moveTo)}. The family will be emailed.`);
              setMoveTo(undefined);
            }}
          />
        </Card>
      ) : null}
      {canEdit ? (
        <Row wrap>
          <View style={{ flexGrow: 1 }}>
            <Btn label="Edit / reassign" icon="✏️" onPress={() => go('/asset/edit', { id: a.id })} testID="edit-asset" />
          </View>
          <View style={{ flexGrow: 1 }}>
            <Btn
              kind="danger"
              icon="🗑️"
              label="Delete"
              testID="delete-asset"
              onPress={async () => {
                if (!(await confirmAsync('Delete asset?', `"${a.title}" moves to Recently Deleted for 30 days and all members are emailed.`, 'Delete'))) return;
                const r = await svc.deleteAsset(a.id);
                if (r.pendingApproval) showToast('A second admin must approve this delete. They have been emailed.');
                else {
                  showToast('Moved to Recently Deleted');
                  router.back();
                }
              }}
            />
          </View>
        </Row>
      ) : null}
    </Screen>
  );
}

const ACTION_WORD: Record<string, string> = { add: 'added', update: 'updated', delete: 'deleted', restore: 'restored', reassign: 'reassigned', purge: 'purged' };
