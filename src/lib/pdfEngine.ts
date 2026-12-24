import JSZip from 'jszip';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  AppliedSignature,
  PdfDocItem,
  SignatureField,
} from '../types';
import {
  computeSha256Hex,
  MAX_PDF_PAGES,
  sanitizeFileName,
} from './security';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface RawTextChunk {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  endX: number;
}

interface TextSegment {
  text: string;
  x: number;
  endX: number;
  y: number;
  height: number;
  centerX: number;
}

interface HorizontalLine {
  x1: number;
  x2: number;
  y: number;
  width: number;
  centerX: number;
}

const SIGNATURE_LABEL_PATTERNS: Array<{ regex: RegExp; priority: number }> = [
  {
    regex: /end\s*user['’`]?s?\s*name\s*(?:&|and)\s*signature/i,
    priority: 1,
  },
  {
    regex: /end\s*user['’`]?s?\s*signature\s*(?:&|and)\s*name/i,
    priority: 2,
  },
  {
    regex: /user['’`]?s?\s*name\s*(?:&|and)\s*signature/i,
    priority: 3,
  },
  {
    regex: /name\s*(?:&|and)\s*signature/i,
    priority: 4,
  },
  {
    regex: /signature\s+over\s+printed\s+name/i,
    priority: 5,
  },
  {
    regex: /printed\s+name\s*(?:&|and)\s*signature/i,
    priority: 6,
  },
];

const ACKNOWLEDGED_PATTERN =
  /acknowledged\s*by|received\s*by|accepted\s*by|confirmed\s*by/i;

export async function openPdfDocument(bytes: Uint8Array): Promise<{
  doc: pdfjsLib.PDFDocumentProxy;
  destroy: () => Promise<void>;
}> {
  // Always clone before passing to pdf.js because its worker can detach the buffer
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
  const doc = await loadingTask.promise;
  return {
    doc,
    destroy: async () => {
      await loadingTask.destroy();
    },
  };
}

function groupTextIntoSegments(items: RawTextChunk[]): TextSegment[] {
  const nonEmpty = items.filter((item) => item.text.trim().length > 0);
  if (nonEmpty.length === 0) return [];

  // Sort top-to-bottom (descending y), then left-to-right (ascending x)
  nonEmpty.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 4) return b.y - a.y;
    return a.x - b.x;
  });

  // Bucket into horizontal rows
  const rows: RawTextChunk[][] = [];
  for (const item of nonEmpty) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow || Math.abs(lastRow[0].y - item.y) > 4.5) {
      rows.push([item]);
    } else {
      lastRow.push(item);
    }
  }

  const segments: TextSegment[] = [];

  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let current: RawTextChunk[] = [row[0]];

    const flush = (chunks: RawTextChunk[]) => {
      if (chunks.length === 0) return;
      let combined = '';
      for (let i = 0; i < chunks.length; i++) {
        const piece = chunks[i];
        if (i > 0) {
          const gap = piece.x - chunks[i - 1].endX;
          if (gap > 2.2 && !combined.endsWith(' ') && !piece.text.startsWith(' ')) {
            combined += ' ';
          }
        }
        combined += piece.text;
      }
      const x = chunks[0].x;
      const endX = Math.max(...chunks.map((c) => c.endX));
      const y = chunks.reduce((acc, c) => acc + c.y, 0) / chunks.length;
      const height = Math.max(...chunks.map((c) => c.height), 9);
      segments.push({
        text: combined.replace(/\s+/g, ' ').trim(),
        x,
        endX,
        y,
        height,
        centerX: (x + endX) / 2,
      });
    };

    for (let i = 1; i < row.length; i++) {
      const prev = row[i - 1];
      const curr = row[i];
      const gap = curr.x - prev.endX;
      // Split distinct columns (e.g., Prepared By on left vs Acknowledged By on right)
      if (gap > 34) {
        flush(current);
        current = [curr];
      } else {
        current.push(curr);
      }
    }
    flush(current);
  }

  return segments;
}

function extractUnderscoreLines(segments: TextSegment[]): HorizontalLine[] {
  const lines: HorizontalLine[] = [];
  for (const seg of segments) {
    const clean = seg.text.replace(/\s+/g, '');
    if (/^[_—–\-]{5,}$/.test(clean)) {
      const width = seg.endX - seg.x;
      if (width >= 40) {
        lines.push({
          x1: seg.x,
          x2: seg.endX,
          y: seg.y - 1.5,
          width,
          centerX: (seg.x + seg.endX) / 2,
        });
      }
    }
  }
  return lines;
}

function multiplyMatrix(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyTransform(m: number[], x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

async function extractVectorHorizontalLines(
  page: pdfjsLib.PDFPageProxy
): Promise<HorizontalLine[]> {
  const lines: HorizontalLine[] = [];
  try {
    const opList = await page.getOperatorList();
    const { OPS } = pdfjsLib;
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack: number[][] = [];
    let curX = 0;
    let curY = 0;

    const recordSegment = (x1: number, y1: number, x2: number, y2: number) => {
      const [tx1, ty1] = applyTransform(ctm, x1, y1);
      const [tx2, ty2] = applyTransform(ctm, x2, y2);
      const width = Math.abs(tx2 - tx1);
      const dy = Math.abs(ty2 - ty1);
      if (dy <= 2.2 && width >= 65 && width <= 460) {
        const minX = Math.min(tx1, tx2);
        const maxX = Math.max(tx1, tx2);
        const y = (ty1 + ty2) / 2;
        lines.push({
          x1: minX,
          x2: maxX,
          y,
          width,
          centerX: (minX + maxX) / 2,
        });
      }
    };

    const parsePathOps = (ops: number[], args: number[]) => {
      let idx = 0;
      for (let i = 0; i < ops.length; i++) {
        const subOp = ops[i];
        if (subOp === OPS.moveTo && idx + 1 < args.length) {
          curX = args[idx];
          curY = args[idx + 1];
          idx += 2;
        } else if (subOp === OPS.lineTo && idx + 1 < args.length) {
          const nx = args[idx];
          const ny = args[idx + 1];
          recordSegment(curX, curY, nx, ny);
          curX = nx;
          curY = ny;
          idx += 2;
        } else if (subOp === OPS.curveTo && idx + 5 < args.length) {
          curX = args[idx + 4];
          curY = args[idx + 5];
          idx += 6;
        } else if (subOp === OPS.curveTo2 && idx + 3 < args.length) {
          curX = args[idx + 2];
          curY = args[idx + 3];
          idx += 4;
        } else if (subOp === OPS.curveTo3 && idx + 3 < args.length) {
          curX = args[idx + 2];
          curY = args[idx + 3];
          idx += 4;
        } else if (subOp === OPS.rectangle && idx + 3 < args.length) {
          const rx = args[idx];
          const ry = args[idx + 1];
          const rw = args[idx + 2];
          const rh = args[idx + 3];
          if (Math.abs(rh) <= 3 && Math.abs(rw) >= 65) {
            recordSegment(rx, ry + rh / 2, rx + rw, ry + rh / 2);
          }
          idx += 4;
        }
      }
    };

    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];
      if (fn === OPS.save) {
        stack.push([...ctm]);
      } else if (fn === OPS.restore) {
        if (stack.length > 0) ctm = stack.pop()!;
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        ctm = multiplyMatrix(ctm, args as number[]);
      } else if (
        fn === OPS.constructPath &&
        Array.isArray(args) &&
        args.length >= 2 &&
        Array.isArray(args[0]) &&
        Array.isArray(args[1])
      ) {
        parsePathOps(args[0] as number[], args[1] as number[]);
      }
    }
  } catch {
    // Gracefully fall back if operator list parsing isn't supported for this PDF
  }
  return lines;
}

export async function scanPdfForSignatureFields(
  bytes: Uint8Array
): Promise<{ pageCount: number; fields: SignatureField[] }> {
  const { doc, destroy } = await openPdfDocument(bytes);
  const pageCount = doc.numPages;
  if (pageCount > MAX_PDF_PAGES) {
    await destroy();
    throw new Error(`PDF exceeds the ${MAX_PDF_PAGES}-page safety limit.`);
  }
  const detected: SignatureField[] = [];

  try {
    for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
      const page = await doc.getPage(pageIndex + 1);
      const viewport = page.getViewport({ scale: 1.0 });
      const textContent = await page.getTextContent();

      const rawChunks: RawTextChunk[] = [];
      for (const item of textContent.items) {
        if (!('str' in item)) continue;
        const ti = item as TextItem;
        if (!ti.str || !ti.transform) continue;
        const x = ti.transform[4];
        const y = ti.transform[5];
        const width = Math.max(ti.width || 0, 0);
        const height = Math.max(
          Math.abs(ti.height || 0),
          Math.abs(ti.transform[3] || 0),
          8
        );
        rawChunks.push({
          text: ti.str,
          x,
          y,
          width,
          height,
          endX: x + width,
        });
      }

      const segments = groupTextIntoSegments(rawChunks);
      const underscoreLines = extractUnderscoreLines(segments);
      const vectorLines = await extractVectorHorizontalLines(page);
      const allLines = [...vectorLines, ...underscoreLines];

      // Find all candidate signature label segments
      for (const seg of segments) {
        let matchedPriority = 0;
        for (const pattern of SIGNATURE_LABEL_PATTERNS) {
          if (pattern.regex.test(seg.text)) {
            matchedPriority = pattern.priority;
            break;
          }
        }
        if (matchedPriority === 0) continue;

        // Avoid tiny false positives or full paragraph matches
        if (seg.text.length > 90) continue;

        // Look for an underline right above this label in the same horizontal column
        let bestLine: HorizontalLine | null = null;
        let bestLineScore = Infinity;

        for (const line of allLines) {
          const dy = line.y - seg.y;
          if (dy < seg.height * 0.4 || dy > 32) continue;
          const dx = Math.abs(line.centerX - seg.centerX);
          if (dx > Math.max(line.width * 0.55, 70)) continue;
          const score = dy + dx * 0.6;
          if (score < bestLineScore) {
            bestLineScore = score;
            bestLine = line;
          }
        }

        const labelWidth = seg.endX - seg.x;
        const underlineWidth = bestLine
          ? Math.max(bestLine.width, 96)
          : Math.min(Math.max(labelWidth * 1.32, 165), viewport.width - 64);
        const centerX = bestLine ? bestLine.centerX : seg.centerX;
        const underlineY = bestLine ? bestLine.y : seg.y + seg.height + 5;

        // Search upward for "Acknowledged By:" in roughly the same horizontal zone
        let ackSeg: TextSegment | null = null;
        let bestAckDist = Infinity;
        for (const candidate of segments) {
          if (!ACKNOWLEDGED_PATTERN.test(candidate.text)) continue;
          const dy = candidate.y - underlineY;
          if (dy < 16 || dy > 180) continue;
          const horizOverlap =
            candidate.x <= centerX + underlineWidth * 0.65 &&
            candidate.endX >= centerX - underlineWidth * 0.65;
          const dx = Math.abs(candidate.centerX - centerX);
          if (!horizOverlap && dx > 140) continue;
          const dist = dy + dx * 0.35;
          if (dist < bestAckDist) {
            bestAckDist = dist;
            ackSeg = candidate;
          }
        }

        const topAnchorY = ackSeg
          ? Math.min(ackSeg.y - 4, viewport.height - 20)
          : Math.min(underlineY + 62, viewport.height - 20);

        // Deduplicate if another detected field on this page is at almost the same coordinates
        const duplicateIndex = detected.findIndex(
          (f) =>
            f.pageIndex === pageIndex &&
            Math.abs(f.centerX - centerX) < 35 &&
            Math.abs(f.underlineY - underlineY) < 20
        );

        const field: SignatureField = {
          id: `field_${pageIndex}_${Math.round(centerX)}_${Math.round(underlineY)}`,
          pageIndex,
          pageWidth: viewport.width,
          pageHeight: viewport.height,
          centerX,
          underlineY,
          underlineWidth,
          topAnchorY,
          labelText: seg.text,
          acknowledgedText: ackSeg?.text,
          source: 'auto',
          matchPriority: matchedPriority,
        };

        if (duplicateIndex >= 0) {
          if (field.matchPriority < detected[duplicateIndex].matchPriority) {
            detected[duplicateIndex] = field;
          }
        } else {
          detected.push(field);
        }
      }
    }
  } finally {
    await destroy();
  }

  // Sort by highest-priority match (preferring End User's Name & Signature), then last page first
  detected.sort((a, b) => {
    if (a.matchPriority !== b.matchPriority) {
      return a.matchPriority - b.matchPriority;
    }
    return b.pageIndex - a.pageIndex;
  });

  // If we have exact End User matches (priority <= 3), keep those first
  const primary = detected.filter((f) => f.matchPriority <= 3);
  const finalFields = primary.length > 0 ? primary : detected;

  return { pageCount, fields: finalFields };
}

/**
 * Computes the optimal font size (in CSS px or PDF pt) so printed name stays
 * strictly inside the underline width and never overflows.
 */
export function fitNameFontSizeWithMeasure(
  text: string,
  maxWidth: number,
  measureWidthAtSize: (text: string, size: number) => number,
  maxFontSize = 11.5,
  minFontSize = 4.5
): number {
  const clean = text.trim();
  if (!clean) return maxFontSize;
  const usableWidth = Math.max(maxWidth * 0.92, 24);
  const widthAtMax = measureWidthAtSize(clean, maxFontSize);
  if (widthAtMax <= usableWidth) {
    return maxFontSize;
  }
  const scaled = maxFontSize * (usableWidth / widthAtMax);
  return Math.max(minFontSize, Math.min(maxFontSize, scaled));
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function applySignatureToPdf(
  originalBytes: Uint8Array,
  fields: SignatureField[],
  signature: AppliedSignature
): Promise<Uint8Array> {
  if (fields.length === 0) {
    return originalBytes.slice();
  }

  const sourceHashHex = await computeSha256Hex(originalBytes);
  const shortHash = sourceHashHex.slice(0, 12).toUpperCase();
  const signedDate = new Date(signature.appliedAt || Date.now());
  const includeStamp = signature.includeAuditStamp !== false;

  const pdfDoc = await PDFDocument.load(originalBytes.slice());
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const sigImageBytes = dataUrlToUint8Array(signature.signatureDataUrl);
  const sigImage = await pdfDoc.embedPng(sigImageBytes);

  const pages = pdfDoc.getPages();
  const displayName = signature.name.trim().toUpperCase();
  const inkRgb =
    signature.inkColor === '#1D4ED8'
      ? rgb(29 / 255, 78 / 255, 216 / 255)
      : rgb(17 / 255, 24 / 255, 39 / 255);
  const mutedStampRgb = rgb(100 / 255, 116 / 255, 139 / 255);

  const dateStampStr = signedDate.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const stampText = `Signed ${dateStampStr} · SHA-256: ${shortHash}`;

  for (const field of fields) {
    const page = pages[field.pageIndex];
    if (!page) continue;

    // 1. Fit name strictly within the underline width
    const targetNameSize = Math.min(
      Math.max(field.underlineWidth * 0.058, 8.5),
      11.5
    );
    const nameFontSize = fitNameFontSizeWithMeasure(
      displayName,
      field.underlineWidth,
      (txt, size) => font.widthOfTextAtSize(txt, size),
      targetNameSize,
      4.5
    );

    const nameWidth = font.widthOfTextAtSize(displayName, nameFontSize);
    const nameBaselineY = field.underlineY + 3.5;
    const nameX = field.centerX - nameWidth / 2;

    // 2. Center signature image vertically between "Acknowledged By:" (topAnchorY)
    //    and the top of the printed name
    const nameTopY = nameBaselineY + nameFontSize * 0.92;
    const rawSpaceHeight = Math.max(field.topAnchorY - nameTopY, 26);
    const maxSigWidth = field.underlineWidth * 0.78;
    const maxSigHeight = Math.min(Math.max(rawSpaceHeight * 0.88, 22), 54);

    const imgDims = sigImage.scale(1);
    const scaleW = maxSigWidth / Math.max(imgDims.width, 1);
    const scaleH = maxSigHeight / Math.max(imgDims.height, 1);
    const sigScale = Math.min(scaleW, scaleH);
    const drawW = imgDims.width * sigScale;
    const drawH = imgDims.height * sigScale;

    const sigX = field.centerX - drawW / 2;
    const verticalCenter = nameTopY + rawSpaceHeight * 0.48;
    const sigY = Math.max(nameTopY + 1, verticalCenter - drawH / 2);

    page.drawImage(sigImage, {
      x: sigX,
      y: sigY,
      width: drawW,
      height: drawH,
    });

    page.drawText(displayName, {
      x: nameX,
      y: nameBaselineY,
      size: nameFontSize,
      font,
      color: inkRgb,
    });

    // 3. Optional subtle tamper-detection audit footer at bottom of signed page
    if (includeStamp) {
      const stampSize = 6.5;
      const stampW = regularFont.widthOfTextAtSize(stampText, stampSize);
      const { width: pageW } = page.getSize();
      const stampX = Math.max(18, Math.min(pageW - stampW - 18, (pageW - stampW) / 2));
      page.drawText(stampText, {
        x: stampX,
        y: 14,
        size: stampSize,
        font: regularFont,
        color: mutedStampRgb,
      });
    }
  }

  // Embed integrity metadata for easy audit verification
  try {
    pdfDoc.setAuthor(signature.name.trim());
    pdfDoc.setSubject(`Signed electronically by ${signature.name.trim()} (Source SHA-256: ${sourceHashHex})`);
    pdfDoc.setKeywords(['signed', `audit-id:${shortHash}`, `sha256:${sourceHashHex}`]);
    pdfDoc.setProducer('PDF reader/editor');
    pdfDoc.setModificationDate(signedDate);
  } catch {
    // Skip metadata if PDF restricts catalog updates
  }

  // Flatten interactive AcroForm fields so form values cannot be altered trivially
  try {
    const form = pdfDoc.getForm();
    if (form.getFields().length > 0) {
      form.flatten();
    }
  } catch {
    // PDF has no AcroForm or uses unsupported XFA form
  }

  const saved = await pdfDoc.save();
  return new Uint8Array(saved);
}

/**
 * Generates 3 genuine multi-section PDF acknowledgment forms in memory so users
 * can immediately test single & simultaneous batch signing with real PDFs.
 */
export async function generateSamplePdfFiles(): Promise<
  Array<{ name: string; bytes: Uint8Array }>
> {
  const templates = [
    {
      fileName: 'Equipment_Issuance_Receipt.pdf',
      docTitle: 'EQUIPMENT ISSUANCE RECEIPT',
      refNo: 'REF-2026-0412',
      department: 'Field Operations & Logistics',
      items: [
        ['1x', 'Industrial Barcode Scanner (Pro-X7)', 'SN-884120'],
        ['1x', 'Rugged Android Tablet 10.5" + Case', 'SN-552901'],
        ['1x', 'Portable Thermal Receipt Printer', 'SN-310482'],
      ],
      statement:
        'I confirm that the equipment listed above was received in good working condition and agree to return all assigned items upon request or completion of assignment.',
    },
    {
      fileName: 'IT_Asset_Handover_Form.pdf',
      docTitle: 'IT ASSET HANDOVER FORM',
      refNo: 'REF-2026-0419',
      department: 'Corporate Information Technology',
      items: [
        ['1x', 'Laptop Workstation 14" (16GB / 512GB)', 'AST-10492'],
        ['1x', 'USB-C Power Adapter & Dock', 'AST-10493'],
        ['1x', 'Smart Access Security Badge', 'AST-10494'],
      ],
      statement:
        'By signing below, the end user acknowledges receipt of the listed IT assets and agrees to adhere to the organization device care and security guidelines.',
    },
    {
      fileName: 'Service_Completion_Acceptance.pdf',
      docTitle: 'SERVICE COMPLETION ACCEPTANCE',
      refNo: 'REF-2026-0428',
      department: 'Technical Support & Maintenance',
      items: [
        ['1x', 'On-Site Network Cabinet Calibration', 'SVC-9021'],
        ['1x', 'Firmware & Security Patch Deployment', 'SVC-9022'],
        ['1x', 'Connectivity & Failover Verification', 'SVC-9023'],
      ],
      statement:
        'The undersigned end user confirms that the scheduled service activities were completed satisfactorily and all systems passed operational acceptance checks.',
    },
  ];

  const results: Array<{ name: string; bytes: Uint8Array }> = [];

  for (const tpl of templates) {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

    const navy = rgb(15 / 255, 23 / 255, 42 / 255);
    const slate = rgb(71 / 255, 85 / 255, 105 / 255);
    const muted = rgb(100 / 255, 116 / 255, 139 / 255);
    const lineGray = rgb(203 / 255, 213 / 255, 225 / 255);
    const cobalt = rgb(30 / 255, 64 / 255, 175 / 255);

    // Top accent stripe
    page.drawRectangle({
      x: 48,
      y: 726,
      width: 516,
      height: 3,
      color: cobalt,
    });

    page.drawText(tpl.docTitle, {
      x: 48,
      y: 694,
      size: 18,
      font: fontBold,
      color: navy,
    });

    page.drawText(`${tpl.department}  |  ${tpl.refNo}`, {
      x: 48,
      y: 672,
      size: 10,
      font: fontRegular,
      color: muted,
    });

    page.drawText('Date Issued: December 23, 2026', {
      x: 48,
      y: 642,
      size: 10,
      font: fontRegular,
      color: slate,
    });

    // Table header
    const tableTop = 594;
    page.drawRectangle({
      x: 48,
      y: tableTop - 4,
      width: 516,
      height: 26,
      color: rgb(241 / 255, 245 / 255, 249 / 255),
    });

    page.drawText('QTY', {
      x: 60,
      y: tableTop + 5,
      size: 9,
      font: fontBold,
      color: slate,
    });
    page.drawText('DESCRIPTION', {
      x: 118,
      y: tableTop + 5,
      size: 9,
      font: fontBold,
      color: slate,
    });
    page.drawText('SERIAL / ID', {
      x: 452,
      y: tableTop + 5,
      size: 9,
      font: fontBold,
      color: slate,
    });

    let rowY = tableTop - 32;
    for (const [qty, desc, sn] of tpl.items) {
      page.drawText(qty, {
        x: 60,
        y: rowY,
        size: 10,
        font: fontRegular,
        color: navy,
      });
      page.drawText(desc, {
        x: 118,
        y: rowY,
        size: 10,
        font: fontRegular,
        color: navy,
      });
      page.drawText(sn, {
        x: 452,
        y: rowY,
        size: 10,
        font: fontRegular,
        color: slate,
      });
      page.drawLine({
        start: { x: 48, y: rowY - 12 },
        end: { x: 564, y: rowY - 12 },
        thickness: 0.75,
        color: lineGray,
      });
      rowY -= 38;
    }

    // Acknowledgement paragraph
    const words = tpl.statement.split(' ');
    const lines: string[] = [];
    let currentLine = '';
    for (const w of words) {
      const test = currentLine ? `${currentLine} ${w}` : w;
      if (fontRegular.widthOfTextAtSize(test, 10.5) > 510) {
        lines.push(currentLine);
        currentLine = w;
      } else {
        currentLine = test;
      }
    }
    if (currentLine) lines.push(currentLine);

    let pY = 415;
    for (const ln of lines) {
      page.drawText(ln, {
        x: 48,
        y: pY,
        size: 10.5,
        font: fontRegular,
        color: slate,
      });
      pY -= 16;
    }

    // Signature block — Left column (Prepared By)
    page.drawText('Prepared By:', {
      x: 48,
      y: 256,
      size: 10,
      font: fontBold,
      color: slate,
    });
    page.drawLine({
      start: { x: 48, y: 184 },
      end: { x: 256, y: 184 },
      thickness: 1,
      color: navy,
    });
    page.drawText('Operations Coordinator', {
      x: 96,
      y: 169,
      size: 9.5,
      font: fontRegular,
      color: muted,
    });

    // Signature block — Right column (Acknowledged By / End User's Name & Signature)
    page.drawText('Acknowledged By:', {
      x: 344,
      y: 256,
      size: 10,
      font: fontBold,
      color: navy,
    });

    page.drawLine({
      start: { x: 344, y: 184 },
      end: { x: 564, y: 184 },
      thickness: 1.1,
      color: navy,
    });

    const endUserCaption = "End User's Name & Signature";
    const capWidth = fontRegular.widthOfTextAtSize(endUserCaption, 9.5);
    page.drawText(endUserCaption, {
      x: 344 + (220 - capWidth) / 2,
      y: 169,
      size: 9.5,
      font: fontRegular,
      color: slate,
    });

    // Footer note
    page.drawText(
      `Document ${tpl.refNo} — Retain signed copy for records.`,
      {
        x: 48,
        y: 52,
        size: 8.5,
        font: fontRegular,
        color: muted,
      }
    );

    const bytes = await pdfDoc.save();
    results.push({ name: tpl.fileName, bytes: new Uint8Array(bytes) });
  }

  return results;
}

export function getSignedFileName(originalName: string): string {
  const safe = sanitizeFileName(originalName, 'document.pdf');
  if (safe.toLowerCase().endsWith('-signed.pdf')) {
    return safe;
  }
  const base = safe.replace(/\.pdf$/i, '');
  return sanitizeFileName(`${base}-signed.pdf`, 'document-signed.pdf');
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const safeName = filename
    .replace(/\\/g, '/')
    .split('/')
    .pop()!
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_')
    .trim() || 'download';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function sharePdfBytes(
  bytes: Uint8Array,
  fileName: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = new Blob([bytes.slice()], { type: 'application/pdf' });
  const file = new File([blob], fileName, { type: 'application/pdf' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title: fileName,
        files: [file],
      });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }

  downloadBlob(blob, fileName);
  return 'downloaded';
}

export async function shareMultiplePdfs(
  docs: PdfDocItem[]
): Promise<'shared' | 'zipped' | 'cancelled'> {
  const readyDocs = docs.filter((d) => d.signedBytes || d.originalBytes);
  if (readyDocs.length === 0) return 'cancelled';

  const files = readyDocs.map((d) => {
    const bytes = d.signedBytes ?? d.originalBytes;
    const outName = d.signedBytes ? getSignedFileName(d.name) : d.name;
    return new File([bytes.slice()], outName, { type: 'application/pdf' });
  });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files })
  ) {
    try {
      await navigator.share({
        title: `Signed PDFs (${files.length})`,
        files,
      });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }

  await downloadBatchAsZip(readyDocs);
  return 'zipped';
}

export async function downloadBatchAsZip(docs: PdfDocItem[]): Promise<void> {
  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (const doc of docs) {
    const bytes = doc.signedBytes ?? doc.originalBytes;
    let fileName = doc.signedBytes ? getSignedFileName(doc.name) : doc.name;
    let counter = 2;
    while (usedNames.has(fileName.toLowerCase())) {
      const base = fileName.replace(/\.pdf$/i, '');
      fileName = `${base}_${counter}.pdf`;
      counter++;
    }
    usedNames.add(fileName.toLowerCase());
    zip.file(fileName, bytes.slice());
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(blob, `signed-pdfs-${docs.length}.zip`);
}
