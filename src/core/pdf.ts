// Minimal table/report PDF writer on top of pdf-lib (pure JS: works on iOS, Android, web, Node).
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'pdf-lib';

/** Standard PDF fonts only cover WinAnsi; replace anything else so generation never fails. */
export function pdfSafe(s: string): string {
  return String(s ?? '')
    .replace(/₹/g, 'Rs. ')
    .replace(/[–—]/g, '-')
    .replace(/[•]/g, '*')
    .replace(/→/g, '->')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?');
}

export class PdfWriter {
  doc!: PDFDocument;
  page!: PDFPage;
  font!: PDFFont;
  bold!: PDFFont;
  y = 0;
  readonly margin = 40;
  readonly width = 595.28; // A4
  readonly height = 841.89;

  static async create(title: string) {
    const w = new PdfWriter();
    w.doc = await PDFDocument.create();
    w.doc.setTitle(pdfSafe(title));
    w.doc.setProducer('AssetsVault');
    w.doc.setCreator('AssetsVault');
    w.font = await w.doc.embedFont(StandardFonts.Helvetica);
    w.bold = await w.doc.embedFont(StandardFonts.HelveticaBold);
    w.newPage();
    return w;
  }

  newPage() {
    this.page = this.doc.addPage([this.width, this.height]);
    this.y = this.height - this.margin;
  }

  private ensure(h: number) {
    if (this.y - h < this.margin) this.newPage();
  }

  private wrap(text: string, size: number, maxWidth: number, font = this.font): string[] {
    const out: string[] = [];
    for (const para of pdfSafe(text).split('\n')) {
      let line = '';
      for (const word of para.split(' ')) {
        const t = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(t, size) > maxWidth && line) {
          out.push(line);
          line = word;
        } else line = t;
      }
      out.push(line);
    }
    return out;
  }

  heading(text: string, size = 18) {
    this.ensure(size + 10);
    this.page.drawText(pdfSafe(text), { x: this.margin, y: this.y - size, size, font: this.bold, color: rgb(0.06, 0.32, 0.2) });
    this.y -= size + 10;
  }

  text(text: string, size = 10, bold = false) {
    for (const line of this.wrap(text, size, this.width - this.margin * 2, bold ? this.bold : this.font)) {
      this.ensure(size + 4);
      this.page.drawText(line, { x: this.margin, y: this.y - size, size, font: bold ? this.bold : this.font, color: rgb(0.1, 0.1, 0.1) });
      this.y -= size + 4;
    }
  }

  gap(h = 8) {
    this.y -= h;
  }

  table(headers: string[], rows: string[][], widths?: number[]) {
    const total = this.width - this.margin * 2;
    const w = widths ?? headers.map(() => total / headers.length);
    const size = 8.5;
    const drawRow = (cells: string[], bold: boolean, shade: boolean) => {
      const wrapped = cells.map((c, i) => this.wrap(c, size, w[i] - 6, bold ? this.bold : this.font));
      const h = Math.max(...wrapped.map((l) => l.length)) * (size + 2) + 6;
      this.ensure(h);
      if (shade) this.page.drawRectangle({ x: this.margin, y: this.y - h, width: total, height: h, color: rgb(0.92, 0.96, 0.93) });
      let x = this.margin;
      wrapped.forEach((lines, i) => {
        lines.forEach((ln, j) => this.page.drawText(ln, { x: x + 3, y: this.y - 3 - size - j * (size + 2), size, font: bold ? this.bold : this.font }));
        x += w[i];
      });
      this.page.drawLine({ start: { x: this.margin, y: this.y - h }, end: { x: this.margin + total, y: this.y - h }, thickness: 0.4, color: rgb(0.8, 0.8, 0.8) });
      this.y -= h;
    };
    drawRow(headers, true, true);
    rows.forEach((r) => drawRow(r, false, false));
    this.gap(10);
  }

  async save(): Promise<Uint8Array> {
    const pages = this.doc.getPages();
    pages.forEach((p, i) => p.drawText(`Page ${i + 1} of ${pages.length}  -  AssetsVault (confidential)`, { x: this.margin, y: 20, size: 7, font: this.font, color: rgb(0.5, 0.5, 0.5) }));
    return this.doc.save();
  }
}

/** Builds a PDF from images (multi-page scan → one PDF). Accepts JPEG/PNG bytes. */
export async function imagesToPdf(images: { bytes: Uint8Array; mimeType: string }[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const img of images) {
    const embedded = img.mimeType.includes('png') ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
    const maxW = 595.28;
    const maxH = 841.89;
    const scale = Math.min(maxW / embedded.width, maxH / embedded.height, 1);
    const page = doc.addPage([maxW, maxH]);
    const w = embedded.width * scale;
    const h = embedded.height * scale;
    page.drawImage(embedded, { x: (maxW - w) / 2, y: (maxH - h) / 2, width: w, height: h });
  }
  return doc.save();
}
