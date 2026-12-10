import type { ItemIds, ItemKind } from './schema';
import { hash36, slugify } from './ids';

/**
 * Result of canonicalizing a raw link. The `id` is deterministic: the same paper
 * pasted as /abs/, /pdf/, /html/, with or without a version, maps to one id —
 * that is how duplicates are prevented by construction.
 */
export interface Canonical {
  id: string;
  kind: ItemKind;
  /** Normalized, human-friendly URL to store and open. */
  url: string;
  ids: ItemIds;
  /** Direct PDF link when one is known from the URL alone. */
  pdf?: string;
  /** Title guessed from the URL itself (e.g. ResearchGate slugs, file names). */
  titleHint?: string;
  /** True for link shorteners that must be resolved before they mean anything. */
  shortLink?: boolean;
}

const TRACKING_PARAMS = new Set([
  'ncid',
  'es_id',
  'si',
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'ref',
  'ref_src',
  'ref_url',
  'source',
  'spm',
  'share',
  'feature',
  'trk',
  'trackingid',
  'lipi',
  'originalsubdomain',
  'cmp',
  'cid',
  '_hsenc',
  '_hsmi',
  'hsctatracking',
  'pp',
  'rcm',
  'xmt',
  'igsh',
  's_cid',
]);

const NEW_ARXIV = /(\d{4}\.\d{4,5})(v(\d+))?/;
const OLD_ARXIV = /([a-z-]+(?:\.[A-Z]{2})?\/\d{7})(v(\d+))?/;

/** Find a URL-ish string inside free text and return all candidates, in order. */
export function extractUrls(text: string): string[] {
  const out: string[] = [];
  const re = /\bhttps?:\/\/[^\s<>"'`]+|\b(?:www\.)[a-z0-9-]+\.[a-z]{2,}[^\s<>"'`]*/gi;
  for (const m of text.matchAll(re)) {
    let u = m[0];
    u = stripTrailingPunct(u);
    if (!/^https?:/i.test(u)) u = 'https://' + u;
    out.push(u);
  }
  return out;
}

/** Bare arXiv ids like "2406.09414" or "arXiv:2406.09414v2" typed without a URL. */
export function extractBareArxiv(text: string): string | undefined {
  const m = text.trim().match(/^(?:arxiv:\s*)?(\d{4}\.\d{4,5})(v\d+)?$/i);
  return m ? m[1] : undefined;
}

function stripTrailingPunct(u: string): string {
  // Trailing punctuation from prose ("see https://x.org/abc.") is never part of the link.
  let s = u.replace(/[.,;:!?'"»”’]+$/g, '');
  // Balance parentheses: drop a trailing ")" that has no opening partner.
  while (s.endsWith(')') && (s.match(/\(/g)?.length ?? 0) < (s.match(/\)/g)?.length ?? 0)) {
    s = s.slice(0, -1);
  }
  return s;
}

export function arxivIdFromString(s: string): { id: string; version?: number } | undefined {
  const m = s.match(NEW_ARXIV);
  if (m) return { id: m[1]!, ...(m[3] ? { version: Number(m[3]) } : {}) };
  const o = s.match(OLD_ARXIV);
  if (o) return { id: o[1]!, ...(o[3] ? { version: Number(o[3]) } : {}) };
  return undefined;
}

export function arxivItemId(arxivId: string): string {
  return 'arxiv-' + arxivId.replace(/\//g, '_');
}

export function arxivAbsUrl(id: string): string {
  return `https://arxiv.org/abs/${id}`;
}

export function arxivPdfUrl(id: string, version?: number): string {
  return `https://arxiv.org/pdf/${id}${version ? `v${version}` : ''}`;
}

export function doiItemId(doi: string): string {
  return 'doi-' + slugify(doi.toLowerCase().replace(/^10\./, '10-'), 80);
}

function normalizeDoi(doi: string): string {
  return decodeURIComponent(doi)
    .replace(/[.,;)]+$/, '')
    .toLowerCase();
}

/** Normalize a generic web URL: lowercase host, no www, no tracking params, no fragment. */
export function normalizeUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(stripTrailingPunct(raw.trim()));
  } catch {
    return raw.trim();
  }
  u.hash = '';
  u.hostname = u.hostname
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/^m\./, '');
  if (
    (u.protocol === 'https:' && u.port === '443') ||
    (u.protocol === 'http:' && u.port === '80')
  ) {
    u.port = '';
  }
  if (u.protocol === 'http:') u.protocol = 'https:';
  const keep: [string, string][] = [];
  // Social posts: every query parameter is share tracking (and may identify the sharer).
  const dropAll = /(^|\.)(linkedin\.com|x\.com|twitter\.com|instagram\.com|threads\.net)$/.test(
    u.hostname,
  );
  for (const [k, v] of u.searchParams) {
    if (dropAll) continue;
    const kl = k.toLowerCase();
    if (kl.startsWith('utm_') || TRACKING_PARAMS.has(kl)) continue;
    keep.push([k, v]);
  }
  keep.sort((a, b) => a[0].localeCompare(b[0]));
  u.search = keep.length ? '?' + new URLSearchParams(keep).toString() : '';
  let s = u.toString();
  if (s.endsWith('/') && u.pathname !== '/') s = s.slice(0, -1);
  if (u.pathname === '/' && !u.search) s = s.replace(/\/$/, '');
  return s;
}

function fileTitle(pathname: string): string | undefined {
  const last = decodeURIComponent(pathname.split('/').filter(Boolean).pop() ?? '');
  const base = last.replace(/\.pdf$/i, '');
  if (!base || /^\d+$/.test(base)) return undefined;
  return base.replace(/[_-]+/g, ' ').trim();
}

/**
 * Canonicalize anything a user might paste: arXiv (abs/pdf/html, any version, alphaxiv,
 * HF papers, ar5iv), DOIs (doi.org and publisher paths), GitHub repos, YouTube videos,
 * ResearchGate/OpenReview papers, stray PDFs, and generic pages.
 */
export function canonicalize(raw: string): Canonical {
  const input = stripTrailingPunct(raw.trim());

  const bare = extractBareArxiv(input);
  if (bare) return fromArxiv(bare);

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : 'https://' + input);
  } catch {
    // Not a URL at all — caller should treat it as a note.
    const id = 'web-' + hash36(input);
    return { id, kind: 'page', url: input, ids: {} };
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const path = decodeURIComponent(url.pathname);

  // ---- arXiv and arXiv mirrors
  if (
    host === 'arxiv.org' ||
    host === 'export.arxiv.org' ||
    host === 'ar5iv.labs.arxiv.org' ||
    host === 'ar5iv.org' ||
    host === 'alphaxiv.org' ||
    host === 'arxiv-sanity-lite.com' ||
    (host === 'huggingface.co' && path.startsWith('/papers/')) ||
    host === 'chatpaper.com' ||
    host === 'paperswithcode.com'
  ) {
    const a = arxivIdFromString(path);
    if (a) return fromArxiv(a.id, a.version);
  }

  // ---- DOIs
  if (host === 'doi.org' || host === 'dx.doi.org') {
    const doi = normalizeDoi(path.replace(/^\//, ''));
    return fromDoi(doi);
  }
  const doiInPath = path.match(/(?:^|\/)(10\.\d{4,9}\/[^\s?#]+)/);
  if (doiInPath && /\/(doi|content|article|articles|abs|full|pdf|epdf|journals)\//.test(path)) {
    let doi = normalizeDoi(doiInPath[1]!);
    doi = doi.replace(/\/(full|abstract|pdf|epdf)$/, '');
    if (/^10\.48550\/arxiv\./.test(doi)) return fromArxiv(doi.replace(/^10\.48550\/arxiv\./, ''));
    return fromDoi(doi);
  }

  // ---- GitHub repositories (not GitHub Pages sites)
  if (host === 'github.com') {
    const parts = path.split('/').filter(Boolean);
    const reserved = new Set([
      'orgs',
      'settings',
      'topics',
      'marketplace',
      'features',
      'about',
      'sponsors',
      'collections',
      'explore',
      'login',
      'notifications',
    ]);
    if (parts.length >= 2 && !reserved.has(parts[0]!)) {
      const owner = parts[0]!.toLowerCase();
      const repo = parts[1]!.replace(/\.git$/, '').toLowerCase();
      const gh = `${owner}/${repo}`;
      return {
        id: `gh-${slugify(owner, 40)}-${slugify(repo, 60)}`,
        kind: 'repo',
        url: `https://github.com/${parts[0]}/${parts[1]!.replace(/\.git$/, '')}`,
        ids: { github: gh },
      };
    }
  }

  // ---- YouTube
  const yt = youtubeId(url, host);
  if (yt) {
    return {
      id: `yt-${yt}`,
      kind: 'video',
      url: `https://www.youtube.com/watch?v=${yt}`,
      ids: { youtube: yt },
    };
  }

  // ---- ResearchGate publications: the URL slug is the title
  if (host === 'researchgate.net') {
    const m = path.match(/\/publication\/(\d+)_([^/]+)/);
    if (m) {
      return {
        id: `rg-${m[1]}`,
        kind: 'paper',
        url: `https://www.researchgate.net/publication/${m[1]}_${m[2]}`,
        ids: {},
        titleHint: m[2]!.replace(/_/g, ' '),
      };
    }
  }

  // ---- OpenReview
  if (host === 'openreview.net') {
    const id = url.searchParams.get('id');
    if (id) {
      return {
        id: `openreview-${slugify(id, 40)}`,
        kind: 'paper',
        url: `https://openreview.net/forum?id=${id}`,
        pdf: `https://openreview.net/pdf?id=${id}`,
        ids: {},
      };
    }
  }

  const normalized = normalizeUrl(url.toString());
  const isShort = [
    'lnkd.in',
    't.co',
    'bit.ly',
    'tinyurl.com',
    'goo.gl',
    'ow.ly',
    'buff.ly',
    'dlvr.it',
  ].includes(host);

  // ---- Stray PDFs on lab / personal pages
  if (/\.pdf$/i.test(path)) {
    const titleHint = fileTitle(path);
    return {
      id: `pdf-${slugify(host.split('.')[0] ?? 'pdf', 20)}-${hash36(normalized)}`,
      kind: 'paper',
      url: normalized,
      pdf: normalized,
      ids: {},
      ...(titleHint ? { titleHint } : {}),
    };
  }

  const hostSlug = slugify(host.replace(/\.(com|org|io|ai|net|dev|edu)$/, ''), 24);
  return {
    id: `web-${hostSlug}-${hash36(normalized)}`,
    kind: 'page',
    url: normalized,
    ids: {},
    ...(isShort ? { shortLink: true } : {}),
  };
}

function youtubeId(url: URL, host: string): string | undefined {
  if (host === 'youtu.be') return url.pathname.split('/').filter(Boolean)[0];
  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    const v = url.searchParams.get('v');
    if (v) return v;
    const m = url.pathname.match(/\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{6,})/);
    if (m) return m[1];
  }
  return undefined;
}

export function fromArxiv(id: string, version?: number): Canonical {
  return {
    id: arxivItemId(id),
    kind: 'paper',
    url: arxivAbsUrl(id),
    pdf: arxivPdfUrl(id, version),
    ids: { arxiv: id, ...(version ? { arxivVersion: version } : {}) },
  };
}

function fromDoi(doi: string): Canonical {
  if (/^10\.48550\/arxiv\./.test(doi)) return fromArxiv(doi.replace(/^10\.48550\/arxiv\./, ''));
  return { id: doiItemId(doi), kind: 'paper', url: `https://doi.org/${doi}`, ids: { doi } };
}

/** A guess for the year from a new-style arXiv id (YYMM.xxxxx). */
export function yearFromArxiv(id: string | undefined): number | undefined {
  const m = id?.match(/^(\d{2})(\d{2})\.\d{4,5}$/);
  if (!m) return undefined;
  return 2000 + Number(m[1]);
}

/** Is this a host that serves CORS-friendly HTML we can read (GitHub Pages sites)? */
export function isGithubPagesHost(url: string): boolean {
  try {
    return new URL(url).hostname.endsWith('.github.io');
  } catch {
    return false;
  }
}
