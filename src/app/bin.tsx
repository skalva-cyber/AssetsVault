import React from 'react';
import { Btn, Card, Empty, Row, Screen, T } from '../components/ui';
import { formatDate } from '../core/util';
import { useVault } from '../lib/VaultContext';

export default function Bin() {
  const { svc, showToast } = useVault();
  const items = svc.bin();
  return (
    <Screen title="Recently deleted">
      <T sub>Deleted assets and documents stay here for 30 days and can be restored. After that they are removed permanently.</T>
      {!items.length ? <Empty text="Nothing here." /> : null}
      {items.map((i) => (
        <Card key={i.id} testID={`bin-${i.title}`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold style={{ flex: 1 }}>{i.type === 'asset' ? '📦' : '📄'} {i.title}</T>
            <Btn
              small
              label="Restore"
              testID={`restore-${i.title}`}
              onPress={async () => {
                if (i.type === 'asset') await svc.restoreAsset(i.id);
                else await svc.restoreDocument(i.id);
                showToast(`Restored “${i.title}”`);
              }}
            />
          </Row>
          <T sub>Deleted {formatDate(i.deletedAt)} · {Math.max(0, i.daysLeft)} days left</T>
        </Card>
      ))}
    </Screen>
  );
}
