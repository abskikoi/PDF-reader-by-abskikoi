import {
  AccountInfo,
  BrowserCacheLocation,
  Configuration,
  LogLevel,
  PublicClientApplication,
  RedirectRequest,
} from '@azure/msal-browser';

export const ENTRA_TENANT_ID = 'f8b3c24d-48ed-4db1-8bb0-887d95e2ce2a';
export const ENTRA_CLIENT_ID = '1524787f-aa73-4310-a3cb-4699ece91f39';
export const ENTRA_AUTHORITY = `https://login.microsoftonline.com/${ENTRA_TENANT_ID}`;
export const ENTRA_REDIRECT_URI =
  'https://abskikoi.github.io/PDF-reader-by-abskikoi/';

const msalConfig: Configuration = {
  auth: {
    clientId: ENTRA_CLIENT_ID,
    authority: ENTRA_AUTHORITY,
    redirectUri: ENTRA_REDIRECT_URI,
    postLogoutRedirectUri: ENTRA_REDIRECT_URI,
  },
  cache: {
    // Scope tokens to the current browser tab session rather than persistent localStorage
    cacheLocation: BrowserCacheLocation.SessionStorage,
  },
  system: {
    loggerOptions: {
      logLevel: LogLevel.Error,
      piiLoggingEnabled: false,
    },
  },
};

export const loginRequest: RedirectRequest = {
  scopes: ['openid', 'profile', 'email'],
  prompt: 'select_account',
};

export const msalInstance = new PublicClientApplication(msalConfig);

let initPromise: Promise<void> | null = null;

export function ensureMsalInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = msalInstance.initialize().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

/**
 * Defense-in-depth tenant check: verifies the authenticated account belongs
 * strictly to the configured corporate Microsoft Entra ID tenant.
 */
export function isAuthorizedTenantAccount(
  account: AccountInfo | null | undefined
): account is AccountInfo {
  if (!account || !account.tenantId) return false;
  return account.tenantId.toLowerCase() === ENTRA_TENANT_ID.toLowerCase();
}
