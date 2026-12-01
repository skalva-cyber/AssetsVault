// Nominee hand-over: who should be told, after how long without an admin opening the app, and a sealed pack for them.
import React, { useState } from 'react';
import { Btn, Card, Chips, Field, H, Row, Screen, T, Toggle } from '../components/ui';
import { buildHandoverPack, Nominee } from '../core/handover';
import { ALLOCATION_GROUPS } from '../core/categories';
import { formatDate, istDateString } from '../core/util';
import { trf } from '../lib/i18n';
import { saveOrShare } from '../lib/platform';
import { useVault } from '../lib/VaultContext';

export default function Handover() {
  const { svc, showToast } = useVault();
  const h = svc.household!.settings.handover ?? { nominees: [], inactiveDays: 90 };
  const isAdmin = svc.me?.role === 'admin';
  const [n, setN] = useState<Nominee>({ name: '', email: '', relation: '' });
  const [whereKept, setWhereKept] = useState(h.whereKept ?? '');
  const [note, setNote] = useState(h.note ?? '');
  const [pass, setPass] = useState('');
  const [files, setFiles] = useState(true);
  const [busy, setBusy] = useState(false);
  const [packFor, setPackFor] = useState('all');
  const SCOPES = [...ALLOCATION_GROUPS.map((g) => ({ id: g.id, label: g.label })), { id: 'debts', label: 'Debts' }];
  const setScope = (i: number, id: string) => {
    const cur = h.nominees[i].scope ?? [];
    const scope = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    void save({ nominees: h.nominees.map((x, j) => (j === i ? { ...x, scope: scope.length ? scope : undefined } : x)) });
  };
  const paused = h.pausedUntil && h.pausedUntil > svc.now().toISOString();
  const save = async (patch: Parameters<typeof svc.setHandover>[0], msg = 'Saved') => {
    try {
      await svc.setHandover(patch);
      showToast(msg);
    } catch (e: any) {
      showToast(e?.message ?? String(e));
    }
  };
  if (!isAdmin) return <Screen title="Nominee hand-over"><T>Only the head of the household can set this up.</T></Screen>;
  return (
    <Screen title="Nominee hand-over" testID="handover">
      <Card>
        <H>🤝 If something happens to you</H>
        <T sub>Choose trusted people (a nominee, an adult child, a lawyer). If no admin opens AssetsVault for the time you choose, we first email you warnings 30, 14, 7 and 1 day before, then email your nominees where the papers are kept. The email never contains account or ID numbers.</T>
      </Card>
      <Card testID="nominees">
        <H>Nominees</H>
        {h.nominees.length ? (
          h.nominees.map((x, i) => (
            <React.Fragment key={x.email}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T style={{ flex: 1 }} raw>
                  {x.name} {x.relation ? `(${x.relation})` : ''} · {x.email}
                </T>
                <Btn small kind="ghost" label="Remove" onPress={() => save({ nominees: h.nominees.filter((_, j) => j !== i) }, 'Nominee removed')} />
              </Row>
              <T sub>{x.scope?.length ? 'Their pack shows only:' : 'Their pack shows everything. Tap to limit it to:'}</T>
              <Row wrap>
                {SCOPES.map((sc) => (
                  <Btn key={sc.id} small kind={x.scope?.includes(sc.id) ? 'primary' : 'ghost'} label={sc.label} testID={`scope-${i}-${sc.id}`} onPress={() => setScope(i, sc.id)} />
                ))}
              </Row>
            </React.Fragment>
          ))
        ) : (
          <T sub>No nominees yet.</T>
        )}
        <Field label="Nominee name" value={n.name} onChange={(v) => setN({ ...n, name: v })} testID="nominee-name" />
        <Field label="Relation (optional)" value={n.relation} onChange={(v) => setN({ ...n, relation: v })} testID="nominee-relation" />
        <Field label="Email" value={n.email} onChange={(v) => setN({ ...n, email: v.trim() })} keyboard="email-address" testID="nominee-email" />
        <Btn kind="secondary" icon="➕" label="Add nominee" disabled={!n.name.trim() || !n.email} testID="nominee-add" onPress={async () => { await save({ nominees: [...h.nominees, { ...n, name: n.name.trim() }] }, trf('{name} added', { name: n.name.trim() })); setN({ name: '', email: '', relation: '' }); }} />
      </Card>
      <Card>
        <H>When to tell them</H>
        <Chips
          label="Tell nominees if no admin opens the app for"
          options={[{ id: '0', label: 'Off' }, { id: '60', label: '60 days' }, { id: '90', label: '90 days' }, { id: '180', label: '180 days' }]}
          value={String(h.inactiveDays)}
          onChange={(v) => save({ inactiveDays: Number(v), warnedAt: undefined, notifiedAt: undefined })}
          testID="inactive-days"
        />
        <Row wrap>
          {paused ? (
            <Btn small kind="secondary" label="Resume now" testID="handover-resume" onPress={() => save({ pausedUntil: undefined, lastActiveAt: svc.now().toISOString() }, 'Check resumed')} />
          ) : (
            [30, 90, 180].map((d) => (
              <Btn key={d} small kind="ghost" icon="✈️" label={trf('Pause {n} days', { n: String(d) })} testID={`handover-pause-${d}`} onPress={() => save({ pausedUntil: new Date(svc.now().getTime() + d * 86_400_000).toISOString(), warnedAt: undefined, warnedLevel: undefined }, 'Paused while you are away')} />
            ))
          )}
        </Row>
        {paused ? <T sub bold testID="handover-paused">{trf('Paused until {date}. Nobody is emailed and the days away do not count.', { date: formatDate(h.pausedUntil!.slice(0, 10)) })}</T> : <T sub>Travelling or in hospital? Pause the check so your nominees are not emailed by mistake.</T>}
        {h.lastActiveAt ? <T sub>{trf('Last opened by an admin: {date}', { date: formatDate(h.lastActiveAt.slice(0, 10)) })}</T> : null}
        {h.notifiedAt ? <T sub bold>{trf('Nominees were told on {date}', { date: formatDate(h.notifiedAt.slice(0, 10)) })}</T> : null}
        <Field label="Where the pack and original papers are kept" value={whereKept} onChange={setWhereKept} multiline placeholder="e.g. Pen drive in the blue almirah; originals in SBI locker 214" testID="where-kept" />
        <Field label="A note for your nominees (optional)" value={note} onChange={setNote} multiline testID="handover-note" />
        <Btn label="Save" onPress={() => save({ whereKept: whereKept.trim() || undefined, note: note.trim() || undefined })} testID="handover-save" />
      </Card>
      <Card testID="pack">
        <H>🔒 Sealed hand-over pack</H>
        <T sub>One file that opens in any browser, even offline, after typing the passphrase. It lists every member, asset, ID and document. Keep it on a pen drive with the papers, and tell your nominee the passphrase in person or in your will.</T>
        <Field label="Passphrase (at least 8 characters)" value={pass} onChange={setPass} secure testID="pack-pass" />
        <Toggle label="Include document copies (larger file)" value={files} onChange={setFiles} testID="pack-files" />
        {h.nominees.some((x) => x.scope?.length) ? (
          <Chips label="Make the pack for" options={[{ id: 'all', label: 'Everyone (full pack)' }, ...h.nominees.map((x) => ({ id: x.email, label: x.name }))]} value={packFor} onChange={setPackFor} testID="pack-for" />
        ) : null}
        <Btn
          icon="📦"
          label="Make hand-over pack"
          busy={busy}
          disabled={pass.length < 8}
          testID="pack-make"
          onPress={async () => {
            setBusy(true);
            try {
              const nominee = h.nominees.find((x) => x.email === packFor);
              const html = await buildHandoverPack(svc, pass, { includeFiles: files, nominee });
              const who = nominee ? `-${nominee.name.replace(/[^A-Za-z0-9]+/g, '')}` : '';
              await saveOrShare(html, `AssetsVault-handover${who}-${istDateString(svc.now())}.html`, 'text/html');
              await svc.setHandover({ packCreatedAt: svc.now().toISOString() });
              setPass('');
              showToast('Hand-over pack saved. Store it with your papers.');
            } catch (e: any) {
              showToast(e?.message ?? String(e));
            } finally {
              setBusy(false);
            }
          }}
        />
        {h.packCreatedAt ? <T sub>{trf('Last pack made on {date}', { date: formatDate(h.packCreatedAt.slice(0, 10)) })}</T> : null}
      </Card>
    </Screen>
  );
}
