import React, { useEffect, useState } from 'react';
import { AccountInfo, AuthError } from '@azure/msal-browser';
import { AlertCircle, Loader2, LogIn, LogOut, ShieldCheck } from 'lucide-react';
import {
  ENTRA_REDIRECT_URI,
  ensureMsalInitialized,
  isAuthorizedTenantAccount,
  loginRequest,
  msalInstance,
} from '../lib/authConfig';

const APP_LOGO_URL = `${import.meta.env.BASE_URL}assets/aistudio/pdf_cffb1117.png`;

interface AuthGateProps {
  children: (ctx: {
    account: AccountInfo;
    onSignOut: () => void;
  }) => React.ReactNode;
}

function getFriendlyAuthError(err: unknown): string {
  if (err instanceof AuthError) {
    if (err.errorCode === 'user_cancelled') {
      return 'Sign-in was cancelled. Please try again with your corporate Microsoft 365 account.';
    }
    if (err.errorCode === 'interaction_in_progress') {
      return 'A sign-in attempt is already in progress. Please wait a moment and try again.';
    }
    return err.errorMessage || 'Microsoft 365 sign-in failed. Please try again.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Unable to verify your Microsoft 365 session. Please try again.';
}

export function AuthGate({ children }: AuthGateProps) {
  const [status, setStatus] = useState<'loading' | 'unauthenticated' | 'authenticated'>('loading');
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [unauthorizedAccount, setUnauthorizedAccount] = useState<AccountInfo | null>(null);
  const [errorText, setErrorText] = useState('');
  const [isRedirecting, setIsRedirecting] = useState(false);

  useEffect(() => {
    let active = true;

    async function bootstrapAuth() {
      try {
        await ensureMsalInitialized();
        const redirectResult = await msalInstance.handleRedirectPromise({
          navigateToLoginRequestUrl: false,
        });

        if (!active) return;

        const candidate =
          redirectResult?.account ??
          msalInstance.getActiveAccount() ??
          msalInstance.getAllAccounts()[0] ??
          null;

        if (candidate) {
          if (isAuthorizedTenantAccount(candidate)) {
            msalInstance.setActiveAccount(candidate);
            setAccount(candidate);
            setUnauthorizedAccount(null);
            setStatus('authenticated');
            return;
          }

          // Reject accounts belonging to any external tenant
          msalInstance.setActiveAccount(null);
          setUnauthorizedAccount(candidate);
          setErrorText(
            'This account does not belong to your organization. Please sign in with your corporate Microsoft 365 email.'
          );
          setStatus('unauthenticated');
          return;
        }

        setAccount(null);
        setStatus('unauthenticated');
      } catch (err) {
        if (!active) return;
        setErrorText(getFriendlyAuthError(err));
        setStatus('unauthenticated');
      }
    }

    void bootstrapAuth();
    return () => {
      active = false;
    };
  }, []);

  const handleSignIn = async () => {
    setErrorText('');
    setIsRedirecting(true);
    try {
      await ensureMsalInitialized();
      await msalInstance.loginRedirect(loginRequest);
    } catch (err) {
      setIsRedirecting(false);
      setErrorText(getFriendlyAuthError(err));
    }
  };

  const handleSignOut = async (targetAccount?: AccountInfo | null) => {
    const acct = targetAccount ?? account ?? unauthorizedAccount;
    setAccount(null);
    setUnauthorizedAccount(null);
    setErrorText('');
    setIsRedirecting(true);

    try {
      await ensureMsalInitialized();
      msalInstance.setActiveAccount(null);
      if (acct) {
        await msalInstance.logoutRedirect({
          account: acct,
          postLogoutRedirectUri: ENTRA_REDIRECT_URI,
        });
        return;
      }
      await msalInstance.clearCache();
      setIsRedirecting(false);
      setStatus('unauthenticated');
    } catch {
      await msalInstance.clearCache().catch(() => undefined);
      setIsRedirecting(false);
      setStatus('unauthenticated');
    }
  };

  if (status === 'authenticated' && account) {
    return <>{children({ account, onSignOut: () => void handleSignOut(account) })}</>;
  }

  return (
    <div className="min-h-dvh w-full bg-[#F4F6F9] text-slate-900 flex flex-col items-center justify-center p-4 safe-top safe-bottom safe-left safe-right">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <img
            src={APP_LOGO_URL}
            alt="PDF reader/editor logo"
            className="w-14 h-14 object-contain"
          />
          <div>
            <h1
              className="text-xl font-bold tracking-tight text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              PDF reader/editor
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Sign in with your corporate Microsoft 365 account to continue.
            </p>
          </div>
        </div>

        {status === 'loading' ? (
          <div className="py-6 flex flex-col items-center gap-3 text-slate-600">
            <Loader2 className="w-6 h-6 animate-spin text-[#DC2626]" />
            <span className="text-sm font-medium">Checking Microsoft 365 session...</span>
          </div>
        ) : (
          <div className="space-y-4">
            {errorText && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-800 leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>{errorText}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleSignIn}
              disabled={isRedirecting}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#DC2626] px-5 text-sm font-semibold text-white hover:bg-[#B91C1C] active:scale-[0.99] disabled:opacity-60 transition cursor-pointer"
            >
              {isRedirecting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Redirecting to Microsoft...</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>Sign in with Microsoft 365</span>
                </>
              )}
            </button>

            {unauthorizedAccount && (
              <button
                type="button"
                onClick={() => void handleSignOut(unauthorizedAccount)}
                disabled={isRedirecting}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out of {unauthorizedAccount.username}</span>
              </button>
            )}

            <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 pt-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>Single-tenant Microsoft Entra ID access · PDFs stay on your device</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
