import { describe, expect, it } from 'vitest';
import { canonicalize, extractUrls, normalizeUrl } from '../src/canonical';

// Sanitized fixture: well-known public examples, not anyone's personal reading list.
describe('canonicalize', () => {
  it('maps every arXiv URL form to one id and pins the version for the PDF', () => {
    const forms = [
      'https://arxiv.org/abs/1706.03762',
      'https://arxiv.org/pdf/1706.03762',
      'https://arxiv.org/pdf/1706.03762v7',
      'https://arxiv.org/pdf/1706.03762v7.pdf',
      'https://arxiv.org/html/1706.03762v7',
      'http://export.arxiv.org/abs/1706.03762',
      'https://www.alphaxiv.org/abs/1706.03762',
      'https://huggingface.co/papers/1706.03762',
      'arxiv.org/pdf/1706.03762.',
      'arXiv:1706.03762',
      '1706.03762',
      'https://doi.org/10.48550/arXiv.1706.03762',
    ];
    const ids = new Set(forms.map((f) => canonicalize(f).id));
    expect([...ids]).toEqual(['arxiv-1706.03762']);
    const c = canonicalize('https://arxiv.org/html/1706.03762v7');
    expect(c.kind).toBe('paper');
    expect(c.url).toBe('https://arxiv.org/abs/1706.03762');
    expect(c.pdf).toBe('https://arxiv.org/pdf/1706.03762v7');
    expect(c.ids).toEqual({ arxiv: '1706.03762', arxivVersion: 7 });
  });

  it('handles five-digit and old-style arXiv ids', () => {
    expect(canonicalize('https://arxiv.org/abs/2501.12345v2').id).toBe('arxiv-2501.12345');
    expect(canonicalize('https://arxiv.org/abs/hep-th/9901001').id).toBe('arxiv-hep-th_9901001');
  });

  it('recognises GitHub repos regardless of trailing paths and case', () => {
    const a = canonicalize('https://github.com/pytorch/pytorch/');
    const b = canonicalize('https://github.com/PyTorch/pytorch/tree/main/torch');
    const c = canonicalize('https://github.com/pytorch/pytorch.git');
    expect(a.id).toBe('gh-pytorch-pytorch');
    expect(b.id).toBe(a.id);
    expect(c.id).toBe(a.id);
    expect(a.kind).toBe('repo');
    expect(a.ids.github).toBe('pytorch/pytorch');
  });

  it('recognises YouTube links in all common forms', () => {
    const forms = [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ?si=abcdef',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=42',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
    ];
    expect(new Set(forms.map((f) => canonicalize(f).id))).toEqual(new Set(['yt-dQw4w9WgXcQ']));
    expect(canonicalize(forms[0]!).kind).toBe('video');
  });

  it('extracts DOIs from doi.org and publisher paths', () => {
    const a = canonicalize('https://doi.org/10.1038/nature14539');
    const b = canonicalize('https://www.nature.com/articles/10.1038/nature14539');
    expect(a.id).toBe(b.id);
    expect(a.ids.doi).toBe('10.1038/nature14539');
    expect(
      canonicalize(
        'https://www.annualreviews.org/content/journals/10.1146/annurev-example-010101-010101',
      ).ids.doi,
    ).toBe('10.1146/annurev-example-010101-010101');
  });

  it('takes the title from ResearchGate slugs', () => {
    const c = canonicalize(
      'https://www.researchgate.net/publication/123456789_A_Study_of_Things_in_Robotics',
    );
    expect(c.id).toBe('rg-123456789');
    expect(c.kind).toBe('paper');
    expect(c.titleHint).toBe('A Study of Things in Robotics');
  });

  it('normalizes generic pages: tracking params, www, trailing slash, fragments', () => {
    const a = canonicalize(
      'https://www.example.com/blog/post/?utm_source=x&ncid=so-123&es_id=abc#section',
    );
    const b = canonicalize('http://example.com/blog/post');
    expect(a.id).toBe(b.id);
    expect(a.url).toBe('https://example.com/blog/post');
    expect(a.kind).toBe('page');
  });

  it('treats stray PDFs as papers and short links as needing resolution', () => {
    const p = canonicalize('https://www.cs.example.edu/~someone/papers/great_dataset.pdf');
    expect(p.kind).toBe('paper');
    expect(p.pdf).toBe('https://cs.example.edu/~someone/papers/great_dataset.pdf');
    expect(p.titleHint).toBe('great dataset');
    expect(canonicalize('https://lnkd.in/p/abc123').shortLink).toBe(true);
  });

  it('keeps meaningful query params and sorts them', () => {
    expect(normalizeUrl('https://site.org/page?b=2&a=1&utm_medium=email')).toBe(
      'https://site.org/page?a=1&b=2',
    );
  });
});

describe('extractUrls', () => {
  it('finds links in prose and strips trailing punctuation', () => {
    expect(
      extractUrls('see https://arxiv.org/pdf/2301.00001. and (https://github.com/a/b).'),
    ).toEqual(['https://arxiv.org/pdf/2301.00001', 'https://github.com/a/b']);
  });

  it('drops share tracking that could identify the sharer', () => {
    const c = canonicalize(
      'https://www.linkedin.com/posts/someone_a-post-share-123-AbCd/?utm_source=social_share_send&rcm=ACoAAAxyz&utm_campaign=copy_link',
    );
    expect(c.url).toBe('https://linkedin.com/posts/someone_a-post-share-123-AbCd');
    expect(canonicalize('https://example.com/a?rcm=1&id=7').url).toBe('https://example.com/a?id=7');
  });
});
