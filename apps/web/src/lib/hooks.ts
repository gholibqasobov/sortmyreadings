import { useMemo, useDeferredValue } from 'react';
import {
  buildSearchIndex,
  citationEdges,
  colorHex,
  indexTaxonomy,
  type FlatNode,
  type Item,
  type LibraryData,
  type Tag,
} from '@smr/core';
import { useStore } from './store';

export const useData = () => useStore((s) => s.data);

export function useTaxIndex(): Map<string, FlatNode> {
  const tax = useStore((s) => s.data.taxonomy);
  return useMemo(() => indexTaxonomy(tax), [tax]);
}

export function useTagMap(): Map<string, Tag> {
  const tags = useStore((s) => s.data.tags);
  return useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
}

export const isInbox = (it: Item) => it.status === 'inbox' || it.placements.length === 0;

/** For every taxonomy node: items placed in it or below (unique), and how many are unread. */
export function useCounts(): Map<string, { total: number; unread: number }> {
  const data = useData();
  const idx = useTaxIndex();
  return useMemo(() => {
    const sets = new Map<string, Set<string>>();
    const unread = new Map<string, Set<string>>();
    for (const it of data.items.values()) {
      if (!it.placements.length) continue;
      for (const p of it.placements) {
        const f = idx.get(p);
        if (!f) continue;
        for (const n of f.path) {
          (sets.get(n.id) ?? sets.set(n.id, new Set()).get(n.id)!).add(it.id);
          if (it.status !== 'read')
            (unread.get(n.id) ?? unread.set(n.id, new Set()).get(n.id)!).add(it.id);
        }
      }
    }
    const out = new Map<string, { total: number; unread: number }>();
    for (const [id] of idx)
      out.set(id, { total: sets.get(id)?.size ?? 0, unread: unread.get(id)?.size ?? 0 });
    return out;
  }, [data.items, idx]);
}

/** The area color for an item (from its primary placement). */
export function areaColor(it: Item, idx: Map<string, FlatNode>): string | undefined {
  const p = it.placements[0] ?? it.suggestedPlacements[0];
  return p ? idx.get(p)?.color : undefined;
}

export function areaHex(it: Item, idx: Map<string, FlatNode>): string {
  return colorHex(areaColor(it, idx), '#9A9BA0');
}

export function useSearchIndex() {
  const data = useDeferredValue(useData());
  return useMemo(() => buildSearchIndex(data), [data]);
}

export function useEdges(data: LibraryData) {
  return useMemo(() => citationEdges(data), [data.items, data.refs, data.notes]);
}

/** Items in a node. `deep` includes descendants. Primary first, then "also here" items. */
export function itemsIn(
  data: LibraryData,
  idx: Map<string, FlatNode>,
  nodeId: string,
  deep = true,
): { item: Item; secondary: boolean }[] {
  const out: { item: Item; secondary: boolean }[] = [];
  for (const it of data.items.values()) {
    let hit = -1;
    it.placements.forEach((p, i) => {
      if (hit !== -1 && hit <= i) return;
      const f = idx.get(p);
      if (!f) return;
      if (deep ? f.path.some((n) => n.id === nodeId) : p === nodeId) hit = i;
    });
    if (hit !== -1) out.push({ item: it, secondary: hit > 0 });
  }
  return out;
}
