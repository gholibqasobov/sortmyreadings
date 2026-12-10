import type {
  CommitInfo,
  CommitResult,
  FileChange,
  FileEntry,
  ItemDir,
  Remote,
  RemoteIndex,
  RemoteUser,
} from './remote';
import { fromBase64, hash36 } from './ids';

type Stored = { text?: string; bytes?: Uint8Array };

export interface MemoryRemoteState {
  head: string | null;
  files: Record<string, { text?: string; b64?: string }>;
  log: CommitInfo[];
}

/**
 * An in-memory "git repo" with the same semantics as GitHubRemote (atomic commits,
 * expectedHeadOid conflicts). Used for the demo library and for tests.
 */
export class MemoryRemote implements Remote {
  readonly kind = 'memory' as const;
  readonly label: string;
  private files = new Map<string, Stored>();
  private head: string | null = null;
  private log: CommitInfo[] = [];
  private counter = 0;
  /** Simulated latency (ms) to exercise async UI paths. */
  latency = 0;
  onChange?: (state: MemoryRemoteState) => void;

  constructor(label = 'demo library', state?: MemoryRemoteState) {
    this.label = label;
    if (state) {
      this.head = state.head;
      this.log = state.log;
      for (const [p, f] of Object.entries(state.files)) {
        this.files.set(
          p,
          f.b64 !== undefined ? { bytes: fromBase64(f.b64) } : { text: f.text ?? '' },
        );
      }
      this.counter = state.log.length;
    }
  }

  private async wait() {
    if (this.latency) await new Promise((r) => setTimeout(r, this.latency));
  }

  private oidOf(s: Stored): string {
    return hash36(s.text ?? Array.from(s.bytes ?? []).join(','));
  }

  async whoami(): Promise<RemoteUser> {
    return { login: 'you' };
  }

  async index(): Promise<RemoteIndex | null> {
    await this.wait();
    if (!this.head) return null;
    const root: Record<string, string> = {};
    const dirs = new Map<string, string[]>();
    for (const [p, f] of this.files) {
      const m = p.match(/^items\/([^/]+)\/(.+)$/);
      if (m) {
        const list = dirs.get(m[1]!) ?? [];
        list.push(`${m[2]}:${this.oidOf(f)}`);
        dirs.set(m[1]!, list);
      } else if (!p.includes('/')) root[p] = this.oidOf(f);
    }
    const items: Record<string, string> = {};
    for (const [id, parts] of dirs) items[id] = hash36(parts.sort().join('|'));
    return { headOid: this.head, root, items };
  }

  async fetchRoot(_head: string, paths: string[]): Promise<Record<string, FileEntry>> {
    await this.wait();
    const out: Record<string, FileEntry> = {};
    for (const p of paths) {
      const f = this.files.get(p);
      if (f)
        out[p] = {
          oid: this.oidOf(f),
          ...(f.text !== undefined ? { text: f.text } : { binary: true }),
        };
    }
    return out;
  }

  async fetchItems(
    _head: string,
    ids: string[],
    onProgress?: (d: number, t: number) => void,
  ): Promise<Record<string, ItemDir>> {
    await this.wait();
    const idx = await this.index();
    const out: Record<string, ItemDir> = {};
    for (const id of ids) {
      const prefix = `items/${id}/`;
      const files: Record<string, FileEntry> = {};
      for (const [p, f] of this.files) {
        if (!p.startsWith(prefix)) continue;
        const name = p.slice(prefix.length);
        files[name] = {
          oid: this.oidOf(f),
          ...(f.text !== undefined
            ? { text: f.text }
            : { binary: true, size: f.bytes?.length ?? 0 }),
        };
      }
      if (Object.keys(files).length) out[id] = { treeOid: idx?.items[id] ?? '', files };
    }
    onProgress?.(ids.length, ids.length);
    return out;
  }

  async readBinary(path: string): Promise<Uint8Array> {
    await this.wait();
    const f = this.files.get(path);
    if (!f) throw new Error(`Not found: ${path}`);
    return f.bytes ?? new TextEncoder().encode(f.text ?? '');
  }

  async commit(
    expectedHeadOid: string | null,
    changes: FileChange[],
    message: string,
  ): Promise<CommitResult> {
    await this.wait();
    if (expectedHeadOid !== this.head)
      return { ok: false, reason: 'conflict', message: 'Head moved' };
    for (const c of changes) {
      if ('delete' in c) {
        // Deleting a folder path removes everything below it (like git rm -r).
        for (const p of [...this.files.keys()])
          if (p === c.path || p.startsWith(c.path + '/')) this.files.delete(p);
      } else if (c.encoding === 'base64') this.files.set(c.path, { bytes: fromBase64(c.contents) });
      else this.files.set(c.path, { text: c.contents });
    }
    this.counter++;
    this.head = hash36(`${this.head}:${this.counter}:${message}`) + this.counter.toString(36);
    this.log.unshift({ oid: this.head, message, date: new Date().toISOString() });
    this.onChange?.(this.snapshot());
    return { ok: true, headOid: this.head };
  }

  async history(path: string, limit = 30): Promise<CommitInfo[]> {
    return this.log.filter((c) => c.message.length > 0 && path.length > 0).slice(0, limit);
  }

  snapshot(): MemoryRemoteState {
    const files: MemoryRemoteState['files'] = {};
    for (const [p, f] of this.files) {
      if (f.bytes) {
        let bin = '';
        for (const b of f.bytes) bin += String.fromCharCode(b);
        files[p] = { b64: btoa(bin) };
      } else files[p] = { text: f.text ?? '' };
    }
    return { head: this.head, files, log: this.log.slice(0, 200) };
  }

  /** Test helper: read a text file directly. */
  peek(path: string): string | undefined {
    return this.files.get(path)?.text;
  }
}
