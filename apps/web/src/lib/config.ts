/** Where the library lives and how the token is kept. Token never leaves this browser. */
export interface Connection {
  mode: 'github' | 'demo';
  owner?: string;
  repo?: string;
  branch?: string;
  /** 'local' = remember on this device, 'session' = forget when the browser closes. */
  tokenStorage?: 'local' | 'session';
}

export interface Prefs {
  theme: 'system' | 'light' | 'dark';
  openAlexKey?: string;
  notesFont: 'mono' | 'serif' | 'sans';
  libraryView: 'cards' | 'list';
}

const CONN_KEY = 'smr.connection';
const TOKEN_KEY = 'smr.token';
const PREFS_KEY = 'smr.prefs';

export function loadConnection(): Connection | null {
  try {
    const raw = localStorage.getItem(CONN_KEY);
    return raw ? (JSON.parse(raw) as Connection) : null;
  } catch {
    return null;
  }
}

export function saveConnection(c: Connection | null) {
  if (c) localStorage.setItem(CONN_KEY, JSON.stringify(c));
  else localStorage.removeItem(CONN_KEY);
}

export function loadToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY) ?? localStorage.getItem(TOKEN_KEY);
}

export function saveToken(token: string | null, storage: 'local' | 'session' = 'local') {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  if (token) (storage === 'local' ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
}

const DEFAULT_PREFS: Prefs = { theme: 'system', notesFont: 'mono', libraryView: 'cards' };

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    const p = raw ? { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Prefs>) } : DEFAULT_PREFS;
    p.theme = (localStorage.getItem('smr.theme') as Prefs['theme']) ?? p.theme;
    return p;
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(p: Prefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  localStorage.setItem('smr.theme', p.theme);
}

export function applyTheme(theme: Prefs['theme']) {
  const dark =
    theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

export function libraryKey(c: Connection): string {
  return c.mode === 'demo' ? 'demo' : `${c.owner}/${c.repo}@${c.branch ?? 'main'}`;
}
