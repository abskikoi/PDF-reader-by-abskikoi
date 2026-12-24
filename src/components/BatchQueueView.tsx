import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  Layers,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatFileSize } from '../lib/pdfEngine';
import { PdfDocItem, SavedSignatureProfile } from '../types';

interface BatchQueueViewProps {
  docs: PdfDocItem[];
  defaultSavedProfile?: SavedSignatureProfile;
  isBatchProcessing: boolean;
  onUploadClick: () => void;
  onLoadSamples: () => void;
  onSelectDoc: (docId: string) => void;
  onRemoveDoc: (docId: string) => void;
  onSaveDoc: (doc: PdfDocItem) => void;
  onShareDoc: (doc: PdfDocItem) => void;
  onOpenBatchSignSheet: () => void;
  onQuickBatchApplyDefault: () => void;
  onDownloadAllZip: () => void;
  onShareAll: () => void;
}

export const BatchQueueView: React.FC<BatchQueueViewProps> = ({
  docs,
  defaultSavedProfile,
  isBatchProcessing,
  onUploadClick,
  onLoadSamples,
  onSelectDoc,
  onRemoveDoc,
  onSaveDoc,
  onShareDoc,
  onOpenBatchSignSheet,
  onQuickBatchApplyDefault,
  onDownloadAllZip,
  onShareAll,
}) => {
  const signedCount = docs.filter((d) => d.status === 'signed').length;
  const readyCount = docs.filter(
    (d) => d.fields.length > 0 && d.status !== 'signed'
  ).length;
  const needsManualCount = docs.filter((d) => d.fields.length === 0).length;

  if (docs.length === 0) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 text-center">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-blue-50 text-[#1E40AF] flex items-center justify-center mb-4">
          <Layers className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-semibold text-slate-900">
          Batch sign multiple PDFs at once
        </h2>
        <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
          Upload several PDFs together. We automatically locate each &ldquo;End
          User&rsquo;s Name &amp; Signature&rdquo; line and apply your signature
          to every document simultaneously.
        </p>
        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={onUploadClick}
            className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#1E40AF] px-5 text-sm font-semibold text-white hover:bg-[#1D3A9A] cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Upload Multiple PDFs
          </button>
          <button
            type="button"
            onClick={onLoadSamples}
            className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Load 3 Sample Forms
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
      {/* Header & Summary */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Batch Signing Queue
          </h1>
          <p className="mt-1 text-sm text-slate-500 tabular-nums">
            {docs.length} open
            <span className="mx-1.5" aria-hidden="true">·</span>
            {signedCount} signed
            <span className="mx-1.5" aria-hidden="true">·</span>
            {readyCount} ready
            {needsManualCount > 0 && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className="text-amber-700">
                  {needsManualCount} needs placement
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onUploadClick}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Add PDFs
          </button>
          <button
            type="button"
            onClick={onOpenBatchSignSheet}
            disabled={isBatchProcessing}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-[#1E40AF] px-4 text-sm font-semibold text-white hover:bg-[#1D3A9A] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Layers className="w-4 h-4" />
            {isBatchProcessing
              ? 'Signing PDFs...'
              : `Sign All Open PDFs (${docs.length})`}
          </button>
        </div>
      </div>

      {/* One-tap apply saved default signature bar */}
      {defaultSavedProfile && readyCount > 0 && (
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="h-12 w-24 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center p-1.5 shrink-0">
              <img
                src={defaultSavedProfile.signatureDataUrl}
                alt="Saved default signature"
                className="max-h-full max-w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="text-xs text-slate-500">Default saved signature</div>
              <div className="text-sm font-semibold text-slate-900 truncate">
                {defaultSavedProfile.name}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onQuickBatchApplyDefault}
            disabled={isBatchProcessing}
            className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            Apply to All {docs.filter((d) => d.fields.length > 0).length}{' '}
            Matched PDFs
          </button>
        </div>
      )}

      {/* Open documents list */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden divide-y divide-slate-100">
        {docs.map((doc) => {
          const isSigned = doc.status === 'signed';
          const needsManual = doc.fields.length === 0;
          return (
            <div
              key={doc.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/70 transition-colors"
            >
              <button
                type="button"
                onClick={() => onSelectDoc(doc.id)}
                className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    isSigned
                      ? 'bg-emerald-50 text-emerald-700'
                      : needsManual
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-blue-50 text-[#1E40AF]'
                  }`}
                >
                  {isSigned ? (
                    <CheckCircle2 className="w-5 h-5" />
                  ) : needsManual ? (
                    <AlertCircle className="w-5 h-5" />
                  ) : (
                    <FileText className="w-5 h-5" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-slate-900 truncate">
                    {doc.name}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 tabular-nums flex flex-wrap items-center gap-x-1.5">
                    <span>
                      {doc.pageCount} {doc.pageCount === 1 ? 'page' : 'pages'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatFileSize(doc.size)}</span>
                    <span aria-hidden="true">·</span>
                    {isSigned ? (
                      <span className="text-emerald-700 font-medium">
                        Signed as {doc.signature?.name}
                      </span>
                    ) : needsManual ? (
                      <span className="text-amber-700 font-medium">
                        Tap to place signature line
                      </span>
                    ) : (
                      <span className="text-[#1E40AF]">
                        Found on page {doc.fields[0].pageIndex + 1}
                      </span>
                    )}
                  </div>
                </div>
              </button>

              <div className="flex items-center justify-end gap-1 shrink-0 pl-13 sm:pl-0">
                <button
                  type="button"
                  onClick={() => onSelectDoc(doc.id)}
                  className="min-h-[38px] px-3 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                >
                  Open
                </button>
                <button
                  type="button"
                  onClick={() => onSaveDoc(doc)}
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 cursor-pointer"
                  aria-label={`Save ${doc.name}`}
                >
                  <Download className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onShareDoc(doc)}
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#1E40AF] hover:bg-blue-50 cursor-pointer"
                  aria-label={`Share ${doc.name}`}
                >
                  <Share2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveDoc(doc.id)}
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                  aria-label={`Remove ${doc.name}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Export signed batch controls */}
      {signedCount > 0 && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onDownloadAllZip}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Download All Signed (.ZIP)
          </button>
          <button
            type="button"
            onClick={onShareAll}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#1E40AF] px-4 text-sm font-semibold text-white hover:bg-[#1D3A9A] cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            Share Signed Files ({signedCount})
          </button>
        </div>
      )}
    </div>
  );
};
