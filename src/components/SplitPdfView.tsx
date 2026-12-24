import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  FileStack,
  LayoutGrid,
  Plus,
  Scissors,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  downloadPdfOutputs,
  GeneratedPdfOutput,
  renderAllPageThumbnails,
  SplitRange,
  splitPdfByPages,
  splitPdfByRanges,
} from '../lib/pdfTools';
import { PdfDocItem } from '../types';

interface SplitPdfViewProps {
  docs: PdfDocItem[];
  activeDoc: PdfDocItem | null;
  onSelectDoc: (docId: string) => void;
  onUploadClick: () => void;
  onOutputsGenerated: (outputs: GeneratedPdfOutput[], openFirst: boolean) => void;
  onNotify: (text: string, tone: 'info' | 'success' | 'warning' | 'error') => void;
}

export const SplitPdfView: React.FC<SplitPdfViewProps> = ({
  docs,
  activeDoc,
  onSelectDoc,
  onUploadClick,
  onOutputsGenerated,
  onNotify,
}) => {
  const [splitTab, setSplitTab] = useState<'range' | 'pages'>('range');
  const [rangeMode, setRangeMode] = useState<'custom' | 'fixed'>('custom');
  const [fixedStep, setFixedStep] = useState(1);
  const [ranges, setRanges] = useState<SplitRange[]>([
    { id: 'r1', from: 1, to: 1 },
  ]);
  const [mergeRanges, setMergeRanges] = useState(false);

  const [pagesMode, setPagesMode] = useState<'all' | 'select'>('select');
  const [selectedPages, setSelectedPages] = useState<number[]>([1]);
  const [mergeSelectedPages, setMergeSelectedPages] = useState(false);

  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const [loadingThumbs, setLoadingThumbs] = useState(false);
  const [isSplitting, setIsSplitting] = useState(false);

  const sourceDoc = activeDoc ?? docs[0] ?? null;
  const sourceBytes = sourceDoc
    ? sourceDoc.signedBytes ?? sourceDoc.originalBytes
    : null;
  const totalPages = sourceDoc?.pageCount ?? 0;

  // Reset ranges & render thumbnails when switching documents
  useEffect(() => {
    if (!sourceDoc || !sourceBytes) {
      setThumbnails({});
      return;
    }

    setRanges([{ id: `r_${Date.now()}`, from: 1, to: sourceDoc.pageCount }]);
    setSelectedPages(
      Array.from({ length: sourceDoc.pageCount }, (_, i) => i + 1)
    );
    setFixedStep(1);

    let cancelled = false;
    setLoadingThumbs(true);
    renderAllPageThumbnails(sourceBytes, 180, 40)
      .then(({ thumbnails: thumbs }) => {
        if (!cancelled) setThumbnails(thumbs);
      })
      .catch(() => {
        if (!cancelled) setThumbnails({});
      })
      .finally(() => {
        if (!cancelled) setLoadingThumbs(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sourceDoc?.id, sourceDoc?.pageCount, sourceBytes]);

  // Compute effective ranges for both custom & fixed modes
  const effectiveRanges = useMemo<SplitRange[]>(() => {
    if (totalPages === 0) return [];
    if (rangeMode === 'fixed') {
      const step = Math.max(1, Math.min(totalPages, Math.round(fixedStep) || 1));
      const out: SplitRange[] = [];
      let idx = 1;
      for (let p = 1; p <= totalPages; p += step) {
        out.push({
          id: `fixed_${idx}`,
          from: p,
          to: Math.min(totalPages, p + step - 1),
        });
        idx++;
      }
      return out;
    }
    return ranges;
  }, [rangeMode, fixedStep, ranges, totalPages]);

  const handleAddRange = () => {
    const last = ranges[ranges.length - 1];
    const nextStart = last ? Math.min(totalPages, last.to + 1) : 1;
    setRanges((prev) => [
      ...prev,
      {
        id: `r_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        from: nextStart,
        to: totalPages,
      },
    ]);
  };

  const handleUpdateRange = (
    id: string,
    key: 'from' | 'to',
    rawVal: string
  ) => {
    const parsed = parseInt(rawVal, 10);
    const val = Number.isNaN(parsed)
      ? 1
      : Math.max(1, Math.min(totalPages, parsed));
    setRanges((prev) =>
      prev.map((r) => (r.id === id ? { ...r, [key]: val } : r))
    );
  };

  const handleRemoveRange = (id: string) => {
    if (ranges.length <= 1) return;
    setRanges((prev) => prev.filter((r) => r.id !== id));
  };

  const togglePageSelection = (pageNum: number) => {
    setSelectedPages((prev) =>
      prev.includes(pageNum)
        ? prev.filter((n) => n !== pageNum)
        : [...prev, pageNum].sort((a, b) => a - b)
    );
  };

  const handleSplit = async () => {
    if (!sourceDoc || !sourceBytes) return;
    setIsSplitting(true);
    try {
      let outputs: GeneratedPdfOutput[];
      if (splitTab === 'range') {
        outputs = await splitPdfByRanges(
          sourceBytes,
          sourceDoc.name,
          effectiveRanges,
          mergeRanges
        );
      } else {
        const targetPages =
          pagesMode === 'all'
            ? Array.from({ length: totalPages }, (_, i) => i + 1)
            : selectedPages;
        outputs = await splitPdfByPages(
          sourceBytes,
          sourceDoc.name,
          targetPages,
          mergeSelectedPages
        );
      }

      const baseName = sourceDoc.name.replace(/\.pdf$/i, '');
      await downloadPdfOutputs(outputs, `${baseName}-split`);
      onOutputsGenerated(outputs, outputs.length === 1);
      onNotify(
        outputs.length === 1
          ? `Created "${outputs[0].name}".`
          : `Split into ${outputs.length} PDFs (downloaded as ZIP).`,
        'success'
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not split this PDF.',
        'error'
      );
    } finally {
      setIsSplitting(false);
    }
  };

  if (!sourceDoc) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12 text-center">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-red-50 text-[#DC2626] flex items-center justify-center mb-4">
          <Scissors className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-semibold text-slate-900">Split PDF</h2>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Upload a multi-page PDF to split by custom page ranges, fixed intervals,
          or extract selected pages.
        </p>
        <button
          type="button"
          onClick={onUploadClick}
          className="mt-6 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-6 text-sm font-semibold text-white hover:bg-[#B91C1C] cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          Upload PDF to Split
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-[#EEF0F4]">
      {/* Left stage: grouped page thumbnail preview */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
        {/* Document picker strip when multiple PDFs are open */}
        {docs.length > 1 && (
          <div className="mb-4 flex items-center gap-2 overflow-x-auto pb-1">
            <span className="text-xs font-medium text-slate-500 shrink-0">
              Source PDF:
            </span>
            {docs.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => onSelectDoc(d.id)}
                className={`shrink-0 min-h-[34px] px-3 rounded-lg text-xs font-medium border transition cursor-pointer max-w-[200px] truncate ${
                  d.id === sourceDoc.id
                    ? 'bg-white border-[#DC2626] text-slate-900 shadow-xs'
                    : 'bg-white/70 border-slate-200 text-slate-600 hover:bg-white'
                }`}
              >
                {d.name}
              </button>
            ))}
          </div>
        )}

        {splitTab === 'range' ? (
          <div className="flex flex-wrap items-start justify-center gap-6 py-2">
            {effectiveRanges.map((range, idx) => {
              const from = Math.max(1, Math.min(totalPages, Math.min(range.from, range.to)));
              const to = Math.max(1, Math.min(totalPages, Math.max(range.from, range.to)));
              const showEllipsis = to - from > 1;
              return (
                <div key={range.id} className="flex flex-col items-center max-w-full">
                  <span className="text-xs font-medium text-slate-600 mb-2 tabular-nums">
                    Range {idx + 1}
                  </span>
                  <div className="rounded-xl border border-dashed border-slate-400 bg-white/40 p-3 sm:p-4 flex items-center gap-2.5 sm:gap-3">
                    {/* First page card */}
                    <div className="w-[108px] sm:w-[128px] rounded-lg bg-white border border-slate-200 shadow-sm p-2 flex flex-col items-center">
                      <div className="w-full aspect-[3/4] bg-slate-50 border border-slate-100 rounded overflow-hidden flex items-center justify-center">
                        {thumbnails[from] ? (
                          <img
                            src={thumbnails[from]}
                            alt={`Page ${from}`}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {loadingThumbs ? 'Loading...' : `Page ${from}`}
                          </span>
                        )}
                      </div>
                      <span className="mt-1.5 text-[11px] font-medium text-slate-700 tabular-nums">
                        {from}
                      </span>
                    </div>

                    {showEllipsis && (
                      <span className="text-slate-600 font-bold tracking-widest px-0.5 select-none">
                        ···
                      </span>
                    )}

                    {/* Last page card (if range spans multiple pages) */}
                    {to !== from && (
                      <div className="w-[108px] sm:w-[128px] rounded-lg bg-white border border-slate-200 shadow-sm p-2 flex flex-col items-center">
                        <div className="w-full aspect-[3/4] bg-slate-50 border border-slate-100 rounded overflow-hidden flex items-center justify-center">
                          {thumbnails[to] ? (
                            <img
                              src={thumbnails[to]}
                              alt={`Page ${to}`}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {loadingThumbs ? 'Loading...' : `Page ${to}`}
                            </span>
                          )}
                        </div>
                        <span className="mt-1.5 text-[11px] font-medium text-slate-700 tabular-nums">
                          {to}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Pages extraction thumbnail grid */
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4 max-w-4xl mx-auto">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => {
              const isSelected =
                pagesMode === 'all' || selectedPages.includes(pageNum);
              return (
                <button
                  key={pageNum}
                  type="button"
                  onClick={() => {
                    if (pagesMode === 'all') {
                      setPagesMode('select');
                      setSelectedPages(
                        Array.from({ length: totalPages }, (_, i) => i + 1).filter(
                          (n) => n !== pageNum
                        )
                      );
                    } else {
                      togglePageSelection(pageNum);
                    }
                  }}
                  className={`relative rounded-xl bg-white p-2.5 border-2 transition cursor-pointer flex flex-col items-center ${
                    isSelected
                      ? 'border-[#DC2626] shadow-sm'
                      : 'border-slate-200 opacity-75 hover:opacity-100'
                  }`}
                >
                  <div
                    className={`absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center ${
                      isSelected
                        ? 'bg-[#DC2626] text-white'
                        : 'bg-white border border-slate-300'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3" />}
                  </div>

                  <div className="w-full aspect-[3/4] bg-slate-50 border border-slate-100 rounded overflow-hidden flex items-center justify-center">
                    {thumbnails[pageNum] ? (
                      <img
                        src={thumbnails[pageNum]}
                        alt={`Page ${pageNum}`}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-slate-400">
                        {loadingThumbs ? '...' : `Page ${pageNum}`}
                      </span>
                    )}
                  </div>
                  <span className="mt-1.5 text-xs font-medium text-slate-800 tabular-nums">
                    Page {pageNum}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Split Options Panel */}
      <aside className="w-full lg:w-[340px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col max-h-[52vh] lg:max-h-none">
        <div className="px-5 py-3.5 border-b border-slate-200 text-center shrink-0">
          <h2 className="text-lg font-bold text-slate-900">Split</h2>
        </div>

        {/* Mode Tabs: Range / Pages */}
        <div className="grid grid-cols-2 border-b border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => setSplitTab('range')}
            className={`relative py-3 flex flex-col items-center gap-1 text-xs font-medium transition cursor-pointer ${
              splitTab === 'range'
                ? 'text-slate-900 bg-white'
                : 'text-slate-500 bg-slate-50 hover:bg-slate-100'
            }`}
          >
            {splitTab === 'range' && (
              <span className="absolute top-1.5 left-1.5 w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                <Check className="w-2.5 h-2.5" />
              </span>
            )}
            <FileStack className="w-5 h-5" />
            <span>Range</span>
          </button>

          <button
            type="button"
            onClick={() => setSplitTab('pages')}
            className={`relative py-3 flex flex-col items-center gap-1 text-xs font-medium border-l border-slate-200 transition cursor-pointer ${
              splitTab === 'pages'
                ? 'text-slate-900 bg-white'
                : 'text-slate-500 bg-slate-50 hover:bg-slate-100'
            }`}
          >
            {splitTab === 'pages' && (
              <span className="absolute top-1.5 left-1.5 w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                <Check className="w-2.5 h-2.5" />
              </span>
            )}
            <LayoutGrid className="w-5 h-5" />
            <span>Pages</span>
          </button>
        </div>

        {/* Controls body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {splitTab === 'range' ? (
            <>
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  Range mode:
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRangeMode('custom')}
                    className={`min-h-[42px] rounded-lg border text-xs font-semibold transition cursor-pointer ${
                      rangeMode === 'custom'
                        ? 'border-[#DC2626] text-[#DC2626] bg-white'
                        : 'border-slate-200 text-slate-600 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    Custom
                  </button>
                  <button
                    type="button"
                    onClick={() => setRangeMode('fixed')}
                    className={`min-h-[42px] rounded-lg border text-xs font-semibold transition cursor-pointer ${
                      rangeMode === 'fixed'
                        ? 'border-[#DC2626] text-[#DC2626] bg-white'
                        : 'border-slate-200 text-slate-600 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    Fixed
                  </button>
                </div>
              </div>

              {rangeMode === 'custom' ? (
                <div className="space-y-3">
                  {ranges.map((range, idx) => (
                    <div key={range.id} className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-slate-700 tabular-nums">
                          Range <span className="text-slate-900 font-semibold">{idx + 1}</span>
                        </span>
                        {ranges.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveRange(range.id)}
                            className="p-1 rounded text-slate-400 hover:text-red-600 cursor-pointer"
                            aria-label={`Remove range ${idx + 1}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex items-center rounded-lg border border-slate-300 overflow-hidden bg-white">
                          <span className="px-2 py-2 text-[11px] text-slate-500 bg-slate-50 border-r border-slate-200 whitespace-nowrap">
                            from
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={totalPages}
                            value={range.from}
                            onChange={(e) =>
                              handleUpdateRange(range.id, 'from', e.target.value)
                            }
                            className="w-full px-2 py-2 text-xs font-medium text-slate-900 tabular-nums focus:outline-none"
                          />
                        </label>
                        <label className="flex items-center rounded-lg border border-slate-300 overflow-hidden bg-white">
                          <span className="px-2.5 py-2 text-[11px] text-slate-500 bg-slate-50 border-r border-slate-200 whitespace-nowrap">
                            to
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={totalPages}
                            value={range.to}
                            onChange={(e) =>
                              handleUpdateRange(range.id, 'to', e.target.value)
                            }
                            className="w-full px-2 py-2 text-xs font-medium text-slate-900 tabular-nums focus:outline-none"
                          />
                        </label>
                      </div>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={handleAddRange}
                    className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#DC2626] text-xs font-semibold text-[#DC2626] hover:bg-red-50 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Range
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Split into page ranges of:
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={totalPages}
                    value={fixedStep}
                    onChange={(e) =>
                      setFixedStep(
                        Math.max(1, Math.min(totalPages, parseInt(e.target.value, 10) || 1))
                      )
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm tabular-nums focus:border-[#DC2626] focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Creates {effectiveRanges.length}{' '}
                    {effectiveRanges.length === 1 ? 'PDF file' : 'PDF files'}.
                  </p>
                </div>
              )}

              <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={mergeRanges}
                  onChange={(e) => setMergeRanges(e.target.checked)}
                  className="w-4 h-4 accent-[#DC2626] rounded border-slate-300"
                />
                <span className="text-xs text-slate-700">
                  Merge all ranges in one PDF file.
                </span>
              </label>
            </>
          ) : (
            <>
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  Extract mode:
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPagesMode('all')}
                    className={`min-h-[42px] rounded-lg border text-xs font-semibold transition cursor-pointer ${
                      pagesMode === 'all'
                        ? 'border-[#DC2626] text-[#DC2626] bg-white'
                        : 'border-slate-200 text-slate-600 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    Extract all
                  </button>
                  <button
                    type="button"
                    onClick={() => setPagesMode('select')}
                    className={`min-h-[42px] rounded-lg border text-xs font-semibold transition cursor-pointer ${
                      pagesMode === 'select'
                        ? 'border-[#DC2626] text-[#DC2626] bg-white'
                        : 'border-slate-200 text-slate-600 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    Select pages
                  </button>
                </div>
              </div>

              <div className="text-xs text-slate-600 bg-slate-50 rounded-lg border border-slate-200 px-3 py-2.5 tabular-nums">
                {pagesMode === 'all'
                  ? `All ${totalPages} pages will be extracted into separate PDFs.`
                  : `${selectedPages.length} of ${totalPages} pages selected. Tap thumbnails on the left to toggle.`}
              </div>

              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={mergeSelectedPages}
                  onChange={(e) => setMergeSelectedPages(e.target.checked)}
                  className="w-4 h-4 accent-[#DC2626] rounded border-slate-300"
                />
                <span className="text-xs text-slate-700">
                  Merge extracted pages in one PDF file.
                </span>
              </label>
            </>
          )}
        </div>

        {/* Sticky Split PDF CTA */}
        <div className="p-4 border-t border-slate-100 bg-white shrink-0">
          <button
            type="button"
            onClick={handleSplit}
            disabled={
              isSplitting ||
              (splitTab === 'pages' &&
                pagesMode === 'select' &&
                selectedPages.length === 0)
            }
            className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-sm shadow-sm disabled:opacity-50 active:scale-[0.99] transition cursor-pointer"
          >
            <span>{isSplitting ? 'Splitting PDF...' : 'Split PDF'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </aside>
    </div>
  );
};
