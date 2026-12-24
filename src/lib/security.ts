/**
 * Client-side security utilities for PDF reader/editor:
 * - File validation (%PDF- magic header, max size, max page count)
 * - Safe filename sanitization for downloads, shares, and ZIP exports
 * - SHA-256 document fingerprinting for tamper-detection audit stamps
 * - Salted PBKDF2-SHA256 PIN verification + AES-GCM-256 local vault encryption
 */

export const MAX_PDF_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_PDF_PAGES = 200;
export const MAX_UPLOAD_BATCH_COUNT = 25;

const PBKDF2_ITERATIONS = 100_000;
const LOCKOUT_MAX_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15_000;

export interface PdfValidationResult {
  ok: boolean;
  reason?: string;
}

/**
 * Verifies non-empty size, max size limit, and authentic "%PDF-" magic header
 * within the first 1024 bytes (per ISO 32000-1 PDF specification).
 */
export function validatePdfBytes(
  bytes: Uint8Array,
  fileName: string
): PdfValidationResult {
  if (!bytes || bytes.byteLength < 8) {
    return {
      ok: false,
      reason: `"${fileName}" is empty or too small to be a valid PDF.`,
    };
  }

  if (bytes.byteLength > MAX_PDF_FILE_SIZE_BYTES) {
    const mb = (MAX_PDF_FILE_SIZE_BYTES / (1024 * 1024)).toFixed(0);
    return {
      ok: false,
      reason: `"${fileName}" exceeds the ${mb} MB safety limit.`,
    };
  }

  // Check for ASCII "%PDF-" header within the first 1024 bytes
  const scanLimit = Math.min(bytes.byteLength - 4, 1024);
  let hasHeader = false;
  for (let i = 0; i <= scanLimit; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      hasHeader = true;
      break;
    }
  }

  if (!hasHeader) {
    return {
      ok: false,
      reason: `"${fileName}" does not appear to be a genuine PDF file.`,
    };
  }

  return { ok: true };
}

/**
 * Strips path traversal segments, control characters, and OS-reserved filename
 * characters while preserving the ".pdf" extension.
 */
export function sanitizeFileName(
  rawName: string,
  fallback = 'document.pdf'
): string {
  const cleaned = rawName
    .replace(/\\/g, '/')
    .split('/')
    .pop()!
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim();

  if (!cleaned) return fallback;

  const hasPdfExt = cleaned.toLowerCase().endsWith('.pdf');
  const base = hasPdfExt ? cleaned.slice(0, -4) : cleaned;
  const safeBase = base.slice(0, 120).replace(/[. ]+$/g, '') || 'document';
  return `${safeBase}.pdf`;
}

/**
 * Computes lowercase SHA-256 hex digest using Web Crypto API.
 */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = window.atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export interface PinMeta {
  saltB64: string;
  verifierB64: string;
  iterations: number;
  failedAttempts: number;
  lockedUntil: number;
}

export interface EncryptedVaultBlob {
  ivB64: string;
  ciphertextB64: string;
}

async function deriveKeyAndVerifier(
  pin: string,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS
): Promise<{ key: CryptoKey; verifierB64: string }> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);

  // Derive 512 bits: first 256 bits for AES-GCM key, last 256 bits for PIN verifier
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltCopy.buffer,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    512
  );

  const raw = new Uint8Array(bits);
  const aesBytes = raw.slice(0, 32);
  const verifierBytes = raw.slice(32, 64);

  const key = await crypto.subtle.importKey(
    'raw',
    aesBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  return { key, verifierB64: bytesToBase64(verifierBytes) };
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function createPinLock(
  pin: string
): Promise<{ meta: PinMeta; key: CryptoKey }> {
  if (!/^\d{4,6}$/.test(pin)) {
    throw new Error('PIN must be 4 to 6 digits.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const { key, verifierB64 } = await deriveKeyAndVerifier(
    pin,
    salt,
    PBKDF2_ITERATIONS
  );
  return {
    key,
    meta: {
      saltB64: bytesToBase64(salt),
      verifierB64,
      iterations: PBKDF2_ITERATIONS,
      failedAttempts: 0,
      lockedUntil: 0,
    },
  };
}

export async function verifyPinUnlock(
  pin: string,
  meta: PinMeta
): Promise<{
  ok: boolean;
  key?: CryptoKey;
  updatedMeta: PinMeta;
  lockoutSecondsRemaining?: number;
}> {
  const now = Date.now();
  if (meta.lockedUntil > now) {
    return {
      ok: false,
      updatedMeta: meta,
      lockoutSecondsRemaining: Math.ceil((meta.lockedUntil - now) / 1000),
    };
  }

  const salt = base64ToBytes(meta.saltB64);
  const { key, verifierB64 } = await deriveKeyAndVerifier(
    pin,
    salt,
    meta.iterations || PBKDF2_ITERATIONS
  );

  if (timingSafeEqualStr(verifierB64, meta.verifierB64)) {
    return {
      ok: true,
      key,
      updatedMeta: { ...meta, failedAttempts: 0, lockedUntil: 0 },
    };
  }

  const nextAttempts = (meta.failedAttempts || 0) + 1;
  const lockedUntil =
    nextAttempts >= LOCKOUT_MAX_ATTEMPTS ? now + LOCKOUT_DURATION_MS : 0;
  return {
    ok: false,
    updatedMeta: {
      ...meta,
      failedAttempts: nextAttempts >= LOCKOUT_MAX_ATTEMPTS ? 0 : nextAttempts,
      lockedUntil,
    },
    lockoutSecondsRemaining: lockedUntil
      ? Math.ceil(LOCKOUT_DURATION_MS / 1000)
      : undefined,
  };
}

export async function encryptJsonWithKey<T>(
  data: T,
  key: CryptoKey
): Promise<EncryptedVaultBlob> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );
  return {
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(cipher)),
  };
}

export async function decryptJsonWithKey<T>(
  blob: EncryptedVaultBlob,
  key: CryptoKey
): Promise<T> {
  const iv = base64ToBytes(blob.ivB64);
  const ciphertext = base64ToBytes(blob.ciphertextB64);
  const ivCopy = new Uint8Array(iv.byteLength);
  ivCopy.set(iv);
  const ctCopy = new Uint8Array(ciphertext.byteLength);
  ctCopy.set(ciphertext);

  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivCopy.buffer },
    key,
    ctCopy.buffer
  );
  const json = new TextDecoder().decode(plainBuffer);
  return JSON.parse(json) as T;
}
