import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Plus,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import { createPdfFromScannedImages } from '../lib/pdfTools';

type ScanFilter = 'document' | 'enhanced' | 'original';

interface ScannedPage {
  id: string;
  rawDataUrl: string;
  rotation: number; // 0, 90, 180, 270
  filter: ScanFilter;
  processedDataUrl: string;
}

interface DocumentScannerModalProps {
  open: boolean;
  onClose: () => void;
  onAttachPdf: (pdfBytes: Uint8Array, pageCount: number) => void;
}

/**
 * Applies OneDrive-style document enhancement (rotation + whitening/contrast filter)
 * purely client-side on an HTML5 canvas.
 */
async function processScannedImage(
  rawDataUrl: string,
  rotation: number,
  filter: ScanFilter
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1800;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      const scale = Math.min(1, maxDim / Math.max(w, h));
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));

      const rad = (rotation % 360) * (Math.PI / 180);
      const swap = rotation % 180 !== 0;

      const canvas = document.createElement('canvas');
      canvas.width = swap ? h : w;
      canvas.height = swap ? w : h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(rad);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();

      if (filter !== 'original') {
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imageData.data;

        if (filter === 'document') {
          // OneDrive-style crisp B&W document enhancement:
          // brighten paper backgrounds to pure white while keeping dark ink crisp.
          for (let i = 0; i < d.length; i += 4) {
            const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            const contrast = (lum - 138) * 1.9 + 172;
            const out =
              contrast > 218 ? 255 : Math.max(0, Math.min(255, contrast));
            d[i] = out;
            d[i + 1] = out;
            d[i + 2] = out;
          }
        } else if (filter === 'enhanced') {
          // Balanced color enhancement: boost contrast and brighten white paper
          for (let i = 0; i < d.length; i += 4) {
            for (let c = 0; c < 3; c++) {
              const v = d[i + c];
              const boosted = (v - 122) * 1.32 + 148;
              d[i + c] = Math.max(0, Math.min(255, boosted));
            }
          }
        }
        ctx.putImageData(imageData, 0, 0);
      }

      resolve(canvas.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

export const DocumentScannerModal: React.FC<DocumentScannerModalProps> = ({
  open,
  onClose,
  onAttachPdf,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileFallbackRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'camera' | 'review'>('camera');
  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [pages, setPages] = useState<ScannedPage[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isBuilding, setIsBuilding] = useState(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError('');
    setCameraReady(false);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraError(
        'Live camera preview is unavailable in this browser. Use the camera capture button below instead.'
      );
      return;
    }

    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraReady(true);
    } catch {
      setCameraError(
        'Camera permission was denied or unavailable. Allow camera access in your browser/app settings, or use the camera photo button below.'
      );
    }
  }, [stopCamera]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setPages([]);
      setActiveIndex(0);
      setMode('camera');
      setCameraError('');
      return;
    }

    if (mode === 'camera') {
      void startCamera();
    } else {
      stopCamera();
    }

    return () => stopCamera();
  }, [open, mode, startCamera, stopCamera]);

  const addCapturedDataUrl = async (rawDataUrl: string) => {
    const filter: ScanFilter = 'document';
    const processedDataUrl = await processScannedImage(rawDataUrl, 0, filter);
    const page: ScannedPage = {
      id: `scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      rawDataUrl,
      rotation: 0,
      filter,
      processedDataUrl,
    };
    setPages((prev) => {
      const next = [...prev, page];
      setActiveIndex(next.length - 1);
      return next;
    });
    setMode('review');
  };

  const handleCaptureFrame = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const rawDataUrl = canvas.toDataURL('image/jpeg', 0.92);
    await addCapturedDataUrl(rawDataUrl);
  };

  const handleNativeCameraFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void addCapturedDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const updateActivePage = async (patch: {
    rotation?: number;
    filter?: ScanFilter;
  }) => {
    const current = pages[activeIndex];
    if (!current) return;
    const nextRotation = patch.rotation ?? current.rotation;
    const nextFilter = patch.filter ?? current.filter;
    const processedDataUrl = await processScannedImage(
      current.rawDataUrl,
      nextRotation,
      nextFilter
    );
    setPages((prev) =>
      prev.map((p, idx) =>
        idx === activeIndex
          ? {
              ...p,
              rotation: nextRotation,
              filter: nextFilter,
              processedDataUrl,
            }
          : p
      )
    );
  };

  const handleRemoveActivePage = () => {
    setPages((prev) => {
      const next = prev.filter((_, i) => i !== activeIndex);
      if (next.length === 0) {
        setMode('camera');
        setActiveIndex(0);
      } else {
        setActiveIndex(Math.min(activeIndex, next.length - 1));
      }
      return next;
    });
  };

  const handleConfirmAttach = async () => {
    if (pages.length === 0) return;
    setIsBuilding(true);
    try {
      const { bytes, pageCount } = await createPdfFromScannedImages(
        pages.map((p) => p.processedDataUrl)
      );
      stopCamera();
      onAttachPdf(bytes, pageCount);
    } finally {
      setIsBuilding(false);
    }
  };

  if (!open) return null;

  const activePage = pages[activeIndex];

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col safe-top safe-bottom">
      <input
        ref={fileFallbackRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleNativeCameraFile}
      />

      {/* Top scanner bar */}
      <div className="flex items-center justify-between px-4 py-3 bg-black/90 text-white shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full hover:bg-white/10 cursor-pointer"
          aria-label="Close document scanner"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="text-sm font-semibold">
          {mode === 'camera'
            ? 'Scan Document'
            : `Review Scan (${activeIndex + 1}/${pages.length})`}
        </div>

        <div className="min-w-[40px] flex justify-end">
          {pages.length > 0 && mode === 'camera' && (
            <button
              type="button"
              onClick={() => setMode('review')}
              className="text-xs font-semibold text-white bg-[#DC2626] px-3 py-1.5 rounded-lg cursor-pointer"
            >
              Done ({pages.length})
            </button>
          )}
        </div>
      </div>

      {mode === 'camera' ? (
        <div className="flex-1 min-h-0 relative flex flex-col items-center justify-center overflow-hidden bg-black">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="w-full h-full object-cover"
          />

          {/* OneDrive-style framing guide */}
          {cameraReady && !cameraError && (
            <div className="pointer-events-none absolute inset-6 sm:inset-10 border border-white/20 rounded-xl">
              <div className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-[#DC2626] rounded-tl-xl" />
              <div className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-[#DC2626] rounded-tr-xl" />
              <div className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-[#DC2626] rounded-bl-xl" />
              <div className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-[#DC2626] rounded-br-xl" />
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-black/60 text-white text-[11px] font-medium px-3 py-1 rounded-full whitespace-nowrap">
                Align document inside frame
              </div>
            </div>
          )}

          {cameraError && (
            <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center p-6 text-center gap-4">
              <Camera className="w-10 h-10 text-slate-400" />
              <p className="text-sm text-slate-200 max-w-xs leading-relaxed">
                {cameraError}
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="min-h-[44px] px-5 rounded-xl bg-white text-slate-900 text-sm font-semibold cursor-pointer"
                >
                  Allow Camera &amp; Retry
                </button>
                <button
                  type="button"
                  onClick={() => fileFallbackRef.current?.click()}
                  className="min-h-[44px] px-5 rounded-xl bg-[#DC2626] text-white text-sm font-semibold cursor-pointer"
                >
                  Take Photo
                </button>
              </div>
            </div>
          )}

          {/* Shutter bar */}
          {!cameraError && (
            <div className="w-full px-6 py-5 bg-black/90 flex items-center justify-between gap-4 shrink-0">
              <button
                type="button"
                onClick={() => fileFallbackRef.current?.click()}
                className="min-h-[44px] px-3 rounded-xl bg-white/10 text-white text-xs font-medium cursor-pointer"
              >
                Use Camera App
              </button>

              <button
                type="button"
                onClick={() => void handleCaptureFrame()}
                disabled={!cameraReady}
                aria-label="Capture document page"
                className="w-[68px] h-[68px] rounded-full border-4 border-white flex items-center justify-center active:scale-95 transition disabled:opacity-40 cursor-pointer"
              >
                <span className="w-[54px] h-[54px] rounded-full bg-[#DC2626]" />
              </button>

              <div className="min-w-[84px] flex justify-end">
                {pages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMode('review')}
                    className="w-11 h-14 rounded-lg overflow-hidden border-2 border-white relative cursor-pointer"
                  >
                    <img
                      src={pages[pages.length - 1].processedDataUrl}
                      alt="Latest scan"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute -top-1 -right-1 bg-[#DC2626] text-white text-[10px] font-bold px-1 rounded-full">
                      {pages.length}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Review & OneDrive-style Enhancement Mode */
        <div className="flex-1 min-h-0 flex flex-col bg-slate-950">
          <div className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden">
            {activePage && (
              <img
                src={activePage.processedDataUrl}
                alt={`Scanned page ${activeIndex + 1}`}
                className="max-h-full max-w-full object-contain rounded-lg shadow-2xl bg-white"
              />
            )}
          </div>

          {/* Multi-page thumbnail strip */}
          {pages.length > 1 && (
            <div className="flex items-center justify-center gap-2 px-4 pb-2 overflow-x-auto">
              {pages.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`w-10 h-13 rounded overflow-hidden border-2 shrink-0 cursor-pointer ${
                    idx === activeIndex ? 'border-[#DC2626]' : 'border-white/25'
                  }`}
                >
                  <img
                    src={p.processedDataUrl}
                    alt={`Page ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}

          {/* Filters & controls */}
          <div className="bg-slate-900 px-4 py-3 space-y-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(['document', 'enhanced', 'original'] as ScanFilter[]).map(
                  (f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => void updateActivePage({ filter: f })}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-medium cursor-pointer transition ${
                        activePage?.filter === f
                          ? 'bg-[#DC2626] text-white'
                          : 'bg-white/10 text-slate-200 hover:bg-white/20'
                      }`}
                    >
                      {f === 'document'
                        ? 'Document'
                        : f === 'enhanced'
                        ? 'Enhanced'
                        : 'Original'}
                    </button>
                  )
                )}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    void updateActivePage({
                      rotation: ((activePage?.rotation ?? 0) + 90) % 360,
                    })
                  }
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 cursor-pointer"
                  aria-label="Rotate page"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleRemoveActivePage}
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg bg-white/10 text-red-400 hover:bg-white/20 cursor-pointer"
                  aria-label="Delete page"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMode('camera')}
                className="min-h-[46px] px-4 rounded-xl bg-white/10 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 hover:bg-white/20 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                Add Page
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmAttach()}
                disabled={isBuilding}
                className="flex-1 min-h-[46px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                {isBuilding
                  ? 'Building PDF...'
                  : `Attach PDF (${pages.length} ${pages.length === 1 ? 'page' : 'pages'})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
