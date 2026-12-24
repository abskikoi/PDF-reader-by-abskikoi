import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  Layers,
  PenTool,
  Undo2,
  X,
} from 'lucide-react';
import {
  AppliedSignature,
  SavedSignatureProfile,
  SignatureInkColor,
} from '../types';
import { SignaturePreviewBlock } from './SignaturePreviewBlock';

interface Point {
  x: number;
  y: number;
}

interface Stroke {
  points: Point[];
  color: SignatureInkColor;
  width: number;
}

interface SignatureSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  initialName?: string;
  initialSignatureDataUrl?: string;
  initialInkColor?: SignatureInkColor;
  acknowledgedText?: string;
  labelText?: string;
  savedProfiles: SavedSignatureProfile[];
  /** Number of open PDFs available for batch signing */
  openPdfCount: number;
  /** Whether the user is creating a saved profile directly (hides apply-to-PDF buttons) */
  saveOnlyMode?: boolean;
  defaultBatchMode?: boolean;
  onApplySingle?: (
    signature: AppliedSignature,
    saveForFuture: boolean
  ) => void;
  onApplyAll?: (signature: AppliedSignature, saveForFuture: boolean) => void;
  onSaveProfileOnly?: (signature: AppliedSignature) => void;
}

/**
 * Crops excess transparent padding around the drawn signature so it centers
 * cleanly between "Acknowledged By:" and the printed name.
 */
function exportCroppedSignaturePng(
  strokes: Stroke[],
  fallbackDataUrl: string,
  canvasWidth: number,
  canvasHeight: number
): string {
  if (strokes.length === 0) return fallbackDataUrl;

  const off = document.createElement('canvas');
  const scale = 3;
  off.width = Math.max(1, Math.round(canvasWidth * scale));
  off.height = Math.max(1, Math.round(canvasHeight * scale));
  const ctx = off.getContext('2d');
  if (!ctx) return fallbackDataUrl;

  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.width;

    if (stroke.points.length === 1) {
      const p = stroke.points[0];
      ctx.beginPath();
      ctx.arc(p.x, p.y, stroke.width / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length - 1; i++) {
      const midX = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
      const midY = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
      ctx.quadraticCurveTo(
        stroke.points[i].x,
        stroke.points[i].y,
        midX,
        midY
      );
    }
    const last = stroke.points[stroke.points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }

  // Find non-transparent bounding box
  const imgData = ctx.getImageData(0, 0, off.width, off.height);
  const { data, width, height } = imgData;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return '';

  const pad = 12;
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
  const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

  const cropped = document.createElement('canvas');
  cropped.width = sw;
  cropped.height = sh;
  const cCtx = cropped.getContext('2d');
  if (!cCtx) return off.toDataURL('image/png');
  cCtx.drawImage(off, sx, sy, sw, sh, 0, 0, sw, sh);
  return cropped.toDataURL('image/png');
}

export const SignatureSheet: React.FC<SignatureSheetProps> = ({
  open,
  onClose,
  title = "End User's Name & Signature",
  subtitle = 'Type your full name and sign below. Everything centers cleanly above the underline.',
  initialName = '',
  initialSignatureDataUrl = '',
  initialInkColor = '#111827',
  acknowledgedText = 'Acknowledged By:',
  labelText = "End User's Name & Signature",
  savedProfiles,
  openPdfCount,
  saveOnlyMode = false,
  defaultBatchMode = false,
  onApplySingle,
  onApplyAll,
  onSaveProfileOnly,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDrawingRef = useRef(false);
  const currentStrokeRef = useRef<Stroke | null>(null);

  const [name, setName] = useState(initialName);
  const [inkColor, setInkColor] = useState<SignatureInkColor>(initialInkColor);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [loadedDataUrl, setLoadedDataUrl] = useState(initialSignatureDataUrl);
  const [previewDataUrl, setPreviewDataUrl] = useState(initialSignatureDataUrl);
  const [saveForFuture, setSaveForFuture] = useState(
    saveOnlyMode || savedProfiles.length === 0
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [includeAuditStamp, setIncludeAuditStamp] = useState(true);
  const [canvasSize, setCanvasSize] = useState({ width: 420, height: 156 });

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setInkColor(initialInkColor);
    setStrokes([]);
    setLoadedDataUrl(initialSignatureDataUrl);
    setPreviewDataUrl(initialSignatureDataUrl);
    setSaveForFuture(saveOnlyMode || savedProfiles.length === 0);
    setErrorMsg('');
  }, [
    open,
    initialName,
    initialSignatureDataUrl,
    initialInkColor,
    saveOnlyMode,
    savedProfiles.length,
  ]);

  const redrawCanvas = useCallback(
    (strokeList: Stroke[], bgDataUrl: string) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const rect = canvas.getBoundingClientRect();
      const width = rect.width || canvasSize.width;
      const height = rect.height || canvasSize.height;

      if (
        canvas.width !== Math.round(width * dpr) ||
        canvas.height !== Math.round(height * dpr)
      ) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const paintStrokes = () => {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const stroke of strokeList) {
          if (stroke.points.length === 0) continue;
          ctx.strokeStyle = stroke.color;
          ctx.fillStyle = stroke.color;
          ctx.lineWidth = stroke.width;

          if (stroke.points.length === 1) {
            const p = stroke.points[0];
            ctx.beginPath();
            ctx.arc(p.x, p.y, stroke.width / 2, 0, Math.PI * 2);
            ctx.fill();
            continue;
          }

          ctx.beginPath();
          ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
          for (let i = 1; i < stroke.points.length - 1; i++) {
            const midX = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
            const midY = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
            ctx.quadraticCurveTo(
              stroke.points[i].x,
              stroke.points[i].y,
              midX,
              midY
            );
          }
          const last = stroke.points[stroke.points.length - 1];
          ctx.lineTo(last.x, last.y);
          ctx.stroke();
        }
      };

      if (strokeList.length === 0 && bgDataUrl) {
        const img = new Image();
        img.onload = () => {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, width, height);
          const scale = Math.min(
            (width * 0.78) / Math.max(img.width, 1),
            (height * 0.76) / Math.max(img.height, 1)
          );
          const dw = img.width * scale;
          const dh = img.height * scale;
          ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
        };
        img.src = bgDataUrl;
      } else {
        paintStrokes();
      }
    },
    [canvasSize.width, canvasSize.height]
  );

  useEffect(() => {
    if (!open) return;
    const measure = () => {
      if (containerRef.current) {
        const w = Math.max(240, containerRef.current.clientWidth);
        setCanvasSize({ width: w, height: 152 });
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    redrawCanvas(strokes, loadedDataUrl);
  }, [open, strokes, loadedDataUrl, canvasSize, redrawCanvas]);

  const getPointerPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(rect.width, e.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, e.clientY - rect.top)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    setErrorMsg('');
    // If user starts drawing over a previously loaded saved signature, start fresh ink
    if (strokes.length === 0 && loadedDataUrl) {
      setLoadedDataUrl('');
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getPointerPoint(e);
    const newStroke: Stroke = {
      points: [pt],
      color: inkColor,
      width: e.pointerType === 'pen' ? 2.1 : 2.6,
    };
    currentStrokeRef.current = newStroke;
    isDrawingRef.current = true;
    const nextStrokes = [...strokes, newStroke];
    setStrokes(nextStrokes);
    redrawCanvas(nextStrokes, '');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !currentStrokeRef.current) return;
    e.preventDefault();
    const pt = getPointerPoint(e);
    const last =
      currentStrokeRef.current.points[
        currentStrokeRef.current.points.length - 1
      ];
    if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 1.2) return;
    currentStrokeRef.current.points.push(pt);
    const nextList = [...strokes];
    nextList[nextList.length - 1] = {
      ...currentStrokeRef.current,
      points: [...currentStrokeRef.current.points],
    };
    redrawCanvas(nextList, '');
  };

  const finishStroke = () => {
    if (!isDrawingRef.current || !currentStrokeRef.current) return;
    isDrawingRef.current = false;
    const finalStroke = currentStrokeRef.current;
    currentStrokeRef.current = null;
    setStrokes((prev) => {
      const updated = [...prev.slice(0, -1), finalStroke];
      const png = exportCroppedSignaturePng(
        updated,
        '',
        canvasSize.width,
        canvasSize.height
      );
      setPreviewDataUrl(png);
      return updated;
    });
  };

  const handleUndo = () => {
    if (strokes.length === 0) return;
    const next = strokes.slice(0, -1);
    setStrokes(next);
    if (next.length === 0) {
      setPreviewDataUrl(loadedDataUrl);
    } else {
      const png = exportCroppedSignaturePng(
        next,
        '',
        canvasSize.width,
        canvasSize.height
      );
      setPreviewDataUrl(png);
    }
  };

  const handleClear = () => {
    setStrokes([]);
    setLoadedDataUrl('');
    setPreviewDataUrl('');
    redrawCanvas([], '');
  };

  const handleSelectSavedProfile = (profile: SavedSignatureProfile) => {
    setErrorMsg('');
    setName(profile.name);
    setInkColor(profile.inkColor);
    setStrokes([]);
    setLoadedDataUrl(profile.signatureDataUrl);
    setPreviewDataUrl(profile.signatureDataUrl);
  };

  const buildPayload = (): AppliedSignature | null => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('Please enter the end user name.');
      return null;
    }

    const finalPng =
      strokes.length > 0
        ? exportCroppedSignaturePng(
            strokes,
            loadedDataUrl,
            canvasSize.width,
            canvasSize.height
          )
        : loadedDataUrl;

    if (!finalPng) {
      setErrorMsg('Please draw a signature before confirming.');
      return null;
    }

    return {
      name: trimmedName,
      signatureDataUrl: finalPng,
      inkColor,
      appliedAt: Date.now(),
      includeAuditStamp,
    };
  };

  if (!open) return null;

  const hasSignature = strokes.length > 0 || Boolean(loadedDataUrl);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sig-sheet-title"
        className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl animate-sheet-up overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 pt-3 sm:pt-5 pb-3 border-b border-slate-100 shrink-0">
          <div className="min-w-0">
            <h2
              id="sig-sheet-title"
              className="text-base font-semibold text-slate-900 truncate"
            >
              {title}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              {subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
            aria-label="Close signature form"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Saved Signatures Quick Picker */}
          {!saveOnlyMode && savedProfiles.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-600">
                  Use saved signature
                </span>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {savedProfiles.length} saved
                </span>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {savedProfiles.map((profile) => {
                  const isActive =
                    profile.name.trim().toLowerCase() ===
                      name.trim().toLowerCase() &&
                    profile.signatureDataUrl === previewDataUrl;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => handleSelectSavedProfile(profile)}
                      className={`shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer min-h-[44px] ${
                        isActive
                          ? 'border-[#DC2626] bg-red-50/70'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <img
                        src={profile.signatureDataUrl}
                        alt=""
                        className="h-6 w-12 object-contain shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate max-w-[130px]">
                          {profile.name}
                        </div>
                        {profile.isDefault && (
                          <div className="text-[10px] text-[#DC2626]">
                            Default
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Full Name Input */}
          <div>
            <label
              htmlFor="end-user-name-input"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              End user full name
            </label>
            <input
              id="end-user-name-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrorMsg('');
              }}
              placeholder="e.g. Maria Clara Santos"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#DC2626] focus:outline-none focus:ring-2 focus:ring-red-100"
              autoComplete="name"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Long names automatically scale down to stay inside the underline.
            </p>
          </div>

          {/* Draw Signature Pad */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-medium text-slate-700">
                Draw signature
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setInkColor('#111827')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer border transition-colors ${
                    inkColor === '#111827'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-current" />
                  Black
                </button>
                <button
                  type="button"
                  onClick={() => setInkColor('#1D4ED8')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer border transition-colors ${
                    inkColor === '#1D4ED8'
                      ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-current" />
                  Blue
                </button>
              </div>
            </div>

            <div
              ref={containerRef}
              className="relative rounded-xl border border-slate-300 bg-[#FAFBFC] overflow-hidden"
            >
              <canvas
                ref={canvasRef}
                className="signature-canvas block w-full h-[152px] cursor-crosshair"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={finishStroke}
                onPointerCancel={finishStroke}
              />

              {/* Subtle baseline guide */}
              <div className="pointer-events-none absolute left-6 right-6 bottom-8 border-b border-dashed border-slate-300" />

              {!hasSignature && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-slate-400">
                  <PenTool className="w-4 h-4" />
                  <span className="text-xs">Sign here with finger or pen</span>
                </div>
              )}

              <div className="flex items-center justify-between px-3 py-1.5 bg-white border-t border-slate-100">
                <span className="text-[11px] text-slate-400">
                  White space trims automatically
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={strokes.length === 0}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none cursor-pointer min-h-[34px]"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={handleClear}
                    disabled={!hasSignature}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none cursor-pointer min-h-[34px]"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    Clear
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Live "Acknowledged By:" Placement Preview */}
          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">
              Preview on document
            </span>
            <SignaturePreviewBlock
              name={name}
              signatureDataUrl={previewDataUrl}
              inkColor={inkColor}
              acknowledgedText={acknowledgedText}
              labelText={labelText}
              underlineWidthPx={236}
            />
          </div>

          {/* Save & verification stamp toggles */}
          {!saveOnlyMode && (
            <div className="space-y-1">
              <label className="flex items-center gap-3 py-1 cursor-pointer select-none min-h-[38px]">
                <input
                  type="checkbox"
                  checked={saveForFuture}
                  onChange={(e) => setSaveForFuture(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-[#DC2626] focus:ring-[#DC2626] accent-[#DC2626]"
                />
                <span className="text-sm text-slate-700">
                  Save Name &amp; Signature for future use
                </span>
              </label>

              <label className="flex items-center gap-3 py-1 cursor-pointer select-none min-h-[38px]">
                <input
                  type="checkbox"
                  checked={includeAuditStamp}
                  onChange={(e) => setIncludeAuditStamp(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-[#DC2626] focus:ring-[#DC2626] accent-[#DC2626]"
                />
                <span className="text-xs text-slate-600">
                  Add verification stamp (date &amp; SHA-256 ID) &amp; flatten form fields
                </span>
              </label>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs font-medium text-red-600" role="alert">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Sticky action footer */}
        <div className="px-5 pt-3 pb-4 pb-safe border-t border-slate-100 bg-white shrink-0 space-y-2">
          {saveOnlyMode ? (
            <button
              type="button"
              onClick={() => {
                const payload = buildPayload();
                if (payload && onSaveProfileOnly) onSaveProfileOnly(payload);
              }}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-semibold text-white hover:bg-[#B91C1C] active:scale-[0.99] transition cursor-pointer"
            >
              <Check className="w-4 h-4" />
              Save Signature Profile
            </button>
          ) : defaultBatchMode && openPdfCount > 1 ? (
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  const payload = buildPayload();
                  if (payload && onApplyAll) onApplyAll(payload, saveForFuture);
                }}
                className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-semibold text-white hover:bg-[#B91C1C] active:scale-[0.99] transition cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-4 h-4" />
                Apply to All {openPdfCount} PDFs
              </button>
              {onApplySingle && (
                <button
                  type="button"
                  onClick={() => {
                    const payload = buildPayload();
                    if (payload) onApplySingle(payload, saveForFuture);
                  }}
                  className="sm:flex-none min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  This PDF only
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  const payload = buildPayload();
                  if (payload && onApplySingle) {
                    onApplySingle(payload, saveForFuture);
                  }
                }}
                className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-semibold text-white hover:bg-[#B91C1C] active:scale-[0.99] transition cursor-pointer whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                Apply Signature
              </button>
              {openPdfCount > 1 && onApplyAll && (
                <button
                  type="button"
                  onClick={() => {
                    const payload = buildPayload();
                    if (payload) onApplyAll(payload, saveForFuture);
                  }}
                  className="sm:flex-none min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#DC2626] bg-red-50 px-4 text-sm font-semibold text-[#DC2626] hover:bg-red-100 cursor-pointer whitespace-nowrap"
                >
                  <Layers className="w-4 h-4" />
                  Apply to All ({openPdfCount})
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
