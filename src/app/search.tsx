import { useLocalSearchParams } from 'expo-router';
import { AssetCountry } from '../core/region';
import React, { useEffect, useState } from 'react';
import { Badge, Btn, Card, Chips, Field, H, Money, Row, Screen, T, Toggle, useGo } from '../components/ui';
import { formatDate } from '../core/util';
import { kv } from '../lib/platform';
import { useVault } from '../lib/VaultContext';

interface Saved {
  name: string;
  q: string;
  cat: string;
  member: string;
  sort: 'updated' | 'value' | 'title';
  incomplete: boolean;
}
const SAVED_KEY = 'av.savedSearches.v1';

export default function Search() {
  const { svc, showToast } = useVault();
  const go = useGo();
  const p = useLocalSearchParams<{ categoryId?: string; country?: string }>();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState(p.categoryId ?? 'all');
  const [member, setMember] = useState('all');
  const [sort, setSort] = useState<'updated' | 'value' | 'title'>('updated');
  const [incomplete, setIncomplete] = useState(false);
  // Families with assets in the US and India can look at one country at a time.
  const mixed = svc.hasMixedCountries();
  const [country, setCountry] = useState<'all' | AssetCountry>(p.country === 'US' || p.country === 'IN' || p.country === 'OTHER' ? p.country : 'all');
  const [saved, setSaved] = useState<Saved[]>([]);
  useEffect(() => {
    void kv.get(SAVED_KEY).then((x) => {
      try {
        setSaved(x ? JSON.parse(x) : []);
      } catch {
        setSaved([]);
      }
    });
  }, []);
  const store = (list: Saved[]) => {
    setSaved(list);
    void kv.set(SAVED_KEY, JSON.stringify(list));
  };
  const r = svc.search(q, { categoryId: cat === 'all' ? undefined : cat, memberId: member === 'all' ? undefined : member, sort, incomplete, country: mixed && country !== 'all' ? country : undefined });
  return (
    <Screen title="Search">
      <Field label="Search assets, documents (and the words inside them), numbers, people" value={q} onChange={setQ} testID="search-input" autoFocus placeholder="e.g. Tenali, sale deed, 1234/1998" />
      {saved.length ? (
        <Row wrap>
          {saved.map((x) => (
            <Btn
              key={x.name}
              small
              kind="ghost"
              icon="⭐"
              label={x.name}
              onPress={() => {
                setQ(x.q);
                setCat(x.cat);
                setMember(x.member);
                setSort(x.sort);
                setIncomplete(x.incomplete);
              }}
            />
          ))}
        </Row>
      ) : null}
      <Chips label="Member" options={[{ id: 'all', label: 'Everyone' }, ...svc.visibleMembers().map((m) => ({ id: m.id, label: m.name }))]} value={member} onChange={setMember} />
      {mixed ? (
        <Chips
          label="Country"
          options={[{ id: 'all', label: 'All countries' }, { id: 'US', label: '🇺🇸 United States' }, { id: 'IN', label: '🇮🇳 India' }, { id: 'OTHER', label: '🌐 Other' }]}
          value={country}
          onChange={(v) => setCountry(v as any)}
          testID="search-country"
        />
      ) : null}
      <Chips label="Category" options={[{ id: 'all', label: 'All' }, ...svc.categories.map((c) => ({ id: c.id, label: `${c.icon} ${c.label}` }))]} value={cat} onChange={setCat} />
      <Chips label="Sort by" options={[{ id: 'updated', label: 'Recently updated' }, { id: 'value', label: 'Value' }, { id: 'title', label: 'Name' }]} value={sort} onChange={(v) => setSort(v as any)} />
      <Toggle label="Show only incomplete (papers or nominee missing)" value={incomplete} onChange={setIncomplete} testID="search-incomplete" />
      <Row wrap>
        <Btn
          small
          kind="secondary"
          icon="⭐"
          label="Save this search"
          testID="save-search"
          onPress={() => {
            const name = [q.trim(), cat !== 'all' ? svc.category(cat)?.label : '', member !== 'all' ? svc.memberName(member) : '', incomplete ? 'incomplete' : ''].filter(Boolean).join(' · ') || 'Everything';
            store([{ name, q, cat, member, sort, incomplete }, ...saved.filter((x) => x.name !== name)].slice(0, 8));
            showToast('Search saved on this device');
          }}
        />
        {saved.length ? <Btn small kind="ghost" label="Clear saved searches" onPress={() => store([])} /> : null}
      </Row>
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
          {r.snippet(d) ? (
            <T sub testID="doc-snippet" raw>
              🔎 {r.snippet(d)}
            </T>
          ) : null}
        </Card>
      ))}
      <H>Assets ({r.assets.length})</H>
      {r.assets.map((a) => (
        <Card key={a.id} onPress={() => go(`/asset/${a.id}`)} testID={`search-asset-${a.title}`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold style={{ flex: 1 }}>{svc.category(a.categoryId)?.icon} {a.title}</T>
            <Money value={a.currentValue} currency={a.currency} />
          </Row>
          <Row wrap>
            {a.owners.map((o) => <Badge key={o.memberId} label={`${svc.memberName(o.memberId)} ${o.percent}%`} />)}
            {a.fields.status ? <Badge label={String(a.fields.status)} tone={/sold/i.test(String(a.fields.status)) && !/unsold/i.test(String(a.fields.status)) ? 'ok' : 'neutral'} /> : null}
          </Row>
        </Card>
      ))}
    </Screen>
  );
}
