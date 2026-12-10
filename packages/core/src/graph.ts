import type { LibraryData } from './library';
import { normTitle, titleSimilarity } from './ids';

export interface Edge {
  source: string; // citing
  target: string; // cited
  kind: 'cites' | 'mentions';
}

/** Lookup from any reference key (arXiv, DOI, OpenAlex, title) to a library item id. */
export function buildKeyIndex(data: LibraryData) {
  const byKey = new Map<string, string>();
  const titles: { id: string; norm: string; raw: string }[] = [];
  for (const it of data.items.values()) {
    if (it.ids.arxiv) byKey.set(`arxiv:${it.ids.arxiv}`, it.id);
    if (it.ids.doi) byKey.set(`doi:${it.ids.doi.toLowerCase()}`, it.id);
    if (it.ids.openalex) byKey.set(`openalex:${it.ids.openalex}`, it.id);
    if (it.kind === 'paper' && it.title.length > 10) {
      const n = normTitle(it.title);
      byKey.set(`title:${n}`, it.id);
      titles.push({ id: it.id, norm: n, raw: it.title });
    }
  }
  return { byKey, titles };
}

const MENTION = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;

/** Returns a function that maps a bibliography entry to a library item id (or undefined). */
export function refMatcher(data: LibraryData) {
  const { byKey, titles } = buildKeyIndex(data);
  return (r: {
    arxiv?: string | undefined;
    doi?: string | undefined;
    openalex?: string | undefined;
    title?: string | undefined;
  }): string | undefined => {
    const direct =
      (r.arxiv && byKey.get(`arxiv:${r.arxiv}`)) ||
      (r.doi && byKey.get(`doi:${r.doi.toLowerCase()}`)) ||
      (r.openalex && byKey.get(`openalex:${r.openalex}`)) ||
      undefined;
    if (direct || !r.title) return direct;
    const n = normTitle(r.title);
    const exact = byKey.get(`title:${n}`);
    if (exact || n.split(' ').length < 4) return exact;
    // References often carry the title inside a longer citation string.
    for (const t of titles) {
      if (
        t.norm.split(' ').length >= 3 &&
        (n.includes(t.norm) || titleSimilarity(n, t.norm) >= 0.85)
      )
        return t.id;
    }
    return undefined;
  };
}

/** Citation edges (from refs.json) plus mention edges (from [[links]] in notes). */
export function citationEdges(data: LibraryData, opts: { mentions?: boolean } = {}): Edge[] {
  const match = refMatcher(data);
  const { byKey } = buildKeyIndex(data);
  const edges = new Map<string, Edge>();
  const add = (e: Edge) => {
    if (e.source === e.target) return;
    const k = `${e.source}>${e.target}`;
    const prev = edges.get(k);
    if (!prev || (prev.kind === 'mentions' && e.kind === 'cites')) edges.set(k, e);
  };
  for (const [id, file] of data.refs) {
    if (!data.items.has(id)) continue;
    for (const r of file.refs) {
      const target = match(r);
      if (target) add({ source: id, target, kind: 'cites' });
    }
  }
  if (opts.mentions !== false) {
    for (const [id, text] of data.notes) {
      for (const m of text.matchAll(MENTION)) {
        const ref = m[1]!.trim();
        const target = data.items.has(ref) ? ref : byKey.get(`title:${normTitle(ref)}`);
        if (target) add({ source: id, target, kind: 'mentions' });
      }
    }
  }
  return [...edges.values()];
}

/** Papers referenced by many library items but not saved yet (by arXiv id / title). */
export function frontier(
  data: LibraryData,
  minCount = 3,
): { key: string; title?: string; arxiv?: string; count: number; citedBy: string[] }[] {
  const match = refMatcher(data);
  const counts = new Map<
    string,
    { key: string; title?: string; arxiv?: string; citedBy: Set<string> }
  >();
  for (const [id, file] of data.refs) {
    for (const r of file.refs) {
      if (match(r)) continue;
      const key = r.arxiv
        ? `arxiv:${r.arxiv}`
        : r.doi
          ? `doi:${r.doi}`
          : r.title
            ? `title:${normTitle(r.title)}`
            : '';
      if (!key) continue;
      const e = counts.get(key) ?? {
        key,
        ...(r.title ? { title: r.title } : {}),
        ...(r.arxiv ? { arxiv: r.arxiv } : {}),
        citedBy: new Set<string>(),
      };
      e.citedBy.add(id);
      counts.set(key, e);
    }
  }
  return [...counts.values()]
    .filter((e) => e.citedBy.size >= minCount)
    .map((e) => ({
      key: e.key,
      ...(e.title ? { title: e.title } : {}),
      ...(e.arxiv ? { arxiv: e.arxiv } : {}),
      count: e.citedBy.size,
      citedBy: [...e.citedBy],
    }))
    .sort((a, b) => b.count - a.count);
}
