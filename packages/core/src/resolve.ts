import {
  arxivPdfUrl,
  canonicalize,
  isGithubPagesHost,
  yearFromArxiv,
  type Canonical,
} from './canonical';
import type { Figure, ItemLink, ItemMeta, Ref } from './schema';

/**
 * Metadata resolvers. All of them use sources that allow browser (CORS) requests:
 * arXiv HTML, Hugging Face Papers, OpenAlex, Crossref, GitHub API, YouTube oEmbed and
 * GitHub Pages project sites. Each step only fills fields that are still empty.
 */

export type Fetcher = typeof fetch;

export interface ResolveOptions {
  fetch?: Fetcher;
  openAlexKey?: string;
  githubToken?: string;
  signal?: AbortSignal;
  /** Parse HTML → Document. Defaults to the browser DOMParser. */
  parseHtml?: (html: string) => Document;
}

export interface Resolved {
  meta: Partial<ItemMeta>;
  refs?: Ref[];
  refsSource?: string;
  /** Canonical id of a paper this page/repo/video belongs to (from arXiv links in it). */
  paperHint?: string;
  /** Where data came from, for the UI. */
  sources: string[];
}

const UA_HEADERS: Record<string, string> = { Accept: 'application/json' };

/**
 * Drop onclick="…" and friends from fetched pages before parsing. Reading metadata never needs
 * them, and under the app's strict Content-Security-Policy merely parsing them logs violations.
 */
export function stripInlineHandlers(html: string): string {
  return html.replace(/<[a-z][^>]*>/gi, (tag) =>
    tag.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, ''),
  );
}

function htmlParser(opts: ResolveOptions): (html: string) => Document {
  if (opts.parseHtml) return opts.parseHtml;
  if (typeof DOMParser !== 'undefined') {
    const p = new DOMParser();
    return (html) => p.parseFromString(stripInlineHandlers(html), 'text/html');
  }
  throw new Error('No HTML parser available');
}

async function getJson<T>(
  url: string,
  opts: ResolveOptions,
  headers: Record<string, string> = {},
): Promise<T | undefined> {
  const f = opts.fetch ?? fetch;
  try {
    const res = await f(url, {
      headers: { ...UA_HEADERS, ...headers },
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    if (!res.ok) return undefined;
    return (await res.json()) as T;
  } catch {
    return undefined;
  }
}

async function getText(
  url: string,
  opts: ResolveOptions,
): Promise<{ text: string; url: string } | undefined> {
  const f = opts.fetch ?? fetch;
  try {
    const res = await f(url, opts.signal ? { signal: opts.signal } : {});
    if (!res.ok) return undefined;
    return { text: await res.text(), url: res.url || url };
  } catch {
    return undefined;
  }
}

function fill(target: Partial<ItemMeta>, src: Partial<ItemMeta>) {
  for (const [k, v] of Object.entries(src) as [keyof ItemMeta, unknown][]) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v) && !v.length) continue;
    const cur = target[k];
    if (cur === undefined || cur === '' || (Array.isArray(cur) && !cur.length)) {
      (target as Record<string, unknown>)[k] = v;
    }
  }
}

function addLink(meta: Partial<ItemMeta>, link: ItemLink) {
  const links = (meta.links ??= []);
  const norm = (u: string) => u.replace(/\/+$/, '').toLowerCase();
  const existing = links.find((l) => norm(l.url) === norm(link.url));
  if (existing) {
    if (link.stars !== undefined) existing.stars = link.stars;
    return;
  }
  links.push(link);
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------------ arXiv

interface HfPaper {
  title?: string;
  summary?: string;
  authors?: { name?: string }[];
  publishedAt?: string;
  githubRepo?: string;
  githubStars?: number;
  projectPage?: string;
}

/** arXiv HTML (ar5iv-style LaTeXML) gives title, authors, abstract, figures and bibliography. */
export async function fetchArxivHtml(id: string, opts: ResolveOptions) {
  const page = await getText(`https://arxiv.org/html/${id}`, opts);
  if (!page) return undefined;
  const doc = htmlParser(opts)(page.text);
  const title = clean(
    doc.querySelector('h1.ltx_title_document, h1.ltx_title')?.textContent,
  ).replace(/^Title:\s*/i, '');
  if (!title) return undefined; // "HTML not available" pages
  const baseHref = doc.querySelector('base[href]')?.getAttribute('href');
  const base = baseHref ? new URL(baseHref, page.url).toString() : page.url;
  const versionMatch =
    page.url.match(/\/html\/[^/]*?v(\d+)/) ??
    page.text.match(new RegExp(`${id.replace('.', '\\.')}v(\\d+)`));
  const authors = [...doc.querySelectorAll('.ltx_authors .ltx_personname')]
    .flatMap((el) => {
      // Strip affiliations/footnote marks that LaTeXML puts inside the name node.
      const clone = el.cloneNode(true) as Element;
      clone
        .querySelectorAll('.ltx_note, sup, .ltx_role_affiliation, .ltx_contact')
        .forEach((n) => n.remove());
      return clean(clone.textContent)
        .split(/\s*(?:,|\band\b|&|\n)\s*/)
        .map((s) => s.replace(/[\d*†‡§¶∗]+$/g, '').trim());
    })
    .filter((s) => s && s.length < 60 && /[A-Za-z]/.test(s));
  const abstract = clean(doc.querySelector('.ltx_abstract')?.textContent).replace(
    /^Abstract\.?\s*/i,
    '',
  );
  const figures: Figure[] = [];
  for (const fig of doc.querySelectorAll('figure.ltx_figure')) {
    const img = fig.querySelector('img');
    const src = img?.getAttribute('src');
    if (!src || /logo|icon/i.test(src)) continue;
    const caption = clean(fig.querySelector('figcaption')?.textContent);
    const abs = new URL(src, base).toString();
    if (figures.some((f) => f.src === abs)) continue;
    figures.push({ src: abs, ...(caption ? { caption: caption.slice(0, 400) } : {}) });
    if (figures.length >= 24) break;
  }
  const refs: Ref[] = [];
  for (const li of doc.querySelectorAll('li.ltx_bibitem')) {
    const text = clean(li.textContent);
    const ref: Ref = {};
    const ax = text.match(/(?:arXiv[:\s]*|arxiv\.org\/(?:abs|pdf)\/)(\d{4}\.\d{4,5})/i);
    if (ax) ref.arxiv = ax[1]!;
    const doi = text.match(/\b(10\.\d{4,9}\/[^\s,;]+)/);
    if (doi) ref.doi = doi[1]!.replace(/[.)]+$/, '').toLowerCase();
    const t = guessRefTitle(li);
    if (t) ref.title = t;
    if (ref.arxiv || ref.doi || ref.title) refs.push(ref);
  }
  return {
    title,
    authors: [...new Set(authors)].slice(0, 40),
    abstract,
    figures,
    refs,
    version: versionMatch ? Number(versionMatch[1]) : undefined,
  };
}

/** In LaTeXML bibliographies the title is usually the 2nd `ltx_bibblock`. */
function guessRefTitle(li: Element): string | undefined {
  const blocks = [...li.querySelectorAll('.ltx_bibblock')].map((b) => clean(b.textContent));
  const candidate = blocks.length >= 2 ? blocks[1]! : (blocks[0] ?? '');
  const t = candidate.replace(/\.$/, '').trim();
  if (t.length < 12 || t.length > 300) return undefined;
  return t;
}

export async function resolveArxiv(c: Canonical, opts: ResolveOptions = {}): Promise<Resolved> {
  const id = c.ids.arxiv!;
  const meta: Partial<ItemMeta> = { kind: 'paper', url: c.url, ids: { ...c.ids } };
  const sources: string[] = [];
  let refs: Ref[] | undefined;
  let refsSource: string | undefined;

  const [hf, html, oa] = await Promise.all([
    getJson<HfPaper>(`https://huggingface.co/api/papers/${id}`, opts),
    fetchArxivHtml(id, opts),
    openAlexWork(`doi:10.48550/arXiv.${id}`, opts),
  ]);

  // Cleanest sources first: HF and OpenAlex have tidy author lists and abstracts;
  // arXiv HTML adds figures, the teaser thumbnail, the bibliography and the version.
  if (hf) {
    sources.push('Hugging Face');
    fill(meta, {
      title: clean(hf.title),
      authors: (hf.authors ?? []).map((a) => clean(a.name)).filter(Boolean),
      abstract: clean(hf.summary),
      ...(hf.publishedAt ? { year: new Date(hf.publishedAt).getUTCFullYear() } : {}),
    });
    if (hf.githubRepo)
      addLink(meta, {
        type: 'code',
        url: hf.githubRepo.replace(/\/+$/, ''),
        ...(hf.githubStars ? { stars: hf.githubStars } : {}),
      });
    if (hf.projectPage) addLink(meta, { type: 'project', url: hf.projectPage });
  }
  if (oa) {
    sources.push('OpenAlex');
    applyOpenAlex(meta, oa);
  }
  if (html) {
    sources.push('arXiv HTML');
    fill(meta, {
      title: html.title,
      authors: html.authors,
      abstract: html.abstract,
      figures: html.figures,
      ...(html.figures[0] ? { thumbnail: html.figures[0].src } : {}),
    });
    if (html.version && !meta.ids?.arxivVersion)
      meta.ids = { ...meta.ids, arxivVersion: html.version };
    if (html.refs.length) {
      refs = html.refs;
      refsSource = 'arxiv-html';
    }
  }
  if (!refs?.length && oa?.referenced_works?.length) {
    refs = oa.referenced_works.map((w) => ({ openalex: w.replace('https://openalex.org/', '') }));
    refsSource = 'openalex';
  }
  fill(meta, { year: yearFromArxiv(id), title: `arXiv ${id}` });
  meta.pdf = arxivPdfUrl(id, meta.ids?.arxivVersion);
  return { meta, ...(refs ? { refs, refsSource } : {}), sources } as Resolved;
}

// ------------------------------------------------------------------ OpenAlex / Crossref

interface OpenAlexWork {
  id?: string;
  doi?: string;
  title?: string;
  display_name?: string;
  publication_year?: number;
  authorships?: { author?: { display_name?: string } }[];
  primary_location?: { source?: { display_name?: string } };
  abstract_inverted_index?: Record<string, number[]>;
  referenced_works?: string[];
}

async function openAlexWork(key: string, opts: ResolveOptions): Promise<OpenAlexWork | undefined> {
  const q = opts.openAlexKey ? `?api_key=${encodeURIComponent(opts.openAlexKey)}` : '';
  return getJson<OpenAlexWork>(`https://api.openalex.org/works/${key}${q}`, opts);
}

export function invertedToText(idx: Record<string, number[]> | undefined): string | undefined {
  if (!idx) return undefined;
  const words: string[] = [];
  for (const [w, positions] of Object.entries(idx)) for (const p of positions) words[p] = w;
  const text = words.filter(Boolean).join(' ').trim();
  return text || undefined;
}

function applyOpenAlex(meta: Partial<ItemMeta>, oa: OpenAlexWork) {
  const venue = clean(oa.primary_location?.source?.display_name);
  fill(meta, {
    title: clean(oa.title ?? oa.display_name),
    authors: (oa.authorships ?? []).map((a) => clean(a.author?.display_name)).filter(Boolean),
    ...(oa.publication_year ? { year: oa.publication_year } : {}),
    ...(venue && !/arxiv/i.test(venue) ? { venue } : {}),
    abstract: invertedToText(oa.abstract_inverted_index),
  });
  const ids = { ...(meta.ids ?? {}) };
  if (oa.id) ids.openalex = oa.id.replace('https://openalex.org/', '');
  if (oa.doi && !ids.doi) {
    const doi = oa.doi.replace('https://doi.org/', '').toLowerCase();
    if (!doi.startsWith('10.48550/')) ids.doi = doi;
  }
  meta.ids = ids;
}

interface CrossrefMsg {
  message?: {
    title?: string[];
    author?: { given?: string; family?: string; name?: string }[];
    issued?: { 'date-parts'?: number[][] };
    'container-title'?: string[];
    abstract?: string;
  };
}

export async function resolveDoi(c: Canonical, opts: ResolveOptions = {}): Promise<Resolved> {
  const doi = c.ids.doi!;
  const meta: Partial<ItemMeta> = { kind: 'paper', url: c.url, ids: { ...c.ids } };
  const sources: string[] = [];
  let refs: Ref[] | undefined;
  const oa = await openAlexWork(`doi:${doi}`, opts);
  if (oa) {
    sources.push('OpenAlex');
    applyOpenAlex(meta, oa);
    if (oa.referenced_works?.length)
      refs = oa.referenced_works.map((w) => ({ openalex: w.replace('https://openalex.org/', '') }));
  }
  if (!meta.title) {
    const cr = await getJson<CrossrefMsg>(
      `https://api.crossref.org/works/${encodeURIComponent(doi)}`,
      opts,
    );
    const m = cr?.message;
    if (m) {
      sources.push('Crossref');
      fill(meta, {
        title: clean(m.title?.[0]),
        authors: (m.author ?? [])
          .map((a) => clean(a.name ?? `${a.given ?? ''} ${a.family ?? ''}`))
          .filter(Boolean),
        year: m.issued?.['date-parts']?.[0]?.[0],
        venue: clean(m['container-title']?.[0]),
        abstract: clean(m.abstract?.replace(/<[^>]+>/g, ' ')),
      });
    }
  }
  return { meta, ...(refs ? { refs, refsSource: 'openalex' } : {}), sources };
}

/** Search OpenAlex by title (used for ResearchGate links and stray PDFs). */
export async function searchOpenAlexByTitle(
  title: string,
  opts: ResolveOptions,
): Promise<OpenAlexWork | undefined> {
  const key = opts.openAlexKey ? `&api_key=${encodeURIComponent(opts.openAlexKey)}` : '';
  const res = await getJson<{ results?: OpenAlexWork[] }>(
    `https://api.openalex.org/works?per-page=1&filter=title.search:${encodeURIComponent(title.replace(/[,:]/g, ' '))}${key}`,
    opts,
  );
  return res?.results?.[0];
}

// ------------------------------------------------------------------ GitHub / YouTube / pages

interface GhRepo {
  full_name?: string;
  description?: string;
  stargazers_count?: number;
  homepage?: string;
  html_url?: string;
  topics?: string[];
  owner?: { login?: string };
  name?: string;
  pushed_at?: string;
}

export async function resolveGithub(c: Canonical, opts: ResolveOptions = {}): Promise<Resolved> {
  const gh = c.ids.github!;
  const auth: Record<string, string> = opts.githubToken
    ? { Authorization: `Bearer ${opts.githubToken}` }
    : {};
  const meta: Partial<ItemMeta> = { kind: 'repo', url: c.url, ids: { ...c.ids } };
  const sources: string[] = [];
  let paperHint: string | undefined;
  const repo = await getJson<GhRepo>(`https://api.github.com/repos/${gh}`, opts, auth);
  if (repo) {
    sources.push('GitHub');
    fill(meta, {
      title: repo.full_name ?? gh,
      description: clean(repo.description),
      authors: repo.owner?.login ? [repo.owner.login] : [],
      thumbnail: `https://opengraph.githubassets.com/1/${repo.full_name ?? gh}`,
    });
    addLink(meta, {
      type: 'code',
      url: c.url,
      ...(repo.stargazers_count !== undefined ? { stars: repo.stargazers_count } : {}),
    });
    if (repo.homepage) addLink(meta, { type: 'project', url: repo.homepage });
  }
  const readme = await getText(`https://api.github.com/repos/${gh}/readme`, {
    ...opts,
    fetch: (u, init) =>
      (opts.fetch ?? fetch)(u, {
        ...init,
        headers: { Accept: 'application/vnd.github.raw+json', ...auth },
      }),
  });
  if (readme) {
    const ax = readme.text.match(/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/i);
    if (ax) paperHint = canonicalize(ax[1]!).id;
  }
  fill(meta, { title: gh });
  return { meta, ...(paperHint ? { paperHint } : {}), sources };
}

export async function resolveYoutube(c: Canonical, opts: ResolveOptions = {}): Promise<Resolved> {
  const id = c.ids.youtube!;
  const meta: Partial<ItemMeta> = {
    kind: 'video',
    url: c.url,
    ids: { ...c.ids },
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
  const sources: string[] = [];
  const o = await getJson<{ title?: string; author_name?: string }>(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`,
    opts,
  );
  if (o) {
    sources.push('YouTube');
    fill(meta, { title: clean(o.title), authors: o.author_name ? [o.author_name] : [] });
  }
  fill(meta, { title: `YouTube ${id}` });
  return { meta, sources };
}

/** Generic pages: only CORS-friendly hosts (GitHub Pages) can be read from the browser. */
export async function resolvePage(c: Canonical, opts: ResolveOptions = {}): Promise<Resolved> {
  const meta: Partial<ItemMeta> = {
    kind: c.kind,
    url: c.url,
    ids: { ...c.ids },
    ...(c.pdf ? { pdf: c.pdf } : {}),
  };
  const sources: string[] = [];
  let paperHint: string | undefined;
  if (c.titleHint) fill(meta, { title: c.titleHint });
  if (isGithubPagesHost(c.url)) {
    const page = await getText(c.url, opts);
    if (page) {
      sources.push('Project page');
      const parsed = readPageMeta(page.text, page.url, opts);
      fill(meta, parsed.meta);
      paperHint = parsed.paperHint;
    }
  }
  // ResearchGate / stray PDFs: try to find the paper on OpenAlex by its title.
  if (c.kind === 'paper' && c.titleHint) {
    const oa = await searchOpenAlexByTitle(c.titleHint, opts);
    if (oa && oa.title && similarEnough(oa.title, c.titleHint)) {
      sources.push('OpenAlex');
      applyOpenAlex(meta, oa);
    }
  }
  if (!meta.title) {
    const u = safeUrl(c.url);
    meta.title = u
      ? `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`
      : c.url;
    meta.enrich = 'pending';
  }
  return { meta, ...(paperHint ? { paperHint } : {}), sources };
}

/** "Vid2Sim: Realistic … | MetaDriverse" → "Vid2Sim: Realistic …" */
export function stripSiteSuffix(title: string, siteName?: string): string {
  let t = title.trim();
  if (siteName && t.endsWith(siteName))
    t = t.slice(0, -siteName.length).replace(/\s*[|\-–—·:]\s*$/, '');
  const m = t.match(/^(.{12,}?)\s+[|–—·]\s+[^|–—·]{2,40}$/);
  return (m ? m[1]! : t).trim();
}

function similarEnough(a: string, b: string): boolean {
  const n = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const wa = new Set(n(a).split(' '));
  const wb = n(b).split(' ');
  const hit = wb.filter((w) => wa.has(w)).length;
  return hit / Math.max(wb.length, 1) > 0.7;
}

function safeUrl(u: string): URL | undefined {
  try {
    return new URL(u);
  } catch {
    return undefined;
  }
}

export interface PageMeta {
  meta: Partial<ItemMeta>;
  /** Canonical id of the arXiv paper the page links to (project pages). */
  paperHint?: string;
  /** Identifiers publishers put in <meta> tags (citation_doi, citation_arxiv_id, …). */
  doi?: string;
  arxiv?: string;
}

/** Read <title>, og:* / citation_* tags and arXiv links from an HTML page (also used by the extension). */
export function readPageMeta(html: string, pageUrl: string, opts: ResolveOptions = {}): PageMeta {
  const doc = htmlParser(opts)(html);
  const metaTag = (sel: string) => doc.querySelector(sel)?.getAttribute('content') ?? undefined;
  const title =
    clean(metaTag('meta[name="citation_title"]')) ||
    clean(metaTag('meta[property="og:title"]')) ||
    clean(doc.querySelector('title')?.textContent);
  const description = clean(
    metaTag('meta[property="og:description"]') ?? metaTag('meta[name="description"]'),
  );
  const siteName = clean(metaTag('meta[property="og:site_name"]'));
  const image = metaTag('meta[property="og:image"]') ?? metaTag('meta[name="twitter:image"]');
  const authors = [...doc.querySelectorAll('meta[name="citation_author"]')].map((m) =>
    clean(m.getAttribute('content')),
  );
  let paperHint: string | undefined;
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href') ?? '';
    const m = href.match(/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/i);
    if (m) {
      paperHint = canonicalize(m[1]!).id;
      break;
    }
  }
  const meta: Partial<ItemMeta> = {
    ...(title ? { title: stripSiteSuffix(title, siteName) } : {}),
    ...(description ? { description: description.slice(0, 600) } : {}),
    ...(image ? { thumbnail: new URL(image, pageUrl).toString() } : {}),
    ...(authors.length ? { authors } : {}),
  };
  const doi = (
    metaTag('meta[name="citation_doi" i]') ??
    metaTag('meta[name="prism.doi" i]') ??
    metaTag('meta[name="dc.identifier" i]')
  )?.match(/10\.\d{4,9}\/[^\s"<>]+/)?.[0];
  const arxiv = metaTag('meta[name="citation_arxiv_id" i]')?.match(/\d{4}\.\d{4,5}/)?.[0];
  return {
    meta,
    ...(paperHint ? { paperHint } : {}),
    ...(doi ? { doi } : {}),
    ...(arxiv ? { arxiv } : {}),
  };
}

/**
 * Fill in what a resolver could not find from what the open page itself says (the browser
 * extension reads the live page, which the app cannot fetch). Never overrides real metadata —
 * only a placeholder title (host + path) gives way to the page's own.
 */
export function withPageHints(r: Resolved, page: Pick<PageMeta, 'meta' | 'paperHint'>): Resolved {
  const meta = { ...r.meta };
  if (page.meta.title && (meta.enrich === 'pending' || !meta.title)) {
    meta.title = page.meta.title;
    delete meta.enrich;
  }
  fill(meta, page.meta);
  const used = Object.keys(page.meta).length > 0;
  return {
    ...r,
    meta,
    ...(!r.paperHint && page.paperHint ? { paperHint: page.paperHint } : {}),
    sources: used && !r.sources.includes('the page') ? [...r.sources, 'the page'] : r.sources,
  };
}

/** Resolve any canonical link. Never throws; returns at least a title. */
export async function resolveCanonical(c: Canonical, opts: ResolveOptions = {}): Promise<Resolved> {
  try {
    if (c.ids.arxiv) return await resolveArxiv(c, opts);
    if (c.ids.doi) return await resolveDoi(c, opts);
    if (c.ids.github) return await resolveGithub(c, opts);
    if (c.ids.youtube) return await resolveYoutube(c, opts);
    return await resolvePage(c, opts);
  } catch {
    return {
      meta: { kind: c.kind, url: c.url, title: c.titleHint ?? c.url, enrich: 'pending' },
      sources: [],
    };
  }
}
