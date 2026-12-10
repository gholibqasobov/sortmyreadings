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
import { utf8ToBase64 } from './ids';

export interface GitHubConfig {
  owner: string;
  repo: string;
  token: string;
  branch?: string;
  fetch?: typeof fetch;
}

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const API = 'https://api.github.com';
const BATCH = 40;
/** Above this many bytes of payload, commits go through the REST Git Data API instead. */
const GRAPHQL_PAYLOAD_LIMIT = 3_500_000;

/**
 * GitHub-backed library. Reads use GraphQL (one query for the index, batched queries for
 * item folders); writes are single atomic commits via `createCommitOnBranch` with
 * `expectedHeadOid`, so concurrent edits from other devices are detected, never lost.
 */
export class GitHubRemote implements Remote {
  readonly kind = 'github' as const;
  readonly label: string;
  private branch: string;
  private f: typeof fetch;

  constructor(private cfg: GitHubConfig) {
    this.branch = cfg.branch ?? 'main';
    this.label = `${cfg.owner}/${cfg.repo}`;
    this.f = cfg.fetch ?? ((...a) => fetch(...a));
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Authorization: `Bearer ${this.cfg.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...extra,
    };
  }

  private async rest<T>(path: string, init: RequestInit = {}, accept?: string): Promise<T> {
    const res = await this.f(`${API}${path}`, {
      ...init,
      headers: this.headers({
        ...(accept ? { Accept: accept } : {}),
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      }),
      cache: 'no-store',
    });
    if (!res.ok) {
      let msg = `${res.status} ${res.statusText}`;
      try {
        const j = (await res.json()) as { message?: string };
        if (j.message) msg = `${j.message} (${res.status})`;
      } catch {
        /* ignore */
      }
      throw new GitHubError(msg, res.status);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  private async gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const res = await this.f(`${API}/graphql`, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ query, variables }),
      cache: 'no-store',
    });
    if (!res.ok) throw new GitHubError(`GraphQL ${res.status} ${res.statusText}`, res.status);
    const j = (await res.json()) as { data?: T; errors?: { message: string; type?: string }[] };
    if (j.errors?.length) {
      const err = new GitHubError(j.errors.map((e) => e.message).join('; '));
      (err as GitHubError & { types?: string[] }).types = j.errors.map((e) => e.type ?? '');
      throw err;
    }
    return j.data as T;
  }

  async whoami(): Promise<RemoteUser> {
    const u = await this.rest<{ login: string; name?: string; avatar_url?: string }>('/user');
    return {
      login: u.login,
      ...(u.name ? { name: u.name } : {}),
      ...(u.avatar_url ? { avatarUrl: u.avatar_url } : {}),
    };
  }

  /** Check the repo exists, is reachable with this token, and whether we can write. */
  async checkAccess(): Promise<{
    private: boolean;
    canWrite: boolean;
    defaultBranch: string;
    empty: boolean;
  }> {
    const r = await this.rest<{
      private: boolean;
      permissions?: { push?: boolean };
      default_branch: string;
      size: number;
    }>(`/repos/${this.cfg.owner}/${this.cfg.repo}`);
    this.branch = r.default_branch || this.branch;
    const idx = await this.index();
    return {
      private: r.private,
      canWrite: !!r.permissions?.push,
      defaultBranch: this.branch,
      empty: idx === null,
    };
  }

  async index(): Promise<RemoteIndex | null> {
    type Entry = {
      name: string;
      type: string;
      oid: string;
      object?: { entries?: { name: string; type: string; oid: string }[] };
    };
    const data = await this.gql<{
      repository: { ref: { target: { oid: string; tree: { entries: Entry[] } } } | null } | null;
    }>(
      `query($owner:String!,$name:String!,$ref:String!){ repository(owner:$owner,name:$name){
        ref(qualifiedName:$ref){ target{ oid ... on Commit { tree { entries { name type oid
          object { ... on Tree { entries { name type oid } } } } } } } } } }`,
      { owner: this.cfg.owner, name: this.cfg.repo, ref: `refs/heads/${this.branch}` },
    );
    if (!data.repository) throw new GitHubError('Repository not found or token has no access', 404);
    const target = data.repository.ref?.target;
    if (!target) return null;
    const root: Record<string, string> = {};
    const items: Record<string, string> = {};
    for (const e of target.tree.entries) {
      if (e.type === 'blob') root[e.name] = e.oid;
      if (e.type === 'tree' && e.name === 'items') {
        for (const it of e.object?.entries ?? []) if (it.type === 'tree') items[it.name] = it.oid;
      }
    }
    return { headOid: target.oid, root, items };
  }

  async fetchRoot(headOid: string, paths: string[]): Promise<Record<string, FileEntry>> {
    if (!paths.length) return {};
    const fields = paths
      .map(
        (p, i) =>
          `f${i}: object(expression: ${JSON.stringify(`${headOid}:${p}`)}) { ... on Blob { oid text isBinary byteSize } }`,
      )
      .join('\n');
    const data = await this.gql<{
      repository: Record<
        string,
        { oid: string; text: string | null; isBinary: boolean; byteSize: number } | null
      >;
    }>(`query($owner:String!,$name:String!){ repository(owner:$owner,name:$name){ ${fields} } }`, {
      owner: this.cfg.owner,
      name: this.cfg.repo,
    });
    const out: Record<string, FileEntry> = {};
    paths.forEach((p, i) => {
      const b = data.repository[`f${i}`];
      if (b)
        out[p] = {
          oid: b.oid,
          ...(b.text != null ? { text: b.text } : {}),
          binary: b.isBinary,
          size: b.byteSize,
        };
    });
    return out;
  }

  async fetchItems(
    headOid: string,
    ids: string[],
    onProgress?: (done: number, total: number) => void,
  ): Promise<Record<string, ItemDir>> {
    type Blob = {
      oid: string;
      text: string | null;
      isBinary: boolean;
      byteSize: number;
      isTruncated: boolean;
    };
    type Entry = {
      name: string;
      type: string;
      oid: string;
      object?: (Blob & { entries?: { name: string; type: string; oid: string }[] }) | null;
    };
    const out: Record<string, ItemDir> = {};
    let done = 0;
    for (let start = 0; start < ids.length; start += BATCH) {
      const chunk = ids.slice(start, start + BATCH);
      const fields = chunk
        .map(
          (
            id,
            i,
          ) => `d${i}: object(expression: ${JSON.stringify(`${headOid}:items/${id}`)}) { ... on Tree { oid entries { name type oid
            object { ... on Blob { oid text isBinary byteSize isTruncated } ... on Tree { entries { name type oid } } } } } }`,
        )
        .join('\n');
      const data = await this.gql<{
        repository: Record<string, { oid: string; entries: Entry[] } | null>;
      }>(
        `query($owner:String!,$name:String!){ repository(owner:$owner,name:$name){ ${fields} } }`,
        { owner: this.cfg.owner, name: this.cfg.repo },
      );
      chunk.forEach((id, i) => {
        const tree = data.repository[`d${i}`];
        if (!tree) return;
        const files: Record<string, FileEntry> = {};
        for (const e of tree.entries) {
          if (e.type === 'blob' && e.object) {
            const b = e.object;
            files[e.name] = {
              oid: e.oid,
              ...(b.text != null && !b.isTruncated ? { text: b.text } : {}),
              binary: b.isBinary,
              size: b.byteSize,
            };
          } else if (e.type === 'tree') {
            for (const sub of e.object?.entries ?? []) {
              if (sub.type === 'blob')
                files[`${e.name}/${sub.name}`] = { oid: sub.oid, binary: true };
            }
          }
        }
        out[id] = { treeOid: tree.oid, files };
      });
      done += chunk.length;
      onProgress?.(done, ids.length);
    }
    // Files GraphQL truncated (very large notes) — fetch them raw.
    for (const [id, dir] of Object.entries(out)) {
      for (const [name, f] of Object.entries(dir.files)) {
        if (!f.binary && f.text === undefined && /\.(md|json|ya?ml|txt)$/.test(name)) {
          const bytes = await this.readBinary(`items/${id}/${name}`);
          f.text = new TextDecoder().decode(bytes);
        }
      }
    }
    return out;
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const res = await this.f(
      `${API}/repos/${this.cfg.owner}/${this.cfg.repo}/contents/${encodePath(path)}?ref=${this.branch}`,
      {
        headers: this.headers({ Accept: 'application/vnd.github.raw+json' }),
      },
    );
    if (!res.ok) throw new GitHubError(`Could not read ${path} (${res.status})`, res.status);
    return new Uint8Array(await res.arrayBuffer());
  }

  async commit(
    expectedHeadOid: string | null,
    changes: FileChange[],
    message: string,
  ): Promise<CommitResult> {
    if (!changes.length) return { ok: true, headOid: expectedHeadOid ?? '' };
    try {
      if (expectedHeadOid === null) return await this.initialCommit(changes, message);
      const payload = changes.reduce((n, c) => n + ('contents' in c ? c.contents.length : 0), 0);
      if (payload > GRAPHQL_PAYLOAD_LIMIT)
        return await this.commitViaRest(expectedHeadOid, changes, message);
      const [headline, ...rest] = message.split('\n');
      const additions = changes
        .filter((c): c is Extract<FileChange, { contents: string }> => 'contents' in c)
        .map((c) => ({
          path: c.path,
          contents: c.encoding === 'base64' ? c.contents : utf8ToBase64(c.contents),
        }));
      const deletions = changes
        .filter((c): c is Extract<FileChange, { delete: true }> => 'delete' in c)
        .map((c) => ({ path: c.path }));
      const data = await this.gql<{ createCommitOnBranch: { commit: { oid: string } } }>(
        `mutation($input: CreateCommitOnBranchInput!){ createCommitOnBranch(input:$input){ commit { oid } } }`,
        {
          input: {
            branch: {
              repositoryNameWithOwner: `${this.cfg.owner}/${this.cfg.repo}`,
              branchName: this.branch,
            },
            expectedHeadOid,
            message: {
              headline: headline ?? 'update',
              ...(rest.length ? { body: rest.join('\n').trim() } : {}),
            },
            fileChanges: { additions, deletions },
          },
        },
      );
      return { ok: true, headOid: data.createCommitOnBranch.commit.oid };
    } catch (e) {
      return this.classify(e, expectedHeadOid);
    }
  }

  /** Any failure where the branch has moved is a conflict (re-fetch and re-apply). */
  private async classify(e: unknown, expected: string | null): Promise<CommitResult> {
    const message = e instanceof Error ? e.message : String(e);
    try {
      const idx = await this.index();
      if ((idx?.headOid ?? null) !== expected) return { ok: false, reason: 'conflict', message };
    } catch {
      /* fall through */
    }
    if (/expected|stale|not a fast forward|fast-forward|STALE_DATA/i.test(message))
      return { ok: false, reason: 'conflict', message };
    return { ok: false, reason: 'error', message };
  }

  /** An empty repo has no branch to commit on: create the first file via the Contents API. */
  private async initialCommit(changes: FileChange[], message: string): Promise<CommitResult> {
    const first = changes.find(
      (c): c is Extract<FileChange, { contents: string }> => 'contents' in c,
    );
    if (!first)
      return { ok: false, reason: 'error', message: 'Nothing to initialise the repository with' };
    await this.rest(
      `/repos/${this.cfg.owner}/${this.cfg.repo}/contents/${encodePath(first.path)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          message: 'init: library',
          content: first.encoding === 'base64' ? first.contents : utf8ToBase64(first.contents),
          branch: this.branch,
        }),
      },
    );
    const idx = await this.index();
    if (!idx) return { ok: false, reason: 'error', message: 'Repository still empty after init' };
    const rest = changes.filter((c) => c !== first);
    if (!rest.length) return { ok: true, headOid: idx.headOid };
    return this.commit(idx.headOid, rest, message);
  }

  /** Large payloads (dropped PDFs): blobs → tree → commit → fast-forward ref update. */
  private async commitViaRest(
    expected: string,
    changes: FileChange[],
    message: string,
  ): Promise<CommitResult> {
    const base = `/repos/${this.cfg.owner}/${this.cfg.repo}`;
    const parent = await this.rest<{ tree: { sha: string } }>(`${base}/git/commits/${expected}`);
    const tree: { path: string; mode: '100644'; type: 'blob'; sha: string | null }[] = [];
    for (const c of changes) {
      if ('delete' in c) {
        tree.push({ path: c.path, mode: '100644', type: 'blob', sha: null });
        continue;
      }
      const blob = await this.rest<{ sha: string }>(`${base}/git/blobs`, {
        method: 'POST',
        body: JSON.stringify({
          content: c.encoding === 'base64' ? c.contents : utf8ToBase64(c.contents),
          encoding: 'base64',
        }),
      });
      tree.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const newTree = await this.rest<{ sha: string }>(`${base}/git/trees`, {
      method: 'POST',
      body: JSON.stringify({ base_tree: parent.tree.sha, tree }),
    });
    const commit = await this.rest<{ sha: string }>(`${base}/git/commits`, {
      method: 'POST',
      body: JSON.stringify({ message, tree: newTree.sha, parents: [expected] }),
    });
    try {
      await this.rest(`${base}/git/refs/heads/${this.branch}`, {
        method: 'PATCH',
        body: JSON.stringify({ sha: commit.sha, force: false }),
      });
    } catch (e) {
      return this.classify(e, expected);
    }
    return { ok: true, headOid: commit.sha };
  }

  async history(path: string, limit = 30): Promise<CommitInfo[]> {
    const list = await this.rest<
      { sha: string; html_url: string; commit: { message: string; author?: { date?: string } } }[]
    >(
      `/repos/${this.cfg.owner}/${this.cfg.repo}/commits?path=${encodeURIComponent(path)}&sha=${this.branch}&per_page=${limit}`,
    );
    return list.map((c) => ({
      oid: c.sha,
      message: c.commit.message,
      date: c.commit.author?.date ?? '',
      url: c.html_url,
    }));
  }
}

function encodePath(p: string): string {
  return p.split('/').map(encodeURIComponent).join('/');
}
