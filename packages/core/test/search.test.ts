import { describe, expect, it } from 'vitest';
import { buildSearchIndex, suggestPlacementsForText, suggestTagsForText } from '../src/search';
import { applyOp, buildData, emptyBase, type Op } from '../src/library';
import { ItemMeta, type Item } from '../src/schema';

let n = 0;
const op = (o: Record<string, unknown>): Op => ({ opId: `s${n++}`, ts: '', ...o }) as Op;
const mk = (
  id: string,
  title: string,
  abstract: string,
  placements: string[],
  tags: string[] = [],
): Item => ({
  ...ItemMeta.parse({
    id,
    kind: 'paper',
    title,
    abstract,
    placements,
    tags,
    addedAt: '2026-01-01T00:00:00.000Z',
  }),
  summary: '',
});

function lib() {
  const d = buildData(emptyBase());
  applyOp(d, op({ t: 'tax.add', parentId: null, node: { id: 'depth', name: 'Depth estimation' } }));
  applyOp(d, op({ t: 'tax.add', parentId: null, node: { id: 'wm', name: 'World models' } }));
  applyOp(
    d,
    op({ t: 'tag.upsert', tag: { id: 'rl', label: 'RL', color: 'orange', group: 'method' } }),
  );
  applyOp(
    d,
    op({ t: 'tag.upsert', tag: { id: 'mono', label: 'Monocular', color: 'teal', group: 'other' } }),
  );
  applyOp(
    d,
    op({
      t: 'item.add',
      item: mk(
        'a',
        'Monocular depth estimation with transformers',
        'We present a model for monocular depth estimation from a single image.',
        ['depth'],
        ['mono'],
      ),
    }),
  );
  applyOp(
    d,
    op({
      t: 'item.add',
      item: mk(
        'b',
        'Dreaming agents',
        'We present a world model trained with reinforcement learning in imagination.',
        ['wm'],
        ['rl'],
      ),
    }),
  );
  return d;
}

describe('suggestions without AI', () => {
  it('votes by topical overlap, not by shared boilerplate words', () => {
    const d = lib();
    const ms = buildSearchIndex(d);
    const text =
      'Depth Anything: we present a foundation model for robust monocular depth estimation in the wild';
    expect(suggestPlacementsForText(d, text, ms)).toEqual(['depth']);
    expect(suggestTagsForText(d, text, ms)).toEqual(['mono']);
  });

  it('suggests nothing when only generic words overlap', () => {
    const d = lib();
    const ms = buildSearchIndex(d);
    expect(suggestPlacementsForText(d, 'We present a new approach for the task', ms)).toEqual([]);
  });
});
