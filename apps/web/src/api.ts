/** Typed API client. The access token is attached by the auth layer; the API is same-origin (D-18). */
import type { ErrorBody } from '@mars/contracts';
import { SESSION_EXPIRED_MESSAGE } from './session.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type TokenSource = () => Promise<string | null>;

export interface ApiOptions {
  /** P1-4: called on every 401, before the error is thrown, so the app can send the student to sign in. */
  readonly onUnauthorized?: () => void;
  /** Tests inject a fake. */
  readonly fetch?: typeof fetch;
}

export function createApi(getToken: TokenSource, options: ApiOptions = {}) {
  const fetchImpl = options.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    const token = await getToken();
    const response = await fetchImpl(`/api${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (response.status === 401) {
      // P1-4: never show the server's token message; the student signs in again and comes back.
      options.onUnauthorized?.();
      throw new ApiError(401, 'unauthorized', SESSION_EXPIRED_MESSAGE);
    }
    const data: unknown = text === '' ? null : JSON.parse(text);
    if (!response.ok) {
      const error = (data ?? {}) as Partial<ErrorBody>;
      throw new ApiError(response.status, error.error ?? 'error', error.message ?? `Request failed (${response.status})`);
    }
    return data as T;
  }
  return {
    get: <T>(path: string) => request<T>('GET', path),
    post: <T>(path: string, body: unknown, headers?: Record<string, string>) => request<T>('POST', path, body, headers),
  };
}

export type Api = ReturnType<typeof createApi>;
