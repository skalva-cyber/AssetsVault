import { fieldProblem, NO_ACQUISITION, NO_NOMINEE } from '../core/categories';
import { SmartFill } from '../core/smartfill';
import { tr, trf } from '../lib/i18n';
import { PickedFile } from '../lib/platform';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { AssetInput } from '../core/service';
import { Asset, CategoryDef, FieldDef, Owner } from '../core/types';
import { uid, CURRENCIES, currentBaseCurrency } from '../core/util';
import { useTheme } from '../lib/theme';
import { useVault } from '../lib/VaultContext';
import { Btn, Card, Chips, DateField, Field, H, Row, T, Toggle } from './ui';


export function FieldInput({ f, value, onChange }: { f: FieldDef; value: any; onChange: (v: any) => void }) {
  const tid = `field-${f.key}`;
  switch (f.type) {
    case 'date':
      return <DateField label={f.label} value={value} onChange={onChange} testID={tid} />;
    case 'dropdown':
      return <Chips label={f.label} options={(f.options ?? []).map((o) => ({ id: o, label: o }))} value={value} onChange={onChange} testID={tid} />;
    case 'boolean':
      return <Toggle label={f.label} value={!!value} onChange={onChange} testID={tid} />;
    case 'number':
    case 'currency':
    case 'percent':
      return <Field label={f.label} value={value == null ? '' : String(value)} onChange={(v) => onChange(v === '' ? undefined : Number(v.replace(/[^0-9.]/g, '')))} keyboard="numeric" testID={tid} />;
    case 'last4':
      return <Field label={f.label} value={value ?? ''} onChange={(v) => onChange(v.replace(/\D/g, '').slice(-4))} keyboard="numeric" testID={tid} hint="Only the last 4 digits are stored. Never enter full account numbers, passwords or OTPs." />;
    case 'multiline':
      return <Field label={f.label} value={value ?? ''} onChange={onChange} multiline testID={tid} />;
    case 'phone':
      return <Field label={f.label} value={value ?? ''} onChange={onChange} keyboard="phone-pad" testID={tid} />;
    case 'email':
      return <Field label={f.label} value={value ?? ''} onChange={onChange} keyboard="email-address" testID={tid} />;
    case 'link':
      return <Field label={f.label} value={value ?? ''} onChange={onChange} keyboard="url" testID={tid} placeholder="https://" />;
    case 'file':
      return <T sub>{f.label}: attach files in the Documents section after saving.</T>;
    default:
      return <Field label={f.label + (f.required ? ' *' : '')} value={value ?? ''} onChange={onChange} testID={tid} placeholder={f.placeholder} hint={fieldProblem(f, value)} />;
  }
}

export function CategoryGrid({ onPick, categories }: { onPick: (c: CategoryDef) => void; categories: CategoryDef[] }) {
  const c = useTheme();
  const { width } = useWindowDimensions();
  // Same-size tiles in a regular grid: 2 columns on phones, up to 5 on wide screens.
  const cols = Math.max(2, Math.min(5, Math.floor((Math.min(width, 900) - 32) / 165)));
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 }}>
      {categories.map((cat) => (
        <View key={cat.id} style={{ width: `${100 / cols}%`, padding: 5 }}>
          <Pressable
            onPress={() => onPick(cat)}
            testID={`cat-${cat.id}`}
            accessibilityRole="button"
            accessibilityLabel={cat.label}
            style={({ pressed }) => ({ height: 128, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, gap: 8, opacity: pressed ? 0.75 : 1 })}
          >
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: c.tag, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 26, lineHeight: 32, textAlign: 'center' }}>{cat.icon}</Text>
            </View>
            <Text numberOfLines={2} style={{ color: c.text, fontSize: 15, fontWeight: '700', textAlign: 'center', lineHeight: 19, height: 38 }}>
              {tr(cat.label)}
            </Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

export function AssetForm({ category, initial: editing, defaultOwner, prefill, sourceFile, copyOf }: { category: CategoryDef; initial?: Asset; defaultOwner?: string; prefill?: SmartFill; sourceFile?: PickedFile; copyOf?: Asset }) {
  const { svc, showToast } = useVault();
  const router = useRouter();
  // "Add another like this": start from a copy of the last one (new title, no documents).
  const initial = editing ?? (copyOf ? { ...copyOf, title: '' } : undefined);
  // A guardian only sees the people they can record assets for (themselves and their children), as in the asset rules.
  const members = svc.ownerChoices().concat(svc.activeMembers.filter((m) => initial?.owners.some((o) => o.memberId === m.id) && !svc.ownerChoices().some((c) => c.id === m.id)));
  const [title, setTitle] = useState(initial?.title ?? prefill?.title ?? '');
  const [owners, setOwners] = useState<Owner[]>(initial?.owners ?? [{ memberId: prefill?.ownerId ?? defaultOwner ?? svc.me!.id, percent: 100 }]);
  const [joint, setJoint] = useState((initial?.owners.length ?? 1) > 1);
  const [value, setValue] = useState(initial ? String(initial.currentValue) : prefill?.currentValue != null ? String(prefill.currentValue) : '');
  const [currency, setCurrency] = useState(initial?.currency ?? currentBaseCurrency());
  const [acqType, setAcqType] = useState(initial?.acquisitionType);
  const [acqFrom, setAcqFrom] = useState(initial?.acquiredFrom ?? '');
  const [acqValue, setAcqValue] = useState(initial?.acquisitionValue != null ? String(initial.acquisitionValue) : '');
  const [acqDate, setAcqDate] = useState(initial?.acquisitionDate);
  const [nominee, setNominee] = useState(initial?.nominee ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [tags, setTags] = useState(initial?.tags.join(', ') ?? '');
  const [links, setLinks] = useState(initial?.links.join('\n') ?? '');
  const [fields, setFields] = useState<Record<string, any>>({ ...(initial?.fields ?? prefillFields(category, prefill)) });
  const [subItems, setSubItems] = useState(initial?.subItems ?? []);
  const [linked, setLinked] = useState<string[]>(initial?.linkedAssetIds ?? []);
  // Fields follow the asset's country: US assets get ZIP code, APN, routing number, VIN, 401(k)/IRA types; India keeps survey no., IFSC, PUC.
  const shown = svc.categoryFor({ categoryId: category.id, currency, fields }) ?? category;
  const isLoan = category.id.startsWith('loan_');
  const isDebt = !!category.isLiabilityLike;
  const noAcquisition = NO_ACQUISITION.includes(category.id);
  const noNominee = NO_NOMINEE.includes(category.id);
  const total = owners.reduce((s, o) => s + (o.percent || 0), 0);

  const setOwnerPct = (memberId: string, pct: number | null) => {
    setOwners((os) => {
      const rest = os.filter((o) => o.memberId !== memberId);
      return pct == null ? rest : [...rest, { memberId, percent: pct }].sort((a, b) => members.findIndex((m) => m.id === a.memberId) - members.findIndex((m) => m.id === b.memberId));
    });
  };

  const save = async (another = false) => {
    const input: AssetInput = {
      categoryId: category.id,
      title,
      owners,
      currentValue: isLoan ? undefined : Number(value || 0),
      currency,
      acquisitionType: noAcquisition ? undefined : acqType,
      acquiredFrom: noAcquisition ? undefined : acqFrom || undefined,
      acquisitionValue: noAcquisition ? undefined : acqValue ? Number(acqValue) : undefined,
      acquisitionDate: noAcquisition ? undefined : acqDate,
      nominee: nominee || undefined,
      notes: notes || undefined,
      tags: tags.split(',').map((s) => s.trim()).filter(Boolean),
      links: links.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean),
      fields,
      subItems,
      linkedAssetIds: linked,
    };
    if (editing) {
      await svc.updateAsset(editing.id, input);
      showToast('Saved. Family members will be emailed.');
      router.back();
    } else {
      const a = await svc.addAsset(input);
      if (sourceFile) {
        const docType = prefill?.docType && category.docTypes.includes(prefill.docType) ? prefill.docType : category.docTypes[0];
        await svc.addDocument({ parentType: 'asset', parentId: a.id, docType, title: docType, docNumber: prefill?.docNumber, issueDate: prefill?.issueDate, expiryDate: prefill?.expiryDate, fileName: sourceFile.name, mimeType: sourceFile.mimeType, bytes: sourceFile.bytes });
        showToast('Asset added with its document. Family members will be emailed.');
      } else showToast(another ? 'Saved. Now the next one.' : 'Asset added. Now attach its documents.');
      if (another) router.replace({ pathname: '/asset/new', params: { categoryId: category.id, copyFrom: a.id } });
      else router.replace({ pathname: '/asset/[id]', params: { id: a.id, saved: '1' } });
    }
  };

  const lockerItems = svc.liveAssets().filter((a) => a.categoryId === 'jewelry' || a.categoryId === 'watch');

  return (
    <>
      {prefill?.found.length || sourceFile ? (
        <Card testID="prefill-note">
          <T bold>✨ We filled in what we could understand. Please check every field before saving.</T>
          {prefill?.found.length ? <T sub>{prefill.found.map((x) => x.replace(/^(\w+): /, (m, k) => `${category.fields.find((f) => f.key === k)?.label ?? k}: `)).join(' · ')}</T> : null}
          {prefill?.readBy && prefill.readBy !== 'rules' ? <T sub testID="prefill-readby">{prefill.readBy === 'claude' ? tr('Understood by Claude (AI)') : prefill.readBy === 'github' ? tr('Understood by AI (GitHub Models)') : tr('Understood by the on-device AI model')}</T> : null}
          {sourceFile ? <T sub>{trf('The document “{file}” will be attached when you save.', { file: sourceFile.name })}</T> : null}
        </Card>
      ) : null}
      <Card>
        <H>
          {shown.icon} {shown.label}
        </H>
        <Field label="Title *" value={title} onChange={setTitle} testID="asset-title" placeholder="A name you will recognise" />
        {isLoan ? <T sub>Outstanding is calculated automatically: amount lent minus repayments.</T> : <Field label={isDebt ? 'Amount still owed' : 'Current value (estimate)'} value={value} onChange={(v) => setValue(v.replace(/[^0-9.]/g, ''))} keyboard="numeric" testID="asset-value" hint={isDebt ? 'This is subtracted from net worth.' : undefined} />}
        <ValueHint category={category} fields={fields} onUse={(v) => setValue(String(v))} />
        <Chips label="Currency" options={CURRENCIES.map((x) => ({ id: x, label: x }))} value={currency} onChange={setCurrency} testID="asset-currency" />
      </Card>
      <Card>
        <H>Owner(s)</H>
        <Toggle
          label="Jointly owned"
          value={joint}
          testID="joint-toggle"
          onChange={(v) => {
            setJoint(v);
            if (!v) setOwners([owners[0] ? { ...owners[0], percent: 100 } : { memberId: svc.me!.id, percent: 100 }]);
          }}
        />
        {!joint ? (
          <Chips options={members.map((m) => ({ id: m.id, label: m.name }))} value={owners[0]?.memberId} onChange={(id) => setOwners([{ memberId: id, percent: 100 }])} testID="owner" />
        ) : (
          <>
            {members.map((m) => {
              const o = owners.find((x) => x.memberId === m.id);
              return (
                <Row key={m.id}>
                  <View style={{ flex: 1 }}>
                    <Toggle label={m.name} value={!!o} onChange={(v) => setOwnerPct(m.id, v ? 0 : null)} testID={`co-${m.name}`} />
                  </View>
                  {o ? (
                    <View style={{ width: 110 }}>
                      <Field label="%" value={String(o.percent)} onChange={(v) => setOwnerPct(m.id, Number(v.replace(/[^0-9.]/g, '') || 0))} keyboard="numeric" testID={`pct-${m.name}`} />
                    </View>
                  ) : null}
                </Row>
              );
            })}
            <Row style={{ justifyContent: 'space-between' }}>
              <T bold color={Math.abs(total - 100) > 0.01 ? '#B3261E' : undefined}>Total: {total}% (must be 100%)</T>
              <Btn small kind="secondary" label="Split equally" onPress={() => setOwners((os) => { const n = os.length; const base = Math.floor(10000 / n) / 100; return os.map((o, k) => ({ ...o, percent: k === 0 ? Math.round((100 - base * (n - 1)) * 100) / 100 : base })); })} />
            </Row>
          </>
        )}
      </Card>
      <Card>
        <H>Details</H>
        {shown.fields.map((f) => (
          <FieldInput key={f.key} f={f} value={fields[f.key]} onChange={(v) => setFields((x) => ({ ...x, [f.key]: v }))} />
        ))}
      </Card>
      {category.id === 'bank' ? (
        <Card>
          <H>Fixed / recurring deposits</H>
          {subItems.map((s, i) => (
            <Row key={s.id} wrap>
              <View style={{ flexGrow: 1, flexBasis: 140 }}>
                <Field label="Label" value={s.label} onChange={(v) => setSubItems(subItems.map((x, j) => (j === i ? { ...x, label: v } : x)))} />
              </View>
              <View style={{ width: 120 }}>
                <Chips options={[{ id: 'FD', label: 'FD' }, { id: 'RD', label: 'RD' }]} value={s.kind as any} onChange={(v) => setSubItems(subItems.map((x, j) => (j === i ? { ...x, kind: v } : x)))} />
              </View>
              <View style={{ width: 140 }}>
                <Field label="Amount" value={String(s.amount)} keyboard="numeric" onChange={(v) => setSubItems(subItems.map((x, j) => (j === i ? { ...x, amount: Number(v.replace(/[^0-9.]/g, '') || 0) } : x)))} />
              </View>
              <View style={{ width: 170 }}>
                <DateField label="Maturity" value={s.maturityDate} onChange={(v) => setSubItems(subItems.map((x, j) => (j === i ? { ...x, maturityDate: v } : x)))} />
              </View>
              <Btn small kind="ghost" label="Remove" onPress={() => setSubItems(subItems.filter((_, j) => j !== i))} />
            </Row>
          ))}
          <Btn small kind="secondary" label="+ Add FD / RD" onPress={() => setSubItems([...subItems, { id: uid('sub'), label: 'FD', kind: 'FD', amount: 0 }])} />
        </Card>
      ) : null}
      {isDebt ? (
        <Card testID="secured-against">
          <H>Secured against (optional)</H>
          <T sub>Link the loan to what it is for, e.g. the home loan to the flat. The asset then shows the loan and your equity.</T>
          {svc.liveAssets().filter((x) => !svc.isLiability(x) && ['property', 'other', 'valuables'].includes(svc.category(x.categoryId)?.group ?? '')).map((x) => (
            <Toggle key={x.id} label={x.title} value={linked.includes(x.id)} onChange={(v) => setLinked(v ? [...linked, x.id] : linked.filter((y) => y !== x.id))} testID={`secure-${x.title}`} />
          ))}
        </Card>
      ) : null}
      {category.id === 'locker' ? (
        <Card>
          <H>Contents (linked jewellery & watches)</H>
          {lockerItems.length ? lockerItems.map((a) => <Toggle key={a.id} label={a.title} value={linked.includes(a.id)} onChange={(v) => setLinked(v ? [...linked, a.id] : linked.filter((x) => x !== a.id))} />) : <T sub>Add jewellery or watches first, then link them here.</T>}
        </Card>
      ) : null}
      <Card>
        {/* Bank accounts and loans are opened or lent, not bought, inherited or gifted: nominee only (owner's rule). */}
        <H>{noAcquisition ? (noNominee ? 'Notes' : 'Nominee') : 'Acquisition & nominee'}</H>
        {noAcquisition ? null : (
          <>
            <Chips label="How was it acquired?" options={['Purchased', 'Inherited', 'Gifted'].map((x) => ({ id: x as any, label: x }))} value={acqType} onChange={setAcqType} testID="acq" />
            {acqType && acqType !== 'Purchased' ? <Field label={`${acqType} from (whom)`} value={acqFrom} onChange={setAcqFrom} /> : null}
            <Field label="Acquisition value" value={acqValue} onChange={(v) => setAcqValue(v.replace(/[^0-9.]/g, ''))} keyboard="numeric" />
            <DateField label="Acquisition date" value={acqDate} onChange={setAcqDate} />
          </>
        )}
        {noNominee ? null : <Field label="Nominee" value={nominee} onChange={setNominee} testID="asset-nominee" />}
        <Field label="Notes" value={notes} onChange={setNotes} multiline />
        <Field label="Tags (comma separated)" value={tags} onChange={setTags} />
        <Field label="Links (one per line)" value={links} onChange={setLinks} multiline keyboard="url" />
      </Card>
      <Btn label={editing ? 'Save changes' : 'Save asset'} onPress={() => save(false)} testID="save-asset" />
      {editing || sourceFile ? null : <Btn kind="secondary" icon="➕" label="Save and add another like this" onPress={() => save(true)} testID="save-add-another" />}
    </>
  );
}

/** Jewellery and diamonds: "At today's rate: ₹…" from weight, purity and the family's rates. */
function ValueHint({ category, fields, onUse }: { category: CategoryDef; fields: Record<string, any>; onUse: (v: number) => void }) {
  const { svc } = useVault();
  if (!['jewelry', 'diamond', 'tpl_jewellery_stock'].includes(category.id)) return null;
  const est = svc.estimateValue({ categoryId: category.id, fields } as Asset);
  if (!est) return <T sub>Tip: add today's gold, silver and diamond rates in Settings, and the value is worked out from the weight.</T>;
  return (
    <Row wrap>
      <T sub raw>
        ✨ {tr("At today's rate")}: {est.basis} = {Math.round(est.value).toLocaleString('en-IN')}
      </T>
      <Btn small kind="ghost" label="Use this value" onPress={() => onUse(est.value)} testID="form-use-estimate" />
    </Row>
  );
}

/** Keeps only the values that fit this category's fields (dropdowns must match one of their options). */
function prefillFields(category: CategoryDef, f?: SmartFill): Record<string, any> {
  const out: Record<string, any> = {};
  if (!f) return out;
  for (const def of category.fields) {
    const v = f.fields[def.key];
    if (v == null || v === '') continue;
    if (def.type === 'dropdown' && def.options && !def.options.includes(String(v))) continue;
    out[def.key] = v;
  }
  return out;
}
