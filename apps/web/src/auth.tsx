/**
 * Sign-in (D-18). OIDC: Authorization Code + PKCE through oidc-client-ts, tokens kept in sessionStorage
 * (cleared when the tab closes). Dev mode: a local token from the API's dev issuer, available only when the
 * server runs in dev mode.
 *
 * P1-4: any 401 from the API ends the session in the app: the student sees sign-in in place of the page, and after
 * signing in returns to the page they were on.
 */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserManager, WebStorageStateStore } from 'oidc-client-ts';
import type { DevTokenResponse, PublicConfig } from '@mars/contracts';
import { createApi, type Api } from './api.ts';
import { rememberReturnPath, takeReturnPath } from './session.ts';

const DEV_TOKEN_KEY = 'mars.devToken';

interface AuthState {
  readonly config: PublicConfig;
  readonly signedIn: boolean;
  /** P1-4: true when the last session ended because the API refused its token. */
  readonly sessionExpired: boolean;
  readonly api: Api;
  signIn(devSubject?: string): Promise<void>;
  signOut(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (value === null) throw new Error('useAuth outside AuthProvider');
  return value;
}

function createUserManager(config: PublicConfig): UserManager | null {
  if (config.oidc === null) return null;
  return new UserManager({
    authority: config.oidc.authority,
    client_id: config.oidc.clientId,
    redirect_uri: `${window.location.origin}/auth/callback`,
    post_logout_redirect_uri: window.location.origin,
    response_type: 'code',
    scope: config.oidc.scope,
    extraQueryParams: { audience: config.oidc.audience },
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
  });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/config')
      .then((r) => r.json() as Promise<PublicConfig>)
      .then(setConfig)
      .catch(() => setError('MARS is unavailable. Please try again shortly.'));
  }, []);

  const manager = useMemo(() => (config === null ? null : createUserManager(config)), [config]);

  useEffect(() => {
    if (config === null) return;
    if (config.authMode === 'dev') {
      setSignedIn(sessionStorage.getItem(DEV_TOKEN_KEY) !== null);
      return;
    }
    if (manager === null) return;
    if (window.location.pathname === '/auth/callback') {
      manager
        .signinRedirectCallback()
        .then(() => {
          setSignedIn(true);
          setSessionExpired(false);
          navigate(takeReturnPath(sessionStorage) ?? '/', { replace: true }); // P1-4
        })
        .catch(() => setError('Sign-in failed. Please try again.'));
      return;
    }
    manager.getUser().then((user) => setSignedIn(user !== null && !user.expired));
  }, [config, manager, navigate]);

  const state = useMemo<AuthState | null>(() => {
    if (config === null) return null;
    const getToken = async (): Promise<string | null> => {
      if (config.authMode === 'dev') return sessionStorage.getItem(DEV_TOKEN_KEY);
      const user = await manager?.getUser();
      return user !== null && user !== undefined && !user.expired ? user.access_token : null;
    };
    // P1-4: remember where the student was, drop the refused token locally (no IdP logout) and show sign-in. The hash
    // keeps the home section they were on (Q-56); safeReturnPath checks the whole path as before.
    const onUnauthorized = () => {
      rememberReturnPath(sessionStorage, `${window.location.pathname}${window.location.search}${window.location.hash}`);
      sessionStorage.removeItem(DEV_TOKEN_KEY);
      void manager?.removeUser();
      setSessionExpired(true);
      setSignedIn(false);
    };
    const api = createApi(getToken, { onUnauthorized });
    return {
      config,
      signedIn,
      sessionExpired,
      api,
      async signIn(devSubject) {
        if (config.authMode === 'dev') {
          const { accessToken } = await api.post<DevTokenResponse>('/dev/token', { subject: devSubject ?? '' });
          sessionStorage.setItem(DEV_TOKEN_KEY, accessToken);
          setSignedIn(true);
          setSessionExpired(false);
          const back = takeReturnPath(sessionStorage); // P1-4
          if (back !== null) navigate(back, { replace: true });
          return;
        }
        await manager?.signinRedirect();
      },
      async signOut() {
        sessionStorage.removeItem(DEV_TOKEN_KEY);
        setSignedIn(false);
        setSessionExpired(false);
        if (manager !== null) await manager.signoutRedirect().catch(() => manager.removeUser());
      },
    };
  }, [config, signedIn, sessionExpired, manager, navigate]);

  if (error !== null) return <p className="error">{error}</p>;
  if (state === null) return <p className="muted">Loading…</p>;
  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}
