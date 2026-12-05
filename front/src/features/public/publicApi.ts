const ENDPOINT = '/api/public-forms.php';

export async function publicGet<T>(params: Record<string, string>): Promise<T> {
  const response = await fetch(`${ENDPOINT}?${new URLSearchParams(params).toString()}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error ?? 'No se pudo cargar la página.');
  return payload as T;
}

export async function publicPost<T>(csrfToken: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ ...body, csrf_token: csrfToken }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error ?? 'No se pudo enviar. Inténtalo de nuevo.');
  return payload as T;
}

export const publicInput = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15';
