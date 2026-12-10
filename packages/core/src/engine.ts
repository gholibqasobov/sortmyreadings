import {
  applyOp,
  buildData,
  cloneData,
  commitMessage,
  computeChanges,
  emptyBase,
  type BaseFiles,
  type LibraryData,
  type Op,
  type OpInput,
} from './library';
import type { ItemDir, Remote } from './remote';
import { ROOT_FILES } from './remote';
import { uid } from './ids';

export interface Persistence {
  load(): Promise<{ base: BaseFiles | null; pending: Op[] }>;
  saveBase(base: BaseFiles): Promise<void>;
  savePending(pending: Op[]): Promise<void>;
}

export const noPersistence: Persistence = {
  async load() {
    return { base: null, pending: [] };
  },
  async saveBase() {},
  async savePending() {},
};

export type SyncPhase = 'starting' | 'loading' | 'idle' | 'syncing' | 'offline' | 'error';

export interface SyncStatus {
  phase: SyncPhase;
  pending: number;
  lastSyncedAt?: string;
  error?: string;
  /** Loading progress for big libraries (items fetched / total). */
  progress?: { done: number; total: number };
}

export interface EngineOptions {
  remote: Remote;
  persistence?: Persistence;
  /** Debounce for ordinary edits (ms). */
  debounceMs?: number;
  /** Longer debounce while typing notes (ms). */
  typingDebounceMs?: number;
  now?: () => string;
}

type Listener = (data: LibraryData, status: SyncStatus) => void;

/**
 * The sync engine. The UI only ever sees `view` = base (last fetched repo state) +
 * pending operations. Operations are queued (persisted), flushed as one atomic commit,
 * and on conflict re-applied on top of the freshly fetched base — so edits from another
 * tab, the phone, the extension or the enricher bot are merged, not overwritten.
 */
export class SyncEngine {
  readonly remote: Remote;
  private persistence: Persistence;
  private base: BaseFiles = emptyBase();
  private baseData: LibraryData = buildData(emptyBase());
  private pending: Op[] = [];
  private view: LibraryData = buildData(emptyBase());
  private listeners = new Set<Listener>();
  private status: SyncStatus = { phase: 'starting', pending: 0 };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private flushing: Promise<void> | null = null;
  private refreshing: Promise<void> | null = null;
  private debounceMs: number;
  private typingDebounceMs: number;
  private now: () => string;
  private disposed = false;

  constructor(opts: EngineOptions) {
    this.remote = opts.remote;
    this.persistence = opts.persistence ?? noPersistence;
    this.debounceMs = opts.debounceMs ?? 1500;
    this.typingDebounceMs = opts.typingDebounceMs ?? 8000;
    this.now = opts.now ?? (() => new Date().toISOString());
  }

  get data(): LibraryData {
    return this.view;
  }
  get syncStatus(): SyncStatus {
    return this.status;
  }
  get headOid(): string | null {
    return this.base.headOid;
  }
  get pendingOps(): readonly Op[] {
    return this.pending;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.view, this.status);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const l of this.listeners) l(this.view, this.status);
  }

  private setStatus(s: Partial<SyncStatus>) {
    this.status = { ...this.status, ...s, pending: this.pending.length };
    this.emit();
  }

  /** Load the cached snapshot (instant), then fetch what changed remotely. */
  async start(): Promise<void> {
    const cached = await this.persistence.load();
    if (cached.base) {
      this.base = cached.base;
      this.baseData = buildData(this.base);
    }
    this.pending = cached.pending;
    this.rebuildView();
    this.setStatus({ phase: cached.base ? 'idle' : 'loading' });
    await this.refresh();
    if (this.pending.length) this.schedule(0);
  }

  dispose() {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.listeners.clear();
  }

  private rebuildView() {
    const v = cloneData(this.baseData);
    for (const op of this.pending) applyOp(v, op);
    this.view = v;
  }

  /** Queue an edit. It is visible immediately and committed shortly after. */
  dispatch(input: OpInput | OpInput[], opts: { typing?: boolean } = {}): void {
    const list = Array.isArray(input) ? input : [input];
    if (!list.length) return;
    const ops = list.map((o) => ({ ...o, opId: uid(), ts: this.now() }) as Op);
    // Coalesce consecutive whole-file writes to the same target (typing in notes).
    for (const op of ops) {
      const last = this.pending[this.pending.length - 1];
      if (
        last &&
        last.t === op.t &&
        (op.t === 'notes.set' || op.t === 'ann.set' || op.t === 'refs.set') &&
        'id' in last &&
        last.id === op.id &&
        !this.inFlight.has(last.opId)
      ) {
        this.pending[this.pending.length - 1] = op;
      } else this.pending.push(op);
    }
    const v = cloneData(this.view);
    for (const op of ops) applyOp(v, op);
    this.view = v;
    void this.persistence.savePending(this.pending);
    this.setStatus({});
    this.schedule(opts.typing ? this.typingDebounceMs : this.debounceMs);
  }

  private inFlight = new Set<string>();

  private schedule(ms: number) {
    if (this.disposed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  /** Commit pending operations now (e.g. on blur / before navigating away). */
  async flush(): Promise<void> {
    if (this.flushing) {
      await this.flushing;
      if (this.pending.length && !this.inFlight.size) return this.flush();
      return;
    }
    if (!this.pending.length) return;
    this.flushing = this.doFlush().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async doFlush(attempt = 0): Promise<void> {
    const batch = this.pending.slice();
    if (!batch.length) return;
    batch.forEach((o) => this.inFlight.add(o.opId));
    this.setStatus({ phase: 'syncing' });
    try {
      const data = cloneData(this.baseData);
      const dirty = new Set<string>();
      for (const op of batch) for (const p of applyOp(data, op)) dirty.add(p);
      const changes = computeChanges(this.base, data, dirty);
      if (changes.length) {
        const res = await this.remote.commit(
          this.base.headOid,
          changes,
          commitMessage(batch, data),
        );
        if (!res.ok) {
          batch.forEach((o) => this.inFlight.delete(o.opId));
          if (res.reason === 'conflict' && attempt < 5) {
            await this.refresh({ force: true });
            await sleep(200 * 2 ** attempt);
            return this.doFlush(attempt + 1);
          }
          throw new Error(res.message);
        }
        // Adopt our own commit as the new base without re-downloading it.
        this.base = applyChangesToBase(this.base, changes, res.headOid);
        this.baseData = data;
        this.baseData.localAssets = new Map(); // assets are now in the base
      }
      const done = new Set(batch.map((o) => o.opId));
      this.pending = this.pending.filter((o) => !done.has(o.opId));
      batch.forEach((o) => this.inFlight.delete(o.opId));
      await this.persistence.saveBase(this.base);
      await this.persistence.savePending(this.pending);
      this.rebuildView();
      this.setStatus({ phase: 'idle', lastSyncedAt: this.now(), error: undefined });
      // Tree oids of the folders we wrote are unknown locally — learn them cheaply.
      void this.refresh();
      if (this.pending.length) this.schedule(this.debounceMs);
    } catch (e) {
      batch.forEach((o) => this.inFlight.delete(o.opId));
      const msg = e instanceof Error ? e.message : String(e);
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      this.setStatus({ phase: offline ? 'offline' : 'error', error: msg });
      this.schedule(offline ? 15000 : 30000);
    }
  }

  /** Fetch whatever changed remotely since the last known head. */
  async refresh(opts: { force?: boolean } = {}): Promise<void> {
    if (this.refreshing && !opts.force) return this.refreshing;
    const run = async () => {
      try {
        const idx = await this.remote.index();
        if (!idx) {
          // Empty repository.
          this.base = { ...emptyBase() };
          this.baseData = buildData(this.base);
          this.rebuildView();
          this.setStatus({ phase: 'idle', error: undefined });
          return;
        }
        const rootChanged = ROOT_FILES.filter(
          (p) => idx.root[p] && idx.root[p] !== this.base.root[p]?.oid,
        );
        const itemChanged = Object.keys(idx.items).filter(
          (id) => idx.items[id] !== this.base.items[id]?.treeOid,
        );
        const removed = Object.keys(this.base.items).filter((id) => !(id in idx.items));
        const removedRoot = Object.keys(this.base.root).filter((p) => !(p in idx.root));
        if (idx.headOid === this.base.headOid && !itemChanged.length && !rootChanged.length) {
          if (this.status.phase !== 'syncing') this.setStatus({ phase: 'idle', error: undefined });
          return;
        }
        // Folders we just committed ourselves: content is known, only the tree oid is new.
        const knownByContent: string[] = [];
        const toFetch: string[] = [];
        for (const id of itemChanged) {
          // Safe only if nobody else committed after us (head unchanged since our commit).
          if (idx.headOid === this.base.headOid && this.base.items[id]?.treeOid === '')
            knownByContent.push(id);
          else toFetch.push(id);
        }
        const big = toFetch.length > 40;
        if (big) this.setStatus({ phase: 'loading', progress: { done: 0, total: toFetch.length } });
        const [root, items] = await Promise.all([
          this.remote.fetchRoot(idx.headOid, rootChanged),
          this.remote.fetchItems(
            idx.headOid,
            toFetch,
            big
              ? (done, total) => this.setStatus({ phase: 'loading', progress: { done, total } })
              : undefined,
          ),
        ]);
        const next: BaseFiles = {
          headOid: idx.headOid,
          root: { ...this.base.root, ...root },
          items: { ...this.base.items },
        };
        for (const p of removedRoot) delete next.root[p];
        for (const id of removed) delete next.items[id];
        for (const [id, dir] of Object.entries(items)) next.items[id] = dir;
        for (const id of knownByContent) {
          const prev = next.items[id];
          if (prev) next.items[id] = { ...prev, treeOid: idx.items[id]! };
        }
        // Folders that vanished from a fetch (deleted between index and fetch) are dropped.
        for (const id of toFetch) if (!items[id]) delete next.items[id];
        this.base = next;
        this.baseData = buildData(next);
        this.rebuildView();
        await this.persistence.saveBase(this.base);
        this.setStatus({
          phase: this.flushing ? 'syncing' : 'idle',
          progress: undefined,
          error: undefined,
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        this.setStatus({ phase: offline ? 'offline' : 'error', error: msg, progress: undefined });
      }
    };
    const p = run().finally(() => {
      if (this.refreshing === p) this.refreshing = null;
    });
    this.refreshing = p;
    return p;
  }

  /** Read a binary file (asset or stored PDF), preferring not-yet-committed local copies. */
  async readBinary(path: string): Promise<Uint8Array> {
    const local = this.view.localAssets.get(path);
    if (local) {
      const bin = atob(local);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return this.remote.readBinary(path);
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Fold committed changes into the base snapshot (tree oids reset to '' = "known by content"). */
export function applyChangesToBase(
  base: BaseFiles,
  changes: import('./remote').FileChange[],
  headOid: string,
): BaseFiles {
  const next: BaseFiles = { headOid, root: { ...base.root }, items: { ...base.items } };
  const touchedDirs = new Map<string, ItemDir>();
  const dir = (id: string): ItemDir => {
    let d = touchedDirs.get(id);
    if (!d) {
      const prev = next.items[id];
      d = { treeOid: '', files: { ...(prev?.files ?? {}) } };
      touchedDirs.set(id, d);
    }
    return d;
  };
  for (const c of changes) {
    const m = c.path.match(/^items\/([^/]+)\/(.+)$/);
    if (!m) {
      if ('delete' in c) delete next.root[c.path];
      else next.root[c.path] = { oid: `local-${uid()}`, text: c.contents };
      continue;
    }
    const d = dir(m[1]!);
    if ('delete' in c) delete d.files[m[2]!];
    else if (c.encoding === 'base64') d.files[m[2]!] = { oid: `local-${uid()}`, binary: true };
    else d.files[m[2]!] = { oid: `local-${uid()}`, text: c.contents };
  }
  for (const [id, d] of touchedDirs) {
    if (Object.keys(d.files).length) next.items[id] = d;
    else delete next.items[id];
  }
  return next;
}
