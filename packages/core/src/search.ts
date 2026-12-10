import MiniSearch from 'minisearch';
import type { LibraryData } from './library';
import { indexTaxonomy, nodeLabel } from './taxonomy';

export interface SearchDoc {
  id: string;
  title: string;
  authors: string;
  abstract: string;
  summary: string;
  notes: string;
  highlights: string;
  tags: string;
  places: string;
  extra: string;
}

/** Common English + paper boilerplate words that say nothing about the topic. */
const STOP = new Set(
  (
    'a an and are as at be been but by can could did do does for from had has have how i if in into is it its of on or our over so such ' +
    'than that the their them then there these they this those through to under up us was we were what when where which while who will ' +
    'with would you your not no more most other some any all each both few many much very also only just new using use used based via ' +
    'paper work approach method methods propose proposed present show shows results result model models learning data task tasks ' +
    'performance existing however while across well state art sota between without within et al toward towards'
  ).split(' '),
);

/** Tokens kept for matching: lowercase, no stopwords, no 1-letter noise. */
export function processTerm(term: string): string | null {
  const t = term.toLowerCase();
  if (t.length < 2 || STOP.has(t)) return null;
  return t;
}

export function buildSearchIndex(data: LibraryData) {
  const ms = new MiniSearch<SearchDoc>({
    processTerm,
    fields: [
      'title',
      'authors',
      'abstract',
      'summary',
      'notes',
      'highlights',
      'tags',
      'places',
      'extra',
    ],
    storeFields: ['title'],
    searchOptions: {
      boost: { title: 4, tags: 2.5, places: 2, summary: 1.5, authors: 1.5, highlights: 1.2 },
      fuzzy: 0.18,
      prefix: true,
      combineWith: 'AND',
    },
  });
  ms.addAll(toDocs(data));
  return ms;
}

export function toDocs(data: LibraryData): SearchDoc[] {
  const tax = indexTaxonomy(data.taxonomy);
  const tagLabel = new Map(data.tags.map((t) => [t.id, t.label]));
  const docs: SearchDoc[] = [];
  for (const it of data.items.values()) {
    const ann = data.annotations.get(it.id);
    docs.push({
      id: it.id,
      title: it.title,
      authors: it.authors.join(', '),
      abstract: it.abstract ?? it.description ?? '',
      summary: it.summary,
      notes: data.notes.get(it.id) ?? '',
      highlights: (ann?.annotations ?? [])
        .map((a) => (a.type === 'highlight' ? a.quote : ''))
        .join(' \n'),
      tags: it.tags.map((t) => tagLabel.get(t) ?? t).join(' '),
      places: it.placements.map((p) => nodeLabel(tax, p, ' ')).join(' '),
      extra: [it.venue, it.year, it.ids.arxiv, it.ids.github, it.sourceNote, it.url]
        .filter(Boolean)
        .join(' '),
    });
  }
  return docs;
}

/**
 * Suggest placements for some text without AI: find similar already-filed items and let
 * their placements vote (weighted by similarity). Returns node ids, best first.
 */
export function suggestPlacementsForText(
  data: LibraryData,
  text: string,
  ms: MiniSearch<SearchDoc>,
  exclude?: string,
  limit = 3,
): string[] {
  const q = text.slice(0, 600);
  if (!q.trim()) return [];
  const results = ms
    .search(q, {
      combineWith: 'OR',
      fuzzy: false,
      prefix: false,
      boost: { title: 2, abstract: 1, tags: 1.5 },
    })
    .filter((r) => r.id !== exclude);
  const votes = new Map<string, number>();
  let used = 0;
  const top = results[0]?.score ?? 0;
  for (const r of results) {
    // Weak overlaps (a shared generic word) must not vote.
    if (r.score < top * 0.45) break;
    if ((r.queryTerms?.length ?? 0) < 2) continue;
    const other = data.items.get(r.id as string);
    if (!other?.placements.length) continue;
    other.placements.forEach((p, i) =>
      votes.set(p, (votes.get(p) ?? 0) + r.score * (i === 0 ? 1 : 0.5)),
    );
    if (++used >= 12) break;
  }
  const tax = indexTaxonomy(data.taxonomy);
  const max = Math.max(0, ...votes.values());
  return [...votes.entries()]
    .filter(([p, v]) => tax.has(p) && v >= max * 0.3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([p]) => p);
}

export function suggestPlacements(
  data: LibraryData,
  itemId: string,
  ms?: MiniSearch<SearchDoc>,
  limit = 3,
): string[] {
  const it = data.items.get(itemId);
  if (!it) return [];
  const text = [it.title, it.abstract ?? it.description ?? '', it.sourceNote ?? ''].join(' ');
  return suggestPlacementsForText(data, text, ms ?? buildSearchIndex(data), itemId, limit);
}

/** Tag suggestions from similar items' tags plus direct mentions of tag labels. */
export function suggestTagsForText(
  data: LibraryData,
  text: string,
  ms: MiniSearch<SearchDoc>,
  exclude?: string,
  have: string[] = [],
  limit = 4,
): string[] {
  const q = text.slice(0, 600);
  if (!q.trim()) return [];
  const votes = new Map<string, number>();
  let used = 0;
  const found = ms
    .search(q, { combineWith: 'OR', fuzzy: false, prefix: false })
    .filter((r) => r.id !== exclude);
  const best = found[0]?.score ?? 0;
  for (const r of found) {
    if (r.score < best * 0.45) break;
    if ((r.queryTerms?.length ?? 0) < 2) continue;
    const other = data.items.get(r.id as string);
    if (!other?.tags.length) continue;
    for (const t of other.tags) votes.set(t, (votes.get(t) ?? 0) + r.score);
    if (++used >= 10) break;
  }
  const lower = q.toLowerCase();
  for (const t of data.tags) {
    const label = t.label.toLowerCase();
    if (
      label.length >= 2 &&
      new RegExp(`(^|[^a-z0-9])${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(
        lower,
      )
    ) {
      votes.set(t.id, (votes.get(t.id) ?? 0) + 50);
    }
  }
  return [...votes.entries()]
    .filter(([t]) => !have.includes(t) && data.tags.some((x) => x.id === t))
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([t]) => t);
}

export function suggestTags(
  data: LibraryData,
  itemId: string,
  ms?: MiniSearch<SearchDoc>,
  limit = 4,
): string[] {
  const it = data.items.get(itemId);
  if (!it) return [];
  return suggestTagsForText(
    data,
    [it.title, it.abstract ?? ''].join(' '),
    ms ?? buildSearchIndex(data),
    itemId,
    it.tags,
    limit,
  );
}
