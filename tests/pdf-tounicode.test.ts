// Bank and broker statements are usually made with embedded subset fonts: the PDF stores glyph numbers
// (2 bytes each) and a /ToUnicode map that turns them back into text. The reader must use that map.
import { PDFDocument, PDFName } from 'pdf-lib';
import { extractPdfText, parseMessage, parseToUnicode } from '../src/core/statements';

/** A one-page PDF whose text is written only as glyph numbers, readable only through its ToUnicode map. */
async function subsetFontPdf(lines: string[]) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  // Give every distinct character a glyph number unrelated to its Unicode value (as subset fonts do).
  const chars = [...new Set(lines.join(''))];
  const gid = (c: string) => (chars.indexOf(c) + 3).toString(16).toUpperCase().padStart(4, '0');
  const u16 = (c: string) => c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
  // Half the glyphs in a bfchar block, the rest as single-glyph bfranges.
  const half = Math.ceil(chars.length / 2);
  const cmap = [
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
    '1 begincodespacerange <0000> <FFFF> endcodespacerange',
    `${half} beginbfchar`, ...chars.slice(0, half).map((c) => `<${gid(c)}> <${u16(c)}>`), 'endbfchar',
    `${chars.length - half} beginbfrange`, ...chars.slice(half).map((c) => `<${gid(c)}> <${gid(c)}> <${u16(c)}>`), 'endbfrange',
    'endcmap CMapName currentdict /CMap defineresource pop end end',
  ].join('\n');
  const toUnicode = doc.context.register(doc.context.flateStream(cmap));
  const font = doc.context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'ABCDEF+Arial', Encoding: 'Identity-H', ToUnicode: toUnicode });
  const fontRef = doc.context.register(font);
  page.node.setFontDictionary(PDFName.of('F9'), fontRef);
  const body = lines.map((l, i) => `BT /F9 11 Tf 40 ${740 - i * 20} Td <${[...l].map(gid).join('')}> Tj ET`).join('\n');
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(body)));
  return doc.save();
}

describe('PDF text through the font’s ToUnicode map', () => {
  test('reads statements written with 2-byte glyph codes (Identity-H subset fonts)', async () => {
    const pdf = await subsetFontPdf(['HDFC Bank Ltd - Account Statement', 'Account No: XXXXXX5678', 'Closing Balance as on 31-Oct-2026: INR 2,26,940.15']);
    const { text } = await extractPdfText(pdf);
    expect(text).toContain('HDFC Bank Ltd - Account Statement');
    expect(text).toContain('Closing Balance as on 31-Oct-2026: INR 2,26,940.15');

    const r = await parseMessage({ id: 'm1', from: 'HDFC Bank <estatement@hdfcbank.net>', subject: 'Your account statement', date: '2026-11-01T00:00:00Z', text: 'Please find attached.', attachments: [{ filename: 'stmt.pdf', mimeType: 'application/pdf', bytes: pdf }] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.statement.balance).toBe(226940.15);
  });

  test('bfrange with a list and with an incrementing destination, and 1-byte codes', () => {
    const m = parseToUnicode('1 begincodespacerange <00> <FF> endcodespacerange 2 beginbfrange <41> <43> <0061> <50> <51> [<0058> <0059>] endbfrange');
    expect(m.bytes).toBe(1);
    expect(['41', '42', '43', '50', '51'].map((k) => m.map.get(k))).toEqual(['a', 'b', 'c', 'X', 'Y']);
  });
});
