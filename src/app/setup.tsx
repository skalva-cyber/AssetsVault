// Guided first-time setup: 1) who is in the family, 2) what kinds of assets you have, 3) add the first one.
import React, { useState } from 'react';
import { View } from 'react-native';
import { Btn, Card, Chips, Field, H, Row, Screen, T, Toggle, useGo } from '../components/ui';
import { trf } from '../lib/i18n';
import { useVault } from '../lib/VaultContext';

const RELATIONS = ['Husband', 'Wife', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister', 'Other'];

// "What describes you?" picks sensible asset kinds (and ready-made templates) so the next step is mostly ticked.
export const PROFILES: { id: string; label: string; types: string[]; templates?: string[] }[] = [
  { id: 'family', label: '👨‍👩‍👧 A family', types: ['land', 'apartment', 'bank', 'demat', 'jewelry', 'vehicle', 'life_insurance', 'liability'] },
  { id: 'individual', label: '🙋 Just me', types: ['bank', 'demat', 'life_insurance', 'vehicle', 'liability'] },
  { id: 'jewellery_owner', label: '💍 My jewellery', types: ['jewelry', 'diamond', 'watch', 'locker'] },
  { id: 'builder', label: '🏗️ Builder', types: ['land', 'bank'], templates: ['tpl_site_flats'] },
  { id: 'landowner', label: '📐 Landowner', types: ['land', 'agri_land'], templates: ['tpl_layout_plots'] },
  { id: 'jeweller', label: '🪙 Jeweller', types: ['locker', 'bank'], templates: ['tpl_jewellery_stock'] },
];

export default function Setup() {
  const { svc, showToast } = useVault();
  const go = useGo();
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('Wife');
  const [minor, setMinor] = useState(false);
  const [email, setEmail] = useState('');
  const [types, setTypes] = useState<string[]>(svc.household?.settings.setup?.types ?? []);
  const others = svc.activeMembers.filter((m) => m.id !== svc.me?.id);
  const [profile, setProfile] = useState<string>(svc.household?.settings.setup?.profile ?? '');
  const pickProfile = async (id: string) => {
    const pr = PROFILES.find((x) => x.id === id)!;
    setProfile(id);
    for (const t of pr.templates ?? []) await svc.addTemplateCategory(t);
    setTypes((cur) => [...new Set([...cur, ...pr.types.filter((t) => svc.category(t)), ...(pr.templates ?? [])])]);
  };
  const toggle = (id: string) => setTypes((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  // Only the head of the household adds family members (the service refuses anyone else too).
  if (svc.me?.role !== 'admin') return <Screen title="Set up your family"><T>Only the head of the household can set this up.</T></Screen>;
  return (
    <Screen title="Set up your family" testID="setup">
      <Row>
        {[1, 2, 3].map((n) => (
          <View key={n} style={{ flex: 1 }}>
            <Btn small kind={n === step ? 'primary' : 'ghost'} label={trf('Step {n}', { n: String(n) })} onPress={() => setStep(n)} testID={`setup-step-${n}`} />
          </View>
        ))}
      </Row>
      {step === 1 ? (
        <Card>
          <H>👨‍👩‍👧 Step 1: Who is in your family?</H>
          <T sub>Add each person who owns something. Adults get an email whenever anything changes. Children need no email.</T>
          {[svc.me!, ...others].map((m) => (
            <T key={m.id} raw>
              ✓ {m.name} ({m.relation})
            </T>
          ))}
          <Field label="Name" value={name} onChange={setName} testID="setup-name" />
          <Chips label="Relation" options={RELATIONS.map((r) => ({ id: r, label: r }))} value={relation} onChange={setRelation} testID="setup-relation" />
          <Toggle label="Child (under 18)" value={minor} onChange={setMinor} testID="setup-minor" />
          {!minor ? <Field label="Email" value={email} onChange={setEmail} keyboard="email-address" testID="setup-email" /> : null}
          <Btn
            kind="secondary"
            icon="➕"
            label="Add this person"
            disabled={!name.trim()}
            testID="setup-add-member"
            onPress={async () => {
              try {
                await svc.addMember({ name: name.trim(), relation, role: minor ? 'minor' : 'adult', email: minor ? undefined : email.trim() });
                showToast(trf('{name} added', { name: name.trim() }));
                setName('');
                setEmail('');
                setMinor(false);
              } catch (e: any) {
                showToast(e?.message ?? String(e));
              }
            }}
          />
          <Btn label="Next: what do you own?" onPress={() => setStep(2)} testID="setup-next-1" />
        </Card>
      ) : null}
      {step === 2 ? (
        <Card>
          <H>🏠 Step 2: What kinds of assets does your family have?</H>
          <Chips label="What describes you best?" options={PROFILES.map((x) => ({ id: x.id, label: x.label }))} value={profile} onChange={(v) => void pickProfile(v)} testID="setup-profile" />
          <T sub>Tick everything that applies. We will remind you of anything not added yet.</T>
          <Row wrap>
            {svc.categories.map((c) => (
              <View key={c.id} style={{ flexGrow: 1, flexBasis: 150 }}>
                <Btn small kind={types.includes(c.id) ? 'primary' : 'secondary'} icon={types.includes(c.id) ? '✓' : c.icon} label={c.label} onPress={() => toggle(c.id)} testID={`setup-type-${c.id}`} />
              </View>
            ))}
          </Row>
          <Btn
            label="Next: add the first one"
            testID="setup-next-2"
            onPress={async () => {
              await svc.saveSetup(types, false, profile || undefined);
              setStep(3);
            }}
          />
        </Card>
      ) : null}
      {step === 3 ? (
        <Card>
          <H>✅ Step 3: Add your first asset</H>
          <T sub>You can say it, type it, or snap its document. The rest can be added any time; they stay on the Family tab as “Still to add”.</T>
          {types.slice(0, 6).map((id) => {
            const c = svc.category(id);
            return c ? <Btn key={id} kind="secondary" icon={c.icon} label={trf('Add {category}', { category: c.label })} onPress={async () => { await svc.saveSetup(types, true); go(`/asset/new?categoryId=${id}`); }} /> : null;
          })}
          <Btn icon="⚡" label="Say it or snap a document" testID="setup-quick" onPress={async () => { await svc.saveSetup(types, true); go('/asset/new'); }} />
          <Btn kind="ghost" label="I will do it later" testID="setup-finish" onPress={async () => { await svc.saveSetup(types, true); showToast('Setup saved'); go('/'); }} />
        </Card>
      ) : null}
    </Screen>
  );
}
