import React, { useState } from 'react';
import { Badge, Btn, Card, Chips, DateField, Empty, Field, H, Row, Screen, T, useGo } from '../components/ui';
import { icsEvent } from '../core/ics';
import { Reminder } from '../core/service';
import { formatDate } from '../core/util';
import { tr } from '../lib/i18n';
import { saveOrShare } from '../lib/platform';
import { useVault } from '../lib/VaultContext';

export default function Reminders() {
  const { svc, showToast } = useVault();
  const go = useGo();
  const isAdmin = svc.me?.role === 'admin';
  const list = svc.reminders(365);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ title: '', date: undefined as string | undefined, repeat: 'yearly', notes: '' });
  const open = (r: Reminder) =>
    r.entityType === 'custom' ? null : go(r.entityType === 'asset' ? `/asset/${r.entityId}` : r.entityType === 'identity' ? `/member/${r.memberIds[0]}` : `/doc/${r.entityId}`);
  const custom = svc.household?.settings.customReminders ?? [];
  return (
    <Screen title="Reminders">
      <T sub>Premiums, EMIs, renewals, locker rent, loan dues, vehicle insurance / PUC, licence, passport and document expiry, plus anything you add. Licence and passport holders are emailed 6, 3 and 1 month before expiry; other documents a month before.</T>
      {isAdmin ? (
        adding ? (
          <Card testID="custom-reminder-form">
            <H>New reminder</H>
            <Field label="What" value={form.title} onChange={(v) => setForm({ ...form, title: v })} placeholder="e.g. Property tax, FD maturity, SIP review" testID="rem-title" />
            <DateField label="Date" value={form.date} onChange={(v) => setForm({ ...form, date: v })} testID="rem-date" />
            <Chips label="Repeats" options={[{ id: 'none', label: 'Once' }, { id: 'monthly', label: 'Every month' }, { id: 'yearly', label: 'Every year' }]} value={form.repeat} onChange={(v) => setForm({ ...form, repeat: v })} testID="rem-repeat" />
            <Field label="Notes (optional)" value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} />
            <Row wrap>
              <Btn
                label="Save reminder"
                testID="rem-save"
                onPress={async () => {
                  await svc.addCustomReminder({ title: form.title, date: form.date ?? '', repeat: form.repeat as any, notes: form.notes });
                  setForm({ title: '', date: undefined, repeat: 'yearly', notes: '' });
                  setAdding(false);
                  showToast('Reminder added');
                }}
              />
              <Btn kind="ghost" label="Cancel" onPress={() => setAdding(false)} />
            </Row>
          </Card>
        ) : (
          <Btn kind="secondary" icon="➕" label="Add your own reminder" onPress={() => setAdding(true)} testID="rem-add" />
        )
      ) : null}
      {!list.length ? <Empty text="Nothing due in the next 12 months." /> : null}
      {list.map((r) => (
        <Card key={r.id} onPress={r.entityType === 'custom' ? undefined : () => open(r)} testID={`reminder-${r.label}`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold style={{ flex: 1 }}>{r.label}</T>
            <Badge label={r.daysLeft < 0 ? `${-r.daysLeft} days overdue` : r.daysLeft === 0 ? 'Today' : `in ${r.daysLeft} days`} tone={r.daysLeft < 0 ? 'danger' : r.daysLeft <= 30 ? 'warn' : 'neutral'} />
          </Row>
          {r.title ? <T>{r.title}</T> : null}
          <T sub>{formatDate(r.date)}{r.memberIds.length ? ` · ${r.memberIds.map((m) => svc.memberName(m)).join(', ')}` : ''}</T>
          <Row wrap>
            <Btn
              small
              kind="ghost"
              icon="📅"
              label="Add to calendar"
              testID={`ics-${r.label}`}
              onPress={() => saveOrShare(icsEvent({ id: r.id, title: `${tr(r.label)}${r.title ? `: ${r.title}` : ''}`, date: r.date, description: 'From AssetsVault', repeat: custom.find((c) => c.id === r.customId)?.repeat, now: svc.now() }), `${r.label.replace(/[^A-Za-z0-9]+/g, '-')}.ics`, 'text/calendar')}
            />
            {isAdmin ? <Btn small kind="ghost" icon="✅" label="Done" testID={`done-${r.label}`} onPress={async () => { await svc.markReminderDone(r.id); showToast('Marked done'); }} /> : null}
            {isAdmin ? <Btn small kind="ghost" icon="💤" label="Snooze a week" onPress={async () => { await svc.snoozeReminder(r.id, 7); showToast('Snoozed for 7 days'); }} /> : null}
            {isAdmin && r.entityType === 'custom' ? <Btn small kind="ghost" icon="🗑" label="Delete" onPress={() => svc.deleteCustomReminder(r.customId!)} /> : null}
          </Row>
        </Card>
      ))}
    </Screen>
  );
}
