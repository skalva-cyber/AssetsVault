// Reads the dates and number off a document's text (from the PDF or the photo reader), so the person
// only checks them instead of typing. Pure function, no network.

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, '0');

function toIso(d: number, m: number, y: number): string | undefined {
  if (y < 100) y += y > 50 ? 1900 : 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return undefined;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** All dates in a line, as YYYY-MM-DD. Understands 05/03/2031, 05-03-2031, 2031-03-05 and 5 Mar 2031. */
export function datesIn(line: string): string[] {
  const out: string[] = [];
  const re = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})|(\d{1,2})[\s-]*([A-Za-z]{3,9})[\s,-]*(\d{4})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    let iso: string | undefined;
    if (m[1]) iso = toIso(+m[3], +m[2], +m[1]);
    else if (m[4]) iso = toIso(+m[4], +m[5], +m[6]);
    else if (m[7]) {
      const mo = MONTHS[m[8].slice(0, 4).toLowerCase()] ?? MONTHS[m[8].slice(0, 3).toLowerCase()];
      if (mo) iso = toIso(+m[7], mo, +m[9]);
    }
    if (iso) out.push(iso);
  }
  return out;
}

export interface DocMeta {
  docNumber?: string;
  issueDate?: string;
  expiryDate?: string;
}

export function guessDocMeta(text: string): DocMeta {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: DocMeta = {};
  const all: string[] = [];
  lines.forEach((l, i) => {
    const here = datesIn(l);
    const near = here.length ? here : datesIn(lines[i + 1] ?? '');
    all.push(...here);
    if (!out.expiryDate && /expir|valid\s*(till|upto|up to|until|thru)|date of expiry|renewal|due date|maturity/i.test(l) && near.length) out.expiryDate = near[near.length - 1];
    if (!out.issueDate && /issue|dated|date of (purchase|registration|sale|execution)|invoice date|bill date/i.test(l) && near.length) out.issueDate = near[0];
    if (!out.docNumber) {
      const n = l.match(/(?:policy|certificate|document|doc|licen[cs]e|passport|invoice|bill|registration|reg|folio|account|a\/c|deed)\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-]{3,24})/i);
      if (n) out.docNumber = n[1];
    }
  });
  // A passport-style pair of dates without labels: the later one is the expiry.
  if (!out.expiryDate && all.length >= 2) {
    const sorted = [...new Set(all)].sort();
    const last = sorted[sorted.length - 1];
    if (last > new Date().toISOString().slice(0, 10)) out.expiryDate = last;
  }
  return out;
}
