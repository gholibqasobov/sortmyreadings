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

export interface FrontierPaper {
  key: string;
  title?: string;
  arxiv?: string;
  doi?: string;
  count: number;
  citedBy: string[];
}

/**
 * Papers referenced by several library items but not saved yet. The same paper can appear in
 * reference lists with an arXiv id, a DOI or only a title, so entries sharing any of those merge.
 */
export function frontier(data: LibraryData, minCount = 3): FrontierPaper[] {
  const match = refMatcher(data);
  interface Group {
    keys: string[];
    titles: string[];
    arxiv?: string;
    doi?: string;
    citedBy: Set<string>;
    dead?: boolean;
  }
  const byKey = new Map<string, Group>();
  const groups: Group[] = [];
  const absorb = (into: Group, from: Group) => {
    for (const k of from.keys) {
      into.keys.push(k);
      byKey.set(k, into);
    }
    into.titles.push(...from.titles);
    into.arxiv ??= from.arxiv;
    into.doi ??= from.doi;
    for (const c of from.citedBy) into.citedBy.add(c);
    from.dead = true;
  };
  for (const [id, file] of data.refs) {
    if (!data.items.has(id)) continue;
    for (const r of file.refs) {
      if (match(r)) continue;
      const nt = r.title ? normTitle(r.title) : '';
      const keys = [
        r.arxiv ? `arxiv:${r.arxiv}` : '',
        r.doi ? `doi:${r.doi.toLowerCase()}` : '',
        nt.split(' ').length >= 3 ? `title:${nt}` : '',
      ].filter(Boolean);
      if (!keys.length) continue;
      let g: Group | undefined;
      for (const k of keys) {
        const h = byKey.get(k);
        if (!h || h === g) continue;
        if (g) absorb(g, h);
        else g = h;
      }
      if (!g) {
        g = { keys: [], titles: [], citedBy: new Set() };
        groups.push(g);
      }
      for (const k of keys)
        if (byKey.get(k) !== g) {
          g.keys.push(k);
          byKey.set(k, g);
        }
      if (r.title) g.titles.push(r.title);
      if (r.arxiv) g.arxiv ??= r.arxiv;
      if (r.doi) g.doi ??= r.doi;
      g.citedBy.add(id);
    }
  }
  // Prefer a capitalised title; among similar lengths the most Title-Cased one, otherwise the
  // shorter (long ones tend to be whole citation strings).
  const caps = (t: string) => t.split(/\s+/).filter((w) => /^[A-Z]/.test(w)).length;
  const bestTitle = (ts: string[]) =>
    [...ts].sort(
      (a, b) =>
        Number(/[A-Z]/.test(b)) - Number(/[A-Z]/.test(a)) ||
        (Math.abs(a.length - b.length) > 10 ? a.length - b.length : caps(b) - caps(a)),
    )[0];
  return groups
    .filter((g) => !g.dead && g.citedBy.size >= minCount)
    .map((g) => {
      const title = bestTitle(g.titles);
      return {
        key: g.keys.find((k) => k.startsWith('arxiv:')) ?? g.keys[0]!,
        ...(title ? { title } : {}),
        ...(g.arxiv ? { arxiv: g.arxiv } : {}),
        ...(g.doi ? { doi: g.doi } : {}),
        count: g.citedBy.size,
        citedBy: [...g.citedBy],
      };
    })
    .sort((a, b) => b.count - a.count || (a.title ?? a.key).localeCompare(b.title ?? b.key));
}
