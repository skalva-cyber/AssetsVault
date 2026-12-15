import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Btn, Card, Chips, Empty, Screen, T } from '../components/ui';
import { firstPages, PAGE_SIZE } from '../core/memo';
import { formatLocalDateTime } from '../core/util';
import { useVault } from '../lib/VaultContext';

const ICON: Record<string, string> = { add: '➕', update: '✏️', delete: '🗑️', restore: '♻️', reassign: '🔁', purge: '🧹' };
// Past-tense verbs (the old code built "reassignd" and "purged" by adding a "d").
export const ACTION_WORD: Record<string, string> = { add: 'added', update: 'updated', delete: 'deleted', restore: 'restored', reassign: 'moved', purge: 'permanently removed' };
const SPANS: Record<string, number> = { '7': 7, '30': 30, '90': 90, all: 0 };

export default function Activity() {
  const { svc } = useVault();
  const p = useLocalSearchParams<{ memberId?: string }>();
  const [who, setWho] = useState<string>(p.memberId ?? 'all');
  const [kind, setKind] = useState<string>('all');
  const [span, setSpan] = useState<string>('all');
  const [pages, setPages] = useState(1);
  const since = SPANS[span] ? Date.now() - SPANS[span] * 86_400_000 : 0;
  const list = svc
    .activityFor(who === 'all' ? undefined : who)
    .filter((e) => kind === 'all' || (kind === 'other' ? !['asset', 'document'].includes(e.entityType) : e.entityType === kind))
    .filter((e) => !since || Date.parse(e.at) >= since);
  // 50 at a time: a long family history no longer draws hundreds of cards at once.
  const { shown, more } = firstPages(list, pages);
  return (
    <Screen title={who !== 'all' ? `${svc.memberName(who)} – activity` : 'Family activity'}>
      <Chips label="Whose" options={[{ id: 'all', label: 'Everyone' }, ...svc.visibleMembers().map((m) => ({ id: m.id, label: m.name }))]} value={who} onChange={setWho} testID="activity-member" />
      <Chips label="What" options={[{ id: 'all', label: 'All' }, { id: 'asset', label: 'Assets' }, { id: 'document', label: 'Documents' }, { id: 'other', label: 'Members & settings' }]} value={kind} onChange={setKind} testID="activity-type" />
      <Chips label="When" options={[{ id: '7', label: 'Last 7 days' }, { id: '30', label: 'Last 30 days' }, { id: '90', label: 'Last 90 days' }, { id: 'all', label: 'All time' }]} value={span} onChange={setSpan} testID="activity-span" />
      {!list.length ? <Empty text="No activity matches." /> : null}
      {shown.map((e) => (
        <Card key={e.id} testID="activity-item">
          <T bold>{ICON[e.action]} {svc.memberName(e.actorId)} {ACTION_WORD[e.action] ?? e.action} {e.entityType} “{e.entityTitle}”</T>
          <T sub>{formatLocalDateTime(e.at)}{e.memberIds.length ? ` · ${e.memberIds.map((m) => svc.memberName(m)).join(', ')}` : ''}</T>
          {e.changes.map((c, i) => <T key={i} sub>{c.field}: {c.from || '—'} → {c.to || '—'}</T>)}
        </Card>
      ))}
      {more ? <Btn kind="secondary" label={`Show ${Math.min(more, PAGE_SIZE)} more (${more} older)`} onPress={() => setPages(pages + 1)} testID="activity-more" /> : null}
    </Screen>
  );
}
