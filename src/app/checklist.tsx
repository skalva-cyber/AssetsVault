import React, { useState } from 'react';
import { Badge, Card, Chips, H, Row, Screen, T, useGo } from '../components/ui';
import { useVault } from '../lib/VaultContext';

export default function Checklist() {
  const { svc } = useVault();
  const go = useGo();
  const [view, setView] = useState<'docs' | 'nominee'>('docs');
  const rows = svc.documentChecklist();
  const missing = rows.filter((r) => r.missing.length);
  const nom = svc.nomineeReadiness();
  return (
    <Screen title="Checklists">
      <Chips options={[{ id: 'docs', label: '📋 Document checklist' }, { id: 'nominee', label: '🧾 Nominee readiness' }]} value={view} onChange={(v) => setView(v as any)} />
      {view === 'docs' ? (
        <>
          <Card>
            <H>{rows.length - missing.length} of {rows.length} items have all key documents</H>
            <T sub>Tap an item to add what's missing. Every asset can hold unlimited documents.</T>
          </Card>
          {[...missing, ...rows.filter((r) => !r.missing.length)].map((r) => (
            <Card key={r.id} onPress={() => go(r.kind === 'asset' ? `/asset/${r.id}` : `/member/${r.memberIds[0]}`)} testID={`check-${r.title}`}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T bold style={{ flex: 1 }}>{r.title}</T>
                <Badge label={`${r.have} docs`} tone={r.missing.length ? 'warn' : 'ok'} />
              </Row>
              {r.missing.length ? <T sub>Missing: {r.missing.join(' · ')}</T> : <T sub>✅ Complete</T>}
            </Card>
          ))}
        </>
      ) : (
        <>
          <Card>
            <H>{nom.percent}% ready ({nom.ready} of {nom.total} assets)</H>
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
