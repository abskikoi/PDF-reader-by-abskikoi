import { SavedSignatureProfile } from '../types';
import {
  decryptJsonWithKey,
  EncryptedVaultBlob,
  encryptJsonWithKey,
  PinMeta,
} from './security';

const PLAIN_STORAGE_KEY = 'signflow_saved_signatures_v1';
const PIN_META_KEY = 'pdf_editor_pin_meta_v1';
const ENCRYPTED_VAULT_KEY = 'pdf_editor_sig_vault_enc_v1';

function isValidProfileArray(parsed: unknown): parsed is SavedSignatureProfile[] {
  return (
    Array.isArray(parsed) &&
    parsed.every(
      (item) =>
        typeof item?.id === 'string' &&
        typeof item?.name === 'string' &&
        typeof item?.signatureDataUrl === 'string'
    )
  );
}

export function loadPinMeta(): PinMeta | null {
  try {
    const raw = window.localStorage.getItem(PIN_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PinMeta>;
    if (
      typeof parsed?.saltB64 === 'string' &&
      typeof parsed?.verifierB64 === 'string'
    ) {
      return {
        saltB64: parsed.saltB64,
        verifierB64: parsed.verifierB64,
        iterations:
          typeof parsed.iterations === 'number' ? parsed.iterations : 100_000,
        failedAttempts:
          typeof parsed.failedAttempts === 'number' ? parsed.failedAttempts : 0,
        lockedUntil:
          typeof parsed.lockedUntil === 'number' ? parsed.lockedUntil : 0,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function savePinMeta(meta: PinMeta): void {
  try {
    window.localStorage.setItem(PIN_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

export function hasPinLockEnabled(): boolean {
  return loadPinMeta() !== null;
}

export function loadSavedSignatures(): SavedSignatureProfile[] {
  // When PIN lock is enabled, plaintext storage is empty/removed; caller unlocks encrypted vault
  if (hasPinLockEnabled()) return [];
  try {
    const raw = window.localStorage.getItem(PLAIN_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!isValidProfileArray(parsed)) return [];
    return parsed;
  } catch {
    return [];
  }
}

export async function loadEncryptedSignatures(
  key: CryptoKey
): Promise<SavedSignatureProfile[]> {
  try {
    const raw = window.localStorage.getItem(ENCRYPTED_VAULT_KEY);
    if (!raw) return [];
    const blob = JSON.parse(raw) as EncryptedVaultBlob;
    if (typeof blob?.ivB64 !== 'string' || typeof blob?.ciphertextB64 !== 'string') {
      return [];
    }
    const decrypted = await decryptJsonWithKey<unknown>(blob, key);
    return isValidProfileArray(decrypted) ? decrypted : [];
  } catch {
    return [];
  }
}

export async function persistSavedSignatures(
  profiles: SavedSignatureProfile[],
  vaultKey: CryptoKey | null = null
): Promise<void> {
  try {
    if (vaultKey) {
      const encrypted = await encryptJsonWithKey(profiles, vaultKey);
      window.localStorage.setItem(ENCRYPTED_VAULT_KEY, JSON.stringify(encrypted));
      // Always ensure plaintext copy is removed whenever encryption is active
      window.localStorage.removeItem(PLAIN_STORAGE_KEY);
    } else if (!hasPinLockEnabled()) {
      window.localStorage.setItem(PLAIN_STORAGE_KEY, JSON.stringify(profiles));
    }
  } catch {
    // Ignore storage quota errors silently
  }
}

export async function enableEncryptedVault(
  profiles: SavedSignatureProfile[],
  meta: PinMeta,
  key: CryptoKey
): Promise<void> {
  savePinMeta(meta);
  const encrypted = await encryptJsonWithKey(profiles, key);
  window.localStorage.setItem(ENCRYPTED_VAULT_KEY, JSON.stringify(encrypted));
  window.localStorage.removeItem(PLAIN_STORAGE_KEY);
}

export function disableEncryptedVault(profiles: SavedSignatureProfile[]): void {
  window.localStorage.removeItem(PIN_META_KEY);
  window.localStorage.removeItem(ENCRYPTED_VAULT_KEY);
  window.localStorage.setItem(PLAIN_STORAGE_KEY, JSON.stringify(profiles));
}

export function clearAllSavedData(): void {
  try {
    window.localStorage.removeItem(PLAIN_STORAGE_KEY);
    window.localStorage.removeItem(PIN_META_KEY);
    window.localStorage.removeItem(ENCRYPTED_VAULT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function upsertSavedSignature(
  existing: SavedSignatureProfile[],
  entry: Omit<SavedSignatureProfile, 'id' | 'createdAt' | 'isDefault'> & {
    id?: string;
    makeDefault?: boolean;
  },
  vaultKey: CryptoKey | null = null
): SavedSignatureProfile[] {
  const now = Date.now();
  const normalizedName = entry.name.trim();
  const targetId = entry.id ?? `sig_${now}_${Math.random().toString(36).slice(2, 7)}`;

  const existingIndex = existing.findIndex(
    (item) =>
      (entry.id && item.id === entry.id) ||
      (item.name.trim().toLowerCase() === normalizedName.toLowerCase() &&
        item.signatureDataUrl === entry.signatureDataUrl)
  );

  let next: SavedSignatureProfile[];
  if (existingIndex >= 0) {
    next = existing.map((item, idx) =>
      idx === existingIndex
        ? {
            ...item,
            label: entry.label || normalizedName,
            name: normalizedName,
            signatureDataUrl: entry.signatureDataUrl,
            inkColor: entry.inkColor,
            isDefault: entry.makeDefault ? true : item.isDefault,
          }
        : entry.makeDefault
        ? { ...item, isDefault: false }
        : item
    );
  } else {
    const shouldBeDefault = entry.makeDefault || existing.length === 0;
    const created: SavedSignatureProfile = {
      id: targetId,
      label: entry.label || normalizedName,
      name: normalizedName,
      signatureDataUrl: entry.signatureDataUrl,
      inkColor: entry.inkColor,
      isDefault: shouldBeDefault,
      createdAt: now,
    };
    next = [
      created,
      ...existing.map((item) =>
        shouldBeDefault ? { ...item, isDefault: false } : item
      ),
    ];
  }

  void persistSavedSignatures(next, vaultKey);
  return next;
}

export function setDefaultSignatureProfile(
  existing: SavedSignatureProfile[],
  id: string,
  vaultKey: CryptoKey | null = null
): SavedSignatureProfile[] {
  const next = existing.map((item) => ({
    ...item,
    isDefault: item.id === id,
  }));
  void persistSavedSignatures(next, vaultKey);
  return next;
}

export function deleteSignatureProfile(
  existing: SavedSignatureProfile[],
  id: string,
  vaultKey: CryptoKey | null = null
): SavedSignatureProfile[] {
  const filtered = existing.filter((item) => item.id !== id);
  if (filtered.length > 0 && !filtered.some((item) => item.isDefault)) {
    filtered[0] = { ...filtered[0], isDefault: true };
  }
  void persistSavedSignatures(filtered, vaultKey);
  return filtered;
}
