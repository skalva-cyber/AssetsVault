// Sample emails: in offline mode every email the app sends lands here, so the notification
// rules can be checked without an email provider.
import React, { useState } from 'react';
import { Badge, Btn, Card, Empty, Row, Screen, T } from '../components/ui';
import { firstPages, PAGE_SIZE } from '../core/memo';
import { formatLocalDateTime, fromBase64 } from '../core/util';
import { saveOrShare } from '../lib/platform';
import { useVault } from '../lib/VaultContext';

export default function Mailbox() {
  const { svc, rt } = useVault();
  const [open, setOpen] = useState<string | null>(null);
  const [pages, setPages] = useState(1);
  const all = [...(rt?.mailbox?.messages ?? [])].reverse();
  const { shown: msgs, more } = firstPages(all, pages);
  return (
    <Screen title="Sample emails">
      <T sub>These are the emails the app would send. In offline mode they are delivered here instead of real inboxes. {svc.pendingNotificationCount ? `${svc.pendingNotificationCount} change(s) waiting to be grouped into the next email (sent after 45 seconds without edits).` : ''}</T>
      <Btn small kind="secondary" label="Send pending emails now" onPress={() => svc.flushAll()} testID="flush-emails" />
      {!msgs.length ? <Empty text="No emails yet." /> : null}
      {msgs.map((m) => (
        <Card key={m.id} onPress={() => setOpen(open === m.id ? null : m.id)} testID="mail-item">
          <T bold testID="mail-subject">{m.subject}</T>
          <T sub>To: {m.to.join(', ')}</T>
          <Row wrap>
            <Badge label={formatLocalDateTime(m.at)} />
            {m.attachments?.length ? <Badge label={`📎 ${m.attachments.map((a) => a.filename).join(', ')}`} tone="ok" /> : null}
          </Row>
          {open === m.id ? (
            <>
              <T>{m.text}</T>
              {m.attachments?.map((a) => (
                <Btn key={a.filename} small kind="secondary" label={`Open ${a.filename}`} onPress={() => saveOrShare(fromBase64(a.base64), a.filename, a.contentType)} />
              ))}
            </>
          ) : null}
        </Card>
      ))}
      {more ? <Btn kind="secondary" label={`Show ${Math.min(more, PAGE_SIZE)} more (${more} older)`} onPress={() => setPages(pages + 1)} testID="mail-more" /> : null}
      {svc.emails.filter((e) => e.status !== 'sent').map((e) => (
        <Card key={e.id}>
          <T bold>{e.status === 'failed' ? '❌' : '⏳'} {e.subject}</T>
          <T sub>{e.status} after {e.attempts} attempt(s): {e.lastError}</T>
        </Card>
      ))}
    </Screen>
  );
}
