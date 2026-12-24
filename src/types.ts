export type SignatureInkColor = '#111827' | '#1D4ED8';

export interface SignatureField {
  id: string;
  /** 0-based page index */
  pageIndex: number;
  /** Width of the PDF page in PDF points */
  pageWidth: number;
  /** Height of the PDF page in PDF points */
  pageHeight: number;
  /** Horizontal center of the signature underline (PDF points from left) */
  centerX: number;
  /** Y coordinate of the underline (PDF points from bottom) */
  underlineY: number;
  /** Width of the underline in PDF points */
  underlineWidth: number;
  /** Y coordinate of the "Acknowledged By:" baseline above the field (PDF points from bottom) */
  topAnchorY: number;
  /** Matched label text below the underline */
  labelText: string;
  /** Matched header text above the signature space (if found) */
  acknowledgedText?: string;
  /** Whether this slot was auto-detected or placed manually */
  source: 'auto' | 'manual';
  /** Match confidence rank (lower is better) */
  matchPriority: number;
}

export interface AppliedSignature {
  name: string;
  signatureDataUrl: string;
  inkColor: SignatureInkColor;
  appliedAt: number;
  includeAuditStamp?: boolean;
  auditId?: string;
}

export type PdfDocStatus =
  | 'scanning'
  | 'ready'
  | 'needs_placement'
  | 'signed'
  | 'error';

export interface PdfDocItem {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  originalBytes: Uint8Array;
  signedBytes?: Uint8Array;
  fields: SignatureField[];
  activeFieldIndex: number;
  signature?: AppliedSignature;
  status: PdfDocStatus;
  errorMessage?: string;
}

export interface SavedSignatureProfile {
  id: string;
  label: string;
  name: string;
  signatureDataUrl: string;
  inkColor: SignatureInkColor;
  isDefault: boolean;
  createdAt: number;
}

export type AppTab = 'viewer' | 'batch' | 'split' | 'merge' | 'saved';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}
