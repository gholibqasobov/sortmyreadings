import { describe, expect, it } from 'vitest';
import { citationEdges, frontier } from '../src/graph';
import { applyOp, buildData, emptyBase, type Op } from '../src/library';
import { ItemMeta, type Item } from '../src/schema';

const mk = (id: string, title: string, ids: Item['ids'] = {}): Item => ({
  ...ItemMeta.parse({ id, kind: 'paper', title, addedAt: '2026-01-01T00:00:00.000Z', ids }),
  summary: '',
});
let n = 0;
const op = (o: Record<string, unknown>): Op => ({ opId: `g${n++}`, ts: '', ...o }) as Op;

describe('citationEdges', () => {
  it('links papers by arXiv id, DOI and (fuzzy) title, plus [[mentions]] in notes', () => {
    const d = buildData(emptyBase());
    applyOp(
      d,
      op({
        t: 'item.add',
        item: mk('arxiv-1', 'A New Simulator for Urban Robots', { arxiv: '2401.00001' }),
      }),
    );
    applyOp(
      d,
      op({
        t: 'item.add',
        item: mk('doi-x', 'Classic Structure from Motion Revisited', { doi: '10.1/x' }),
      }),
    );
    applyOp(
      d,
      op({
        t: 'item.add',
        item: mk('arxiv-3', 'Learning to Drive by Cheating with Privileged Agents', {
          arxiv: '2401.00003',
        }),
      }),
    );
    applyOp(d, op({ t: 'item.add', item: mk('arxiv-4', 'Citing Paper', { arxiv: '2401.00004' }) }));
    applyOp(
      d,
      op({
        t: 'refs.set',
        id: 'arxiv-4',
        data: {
          refs: [
            { arxiv: '2401.00001' },
            { doi: '10.1/X' },
            {
              title:
                'D. Chen et al. Learning to drive by cheating with privileged agents. In CoRL, 2019',
            },
            { arxiv: '9999.99999', title: 'Not in library' },
          ],
        },
      }),
    );
    applyOp(d, op({ t: 'notes.set', id: 'arxiv-1', text: 'compare with [[doi-x|SfM]]' }));
    const edges = citationEdges(d);
    expect(
      edges
        .filter((e) => e.kind === 'cites')
        .map((e) => e.target)
        .sort(),
    ).toEqual(['arxiv-1', 'arxiv-3', 'doi-x']);
    expect(edges.find((e) => e.kind === 'mentions')).toEqual({
      source: 'arxiv-1',
      target: 'doi-x',
      kind: 'mentions',
    });
    expect(frontier(d, 1)[0]!.arxiv).toBe('9999.99999');
  });
});

describe('frontier', () => {
  it('merges the same unsaved paper cited by arXiv id, DOI or only by title', () => {
    const d = buildData(emptyBase());
    for (const k of ['a', 'b', 'c', 'd'])
      applyOp(d, op({ t: 'item.add', item: mk(`arxiv-${k}`, `Paper ${k} about robots`) }));
    const refs = {
      'arxiv-a': [{ arxiv: '1706.03762', title: 'Attention is all you need' }],
      'arxiv-b': [{ title: 'Attention Is All You Need' }],
      'arxiv-c': [{ doi: '10.5555/attn', title: 'attention is all you need' }],
      'arxiv-d': [{ doi: '10.5555/ATTN' }, { title: 'Something cited once only here' }],
    };
    for (const [id, list] of Object.entries(refs))
      applyOp(d, op({ t: 'refs.set', id, data: { refs: list } }));
    const f = frontier(d, 2);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({
      key: 'arxiv:1706.03762',
      arxiv: '1706.03762',
      doi: '10.5555/attn',
      title: 'Attention Is All You Need',
      count: 4,
    });
  });
});
