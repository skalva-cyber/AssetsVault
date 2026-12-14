import React, { useState } from 'react';
import { Btn, Card, Chips, Field, H, Screen, T } from '../components/ui';
import { istDateString, utf8Decode } from '../core/util';
import { confirmAsync, pickDocuments, saveOrShare } from '../lib/platform';
import { useVault } from '../lib/VaultContext';
import { buildNetWorthStatement } from '../core/networth';

// The export code (with the Excel and ZIP libraries, about 0.5 MB) loads only when a button here is pressed,
// so the app opens faster, above all on phones.
const lib = () => import('../core/exports');

export default function Exports() {
  const { svc, showToast } = useVault();
  const [member, setMember] = useState('all');
  const [cat, setCat] = useState('all');
  const [pass, setPass] = useState('');
  const [purpose, setPurpose] = useState('');
  const isAdmin = svc.me?.role === 'admin';
  const scope = { memberId: member === 'all' ? undefined : member, categoryId: cat === 'all' ? undefined : cat };
  const stamp = istDateString(svc.now());
  const name = (ext: string) => `AssetsVault-${member === 'all' ? 'Family' : svc.memberName(member)}${cat === 'all' ? '' : '-' + svc.category(cat)?.label}-${stamp}.${ext}`.replace(/[\s/]+/g, '_');
  const share = async (bytes: Uint8Array | string, file: string, mime: string) => {
    if (!(await confirmAsync('Export decrypted data?', 'The exported file is not protected by the vault. Keep it somewhere safe.', 'Export'))) return false;
    await saveOrShare(bytes, file, mime);
    return true;
  };
  return (
    <Screen title="Export & import">
      <Card testID="export-everything-card">
        <H>📥 Download everything (Excel)</H>
        <T sub>One Excel file with everything you can see: every asset (all on one sheet and one sheet per category), members, driving licence and passport details, the list of documents, loan repayments, value history, reminders, custom categories, the activity log and the bin. The document files themselves are in the ZIP below.</T>
        <T sub>{isAdmin ? 'As an admin you get the numbers in full (PAN, Aadhaar, account and ID numbers).' : 'Sensitive numbers are masked.'}</T>
        <Btn icon="📥" label="Download everything (Excel)" testID="export-everything" onPress={async () => share((await lib()).exportEverythingXlsx(svc, { full: isAdmin }), `AssetsVault-everything-${stamp}.xlsx`.replace(/[\s/]+/g, '_'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')} />
      </Card>
      <Card>
        <H>What to export</H>
        <Chips label="Member" options={[{ id: 'all', label: 'Whole family' }, ...svc.visibleMembers().map((m) => ({ id: m.id, label: m.name }))]} value={member} onChange={setMember} testID="export-member" />
        <Chips label="Category" options={[{ id: 'all', label: 'All categories' }, ...svc.categories.map((c) => ({ id: c.id, label: c.label }))]} value={cat} onChange={setCat} />
      </Card>
      <Card testID="networth-statement">
        <H>Net worth statement</H>
        <T sub>A dated, signable statement of what is owned and owed, with totals, for visa applications, loans and school fees. Uses the member chosen above.</T>
        <Field label="Purpose (optional)" value={purpose} onChange={setPurpose} placeholder="e.g. Visa application for Priya" testID="statement-purpose" />
        <Btn icon="📑" label="Make net worth statement (PDF)" testID="export-networth" onPress={async () => share(await buildNetWorthStatement(svc, { memberId: scope.memberId, purpose }), name('pdf').replace('AssetsVault-', 'Net-worth-statement-'), 'application/pdf')} />
      </Card>
      <Btn icon="📄" label="PDF asset statement" testID="export-pdf" onPress={async () => share(await (await lib()).exportPdfStatement(svc, scope), name('pdf'), 'application/pdf')} />
      <Btn icon="📊" label="Excel (one sheet per category)" testID="export-xlsx" onPress={async () => share((await lib()).exportXlsx(svc, scope), name('xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')} />
      <Btn icon="🧾" label="CSV" testID="export-csv" onPress={async () => share((await lib()).exportCsv(svc, scope), name('csv'), 'text/csv')} />
      <Btn
        icon="🗜️"
        label="ZIP of all documents (Member/Category/Asset)"
        testID="export-zip"
        onPress={async () => {
          const { bytes, count } = await (await lib()).exportDocumentsZip(svc, scope);
          showToast(`${count} documents packed`);
          await share(bytes, name('zip'), 'application/zip');
        }}
      />
      {isAdmin ? (
        <Card>
          <H>Full backup (JSON)</H>
          <Field label="Backup passphrase (recommended)" value={pass} onChange={setPass} secure testID="backup-pass" hint="With a passphrase the backup is encrypted (AES-256). Without it, it is plain JSON." />
          <Btn
            icon="💾"
            label="Export backup incl. documents"
            testID="export-json"
            onPress={async () => {
              if (await share(await (await lib()).exportJsonBackup(svc, { passphrase: pass || undefined, includeFiles: true }), `AssetsVault-backup-${stamp}${pass ? '.encrypted' : ''}.json`, 'application/json')) await svc.markBackedUp();
            }}
          />
          <Btn
            kind="secondary"
            icon="♻️"
            label="Restore from backup"
            onPress={async () => {
              const [f] = await pickDocuments();
              if (!f) return;
              const counts = await (await lib()).importJsonBackup(svc, utf8Decode(f.bytes), pass || undefined);
              showToast(`Restored ${counts.assets} assets, ${counts.documents} documents`);
            }}
          />
        </Card>
      ) : null}
      {isAdmin ? (
        <Card>
          <H>Excel import</H>
          <T sub>Download the template, fill one row per asset in its category sheet, then import it.</T>
          <Btn kind="secondary" icon="⬇️" label="Download Excel template" onPress={async () => saveOrShare((await lib()).excelTemplate(svc), 'AssetsVault-import-template.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')} />
          <Btn
            kind="secondary"
            icon="⬆️"
            label="Import filled template"
            onPress={async () => {
              const [f] = await pickDocuments();
              if (!f) return;
              const res = await (await lib()).importExcel(svc, f.bytes);
              const bad = res.filter((r) => !r.ok);
              showToast(`${res.length - bad.length} imported${bad.length ? `, ${bad.length} failed: ${bad[0].error}` : ''}`);
            }}
          />
        </Card>
      ) : null}
    </Screen>
  );
}
