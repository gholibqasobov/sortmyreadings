/**
 * A Remote is where the library lives: a private GitHub repo in production, or an
 * in-memory/IndexedDB repo for the demo and tests. Everything is plain files:
 *
 *   library.yaml  taxonomy.yaml  tags.yaml
 *   items/<id>/item.md  notes.md  annotations.json  refs.json  assets/<file>
 */

export interface RemoteUser {
  login: string;
  name?: string;
  avatarUrl?: string;
}

export interface RemoteIndex {
  headOid: string;
  /** Root-level files → blob oid. */
  root: Record<string, string>;
  /** Item id → tree oid of items/<id>/. */
  items: Record<string, string>;
}

export interface FileEntry {
  oid: string;
  text?: string;
  binary?: boolean;
  size?: number;
}

export interface ItemDir {
  treeOid: string;
  /** File name → entry. Nested folders are flattened as "assets/fig.webp". */
  files: Record<string, FileEntry>;
}

export type FileChange =
  | { path: string; contents: string; encoding?: 'utf8' }
  | { path: string; contents: string; encoding: 'base64' }
  | { path: string; delete: true };

export type CommitResult =
  { ok: true; headOid: string } | { ok: false; reason: 'conflict' | 'error'; message: string };

export interface CommitInfo {
  oid: string;
  message: string;
  date: string;
  url?: string;
}

export interface Remote {
  readonly kind: 'github' | 'memory';
  readonly label: string;
  whoami(): Promise<RemoteUser>;
  /** null when the repository has no commits yet. */
  index(): Promise<RemoteIndex | null>;
  fetchRoot(headOid: string, paths: string[]): Promise<Record<string, FileEntry>>;
  fetchItems(
    headOid: string,
    ids: string[],
    onProgress?: (done: number, total: number) => void,
  ): Promise<Record<string, ItemDir>>;
  readBinary(path: string): Promise<Uint8Array>;
  commit(
    expectedHeadOid: string | null,
    changes: FileChange[],
    message: string,
  ): Promise<CommitResult>;
  history(path: string, limit?: number): Promise<CommitInfo[]>;
}

export const ROOT_FILES = ['library.yaml', 'taxonomy.yaml', 'tags.yaml'] as const;
export const itemPath = (id: string, file = 'item.md') => `items/${id}/${file}`;
