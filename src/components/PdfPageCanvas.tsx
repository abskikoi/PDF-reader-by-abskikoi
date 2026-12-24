import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api';
import { Move, PenLine, Pencil } from 'lucide-react';
import { SignatureField } from '../types';

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  displayWidth: number;
  fields: SignatureField[];
  isSigned: boolean;
  adjustMode: boolean;
  placeMode: boolean;
  onFieldClick: (field: SignatureField) => void;
  onFieldUpdate: (fieldId: string, patch: Partial<SignatureField>) => void;
  onPlaceAt: (pageIndex: number, centerX: number, underlineY: number, pageWidth: number, pageHeight: number) => void;
}

export const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pageNumber,
  displayWidth,
  fields,
  isSigned,
  adjustMode,
  placeMode,
  onFieldClick,
  onFieldUpdate,
  onPlaceAt,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pageWrapperRef = useRef<HTMLDivElement | null>(null);
  const [pageDims, setPageDims] = useState<{ width: number; height: number } | null>(
    null
  );
  const [dragState, setDragState] = useState<{
    fieldId: string;
    mode: 'move' | 'resize';
    startClientX: number;
    startClientY: number;
    origCenterX: number;
    origUnderlineY: number;
    origWidth: number;
    origTopAnchorY: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let renderTask: RenderTask | null = null;

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1.0 });
        setPageDims({ width: baseViewport.width, height: baseViewport.height });

        const cssScale = displayWidth / baseViewport.width;
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        canvas.width = Math.round(renderViewport.width);
        canvas.height = Math.round(renderViewport.height);
        canvas.style.width = `${Math.round(displayWidth)}px`;
        canvas.style.height = `${Math.round(baseViewport.height * cssScale)}px`;

        renderTask = page.render({
          canvas,
          viewport: renderViewport,
        });
        await renderTask.promise;
      } catch {
        // Ignore cancelled render task errors
      }
    };

    renderPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        renderTask.cancel();
      }
    };
  }, [pdfDoc, pageNumber, displayWidth]);

  const scale = pageDims ? displayWidth / pageDims.width : 1;
  const pageHeightCss = pageDims ? pageDims.height * scale : 0;

  const handlePageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!placeMode || !pageDims || !pageWrapperRef.current) return;
    const rect = pageWrapperRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    const pdfX = Math.max(
      95,
      Math.min(pageDims.width - 95, clickX / scale)
    );
    const pdfY = Math.max(
      24,
      Math.min(pageDims.height - 80, (rect.height - clickY) / scale)
    );
    onPlaceAt(pageNumber - 1, pdfX, pdfY, pageDims.width, pageDims.height);
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState || !pageDims) return;
    e.preventDefault();
    const dxPdf = (e.clientX - dragState.startClientX) / scale;
    const dyPdf = -(e.clientY - dragState.startClientY) / scale;

    if (dragState.mode === 'move') {
      const nextCenterX = Math.max(
        dragState.origWidth / 2 + 8,
        Math.min(pageDims.width - dragState.origWidth / 2 - 8, dragState.origCenterX + dxPdf)
      );
      const nextUnderlineY = Math.max(
        18,
        Math.min(pageDims.height - 70, dragState.origUnderlineY + dyPdf)
      );
      const deltaY = nextUnderlineY - dragState.origUnderlineY;
      onFieldUpdate(dragState.fieldId, {
        centerX: nextCenterX,
        underlineY: nextUnderlineY,
        topAnchorY: Math.min(
          pageDims.height - 16,
          dragState.origTopAnchorY + deltaY
        ),
      });
    } else {
      const nextWidth = Math.max(
        96,
        Math.min(pageDims.width - 48, dragState.origWidth + dxPdf * 2)
      );
      onFieldUpdate(dragState.fieldId, { underlineWidth: nextWidth });
    }
  };

  const handleDragPointerUp = () => {
    setDragState(null);
  };

  return (
    <div
      ref={pageWrapperRef}
      onClick={handlePageClick}
      onPointerMove={dragState ? handleDragPointerMove : undefined}
      onPointerUp={dragState ? handleDragPointerUp : undefined}
      onPointerCancel={dragState ? handleDragPointerUp : undefined}
      className={`relative mx-auto bg-white shadow-[0_2px_12px_rgba(15,23,42,0.08)] ring-1 ring-slate-200/80 select-none ${
        placeMode ? 'cursor-crosshair ring-2 ring-[#1E40AF]' : ''
      }`}
      style={{
        width: `${Math.round(displayWidth)}px`,
        minHeight: pageHeightCss ? `${Math.round(pageHeightCss)}px` : '420px',
      }}
    >
      <canvas ref={canvasRef} className="block" />

      {placeMode && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 bg-[#1E40AF] text-white text-xs font-medium px-3 py-1.5 rounded-lg shadow-md whitespace-nowrap">
          Tap on the underline to place Name &amp; Signature
        </div>
      )}

      {/* Interactive buttons & hit targets anchored directly above each detected underline */}
      {pageDims &&
        !placeMode &&
        fields.map((field) => {
          const widthCss = field.underlineWidth * scale;
          const leftCss = (field.centerX - field.underlineWidth / 2) * scale;
          const underlineBottomCss = field.underlineY * scale;
          const topAnchorBottomCss = field.topAnchorY * scale;
          const boxHeightCss = Math.max(
            topAnchorBottomCss - underlineBottomCss,
            46 * scale
          );

          if (adjustMode) {
            return (
              <div
                key={field.id}
                style={{
                  left: `${leftCss}px`,
                  bottom: `${underlineBottomCss}px`,
                  width: `${widthCss}px`,
                  height: `${boxHeightCss}px`,
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.currentTarget as HTMLDivElement).setPointerCapture(
                    e.pointerId
                  );
                  setDragState({
                    fieldId: field.id,
                    mode: 'move',
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origCenterX: field.centerX,
                    origUnderlineY: field.underlineY,
                    origWidth: field.underlineWidth,
                    origTopAnchorY: field.topAnchorY,
                  });
                }}
                className="absolute border-2 border-dashed border-[#1E40AF] bg-blue-500/10 rounded-md cursor-move flex items-center justify-center touch-none"
              >
                <div className="inline-flex items-center gap-1 bg-[#1E40AF] text-white text-[11px] font-medium px-2 py-1 rounded shadow-sm pointer-events-none whitespace-nowrap">
                  <Move className="w-3 h-3" />
                  Drag to align
                </div>

                {/* Underline bottom guide */}
                <div className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#1E40AF]" />

                {/* Resize underline width handle */}
                <button
                  type="button"
                  title="Drag to resize underline width"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    (e.currentTarget as HTMLButtonElement).setPointerCapture(
                      e.pointerId
                    );
                    setDragState({
                      fieldId: field.id,
                      mode: 'resize',
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origCenterX: field.centerX,
                      origUnderlineY: field.underlineY,
                      origWidth: field.underlineWidth,
                      origTopAnchorY: field.topAnchorY,
                    });
                  }}
                  className="absolute -right-2.5 bottom-[-7px] w-5 h-5 rounded-full bg-[#1E40AF] border-2 border-white shadow cursor-ew-resize"
                  aria-label="Resize underline width"
                />
              </div>
            );
          }

          if (isSigned) {
            return (
              <button
                key={field.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFieldClick(field);
                }}
                title="Tap to edit name or signature"
                style={{
                  left: `${leftCss}px`,
                  bottom: `${underlineBottomCss}px`,
                  width: `${widthCss}px`,
                  height: `${Math.max(boxHeightCss, 44)}px`,
                }}
                className="group absolute rounded-md border border-transparent hover:border-[#1E40AF]/60 hover:bg-blue-50/20 focus-visible:border-[#1E40AF] focus-visible:outline-none transition-colors cursor-pointer"
                aria-label="Edit End User Name and Signature"
              >
                <span className="absolute -top-3 right-0 inline-flex items-center gap-1 rounded-md bg-slate-900/90 px-2 py-0.5 text-[10px] font-medium text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-visible:opacity-100 transition-opacity shadow-sm whitespace-nowrap">
                  <Pencil className="w-2.5 h-2.5" />
                  Edit
                </span>
              </button>
            );
          }

          return (
            <div
              key={field.id}
              style={{
                left: `${leftCss}px`,
                bottom: `${underlineBottomCss}px`,
                width: `${widthCss}px`,
                height: `${Math.max(boxHeightCss, 44)}px`,
              }}
              className="absolute flex items-start justify-center pointer-events-none"
            >
              {/* Soft guide area showing the centered zone between Acknowledged By and underline */}
              <div className="pointer-events-none absolute inset-0 rounded-t-md border border-dashed border-[#DC2626]/55 bg-red-500/[0.04]" />

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFieldClick(field);
                }}
                className="pointer-events-auto relative -translate-y-1/2 mt-1 min-h-[30px] max-w-[100%] inline-flex items-center justify-center gap-1 rounded-md bg-[#DC2626] px-2.5 py-1 text-[11px] font-semibold text-white shadow-md hover:bg-[#B91C1C] active:scale-[0.98] transition cursor-pointer whitespace-nowrap"
                aria-label="Add Name and Signature"
              >
                <PenLine className="w-3 h-3 shrink-0" />
                <span className="truncate">Name &amp; Signature</span>
              </button>
            </div>
          );
        })}
    </div>
  );
};
