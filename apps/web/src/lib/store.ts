import { create } from 'zustand';
import {
  GitHubRemote,
  MemoryRemote,
  SyncEngine,
  buildData,
  emptyBase,
  type LibraryData,
  type OpInput,
  type RemoteUser,
  type SyncStatus,
} from '@smr/core';
import {
  applyTheme,
  libraryKey,
  loadConnection,
  loadPrefs,
  loadToken,
  saveConnection,
  savePrefs,
  saveToken,
  type Connection,
  type Prefs,
} from './config';
import { clearNamespace, dexiePersistence, loadDemoState, saveDemoState } from './persistence';
import { demoFiles } from './demo';

export interface Toast {
  id: number;
  text: string;
  tone?: 'default' | 'success' | 'error';
  action?: { label: string; run: () => void };
}

interface State {
  connection: Connection | null;
  prefs: Prefs;
  user: RemoteUser | null;
  engine: SyncEngine | null;
  data: LibraryData;
  status: SyncStatus;
  /** Places recently used for filing, most recent first (for 1–9 shortcuts). */
  recentPlaces: string[];
  add: { open: boolean; text: string };
  paletteOpen: boolean;
  toasts: Toast[];

  connect: (c: Connection, token?: string) => Promise<void>;
  disconnect: (opts?: { wipeCache?: boolean }) => Promise<void>;
  dispatch: (op: OpInput | OpInput[], opts?: { typing?: boolean }) => void;
  setPrefs: (p: Partial<Prefs>) => void;
  openAdd: (text?: string) => void;
  closeAdd: () => void;
  setPalette: (open: boolean) => void;
  toast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: number) => void;
  usePlace: (id: string) => void;
}

let unsub: (() => void) | null = null;
let toastSeq = 1;

const RECENT_KEY = 'smr.recentPlaces';

export const useStore = create<State>((set, get) => ({
  connection: loadConnection(),
  prefs: loadPrefs(),
  user: null,
  engine: null,
  data: buildData(emptyBase()),
  status: { phase: 'starting', pending: 0 },
  recentPlaces: JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[],
  add: { open: false, text: '' },
  paletteOpen: false,
  toasts: [],

  async connect(c, token) {
    get().engine?.dispose();
    unsub?.();
    let remote;
    if (c.mode === 'demo') {
      const saved = await loadDemoState();
      const mem = new MemoryRemote('Demo library', saved ?? undefined);
      if (!saved) await mem.commit(null, demoFiles(), 'demo: starter library');
      mem.onChange = (s) => void saveDemoState(s);
      remote = mem;
    } else {
      const t = token ?? loadToken();
      if (!t || !c.owner || !c.repo) throw new Error('Missing repository or token');
      if (token) saveToken(token, c.tokenStorage ?? 'local');
      remote = new GitHubRemote({
        owner: c.owner,
        repo: c.repo,
        token: t,
        ...(c.branch ? { branch: c.branch } : {}),
      });
    }
    saveConnection(c);
    const engine = new SyncEngine({ remote, persistence: dexiePersistence(libraryKey(c)) });
    unsub = engine.subscribe((data, status) => set({ data, status }));
    set({ connection: c, engine });
    remote
      .whoami()
      .then((user) => set({ user }))
      .catch(() => {});
    await engine.start();
  },

  async disconnect(opts = {}) {
    const { engine, connection } = get();
    await engine?.flush().catch(() => {});
    engine?.dispose();
    unsub?.();
    unsub = null;
    if (opts.wipeCache && connection) await clearNamespace(libraryKey(connection));
    saveConnection(null);
    saveToken(null);
    set({
      connection: null,
      engine: null,
      user: null,
      data: buildData(emptyBase()),
      status: { phase: 'starting', pending: 0 },
    });
  },

  dispatch(op, opts) {
    get().engine?.dispatch(op, opts);
  },

  setPrefs(p) {
    const prefs = { ...get().prefs, ...p };
    savePrefs(prefs);
    if (p.theme) applyTheme(p.theme);
    set({ prefs });
  },

  openAdd(text = '') {
    set({ add: { open: true, text } });
  },
  closeAdd() {
    set({ add: { open: false, text: '' } });
  },
  setPalette(open) {
    set({ paletteOpen: open });
  },
  toast(t) {
    const id = toastSeq++;
    set({ toasts: [...get().toasts, { ...t, id }] });
    setTimeout(() => get().dismissToast(id), t.action ? 6500 : 3800);
  },
  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
  usePlace(id) {
    const recentPlaces = [id, ...get().recentPlaces.filter((p) => p !== id)].slice(0, 9);
    localStorage.setItem(RECENT_KEY, JSON.stringify(recentPlaces));
    set({ recentPlaces });
  },
}));

/** Flush pending edits when the tab is hidden/closed, refresh when it comes back. */
export function installLifecycle() {
  document.addEventListener('visibilitychange', () => {
    const e = useStore.getState().engine;
    if (!e) return;
    if (document.visibilityState === 'hidden') void e.flush();
    else void e.refresh();
  });
  window.addEventListener('online', () => void useStore.getState().engine?.flush());
  setInterval(() => {
    if (document.visibilityState === 'visible') void useStore.getState().engine?.refresh();
  }, 90_000);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () =>
    applyTheme(useStore.getState().prefs.theme),
  );
}
