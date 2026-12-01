import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Btn, Card, Chips, DateField, Field, Screen, T } from '../../components/ui';
import { Role } from '../../core/types';
import { useVault } from '../../lib/VaultContext';

const RELATIONS = ['Husband', 'Wife', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister', 'Other'];

export default function EditMember() {
  const { svc, showToast } = useVault();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const m = id ? svc.member(id) : undefined;
  const isAdmin = svc.me?.role === 'admin';
  const [f, setF] = useState({
    name: m?.name ?? '',
    relation: m?.relation ?? 'Son',
    role: (m?.role ?? 'adult') as Role,
    dob: m?.dob,
    email: m?.email ?? '',
    mobile: m?.mobile ?? '',
    pan: m?.pan ?? '',
    aadhaar: m?.aadhaar ?? '',
  });
  if (!isAdmin && (!m || m.id !== svc.me?.id))
    return <Screen title={m ? `Edit ${m.name}` : 'Add family member'}><T>{m ? 'You can only edit your own profile' : 'Only the head of the household can set this up.'}</T></Screen>;
  return (
    <Screen title={m ? `Edit ${m.name}` : 'Add family member'}>
      <Card>
        <Field label="Name *" value={f.name} onChange={(v) => setF({ ...f, name: v })} testID="member-name" />
        <Chips label="Relation" options={RELATIONS.map((r) => ({ id: r, label: r }))} value={RELATIONS.includes(f.relation) ? f.relation : 'Other'} onChange={(v) => setF({ ...f, relation: v })} testID="relation" />
        {isAdmin ? (
          <Chips
            label="Role"
            options={[
              { id: 'admin', label: 'Admin (full access)' },
              { id: 'adult', label: 'Adult' },
              { id: 'minor', label: 'Minor (no login)' },
            ]}
            value={f.role}
            onChange={(v) => setF({ ...f, role: v as Role })}
            testID="role"
          />
        ) : null}
        <DateField label="Date of birth" value={f.dob} onChange={(v) => setF({ ...f, dob: v })} />
        {isAdmin || !m ? (
          <Field label={f.role === 'minor' ? 'Email (optional – alerts go to parents if blank)' : 'Email * (for sign-in and alerts)'} value={f.email} onChange={(v) => setF({ ...f, email: v })} keyboard="email-address" testID="member-email" />
        ) : (
          <T sub>Email: {f.email || '—'} (your sign-in email; ask a household admin to change it)</T>
        )}
        <Field label="Mobile" value={f.mobile} onChange={(v) => setF({ ...f, mobile: v })} keyboard="phone-pad" />
        <Field label="PAN (optional, shown masked)" value={f.pan} onChange={(v) => setF({ ...f, pan: v.toUpperCase() })} />
        <Field label="Aadhaar (optional, shown masked)" value={f.aadhaar} onChange={(v) => setF({ ...f, aadhaar: v.replace(/\D/g, '') })} keyboard="numeric" />
        {!m ? <T sub>Adding a member creates their tab immediately and everyone is emailed. Adults and admins sign in with this email: a 6-digit code is sent to it each time, or they can use Google.</T> : null}
      </Card>
      <Btn
        label={m ? 'Save' : 'Add member'}
        testID="save-member"
        onPress={async () => {
          const input = { ...f, email: m ? f.email : f.email || undefined, mobile: f.mobile || undefined, pan: f.pan || undefined, aadhaar: f.aadhaar || undefined };
          if (m) await svc.updateMember(m.id, isAdmin ? input : { ...input, role: undefined });
          else await svc.addMember(input);
          showToast(m ? 'Saved' : `${f.name} added`);
          router.back();
        }}
      />
    </Screen>
  );
}
