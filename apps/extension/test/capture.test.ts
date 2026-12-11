// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildData, emptyBase, withPageHints, type Item } from '@smr/core';
import { keyForUrl, planCapture, savedKeys, snapshotPage } from '../src/capture';

const parseHtml = (html: string) => new DOMParser().parseFromString(html, 'text/html');

function page(head: string, body = '') {
  return {
    url: 'https://example.org/work',
    html: `<html><head>${head}</head><body>${body}</body></html>`,
  };
}

describe('planCapture', () => {
  it('saves arXiv, GitHub, YouTube and DOI links as they are', () => {
    for (const u of [
      'https://arxiv.org/abs/2406.09414v2',
      'https://github.com/colmap/colmap',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://doi.org/10.1109/CVPR.2016.90',
    ])
      expect(planCapture(u, page('<title>x</title>'), { parseHtml })).toEqual({ text: u });
  });

  it('saves a publisher page as the paper it names', () => {
    const arxiv = planCapture(
      'https://example.org/work',
      page('<meta name="citation_arxiv_id" content="2406.09414">'),
      { parseHtml },
    );
    expect(arxiv).toEqual({ text: '2406.09414' });
    const doi = planCapture(
      'https://example.org/work',
      page(
        '<meta name="citation_title" content="Deep Residual Learning"><meta name="citation_author" content="He, Kaiming"><meta name="DC.Identifier" content="doi:10.1109/CVPR.2016.90">',
      ),
      { parseHtml },
    );
    expect(doi.text).toBe('https://doi.org/10.1109/CVPR.2016.90');
    expect(doi.hints?.meta).toEqual({ title: 'Deep Residual Learning', authors: ['He, Kaiming'] });
  });

  it('keeps any other page, with what the page says about itself', () => {
    const p = planCapture(
      'https://vid2sim.example/',
      {
        url: 'https://vid2sim.example/',
        html: '<html><head><title>Vid2Sim: Realistic Simulation | Lab</title><meta property="og:description" content="Videos to sims."><meta property="og:image" content="/teaser.jpg"></head><body><a href="https://arxiv.org/abs/2501.06693"></a></body></html>',
      },
      { parseHtml },
    );
    expect(p.text).toBe('https://vid2sim.example/');
    expect(p.hints?.meta.title).toBe('Vid2Sim: Realistic Simulation');
    expect(p.hints?.meta.thumbnail).toBe('https://vid2sim.example/teaser.jpg');
    expect(p.hints?.paperHint).toBe('arxiv-2501.06693');
  });

  it('offers nothing for browser pages', () => {
    expect(planCapture('chrome://newtab/')).toEqual({ text: '' });
  });
});

describe('withPageHints', () => {
  it('replaces only a placeholder title and fills gaps', () => {
    const hints = {
      meta: { title: 'Real Title', description: 'About', thumbnail: 'https://x/t.png' },
    };
    const placeholder = withPageHints(
      { meta: { title: 'example.org/work', enrich: 'pending' }, sources: [] },
      hints,
    );
    expect(placeholder.meta).toMatchObject({ title: 'Real Title', description: 'About' });
    expect(placeholder.meta.enrich).toBeUndefined();
    expect(placeholder.sources).toEqual(['the page']);
    const real = withPageHints({ meta: { title: 'From arXiv' }, sources: ['arXiv'] }, hints);
    expect(real.meta.title).toBe('From arXiv');
    expect(real.meta.thumbnail).toBe('https://x/t.png');
  });
});

describe('saved keys', () => {
  it('cover the item, its URL forms and attached materials', () => {
    const data = buildData(emptyBase());
    const item = {
      id: 'arxiv-2406.09414',
      kind: 'paper',
      title: 'Depth Anything V2',
      url: 'https://arxiv.org/abs/2406.09414',
      pdf: 'https://arxiv.org/pdf/2406.09414v2',
      links: [{ type: 'code', url: 'https://github.com/DepthAnything/Depth-Anything-V2' }],
    } as unknown as Item;
    data.items.set(item.id, item);
    const keys = new Set(savedKeys(data));
    expect(keys.has(keyForUrl('https://arxiv.org/pdf/2406.09414v1')!)).toBe(true);
    expect(keys.has(keyForUrl('https://www.arxiv.org/html/2406.09414v2')!)).toBe(true);
    expect(keys.has(keyForUrl('https://github.com/DepthAnything/Depth-Anything-V2/')!)).toBe(true);
    expect(keys.has(keyForUrl('https://github.com/colmap/colmap')!)).toBe(false);
    expect(keyForUrl('about:blank')).toBeNull();
  });
});

describe('snapshotPage', () => {
  it('reads the title, meta tags and arXiv links only', () => {
    document.head.innerHTML =
      '<title>A "quoted" <page></title><meta name="citation_doi" content="10.1/abc"><style>.x{}</style>';
    document.body.innerHTML =
      '<p>private text</p><a href="https://arxiv.org/abs/1706.03762">paper</a><a href="https://example.org">other</a>';
    const snap = snapshotPage();
    expect(snap.html).toContain('citation_doi');
    expect(snap.html).toContain('arxiv.org/abs/1706.03762');
    expect(snap.html).not.toContain('private text');
    expect(snap.html).not.toContain('example.org');
    expect(parseHtml(snap.html).title).toBe('A "quoted" <page>');
  });
});
