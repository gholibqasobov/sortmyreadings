import { describe, expect, it } from 'vitest';
import { parseItem, serializeItem } from '../src/frontmatter';
import { applyOp, buildData, computeChanges, emptyBase, type Op } from '../src/library';
import { addNode, deleteNode, flatten, mergeNodes, moveNode } from '../src/taxonomy';
import type { Item } from '../src/schema';
import { ItemMeta } from '../src/schema';

const item = (over: Partial<Item> = {}): Item => ({
  ...ItemMeta.parse({
    id: 'arxiv-1706.03762',
    kind: 'paper',
    title: 'Attention Is All You Need',
    addedAt: '2026-10-13T12:00:00.000Z',
  }),
  summary: '',
  ...over,
});

let n = 0;
const op = (o: Record<string, unknown>): Op =>
  ({ opId: `op${n++}`, ts: new Date().toISOString(), ...o }) as Op;

describe('frontmatter', () => {
  it('round-trips an item with a multi-line summary and nested fields', () => {
    const it0 = item({
      authors: ['A. Vaswani', 'N. Shazeer'],
      year: 2017,
      ids: { arxiv: '1706.03762', arxivVersion: 7 },
      links: [{ type: 'code', url: 'https://github.com/x/y', stars: 10 }],
      placements: ['models-transformers'],
      tags: ['transformer'],
      abstract: 'The dominant sequence transduction models: "quoted" & colons: here',
      summary: 'Line one.\n\n- bullet: with colon\n- second',
      priority: 'must-read',
    });
    const text = serializeItem(it0);
    expect(text.startsWith('---\nid: arxiv-1706.03762\nkind: paper\n')).toBe(true);
    expect(text).not.toContain('figures:'); // empty arrays are omitted
    const back = parseItem(text);
    expect(back).toEqual(it0);
  });

  it('salvages files with invalid fields instead of failing', () => {
    const back = parseItem(
      '---\nid: x\nkind: paper\ntitle: T\naddedAt: 2026-01-01\nyear: not-a-year\n---\nhello',
    );
    expect(back.title).toBe('T');
    expect(back.year).toBeUndefined();
    expect(back.summary).toBe('hello');
  });
});

describe('taxonomy', () => {
  it('adds, limits depth to 3, moves, merges and deletes', () => {
    let tax: ReturnType<typeof flatten>[number]['node'][] = [];
    const a = addNode({ areas: tax }, null, { name: 'World Models' });
    expect(a.id).toBe('world-models');
    const c = addNode(a.tax, a.id, { name: 'Belief-based' });
    const s = addNode(c.tax, c.id, { name: 'LLM agents' });
    expect(() => addNode(s.tax, s.id, { name: 'too deep' })).toThrow(/3 levels/);
    const b = addNode(s.tax, null, { name: 'Navigation' });
    expect(flatten(b.tax).map((f) => f.depth)).toEqual([0, 1, 2, 0]);
    // areas get distinct colors
    expect(b.tax.areas[0]!.color).not.toBe(b.tax.areas[1]!.color);
    const moved = moveNode(b.tax, c.id, b.id);
    expect(flatten(moved).find((f) => f.node.id === c.id)!.parentId).toBe(b.id);
    const merged = mergeNodes(b.tax, c.id, b.id);
    expect(merged.rewrite.get(c.id)).toBe(b.id);
    const del = deleteNode(b.tax, a.id);
    expect(del.removed.has(s.id)).toBe(true);
    tax = del.tax.areas;
    expect(tax.map((x) => x.id)).toEqual(['navigation']);
  });
});

describe('ops', () => {
  it('re-adding the same paper merges placements, tags and links', () => {
    const d = buildData(emptyBase());
    applyOp(d, op({ t: 'item.add', item: item({ placements: ['a'], tags: ['x'] }) }));
    applyOp(
      d,
      op({
        t: 'item.add',
        item: item({
          placements: ['b'],
          tags: ['y'],
          links: [{ type: 'code', url: 'https://github.com/x/y' }],
        }),
      }),
    );
    const it = d.items.get('arxiv-1706.03762')!;
    expect(it.placements).toEqual(['a', 'b']);
    expect(it.tags).toEqual(['x', 'y']);
    expect(it.links).toHaveLength(1);
  });

  it('attaching a repo to a paper moves it into materials and deletes the repo item', () => {
    const d = buildData(emptyBase());
    applyOp(d, op({ t: 'item.add', item: item() }));
    const repo = item({
      id: 'gh-x-y',
      kind: 'repo',
      title: 'x/y',
      url: 'https://github.com/x/y',
      links: [{ type: 'code', url: 'https://github.com/x/y', stars: 42 }],
      sourceNote: 'code!',
    });
    applyOp(d, op({ t: 'item.add', item: repo }));
    const dirty = applyOp(
      d,
      op({ t: 'item.attach', id: 'gh-x-y', to: 'arxiv-1706.03762', linkType: 'code' }),
    );
    expect(d.items.has('gh-x-y')).toBe(false);
    expect(d.items.get('arxiv-1706.03762')!.links).toEqual([
      { type: 'code', url: 'https://github.com/x/y', stars: 42 },
    ]);
    expect(d.items.get('arxiv-1706.03762')!.sourceNote).toBe('code!');
    expect(dirty.has('items/gh-x-y')).toBe(true);
  });

  it('deleting a category moves its items up to the parent', () => {
    const d = buildData(emptyBase());
    applyOp(d, op({ t: 'tax.add', parentId: null, node: { id: 'area', name: 'Area' } }));
    applyOp(d, op({ t: 'tax.add', parentId: 'area', node: { id: 'cat', name: 'Cat' } }));
    applyOp(d, op({ t: 'item.add', item: item({ placements: ['cat'] }) }));
    applyOp(d, op({ t: 'tax.delete', id: 'cat' }));
    expect(d.items.get('arxiv-1706.03762')!.placements).toEqual(['area']);
  });

  it('computes minimal file changes, including folder deletes as file deletes', () => {
    const base = emptyBase();
    base.headOid = 'h1';
    base.items['arxiv-1706.03762'] = {
      treeOid: 't1',
      files: {
        'item.md': { oid: 'b1', text: serializeItem(item()) },
        'notes.md': { oid: 'b2', text: 'n\n' },
        'assets/a.webp': { oid: 'b3', binary: true },
      },
    };
    const d = buildData(base);
    const dirty = applyOp(
      d,
      op({ t: 'item.patch', id: 'arxiv-1706.03762', set: { title: 'Attention Is All You Need' } }),
    );
    expect(computeChanges(base, d, dirty)).toEqual([]); // no-op patch → no commit
    const del = applyOp(d, op({ t: 'item.delete', id: 'arxiv-1706.03762' }));
    const changes = computeChanges(base, d, del);
    expect(changes.map((c) => c.path).sort()).toEqual([
      'items/arxiv-1706.03762/assets/a.webp',
      'items/arxiv-1706.03762/item.md',
      'items/arxiv-1706.03762/notes.md',
    ]);
  });
});
