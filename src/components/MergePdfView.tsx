import React, { useEffect, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowLeft,
  ArrowRight,
  ArrowUpZA,
  Info,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { downloadBlob } from '../lib/pdfEngine';
import { mergePdfDocuments, renderPdfPageThumbnail } from '../lib/pdfTools';
import { PdfDocItem } from '../types';

interface MergePdfViewProps {
  docs: PdfDocItem[];
  onUploadClick: () => void;
  onRemoveDoc: (docId: string) => void;
  onMergeComplete: (merged: { name: string; bytes: Uint8Array }) => void;
  onNotify: (text: string, tone: 'info' | 'success' | 'warning' | 'error') => void;
}

export const MergePdfView: React.FC<MergePdfViewProps> = ({
  docs,
  onUploadClick,
  onRemoveDoc,
  onMergeComplete,
  onNotify,
}) => {
  const [orderedIds, setOrderedIds] = useState<string[]>(() =>
    docs.map((d) => d.id)
  );
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [sortAsc, setSortAsc] = useState(true);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [isMerging, setIsMerging] = useState(false);

  // Sync newly added or removed PDFs while preserving user's manual order
  useEffect(() => {
    const existingIds = new Set(docs.map((d) => d.id));
    setOrderedIds((prev) => {
      const kept = prev.filter((id) => existingIds.has(id));
      const added = docs
        .map((d) => d.id)
        .filter((id) => !kept.includes(id));
      return [...kept, ...added];
    });
  }, [docs]);

  // Render first-page thumbnails for each PDF card
  useEffect(() => {
    let cancelled = false;
    docs.forEach((doc) => {
      const bytes = doc.signedBytes ?? doc.originalBytes;
      const key = `${doc.id}_${doc.pageCount}_${bytes.byteLength}`;
      if (thumbnails[key]) return;
      renderPdfPageThumbnail(bytes, 1, 180)
        .then((url) => {
          if (!cancelled) {
            setThumbnails((prev) => ({ ...prev, [key]: url }));
          }
        })
        .catch(() => {
          // Ignore thumbnail errors gracefully
        });
    });
    return () => {
      cancelled = true;
    };
  }, [docs]);

  const orderedDocs = orderedIds
    .map((id) => docs.find((d) => d.id === id))
    .filter((d): d is PdfDocItem => Boolean(d));

  const moveItem = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= orderedDocs.length || fromIdx === toIdx) return;
    setOrderedIds((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const handleSortAZ = () => {
    const nextAsc = !sortAsc;
    setSortAsc(nextAsc);
    const sorted = [...orderedDocs].sort((a, b) =>
      nextAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)
    );
    setOrderedIds(sorted.map((d) => d.id));
  };

  const handleMerge = async () => {
    if (orderedDocs.length < 2) {
      onNotify('Add at least two PDF files to merge.', 'warning');
      return;
    }
    setIsMerging(true);
    try {
      const result = await mergePdfDocuments(
        orderedDocs.map((d) => ({
          name: d.name,
          bytes: d.signedBytes ?? d.originalBytes,
        }))
      );
      downloadBlob(
        new Blob([result.bytes.slice()], { type: 'application/pdf' }),
        result.name
      );
      onMergeComplete({ name: result.name, bytes: result.bytes });
      onNotify(
        `Merged ${orderedDocs.length} PDFs (${result.pageCount} total pages).`,
        'success'
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to merge PDFs.',
        'error'
      );
    } finally {
      setIsMerging(false);
    }
  };

  if (docs.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12 text-center">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-red-50 text-[#DC2626] flex items-center justify-center mb-4">
          <Plus className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-semibold text-slate-900">Merge PDFs</h2>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Upload multiple PDF files, drag them into the order you want, and
          combine them into one clean PDF document.
        </p>
        <button
          type="button"
          onClick={onUploadClick}
          className="mt-6 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-6 text-sm font-semibold text-white hover:bg-[#B91C1C] cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          Select PDF Files to Merge
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-[#EEF0F4]">
      {/* Left stage: draggable PDF thumbnail cards + floating Add/Sort controls */}
      <div className="flex-1 min-h-0 overflow-y-auto relative p-4 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 flex flex-wrap gap-3 sm:gap-4 justify-center sm:justify-start pb-6">
            {orderedDocs.map((doc, idx) => {
              const bytes = doc.signedBytes ?? doc.originalBytes;
              const thumbKey = `${doc.id}_${doc.pageCount}_${bytes.byteLength}`;
              const isOver = dragOverIndex === idx && dragIndex !== idx;

              return (
                <div
                  key={doc.id}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverIndex(idx);
                  }}
                  onDragLeave={() => {
                    if (dragOverIndex === idx) setDragOverIndex(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIndex !== null && dragIndex !== idx) {
                      moveItem(dragIndex, idx);
                    }
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  className={`group relative w-[144px] sm:w-[164px] rounded-xl bg-white border p-2.5 shadow-sm transition cursor-grab active:cursor-grabbing flex flex-col ${
                    isOver
                      ? 'border-[#DC2626] ring-2 ring-red-200 scale-[1.02]'
                      : 'border-slate-200 hover:shadow-md'
                  }`}
                >
                  {/* Order number & remove */}
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
                      #{idx + 1} · {doc.pageCount}p
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveDoc(doc.id);
                      }}
                      className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      aria-label={`Remove ${doc.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Thumbnail */}
                  <div className="w-full aspect-[3/4] bg-slate-50 border border-slate-100 rounded overflow-hidden flex items-center justify-center">
                    {thumbnails[thumbKey] ? (
                      <img
                        src={thumbnails[thumbKey]}
                        alt={doc.name}
                        className="w-full h-full object-contain pointer-events-none"
                        draggable={false}
                      />
                    ) : (
                      <span className="text-[11px] text-slate-400">PDF</span>
                    )}
                  </div>

                  {/* Filename */}
                  <div className="mt-2 text-[11px] font-medium text-slate-800 truncate text-center">
                    {doc.name}
                  </div>

                  {/* Touch-friendly reorder arrows for mobile/tablets */}
                  <div className="mt-1.5 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => moveItem(idx, idx - 1)}
                      disabled={idx === 0}
                      className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      aria-label="Move earlier"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveItem(idx, idx + 1)}
                      disabled={idx === orderedDocs.length - 1}
                      className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      aria-label="Move later"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right floating action buttons matching image#2 */}
          <div className="sticky top-2 flex flex-col items-center gap-2.5 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={onUploadClick}
                title="Add more PDF files"
                aria-label="Add more PDF files"
                className="w-11 h-11 rounded-full bg-[#DC2626] hover:bg-[#B91C1C] text-white shadow-md flex items-center justify-center cursor-pointer transition"
              >
                <Plus className="w-5 h-5" />
              </button>
              <span className="absolute -top-1.5 -left-1.5 min-w-[20px] h-5 px-1 rounded-full bg-slate-900 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {orderedDocs.length}
              </span>
            </div>

            <button
              type="button"
              onClick={handleSortAZ}
              title={sortAsc ? 'Sort Z to A' : 'Sort A to Z'}
              aria-label="Sort files alphabetically"
              className="w-10 h-10 rounded-full bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 shadow-sm flex items-center justify-center cursor-pointer transition"
            >
              {sortAsc ? (
                <ArrowDownAZ className="w-4 h-4" />
              ) : (
                <ArrowUpZA className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Right Merge Sidebar */}
      <aside className="w-full lg:w-[340px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col">
        <div className="px-5 py-3.5 border-b border-slate-200 text-center shrink-0">
          <h2 className="text-lg font-bold text-slate-900">Merge PDF</h2>
        </div>

        <div className="p-4 sm:p-5 flex-1">
          <div className="rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-3 flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed">
            <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
            <span>
              To change the order of your PDFs, drag and drop the files as you
              want (or use the arrow buttons on mobile).
            </span>
          </div>

          <div className="mt-4 text-xs text-slate-500 tabular-nums">
            {orderedDocs.length}{' '}
            {orderedDocs.length === 1 ? 'file' : 'files'} queued ·{' '}
            {orderedDocs.reduce((sum, d) => sum + d.pageCount, 0)} total pages
          </div>
        </div>

        <div className="p-4 border-t border-slate-100 bg-white shrink-0">
          <button
            type="button"
            onClick={handleMerge}
            disabled={isMerging || orderedDocs.length < 2}
            className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-sm shadow-sm disabled:opacity-50 active:scale-[0.99] transition cursor-pointer"
          >
            <span>{isMerging ? 'Merging PDFs...' : 'Merge PDF'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </aside>
    </div>
  );
};
