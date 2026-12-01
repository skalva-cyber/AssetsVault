// "Share securely": one asset or document for a lawyer, bank or buyer, with a passcode and an expiry.
import React, { useState } from 'react';
import { createShare, revokeShare } from '../core/share';
import { formatDate, istDateString } from '../core/util';
import { tr } from '../lib/i18n';
import { saveOrShare } from '../lib/platform';
import { useVault } from '../lib/VaultContext';
import { Btn, Card, Chips, Field, H, Row, T } from './ui';

export function ShareCard({ kind, targetId, title }: { kind: 'asset' | 'document'; targetId: string; title: string }) {
  const { svc, rt, showToast } = useVault();
  const [open, setOpen] = useState(false);
  const [pass, setPass] = useState('');
  const [days, setDays] = useState('7');
  const [link, setLink] = useState<string | null>(null);
  const shares = (svc.household?.settings.shares ?? []).filter((x) => x.targetId === targetId && !x.revokedAt && x.expiresAt > svc.nowIso());
  const viewer = typeof window !== 'undefined' && (window as any).location ? `${(window as any).location.origin}/share.html` : 'https://assetsvault.vercel.app/share.html';
  if (!open)
    return (
      <Card testID="share-card">
        <Btn kind="secondary" icon="🔗" label="Share securely (lawyer, bank, buyer)" onPress={() => setOpen(true)} testID="share-open" />
        {shares.map((x) => (
          <Row key={x.id} style={{ justifyContent: 'space-between' }}>
            <T sub style={{ flex: 1 }} raw>
              🔗 {tr('Link works until')} {formatDate(x.expiresAt.slice(0, 10))}
            </T>
            <Btn small kind="ghost" label="Stop sharing" onPress={async () => { await revokeShare(svc, x.id); showToast('Link stopped'); }} />
          </Row>
        ))}
      </Card>
    );
  return (
    <Card testID="share-card">
      <H>Share securely</H>
      <T sub>Only an encrypted copy leaves this device. The person needs the link and the passcode, which you tell them separately (by phone, not in the same message). Account, policy and certificate numbers are left out.</T>
      <Field label="Passcode (at least 6 characters)" value={pass} onChange={setPass} secure testID="share-pass" />
      <Chips label="Works for" options={[{ id: '1', label: '1 day' }, { id: '7', label: '7 days' }, { id: '30', label: '30 days' }]} value={days} onChange={setDays} testID="share-days" />
      <Row wrap>
        <Btn
          label={rt?.mode === 'supabase' ? 'Make link' : 'Make sealed file'}
          disabled={pass.length < 6}
          testID="share-make"
          onPress={async () => {
            const r = await createShare(svc, { kind, targetId, passcode: pass, days: Number(days), viewerUrl: viewer });
            setPass('');
            if (r.link) {
              setLink(r.link);
              try {
                await (navigator as any)?.clipboard?.writeText(r.link);
                showToast('Link copied. Send the passcode separately.');
              } catch {
                showToast('Link ready');
              }
            } else {
              await saveOrShare(r.html, `AssetsVault-${title.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40)}-${istDateString(svc.now())}.html`, 'text/html');
              showToast('Sealed file saved. Send it, and the passcode separately.');
              setOpen(false);
            }
          }}
        />
        <Btn kind="ghost" label="Cancel" onPress={() => setOpen(false)} />
      </Row>
      {link ? (
        <T sub testID="share-link" raw>
          {link}
        </T>
      ) : null}
    </Card>
  );
}
