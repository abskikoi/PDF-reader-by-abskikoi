import React, { useEffect, useState } from 'react';
import { Delete, Lock, ShieldAlert, X } from 'lucide-react';

export type PinModalMode = 'setup' | 'unlock' | 'disable' | 'confirm-clear';

interface PinLockModalProps {
  open: boolean;
  mode: PinModalMode;
  errorText?: string;
  lockoutSeconds?: number;
  onClose: () => void;
  onSubmitPin: (pin: string) => void | Promise<void>;
  onConfirmClear?: () => void;
}

export const PinLockModal: React.FC<PinLockModalProps> = ({
  open,
  mode,
  errorText,
  lockoutSeconds = 0,
  onClose,
  onSubmitPin,
  onConfirmClear,
}) => {
  const [step, setStep] = useState<'enter' | 'confirm'>('enter');
  const [pin, setPin] = useState('');
  const [firstPin, setFirstPin] = useState('');
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (!open) return;
    setStep('enter');
    setPin('');
    setFirstPin('');
    setLocalError('');
  }, [open, mode]);

  if (!open) return null;

  const isLockedOut = lockoutSeconds > 0;
  const activeError = localError || errorText || '';

  const title =
    mode === 'confirm-clear'
      ? 'Clear all saved data?'
      : mode === 'setup'
      ? step === 'enter'
        ? 'Set a security PIN'
        : 'Confirm your PIN'
      : mode === 'disable'
      ? 'Enter PIN to turn off lock'
      : 'Unlock Saved Signatures';

  const subtitle =
    mode === 'confirm-clear'
      ? 'This permanently removes all saved signatures and your PIN lock from this device.'
      : mode === 'setup'
      ? step === 'enter'
        ? 'Choose 4 to 6 digits to encrypt your saved signatures on this device.'
        : 'Re-enter the same PIN to activate encryption.'
      : mode === 'disable'
      ? 'Your saved signatures will remain on this device without a PIN lock.'
      : 'Enter your PIN to decrypt and access your saved signatures.';

  const appendDigit = (digit: string) => {
    if (isLockedOut) return;
    setLocalError('');
    setPin((prev) => (prev.length < 6 ? prev + digit : prev));
  };

  const handleBackspace = () => {
    if (isLockedOut) return;
    setLocalError('');
    setPin((prev) => prev.slice(0, -1));
  };

  const handleSubmit = async () => {
    if (isLockedOut) return;
    if (pin.length < 4) {
      setLocalError('Enter at least 4 digits.');
      return;
    }

    if (mode === 'setup' && step === 'enter') {
      setFirstPin(pin);
      setPin('');
      setStep('confirm');
      return;
    }

    if (mode === 'setup' && step === 'confirm') {
      if (pin !== firstPin) {
        setLocalError('PINs do not match. Try again.');
        setPin('');
        setFirstPin('');
        setStep('enter');
        return;
      }
    }

    const entered = pin;
    setPin('');
    await onSubmitPin(entered);
  };

  if (mode === 'confirm-clear') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white p-6 shadow-2xl animate-sheet-up safe-bottom"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-11 h-11 rounded-2xl bg-red-50 text-[#DC2626] flex items-center justify-center mb-3">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
            {subtitle}
          </p>
          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[44px] rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onConfirmClear?.();
                onClose();
              }}
              className="flex-1 min-h-[44px] rounded-xl bg-[#DC2626] text-sm font-semibold text-white hover:bg-[#B91C1C] cursor-pointer"
            >
              Clear Data
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full sm:max-w-xs rounded-t-3xl sm:rounded-2xl bg-white p-5 shadow-2xl animate-sheet-up safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-900 flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <p className="mt-1 text-xs text-slate-500 leading-relaxed">{subtitle}</p>

        {/* PIN dot indicators */}
        <div className="mt-5 mb-2 flex items-center justify-center gap-3 min-h-[28px]">
          {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
            <span
              key={i}
              className={`w-3.5 h-3.5 rounded-full border transition-all ${
                i < pin.length
                  ? 'bg-[#DC2626] border-[#DC2626] scale-110'
                  : 'bg-slate-50 border-slate-300'
              }`}
            />
          ))}
        </div>

        {/* Error / lockout notice */}
        <div className="min-h-[20px] text-center mb-3">
          {isLockedOut ? (
            <p className="text-xs font-medium text-amber-700 tabular-nums">
              Too many attempts. Try again in {lockoutSeconds}s.
            </p>
          ) : activeError ? (
            <p className="text-xs font-medium text-red-600" role="alert">
              {activeError}
            </p>
          ) : null}
        </div>

        {/* Touch-friendly numeric keypad */}
        <div className="grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={isLockedOut}
              onClick={() => appendDigit(digit)}
              className="min-h-[50px] rounded-xl bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-lg font-semibold text-slate-900 tabular-nums disabled:opacity-40 cursor-pointer transition-colors"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            disabled={isLockedOut || pin.length === 0}
            onClick={handleBackspace}
            className="min-h-[50px] rounded-xl bg-slate-50 hover:bg-slate-200 text-slate-700 inline-flex items-center justify-center disabled:opacity-35 cursor-pointer"
            aria-label="Delete digit"
          >
            <Delete className="w-5 h-5" />
          </button>
          <button
            type="button"
            disabled={isLockedOut}
            onClick={() => appendDigit('0')}
            className="min-h-[50px] rounded-xl bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-lg font-semibold text-slate-900 tabular-nums disabled:opacity-40 cursor-pointer transition-colors"
          >
            0
          </button>
          <button
            type="button"
            disabled={isLockedOut || pin.length < 4}
            onClick={() => void handleSubmit()}
            className="min-h-[50px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer transition-colors"
          >
            {mode === 'setup' && step === 'enter' ? 'Next' : 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
};
