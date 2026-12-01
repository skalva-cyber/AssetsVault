import React, { useState } from 'react';
import { Btn, Card, Chips, Field, H, Row, Screen, T } from '../components/ui';
import { CATEGORY_TEMPLATES, CUSTOM_FIELD_TYPES } from '../core/categories';
import { useRouter } from 'expo-router';
import { FieldDef } from '../core/types';
import { useVault } from '../lib/VaultContext';
import { confirmAsync } from '../lib/platform';

export default function Categories() {
  const { svc, showToast } = useVault();
  const router = useRouter();
  const live = svc.customCategories.filter((c) => !(c as any).deletedAt);
  const [label, setLabel] = useState('');
  const [icon, setIcon] = useState('🧩');
  const [docTypes, setDocTypes] = useState('Certificate, Receipt, Photo, Other');
  const [fields, setFields] = useState<FieldDef[]>([]);
  const [fl, setFl] = useState('');
  const [ft, setFt] = useState<FieldDef['type']>('text');
  const [opts, setOpts] = useState('');
  return (
    <Screen title="Custom categories">
      <Card testID="templates">
        <H>Ready-made templates</H>
        <T sub>One tap adds a category with the right fields and a status (unsold, booked, sold) so you can see what is left at a glance. Then add many units at once.</T>
        {CATEGORY_TEMPLATES.map((tp) => {
          const added = live.find((c) => c.id === tp.id);
          return (
            <Row key={tp.id} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <T style={{ flex: 1 }}>{tp.icon} {tp.label} · {tp.audience}</T>
              {added ? (
                <Btn small kind="secondary" label="Add many" testID={`bulk-${tp.id}`} onPress={() => router.push({ pathname: '/asset/bulk', params: { categoryId: added.id } })} />
              ) : (
                <Btn
                  small
                  label="+ Add"
                  testID={`add-${tp.id}`}
                  onPress={async () => {
                    const c = await svc.addTemplateCategory(tp.id);
                    showToast(`“${c.label}” added`);
                  }}
                />
              )}
            </Row>
          );
        })}
      </Card>
      {live.map((c) => (
        <Card key={c.id}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <T bold style={{ flex: 1 }}>{c.icon} {c.label}</T>
            <Btn
              small
              kind="ghost"
              label="🗑️"
              accessibilityLabel="Delete category"
              testID={`delete-cat-${c.label}`}
              onPress={async () => {
                if (!(await confirmAsync('Delete category', `Delete the category “${c.label}”?`, 'Delete'))) return;
                await svc.deleteCustomCategory(c.id);
                showToast(`Category “${c.label}” deleted`);
              }}
            />
          </Row>
          <T sub>{c.fields.map((f) => `${f.label} (${f.type})`).join(' · ') || 'No extra fields'}</T>
        </Card>
      ))}
      <Card>
        <H>New category</H>
        <Field label="Name" value={label} onChange={setLabel} testID="cat-name" placeholder="e.g. Gold bonds, Art, Crypto" />
        <Field label="Icon (emoji)" value={icon} onChange={setIcon} />
        <Field label="Document types (comma separated)" value={docTypes} onChange={setDocTypes} />
        <H>Fields</H>
        {fields.map((f, i) => (
          <Row key={f.key} style={{ justifyContent: 'space-between' }}>
            <T>{f.label} · {f.type}{f.options ? ` (${f.options.join('/')})` : ''}</T>
            <Btn small kind="ghost" label="Remove" onPress={() => setFields(fields.filter((_, j) => j !== i))} />
          </Row>
        ))}
        <Field label="Field name" value={fl} onChange={setFl} testID="field-name" />
        <Chips label="Field type" options={CUSTOM_FIELD_TYPES.map((t) => ({ id: t, label: t }))} value={ft} onChange={(v) => setFt(v as any)} />
        {ft === 'dropdown' ? <Field label="Options (comma separated)" value={opts} onChange={setOpts} /> : null}
        <Btn
          small
          kind="secondary"
          label="+ Add field"
          testID="add-field"
          onPress={() => {
            if (!fl.trim()) throw new Error('Enter a field name');
            const key = fl.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + fields.length;
            setFields([...fields, { key, label: fl.trim(), type: ft, options: ft === 'dropdown' ? opts.split(',').map((s) => s.trim()).filter(Boolean) : undefined }]);
            setFl('');
            setOpts('');
          }}
        />
        <Btn
          label="Create category"
          testID="create-category"
          onPress={async () => {
            await svc.addCustomCategory({ label, icon: icon || '🧩', fields, docTypes: docTypes.split(',').map((s) => s.trim()).filter(Boolean), recommendedDocs: [] });
            showToast(`Category “${label}” created`);
            setLabel('');
            setFields([]);
          }}
        />
      </Card>
    </Screen>
  );
}
