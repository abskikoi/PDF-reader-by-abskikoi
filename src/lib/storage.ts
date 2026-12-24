import { SavedSignatureProfile } from '../types';

const STORAGE_KEY = 'signflow_saved_signatures_v1';

export function loadSavedSignatures(): SavedSignatureProfile[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedSignatureProfile =>
        typeof item?.id === 'string' &&
        typeof item?.name === 'string' &&
        typeof item?.signatureDataUrl === 'string'
    );
  } catch {
    return [];
  }
}

export function persistSavedSignatures(profiles: SavedSignatureProfile[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function upsertSavedSignature(
  existing: SavedSignatureProfile[],
  entry: Omit<SavedSignatureProfile, 'id' | 'createdAt' | 'isDefault'> & {
    id?: string;
    makeDefault?: boolean;
  }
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

  persistSavedSignatures(next);
  return next;
}

export function setDefaultSignatureProfile(
  existing: SavedSignatureProfile[],
  id: string
): SavedSignatureProfile[] {
  const next = existing.map((item) => ({
    ...item,
    isDefault: item.id === id,
  }));
  persistSavedSignatures(next);
  return next;
}

export function deleteSignatureProfile(
  existing: SavedSignatureProfile[],
  id: string
): SavedSignatureProfile[] {
  const filtered = existing.filter((item) => item.id !== id);
  if (filtered.length > 0 && !filtered.some((item) => item.isDefault)) {
    filtered[0] = { ...filtered[0], isDefault: true };
  }
  persistSavedSignatures(filtered);
  return filtered;
}
