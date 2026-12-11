const STORAGE_KEY = 'frameline.geminiApiKey';

export function getStoredApiKey(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveStoredApiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Storage unavailable (private mode etc.) — key just won't persist
  }
}

export async function apiFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const key = getStoredApiKey();
  const headers = new Headers(options.headers);
  if (key) {
    headers.set('x-gemini-api-key', key);
  }
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(url, { ...options, headers });
}
