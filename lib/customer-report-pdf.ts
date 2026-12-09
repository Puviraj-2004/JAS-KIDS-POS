import { join } from "node:path";
import PDFDocument from "pdfkit";

const BODY_SIZE = 10;
const LINE_HEIGHT = 15;
const PADDING = 8;
const MARGIN = 36;
const INK = "#163B31";
const GREEN = "#087454";
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

type TextRun = { text: string; font: string; width: number };
type TextLine = TextRun[];

function layoutCell(doc: PDFKit.PDFDocument, value: string, width: number): TextLine[] {
  const lines: TextLine[] = [[]];
  let lineWidth = 0;

  function append(text: string, font: string, textWidth: number) {
    lines[lines.length - 1].push({ text, font, width: textWidth });
    lineWidth += textWidth;
  }

  function newLine() {
    lines.push([]);
    lineWidth = 0;
  }

  for (const word of value.trim().split(/\s+/)) {
    const font = /[\u0d80-\u0dff]/.test(word) ? "Sinhala" : /[\u0b80-\u0bff]/.test(word) ? "Tamil" : "Helvetica";
    doc.font(font).fontSize(BODY_SIZE);
    const wordWidth = doc.widthOfString(word);
    const spaceWidth = doc.widthOfString(" ");
    if (lineWidth > 0) {
      if (lineWidth + spaceWidth + wordWidth > width) newLine();
      else append(" ", font, spaceWidth);
    }
    if (wordWidth <= width) {
      append(word, font, wordWidth);
      continue;
    }

    for (const { segment } of Array.from(segmenter.segment(word))) {
      const pieceWidth = doc.widthOfString(segment);
      if (lineWidth > 0 && lineWidth + pieceWidth > width) newLine();
      append(segment, font, pieceWidth);
    }
  }
  return lines;
}

function drawLine(doc: PDFKit.PDFDocument, line: TextLine, x: number, y: number) {
  for (const run of line) {
    doc.font(run.font).fontSize(BODY_SIZE).fillColor(INK).text(run.text, x, y, { lineBreak: false });
    x += run.width;
  }
}

export function buildCustomerReportPdf(options: {
  headers: readonly string[];
  rows: readonly (readonly (string | number)[])[];
  branch: string;
  from: string;
  to: string;
}) {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margin: MARGIN,
      autoFirstPage: false,
      info: { Title: "JAS Kids Customer Report", Author: "JAS Kids POS" },
    });
    const chunks: Buffer[] = [];
    doc.on("data", chunk => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.registerFont("Tamil", join(process.cwd(), "public/customer-report-fonts/NotoSansTamil.ttf"));
    doc.registerFont("Sinhala", join(process.cwd(), "public/customer-report-fonts/NotoSansSinhala.ttf"));

    let y = 0;
    let bottom = 0;
    let page = 0;
    let tableTop = 0;
    let tableWidth = 0;
    let widths: number[] = [];
    let lefts: number[] = [];

    function addPage() {
      doc.addPage();
      page++;
      tableWidth = doc.page.width - 2 * MARGIN;
      bottom = doc.page.height - 60;
      widths = [0.23, 0.16, 0.25, 0.18, 0.18].map(part => tableWidth * part);
      lefts = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((sum, width) => sum + width, 0));

      doc.font("Helvetica-Bold").fontSize(21).fillColor(INK).text("Customer Report", MARGIN, MARGIN);
      const scopeLines = layoutCell(doc, "Branch: " + options.branch, tableWidth);
      const scope = scopeLines.length <= 2 ? scopeLines : layoutCell(doc, "Branch: Selected branch", tableWidth);
      let metadataY = MARGIN + 32;
      for (const line of scope) {
        drawLine(doc, line, MARGIN, metadataY);
        metadataY += LINE_HEIGHT;
      }
      doc.font("Helvetica").fontSize(BODY_SIZE).fillColor(INK)
        .text("Check-in dates: " + options.from + " to " + options.to + " (Sri Lanka time)", MARGIN, metadataY, { lineBreak: false });
      y = metadataY + 24;

      doc.rect(MARGIN, y, tableWidth, 36).fill(GREEN);
      options.headers.forEach((header, i) => {
        doc.font("Helvetica-Bold").fontSize(BODY_SIZE).fillColor("#FFFFFF")
          .text(header, lefts[i] + PADDING, y + PADDING, { width: widths[i] - 2 * PADDING });
      });
      y += 36;
      tableTop = y;
      doc.font("Helvetica").fontSize(9).fillColor("#51756A")
        .text("JAS Kids POS", MARGIN, doc.page.height - 41, { lineBreak: false });
      doc.text("Page " + page, doc.page.width - MARGIN - 46, doc.page.height - 41, { lineBreak: false });
    }

    addPage();
    if (options.rows.length === 0) {
      doc.font("Helvetica").fontSize(BODY_SIZE).fillColor(INK)
        .text("No customer records for this period.", MARGIN + PADDING, y + PADDING);
    }

    options.rows.forEach((row, rowIndex) => {
      const cells = row.map((value, i) => layoutCell(doc, String(value), widths[i] - 2 * PADDING));
      const lineCount = Math.max(...cells.map(lines => lines.length));
      const rowHeight = lineCount * LINE_HEIGHT + 2 * PADDING;
      if (y > tableTop && y + rowHeight > bottom) addPage();

      for (let offset = 0; offset < lineCount;) {
        const count = Math.min(lineCount - offset, Math.floor((bottom - y - 2 * PADDING) / LINE_HEIGHT));
        const height = count * LINE_HEIGHT + 2 * PADDING;
        if (rowIndex % 2 === 0) doc.rect(MARGIN, y, tableWidth, height).fill("#F4F8F6");
        cells.forEach((lines, column) => {
          lines.slice(offset, offset + count).forEach((line, index) => {
            const width = line.reduce((total, run) => total + run.width, 0);
            const x = column === 4 ? lefts[column] + widths[column] - PADDING - width : lefts[column] + PADDING;
            drawLine(doc, line, x, y + PADDING + index * LINE_HEIGHT);
          });
        });
        y += height;
        offset += count;
        if (offset < lineCount) addPage();
      }
    });
    doc.end();
  });
}
