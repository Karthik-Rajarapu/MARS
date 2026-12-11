/**
 * P1-4: recovering from an expired sign-in. Any 401 sends the student to sign in; afterwards they return to the
 * page they were on. The path is kept in sessionStorage, which survives the OIDC redirect in the same tab.
 */

/** The parts of Storage this module needs, so tests can pass an in-memory store. */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const RETURN_TO_KEY = 'mars.returnTo';

/** Shown instead of the server's "Invalid or expired access token". */
export const SESSION_EXPIRED_MESSAGE = 'Your session expired. Sign in again to continue.';

/**
 * Only an in-app path is a valid return target: it starts with one "/" (never "//" or "/\", which browsers treat as
 * another origin), and is not the OIDC callback.
 */
export function safeReturnPath(path: string | null): string | null {
  if (path === null || !path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return null;
  if (path === '/auth/callback' || path.startsWith('/auth/callback?')) return null;
  return path;
}

/** Records where the student was when the session expired. */
export function rememberReturnPath(store: KeyValueStore, path: string): void {
  const safe = safeReturnPath(path);
  try {
    if (safe === null) store.removeItem(RETURN_TO_KEY);
    else store.setItem(RETURN_TO_KEY, safe);
  } catch {
    // Storage unavailable: the student lands on the dashboard after sign-in instead.
  }
}

/** Returns the remembered path once, then forgets it. */
export function takeReturnPath(store: KeyValueStore): string | null {
  try {
    const path = safeReturnPath(store.getItem(RETURN_TO_KEY));
    store.removeItem(RETURN_TO_KEY);
    return path;
  } catch {
    return null;
  }
}
