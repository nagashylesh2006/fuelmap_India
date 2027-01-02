const TOKEN_KEY = 'fm_token';

const RAW_API_BASE = String(import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');

/** Builds full backend URL using VITE_API_URL when configured, or same-origin /api locally. */
export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (!RAW_API_BASE) return normalized;
  // Avoid double /api if user passed https://host/api as VITE_API_URL
  if (RAW_API_BASE.endsWith('/api') && normalized.startsWith('/api/')) {
    return `${RAW_API_BASE}${normalized.slice(4)}`;
  }
  return `${RAW_API_BASE}${normalized}`;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(apiUrl(path), { ...options, headers });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { message: text };
  }
  if (!res.ok) {
    if (res.status === 405 && !RAW_API_BASE) {
      throw new Error(
        'Backend API is not connected (405). Set VITE_API_URL in Vercel Environment Variables to your deployed backend URL and redeploy.'
      );
    }
    const errMsg =
      json && typeof json === 'object' && 'error' in json
        ? String((json as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return json as T;
}

export function formatINR(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: value % 1 === 0 ? 0 : 2,
  }).format(Number(value));
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never verified';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}
