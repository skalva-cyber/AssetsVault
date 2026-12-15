// Add documents: pick files (PDF/JPG/PNG/HEIC), take a photo (with crop), or scan several pages into one PDF.
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Image, View } from 'react-native';
import { Btn, Card, Chips, DateField, Field, H, Row, Screen, T, Toggle } from '../../components/ui';
import { IDENTITY_DOC_TYPES } from '../../core/categories';
import { imagesToPdf } from '../../core/pdf';
import { MAX_FILE_BYTES } from '../../core/service';
import { DocParentType } from '../../core/types';
import { toBase64 } from '../../core/util';
import { PickedFile, pickDocuments, pickImages, takePhoto } from '../../lib/platform';
import { useVault } from '../../lib/VaultContext';
import { guessDocMeta } from '../../core/docmeta';
import { formatDate } from '../../core/util';
import { readDocumentText } from '../../lib/ocr';
import { currentLanguage, tr } from '../../lib/i18n';

export default function AddDocument() {
  const { svc, showToast } = useVault();
  const router = useRouter();
  const p = useLocalSearchParams<{ parentType: DocParentType; parentId: string }>();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [scanPages, setScanPages] = useState<PickedFile[]>([]);
  const [text, setText] = useState('');
  const [reading, setReading] = useState('');
  const [locked, setLocked] = useState(false);
  const [lockPass, setLockPass] = useState('');
  const [meta, setMeta] = useState({ docType: '', title: '', docNumber: '', issueDate: undefined as string | undefined, expiryDate: undefined as string | undefined, notes: '' });

  let docTypes: string[] = ['Other'];
  if (p.parentType === 'asset') { const pa = svc.asset(p.parentId); docTypes = (pa && svc.categoryFor(pa)?.docTypes) || docTypes; }
  else if (p.parentType === 'identity') docTypes = IDENTITY_DOC_TYPES[svc.identities.find((i) => i.id === p.parentId)?.kind ?? 'driving_licence'];
  else docTypes = IDENTITY_DOC_TYPES.member;

  const addFiles = (fs: PickedFile[]) => {
    const big = fs.find((f) => f.bytes.length > MAX_FILE_BYTES);
    if (big) throw new Error(`${big.name} is larger than 25 MB`);
    setFiles((x) => [...x, ...fs]);
    if (!meta.title && fs[0]) setMeta((m) => ({ ...m, title: fs[0].name.replace(/\.[^.]+$/, '') }));
  };

  const finishScan = async () => {
    const pdf = await imagesToPdf(scanPages.filter((x) => /jpe?g|png/.test(x.mimeType)).map((x) => ({ bytes: x.bytes, mimeType: x.mimeType })));
    addFiles([{ name: `${meta.title || 'Scan'}.pdf`, mimeType: 'application/pdf', bytes: pdf }]);
    setScanPages([]);
    showToast(`Scanned ${scanPages.length} page(s) into one PDF`);
  };

  const save = async () => {
    if (!files.length) throw new Error('Choose a file, photo or scan first');
    const docType = meta.docType || docTypes[0];
    if (locked && !svc.extraLockState().unlocked) svc.unlockExtra(lockPass);
    for (const [i, f] of files.entries()) {
      await svc.addDocument({
        parentType: p.parentType,
        parentId: p.parentId,
        docType,
        title: files.length > 1 ? `${meta.title || docType} (${i + 1})` : meta.title || docType,
        docNumber: meta.docNumber || undefined,
        issueDate: meta.issueDate,
        expiryDate: meta.expiryDate,
        notes: meta.notes || undefined,
        text: i === 0 && text ? text : undefined,
        fileName: f.name,
        mimeType: f.mimeType,
        bytes: f.bytes,
        locked: locked || undefined,
      });
    }
    showToast(`${files.length} document(s) encrypted and saved`);
    router.back();
  };

  return (
    <Screen title="Add document">
      <Card>
        <H>1. Choose the file</H>
        <Row wrap>
          <View style={{ flexGrow: 1, flexBasis: 150 }}>
            <Btn icon="📁" kind="secondary" label="Files / PDF" onPress={async () => addFiles(await pickDocuments())} testID="pick-files" />
          </View>
          <View style={{ flexGrow: 1, flexBasis: 150 }}>
            <Btn icon="🖼️" kind="secondary" label="Photos" onPress={async () => addFiles(await pickImages())} />
          </View>
          <View style={{ flexGrow: 1, flexBasis: 150 }}>
            <Btn
              icon="📷"
              kind="secondary"
              label="Camera"
              onPress={async () => {
                const ph = await takePhoto();
                if (ph) addFiles([ph]);
              }}
            />
          </View>
        </Row>
        <T sub>Scan several pages into one PDF:</T>
        <Row wrap>
          <Btn
            small
            icon="📄"
            kind="ghost"
            label={`Scan page ${scanPages.length + 1}`}
            onPress={async () => {
              const ph = await takePhoto();
              if (ph) setScanPages((x) => [...x, ph]);
            }}
          />
          {scanPages.length ? <Btn small label={`Finish scan (${scanPages.length} pages)`} onPress={finishScan} /> : null}
        </Row>
        {files.map((f, i) => (
          <Row key={i} style={{ justifyContent: 'space-between' }}>
            {f.mimeType.startsWith('image/') && f.mimeType !== 'image/heic' ? <Image source={{ uri: `data:${f.mimeType};base64,${btoaSafe(f.bytes)}` }} style={{ width: 48, height: 48, borderRadius: 6 }} /> : <T size={28}>📄</T>}
            <T style={{ flex: 1 }} numberOfLines={1} testID="picked-file">
              {f.name} · {Math.max(1, Math.round(f.bytes.length / 1024))} KB
            </T>
            <Btn small kind="ghost" label="Remove" onPress={() => setFiles(files.filter((_, j) => j !== i))} />
          </Row>
        ))}
      </Card>
      {files.length ? (
        <Card testID="read-doc">
          <Btn
            small
            kind="secondary"
            icon="🔎"
            label="Read the dates and number for me"
            busy={!!reading}
            testID="read-doc-text"
            onPress={async () => {
              setReading(tr('Reading…'));
              try {
                const t = await readDocumentText(files[0], currentLanguage(), (pc) => setReading(`${tr('Reading…')} ${pc}%`));
                setText(t);
                const g = guessDocMeta(t);
                setMeta((m) => ({ ...m, docNumber: m.docNumber || g.docNumber || '', issueDate: m.issueDate ?? g.issueDate, expiryDate: m.expiryDate ?? g.expiryDate }));
                const found = [g.docNumber && `number ${g.docNumber}`, g.issueDate && `issued ${formatDate(g.issueDate)}`, g.expiryDate && `expires ${formatDate(g.expiryDate)}`].filter(Boolean);
                showToast(found.length ? `Found ${found.join(', ')}. Please check.` : 'Read the text (it will be searchable) but found no dates.');
              } finally {
                setReading('');
              }
            }}
          />
          <T sub>{text ? '✓ The text is saved encrypted, so Search can find words inside this document.' : 'Reads the file on this device. Nothing is uploaded to read it.'}</T>
        </Card>
      ) : null}
      <Card>
        <H>2. Describe it</H>
        <Chips label="Document type" options={docTypes.map((d) => ({ id: d, label: d }))} value={meta.docType || docTypes[0]} onChange={(v) => setMeta({ ...meta, docType: v })} testID="doc-type" />
        <Field label="Title" value={meta.title} onChange={(v) => setMeta({ ...meta, title: v })} testID="doc-title" />
        <Field label="Document number" value={meta.docNumber} onChange={(v) => setMeta({ ...meta, docNumber: v })} testID="doc-number" />
        <DateField label="Issue date" value={meta.issueDate} onChange={(v) => setMeta({ ...meta, issueDate: v })} />
        <DateField label="Expiry date (optional)" value={meta.expiryDate} onChange={(v) => setMeta({ ...meta, expiryDate: v })} />
        <Field label="Notes" value={meta.notes} onChange={(v) => setMeta({ ...meta, notes: v })} multiline />
        {svc.household?.extraLock ? (
          <>
            <Toggle label="🔐 Extra lock (needs the family's extra-lock passphrase to open)" value={locked} onChange={setLocked} testID="doc-extra-lock" />
            {locked && !svc.extraLockState().unlocked ? <Field label="Extra-lock passphrase" value={lockPass} onChange={setLockPass} secure testID="doc-extra-lock-pass" /> : null}
          </>
        ) : null}
      </Card>
      <T sub>🔐 Files are encrypted on this device before upload; the server only stores unreadable ciphertext. Max 25 MB per file.</T>
      <Btn label="Save document(s)" onPress={save} testID="save-doc" disabled={!files.length} />
    </Screen>
  );
}

function btoaSafe(b: Uint8Array) {
  return toBase64(b.length > 2_000_000 ? b.subarray(0, 0) : b);
}
