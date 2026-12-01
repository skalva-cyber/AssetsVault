import React from 'react';
import { View } from 'react-native';
import { DocParentType } from '../core/types';
import { formatDate, mask } from '../core/util';
import { confirmAsync } from '../lib/platform';
import { useVault } from '../lib/VaultContext';
import { tr } from '../lib/i18n';
import { Badge, Btn, Card, H, Row, T, useGo } from './ui';

export function DocumentList({ parentType, parentId, recommended = [], canEdit = true, title = 'Documents', notNeeded = [] }: { parentType: DocParentType; parentId: string; recommended?: string[]; canEdit?: boolean; title?: string; notNeeded?: string[] }) {
  const { svc, showToast } = useVault();
  const go = useGo();
  const docs = svc.documentsFor(parentType, parentId);
  const have = new Set(docs.map((d) => d.docType));
  const missing = recommended.filter((r) => !have.has(r) && !notNeeded.includes(r));
  const skipped = recommended.filter((r) => !have.has(r) && notNeeded.includes(r));
  return (
    <Card testID={`docs-${parentType}`}>
      <Row style={{ justifyContent: 'space-between' }}>
        <H>
          📎 {title} ({docs.length})
        </H>
      </Row>
      {missing.length ? (
        <View style={{ gap: 4 }}>
          <Badge label="Missing documents" tone="warn" />
          {missing.map((m) => (
            <Row key={m} style={{ justifyContent: 'space-between' }}>
              <T sub style={{ flex: 1 }}>{m}</T>
              {canEdit && parentType === 'asset' ? (
                <Btn small kind="ghost" label="Not needed" testID={`not-needed-${m}`} onPress={async () => { await svc.setDocNotNeeded(parentId, m, true); showToast('Marked not needed'); }} />
              ) : null}
            </Row>
          ))}
        </View>
      ) : recommended.length ? (
        <Badge label="All key documents saved" tone="ok" />
      ) : null}
      {skipped.length ? (
        <Row wrap>
          <T sub raw>
            {tr('Not needed')}: {skipped.map((x) => tr(x)).join(' · ')}
          </T>
          {canEdit && parentType === 'asset' && svc.asset(parentId)?.notApplicableDocs?.some((x) => skipped.includes(x)) ? (
            <Btn small kind="ghost" label="Undo" onPress={async () => { for (const x of skipped) await svc.setDocNotNeeded(parentId, x, false); }} />
          ) : null}
        </Row>
      ) : null}
      {docs.map((d) => (
        <Card key={d.id} onPress={() => go(`/doc/${d.id}`)} testID={`doc-${d.title}`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1, gap: 2 }}>
              <T bold numberOfLines={2}>
                {d.mimeType.startsWith('image/') ? '🖼️' : d.mimeType === 'application/pdf' ? '📄' : '📁'} {d.title}
              </T>
              <T sub>
                {d.docType}
                {d.docNumber ? ` · No. ${mask(d.docNumber)}` : ''}
                {d.expiryDate ? ` · expires ${formatDate(d.expiryDate)}` : ''} · {Math.max(1, Math.round(d.size / 1024))} KB · {svc.memberName(d.uploadedBy)}, {formatDate(d.uploadedAt)}
              </T>
            </View>
            {canEdit ? (
              <Btn
                small
                kind="ghost"
                label="🗑"
                accessibilityLabel="Delete document"
                testID={`delete-doc-${d.title}`}
                onPress={async () => {
                  if (!(await confirmAsync('Delete document?', `"${d.title}" moves to Recently Deleted for 30 days. All members are emailed.`, 'Delete'))) return;
                  await svc.deleteDocument(d.id);
                  showToast('Document moved to Recently Deleted');
                }}
              />
            ) : null}
          </Row>
        </Card>
      ))}
      {canEdit ? <Btn icon="➕" kind="secondary" label="Add document / photo / scan" onPress={() => go('/doc/add', { parentType, parentId })} testID={`add-doc-${parentType}`} /> : null}
    </Card>
  );
}
