import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { DocumentList } from '../../components/DocumentList';
import { Badge, Btn, Card, Chips, DateField, Empty, Field, H, Row, Screen, T, Toggle, useGo } from '../../components/ui';
import { IDENTITY_RECOMMENDED } from '../../core/categories';
import { kindLabel } from '../../core/service';
import { maskSsn, US_STATES } from '../../core/region';
import { IdentityKind } from '../../core/types';
import { daysBetween, formatDate, istDateString, mask } from '../../core/util';
import { confirmAsync } from '../../lib/platform';
import { useVault } from '../../lib/VaultContext';

function IdentityCard({ memberId, kind, canEdit }: { memberId: string; kind: IdentityKind; canEdit: boolean }) {
  const { svc, showToast } = useVault();
  const rec = svc.identitiesFor(memberId).find((i) => i.kind === kind);
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState<any>({});
  const start = () => {
    setF({ number: rec?.number ?? '', issuedBy: rec?.issuedBy ?? '', vehicleClasses: rec?.vehicleClasses ?? '', fileNumber: rec?.fileNumber ?? '', issueDate: rec?.issueDate, expiryDate: rec?.expiryDate });
    setEditing(true);
  };
  const days = rec?.expiryDate ? daysBetween(istDateString(svc.now()), rec.expiryDate) : null;
  // US families: "Driver's license", issuing state (2 letters) and license class; India keeps RTO and LMV/MCWG.
  const us = svc.region === 'US';
  const title = kind === 'passport' ? '🛂 Passport' : kind === 'state_id' ? '🪪 State ID' : us ? "🪪 Driver's license" : '🪪 Driving licence';
  const numberLabel = kind === 'passport' ? 'Passport number' : kind === 'state_id' ? 'State ID number' : us ? 'License number' : 'Licence number';
  const issuedLabel = kind === 'passport' ? 'Place of issue' : kind === 'state_id' || us ? 'Issuing state (e.g. CA, TX, NJ)' : 'Issuing state / RTO';
  return (
    <Card testID={`identity-${kind}`}>
      <H>{title}</H>
      {editing ? (
        <>
          <Field label={numberLabel} value={f.number} onChange={(v) => setF({ ...f, number: v })} testID={`${kind}-number`} />
          <Field
            label={issuedLabel}
            value={f.issuedBy}
            onChange={(v) => setF({ ...f, issuedBy: kind === 'state_id' ? v.toUpperCase().slice(0, 2) : v })}
            testID={`${kind}-issuedBy`}
            hint={kind === 'state_id' && f.issuedBy && !US_STATES.includes(String(f.issuedBy).toUpperCase()) ? 'Use the 2-letter state code, e.g. CA' : undefined}
          />
          {kind === 'driving_licence' ? (
            <Field label={us ? 'License class (e.g. Class C)' : 'Vehicle classes (e.g. LMV, MCWG)'} value={f.vehicleClasses} onChange={(v) => setF({ ...f, vehicleClasses: v })} />
          ) : kind === 'passport' ? (
            <Field label="File number" value={f.fileNumber} onChange={(v) => setF({ ...f, fileNumber: v })} />
          ) : null}
          <DateField label="Issue date" value={f.issueDate} onChange={(v) => setF({ ...f, issueDate: v })} />
          <DateField label="Expiry date" value={f.expiryDate} onChange={(v) => setF({ ...f, expiryDate: v })} testID={`${kind}-expiry`} />
          <Row>
            <Btn
              label="Save"
              testID={`${kind}-save`}
              onPress={async () => {
                if (kind === 'state_id' && f.issuedBy && !US_STATES.includes(String(f.issuedBy).toUpperCase())) throw new Error('Use the 2-letter state code, e.g. CA');
                await svc.saveIdentity(memberId, kind, f);
                setEditing(false);
                showToast(`${kindLabel(kind)} saved. Reminders at 6, 3 and 1 month before expiry.`);
              }}
            />
            <Btn kind="ghost" label="Cancel" onPress={() => setEditing(false)} />
          </Row>
        </>
      ) : rec ? (
        <>
          <T>
            No. {mask(rec.number)} {rec.issuedBy ? `· ${rec.issuedBy}` : ''} {rec.vehicleClasses ? `· ${rec.vehicleClasses}` : ''} {rec.fileNumber ? `· File ${mask(rec.fileNumber)}` : ''}
          </T>
          <T sub>
            Issued {formatDate(rec.issueDate) || '—'} · Expires {formatDate(rec.expiryDate) || '—'}
          </T>
          {days != null && days <= 180 ? <Badge label={days < 0 ? 'Expired' : `${days} days left`} tone={days < 30 ? 'danger' : 'warn'} /> : null}
          <DocumentList parentType="identity" parentId={rec.id} recommended={IDENTITY_RECOMMENDED[kind]} canEdit={canEdit} title="Copies" />
          {canEdit ? (
            <Row>
              <Btn small kind="secondary" label="Edit" onPress={start} />
              <Btn
                small
                kind="ghost"
                label="Remove"
                onPress={async () => {
                  if (await confirmAsync('Remove record?', `Remove ${kindLabel(kind)} details?`, 'Remove')) await svc.deleteIdentity(rec.id);
                }}
              />
            </Row>
          ) : null}
        </>
      ) : canEdit ? (
        <Btn kind="secondary" label={`Add ${kindLabel(kind).toLowerCase()} details`} onPress={start} testID={`add-${kind}`} />
      ) : (
        <T sub>Not added.</T>
      )}
    </Card>
  );
}

export default function MemberScreen() {
  const { svc, showToast } = useVault();
  const [moveAllTo, setMoveAllTo] = useState<string | undefined>();
  const { id } = useLocalSearchParams<{ id: string }>();
  const go = useGo();
  const router = useRouter();
  const m = svc.member(id);
  if (!m || m.deletedAt || !svc.visibleMembers().some((x) => x.id === id)) return <Screen title="Member"><Empty text="Member not available." /></Screen>;
  const me = svc.me!;
  const isAdmin = me.role === 'admin';
  const canEdit = isAdmin || me.id === m.id || !!m.guardianIds?.includes(me.id);
  // Guardians may add documents and ID details for a child, but only admins and the person themselves change the profile.
  const canEditProfile = isAdmin || me.id === m.id;
  // Switches save at once; show the reason if the save is refused instead of failing silently.
  const save = (patch: Parameters<typeof svc.updateMember>[1]) => svc.updateMember(m.id, patch).catch((e: any) => showToast(e?.message ?? String(e)));
  const others = svc.activeMembers.filter((x) => x.id !== m.id);
  const owned = svc.liveAssets().filter((a) => a.owners.some((o) => o.memberId === m.id)).length;
  return (
    <Screen title={m.name}>
      <Card>
        <T size={22} bold>{m.name}</T>
        <T sub>
          {m.relation} · {m.role === 'admin' ? 'Household admin' : m.role === 'minor' ? 'Minor – managed by parents, no login' : 'Adult member'}
        </T>
        {m.dob ? <T>Date of birth: {formatDate(m.dob)}</T> : null}
        <T>Email: {m.email ?? (m.role === 'minor' ? 'none – alerts go to parents' : '—')}</T>
        {m.mobile ? <T>Mobile: {m.mobile}</T> : null}
        {m.pan ? <T>PAN: {mask(m.pan)}</T> : null}
        {m.aadhaar ? <T>Aadhaar: {mask(m.aadhaar)}</T> : null}
        {m.ssnLast4 ? <T testID="profile-ssn">SSN (last 4 only): {maskSsn(m.ssnLast4)}</T> : null}
        {canEditProfile ? <Btn small kind="secondary" label="Edit profile" onPress={() => go('/member/edit', { id: m.id })} testID="edit-member" /> : null}
      </Card>
      <IdentityCard memberId={m.id} kind="driving_licence" canEdit={canEdit} />
      {svc.region === 'US' || svc.identitiesFor(m.id).some((i) => i.kind === 'state_id') ? <IdentityCard memberId={m.id} kind="state_id" canEdit={canEdit} /> : null}
      <IdentityCard memberId={m.id} kind="passport" canEdit={canEdit} />
      <DocumentList parentType="member" parentId={m.id} canEdit={canEdit} title={svc.region === 'US' ? 'Profile documents (photo)' : 'Profile documents (photo, PAN, Aadhaar)'} />
      {m.email ? (
        <Card>
          <H>Email alerts</H>
          <Toggle label="Emails for additions and edits" value={m.notificationPrefs?.updates !== false} disabled={!canEditProfile} onChange={(v) => save({ notificationPrefs: { ...m.notificationPrefs, updates: v } })} />
          {m.notificationPrefs?.updates !== false ? (
            <Toggle
              label="Group them into one email a day (daily digest)"
              value={!!m.notificationPrefs?.digest}
              disabled={!canEditProfile}
              testID="digest-toggle"
              onChange={(v) => save({ notificationPrefs: { ...m.notificationPrefs, updates: true, digest: v } })}
            />
          ) : null}
          <T sub>Delete alerts and the quarterly summary are always sent and cannot be turned off.</T>
        </Card>
      ) : null}
      {isAdmin && m.role === 'adult' ? (
        <Card testID="member-permissions">
          <H>What they can do</H>
          <Toggle label="View only (can look, cannot add, edit or delete)" value={!!m.viewOnly} testID="view-only-toggle" onChange={(v) => save({ viewOnly: v })} />
          <Toggle label="Hide amounts from them (values show as ••••)" value={!!m.hideValues} testID="hide-values-toggle" onChange={(v) => save({ hideValues: v })} />
          <T sub>Useful for a child, an accountant or a helper who only needs to see what exists and where the papers are.</T>
        </Card>
      ) : null}
      {isAdmin && m.role === 'adult' ? (
        <Card>
          <H>Can view these members' assets</H>
          <T sub>Adults see only their own assets unless you allow more.</T>
          {others.map((o) => (
            <Toggle
              key={o.id}
              label={o.name}
              value={!!m.canViewMemberIds?.includes(o.id)}
              testID={`grant-${o.name}`}
              onChange={(v) => save({ canViewMemberIds: v ? [...(m.canViewMemberIds ?? []), o.id] : (m.canViewMemberIds ?? []).filter((x) => x !== o.id) })}
            />
          ))}
        </Card>
      ) : null}
      {isAdmin && m.role === 'minor' ? (
        <Card>
          <H>Guardians (receive {m.name}'s alerts)</H>
          {others.filter((o) => o.role !== 'minor').map((o) => (
            <Toggle key={o.id} label={o.name} value={!!m.guardianIds?.includes(o.id)} onChange={(v) => save({ guardianIds: v ? [...(m.guardianIds ?? []), o.id] : (m.guardianIds ?? []).filter((x) => x !== o.id) })} />
          ))}
        </Card>
      ) : null}
      {isAdmin && owned > 0 && others.length ? (
        <Card testID="transfer-all-card">
          <H>Transfer {m.name}'s assets</H>
          <T sub>Moves all {owned} of {m.name}'s assets (with their documents and history) to another member in one step, e.g. on marriage, moving abroad or succession. Joint owners keep their share.</T>
          <Chips options={others.map((o) => ({ id: o.id, label: o.name }))} value={moveAllTo} onChange={setMoveAllTo} testID="transfer-all-to" />
          <Btn
            kind="secondary"
            icon="➡️"
            label={moveAllTo ? `Transfer all to ${svc.memberName(moveAllTo)}` : 'Pick who receives them'}
            disabled={!moveAllTo}
            testID="transfer-all"
            onPress={async () => {
              if (!moveAllTo) return;
              if (!(await confirmAsync('Transfer all assets?', `All ${owned} of ${m.name}'s assets will move to ${svc.memberName(moveAllTo)}.`, 'Transfer'))) return;
              const n = await svc.transferAssets(m.id, moveAllTo);
              showToast(`${n} assets transferred to ${svc.memberName(moveAllTo)}. The family will be emailed.`);
              setMoveAllTo(undefined);
            }}
          />
        </Card>
      ) : null}
      <Btn kind="ghost" icon="🕘" label="Activity" onPress={() => go('/activity', { memberId: m.id })} />
      {isAdmin && m.id !== me.id ? (
        <Btn
          kind="danger"
          label={`Remove ${m.name} from the household`}
          onPress={async () => {
            if (!(await confirmAsync('Remove member?', `${m.name} will lose access. Their assets must be reassigned first.`, 'Remove'))) return;
            const r = await svc.deleteMember(m.id);
            showToast(r.pendingApproval ? 'Waiting for a second admin to approve' : svc.household?.extraLock && m.email ? 'Member removed. New files now use a new family key. Also change the extra-lock passphrase (Settings → Security).' : 'Member removed');
            if (!r.pendingApproval) router.back();
          }}
        />
      ) : null}
    </Screen>
  );
}
