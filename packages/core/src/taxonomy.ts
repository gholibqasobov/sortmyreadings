import type { TaxNodeT, Taxonomy } from './schema';
import { slugify } from './ids';
import { nextColor } from './palette';

export const MAX_DEPTH = 3;

export interface FlatNode {
  node: TaxNodeT;
  depth: number; // 0 = area
  path: TaxNodeT[]; // from area to node (inclusive)
  parentId: string | null;
  areaId: string;
  /** The color to draw with: own color, else inherited from the area. */
  color: string | undefined;
}

export function flatten(tax: Taxonomy): FlatNode[] {
  const out: FlatNode[] = [];
  const walk = (nodes: TaxNodeT[], depth: number, path: TaxNodeT[], parentId: string | null) => {
    for (const n of nodes) {
      const p = [...path, n];
      out.push({
        node: n,
        depth,
        path: p,
        parentId,
        areaId: p[0]!.id,
        color: n.color ?? p.findLast((x) => x.color)?.color,
      });
      if (n.children?.length) walk(n.children, depth + 1, p, n.id);
    }
  };
  walk(tax.areas, 0, [], null);
  return out;
}

export function indexTaxonomy(tax: Taxonomy): Map<string, FlatNode> {
  return new Map(flatten(tax).map((f) => [f.node.id, f]));
}

export function nodeLabel(index: Map<string, FlatNode>, id: string, sep = ' › '): string {
  const f = index.get(id);
  if (!f) return id;
  return f.path.map((n) => n.name).join(sep);
}

/** Ids of a node and all of its descendants. */
export function subtreeIds(tax: Taxonomy, id: string): Set<string> {
  const f = indexTaxonomy(tax).get(id);
  const out = new Set<string>();
  if (!f) return out;
  const walk = (n: TaxNodeT) => {
    out.add(n.id);
    n.children?.forEach(walk);
  };
  walk(f.node);
  return out;
}

export function makeNodeId(tax: Taxonomy, name: string, parentId: string | null): string {
  const existing = new Set(flatten(tax).map((f) => f.node.id));
  const index = indexTaxonomy(tax);
  const parent = parentId ? index.get(parentId) : undefined;
  const base = slugify(
    parent ? `${parent.areaId === parentId ? parentId : parent.areaId}-${name}` : name,
    40,
  );
  let id = base;
  let i = 2;
  while (existing.has(id)) id = `${base}-${i++}`;
  return id;
}

function mapNodes(nodes: TaxNodeT[], fn: (n: TaxNodeT) => TaxNodeT | null): TaxNodeT[] {
  const out: TaxNodeT[] = [];
  for (const n of nodes) {
    const mapped = fn(n);
    if (!mapped) continue;
    const children = mapped.children ? mapNodes(mapped.children, fn) : undefined;
    out.push({ ...mapped, ...(children ? { children } : {}) });
  }
  return out;
}

export interface NewNode {
  id?: string;
  name: string;
  color?: string;
  description?: string;
}

/** Add a node under `parentId` (or as a new area). Returns the new taxonomy and the node id. */
export function addNode(
  tax: Taxonomy,
  parentId: string | null,
  n: NewNode,
): { tax: Taxonomy; id: string } {
  const index = indexTaxonomy(tax);
  if (parentId) {
    const parent = index.get(parentId);
    if (!parent) throw new Error(`Unknown parent ${parentId}`);
    if (parent.depth + 1 >= MAX_DEPTH)
      throw new Error('Taxonomy is limited to 3 levels (Area › Category › Sub-category).');
  }
  if (n.id && index.has(n.id)) return { tax, id: n.id }; // idempotent (op re-application)
  const id = n.id ?? makeNodeId(tax, n.name, parentId);
  const node: TaxNodeT = {
    id,
    name: n.name.trim(),
    ...(n.color
      ? { color: n.color }
      : parentId
        ? {}
        : { color: nextColor(tax.areas.map((a) => a.color)) }),
    ...(n.description ? { description: n.description } : {}),
  };
  if (!parentId) return { tax: { areas: [...tax.areas, node] }, id };
  const areas = mapNodes(tax.areas, (x) =>
    x.id === parentId ? { ...x, children: [...(x.children ?? []), node] } : x,
  );
  return { tax: { areas }, id };
}

export function updateNode(
  tax: Taxonomy,
  id: string,
  patch: Partial<Omit<TaxNodeT, 'id' | 'children'>>,
): Taxonomy {
  return {
    areas: mapNodes(tax.areas, (x) => {
      if (x.id !== id) return x;
      const next: TaxNodeT = { ...x, ...patch };
      for (const k of Object.keys(next) as (keyof TaxNodeT)[])
        if (next[k] === undefined || next[k] === '') delete next[k];
      return next;
    }),
  };
}

/** Remove a node (and its subtree). Returns the removed ids so placements can be rewritten. */
export function deleteNode(
  tax: Taxonomy,
  id: string,
): { tax: Taxonomy; removed: Set<string>; parentId: string | null } {
  const f = indexTaxonomy(tax).get(id);
  if (!f) return { tax, removed: new Set(), parentId: null };
  const removed = subtreeIds(tax, id);
  return {
    tax: { areas: mapNodes(tax.areas, (x) => (x.id === id ? null : x)) },
    removed,
    parentId: f.parentId,
  };
}

/** Move `id` under `newParentId` (null = becomes an area) at `index`. */
export function moveNode(
  tax: Taxonomy,
  id: string,
  newParentId: string | null,
  index = Infinity,
): Taxonomy {
  const idx = indexTaxonomy(tax);
  const f = idx.get(id);
  if (!f) return tax;
  if (newParentId && subtreeIds(tax, id).has(newParentId)) return tax; // can't move into itself
  const subtreeDepth = (n: TaxNodeT): number =>
    1 + Math.max(0, ...(n.children ?? []).map(subtreeDepth));
  const parentDepth = newParentId ? (idx.get(newParentId)?.depth ?? 0) + 1 : 0;
  if (parentDepth + subtreeDepth(f.node) > MAX_DEPTH) return tax;
  const node = f.node;
  const without = mapNodes(tax.areas, (x) => (x.id === id ? null : x));
  const insert = (list: TaxNodeT[]) => {
    const copy = [...list];
    copy.splice(Math.min(index, copy.length), 0, node);
    return copy;
  };
  if (!newParentId) return { areas: insert(without) };
  return {
    areas: mapNodes(without, (x) =>
      x.id === newParentId ? { ...x, children: insert(x.children ?? []) } : x,
    ),
  };
}

/** Merge `fromId` into `intoId`: children move over; returns ids whose placements must be rewritten. */
export function mergeNodes(
  tax: Taxonomy,
  fromId: string,
  intoId: string,
): { tax: Taxonomy; rewrite: Map<string, string> } {
  const idx = indexTaxonomy(tax);
  const from = idx.get(fromId);
  const into = idx.get(intoId);
  const rewrite = new Map<string, string>();
  if (!from || !into || fromId === intoId || subtreeIds(tax, fromId).has(intoId))
    return { tax, rewrite };
  rewrite.set(fromId, intoId);
  let next: Taxonomy = tax;
  for (const child of from.node.children ?? []) next = moveNode(next, child.id, intoId);
  // Children that could not move (depth limit) collapse into the target too.
  for (const leftover of indexTaxonomy(next).get(fromId)?.node.children ?? []) {
    for (const sid of subtreeIds(next, leftover.id)) rewrite.set(sid, intoId);
  }
  next = deleteNode(next, fromId).tax;
  return { tax: next, rewrite };
}

/** Rewrite a placement list after deletes/merges; dedupes and keeps order. */
export function rewritePlacements(
  placements: string[],
  rewrite: Map<string, string | null>,
): string[] {
  const out: string[] = [];
  for (const p of placements) {
    const r = rewrite.has(p) ? rewrite.get(p) : p;
    if (r && !out.includes(r)) out.push(r);
  }
  return out;
}

/** Do two placement ids overlap (same node, or one is an ancestor of the other)? */
export function isWithin(index: Map<string, FlatNode>, placement: string, nodeId: string): boolean {
  const f = index.get(placement);
  return !!f && f.path.some((n) => n.id === nodeId);
}
