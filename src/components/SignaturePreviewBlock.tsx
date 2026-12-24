import React, { useMemo } from 'react';
import { fitNameFontSizeWithMeasure } from '../lib/pdfEngine';
import { SignatureInkColor } from '../types';

interface SignaturePreviewBlockProps {
  name: string;
  signatureDataUrl: string;
  inkColor: SignatureInkColor;
  labelText?: string;
  acknowledgedText?: string;
  /** Width of the underline inside the preview (px) */
  underlineWidthPx?: number;
  compact?: boolean;
}

let sharedMeasureCanvas: HTMLCanvasElement | null = null;

function measureCssTextWidth(text: string, fontSizePx: number): number {
  if (typeof document === 'undefined') {
    return text.length * fontSizePx * 0.62;
  }
  if (!sharedMeasureCanvas) {
    sharedMeasureCanvas = document.createElement('canvas');
  }
  const ctx = sharedMeasureCanvas.getContext('2d');
  if (!ctx) return text.length * fontSizePx * 0.62;
  ctx.font = `700 ${fontSizePx}px "DM Sans", Helvetica, Arial, sans-serif`;
  return ctx.measureText(text).width;
}

export function computePreviewFittedFontSize(
  displayName: string,
  underlineWidthPx: number,
  maxFontSize = 13.5,
  minFontSize = 6
): number {
  return fitNameFontSizeWithMeasure(
    displayName,
    underlineWidthPx,
    measureCssTextWidth,
    maxFontSize,
    minFontSize
  );
}

export const SignaturePreviewBlock: React.FC<SignaturePreviewBlockProps> = ({
  name,
  signatureDataUrl,
  inkColor,
  labelText = "End User's Name & Signature",
  acknowledgedText = 'Acknowledged By:',
  underlineWidthPx = 240,
  compact = false,
}) => {
  const displayName = name.trim().toUpperCase();

  const fittedFontSize = useMemo(() => {
    const maxSize = compact ? 11.5 : 13.5;
    return computePreviewFittedFontSize(
      displayName || 'END USER NAME',
      underlineWidthPx,
      maxSize,
      6
    );
  }, [displayName, underlineWidthPx, compact]);

  const wasScaled =
    displayName.length > 0 && fittedFontSize < (compact ? 11.4 : 13.4);

  return (
    <div
      className={`rounded-xl bg-white border border-slate-200 ${
        compact ? 'px-4 py-3' : 'px-5 py-4'
      }`}
    >
      <div className="flex flex-col items-start">
        <span
          className={`${
            compact ? 'text-[10px]' : 'text-[11px]'
          } font-semibold text-slate-800 mb-1`}
        >
          {acknowledgedText}
        </span>

        <div
          className="mx-auto flex flex-col items-center justify-end"
          style={{ width: `${underlineWidthPx}px`, maxWidth: '100%' }}
        >
          {/* Centered handwritten signature */}
          <div
            className={`w-full flex items-center justify-center ${
              compact ? 'h-10' : 'h-14'
            }`}
          >
            {signatureDataUrl ? (
              <img
                src={signatureDataUrl}
                alt="Signature preview"
                className="max-h-full max-w-[82%] object-contain select-none"
                draggable={false}
              />
            ) : (
              <span className="text-[11px] text-slate-400">
                Draw signature above
              </span>
            )}
          </div>

          {/* Centered printed name strictly fitted within underline */}
          <div className="w-full flex items-end justify-center min-h-[18px] pb-[2px] overflow-hidden">
            <span
              className="font-bold tracking-tight whitespace-nowrap text-center leading-none"
              style={{
                fontSize: `${fittedFontSize}px`,
                color: displayName ? inkColor : '#94a3b8',
              }}
            >
              {displayName || 'FULL NAME'}
            </span>
          </div>

          {/* Underline */}
          <div className="w-full h-[1.5px] bg-slate-900" />

          {/* Bottom caption */}
          <span
            className={`${
              compact ? 'text-[9.5px]' : 'text-[10.5px]'
            } text-slate-600 mt-1 text-center whitespace-nowrap truncate max-w-full`}
          >
            {labelText}
          </span>
        </div>
      </div>

      {!compact && wasScaled && (
        <p className="mt-2.5 text-[11px] text-slate-500 text-center tabular-nums">
          Auto-fitted to {fittedFontSize.toFixed(1)}px so the full name stays
          within the underline.
        </p>
      )}
    </div>
  );
};
