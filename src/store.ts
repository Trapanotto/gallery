// Storage can be blocked; the gallery works without it.
export const store = {
  get(k: string): string | null { try { return localStorage.getItem('kt-' + k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem('kt-' + k, v); } catch { /* private mode */ } },
};
