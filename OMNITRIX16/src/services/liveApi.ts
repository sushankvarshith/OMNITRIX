import { staticDemo } from './demoMode';
import { demoRequest } from './staticDemo';

export async function request<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  if (staticDemo) return demoRequest(path, method, body);
  const response = await fetch(`/api/v1${path}`, {
    method, credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path !== '/me' && !path.startsWith('/auth/')) window.dispatchEvent(new Event('omnitrix:unauthorized'));
    throw Object.assign(new Error(data.error?.message || `Request failed (${response.status})`), { status: response.status });
  }
  return data;
}
