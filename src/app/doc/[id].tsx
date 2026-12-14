// In-app viewer: images with zoom, PDFs inline on web (system viewer on phones), download/share with confirmation.
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { createElement, useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, View } from 'react-native';
import { Btn, Card, Chips, DateField, Empty, Field, H, Row, Screen, T } from '../../components/ui';
import { VaultDocument } from '../../core/types';
import { formatDate, mask, toBase64, utf8Decode } from '../../core/util';
import { confirmAsync, isWeb, objectUrl, saveOrShare } from '../../lib/platform';
import { useVault } from '../../lib/VaultContext';
import { ShareCard } from '../../components/ShareCard';
import { guessDocMeta } from '../../core/docmeta';
import { readDocumentText } from '../../lib/ocr';
import { currentLanguage } from '../../lib/i18n';

export default function DocViewer() {
  const { svc, showToast } = useVault();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [state, setState] = useState<{ doc: VaultDocument; bytes: Uint8Array } | null>(null);
  const [err, setErr] = useState('');
  const [zoom, setZoom] = useState(1);
  const [editing, setEditing] = useState(false);
  const [meta, setMeta] = useState<any>({});
  const [url, setUrl] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  useEffect(() => {
    let u: string | null = null;
    svc
      .openDocument(id)
      .then((r) => {
        setState(r);
        setMeta({ title: r.doc.title, docType: r.doc.docType, docNumber: r.doc.docNumber, issueDate: r.doc.issueDate, expiryDate: r.doc.expiryDate, notes: r.doc.notes });
        if (isWeb) {
          u = objectUrl(r.bytes, r.doc.mimeType);
          setUrl(u);
        }
      })
      .catch((e) => setErr(e.message));
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [id]);

  if (err) return <Screen title="Document"><Empty text={err} /></Screen>;
  if (!state) return <Screen title="Document"><ActivityIndicator size="large" /></Screen>;
  const { doc, bytes } = state;
  const isImage = doc.mimeType.startsWith('image/');
  const isPdf = doc.mimeType === 'application/pdf';
  const isText = doc.mimeType.startsWith('text/');
  const parent = doc.parentType === 'asset' ? svc.asset(doc.parentId) : undefined;
  const canEdit = !doc.deletedAt && (svc.me?.role === 'admin' || (parent ? svc.canEditAsset(parent) : true));
  const docTypes = ((parent && svc.categoryFor(parent)?.docTypes) || [doc.docType, 'Other']).concat((parent && svc.categoryFor(parent)?.docTypes.includes(doc.docType)) || !parent ? [] : [doc.docType]);

  return (
    <Screen title={doc.title} testID="doc-viewer">
      <Card>
        <T bold size={20} testID="doc-viewer-title">{doc.title}</T>
        <T sub>
          {doc.docType}
          {doc.docNumber ? ` · No. ${mask(doc.docNumber)}` : ''}
          {doc.issueDate ? ` · issued ${formatDate(doc.issueDate)}` : ''}
          {doc.expiryDate ? ` · expires ${formatDate(doc.expiryDate)}` : ''}
        </T>
        <T sub>
          {doc.fileName} · {Math.max(1, Math.round(doc.size / 1024))} KB · uploaded by {svc.memberName(doc.uploadedBy)} on {formatDate(doc.uploadedAt)}
        </T>
        {doc.notes ? <T>📝 {doc.notes}</T> : null}
      </Card>
      {isImage ? (
        <Card>
          <Row>
            <Btn small kind="secondary" label="−" onPress={() => setZoom(Math.max(1, zoom - 0.5))} />
            <T>{Math.round(zoom * 100)}%</T>
            <Btn small kind="secondary" label="+" onPress={() => setZoom(Math.min(5, zoom + 0.5))} />
          </Row>
          <ScrollView horizontal maximumZoomScale={5} minimumZoomScale={1}>
            <ScrollView maximumZoomScale={5} minimumZoomScale={1}>
              <Image testID="doc-image" source={{ uri: url ?? `data:${doc.mimeType};base64,${toBase64(bytes)}` }} style={{ width: 320 * zoom, height: 320 * zoom }} resizeMode="contain" />
            </ScrollView>
          </ScrollView>
        </Card>
      ) : null}
      {isPdf && isWeb && url ? <View style={{ height: 600, borderRadius: 12, overflow: 'hidden' }}>{createElement('iframe', { src: url, title: doc.title, style: { width: '100%', height: '100%', border: 0, background: '#fff' }, 'data-testid': 'pdf-frame' })}</View> : null}
      {isPdf && !isWeb ? <T sub>Tap “Open / Share” to view this PDF in your phone's PDF viewer.</T> : null}
      {isText ? (
        <Card>
          <T testID="doc-text">{utf8Decode(bytes).slice(0, 5000)}</T>
        </Card>
      ) : null}
      <Btn
        icon="📤"
        label={isWeb ? 'Download' : 'Open / Share'}
        testID="share-doc"
        onPress={async () => {
          if (!(await confirmAsync('Share a decrypted copy?', 'The file will leave the encrypted vault. Only share it with people you trust.', 'Continue'))) return;
          await saveOrShare(bytes, doc.fileName, doc.mimeType);
        }}
      />
      {canEdit ? (
        editing ? (
          <Card>
            <H>Edit details</H>
            <Chips label="Document type" options={docTypes.map((d) => ({ id: d, label: d }))} value={meta.docType} onChange={(v) => setMeta({ ...meta, docType: v })} />
            <Field label="Title" value={meta.title} onChange={(v) => setMeta({ ...meta, title: v })} />
            <Field label="Document number" value={meta.docNumber} onChange={(v) => setMeta({ ...meta, docNumber: v })} />
            <DateField label="Issue date" value={meta.issueDate} onChange={(v) => setMeta({ ...meta, issueDate: v })} />
            <DateField label="Expiry date" value={meta.expiryDate} onChange={(v) => setMeta({ ...meta, expiryDate: v })} />
            <Field label="Notes" value={meta.notes} onChange={(v) => setMeta({ ...meta, notes: v })} multiline />
            <Btn
              label="Save"
              onPress={async () => {
                const d = await svc.updateDocumentMeta(doc.id, meta);
                setState({ doc: d, bytes });
                setEditing(false);
              }}
            />
          </Card>
        ) : (
          <Row wrap>
            <View style={{ flexGrow: 1 }}>
              <Btn kind="secondary" label="Edit details" onPress={() => setEditing(true)} />
            </View>
            {!doc.textIndex && (isPdf || (isImage && doc.mimeType !== 'image/heic')) ? (
              <View style={{ flexGrow: 1 }}>
                <Btn
                  kind="secondary"
                  icon="🔎"
                  label="Make searchable"
                  busy={reading}
                  testID="doc-make-searchable"
                  onPress={async () => {
                    setReading(true);
                    try {
                      const t = await readDocumentText({ bytes, mimeType: doc.mimeType }, currentLanguage());
                      await svc.setDocumentText(doc.id, t);
                      const g = guessDocMeta(t);
                      const patch: any = {};
                      if (!doc.expiryDate && g.expiryDate) patch.expiryDate = g.expiryDate;
                      if (!doc.issueDate && g.issueDate) patch.issueDate = g.issueDate;
                      if (!doc.docNumber && g.docNumber) patch.docNumber = g.docNumber;
                      const d = Object.keys(patch).length ? await svc.updateDocumentMeta(doc.id, { ...meta, ...patch }) : svc.documents.find((x) => x.id === doc.id)!;
                      setState({ doc: d, bytes });
                      showToast(Object.keys(patch).length ? 'Searchable now. Filled in the dates found, please check.' : 'Searchable now');
                    } finally {
                      setReading(false);
                    }
                  }}
                />
              </View>
            ) : null}
            <View style={{ flexGrow: 1 }}>
              <Btn
                kind="danger"
                label="Delete"
                testID="viewer-delete"
                onPress={async () => {
                  if (!(await confirmAsync('Delete document?', 'It moves to Recently Deleted for 30 days.', 'Delete'))) return;
                  await svc.deleteDocument(doc.id);
                  showToast('Document moved to Recently Deleted');
                  router.back();
                }}
              />
            </View>
          </Row>
        )
      ) : null}
      {svc.me?.role === 'admin' && !doc.deletedAt ? <ShareCard kind="document" targetId={doc.id} title={doc.title} /> : null}
    </Screen>
  );
}
