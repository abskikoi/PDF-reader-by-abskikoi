import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkCheck,
  CheckCircle2,
  Combine,
  Download,
  FileText,
  Layers,
  Scissors,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BatchQueueView } from './components/BatchQueueView';
import { DocumentScannerModal } from './components/DocumentScannerModal';
import { MergePdfView } from './components/MergePdfView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PdfViewerPane } from './components/PdfViewerPane';
import { PinLockModal, PinModalMode } from './components/PinLockModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SavedSignaturesView } from './components/SavedSignaturesView';
import { SignaturePreviewBlock } from './components/SignaturePreviewBlock';
import { SignatureSheet } from './components/SignatureSheet';
import { SplitPdfView } from './components/SplitPdfView';
import {
  applySignatureToPdf,
  downloadBatchAsZip,
  downloadBlob,
  generateSamplePdfFiles,
  getSignedFileName,
  scanPdfForSignatureFields,
  shareMultiplePdfs,
  sharePdfBytes,
} from './lib/pdfEngine';
import { appendPdfAttachment, GeneratedPdfOutput } from './lib/pdfTools';
import {
  createPinLock,
  MAX_UPLOAD_BATCH_COUNT,
  PinMeta,
  sanitizeFileName,
  validatePdfBytes,
  verifyPinUnlock,
} from './lib/security';
import {
  clearAllSavedData,
  deleteSignatureProfile,
  disableEncryptedVault,
  enableEncryptedVault,
  loadEncryptedSignatures,
  loadPinMeta,
  loadSavedSignatures,
  savePinMeta,
  setDefaultSignatureProfile,
  upsertSavedSignature,
} from './lib/storage';
import {
  AppTab,
  AppliedSignature,
  PdfDocItem,
  SavedSignatureProfile,
  SignatureField,
  ToastMessage,
} from './types';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

const APP_LOGO_URL = '/assets/aistudio/pdf_cffb1117.png';

const PREVIEW_SAMPLE_SIG_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 68" fill="none"><path d="M18 46C34 18 44 12 46 38C48 60 66 16 78 34C88 48 96 22 108 32C116 40 124 44 134 36C142 30 148 38 158 34C172 28 192 24 222 28" stroke="#111827" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M36 52C82 44 146 39 208 41" stroke="#111827" stroke-width="2" stroke-linecap="round"/></svg>`
)}`;

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('viewer');
  const [docs, setDocs] = useState<PdfDocItem[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [savedProfiles, setSavedProfiles] = useState<SavedSignatureProfile[]>(
    () => loadSavedSignatures()
  );

  // Encrypted signature vault & PIN lock state (key stays strictly in JS memory)
  const [pinMeta, setPinMeta] = useState<PinMeta | null>(() => loadPinMeta());
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinModalMode, setPinModalMode] = useState<PinModalMode>('unlock');
  const [pinError, setPinError] = useState('');
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  const pinEnabled = pinMeta !== null;
  const isVaultLocked = pinEnabled && vaultKey === null;

  const [isDragging, setIsDragging] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);

  // Signature Sheet state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetMode, setSheetMode] = useState<'single' | 'batch' | 'save-only'>(
    'single'
  );
  const [sheetTargetField, setSheetTargetField] = useState<
    SignatureField | undefined
  >(undefined);

  // Document Scanner state (mobile/tablet only)
  const [scannerDocId, setScannerDocId] = useState<string | null>(null);

  // Toast queue
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Auto-lock encrypted vault whenever the app/tab goes to background
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden && pinMeta) {
        setVaultKey(null);
        setSavedProfiles([]);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [pinMeta]);

  // Live countdown ticker when PIN attempts trigger cooldown lockout
  useEffect(() => {
    if (!pinMeta || pinMeta.lockedUntil <= Date.now()) {
      setLockoutSeconds(0);
      return;
    }
    const update = () => {
      const rem = Math.max(0, Math.ceil((pinMeta.lockedUntil - Date.now()) / 1000));
      setLockoutSeconds(rem);
    };
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [pinMeta]);

  const pushToast = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      const id = makeId('toast');
      setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

  const defaultSavedProfile =
    savedProfiles.find((p) => p.isDefault) ?? savedProfiles[0];
  const activeDoc =
    docs.find((d) => d.id === activeDocId) ?? docs[0] ?? null;

  const triggerUpload = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const ingestPdfEntries = useCallback(
    async (
      entries: Array<{ name: string; bytes: Uint8Array }>,
      targetTab?: AppTab
    ) => {
      if (entries.length === 0) return;
      setIsLoadingFiles(true);

      const newItems: PdfDocItem[] = [];
      let detectedCount = 0;

      for (const entry of entries) {
        const id = makeId('doc');
        try {
          const { pageCount, fields } = await scanPdfForSignatureFields(
            entry.bytes
          );
          if (fields.length > 0) detectedCount++;
          newItems.push({
            id,
            name: entry.name,
            size: entry.bytes.byteLength,
            pageCount,
            originalBytes: entry.bytes.slice(),
            fields,
            activeFieldIndex: 0,
            status: fields.length > 0 ? 'ready' : 'needs_placement',
          });
        } catch {
          newItems.push({
            id,
            name: entry.name,
            size: entry.bytes.byteLength,
            pageCount: 1,
            originalBytes: entry.bytes.slice(),
            fields: [],
            activeFieldIndex: 0,
            status: 'error',
            errorMessage: 'Unable to parse PDF file.',
          });
        }
      }

      setDocs((prev) => [...prev, ...newItems]);
      setActiveDocId((current) => current ?? newItems[0].id);

      if (targetTab) {
        setActiveTab(targetTab);
        setActiveDocId(newItems[0].id);
      } else if (activeTab === 'split' || activeTab === 'merge') {
        // Keep the user inside Split or Merge when adding files from those tabs
        setActiveDocId((curr) => curr ?? newItems[0].id);
      } else if (newItems.length > 1) {
        setActiveTab('batch');
        pushToast(
          `Loaded ${newItems.length} PDFs (${detectedCount} signature lines located).`,
          'success'
        );
      } else {
        setActiveTab('viewer');
        setActiveDocId(newItems[0].id);
        const fCount = newItems[0].fields.length;
        pushToast(
          fCount > 0
            ? `Located ${fCount} signature ${fCount === 1 ? 'line' : 'lines'}.`
            : 'No selectable signature label found — tap Place Line.',
          fCount > 0 ? 'success' : 'warning'
        );
      }

      setIsLoadingFiles(false);
    },
    [activeTab, pushToast]
  );

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const rawFiles = Array.from(fileList).filter(
      (f) =>
        f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (rawFiles.length === 0) {
      pushToast('Please select one or more PDF files.', 'warning');
      return;
    }

    const files = rawFiles.slice(0, MAX_UPLOAD_BATCH_COUNT);
    if (rawFiles.length > MAX_UPLOAD_BATCH_COUNT) {
      pushToast(
        `Limited to ${MAX_UPLOAD_BATCH_COUNT} PDFs per upload for stability.`,
        'warning'
      );
    }

    const entries: Array<{ name: string; bytes: Uint8Array }> = [];
    for (const file of files) {
      const safeName = sanitizeFileName(file.name, 'document.pdf');
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const check = validatePdfBytes(bytes, safeName);
      if (!check.ok) {
        pushToast(check.reason || `Skipped invalid file "${safeName}".`, 'warning');
        continue;
      }
      entries.push({ name: safeName, bytes });
    }
    if (entries.length > 0) {
      await ingestPdfEntries(entries);
    }
  };

  const handleLoadSampleForms = async () => {
    setIsLoadingFiles(true);
    try {
      const samples = await generateSamplePdfFiles();
      await ingestPdfEntries(samples);
    } catch {
      pushToast('Could not generate sample PDF forms.', 'error');
      setIsLoadingFiles(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    await handleFilesSelected(e.dataTransfer.files);
  };

  const handleOpenSignSheet = (field?: SignatureField) => {
    if (!activeDoc) return;
    setSheetTargetField(
      field ?? activeDoc.fields[activeDoc.activeFieldIndex] ?? activeDoc.fields[0]
    );
    setSheetMode('single');
    setSheetOpen(true);
  };

  const handleOpenBatchSignSheet = () => {
    if (docs.length === 0) return;
    const sampleField =
      activeDoc?.fields[0] ?? docs.find((d) => d.fields.length > 0)?.fields[0];
    setSheetTargetField(sampleField);
    setSheetMode('batch');
    setSheetOpen(true);
  };

  const maybePersistProfile = (
    signature: AppliedSignature,
    saveForFuture: boolean
  ) => {
    if (!saveForFuture) return;
    if (isVaultLocked) {
      pushToast('Unlock Saved Signatures with your PIN to save new profiles.', 'warning');
      return;
    }
    setSavedProfiles((prev) =>
      upsertSavedSignature(
        prev,
        {
          label: signature.name,
          name: signature.name,
          signatureDataUrl: signature.signatureDataUrl,
          inkColor: signature.inkColor,
        },
        vaultKey
      )
    );
  };

  const handleApplySingle = async (
    signature: AppliedSignature,
    saveForFuture: boolean
  ) => {
    if (!activeDoc) return;
    setSheetOpen(false);
    maybePersistProfile(signature, saveForFuture);

    const targetFields =
      activeDoc.fields.length > 0
        ? activeDoc.fields
        : sheetTargetField
        ? [sheetTargetField]
        : [];

    if (targetFields.length === 0) {
      pushToast('Tap "Place Line" on the PDF first to set where to sign.', 'warning');
      return;
    }

    try {
      const signedBytes = await applySignatureToPdf(
        activeDoc.originalBytes,
        targetFields,
        signature
      );
      setDocs((prev) =>
        prev.map((d) =>
          d.id === activeDoc.id
            ? {
                ...d,
                fields: targetFields,
                signedBytes,
                signature,
                status: 'signed',
              }
            : d
        )
      );
      pushToast(`Signed "${activeDoc.name}".`, 'success');
    } catch {
      pushToast('Failed to apply signature to this PDF.', 'error');
    }
  };

  const handleApplyAll = async (
    signature: AppliedSignature,
    saveForFuture: boolean
  ) => {
    if (docs.length === 0) return;
    setSheetOpen(false);
    setIsBatchProcessing(true);
    maybePersistProfile(signature, saveForFuture);

    let signedCount = 0;
    let skippedCount = 0;

    try {
      const updated = await Promise.all(
        docs.map(async (doc) => {
          if (doc.fields.length === 0) {
            skippedCount++;
            return doc;
          }
          try {
            const signedBytes = await applySignatureToPdf(
              doc.originalBytes,
              doc.fields,
              signature
            );
            signedCount++;
            return {
              ...doc,
              signedBytes,
              signature,
              status: 'signed' as const,
            };
          } catch {
            skippedCount++;
            return doc;
          }
        })
      );

      setDocs(updated);

      if (skippedCount > 0) {
        pushToast(
          `Signed ${signedCount} PDFs. ${skippedCount} need manual placement.`,
          'warning'
        );
      } else {
        pushToast(`Signed all ${signedCount} PDFs simultaneously.`, 'success');
      }
    } finally {
      setIsBatchProcessing(false);
    }
  };

  const handleSaveProfileOnly = (signature: AppliedSignature) => {
    if (isVaultLocked) {
      pushToast('Unlock Saved Signatures first.', 'warning');
      return;
    }
    setSavedProfiles((prev) =>
      upsertSavedSignature(
        prev,
        {
          label: signature.name,
          name: signature.name,
          signatureDataUrl: signature.signatureDataUrl,
          inkColor: signature.inkColor,
        },
        vaultKey
      )
    );
    setSheetOpen(false);
    pushToast(`Saved signature for ${signature.name}.`, 'success');
  };

  const handlePinModalSubmit = async (pin: string) => {
    setPinError('');

    if (pinModalMode === 'setup') {
      try {
        const { meta, key } = await createPinLock(pin);
        await enableEncryptedVault(savedProfiles, meta, key);
        setPinMeta(meta);
        setVaultKey(key);
        setPinModalOpen(false);
        pushToast('PIN lock enabled. Saved signatures are now encrypted.', 'success');
      } catch (err) {
        setPinError(err instanceof Error ? err.message : 'Could not enable PIN lock.');
      }
      return;
    }

    if (!pinMeta) return;
    const res = await verifyPinUnlock(pin, pinMeta);
    savePinMeta(res.updatedMeta);
    setPinMeta(res.updatedMeta);

    if (!res.ok || !res.key) {
      setPinError(
        res.lockoutSecondsRemaining
          ? `Too many attempts. Wait ${res.lockoutSecondsRemaining}s.`
          : 'Incorrect PIN. Please try again.'
      );
      return;
    }

    const decrypted = await loadEncryptedSignatures(res.key);
    if (pinModalMode === 'disable') {
      disableEncryptedVault(decrypted);
      setPinMeta(null);
      setVaultKey(null);
      setSavedProfiles(decrypted);
      setPinModalOpen(false);
      pushToast('PIN lock removed.', 'info');
      return;
    }

    setVaultKey(res.key);
    setSavedProfiles(decrypted);
    setPinModalOpen(false);
    pushToast('Saved signatures unlocked.', 'success');
  };

  const handleLockVaultNow = () => {
    if (!pinEnabled) return;
    setVaultKey(null);
    setSavedProfiles([]);
    pushToast('Saved signatures locked.', 'info');
  };

  const handleClearAllSavedData = () => {
    clearAllSavedData();
    setPinMeta(null);
    setVaultKey(null);
    setSavedProfiles([]);
    setPinError('');
    pushToast('Cleared all saved signatures and PIN lock.', 'info');
  };

  const handleRescanDoc = async (docId: string) => {
    const target = docs.find((d) => d.id === docId);
    if (!target) return;
    try {
      const { fields } = await scanPdfForSignatureFields(target.originalBytes);
      let nextSignedBytes = target.signedBytes;
      if (target.signature && fields.length > 0) {
        nextSignedBytes = await applySignatureToPdf(
          target.originalBytes,
          fields,
          target.signature
        );
      }
      setDocs((prev) =>
        prev.map((d) =>
          d.id === docId
            ? {
                ...d,
                fields,
                activeFieldIndex: 0,
                signedBytes: target.signature ? nextSignedBytes : undefined,
                status:
                  target.signature && fields.length > 0
                    ? 'signed'
                    : fields.length > 0
                    ? 'ready'
                    : 'needs_placement',
              }
            : d
        )
      );
      pushToast(
        fields.length > 0
          ? `Re-located ${fields.length} signature ${fields.length === 1 ? 'line' : 'lines'}.`
          : 'No selectable signature label found — use Place Line.',
        fields.length > 0 ? 'success' : 'warning'
      );
    } catch {
      pushToast('Failed to scan document.', 'error');
    }
  };

  const handleUpdateField = useCallback(
    (docId: string, fieldId: string, patch: Partial<SignatureField>) => {
      setDocs((prev) =>
        prev.map((d) => {
          if (d.id !== docId) return d;
          const nextFields = d.fields.map((f) =>
            f.id === fieldId ? { ...f, ...patch } : f
          );
          if (d.signature) {
            applySignatureToPdf(d.originalBytes, nextFields, d.signature).then(
              (rebuilt) => {
                setDocs((latest) =>
                  latest.map((item) =>
                    item.id === docId ? { ...item, signedBytes: rebuilt } : item
                  )
                );
              }
            );
          }
          return { ...d, fields: nextFields };
        })
      );
    },
    []
  );

  const handlePlaceManualField = (
    docId: string,
    pageIndex: number,
    centerX: number,
    underlineY: number,
    pageWidth: number,
    pageHeight: number
  ) => {
    const field: SignatureField = {
      id: makeId('manual'),
      pageIndex,
      pageWidth,
      pageHeight,
      centerX,
      underlineY,
      underlineWidth: Math.min(210, pageWidth - 72),
      topAnchorY: Math.min(underlineY + 66, pageHeight - 20),
      labelText: "End User's Name & Signature",
      acknowledgedText: 'Acknowledged By:',
      source: 'manual',
      matchPriority: 1,
    };

    setDocs((prev) =>
      prev.map((d) =>
        d.id === docId
          ? {
              ...d,
              fields: [field],
              activeFieldIndex: 0,
              status: d.signature ? 'signed' : 'ready',
            }
          : d
      )
    );
    pushToast('Signature line placed. Tap the button to sign.', 'success');
  };

  /**
   * Merges an uploaded PDF attachment or freshly scanned camera PDF directly
   * onto the end of the currently open PDF document.
   */
  const attachBytesToDocument = async (
    docId: string,
    attachmentBytes: Uint8Array,
    label: string
  ) => {
    const target = docs.find((d) => d.id === docId);
    if (!target) return;

    try {
      const baseBytes = target.signedBytes ?? target.originalBytes;
      const { bytes: mergedBytes, pageCount, addedPages } =
        await appendPdfAttachment(baseBytes, attachmentBytes);

      setDocs((prev) =>
        prev.map((d) =>
          d.id === docId
            ? {
                ...d,
                originalBytes: mergedBytes,
                signedBytes: d.signedBytes ? mergedBytes : undefined,
                size: mergedBytes.byteLength,
                pageCount,
              }
            : d
        )
      );

      pushToast(
        `Attached ${label} (+${addedPages} ${addedPages === 1 ? 'page' : 'pages'}).`,
        'success'
      );
    } catch {
      pushToast(`Failed to attach ${label}.`, 'error');
    }
  };

  const handleAttachPdfFile = async (docId: string, file: File) => {
    const safeName = sanitizeFileName(file.name, 'attachment.pdf');
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const check = validatePdfBytes(bytes, safeName);
    if (!check.ok) {
      pushToast(check.reason || 'Invalid PDF attachment.', 'warning');
      return;
    }
    await attachBytesToDocument(docId, bytes, safeName);
  };

  const handleScannerAttach = async (pdfBytes: Uint8Array, pageCount: number) => {
    const targetId = scannerDocId;
    setScannerDocId(null);
    if (!targetId) return;
    await attachBytesToDocument(
      targetId,
      pdfBytes,
      `scanned document (${pageCount}p)`
    );
  };

  const handleSplitOutputs = async (
    outputs: GeneratedPdfOutput[],
    openFirst: boolean
  ) => {
    if (openFirst && outputs.length > 0) {
      await ingestPdfEntries([outputs[0]], 'viewer');
    }
  };

  const handleMergeComplete = async (merged: {
    name: string;
    bytes: Uint8Array;
  }) => {
    await ingestPdfEntries([merged], 'viewer');
  };

  const handleSaveDoc = (doc: PdfDocItem) => {
    const bytes = doc.signedBytes ?? doc.originalBytes;
    const outName = doc.signedBytes ? getSignedFileName(doc.name) : doc.name;
    downloadBlob(new Blob([bytes.slice()], { type: 'application/pdf' }), outName);
    pushToast(`Saved ${outName}.`, 'success');
  };

  const handleShareDoc = async (doc: PdfDocItem) => {
    const bytes = doc.signedBytes ?? doc.originalBytes;
    const outName = doc.signedBytes ? getSignedFileName(doc.name) : doc.name;
    const outcome = await sharePdfBytes(bytes, outName);
    if (outcome === 'downloaded') {
      pushToast(`Downloaded ${outName} (ready to share in any app).`, 'info');
    } else if (outcome === 'shared') {
      pushToast(`Shared ${outName}.`, 'success');
    }
  };

  const handleDownloadAllZip = async () => {
    const signedDocs = docs.filter((d) => d.status === 'signed');
    const target = signedDocs.length > 0 ? signedDocs : docs;
    await downloadBatchAsZip(target);
    pushToast(`Downloaded ${target.length} PDFs as ZIP.`, 'success');
  };

  const handleShareAll = async () => {
    const signedDocs = docs.filter((d) => d.status === 'signed');
    const target = signedDocs.length > 0 ? signedDocs : docs;
    const outcome = await shareMultiplePdfs(target);
    if (outcome === 'zipped') {
      pushToast(`Saved ${target.length} PDFs as ZIP for sharing.`, 'info');
    } else if (outcome === 'shared') {
      pushToast(`Shared ${target.length} PDFs.`, 'success');
    }
  };

  const handleRemoveDoc = (docId: string) => {
    setDocs((prev) => {
      const next = prev.filter((d) => d.id !== docId);
      if (activeDocId === docId) {
        setActiveDocId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const initialNameForSheet =
    sheetMode === 'save-only'
      ? ''
      : activeDoc?.signature?.name ?? defaultSavedProfile?.name ?? '';

  const initialSigForSheet =
    sheetMode === 'save-only'
      ? ''
      : activeDoc?.signature?.signatureDataUrl ??
        defaultSavedProfile?.signatureDataUrl ??
        '';

  const initialInkForSheet =
    sheetMode === 'save-only'
      ? '#111827'
      : activeDoc?.signature?.inkColor ??
        defaultSavedProfile?.inkColor ??
        '#111827';

  const signedCount = docs.filter((d) => d.status === 'signed').length;

  return (
    <div
      className="h-dvh w-full flex flex-col bg-[#F4F6F9] text-slate-900 overflow-hidden"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden multi-file PDF input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={(e) => handleFilesSelected(e.target.files)}
      />

      {/* Top Bar — Safe-area padded for Android notification bar & notch */}
      <header className="bg-white border-b border-slate-200 px-3.5 sm:px-6 pb-2.5 safe-top safe-left safe-right flex items-center justify-between gap-3 sm:gap-6 shrink-0 z-30 min-h-[54px]">
        <button
          type="button"
          onClick={() => setActiveTab('viewer')}
          className="flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <img
            src={APP_LOGO_URL}
            alt="PDF reader/editor logo"
            className="w-8 h-8 sm:w-9 sm:h-9 object-contain shrink-0"
          />
          <span
            className="text-sm sm:text-base font-bold tracking-tight text-slate-900"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            PDF reader/editor
          </span>
        </button>

        {/* Desktop navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-5 text-sm font-medium"
        >
          {(
            [
              { id: 'viewer', label: 'Viewer' },
              {
                id: 'batch',
                label: `Batch${docs.length > 0 ? ` (${docs.length})` : ''}`,
              },
              { id: 'split', label: 'Split' },
              { id: 'merge', label: 'Merge' },
              {
                id: 'saved',
                label: `Saved${savedProfiles.length > 0 ? ` (${savedProfiles.length})` : ''}`,
              },
            ] as Array<{ id: AppTab; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer tabular-nums ${
                activeTab === item.id
                  ? 'border-[#DC2626] text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Right actions */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:block">
            <PWAInstallButton compact />
          </div>
          <button
            type="button"
            onClick={triggerUpload}
            className="min-h-[38px] sm:min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-3 sm:px-3.5 text-xs sm:text-sm font-semibold text-white hover:bg-[#B91C1C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Upload PDF</span>
          </button>
        </div>
      </header>

      {/* Main Content Area — padded cleanly above mobile bottom bar & home indicator */}
      <main className="flex-1 min-h-0 flex overflow-hidden mobile-content-pad safe-left safe-right">
        {activeTab === 'split' ? (
          <SplitPdfView
            docs={docs}
            activeDoc={activeDoc}
            onSelectDoc={(docId) => setActiveDocId(docId)}
            onUploadClick={triggerUpload}
            onOutputsGenerated={handleSplitOutputs}
            onNotify={pushToast}
          />
        ) : activeTab === 'merge' ? (
          <MergePdfView
            docs={docs}
            onUploadClick={triggerUpload}
            onRemoveDoc={handleRemoveDoc}
            onMergeComplete={handleMergeComplete}
            onNotify={pushToast}
          />
        ) : activeTab === 'saved' ? (
          <div className="flex-1 overflow-y-auto">
            <SavedSignaturesView
              profiles={savedProfiles}
              openPdfCount={docs.length}
              pinEnabled={pinEnabled}
              isLocked={isVaultLocked}
              onUnlockClick={() => {
                setPinError('');
                setPinModalMode('unlock');
                setPinModalOpen(true);
              }}
              onLockNow={handleLockVaultNow}
              onSetupPin={() => {
                setPinError('');
                setPinModalMode('setup');
                setPinModalOpen(true);
              }}
              onDisablePin={() => {
                setPinError('');
                setPinModalMode('disable');
                setPinModalOpen(true);
              }}
              onClearAllData={() => {
                setPinError('');
                setPinModalMode('confirm-clear');
                setPinModalOpen(true);
              }}
              onCreateNew={() => {
                setSheetMode('save-only');
                setSheetOpen(true);
              }}
              onSetDefault={(id) => {
                setSavedProfiles((prev) =>
                  setDefaultSignatureProfile(prev, id, vaultKey)
                );
                pushToast('Default signature updated.', 'info');
              }}
              onDelete={(id) => {
                setSavedProfiles((prev) =>
                  deleteSignatureProfile(prev, id, vaultKey)
                );
                pushToast('Saved signature removed.', 'info');
              }}
              onApplyToAllOpen={(profile) => {
                handleApplyAll(
                  {
                    name: profile.name,
                    signatureDataUrl: profile.signatureDataUrl,
                    inkColor: profile.inkColor,
                    appliedAt: Date.now(),
                    includeAuditStamp: true,
                  },
                  false
                );
                setActiveTab('batch');
              }}
            />
          </div>
        ) : activeTab === 'batch' ? (
          <div className="flex-1 overflow-y-auto">
            <BatchQueueView
              docs={docs}
              defaultSavedProfile={defaultSavedProfile}
              isBatchProcessing={isBatchProcessing}
              onUploadClick={triggerUpload}
              onLoadSamples={handleLoadSampleForms}
              onSelectDoc={(docId) => {
                setActiveDocId(docId);
                setActiveTab('viewer');
              }}
              onRemoveDoc={handleRemoveDoc}
              onSaveDoc={handleSaveDoc}
              onShareDoc={handleShareDoc}
              onOpenBatchSignSheet={handleOpenBatchSignSheet}
              onQuickBatchApplyDefault={() => {
                if (!defaultSavedProfile) return;
                handleApplyAll(
                  {
                    name: defaultSavedProfile.name,
                    signatureDataUrl: defaultSavedProfile.signatureDataUrl,
                    inkColor: defaultSavedProfile.inkColor,
                    appliedAt: Date.now(),
                  },
                  false
                );
              }}
              onDownloadAllZip={handleDownloadAllZip}
              onShareAll={handleShareAll}
            />
          </div>
        ) : !activeDoc ? (
          /* Empty Welcome & Multi-PDF Upload Stage */
          <div className="flex-1 overflow-y-auto">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-14">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
                <div className="lg:col-span-7 space-y-5">
                  <div className="flex items-center gap-3">
                    <img
                      src={APP_LOGO_URL}
                      alt="PDF reader/editor"
                      className="w-12 h-12 object-contain"
                    />
                    <span className="text-sm font-semibold text-slate-600">
                      PDF reader/editor
                    </span>
                  </div>

                  <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-[1.15] [text-wrap:balance]">
                    Read, sign, split, merge, and scan PDFs on any device.
                  </h1>
                  <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                    Open one or multiple PDFs at once. Automatically locate{' '}
                    <span className="font-medium text-slate-900">
                      End User&rsquo;s Name &amp; Signature
                    </span>{' '}
                    above the underline, attach extra PDFs or scanned pages, and
                    share signed files directly to any app.
                  </p>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={triggerUpload}
                      disabled={isLoadingFiles}
                      className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-6 text-sm font-semibold text-white hover:bg-[#B91C1C] active:scale-[0.99] transition cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      {isLoadingFiles ? 'Scanning PDFs...' : 'Upload PDF Files'}
                    </button>
                    <button
                      type="button"
                      onClick={handleLoadSampleForms}
                      disabled={isLoadingFiles}
                      className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-medium text-slate-800 hover:bg-slate-50 transition cursor-pointer"
                    >
                      <Layers className="w-4 h-4 text-[#DC2626]" />
                      Try 3 Sample Forms
                    </button>
                  </div>

                  <div className="pt-2 sm:hidden">
                    <PWAInstallButton />
                  </div>

                  <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-slate-600">
                    <div>
                      <div className="font-semibold text-slate-900 mb-0.5">
                        Auto-locate &amp; batch sign
                      </div>
                      Signs one or multiple PDFs simultaneously.
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900 mb-0.5">
                        Split &amp; merge PDFs
                      </div>
                      Extract page ranges or reorder and combine files.
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900 mb-0.5">
                        Scan &amp; attach
                      </div>
                      Attach PDFs or scan paper pages on mobile &amp; tablet.
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
                    <div className="space-y-2">
                      <div className="h-2.5 w-2/3 rounded bg-slate-200" />
                      <div className="h-2 w-full rounded bg-slate-100" />
                      <div className="h-2 w-5/6 rounded bg-slate-100" />
                    </div>

                    <SignaturePreviewBlock
                      name="Alexandra Marie De La Cruz"
                      signatureDataUrl={PREVIEW_SAMPLE_SIG_SVG}
                      inkColor="#111827"
                      underlineWidthPx={260}
                    />

                    <p className="text-xs text-slate-500 text-center">
                      Long names auto-scale to stay neatly inside the underline.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Active PDF Viewer + Desktop Queue Sidebar */
          <div className="flex-1 min-h-0 flex overflow-hidden">
            <aside className="hidden lg:flex w-72 shrink-0 flex-col bg-white border-r border-slate-200">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                  Open PDFs ({docs.length})
                </div>
                <button
                  type="button"
                  onClick={triggerUpload}
                  className="text-xs font-semibold text-[#DC2626] hover:underline cursor-pointer whitespace-nowrap"
                >
                  + Add
                </button>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                {docs.map((item) => {
                  const selected = item.id === activeDoc.id;
                  return (
                    <div
                      key={item.id}
                      className={`group flex items-center gap-2.5 px-4 py-2.5 transition-colors ${
                        selected ? 'bg-red-50/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveDocId(item.id)}
                        className="flex items-start gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="mt-0.5 shrink-0">
                          {item.status === 'signed' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                          ) : item.fields.length === 0 ? (
                            <AlertCircle className="w-4 h-4 text-amber-600" />
                          ) : (
                            <FileText className="w-4 h-4 text-[#DC2626]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-slate-900 truncate">
                            {item.name}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            {item.status === 'signed'
                              ? 'Signed'
                              : item.fields.length > 0
                              ? `Line found · p.${item.fields[0].pageIndex + 1}`
                              : 'Place manually'}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveDoc(item.id)}
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 opacity-0 group-hover:opacity-100 focus:opacity-100 transition cursor-pointer shrink-0"
                        aria-label={`Close ${item.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {(docs.length > 1 || signedCount > 0) && (
                <div className="p-3 border-t border-slate-200 bg-slate-50/70 space-y-2">
                  {docs.length > 1 && (
                    <button
                      type="button"
                      onClick={handleOpenBatchSignSheet}
                      disabled={isBatchProcessing}
                      className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#DC2626] px-3 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50 cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Batch Sign All ({docs.length})
                    </button>
                  )}
                  {signedCount > 0 && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={handleDownloadAllZip}
                        className="min-h-[36px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        ZIP ({signedCount})
                      </button>
                      <button
                        type="button"
                        onClick={handleShareAll}
                        className="min-h-[36px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        Share All
                      </button>
                    </div>
                  )}
                </div>
              )}
            </aside>

            <div className="flex-1 min-w-0 min-h-0">
              <PdfViewerPane
                doc={activeDoc}
                totalOpenCount={docs.length}
                onOpenSignSheet={handleOpenSignSheet}
                onOpenBatchSign={handleOpenBatchSignSheet}
                onSaveDoc={handleSaveDoc}
                onShareDoc={handleShareDoc}
                onRescanDoc={handleRescanDoc}
                onAttachPdfFile={handleAttachPdfFile}
                onOpenDocumentScanner={(docId) => setScannerDocId(docId)}
                onUpdateField={handleUpdateField}
                onPlaceManualField={handlePlaceManualField}
              />
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar — clears Android gesture/home bar via safe-bottom */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 safe-bottom safe-left safe-right grid grid-cols-5"
      >
        {(
          [
            { id: 'viewer', label: 'Viewer', icon: FileText },
            { id: 'batch', label: 'Batch', icon: Layers },
            { id: 'split', label: 'Split', icon: Scissors },
            { id: 'merge', label: 'Merge', icon: Combine },
            { id: 'saved', label: 'Saved', icon: BookmarkCheck },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[54px] pt-1.5 pb-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                active ? 'text-[#DC2626]' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium leading-tight">
                {tab.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Drag & drop overlay */}
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 bg-[#DC2626]/10 backdrop-blur-[2px] flex items-center justify-center p-6">
          <div className="rounded-2xl bg-white border-2 border-dashed border-[#DC2626] px-8 py-6 text-center shadow-xl">
            <Upload className="w-8 h-8 text-[#DC2626] mx-auto mb-2" />
            <div className="text-base font-semibold text-slate-900">
              Drop PDF files to open
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Drop multiple files to sign or merge together
            </div>
          </div>
        </div>
      )}

      {/* Signature Form Sheet */}
      <SignatureSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={
          sheetMode === 'save-only'
            ? 'New Saved Signature'
            : sheetMode === 'batch'
            ? `Batch Sign ${docs.length} PDFs`
            : "End User's Name & Signature"
        }
        subtitle={
          sheetMode === 'save-only'
            ? 'Saved privately on this device for instant reuse.'
            : sheetMode === 'batch'
            ? 'This name and signature will be centered on every open PDF simultaneously.'
            : 'Type your full name and draw your signature. Long names automatically fit inside the underline.'
        }
        initialName={initialNameForSheet}
        initialSignatureDataUrl={initialSigForSheet}
        initialInkColor={initialInkForSheet}
        acknowledgedText={sheetTargetField?.acknowledgedText ?? 'Acknowledged By:'}
        labelText={sheetTargetField?.labelText ?? "End User's Name & Signature"}
        savedProfiles={savedProfiles}
        openPdfCount={docs.length}
        saveOnlyMode={sheetMode === 'save-only'}
        defaultBatchMode={sheetMode === 'batch'}
        onApplySingle={handleApplySingle}
        onApplyAll={handleApplyAll}
        onSaveProfileOnly={handleSaveProfileOnly}
      />

      {/* OneDrive-style Mobile/Tablet Document Scanner */}
      <DocumentScannerModal
        open={scannerDocId !== null}
        onClose={() => setScannerDocId(null)}
        onAttachPdf={(bytes, pageCount) => void handleScannerAttach(bytes, pageCount)}
      />

      {/* PIN Lock & Clear-Data Security Modal */}
      <PinLockModal
        open={pinModalOpen}
        mode={pinModalMode}
        errorText={pinError}
        lockoutSeconds={lockoutSeconds}
        onClose={() => setPinModalOpen(false)}
        onSubmitPin={handlePinModalSubmit}
        onConfirmClear={handleClearAllSavedData}
      />

      {/* Offline status indicator */}
      <OfflineIndicator />

      {/* Toast notifications — positioned cleanly above bottom bar & home indicator */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="toast-offset fixed left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 w-[calc(100%-2rem)] max-w-md pointer-events-none"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto animate-toast-in w-full sm:w-auto flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-xs font-medium shadow-lg ${
                toast.tone === 'success'
                  ? 'bg-slate-900 text-white'
                  : toast.tone === 'warning'
                  ? 'bg-amber-900 text-white'
                  : toast.tone === 'error'
                  ? 'bg-red-700 text-white'
                  : 'bg-slate-800 text-white'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() =>
                  setToasts((prev) => prev.filter((t) => t.id !== toast.id))
                }
                className="text-white/70 hover:text-white cursor-pointer shrink-0"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
