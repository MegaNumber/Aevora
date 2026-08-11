export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
export const TOKEN_KEY = 'aevora_token';

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
  // Let same-tab consumers (e.g. the realtime provider) react immediately.
  window.dispatchEvent(new Event('aevora:auth-changed'));
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly issues?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function api<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token = getToken(), headers, ...rest } = options;
  const res = await fetch(`${API_URL}${path}`, {
    ...rest,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });

  if (!res.ok) {
    // The API returns the machine-readable error contract
    // (errorResponseSchema in @aevora/contracts).
    let detail = `Request failed (${res.status})`;
    let issues: unknown;
    try {
      const body = (await res.json()) as {
        error?: { message?: string; fieldErrors?: Array<{ field?: string; message: string }> };
      };
      const err = body.error;
      if (err) {
        if (Array.isArray(err.fieldErrors) && err.fieldErrors.length > 0) {
          detail = err.fieldErrors.map((issue) => `${issue.field ?? ''} ${issue.message}`.trim()).join('; ');
          issues = err.fieldErrors;
        } else if (typeof err.message === 'string') {
          detail = err.message;
        }
      }
    } catch {
      // non-JSON error body — keep the generic message
    }
    throw new ApiError(res.status, detail, issues);
  }
  return res.json() as Promise<T>;
}
