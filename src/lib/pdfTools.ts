import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { downloadBlob, openPdfDocument } from './pdfEngine';
import { sanitizeFileName } from './security';

export interface SplitRange {
  id: string;
  from: number; // 1-based inclusive
  to: number; // 1-based inclusive
}

export interface GeneratedPdfOutput {
  name: string;
  bytes: Uint8Array;
}

/**
 * Renders a crisp thumbnail data URL for a specific 1-based page number of a PDF.
 */
export async function renderPdfPageThumbnail(
  bytes: Uint8Array,
  pageNumber: number,
  maxWidth = 180
): Promise<string> {
  const { doc, destroy } = await openPdfDocument(bytes);
  try {
    const safePage = Math.max(1, Math.min(doc.numPages, pageNumber));
    const page = await doc.getPage(safePage);
    const baseViewport = page.getViewport({ scale: 1.0 });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = (maxWidth / Math.max(baseViewport.width, 1)) * dpr;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);

    await page.render({ canvas, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    await destroy();
  }
}

/**
 * Renders thumbnails for all pages (up to maxPages to avoid excessive memory on huge docs).
 */
export async function renderAllPageThumbnails(
  bytes: Uint8Array,
  maxWidth = 160,
  maxPages = 40
): Promise<{ pageCount: number; thumbnails: Record<number, string> }> {
  const { doc, destroy } = await openPdfDocument(bytes);
  const thumbnails: Record<number, string> = {};
  try {
    const pageCount = doc.numPages;
    const limit = Math.min(pageCount, maxPages);
    for (let pageNum = 1; pageNum <= limit; pageNum++) {
      const page = await doc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1.0 });
      const dpr = Math.min(window.devicePixelRatio || 1, 1.8);
      const scale = (maxWidth / Math.max(baseViewport.width, 1)) * dpr;
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);

      await page.render({ canvas, viewport }).promise;
      thumbnails[pageNum] = canvas.toDataURL('image/jpeg', 0.8);
    }
    return { pageCount, thumbnails };
  } finally {
    await destroy();
  }
}

function stripPdfExt(name: string): string {
  const safe = sanitizeFileName(name, 'document.pdf');
  return safe.replace(/\.pdf$/i, '') || 'document';
}

/**
 * Splits a PDF according to custom/fixed page ranges.
 * If mergeIntoOne is true, combines all ranges in order into a single PDF.
 */
export async function splitPdfByRanges(
  sourceBytes: Uint8Array,
  originalName: string,
  ranges: SplitRange[],
  mergeIntoOne: boolean
): Promise<GeneratedPdfOutput[]> {
  const srcDoc = await PDFDocument.load(sourceBytes.slice());
  const totalPages = srcDoc.getPageCount();
  const baseName = stripPdfExt(originalName);

  const normalized = ranges
    .map((r) => {
      const a = Math.max(1, Math.min(totalPages, Math.round(r.from)));
      const b = Math.max(1, Math.min(totalPages, Math.round(r.to)));
      return { from: Math.min(a, b), to: Math.max(a, b) };
    })
    .filter((r) => r.from <= r.to);

  if (normalized.length === 0) {
    throw new Error('No valid page ranges selected.');
  }

  if (mergeIntoOne) {
    const outDoc = await PDFDocument.create();
    const indices: number[] = [];
    for (const r of normalized) {
      for (let p = r.from; p <= r.to; p++) {
        indices.push(p - 1);
      }
    }
    const copied = await outDoc.copyPages(srcDoc, indices);
    for (const pg of copied) outDoc.addPage(pg);
    const bytes = new Uint8Array(await outDoc.save());
    return [{ name: `${baseName}-split-merged.pdf`, bytes }];
  }

  const outputs: GeneratedPdfOutput[] = [];
  for (let i = 0; i < normalized.length; i++) {
    const r = normalized[i];
    const outDoc = await PDFDocument.create();
    const indices: number[] = [];
    for (let p = r.from; p <= r.to; p++) {
      indices.push(p - 1);
    }
    const copied = await outDoc.copyPages(srcDoc, indices);
    for (const pg of copied) outDoc.addPage(pg);
    const bytes = new Uint8Array(await outDoc.save());
    const label = r.from === r.to ? `p${r.from}` : `p${r.from}-${r.to}`;
    outputs.push({ name: `${baseName}-${label}.pdf`, bytes });
  }
  return outputs;
}

/**
 * Splits a PDF by selected individual page numbers.
 */
export async function splitPdfByPages(
  sourceBytes: Uint8Array,
  originalName: string,
  pageNumbers: number[],
  mergeIntoOne: boolean
): Promise<GeneratedPdfOutput[]> {
  const srcDoc = await PDFDocument.load(sourceBytes.slice());
  const totalPages = srcDoc.getPageCount();
  const baseName = stripPdfExt(originalName);
  const valid = Array.from(
    new Set(
      pageNumbers
        .map((n) => Math.round(n))
        .filter((n) => n >= 1 && n <= totalPages)
    )
  ).sort((a, b) => a - b);

  if (valid.length === 0) {
    throw new Error('Select at least one page to extract.');
  }

  if (mergeIntoOne) {
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(
      srcDoc,
      valid.map((p) => p - 1)
    );
    for (const pg of copied) outDoc.addPage(pg);
    const bytes = new Uint8Array(await outDoc.save());
    return [{ name: `${baseName}-pages-extracted.pdf`, bytes }];
  }

  const outputs: GeneratedPdfOutput[] = [];
  for (const p of valid) {
    const outDoc = await PDFDocument.create();
    const [copied] = await outDoc.copyPages(srcDoc, [p - 1]);
    outDoc.addPage(copied);
    const bytes = new Uint8Array(await outDoc.save());
    outputs.push({ name: `${baseName}-page-${p}.pdf`, bytes });
  }
  return outputs;
}

/**
 * Merges multiple PDF byte arrays in exact supplied order into a single PDF.
 */
export async function mergePdfDocuments(
  sources: Array<{ name: string; bytes: Uint8Array }>
): Promise<{ name: string; bytes: Uint8Array; pageCount: number }> {
  if (sources.length < 2) {
    throw new Error('Add at least two PDF files to merge.');
  }
  const merged = await PDFDocument.create();
  for (const src of sources) {
    const doc = await PDFDocument.load(src.bytes.slice());
    const indices = doc.getPageIndices();
    const copied = await merged.copyPages(doc, indices);
    for (const page of copied) {
      merged.addPage(page);
    }
  }
  const bytes = new Uint8Array(await merged.save());
  const firstBase = stripPdfExt(sources[0].name);
  return {
    name: `${firstBase}-merged-${sources.length}-files.pdf`,
    bytes,
    pageCount: merged.getPageCount(),
  };
}

/**
 * Appends/attaches one PDF directly onto the end of another PDF.
 */
export async function appendPdfAttachment(
  baseBytes: Uint8Array,
  attachmentBytes: Uint8Array
): Promise<{ bytes: Uint8Array; pageCount: number; addedPages: number }> {
  const baseDoc = await PDFDocument.load(baseBytes.slice());
  const attDoc = await PDFDocument.load(attachmentBytes.slice());
  const attIndices = attDoc.getPageIndices();
  const copied = await baseDoc.copyPages(attDoc, attIndices);
  for (const page of copied) {
    baseDoc.addPage(page);
  }
  const bytes = new Uint8Array(await baseDoc.save());
  return {
    bytes,
    pageCount: baseDoc.getPageCount(),
    addedPages: copied.length,
  };
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Converts one or more scanned image data URLs (JPEG/PNG) into a clean multi-page PDF.
 * Automatically picks portrait or landscape A4 matching each scanned image's aspect ratio.
 */
export async function createPdfFromScannedImages(
  imageDataUrls: string[]
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (imageDataUrls.length === 0) {
    throw new Error('Capture at least one scanned page.');
  }

  const pdfDoc = await PDFDocument.create();
  const A4_W = 595.28;
  const A4_H = 841.89;
  const margin = 16;

  for (const dataUrl of imageDataUrls) {
    const imgBytes = dataUrlToBytes(dataUrl);
    const isPng = dataUrl.startsWith('data:image/png');
    const embedded = isPng
      ? await pdfDoc.embedPng(imgBytes)
      : await pdfDoc.embedJpg(imgBytes);

    const isLandscape = embedded.width > embedded.height;
    const pageW = isLandscape ? A4_H : A4_W;
    const pageH = isLandscape ? A4_W : A4_H;
    const page = pdfDoc.addPage([pageW, pageH]);

    const availW = pageW - margin * 2;
    const availH = pageH - margin * 2;
    const scale = Math.min(availW / embedded.width, availH / embedded.height);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;

    page.drawImage(embedded, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  const bytes = new Uint8Array(await pdfDoc.save());
  return { bytes, pageCount: imageDataUrls.length };
}

/**
 * Downloads generated split PDF outputs (single file directly, multiple as a ZIP).
 */
export async function downloadPdfOutputs(
  outputs: GeneratedPdfOutput[],
  zipBaseName = 'split-pdfs'
): Promise<void> {
  if (outputs.length === 0) return;
  if (outputs.length === 1) {
    downloadBlob(
      new Blob([outputs[0].bytes.slice()], { type: 'application/pdf' }),
      outputs[0].name
    );
    return;
  }

  const zip = new JSZip();
  const used = new Set<string>();
  for (const item of outputs) {
    let fname = item.name;
    let c = 2;
    while (used.has(fname.toLowerCase())) {
      fname = `${stripPdfExt(item.name)}_${c}.pdf`;
      c++;
    }
    used.add(fname.toLowerCase());
    zip.file(fname, item.bytes.slice());
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(blob, `${zipBaseName}.zip`);
}
