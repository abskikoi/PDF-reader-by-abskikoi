import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import {
  Camera,
  CheckCircle2,
  Crosshair,
  Download,
  FilePlus2,
  Layers,
  Move,
  Paperclip,
  PenLine,
  RefreshCw,
  Share2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useIsMobileOrTablet } from '../hooks/useDeviceCapabilities';
import { formatFileSize, openPdfDocument } from '../lib/pdfEngine';
import { PdfDocItem, SignatureField } from '../types';
import { PdfPageCanvas } from './PdfPageCanvas';

interface PdfViewerPaneProps {
  doc: PdfDocItem;
  totalOpenCount: number;
  onOpenSignSheet: (field?: SignatureField) => void;
  onOpenBatchSign: () => void;
  onSaveDoc: (doc: PdfDocItem) => void;
  onShareDoc: (doc: PdfDocItem) => void;
  onRescanDoc: (docId: string) => void;
  onAttachPdfFile: (docId: string, file: File) => void;
  onOpenDocumentScanner: (docId: string) => void;
  onUpdateField: (docId: string, fieldId: string, patch: Partial<SignatureField>) => void;
  onPlaceManualField: (
    docId: string,
    pageIndex: number,
    centerX: number,
    underlineY: number,
    pageWidth: number,
    pageHeight: number
  ) => void;
}

export const PdfViewerPane: React.FC<PdfViewerPaneProps> = ({
  doc,
  totalOpenCount,
  onOpenSignSheet,
  onOpenBatchSign,
  onSaveDoc,
  onShareDoc,
  onRescanDoc,
  onAttachPdfFile,
  onOpenDocumentScanner,
  onUpdateField,
  onPlaceManualField,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const pageRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const isMobileOrTablet = useIsMobileOrTablet();

  const [pdfProxy, setPdfProxy] = useState<PDFDocumentProxy | null>(null);
  const [containerWidth, setContainerWidth] = useState(720);
  const [zoom, setZoom] = useState(1.0);
  const [adjustMode, setAdjustMode] = useState(false);
  const [placeMode, setPlaceMode] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [loadError, setLoadError] = useState('');

  const activeBytes = doc.signedBytes ?? doc.originalBytes;

  useEffect(() => {
    setAdjustMode(false);
    setPlaceMode(false);
    setAttachMenuOpen(false);
  }, [doc.id]);

  useEffect(() => {
    let active = true;
    let destroyLoaded: (() => Promise<void>) | null = null;
    setLoadError('');

    openPdfDocument(activeBytes)
      .then(({ doc: proxy, destroy }) => {
        if (!active) {
          void destroy();
          return;
        }
        destroyLoaded = destroy;
        setPdfProxy(proxy);
      })
      .catch(() => {
        if (active) setLoadError('Could not render this PDF file.');
      });

    return () => {
      active = false;
      if (destroyLoaded) {
        void destroyLoaded();
      }
    };
  }, [activeBytes]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const w = el.clientWidth;
      setContainerWidth(Math.max(260, Math.min(840, w - (w < 640 ? 20 : 56))));
    };
    updateWidth();

    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const primaryField = doc.fields[doc.activeFieldIndex] ?? doc.fields[0];
  useEffect(() => {
    if (!pdfProxy || !primaryField) return;
    const timer = setTimeout(() => {
      const pageEl = pageRefs.current[primaryField.pageIndex + 1];
      if (pageEl) {
        pageEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [doc.id, pdfProxy, primaryField?.pageIndex]);

  const displayWidth = containerWidth * zoom;
  const pageNumbers = pdfProxy
    ? Array.from({ length: pdfProxy.numPages }, (_, i) => i + 1)
    : [];

  return (
    <div className="flex flex-col h-full min-h-0 relative">
      {/* Hidden input for attaching another PDF file onto this document */}
      <input
        ref={attachInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onAttachPdfFile(doc.id, f);
          e.target.value = '';
        }}
      />

      {/* Document metadata & primary toolbar */}
      <div className="bg-white border-b border-slate-200 px-3 sm:px-5 py-2.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-slate-900 truncate">
              {doc.name}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5 tabular-nums">
              <span>
                {doc.pageCount} {doc.pageCount === 1 ? 'page' : 'pages'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatFileSize(doc.size)}</span>
              <span aria-hidden="true">·</span>
              {doc.status === 'signed' ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Signed
                </span>
              ) : doc.fields.length > 0 ? (
                <span className="text-[#DC2626] font-medium">
                  Signature line located
                </span>
              ) : (
                <span className="text-amber-700 font-medium">
                  Needs manual placement
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onSaveDoc(doc)}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Save PDF</span>
            </button>
            <button
              type="button"
              onClick={() => onShareDoc(doc)}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#DC2626] px-3 text-xs font-semibold text-white hover:bg-[#B91C1C] cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" />
              <span>Share</span>
            </button>
          </div>
        </div>

        {/* Secondary viewer tools — includes Add Attachment */}
        <div className="mt-2 flex items-center justify-between gap-2 overflow-x-auto pb-0.5">
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))
              }
              className="min-h-[36px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1.0)}
              className="min-h-[36px] px-1.5 rounded-lg text-xs font-mono tabular-nums text-slate-700 hover:bg-slate-100 cursor-pointer"
              title="Reset zoom to fit width"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.min(2.0, Math.round((z + 0.15) * 100) / 100))
              }
              className="min-h-[36px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Add Attachment button requested for image#3 */}
            <button
              type="button"
              onClick={() => setAttachMenuOpen(true)}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Paperclip className="w-3.5 h-3.5 text-[#DC2626]" />
              <span>Add Attachment</span>
            </button>

            <button
              type="button"
              onClick={() => onRescanDoc(doc.id)}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
              title="Re-scan PDF for End User's Name & Signature"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Locate</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPlaceMode((p) => !p);
                setAdjustMode(false);
              }}
              className={`min-h-[36px] inline-flex items-center gap-1 rounded-lg px-2 text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                placeMode
                  ? 'bg-[#DC2626] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>{placeMode ? 'Cancel' : 'Place Line'}</span>
            </button>

            {doc.fields.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setAdjustMode((a) => !a);
                  setPlaceMode(false);
                }}
                className={`min-h-[36px] inline-flex items-center gap-1 rounded-lg px-2 text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  adjustMode
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Move className="w-3.5 h-3.5" />
                <span>{adjustMode ? 'Done' : 'Adjust'}</span>
              </button>
            )}

            {totalOpenCount > 1 && (
              <button
                type="button"
                onClick={onOpenBatchSign}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-red-50 text-[#DC2626] hover:bg-red-100 px-2.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Batch Sign</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Contextual guidance notice if no signature line was auto-detected */}
      {doc.fields.length === 0 && !placeMode && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 shrink-0">
          <span>
            No selectable &ldquo;End User&rsquo;s Name &amp; Signature&rdquo;
            label found.
          </span>
          <button
            type="button"
            onClick={() => setPlaceMode(true)}
            className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 text-xs font-medium text-white hover:bg-amber-800 cursor-pointer whitespace-nowrap"
          >
            <Crosshair className="w-3.5 h-3.5" />
            Place Signature Line
          </button>
        </div>
      )}

      {/* Adjust mode helper bar */}
      {adjustMode && (
        <div className="bg-slate-900 text-white px-4 py-2 flex items-center justify-between gap-2 text-xs shrink-0">
          <span>
            Drag box to align, or drag right handle to resize underline width.
          </span>
          <button
            type="button"
            onClick={() => setAdjustMode(false)}
            className="min-h-[30px] rounded-md bg-white text-slate-900 px-3 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Done
          </button>
        </div>
      )}

      {/* Main scrollable PDF paper stage */}
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-auto bg-[#EDF0F5] px-2.5 sm:px-6 py-4 sm:py-6"
      >
        {loadError ? (
          <div className="max-w-md mx-auto bg-white rounded-2xl border border-slate-200 p-6 text-center">
            <p className="text-sm font-medium text-red-700">{loadError}</p>
          </div>
        ) : !pdfProxy ? (
          <div className="max-w-md mx-auto py-16 text-center text-sm text-slate-500">
            Loading document pages...
          </div>
        ) : (
          <div className="space-y-6 pb-8">
            {pageNumbers.map((pageNum) => {
              const pageFields = doc.fields.filter(
                (f) => f.pageIndex === pageNum - 1
              );
              return (
                <div
                  key={`${doc.id}_p${pageNum}`}
                  ref={(el) => {
                    pageRefs.current[pageNum] = el;
                  }}
                  className="flex flex-col items-center"
                >
                  <PdfPageCanvas
                    pdfDoc={pdfProxy}
                    pageNumber={pageNum}
                    displayWidth={displayWidth}
                    fields={pageFields}
                    isSigned={doc.status === 'signed'}
                    adjustMode={adjustMode}
                    placeMode={placeMode}
                    onFieldClick={(field) => onOpenSignSheet(field)}
                    onFieldUpdate={(fieldId, patch) =>
                      onUpdateField(doc.id, fieldId, patch)
                    }
                    onPlaceAt={(pageIndex, centerX, underlineY, pageWidth, pageHeight) => {
                      onPlaceManualField(
                        doc.id,
                        pageIndex,
                        centerX,
                        underlineY,
                        pageWidth,
                        pageHeight
                      );
                      setPlaceMode(false);
                    }}
                  />
                  <span className="mt-2 text-[11px] text-slate-500 font-mono tabular-nums">
                    Page {pageNum} of {pdfProxy.numPages}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom quick sign action bar on mobile when signature field exists */}
      {primaryField && !adjustMode && !placeMode && (
        <div className="sm:hidden bg-white border-t border-slate-200 px-3 py-2 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-900 truncate">
              {doc.status === 'signed'
                ? `Signed as ${doc.signature?.name}`
                : 'Signature line ready'}
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums truncate">
              Page {primaryField.pageIndex + 1} · {primaryField.labelText}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenSignSheet(primaryField)}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#DC2626] px-4 text-xs font-semibold text-white shrink-0 cursor-pointer"
          >
            <PenLine className="w-4 h-4" />
            {doc.status === 'signed' ? 'Edit' : 'Sign'}
          </button>
        </div>
      )}

      {/* Add Attachment Action Sheet (Upload PDF or Scan Document on mobile/tablet) */}
      {attachMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs"
          onClick={() => setAttachMenuOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="attach-modal-title"
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white p-5 shadow-2xl animate-sheet-up safe-bottom"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3
                id="attach-modal-title"
                className="text-base font-semibold text-slate-900"
              >
                Add Attachment
              </h3>
              <button
                type="button"
                onClick={() => setAttachMenuOpen(false)}
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-500 mb-4 leading-relaxed">
              Selected pages will be merged onto the end of{' '}
              <span className="font-medium text-slate-800">{doc.name}</span>.
            </p>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setAttachMenuOpen(false);
                  attachInputRef.current?.click();
                }}
                className="w-full min-h-[54px] flex items-center gap-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 text-left transition cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-red-50 text-[#DC2626] flex items-center justify-center shrink-0">
                  <FilePlus2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900">
                    Upload PDF File
                  </div>
                  <div className="text-xs text-slate-500">
                    Merge another PDF onto this document
                  </div>
                </div>
              </button>

              {isMobileOrTablet && (
                <button
                  type="button"
                  onClick={() => {
                    setAttachMenuOpen(false);
                    onOpenDocumentScanner(doc.id);
                  }}
                  className="w-full min-h-[54px] flex items-center gap-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 text-left transition cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                    <Camera className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      Scan Document
                    </div>
                    <div className="text-xs text-slate-500">
                      Use camera to scan &amp; attach as PDF
                    </div>
                  </div>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
