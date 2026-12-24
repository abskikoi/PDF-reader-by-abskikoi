import React from 'react';
import { Check, Layers, Plus, Star, Trash2 } from 'lucide-react';
import { SavedSignatureProfile } from '../types';
import { SignaturePreviewBlock } from './SignaturePreviewBlock';

interface SavedSignaturesViewProps {
  profiles: SavedSignatureProfile[];
  openPdfCount: number;
  onCreateNew: () => void;
  onSetDefault: (id: string) => void;
  onDelete: (id: string) => void;
  onApplyToAllOpen: (profile: SavedSignatureProfile) => void;
}

export const SavedSignaturesView: React.FC<SavedSignaturesViewProps> = ({
  profiles,
  openPdfCount,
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
        <button
          type="button"
          onClick={onCreateNew}
          className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-semibold text-white hover:bg-[#B91C1C] cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          New Signature
        </button>
      </div>

      {profiles.length === 0 ? (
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
