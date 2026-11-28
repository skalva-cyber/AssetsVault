// Add documents: pick files (PDF/JPG/PNG/HEIC), take a photo (with crop), or scan several pages into one PDF.
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Image, View } from 'react-native';
import { Btn, Card, Chips, DateField, Field, H, Row, Screen, T } from '../../components/ui';
import { IDENTITY_DOC_TYPES } from '../../core/categories';
import { imagesToPdf } from '../../core/pdf';
import { MAX_FILE_BYTES } from '../../core/service';
import { DocParentType } from '../../core/types';
import { toBase64 } from '../../core/util';
import { PickedFile, pickDocuments, pickImages, takePhoto } from '../../lib/platform';
import { useVault } from '../../lib/VaultContext';

export default function AddDocument() {
  const { svc, showToast } = useVault();
  const router = useRouter();
  const p = useLocalSearchParams<{ parentType: DocParentType; parentId: string }>();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [scanPages, setScanPages] = useState<PickedFile[]>([]);
  const [meta, setMeta] = useState({ docType: '', title: '', docNumber: '', issueDate: undefined as string | undefined, expiryDate: undefined as string | undefined, notes: '' });

  let docTypes: string[] = ['Other'];
  if (p.parentType === 'asset') docTypes = svc.category(svc.asset(p.parentId)?.categoryId ?? '')?.docTypes ?? docTypes;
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
        fileName: f.name,
        mimeType: f.mimeType,
        bytes: f.bytes,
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
      <Card>
        <H>2. Describe it</H>
        <Chips label="Document type" options={docTypes.map((d) => ({ id: d, label: d }))} value={meta.docType || docTypes[0]} onChange={(v) => setMeta({ ...meta, docType: v })} testID="doc-type" />
        <Field label="Title" value={meta.title} onChange={(v) => setMeta({ ...meta, title: v })} testID="doc-title" />
        <Field label="Document number" value={meta.docNumber} onChange={(v) => setMeta({ ...meta, docNumber: v })} testID="doc-number" />
        <DateField label="Issue date" value={meta.issueDate} onChange={(v) => setMeta({ ...meta, issueDate: v })} />
        <DateField label="Expiry date (optional)" value={meta.expiryDate} onChange={(v) => setMeta({ ...meta, expiryDate: v })} />
        <Field label="Notes" value={meta.notes} onChange={(v) => setMeta({ ...meta, notes: v })} multiline />
      </Card>
      <T sub>🔐 Files are encrypted on this device before upload; the server only stores unreadable ciphertext. Max 25 MB per file.</T>
      <Btn label="Save document(s)" onPress={save} testID="save-doc" disabled={!files.length} />
    </Screen>
  );
}

function btoaSafe(b: Uint8Array) {
  return toBase64(b.length > 2_000_000 ? b.subarray(0, 0) : b);
}
