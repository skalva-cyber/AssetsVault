import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import { Card, Empty, Screen, T } from '../components/ui';
import { formatDateTime } from '../core/util';
import { useVault } from '../lib/VaultContext';

const ICON: Record<string, string> = { add: '➕', update: '✏️', delete: '🗑️', restore: '♻️', reassign: '🔁', purge: '🧹' };

export default function Activity() {
  const { svc } = useVault();
  const { memberId } = useLocalSearchParams<{ memberId?: string }>();
  const list = svc.activityFor(memberId).slice(0, 300);
  return (
    <Screen title={memberId ? `${svc.memberName(memberId)} – activity` : 'Family activity'}>
      {!list.length ? <Empty text="No activity yet." /> : null}
      {list.map((e) => (
        <Card key={e.id}>
          <T bold>{ICON[e.action]} {svc.memberName(e.actorId)} {e.action === 'add' ? 'added' : e.action === 'update' ? 'updated' : e.action + 'd'} {e.entityType} “{e.entityTitle}”</T>
          <T sub>{formatDateTime(e.at)}{e.memberIds.length ? ` · ${e.memberIds.map((m) => svc.memberName(m)).join(', ')}` : ''}</T>
          {e.changes.map((c, i) => <T key={i} sub>{c.field}: {c.from || '—'} → {c.to || '—'}</T>)}
        </Card>
      ))}
    </Screen>
  );
}
