// Sample statement emails for offline demo mode, matching the demo "Kumar family" accounts, so
// evaluators can watch the statement agent work without connecting a real mailbox.
import { PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { PdfWriter } from './pdf';
import { InboxMessage, MailSource } from './statements';
import { utf8Encode } from './util';

const DAY = 86400000;
const d2 = (n: number) => String(n).padStart(2, '0');
const dmy = (d: Date, sep = '-') => `${d2(d.getUTCDate())}${sep}${d2(d.getUTCMonth() + 1)}${sep}${d.getUTCFullYear()}`;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dMonY = (d: Date) => `${d2(d.getUTCDate())}-${MON[d.getUTCMonth()]}-${d.getUTCFullYear()}`;

async function statementPdf(title: string, lines: string[]) {
  const w = await PdfWriter.create(title);
  w.heading(title);
  for (const l of lines) w.text(l, 11);
  return w.save();
}

/** A PDF whose trailer says it is encrypted, like the password-protected statements many banks send. */
async function lockedPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage().drawText('Protected', { x: 50, y: 700, font });
  doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: PDFName.of('Standard'), V: 2, R: 3 }) as PDFDict);
  return doc.save({ useObjectStreams: false });
}

export async function demoStatementMessages(now: Date): Promise<InboxMessage[]> {
  // Statements for the month that just ended.
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
  const prevEnd = new Date(start.getTime() - DAY);
  const at = (days: number) => new Date(end.getTime() + days * DAY + 5 * 3600000).toISOString();
  return [
    {
      id: 'demo-sbi-older',
      from: 'SBI e-Statement <cbssbi.cas@alerts.sbi.co.in>',
      subject: `E-account statement for A/c XXXXXXX1234 for ${MON[prevEnd.getUTCMonth()]} ${prevEnd.getUTCFullYear()}`,
      date: new Date(prevEnd.getTime() + DAY + 5 * 3600000).toISOString(),
      text: 'Dear Customer, please find attached your e-account statement.',
      attachments: [{ filename: 'SBI-statement-previous.pdf', mimeType: 'application/pdf', bytes: await statementPdf('State Bank of India - Account Statement', [`Account Number: XXXXXXX1234   Branch: Tenali Main`, `Statement period: 01-${d2(prevEnd.getUTCMonth() + 1)}-${prevEnd.getUTCFullYear()} to ${dmy(prevEnd)}`, 'Opening Balance: Rs. 4,10,220.00', 'Closing Balance: Rs. 4,21,005.10']) }],
    },
    {
      id: 'demo-sbi',
      from: 'SBI e-Statement <cbssbi.cas@alerts.sbi.co.in>',
      subject: `E-account statement for A/c XXXXXXX1234 for ${MON[end.getUTCMonth()]} ${end.getUTCFullYear()}`,
      date: at(1),
      text: 'Dear Customer, please find attached your e-account statement. This is a system generated email.',
      attachments: [{ filename: 'SBI-statement.pdf', mimeType: 'application/pdf', bytes: await statementPdf('State Bank of India - Account Statement', [`Account Number: XXXXXXX1234   Branch: Tenali Main`, `Statement period: ${dmy(start)} to ${dmy(end)}`, 'Opening Balance: Rs. 4,21,005.10', 'Total Credits: Rs. 52,000.00   Total Debits: Rs. 34,492.70', 'Closing Balance: Rs. 4,38,512.40']) }],
    },
    {
      id: 'demo-hdfc',
      from: 'HDFC Bank InstaAlerts <estatement@hdfcbank.net>',
      subject: 'Your HDFC Bank account statement',
      date: at(2),
      text: `Dear Lakshmi,\nYour savings account statement for account ending 5678 for the period ${dmy(start, '/')} to ${dmy(end, '/')} is ready.\nClosing balance as on ${dMonY(end)}: INR 2,26,940.15\nRegards, HDFC Bank`,
      attachments: [],
    },
    {
      id: 'demo-zerodha',
      from: 'Zerodha <no-reply@reports.zerodha.net>',
      subject: `Holdings statement for ${MON[end.getUTCMonth()]} ${end.getUTCFullYear()}`,
      date: at(2),
      text: 'Hi Ravi, your monthly holdings statement is attached.',
      attachments: [{ filename: 'Zerodha-holdings.pdf', mimeType: 'application/pdf', bytes: await statementPdf('Zerodha Broking Ltd - Holdings statement', [`Client ID: AB1234   DP ID: 12081600`, `Statement date: ${dmy(end)}`, 'Equity holdings: 14 scrips', `Total portfolio value as on ${dmy(end)}: Rs. 19,42,300.00`]) }],
    },
    {
      id: 'demo-groww',
      from: 'Groww <noreply@groww.in>',
      subject: 'Your monthly portfolio statement',
      date: at(3),
      text: `Hello Lakshmi,\nHere is your Groww portfolio summary as on ${dMonY(end)}.\nStocks: 9   Mutual funds: 3\nHoldings value: ₹6,58,250.75\nHappy investing!`,
      attachments: [],
    },
    {
      id: 'demo-icici',
      from: 'ICICI Bank <statements@icicibank.com>',
      subject: `ICICI Bank account statement for ${MON[end.getUTCMonth()]} ${end.getUTCFullYear()}`,
      date: at(3),
      text: 'Dear Customer, your statement is attached. The PDF is protected; the password is the first 4 letters of your name followed by your date of birth (DDMM).',
      attachments: [{ filename: 'ICICI-statement.pdf', mimeType: 'application/pdf', bytes: await lockedPdf() }],
    },
    {
      id: 'demo-kotak',
      from: 'Kotak Mahindra Bank <statement@kotak.com>',
      subject: 'Your Kotak 811 account e-statement',
      date: at(4),
      text: `Dear Customer, statement of your account XX4321 for ${dMonY(end)}. Closing Balance: Rs. 15,780.00`,
      attachments: [],
    },
    {
      id: 'demo-promo',
      from: 'Offers <offers@shopping.example>',
      subject: 'Big Diwali sale: up to 70% off',
      date: at(4),
      text: 'Shop now. Use code DIWALI for Rs. 500 off.',
      attachments: [],
    },
  ];
}

export function demoMailSource(now: () => Date): MailSource {
  return { label: 'Demo inbox (sample bank and broker emails)', list: () => demoStatementMessages(now()) };
}

/** Plain-text bytes, for statements pasted into the app. */
export const textAttachment = (name: string, text: string) => ({ filename: name, mimeType: 'text/plain', bytes: utf8Encode(text) });
