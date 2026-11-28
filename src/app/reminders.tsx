import React from 'react';
import { Badge, Card, Empty, Row, Screen, T, useGo } from '../components/ui';
import { formatDate } from '../core/util';
import { useVault } from '../lib/VaultContext';

export default function Reminders() {
  const { svc } = useVault();
  const go = useGo();
  const list = svc.reminders(365);
  return (
    <Screen title="Reminders">
      <T sub>Premiums, renewals, locker rent, loan dues, vehicle insurance / PUC, licence, passport and document expiry. Licence and passport holders are also emailed 6, 3 and 1 month before expiry.</T>
      {!list.length ? <Empty text="Nothing due in the next 12 months." /> : null}
      {list.map((r) => (
        <Card key={r.id} onPress={() => go(r.entityType === 'asset' ? `/asset/${r.entityId}` : r.entityType === 'identity' ? `/member/${r.memberIds[0]}` : `/doc/${r.entityId}`)}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold style={{ flex: 1 }}>{r.label}</T>
            <Badge label={r.daysLeft < 0 ? `${-r.daysLeft} days overdue` : r.daysLeft === 0 ? 'Today' : `in ${r.daysLeft} days`} tone={r.daysLeft < 0 ? 'danger' : r.daysLeft <= 30 ? 'warn' : 'neutral'} />
          </Row>
          <T>{r.title}</T>
          <T sub>{formatDate(r.date)} · {r.memberIds.map((m) => svc.memberName(m)).join(', ')}</T>
        </Card>
      ))}
    </Screen>
  );
}
