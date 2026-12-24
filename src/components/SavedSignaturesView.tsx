import React from 'react';
import {
  Check,
  Layers,
  Lock,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  Unlock,
} from 'lucide-react';
import { SavedSignatureProfile } from '../types';
import { SignaturePreviewBlock } from './SignaturePreviewBlock';

interface SavedSignaturesViewProps {
  profiles: SavedSignatureProfile[];
  openPdfCount: number;
  pinEnabled: boolean;
  isLocked: boolean;
  onUnlockClick: () => void;
  onLockNow: () => void;
  onSetupPin: () => void;
  onDisablePin: () => void;
  onClearAllData: () => void;
  onCreateNew: () => void;
  onSetDefault: (id: string) => void;
  onDelete: (id: string) => void;
  onApplyToAllOpen: (profile: SavedSignatureProfile) => void;
}

export const SavedSignaturesView: React.FC<SavedSignaturesViewProps> = ({
  profiles,
  openPdfCount,
  pinEnabled,
  isLocked,
  onUnlockClick,
  onLockNow,
  onSetupPin,
  onDisablePin,
  onClearAllData,
  onCreateNew,
  onSetDefault,
  onDelete,
  onApplyToAllOpen,
}) => {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Saved Signatures
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Stored privately on this device for instant reuse and batch signing.
          </p>
        </div>
        {!isLocked && (
          <button
            type="button"
            onClick={onCreateNew}
            className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-semibold text-white hover:bg-[#B91C1C] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Signature
          </button>
        )}
      </div>

      {/* Security & Privacy Controls */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              pinEnabled
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900">
              {pinEnabled
                ? 'Encrypted PIN lock enabled'
                : 'Protect saved signatures with a PIN'}
            </div>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              {pinEnabled
                ? 'Saved signatures are encrypted on this device with AES-256 and require your PIN to unlock.'
                : 'Optional 4–6 digit PIN encrypts your saved signatures inside device storage.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {pinEnabled ? (
            <>
              {isLocked ? (
                <button
                  type="button"
                  onClick={onUnlockClick}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-3.5 text-xs font-semibold text-white hover:bg-[#B91C1C] cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  Unlock
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onLockNow}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Lock Now
                </button>
              )}
              <button
                type="button"
                onClick={onDisablePin}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Remove PIN
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onSetupPin}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Set PIN Lock
            </button>
          )}

          <button
            type="button"
            onClick={onClearAllData}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-red-600 hover:bg-red-50 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Data
          </button>
        </div>
      </div>

      {/* Vault Locked Screen */}
      {isLocked ? (
        <div className="rounded-2xl bg-white border border-slate-200 px-6 py-12 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center mb-3">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-base font-semibold text-slate-900">
            Saved signatures are locked
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 max-w-sm mx-auto">
            Enter your PIN to decrypt and manage your saved signatures on this
            device.
          </p>
          <button
            type="button"
            onClick={onUnlockClick}
            className="mt-5 min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#DC2626] px-5 text-sm font-semibold text-white hover:bg-[#B91C1C] cursor-pointer"
          >
            <Unlock className="w-4 h-4" />
            Unlock with PIN
          </button>
        </div>
      ) : profiles.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 px-6 py-12 text-center">
          <h2 className="text-base font-semibold text-slate-900">
            No saved signatures yet
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 max-w-sm mx-auto">
            Save your name and handwritten signature once to quickly sign single
            or batched PDFs anytime.
          </p>
          <button
            type="button"
            onClick={onCreateNew}
            className="mt-5 min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#DC2626] px-5 text-sm font-semibold text-white hover:bg-[#B91C1C] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create Saved Signature
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {profiles.map((profile) => (
            <div
              key={profile.id}
              className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {profile.name}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {profile.isDefault ? 'Default signature · ' : ''}
                    Saved {new Date(profile.createdAt).toLocaleDateString()}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDelete(profile.id)}
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                  aria-label={`Delete signature for ${profile.name}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <SignaturePreviewBlock
                name={profile.name}
                signatureDataUrl={profile.signatureDataUrl}
                inkColor={profile.inkColor}
                underlineWidthPx={210}
                compact
              />

              <div className="flex items-center gap-2 pt-1">
                {profile.isDefault ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 px-2 py-1.5">
                    <Check className="w-3.5 h-3.5" />
                    Default
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSetDefault(profile.id)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Star className="w-3.5 h-3.5" />
                    Set Default
                  </button>
                )}

                {openPdfCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onApplyToAllOpen(profile)}
                    className="ml-auto min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-3 text-xs font-semibold text-white hover:bg-[#B91C1C] cursor-pointer whitespace-nowrap"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Apply to {openPdfCount}{' '}
                    {openPdfCount === 1 ? 'PDF' : 'PDFs'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
