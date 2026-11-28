// Statement formats the agent was not built against: real-world layouts from Indian banks, brokers and depositories.
import { parseMessage, InboxMessage } from '../src/core/statements';
const msg = (from: string, subject: string, text: string): InboxMessage => ({ id: 'x', from, subject, date: '2026-11-03T05:00:00Z', text, attachments: [] });
const cases: [string, InboxMessage, number | null, string | undefined, string | undefined][] = [
  ['HDFC summary table', msg('HDFC Bank <alerts@hdfcbank.net>', 'Account Statement for Oct-2026', 'Statement of account\nAccount No :50100012345678\nStatement From : 01/10/2026 To : 31/10/2026\nSTATEMENT SUMMARY :-\nOpening Balance   Dr Count   Cr Count   Debits   Credits   Closing Bal\n2,10,000.00   12   8   45,000.00   61,940.15   2,26,940.15'), 226940.15, '5678', '2026-10-31'],
  ['dotted date before amount', msg('Axis Bank <statements@axisbank.com>', 'Axis Bank e-statement', 'A/c no. XXXXXX9012\nClosing Balance as on 31.10.2026 : INR 1,23,456.78'), 123456.78, '9012', '2026-10-31'],
  ['SBI CR suffix', msg('SBI <cbssbi.cas@alerts.sbi.co.in>', 'e-Account Statement', 'Account Number 00000031234561234\nBalance as on 31 Oct 2026 4,38,512.40CR'), 438512.4, '1234', '2026-10-31'],
  ['Zerodha account value', msg('Zerodha <no-reply@zerodha.net>', 'Your monthly holdings statement', 'Client ID: AB1234\nHoldings as on 31-10-2026\nAccount value: ₹19,42,300.00'), 1942300, undefined, '2026-10-31'],
  ['CDSL crore', msg('CDSL <eCAS@cdslstatement.com>', 'CDSL Consolidated Account Statement (CAS) for Oct 2026', 'BO ID 1208160012345678\nYour consolidated portfolio value as on 31-10-2026 is ₹ 1.25 Cr'), 12500000, undefined, '2026-10-31'],
  ['Groww net worth', msg('Groww <noreply@groww.in>', 'Your Groww portfolio statement', 'Statement for October 2026. Total current value ₹6,58,251.75 as of 31 Oct 2026'), 658251.75, undefined, '2026-10-31'],
  ['ICICI Rs. no space', msg('ICICI Bank <estatement@icicibank.com>', 'ICICI Bank Statement', 'Statement of Transactions in Savings Account Number: XXXXXXXX7890 for the period October 01, 2026 - October 31, 2026\nClosing Balance Rs.51,234.50'), 51234.5, '7890', '2026-10-31'],
  ['Kotak avl bal', msg('Kotak <statement@kotak.com>', 'Kotak 811 e-statement', 'Account No. XXXXXX4321 | Period 01-Oct-26 to 31-Oct-26 | Avl Bal: Rs 15,780.00'), 15780, '4321', '2026-10-31'],
  ['Upstox in lakh', msg('Upstox <statements@upstox.com>', 'Monthly portfolio statement', 'UCC: 4AB123. Portfolio value as on 31/10/2026: ₹ 3.2 lakh'), 320000, undefined, '2026-10-31'],
  ['NSDL CAS', msg('NSDL CAS <nsdl-cas@nsdl.co.in>', 'NSDL CAS for October 2026', 'Consolidated Account Statement for the period 01-Oct-2026 to 31-Oct-2026\nDP ID IN301234 Client ID 12345678\nConsolidated Portfolio Valuation   ₹ 42,15,600.00'), 4215600, undefined, '2026-10-31'],
  ['PNB plain', msg('PNB <pnbestatement@pnb.co.in>', 'Account statement', 'A/C NO. ************5566 CLOSING BALANCE AS ON 31/10/2026 RS. 8,900.00'), 8900, '5566', '2026-10-31'],
  ['bank Cr small', msg('Canara Bank <estatement@canarabank.com>', 'Statement', 'a/c XX7788 Closing balance: 500.00 Cr as on 31-10-2026'), 500, '7788', '2026-10-31'],
  ['OTP not statement', msg('HDFC Bank <alerts@hdfcbank.net>', 'OTP for transaction', 'Your OTP is 123456. Rs. 5,000.00 debited from a/c XX5678'), null, undefined, undefined],
  ['txn alert not statement', msg('ICICI Bank <alerts@icicibank.com>', 'Transaction alert', 'Rs 2,000.00 debited from Acct XX7890 on 05-Nov-26. Avl Bal Rs 49,234.50'), null, undefined, undefined],
  ['Rs slash dash', msg('Bank of Baroda <estatement@bankofbaroda.co.in>', 'Monthly statement', 'Account No XXXX2233. Closing Balance as on 31-10-2026 Rs. 1,00,000/-'), 100000, '2233', '2026-10-31'],
  ['bracket Cr', msg('Yes Bank <estatements@yesbank.in>', 'Account statement Oct 2026', 'A/c ending 3344 Closing Balance: ₹ 2,26,940.15 (Cr) as on 31-Oct-2026'), 226940.15, '3344', '2026-10-31'],
  ['crore word demat', msg('Angel One <statements@angelone.in>', 'Holding statement', 'Client Code: S123456 Total holdings value as on 31-10-2026: INR 1.2 Crore'), 12000000, undefined, '2026-10-31'],
  ['overdraft', msg('IDFC FIRST Bank <estatement@idfcfirstbank.com>', 'Statement', 'Account XXXX4455 Closing Balance -5,000.00 as on 31/10/2026'), -5000, '4455', '2026-10-31'],
  ['opening then closing same line', msg('Union Bank <estatement@unionbankofindia.co.in>', 'Statement of account', 'A/c XX6677 Opening Balance 10,000.00 Closing Balance 12,500.00 Period 01-10-2026 to 31-10-2026'), 12500, '6677', '2026-10-31'],
  ['tab table', msg('HDFC Bank <alerts@hdfcbank.net>', 'Account Statement', 'Account No: XXXXXXXX5678\nOpening Balance\tDebits\tCredits\tClosing Balance\n1,00,000.00\t20,000.00\t5,000.00\t85,000.00\nPeriod 01/10/2026 to 31/10/2026'), 85000, '5678', '2026-10-31'],
  ['promo with portfolio word', msg('Groww <marketing@groww.in>', 'Grow your portfolio with SIPs!', 'Start a SIP from Rs. 500. Invest now.'), null, undefined, undefined],
  ['UPI credit alert', msg('SBI <alerts@sbi.co.in>', 'Credit alert', 'Rs. 10,000.00 credited to A/c XX1234 by UPI. Avl Bal Rs 4,48,512.40'), null, undefined, undefined],
];
test.each(cases)('%s', async (_n, m, bal, last4, asOf) => {
  const r = await parseMessage(m);
  const got = r.ok ? { bal: r.statement.balance, last4: r.statement.last4, asOf: r.statement.asOf } : { bal: null, reason: r.reason };

  expect(got.bal).toBe(bal);
  if (r.ok && last4) expect(r.statement.last4).toBe(last4);
  if (r.ok && asOf) expect(r.statement.asOf).toBe(asOf);
});
import { PdfWriter } from '../src/core/pdf';
import { runStatementAgent } from '../src/core/statements';
import { demoHousehold } from './support/harness';
test('PDF summary table with transactions', async () => {
  const w = await PdfWriter.create('stmt');
  w.text('HDFC BANK Statement of account  Account No: XXXXXXXX5678');
  w.text('Date   Narration   Withdrawal   Deposit   Closing Balance');
  w.text('03/10/2026   UPI-GROCER   1,200.00      2,08,800.00');
  w.text('28/10/2026   SALARY      45,000.00   2,53,800.00');
  w.text('STATEMENT SUMMARY');
  w.text('Opening Balance   Dr Count   Cr Count   Debits   Credits   Closing Bal');
  w.text('2,10,000.00   12   8   45,000.00   61,940.15   2,26,940.15');
  w.text('Statement From : 01/10/2026 To : 31/10/2026');
  const bytes = await w.save();
  const r = await parseMessage({ id: 'p', from: 'HDFC Bank <emailstatements.cc@hdfcbank.net>', subject: 'Your HDFC Bank e-statement', date: '2026-11-02T00:00:00Z', text: 'Please find attached', attachments: [{ filename: 's.pdf', mimeType: 'application/pdf', bytes }] });
  expect(r.ok && r.statement.balance).toBe(226940.15);
  expect(r.ok && r.statement.last4).toBe('5678');
});
test('two SBI accounts: picks the right one by last 4, never the wrong one', async () => {
  const { svc } = await demoHousehold();
  const sbi = svc.assets.filter((a: any) => a.categoryId === 'bank' && /sbi/i.test(a.title));
  const res = await runStatementAgent(svc, { label: 't', list: async () => [
    { id: 'z1', from: 'SBI <cbssbi.cas@alerts.sbi.co.in>', subject: 'e-Account Statement', date: '2026-11-02T00:00:00Z', text: 'A/c XXXXXXX9999 Closing Balance as on 31-10-2026 Rs. 77,000.00', attachments: [] },
  ] });
  expect(res.applied).toBe(0);
});
test('transaction table only: balance on the last row', async () => {
  const t = 'ICICI Bank Statement  A/c XXXXXXXX7890\nDate  Particulars  Withdrawals  Deposits  Balance\n01-10-2026  B/F    45,000.00\n05-10-2026  UPI/ZOMATO  1,200.00    43,800.00\n25-10-2026  NEFT SALARY    7,434.50  51,234.50\nThis is a system generated statement.';
  const r = await parseMessage({ id: 't', from: 'ICICI Bank <estatement@icicibank.com>', subject: 'ICICI Bank account statement', date: '2026-11-03T00:00:00Z', text: t, attachments: [] });
  expect(r.ok && r.statement.balance).toBe(51234.5);
});
