/** Typed API client. The access token is attached by the auth layer; the API is same-origin (D-18). */
import type { ErrorBody } from '@mars/contracts';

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

export function createApi(getToken: TokenSource) {
  async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    const token = await getToken();
    const response = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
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
