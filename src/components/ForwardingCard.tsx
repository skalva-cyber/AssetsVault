// Statement forwarding address (plan section 12e), shown in Settings > Household and on the Statement Agent screen.
import React, { useState } from 'react';
import { inboundAddress, inboundDomain, enableForwarding, disableForwarding, regenerateAlias } from '../core/inbound';
import { useVault } from '../lib/VaultContext';
import { Badge, Btn, Card, H, Row, T } from './ui';

export function ForwardingCard() {
  const { svc, showToast } = useVault();
  const [, setTick] = useState(0);
  const isAdmin = svc.me?.role === 'admin';
  const domain = inboundDomain();
  const address = inboundAddress(svc, domain);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      setTick((n) => n + 1);
      showToast(ok);
    } catch (e: any) {
      showToast(e?.message ?? String(e));
    }
  };
  return (
    <Card testID="forwarding">
      <H>✉️ Forward statements by email</H>
      <T sub>Any adult in the family can forward a bank or broker statement email to the family's own address. The app reads the figures, cuts account numbers to the last 4 digits and puts the balance under “Needs you”. Nothing is updated until an admin says OK.</T>
      {!domain ? (
        <Row>
          <Badge label="Connect mail domain to enable forwarding" tone="warn" />
        </Row>
      ) : address ? (
        <>
          <T bold testID="forwarding-address" raw>{address}</T>
          <Row wrap>
            <Btn
              small
              icon="📋"
              label="Copy"
              testID="forwarding-copy"
              onPress={async () => {
                try {
                  await (navigator as any)?.clipboard?.writeText(address);
                  showToast('Address copied');
                } catch {
                  showToast(address);
                }
              }}
            />
            {isAdmin ? <Btn small kind="secondary" icon="🔄" label="New address" testID="forwarding-regenerate" onPress={() => act(() => regenerateAlias(svc), 'New address made. The old one no longer works.')} /> : null}
            {isAdmin ? <Btn small kind="ghost" label="Turn off" testID="forwarding-off" onPress={() => act(() => disableForwarding(svc), 'Forwarding is off')} /> : null}
          </Row>
        </>
      ) : isAdmin ? (
        <Btn small icon="✉️" label="Turn on forwarding" testID="forwarding-on" onPress={() => act(() => enableForwarding(svc), 'Forwarding is on')} />
      ) : (
        <T sub>Forwarding is off. A family admin can turn it on.</T>
      )}
    </Card>
  );
}
