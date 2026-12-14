import React from 'react';
import { Btn, Card, H, Money, Screen, T, TrendChart, useGo } from '../components/ui';
import { runQuarterly } from '../core/quarterly';
import { formatDate, formatLocalDateTime, formatMoney, fromBase64, istDateString, nextQuarterlyRun } from '../core/util';
import { confirmAsync, saveOrShare } from '../lib/platform';
import { useVault } from '../lib/VaultContext';

export default function Reports() {
  const { svc, showToast } = useVault();
  const isAdmin = svc.me?.role === 'admin';
  const go = useGo();
  const series = svc.netWorthSeries(12);
  const first = series.findIndex((p) => p.gross > 0 || p.debts > 0);
  return (
    <Screen title="Quarterly reports">
      <Card>
        <H>Automatic quarterly summary</H>
        <T sub>On 1 Jan, 1 Apr, 1 Jul and 1 Oct at 9:00 AM IST every member is emailed the assets and documents added or deleted in the previous quarter, with family net worth and a PDF report. If nothing was added or deleted, no email is sent and the report is only kept here.</T>
        <T>Next run: {formatLocalDateTime(nextQuarterlyRun(svc.now()).toISOString())}</T>
        {isAdmin ? (
          <Btn
            icon="▶️"
            label="Run now (previous quarter, for testing)"
            testID="run-quarterly"
            onPress={async () => {
              const r = await runQuarterly(svc, { manual: true });
              showToast(r.emailSkipped ? `Report ${r.quarter} saved. No additions or deletions, so no email was sent` : `Report ${r.quarter} emailed to all members`);
            }}
          />
        ) : null}
      </Card>
      <Card testID="report-now">
        <H>Today</H>
        <Money value={svc.netWorth()} bold size={22} />
        <T sub>Family net worth now (assets minus loans taken). The first quarterly report is made after the quarter ends; until then this is the latest picture.</T>
        {first >= 0 && series.length - first > 1 ? <TrendChart points={series.slice(first)} /> : null}
        <Btn small kind="secondary" icon="📑" label="Net worth statement PDF" onPress={() => go('/exports')} />
      </Card>
      {svc.reports.map((r) => (
        <Card key={r.id} testID={`report-${r.quarter}`}>
          <H>{r.quarter}</H>
          <T sub>{formatDate(istDateString(new Date(r.periodStart)))} to {formatDate(istDateString(new Date(r.periodEnd)))} · generated {formatLocalDateTime(r.generatedAt)}</T>
          <Money value={r.netWorth} bold size={22} />
          {r.previousNetWorth != null ? <T sub>Change since last quarter: {formatMoney(r.netWorth - r.previousNetWorth)}</T> : null}
          <T>{r.added.length || r.deleted.length ? `${r.added.length} added · ${r.deleted.length} deleted` : 'No changes this quarter'}</T>
          {r.added.slice(0, 5).map((e) => <T key={e.id} sub>+ {e.entityTitle}</T>)}
          {r.deleted.slice(0, 5).map((e) => <T key={e.id} sub>− {e.entityTitle}</T>)}
          {r.pdfBase64 ? (
            <Btn
              small
              kind="secondary"
              icon="📄"
              label="Open PDF"
              onPress={async () => {
                if (await confirmAsync('Save report?', 'A copy of the PDF will be saved outside the vault.', 'Continue')) await saveOrShare(fromBase64(r.pdfBase64), `AssetsVault-${r.quarter}.pdf`, 'application/pdf');
              }}
            />
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
