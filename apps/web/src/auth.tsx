/**
 * Sign-in (D-18). OIDC: Authorization Code + PKCE through oidc-client-ts, tokens kept in sessionStorage
 * (cleared when the tab closes). Dev mode: a local token from the API's dev issuer, available only when the
 * server runs in dev mode.
 */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { UserManager, WebStorageStateStore } from 'oidc-client-ts';
import type { DevTokenResponse, PublicConfig } from '@mars/contracts';
import { createApi, type Api } from './api.ts';

const DEV_TOKEN_KEY = 'mars.devToken';

interface AuthState {
  readonly config: PublicConfig;
  readonly signedIn: boolean;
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
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [signedIn, setSignedIn] = useState(false);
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
          window.history.replaceState({}, '', '/');
          setSignedIn(true);
        })
        .catch(() => setError('Sign-in failed. Please try again.'));
      return;
    }
    manager.getUser().then((user) => setSignedIn(user !== null && !user.expired));
  }, [config, manager]);

  const state = useMemo<AuthState | null>(() => {
    if (config === null) return null;
    const getToken = async (): Promise<string | null> => {
      if (config.authMode === 'dev') return sessionStorage.getItem(DEV_TOKEN_KEY);
      const user = await manager?.getUser();
      return user !== null && user !== undefined && !user.expired ? user.access_token : null;
    };
    const api = createApi(getToken);
    return {
      config,
      signedIn,
      api,
      async signIn(devSubject) {
        if (config.authMode === 'dev') {
          const { accessToken } = await api.post<DevTokenResponse>('/dev/token', { subject: devSubject ?? '' });
          sessionStorage.setItem(DEV_TOKEN_KEY, accessToken);
          setSignedIn(true);
          return;
        }
        await manager?.signinRedirect();
      },
      async signOut() {
        sessionStorage.removeItem(DEV_TOKEN_KEY);
        setSignedIn(false);
        if (manager !== null) await manager.signoutRedirect().catch(() => manager.removeUser());
      },
    };
  }, [config, signedIn, manager]);

  if (error !== null) return <p className="error">{error}</p>;
  if (state === null) return <p className="muted">Loading…</p>;
  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}
