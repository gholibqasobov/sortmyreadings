import { describe, expect, it } from 'vitest';
import { SyncEngine } from '../src/engine';
import { MemoryRemote } from '../src/memory';
import { ItemMeta, type Item } from '../src/schema';
import { serializeTaxonomy } from '../src/frontmatter';

const mk = (id: string, title: string): Item => ({
  ...ItemMeta.parse({ id, kind: 'paper', title, addedAt: '2026-10-13T12:00:00.000Z' }),
  summary: '',
});

async function seeded() {
  const remote = new MemoryRemote('test');
  await remote.commit(
    null,
    [
      {
        path: 'taxonomy.yaml',
        contents: serializeTaxonomy({ areas: [{ id: 'wm', name: 'World Models' }] }),
      },
    ],
    'init',
  );
  return remote;
}

describe('SyncEngine', () => {
  it('commits queued edits as one commit and adopts the result', async () => {
    const remote = await seeded();
    const e = new SyncEngine({ remote, debounceMs: 10_000 });
    await e.start();
    e.dispatch([
      { t: 'item.add', item: mk('arxiv-1', 'One') },
      { t: 'notes.set', id: 'arxiv-1', text: 'hello' },
    ]);
    expect(e.data.items.get('arxiv-1')!.title).toBe('One'); // optimistic
    await e.flush();
    expect(e.pendingOps).toHaveLength(0);
    expect(remote.peek('items/arxiv-1/notes.md')).toBe('hello\n');
    expect(remote.peek('items/arxiv-1/item.md')).toContain('title: One');
    e.dispose();
  });

  it('merges concurrent edits from two devices without losing either', async () => {
    const remote = await seeded();
    const a = new SyncEngine({ remote, debounceMs: 10_000 });
    const b = new SyncEngine({ remote, debounceMs: 10_000 });
    await a.start();
    a.dispatch({ t: 'item.add', item: mk('arxiv-1', 'One') });
    await a.flush();
    await b.start();
    expect(b.data.items.get('arxiv-1')?.title).toBe('One');

    // Both edit different fields of the same item, and B adds a category, without syncing.
    a.dispatch({ t: 'item.patch', id: 'arxiv-1', set: { tags: ['rl'] } });
    b.dispatch({ t: 'item.patch', id: 'arxiv-1', set: { priority: 'must-read' } });
    b.dispatch({ t: 'tax.add', parentId: 'wm', node: { id: 'wm-belief', name: 'Belief-based' } });
    await a.flush();
    await b.flush(); // conflicts → refetch → re-apply → commit

    const c = new SyncEngine({ remote });
    await c.start();
    const it1 = c.data.items.get('arxiv-1')!;
    expect(it1.tags).toEqual(['rl']);
    expect(it1.priority).toBe('must-read');
    expect(c.data.taxonomy.areas[0]!.children?.[0]?.name).toBe('Belief-based');
    [a, b, c].forEach((x) => x.dispose());
  });

  it('keeps edits queued while offline and replays them later', async () => {
    const remote = await seeded();
    const e = new SyncEngine({ remote, debounceMs: 10_000 });
    await e.start();
    const realCommit = remote.commit.bind(remote);
    remote.commit = async () => ({ ok: false, reason: 'error', message: 'network down' });
    e.dispatch({ t: 'item.add', item: mk('arxiv-2', 'Two') });
    await e.flush();
    expect(e.syncStatus.phase).toBe('error');
    expect(e.pendingOps).toHaveLength(1);
    remote.commit = realCommit;
    await e.flush();
    expect(e.pendingOps).toHaveLength(0);
    expect(remote.peek('items/arxiv-2/item.md')).toContain('Two');
    e.dispose();
  });

  it('coalesces rapid note typing into one pending op', async () => {
    const remote = await seeded();
    const e = new SyncEngine({ remote, debounceMs: 10_000 });
    await e.start();
    e.dispatch({ t: 'item.add', item: mk('arxiv-3', 'Three') });
    for (const t of ['a', 'ab', 'abc'])
      e.dispatch({ t: 'notes.set', id: 'arxiv-3', text: t }, { typing: true });
    expect(e.pendingOps).toHaveLength(2);
    expect(e.data.notes.get('arxiv-3')).toBe('abc');
    e.dispose();
  });
});
