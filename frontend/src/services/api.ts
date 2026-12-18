import axios, { AxiosError } from 'axios';

/** Axios instance: same-origin (Vite proxies /api in dev), session cookie sent automatically. */
export const http = axios.create({ baseURL: '/api', withCredentials: true });

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

http.interceptors.response.use(
  (r) => r,
  (error: AxiosError) => {
    if (error.response?.status === 401 && !error.config?.url?.startsWith('/auth/')) onUnauthorized?.();
    return Promise.reject(error);
  },
);

export interface ApiErrorBody {
  error?: { code?: string; message?: string; details?: unknown };
}

/** Extracts a human readable message from any API error. */
export function errorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (err instanceof AxiosError) {
    const body = err.response?.data as ApiErrorBody | undefined;
    if (body?.error?.message) return body.error.message;
    if (!err.response) return 'Cannot reach the server. Is the backend running?';
    return `${fallback} (${err.response.status})`;
  }
  return err instanceof Error ? err.message : fallback;
}

export function errorCode(err: unknown): string | undefined {
  return err instanceof AxiosError ? (err.response?.data as ApiErrorBody | undefined)?.error?.code : undefined;
}

export const get = <T>(url: string, params?: object) => http.get<T>(url, { params }).then((r) => r.data);
export const post = <T>(url: string, data?: unknown) => http.post<T>(url, data).then((r) => r.data);
export const patch = <T>(url: string, data?: unknown) => http.patch<T>(url, data).then((r) => r.data);
export const put = <T>(url: string, data?: unknown) => http.put<T>(url, data).then((r) => r.data);
export const del = (url: string) => http.delete(url).then(() => undefined);

/** Multipart upload with progress (0-100). */
export const upload = <T>(url: string, form: FormData, onProgress?: (pct: number) => void) =>
  http
    .post<T>(url, form, {
      onUploadProgress: (e) => onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
    })
    .then((r) => r.data);
