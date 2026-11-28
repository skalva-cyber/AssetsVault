import React, { useState } from 'react';
import { Badge, Card, Chips, Field, H, Money, Row, Screen, T, useGo } from '../components/ui';
import { formatDate } from '../core/util';
import { useVault } from '../lib/VaultContext';

export default function Search() {
  const { svc } = useVault();
  const go = useGo();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [member, setMember] = useState('all');
  const [sort, setSort] = useState<'updated' | 'value' | 'title'>('updated');
  const r = svc.search(q, { categoryId: cat === 'all' ? undefined : cat, memberId: member === 'all' ? undefined : member, sort });
  return (
    <Screen title="Search">
      <Field label="Search assets, documents, numbers, people" value={q} onChange={setQ} testID="search-input" autoFocus placeholder="e.g. Tenali, sale deed, 1234/1998" />
      <Chips label="Member" options={[{ id: 'all', label: 'Everyone' }, ...svc.visibleMembers().map((m) => ({ id: m.id, label: m.name }))]} value={member} onChange={setMember} />
      <Chips label="Category" options={[{ id: 'all', label: 'All' }, ...svc.categories.map((c) => ({ id: c.id, label: `${c.icon} ${c.label}` }))]} value={cat} onChange={setCat} />
      <Chips label="Sort by" options={[{ id: 'updated', label: 'Recently updated' }, { id: 'value', label: 'Value' }, { id: 'title', label: 'Name' }]} value={sort} onChange={(v) => setSort(v as any)} />
      {r.members.map((m) => (
        <Card key={m.id} onPress={() => go(`/member/${m.id}`)}>
          <T bold>👤 {m.name}</T>
          <T sub>{m.relation}</T>
        </Card>
      ))}
      {r.documents.length ? <H>Documents ({r.documents.length})</H> : null}
      {r.documents.map((d) => (
        <Card key={d.id} onPress={() => go(`/doc/${d.id}`)} testID={`search-doc-${d.title}`}>
          <T bold>📄 {d.title}</T>
          <T sub>{d.docType} · uploaded {formatDate(d.uploadedAt)}</T>
        </Card>
      ))}
      <H>Assets ({r.assets.length})</H>
      {r.assets.map((a) => (
        <Card key={a.id} onPress={() => go(`/asset/${a.id}`)} testID={`search-asset-${a.title}`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold style={{ flex: 1 }}>{svc.category(a.categoryId)?.icon} {a.title}</T>
            <Money value={a.currentValue} currency={a.currency} />
          </Row>
          <Row wrap>{a.owners.map((o) => <Badge key={o.memberId} label={`${svc.memberName(o.memberId)} ${o.percent}%`} />)}</Row>
        </Card>
      ))}
    </Screen>
  );
}
