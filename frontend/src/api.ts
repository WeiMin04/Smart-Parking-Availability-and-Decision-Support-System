export const API = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';

export function errorMessage(err: unknown, fallback = 'Something went wrong.') {
  if (err instanceof Error) {
    return err.message === 'Failed to fetch' ? 'Cannot reach the server.' : err.message;
  }
  return fallback;
}

export async function apiFetch(path: string, options: RequestInit = {}, token?: string | null) {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(`${API}${path}`, { ...options, headers });
}

export async function readJson<T = Record<string, unknown>>(response: Response): Promise<T> {
  if (response.status === 204) return {} as T;
  return response.json().catch(() => ({} as T));
}

export async function adminRequest<T = Record<string, any>>(path: string, token: string | null | undefined, options: RequestInit = {}) {
  const response = await apiFetch(path, options, token);
  const payload = await readJson<T & { message?: string }>(response);
  if (!response.ok) {
    throw new Error(payload.message || 'Unable to complete this administrator request.');
  }
  return payload;
}
