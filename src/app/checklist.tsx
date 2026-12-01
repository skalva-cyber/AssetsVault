import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Badge, Btn, Card, Chips, H, plural, Progress, Row, Screen, T, useGo } from '../components/ui';
import { tr } from '../lib/i18n';
import { useVault } from '../lib/VaultContext';

export default function Checklist() {
  const { svc, showToast } = useVault();
  const go = useGo();
  const p = useLocalSearchParams<{ memberId?: string }>();
  const [view, setView] = useState<'docs' | 'nominee'>('docs');
  const [member, setMember] = useState(p.memberId ?? 'all');
  const forMember = (ids: string[]) => member === 'all' || ids.includes(member);
  const rows = svc.documentChecklist().filter((r) => forMember(r.memberIds));
  const missing = rows.filter((r) => r.missing.length);
  const nom = svc.nomineeReadiness(member === 'all' ? undefined : member);
  const canEdit = (id: string) => {
    const a = svc.asset(id);
    return !!a && svc.canEditAsset(a);
  };
  return (
    <Screen title="Checklists">
      <Chips options={[{ id: 'docs', label: '📋 Document checklist' }, { id: 'nominee', label: '🧾 Nominee readiness' }]} value={view} onChange={(v) => setView(v as any)} />
      <Chips label="Member" options={[{ id: 'all', label: 'Everyone' }, ...svc.visibleMembers().map((m) => ({ id: m.id, label: m.name }))]} value={member} onChange={setMember} testID="checklist-member" />
      {view === 'docs' ? (
        <>
          <Card>
            <H>{rows.length - missing.length} of {rows.length} items have all key documents</H>
            <Progress percent={rows.length ? ((rows.length - missing.length) / rows.length) * 100 : 100} testID="checklist-progress" />
            <T sub>Tap an item to add what's missing. If a paper does not exist (no bill for an inherited necklace), mark it “Not needed”.</T>
          </Card>
          {[...missing, ...rows.filter((r) => !r.missing.length)].map((r) => (
            <Card key={r.id} onPress={() => go(r.kind === 'asset' ? `/asset/${r.id}` : `/member/${r.memberIds[0]}`)} testID={`check-${r.title}`}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T bold style={{ flex: 1 }}>{r.title}</T>
                <Badge label={plural(r.have, 'doc')} tone={r.missing.length ? 'warn' : 'ok'} />
              </Row>
              {r.missing.length ? <T sub>Missing: {r.missing.join(' · ')}</T> : <T sub>✅ Complete</T>}
              {r.notNeeded.length ? (
                <T sub raw>
                  {tr('Not needed')}: {r.notNeeded.map((x) => tr(x)).join(' · ')}
                </T>
              ) : null}
              {r.kind === 'asset' && r.missing.length && canEdit(r.id) ? (
                <Row wrap>
                  {r.missing.map((m) => (
                    <Btn key={m} small kind="ghost" label={`${tr('Not needed')}: ${tr(m)}`} testID={`na-${r.title}-${m}`} onPress={async () => { await svc.setDocNotNeeded(r.id, m, true); showToast('Marked not needed'); }} />
                  ))}
                </Row>
              ) : null}
            </Card>
          ))}
        </>
      ) : (
        <>
          <Card>
            <H>{nom.percent}% ready ({nom.ready} of {nom.total} assets)</H>
            <Progress percent={nom.percent} />
            <T sub>Ready = a nominee is recorded and the key documents are saved, so the family can claim it easily.</T>
          </Card>
          {nom.rows.map((r) => (
            <Card key={r.asset.id} onPress={() => go(`/asset/${r.asset.id}`)}>
              <T bold>{r.ready ? '✅' : '⚠️'} {r.asset.title}</T>
              <Row wrap>
                <Badge label={r.checks.nominee ? `Nominee: ${r.asset.nominee}` : 'No nominee'} tone={r.checks.nominee ? 'ok' : 'warn'} />
                <Badge label={r.checks.documents ? 'Documents complete' : `Missing ${r.missing.length} doc(s)`} tone={r.checks.documents ? 'ok' : 'warn'} />
              </Row>
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
