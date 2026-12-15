// Statement agent screen: reads bank and demat / broker statement emails and updates closing balances.
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { AiBadge, Badge, Btn, Card, Chips, Empty, Field, H, Row, Screen, T, Toggle } from '../components/ui';
import { demoMailSource, textAttachment } from '../core/statementDemo';
import { agentState, applyProposal, ignoreProposal, manualMessage, MailSource, runStatementAgent, setAutoApply, StatementProposal } from '../core/statements';
import { currencySymbol, formatDate, formatLocalDateTime, formatMoney } from '../core/util';
import { statementAiReader } from '../lib/ai';
import { t } from '../lib/i18n';
import { connectGmail, disconnectGmail, gmailConfigured, gmailConnection, gmailSource } from '../lib/gmail';
import { pickDocuments } from '../lib/platform';
import { useVault } from '../lib/VaultContext';
import { useLocalSearchParams } from 'expo-router';
import { ForwardingCard } from '../components/ForwardingCard';
import { importInbound } from '../core/inbound';

const STATUS: Record<StatementProposal['status'], { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' }> = {
  applied: { label: 'Updated', tone: 'ok' },
  review: { label: 'Needs your OK', tone: 'warn' },
  pending_review: { label: 'Forwarded, needs your OK', tone: 'warn' },
  unmatched: { label: 'Pick the account', tone: 'warn' },
  unreadable: { label: 'Enter the balance', tone: 'danger' },
  unchanged: { label: 'Already up to date', tone: 'neutral' },
  older: { label: 'Older statement, skipped', tone: 'neutral' },
  ignored: { label: 'Ignored', tone: 'neutral' },
};

export default function Statements() {
  const { svc, showToast } = useVault();
  const isAdmin = svc.me?.role === 'admin';
  const offline = svc.backend.kind === 'memory';
  const st = agentState(svc);
  const [busy, setBusy] = useState(false);
  const [gmail, setGmail] = useState(gmailConnection());
  const shared = useLocalSearchParams<{ title?: string; text?: string; url?: string }>();
  // Text shared to the installed app (Android "Share" → AssetsVault) lands in the paste box.
  const [paste, setPaste] = useState([shared.title, shared.text, shared.url].filter(Boolean).join('\n'));

  const run = async (source: MailSource) => {
    setBusy(true);
    try {
      const r = await runStatementAgent(svc, source, { ai: await statementAiReader() });
      showToast(
        r.read === 0
          ? 'No new statement emails'
          : `Read ${r.read} new email${r.read === 1 ? '' : 's'}: ${r.applied} balance${r.applied === 1 ? '' : 's'} updated, ${r.review + r.unmatched + r.proposals.filter((p) => p.status === 'unreadable').length} need you`,
      );
    } catch (e: any) {
      showToast(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const mailbox = (): MailSource | null => gmailSource() ?? (offline ? demoMailSource(svc.now) : null);

  // With Gmail connected, check again on opening this page if the last check is over 6 hours old.
  useEffect(() => {
    const src = gmailSource();
    if (isAdmin && src && (!st.lastRunAt || svc.now().getTime() - Date.parse(st.lastRunAt) > 6 * 3600_000)) void run(src);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gmail?.email]);

  // Statements the family forwarded by email wait here for an admin (never applied on their own).
  useEffect(() => {
    if (!isAdmin) return;
    importInbound(svc)
      .then((rows) => { if (rows.length) showToast(`${rows.length} forwarded statement${rows.length === 1 ? '' : 's'} need${rows.length === 1 ? 's' : ''} you`); })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const OPEN = ['review', 'pending_review', 'unmatched', 'unreadable'];
  const open = st.proposals.filter((p) => OPEN.includes(p.status));
  const done = st.proposals.filter((p) => !OPEN.includes(p.status));

  return (
    <Screen title={t('statementAgent')}>
      <Card testID="statement-agent">
        <H>🤖 Reads your statement emails, updates closing balances</H>
        <AiBadge testID="ai-badge-statements" note="An AI agent: it reads each statement, matches the account and proposes the new balance. Online AI reads the ones the rules can't" />
        <T sub>
          The agent looks only for statement emails from banks (SBI, HDFC, ICICI, Axis, Kotak and others) and brokers or depositories (Zerodha, Groww, Upstox, Angel One, CDSL, NSDL and others). It reads the closing balance or holdings value from the email or its PDF, matches it to the right account by bank and last 4 digits or client ID, and updates the value. Everyone in the family gets the usual update email.
        </T>
        <T sub>Read-only: it never sends, changes or deletes email, and never moves money. Only the figures are kept, never the emails.</T>
      </Card>

      <Card>
        <H>Mailbox</H>
        {gmail ? (
          <>
            <T testID="gmail-connected">Connected: Gmail ({gmail.email}), read-only</T>
            <Btn small kind="ghost" icon="🔌" label="Disconnect Gmail" onPress={() => { disconnectGmail(); setGmail(null); }} />
          </>
        ) : gmailConfigured() ? (
          <Btn
            kind="secondary"
            icon="✉️"
            label="Connect Gmail (read-only)"
            testID="connect-gmail"
            onPress={async () => {
              try {
                await connectGmail();
                setGmail(gmailConnection());
              } catch (e: any) {
                showToast(e?.message ?? String(e));
              }
            }}
          />
        ) : null}
        {!gmail && offline ? <T sub testID="demo-inbox-note">Demo mode: the agent reads a sample inbox with statements from SBI, HDFC, ICICI, Kotak, Zerodha and Groww for this demo family.</T> : null}
        {!gmail && !offline && !gmailConfigured() ? <T sub>Gmail isn't set up for this site yet. You can still paste or upload statements below.</T> : null}
        {isAdmin ? (
          <>
            <Toggle label="Update balances automatically when the bank and account number both match" value={st.autoApply} onChange={(v) => void setAutoApply(svc, v)} testID="auto-apply" />
            {mailbox() ? <Btn icon="🔎" label={busy ? 'Checking emails…' : t('checkEmails')} busy={busy} onPress={() => run(mailbox()!)} testID="run-statement-agent" /> : null}
          </>
        ) : (
          <T sub>Only a family admin can run the statement agent.</T>
        )}
        <T sub testID="agent-last-run">{st.lastRunAt ? `Last checked ${formatLocalDateTime(st.lastRunAt)} · ${st.lastSource}` : 'Not checked yet'}</T>
      </Card>

      <ForwardingCard />

      {isAdmin ? (
        <Card>
          <H>Add a statement yourself</H>
          <T sub>For a password-protected PDF, or a statement from another email account: open it, then upload it or paste its text. On Android with the app installed, use Share → AssetsVault from the email and the text lands here.</T>
          <Field label="Paste statement text" value={paste} onChange={setPaste} multiline placeholder="e.g. Account ending 5678 … Closing balance: ₹2,26,940.15" testID="statement-paste" />
          <Row wrap>
            <Btn small icon="📋" label="Read pasted text" disabled={!paste.trim()} testID="read-pasted" onPress={async () => { await run({ label: 'Pasted by you', list: async () => [manualMessage({ file: textAttachment('pasted.txt', paste) }, svc.now())] }); setPaste(''); }} />
            <Btn
              small
              kind="secondary"
              icon="📄"
              label="Upload statement PDF"
              onPress={async () => {
                const files = await pickDocuments();
                if (files.length) await run({ label: 'Uploaded by you', list: async () => files.map((f) => manualMessage({ file: { filename: f.name, mimeType: f.mimeType, bytes: f.bytes } }, svc.now())) });
              }}
            />
          </Row>
        </Card>
      ) : null}

      {open.length ? <H testID="needs-you">Needs you ({open.length})</H> : null}
      {open.map((p) => <ProposalCard key={p.id} p={p} canAct={isAdmin} />)}
      {done.length ? <H>History</H> : null}
      {done.map((p) => <ProposalCard key={p.id} p={p} canAct={false} />)}
      {!st.proposals.length ? <Empty text="No statements read yet. Tap “Check emails now”." /> : null}
    </Screen>
  );
}

function ProposalCard({ p, canAct }: { p: StatementProposal; canAct: boolean }) {
  const { svc, showToast } = useVault();
  const kind = p.kind === 'demat' ? 'demat' : 'bank';
  const accounts = svc.assets.filter((a) => !a.deletedAt && a.categoryId === kind);
  const [assetId, setAssetId] = useState<string | undefined>(p.assetId);
  const [amount, setAmount] = useState('');
  const asset = assetId ? svc.asset(assetId) : undefined;
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      showToast(ok);
    } catch (e: any) {
      showToast(e?.message ?? String(e));
    }
  };
  return (
    <Card testID={`stm-${p.status}`}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <T bold>{p.institution ?? 'Statement'}{p.accountHint ? ` · ${p.accountHint}` : ''}</T>
          <T sub numberOfLines={1}>{p.subject}</T>
        </View>
        <Badge label={STATUS[p.status].label} tone={STATUS[p.status].tone} />
      </Row>
      <T sub>Received {formatDate(p.receivedAt)}{p.asOf ? ` · balance as on ${formatDate(p.asOf)}` : ''}{p.confidence !== 'none' ? ` · ${p.confidence} confidence` : ''}</T>
      {p.balance != null ? <T size={20} bold>{formatMoney(p.balance)}</T> : null}
      {p.assetTitle && p.status !== 'unmatched' ? <T>{p.status === 'applied' ? 'Updated' : 'Account'}: {p.assetTitle}{p.oldValue != null && p.status !== 'applied' ? ` (now ${formatMoney(p.oldValue)})` : ''}</T> : null}
      <T sub>{p.note}</T>
      {canAct ? (
        <>
          {p.status === 'unmatched' || p.status === 'unreadable' || (p.status === 'pending_review' && !p.assetId) ? (
            accounts.length ? <Chips label="Which account is this?" options={accounts.map((a) => ({ id: a.id, label: a.title }))} value={assetId} onChange={setAssetId} /> : <T sub>No {kind === 'bank' ? 'bank' : 'demat'} accounts in the vault yet. Add the account first.</T>
          ) : null}
          {p.status === 'unreadable' || (p.status === 'pending_review' && p.balance == null) ? <Field label={`Closing balance from the statement (${currencySymbol()})`} value={amount} onChange={setAmount} keyboard="numeric" testID={`stm-amount-${p.id}`} /> : null}
          <Row wrap>
            <Btn
              small
              icon="✅"
              label={asset ? `Update ${asset.title}` : 'Update balance'}
              disabled={!asset || ((p.status === 'unreadable' || p.balance == null) && !amount.trim())}
              testID={`stm-apply-${p.id}`}
              onPress={() => act(() => applyProposal(svc, p.id, assetId, p.status === 'unreadable' || p.balance == null ? Number(amount.replace(/[^\d.-]/g, '')) : undefined), 'Balance updated. The family will be emailed.')}
            />
            <Btn small kind="ghost" label="Ignore" testID={`stm-ignore-${p.id}`} onPress={() => act(() => ignoreProposal(svc, p.id), 'Ignored')} />
          </Row>
        </>
      ) : null}
    </Card>
  );
}
