import {
  colorHex,
  type Edge,
  type FlatNode,
  type FrontierPaper,
  type Item,
  type LibraryData,
} from '@smr/core';

export const NO_AREA = '__none';
const NEUTRAL = '#9A9BA0';

export interface GNode {
  id: string;
  item?: Item;
  ghost?: FrontierPaper;
  /** Area used for grouping (from the primary placement, else the suggested one). */
  areaId: string;
  color: string;
  /** False when the item is not filed yet (only a suggestion) — drawn faded. */
  filed: boolean;
  r: number;
  label: string;
  citedBy: number;
  deg: number;
  phase: number;
  tilt: number;
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number | undefined;
  fy?: number | undefined;
}

export interface GLink {
  source: string | GNode;
  target: string | GNode;
  kind: 'cites' | 'mentions' | 'ghost';
}

export interface AreaInfo {
  id: string;
  name: string;
  color: string;
  count: number;
}

export interface AtlasFilter {
  hiddenAreas: string[];
  tag: string | null;
  status: 'all' | 'unread' | 'read';
  papersOnly: boolean;
  unlinked: boolean;
  mentions: boolean;
  /** 0 = off; otherwise show unsaved papers cited by at least this many visible items. */
  ghosts: number;
}

export const DEFAULT_FILTER: AtlasFilter = {
  hiddenAreas: [],
  tag: null,
  status: 'all',
  papersOnly: false,
  unlinked: true,
  mentions: true,
  ghosts: 0,
};

export function linkEnd(x: string | GNode): string {
  return typeof x === 'string' ? x : x.id;
}

/** "Depth Anything V2: …" → "Depth Anything V2"; long titles are cut. */
export function shortTitle(t: string, max = 34): string {
  const head = t.split(/:\s|\s[—–-]\s/)[0]!.trim();
  const s = head.length >= 3 && head.length <= max ? head : t;
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** The area an item belongs to and whether it is actually filed there. */
export function areaOf(it: Item, idx: Map<string, FlatNode>): { areaId: string; filed: boolean } {
  const filed = it.placements.find((p) => idx.has(p));
  if (filed) return { areaId: idx.get(filed)!.areaId, filed: true };
  const sug = it.suggestedPlacements.find((p) => idx.has(p));
  return { areaId: sug ? idx.get(sug)!.areaId : NO_AREA, filed: false };
}

/** Where an item sits in the tree (primary placement, else the suggested one). */
export function placeOf(it: Item, idx: Map<string, FlatNode>): string | undefined {
  return it.placements.find((p) => idx.has(p)) ?? it.suggestedPlacements.find((p) => idx.has(p));
}

export function itemVisible(it: Item, f: AtlasFilter, idx: Map<string, FlatNode>): boolean {
  if (f.papersOnly && it.kind !== 'paper') return false;
  if (f.status === 'read' && it.status !== 'read') return false;
  if (f.status === 'unread' && it.status === 'read') return false;
  if (f.tag && !it.tags.includes(f.tag)) return false;
  if (f.hiddenAreas.length && f.hiddenAreas.includes(areaOf(it, idx).areaId)) return false;
  return true;
}

export function areaList(data: LibraryData, idx: Map<string, FlatNode>): AreaInfo[] {
  const counts = new Map<string, number>();
  for (const it of data.items.values()) {
    const a = areaOf(it, idx).areaId;
    counts.set(a, (counts.get(a) ?? 0) + 1);
  }
  const out: AreaInfo[] = data.taxonomy.areas.map((a) => ({
    id: a.id,
    name: a.name,
    color: colorHex(idx.get(a.id)?.color, NEUTRAL),
    count: counts.get(a.id) ?? 0,
  }));
  if (counts.get(NO_AREA))
    out.push({ id: NO_AREA, name: 'Not sorted', color: NEUTRAL, count: counts.get(NO_AREA)! });
  return out;
}

function itemNode(it: Item, idx: Map<string, FlatNode>, citedBy: number): GNode {
  const { areaId, filed } = areaOf(it, idx);
  const r =
    it.kind === 'paper'
      ? 4.2 + 1.7 * Math.sqrt(citedBy)
      : it.kind === 'note'
        ? 3.2
        : 3.7 + 0.9 * Math.sqrt(citedBy);
  return {
    id: it.id,
    item: it,
    areaId,
    filed,
    color: areaId === NO_AREA ? NEUTRAL : colorHex(idx.get(areaId)?.color, NEUTRAL),
    r,
    label: shortTitle(it.title),
    citedBy,
    deg: 0,
    phase: hash(it.id) * Math.PI * 2,
    tilt: (hash(`${it.id}~`) - 0.5) * 0.36,
  };
}

function ghostNode(g: FrontierPaper, count: number): GNode {
  const id = `ghost:${g.key}`;
  return {
    id,
    ghost: g,
    areaId: NO_AREA,
    filed: true,
    color: NEUTRAL,
    r: 3.2 + 0.7 * Math.sqrt(count),
    label: shortTitle(g.title ?? g.arxiv ?? g.key),
    citedBy: count,
    deg: 0,
    phase: hash(id) * Math.PI * 2,
    tilt: (hash(`${id}~`) - 0.5) * 0.36,
  };
}

export interface GraphInput {
  data: LibraryData;
  idx: Map<string, FlatNode>;
  edges: Edge[];
  frontier: FrontierPaper[];
  filter: AtlasFilter;
  /** Local graph: only what is within `depth` links of this item. */
  around?: { id: string; depth: number } | undefined;
}

export function buildGraph({ data, idx, edges, frontier, filter, around }: GraphInput): {
  nodes: GNode[];
  links: GLink[];
} {
  const citedBy = new Map<string, number>();
  for (const e of edges)
    if (e.kind === 'cites') citedBy.set(e.target, (citedBy.get(e.target) ?? 0) + 1);
  const usable = edges.filter((e) => e.kind === 'cites' || filter.mentions);

  let ids: Set<string>;
  if (around) {
    ids = new Set([around.id]);
    let ring = [around.id];
    for (let d = 0; d < around.depth; d++) {
      const next: string[] = [];
      for (const e of usable)
        for (const [a, b] of [
          [e.source, e.target],
          [e.target, e.source],
        ] as const)
          if (ring.includes(a) && !ids.has(b) && data.items.has(b)) {
            ids.add(b);
            next.push(b);
          }
      ring = next;
    }
  } else {
    ids = new Set(
      [...data.items.values()].filter((it) => itemVisible(it, filter, idx)).map((it) => it.id),
    );
  }

  const links: GLink[] = usable
    .filter((e) => ids.has(e.source) && ids.has(e.target))
    .map((e) => ({ source: e.source, target: e.target, kind: e.kind }));

  const ghosts: GNode[] = [];
  if (!around && filter.ghosts > 0) {
    for (const g of frontier) {
      const by = g.citedBy.filter((c) => ids.has(c));
      if (by.length < filter.ghosts) continue;
      const n = ghostNode(g, by.length);
      ghosts.push(n);
      for (const c of by) links.push({ source: c, target: n.id, kind: 'ghost' });
    }
  }

  const deg = new Map<string, number>();
  for (const l of links) {
    const s = linkEnd(l.source);
    const t = linkEnd(l.target);
    deg.set(s, (deg.get(s) ?? 0) + 1);
    deg.set(t, (deg.get(t) ?? 0) + 1);
  }
  let nodes = [...ids].map((id) => itemNode(data.items.get(id)!, idx, citedBy.get(id) ?? 0));
  if (!around && !filter.unlinked) nodes = nodes.filter((n) => deg.get(n.id));
  nodes.push(...ghosts);
  for (const n of nodes) n.deg = deg.get(n.id) ?? 0;
  return { nodes, links };
}
