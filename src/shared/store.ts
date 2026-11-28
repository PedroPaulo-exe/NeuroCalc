// localStorage com prefixo do app; falha em silêncio (modo privado, storage cheio etc.)
const PREFIX = 'neurocalc:';

export const store = {
  get<T>(k: string, d: T): T {
    try { const v = localStorage.getItem(PREFIX + k); return v ? (JSON.parse(v) as T) : d; } catch { return d; }
  },
  set(k: string, v: unknown) {
    try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch { /* sem storage */ }
  },
};
