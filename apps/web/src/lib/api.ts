import { getActiveApiBaseUrl } from './api-runtime';
export { getActiveApiBaseUrl, getActiveApiConfig, getApiEnvironmentBadge, isProductionApiUrl, PRODUCTION_API_URL } from './api-runtime';

export type ApiResponse<T> = { data: T };
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = sessionStorage.getItem('ar-token');
  const response = await fetch(`${getActiveApiBaseUrl()}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message ?? 'No se pudo completar la operación.');
  return body as T;
}

export async function apiBlob(path: string): Promise<Blob> {
  const token = sessionStorage.getItem('ar-token');
  const response = await fetch(`${getActiveApiBaseUrl()}${path}`, { cache: 'no-cache', headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { message?: string };
    throw new Error(body.message ?? 'No se pudo cargar la imagen.');
  }
  return response.blob();
}

export const formatMoney = (value: number | string | undefined) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', maximumFractionDigits: 2 }).format(Number(value ?? 0));
