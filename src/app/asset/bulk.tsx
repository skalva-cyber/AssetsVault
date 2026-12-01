// Bulk add for builders, landowners and jewellers: "Site A, flats 101 to 120, unsold" in one step.
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { FieldInput } from '../../components/AssetForm';
import { Btn, Card, Chips, Field, H, Row, Screen, T } from '../../components/ui';
import { CATEGORY_TEMPLATES } from '../../core/categories';
import { trf } from '../../lib/i18n';
import { useVault } from '../../lib/VaultContext';

export default function BulkAdd() {
  const { svc, showToast } = useVault();
  const router = useRouter();
  const p = useLocalSearchParams<{ categoryId?: string }>();
  const [catId, setCatId] = useState(p.categoryId ?? svc.categories.find((c) => c.id.startsWith('tpl_'))?.id ?? 'apartment');
  const cat = svc.category(catId);
  const tpl = CATEGORY_TEMPLATES.find((t) => t.id === catId);
  const unitField = cat?.fields.find((f) => f.key === 'unitNo') ? 'unitNo' : cat?.fields.find((f) => /flat|plot|unit|sku/i.test(f.key + f.label))?.key;
  const [pattern, setPattern] = useState('Flat {n}');
  const [from, setFrom] = useState('101');
  const [to, setTo] = useState('110');
  const [value, setValue] = useState('');
  const [owner, setOwner] = useState(svc.me!.id);
  const [fields, setFields] = useState<Record<string, any>>({});
  const n = Math.max(0, Number(to) - Number(from) + 1);
  return (
    <Screen title="Add many at once">
      <Card>
        <H>What are you adding?</H>
        <T sub>For builders (flats on a site), landowners (plots in a layout) and jewellers (stock items). Each one becomes its own entry you can update later, e.g. mark sold.</T>
        <Chips options={svc.categories.filter((c) => !c.isLiabilityLike).map((c) => ({ id: c.id, label: `${c.icon} ${c.label}` }))} value={catId} onChange={(v) => { setCatId(v); setFields({}); }} testID="bulk-cat" />
        {svc.me?.role === 'admin' ? (
          <Row wrap>
            {CATEGORY_TEMPLATES.filter((t) => !svc.category(t.id)).map((t) => (
              <Btn key={t.id} small kind="ghost" icon={t.icon} label={`+ ${t.label}`} onPress={async () => { const c = await svc.addTemplateCategory(t.id); setCatId(c.id); }} testID={`bulk-tpl-${t.id}`} />
            ))}
          </Row>
        ) : null}
      </Card>
      {cat ? (
        <Card>
          <H>Numbers and names</H>
          <Field label="Name pattern ({n} becomes the number)" value={pattern} onChange={setPattern} testID="bulk-pattern" placeholder="e.g. Site A flat {n}" />
          <Row>
            <View style={{ flex: 1 }}>
              <Field label="From" value={from} onChange={(v) => setFrom(v.replace(/\D/g, ''))} keyboard="numeric" testID="bulk-from" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="To" value={to} onChange={(v) => setTo(v.replace(/\D/g, ''))} keyboard="numeric" testID="bulk-to" />
            </View>
          </Row>
          <Field label="Value of each" value={value} onChange={(v) => setValue(v.replace(/[^0-9.]/g, ''))} keyboard="numeric" testID="bulk-value" />
          <Chips label="Owner" options={svc.activeMembers.map((m) => ({ id: m.id, label: m.name }))} value={owner} onChange={setOwner} />
          <H>Same for all</H>
          {cat.fields.filter((f) => f.key !== unitField && f.type !== 'last4').map((f) => (
            <FieldInput key={f.key} f={f} value={fields[f.key]} onChange={(v) => setFields((x) => ({ ...x, [f.key]: v }))} />
          ))}
          <Btn
            label={trf('Add {n} entries', { n: String(n) })}
            disabled={!n || n > 200}
            testID="bulk-save"
            onPress={async () => {
              const made = await svc.bulkAdd(
                { categoryId: cat.id, title: '', owners: [{ memberId: owner, percent: 100 }], currentValue: Number(value || 0), fields: { ...(tpl ? { status: tpl.statusKey === 'status' ? tpl.fields.find((f) => f.key === 'status')?.options?.[0] : undefined } : {}), ...fields } },
                { from: Number(from), to: Number(to), titlePattern: pattern, unitField },
              );
              showToast(trf('{n} entries added. The family gets one email for all of them.', { n: String(made.length) }));
              router.back();
            }}
          />
        </Card>
      ) : null}
    </Screen>
  );
}
