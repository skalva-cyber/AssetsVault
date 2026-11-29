// "Say it or snap it": add an asset by speaking or typing one sentence, or by photographing / uploading a document.
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { guessFromDocumentText, parseQuickAdd, SmartFill } from '../core/smartfill';
import { aiFillAsset, warmUpAi } from '../lib/ai';
import { currentLanguage, tr } from '../lib/i18n';
import { readDocumentText } from '../lib/ocr';
import { PickedFile, pickDocuments, takePhoto } from '../lib/platform';
import { canListen, listenOnce } from '../lib/speech';
import { useVault } from '../lib/VaultContext';
import { AiBadge, Btn, Card, Field, H, Row, T } from './ui';

export function QuickAdd({ onFill }: { onFill: (f: SmartFill, file?: PickedFile) => void }) {
  const { svc, showToast } = useVault();
  const [line, setLine] = useState('');
  const [busy, setBusy] = useState<string | undefined>();
  useEffect(() => warmUpAi(), []);
  const fromSentence = async (s: string) => {
    const rules = parseQuickAdd(s, svc.categories, svc.activeMembers);
    setBusy(tr('Understanding it…'));
    try {
      onFill(await aiFillAsset(s, 'sentence', rules, svc.categories, svc.activeMembers, (m) => setBusy(tr(m))));
    } finally {
      setBusy(undefined);
    }
  };
  const fromFile = async (file: PickedFile | null | undefined) => {
    if (!file) return;
    setBusy(tr('Reading the document…'));
    try {
      const text = await readDocumentText(file, currentLanguage(), (p) => setBusy(`${tr('Reading the photo…')} ${p}%`));
      const rules = guessFromDocumentText(text, svc.categories, svc.activeMembers);
      const f = await aiFillAsset(text, 'document', rules, svc.categories, svc.activeMembers, (m) => setBusy(tr(m)));
      if (!f.categoryId) showToast('Could not tell what this document is. Pick the kind of asset; the document will be attached.');
      onFill(f, file);
    } finally {
      setBusy(undefined);
    }
  };
  return (
    <Card testID="quick-add">
      <H>⚡ Add it the quick way</H>
      <AiBadge testID="ai-badge-quick" note="Speech recognition, on-device text reading (OCR) and an AI model fill in the form for you" />
      <T sub>Say or type one sentence, like “Gold chain 40 grams worth 3 lakh for Lakshmi”, or snap the document and we fill in the form for you.</T>
      <Field label="Describe the asset" value={line} onChange={setLine} testID="quick-line" placeholder="e.g. SBI savings account ending 4321 with 2.5 lakh" />
      <Row wrap>
        <View style={{ flexGrow: 1, flexBasis: 150 }}>
          <Btn icon="✅" label="Fill the form" disabled={!line.trim() || !!busy} onPress={() => fromSentence(line)} testID="quick-go" />
        </View>
        {canListen() ? (
          <View style={{ flexGrow: 1, flexBasis: 150 }}>
            <Btn
              kind="secondary"
              icon="🎤"
              label="Speak"
              testID="quick-speak"
              onPress={async () => {
                setBusy(tr('Listening… speak now'));
                try {
                  const said = await listenOnce(currentLanguage());
                  setLine(said);
                  if (said) await fromSentence(said);
                } finally {
                  setBusy(undefined);
                }
              }}
            />
          </View>
        ) : null}
      </Row>
      <Row wrap>
        <View style={{ flexGrow: 1, flexBasis: 150 }}>
          <Btn kind="secondary" icon="📷" label="Snap a document" onPress={async () => fromFile(await takePhoto())} testID="quick-photo" />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 150 }}>
          <Btn kind="secondary" icon="📄" label="Upload a PDF or photo" onPress={async () => fromFile((await pickDocuments())[0])} testID="quick-upload" />
        </View>
      </Row>
      {busy ? <T bold testID="quick-busy" raw>{busy}</T> : null}
      <T sub>Works for RCs, insurance policies, sale deeds, pattas, passbooks, GIA / IGI reports and jewellery bills. Photos are read on this device. If online AI is set up (Settings), the text read from it is sent to the AI to understand it; nothing is stored.</T>
    </Card>
  );
}
