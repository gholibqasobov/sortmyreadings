import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import ForceGraph from 'force-graph';
import { PALETTE } from '@smr/core';
import { NO_AREA, linkEnd, type AreaInfo, type GLink, type GNode } from './model';
import { alpha, type Ink } from './ink';

export interface Physics {
  areas: number;
  center: number;
  repel: number;
  link: number;
  distance: number;
}

export const DEFAULT_PHYSICS: Physics = {
  areas: 0.5,
  center: 0.35,
  repel: 0.5,
  link: 0.5,
  distance: 42,
};

export interface GalaxyApi {
  centerOn: (id: string) => void;
  fit: () => void;
}

interface Props {
  nodes: GNode[];
  links: GLink[];
  areas: AreaInfo[];
  ink: Ink;
  physics: Physics;
  motion: boolean;
  /** Pull each area into its own cluster (off for the local graph). */
  clusters: boolean;
  selectedId: string | null;
  /** Local graph: this node is pinned in the middle and everything is labelled. */
  focusId?: string | undefined;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
}

type Force = ((alpha: number) => void) & {
  initialize?: (nodes: GNode[], ...rest: unknown[]) => void;
  [k: string]: unknown;
};

/**
 * Wrap a d3 force so it never goes fully quiet (`floor`, keeps papers floating) and never
 * kicks hard after the first layout (`cap`, so filter changes glide instead of jumping).
 */
function steady(f: Force, scale: (a: number) => number): Force {
  const g = ((a: number) => f(scale(a))) as Force;
  for (const k of Object.keys(f)) {
    const v = f[k];
    if (typeof v === 'function')
      g[k] = (...args: unknown[]) => {
        const r = (v as (...a: unknown[]) => unknown)(...args);
        return r === f ? g : r;
      };
  }
  return g;
}

const MUST = PALETTE.amber;

export const Galaxy = forwardRef<GalaxyApi, Props>(function Galaxy(props, ref) {
  const box = useRef<HTMLDivElement>(null);
  const fgRef = useRef<ForceGraph<GNode, GLink> | null>(null);
  const live = useRef({
    props,
    hover: null as string | null,
    near: new Map<string, Set<string>>(),
    centers: new Map<string, { x: number; y: number }>(),
    cap: 1,
    nodes: [] as GNode[],
    focus: undefined as string | undefined,
    timers: [] as ReturnType<typeof setTimeout>[],
    lastClick: { id: '', t: 0 },
  });
  live.current.props = props;

  // ---------------------------------------------------------------- create once
  useEffect(() => {
    const el = box.current!;
    const L = live.current;
    // A new canvas always starts with a fresh layout (and a fit), even if React re-mounts us.
    L.nodes = [];
    L.focus = '\u0000';
    const fg = new ForceGraph<GNode, GLink>(el);
    fgRef.current = fg;

    const scale = (a: number) => Math.min(Math.max(a, L.props.motion ? 0.03 : 0), L.cap);
    const charge = fg.d3Force('charge') as unknown as Force;
    const link = fg.d3Force('link') as unknown as Force;
    fg.d3Force('center', null);
    fg.d3Force('charge', steady(charge, scale) as never);
    fg.d3Force('link', steady(link, scale) as never);

    let ns: GNode[] = [];
    const keep = (a: number) => {
      const p = L.props.physics;
      const k = scale(a);
      const g = p.center * 0.035 * k;
      const c = L.props.clusters ? p.areas * 0.26 * k : 0;
      for (const n of ns) {
        if (n.x === undefined || n.y === undefined) continue;
        n.vx = (n.vx ?? 0) - n.x * g;
        n.vy = (n.vy ?? 0) - n.y * g;
        if (!c || n.ghost) continue;
        const ctr = L.centers.get(n.areaId);
        if (!ctr) continue;
        n.vx += (ctr.x - n.x) * c;
        n.vy += (ctr.y - n.y) * c;
      }
    };
    keep.initialize = (nodes: GNode[]) => void (ns = nodes);
    const collide = () => {
      for (let i = 0; i < ns.length; i++) {
        const a = ns[i]!;
        for (let j = i + 1; j < ns.length; j++) {
          const b = ns[j]!;
          const dx = (b.x ?? 0) - (a.x ?? 0);
          const dy = (b.y ?? 0) - (a.y ?? 0);
          const min = (a.r + b.r) * 1.35 + 3;
          const d2 = dx * dx + dy * dy;
          if (d2 >= min * min) continue;
          const d = Math.sqrt(d2) || 0.01;
          const push = ((min - d) / d) * 0.25;
          a.vx = (a.vx ?? 0) - dx * push;
          a.vy = (a.vy ?? 0) - dy * push;
          b.vx = (b.vx ?? 0) + dx * push;
          b.vy = (b.vy ?? 0) + dy * push;
        }
      }
    };
    collide.initialize = (nodes: GNode[]) => void (ns = nodes);
    const drift = () => {
      if (!L.props.motion) return;
      const t = performance.now() / 1000;
      for (const n of ns) {
        n.vx = (n.vx ?? 0) + Math.cos(t * 0.23 + n.phase) * 0.009;
        n.vy = (n.vy ?? 0) + Math.sin(t * 0.19 + n.phase * 1.7) * 0.009;
      }
    };
    drift.initialize = (nodes: GNode[]) => void (ns = nodes);
    fg.d3Force('keep', keep as never);
    fg.d3Force('collide', collide as never);
    fg.d3Force('drift', drift as never);

    const focusOf = () => L.hover ?? L.props.selectedId;
    const lit = (id: string) => {
      const f = focusOf();
      return !f || f === id || !!L.near.get(f)?.has(id);
    };
    const linkLit = (l: GLink) => {
      const f = focusOf();
      return !!f && (linkEnd(l.source) === f || linkEnd(l.target) === f);
    };
    const srcColor = (l: GLink) => (typeof l.source === 'object' ? l.source.color : '#999');

    fg.backgroundColor('rgba(0,0,0,0)')
      .nodeRelSize(1)
      .nodeVal((n) => n.r * n.r)
      .nodeLabel(() => '')
      .nodeCanvasObjectMode(() => 'replace')
      .nodeCanvasObject((n, ctx, s) => {
        const P = L.props;
        const f = focusOf();
        const on = lit(n.id);
        ctx.save();
        ctx.globalAlpha = on ? 1 : L.hover ? 0.14 : 0.3;
        drawNode(ctx, n, P.ink, s, P.selectedId === n.id);
        const label =
          n.id === f ||
          n.id === P.selectedId ||
          (f && on) ||
          !!P.focusId ||
          s >= 2 ||
          (!n.ghost && s >= 0.8 && n.citedBy >= 2) ||
          (!n.ghost && s >= 1.3 && n.citedBy >= 1);
        if (label) drawLabel(ctx, n, P.ink, s, n.id === f);
        ctx.restore();
      })
      .nodePointerAreaPaint((n, color, ctx) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(n.x ?? 0, n.y ?? 0, n.r * 1.35 + 1, 0, Math.PI * 2);
        ctx.fill();
      })
      .linkColor((l) => {
        const ink = L.props.ink;
        if (focusOf()) return linkLit(l) ? alpha(srcColor(l), 0.85) : alpha(ink.ink3, 0.06);
        if (l.kind === 'ghost') return alpha(ink.ink3, 0.22);
        return alpha(ink.ink3, ink.dark ? 0.4 : 0.32);
      })
      .linkWidth((l) => (linkLit(l) ? 1.5 : l.kind === 'cites' ? 1 : 0.8))
      .linkLineDash((l) =>
        l.kind === 'mentions' ? [3, 2.5] : l.kind === 'ghost' ? [1.6, 2.4] : null,
      )
      .linkCurvature((l) => (l.kind === 'ghost' ? 0.08 : 0.2))
      .linkDirectionalArrowLength((l) => (l.kind === 'cites' ? 3.4 : l.kind === 'ghost' ? 2.2 : 0))
      .linkDirectionalArrowRelPos(1)
      .linkDirectionalArrowColor((l) => {
        const ink = L.props.ink;
        if (focusOf()) return linkLit(l) ? srcColor(l) : alpha(ink.ink3, 0.08);
        return alpha(ink.ink3, ink.dark ? 0.6 : 0.5);
      })
      .linkDirectionalParticles((l) => (l.kind === 'cites' && L.props.motion ? 2 : 0))
      .linkDirectionalParticleSpeed(0.0042)
      .linkDirectionalParticleWidth((l) => (linkLit(l) ? 2.6 : 1.9))
      .linkDirectionalParticleColor((l) =>
        focusOf() && !linkLit(l) ? alpha(srcColor(l), 0.12) : srcColor(l),
      )
      .onRenderFramePre((ctx, s) => {
        if (!L.props.clusters) return;
        drawAreas(ctx, L.nodes, L.props.areas, L.props.ink, s, !!focusOf());
      })
      .onNodeHover((n) => {
        L.hover = n?.id ?? null;
        el.style.cursor = n ? 'pointer' : '';
      })
      .onNodeClick((n) => {
        const now = performance.now();
        if (L.lastClick.id === n.id && now - L.lastClick.t < 350) {
          L.lastClick = { id: '', t: 0 };
          L.props.onOpen(n.id);
          return;
        }
        L.lastClick = { id: n.id, t: now };
        L.props.onSelect(n.id);
      })
      .onBackgroundClick(() => L.props.onSelect(null))
      .d3AlphaMin(0)
      .d3AlphaDecay(0.028)
      .d3VelocityDecay(0.42)
      .cooldownTicks(Infinity)
      .cooldownTime(Infinity)
      .minZoom(0.25)
      .maxZoom(10)
      .autoPauseRedraw(false);

    const size = () => fg.width(el.clientWidth).height(el.clientHeight);
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);
    return () => {
      ro.disconnect();
      L.timers.forEach(clearTimeout);
      fg._destructor();
      el.replaceChildren();
      fgRef.current = null;
    };
  }, []);

  // ---------------------------------------------------------------- forces
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    const p = props.physics;
    const charge = fg.d3Force('charge') as unknown as Force;
    (charge.strength as (s: number) => Force)(-(8 + p.repel * 110));
    (charge.distanceMax as (d: number) => Force)(140);
    const link = fg.d3Force('link') as unknown as Force;
    (link.distance as (d: (l: GLink) => number) => Force)((l) =>
      l.kind === 'ghost' ? p.distance * 0.85 : p.distance,
    );
    (link.strength as (d: (l: GLink) => number) => Force)((l) => {
      const s = typeof l.source === 'object' ? l.source.deg : 1;
      const t = typeof l.target === 'object' ? l.target.deg : 1;
      return (p.link * 0.9) / Math.sqrt(Math.max(1, Math.min(s, t)));
    });
    live.current.cap = Math.max(live.current.cap, 0.3);
    fg.d3ReheatSimulation();
  }, [props.physics]);

  // ---------------------------------------------------------------- data
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    const L = live.current;
    const newFocus = L.focus !== props.focusId;
    L.focus = props.focusId;
    const prev = newFocus ? new Map<string, GNode>() : new Map(L.nodes.map((n) => [n.id, n]));

    const byId = new Map(props.nodes.map((n) => [n.id, n]));
    const left = props.areas
      .filter((a) => props.nodes.some((n) => !n.ghost && n.areaId === a.id))
      .map((a) => a.id);
    // Areas that cite each other sit side by side on the ring, so ropes stay short.
    const w = new Map<string, number>();
    for (const l of props.links) {
      const a = byId.get(linkEnd(l.source));
      const b = byId.get(linkEnd(l.target));
      if (!a || !b || a.ghost || b.ghost || a.areaId === b.areaId) continue;
      const k = [a.areaId, b.areaId].sort().join('|');
      w.set(k, (w.get(k) ?? 0) + 1);
    }
    const weight = (a: string, b: string) => w.get([a, b].sort().join('|')) ?? 0;
    const ring: string[] = left.length ? [left.shift()!] : [];
    while (left.length) {
      const last = ring[ring.length - 1]!;
      let best = 0;
      for (let i = 1; i < left.length; i++)
        if (weight(last, left[i]!) > weight(last, left[best]!)) best = i;
      ring.push(left.splice(best, 1)[0]!);
    }
    const R = ring.length > 1 ? 34 + 20 * Math.sqrt(props.nodes.length) : 0;
    L.centers = new Map(
      ring.map((id, i) => {
        const t = (i / ring.length) * Math.PI * 2 - Math.PI / 2;
        return [id, { x: Math.cos(t) * R, y: Math.sin(t) * R * 0.8 }];
      }),
    );

    let fresh = 0;
    const jitter = () => (Math.random() - 0.5) * 30;
    for (const n of props.nodes) {
      const p = prev.get(n.id);
      if (p?.x !== undefined) {
        n.x = p.x;
        n.y = p.y;
        n.vx = p.vx;
        n.vy = p.vy;
        continue;
      }
      if (n.ghost) continue;
      fresh++;
      const c = (props.clusters && L.centers.get(n.areaId)) || { x: 0, y: 0 };
      n.x = c.x + jitter();
      n.y = c.y + jitter();
    }
    // Unsaved papers start next to the papers that cite them.
    for (const n of props.nodes) {
      if (!n.ghost || n.x !== undefined) continue;
      const citers = props.links
        .filter((l) => linkEnd(l.target) === n.id)
        .map((l) => byId.get(linkEnd(l.source)))
        .filter((c): c is GNode => c?.x !== undefined);
      const mx = citers.reduce((s, c) => s + c.x!, 0) / (citers.length || 1);
      const my = citers.reduce((s, c) => s + c.y!, 0) / (citers.length || 1);
      n.x = mx + jitter();
      n.y = my + jitter();
    }
    for (const n of props.nodes) {
      n.fx = n.id === props.focusId ? 0 : undefined;
      n.fy = n.id === props.focusId ? 0 : undefined;
    }

    const near = new Map<string, Set<string>>();
    for (const l of props.links) {
      const s = linkEnd(l.source);
      const t = linkEnd(l.target);
      if (!near.has(s)) near.set(s, new Set());
      if (!near.has(t)) near.set(t, new Set());
      near.get(s)!.add(t);
      near.get(t)!.add(s);
    }
    L.near = near;
    L.nodes = props.nodes;

    const relayout = newFocus || fresh > props.nodes.length / 2;
    L.cap = relayout ? 1 : 0.3;
    fg.warmupTicks(relayout ? 220 : 0);
    fg.graphData({ nodes: props.nodes, links: props.links });
    if (!relayout) return;
    // Not cleared when the data changes again (e.g. details arriving) — only on unmount.
    L.timers.forEach(clearTimeout);
    L.timers = [
      setTimeout(() => {
        fg.zoomToFit(0, 50);
        if (fg.zoom() > 2.4) fg.zoom(2.4);
      }, 80),
      // …and once more after it has settled, gently.
      setTimeout(() => {
        fg.zoomToFit(500, 50);
        if (props.focusId) setTimeout(() => fg.zoom() > 2.4 && fg.zoom(2.4, 300), 520);
      }, 1400),
      setTimeout(() => (L.cap = 0.3), 2500),
    ];
  }, [props.nodes, props.links, props.areas, props.clusters, props.focusId]);

  useImperativeHandle(ref, () => ({
    centerOn(id) {
      const fg = fgRef.current;
      const n = live.current.nodes.find((x) => x.id === id);
      if (!fg || n?.x === undefined) return;
      fg.centerAt(n.x, n.y, 600);
      if (fg.zoom() < 2.2) fg.zoom(2.6, 600);
    },
    fit() {
      fgRef.current?.zoomToFit(500, 70);
    },
  }));

  return <div ref={box} className="absolute inset-0" />;
});

// ------------------------------------------------------------------ drawing

function sheetPath(ctx: CanvasRenderingContext2D, w: number, h: number, fold: number) {
  const x = -w / 2;
  const y = -h / 2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w - fold, y);
  ctx.lineTo(x + w, y + fold);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
}

function drawNode(ctx: CanvasRenderingContext2D, n: GNode, ink: Ink, s: number, selected: boolean) {
  const { r } = n;
  ctx.save();
  ctx.translate(n.x ?? 0, n.y ?? 0);
  if (selected) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.5 + 2 / s, 0, Math.PI * 2);
    ctx.strokeStyle = ink.primary;
    ctx.lineWidth = 1.6 / s;
    ctx.stroke();
  }
  ctx.rotate(n.tilt);
  const paper = ink.dark ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.9)';
  const fill = n.filed ? n.color : alpha(n.color, ink.dark ? 0.42 : 0.4);
  const detail = r * s > 4.5;
  let w = r * 1.6;
  let h = r * 2;

  if (n.ghost) {
    sheetPath(ctx, w, h, w * 0.34);
    ctx.fillStyle = ink.bg;
    ctx.fill();
    ctx.setLineDash([1.6 / s, 1.6 / s]);
    ctx.strokeStyle = ink.ink3;
    ctx.lineWidth = 1 / s;
    ctx.stroke();
    ctx.restore();
    return;
  }

  const kind = n.item!.kind;
  if (kind === 'note') {
    w = h = r * 1.9;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  } else if (kind === 'video') {
    w = r * 2.2;
    h = r * 1.55;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, r * 0.3);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.3, -r * 0.42);
    ctx.lineTo(r * 0.45, 0);
    ctx.lineTo(-r * 0.3, r * 0.42);
    ctx.closePath();
    ctx.fillStyle = paper;
    ctx.fill();
  } else if (kind === 'repo') {
    w = h = r * 1.8;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, r * 0.35);
    ctx.fillStyle = fill;
    ctx.fill();
    if (detail) {
      ctx.strokeStyle = paper;
      ctx.lineWidth = r * 0.16;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.2, -r * 0.4);
      ctx.lineTo(-r * 0.5, 0);
      ctx.lineTo(-r * 0.2, r * 0.4);
      ctx.moveTo(r * 0.2, -r * 0.4);
      ctx.lineTo(r * 0.5, 0);
      ctx.lineTo(r * 0.2, r * 0.4);
      ctx.stroke();
    }
  } else {
    const fold = kind === 'paper' ? w * 0.34 : 0;
    sheetPath(ctx, w, h, fold);
    ctx.fillStyle = fill;
    ctx.fill();
    if (fold) {
      ctx.beginPath();
      ctx.moveTo(w / 2 - fold, -h / 2);
      ctx.lineTo(w / 2 - fold, -h / 2 + fold);
      ctx.lineTo(w / 2, -h / 2 + fold);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fill();
    }
    if (detail) {
      ctx.fillStyle = n.filed ? paper : alpha(n.color, 0.7);
      const lh = Math.max(h * 0.07, 0.35);
      for (const [y, len] of [
        [-0.12, 0.62],
        [0.08, 0.62],
        [0.28, 0.42],
      ] as const)
        ctx.fillRect(-w * 0.31, h * y, w * len, lh);
    }
  }
  if (!n.filed) {
    if (kind === 'note') {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
    } else if (kind === 'paper' || kind === 'page')
      sheetPath(ctx, w, h, kind === 'paper' ? w * 0.34 : 0);
    else {
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, r * 0.3);
    }
    ctx.strokeStyle = n.color;
    ctx.lineWidth = 0.9 / s;
    ctx.stroke();
  }
  if (n.item!.priority === 'must-read') {
    ctx.beginPath();
    ctx.arc(-w / 2, -h / 2, Math.max(r * 0.34, 1.2), 0, Math.PI * 2);
    ctx.fillStyle = MUST;
    ctx.fill();
    ctx.lineWidth = 0.8 / s;
    ctx.strokeStyle = ink.bg;
    ctx.stroke();
  }
  ctx.restore();
}

function drawLabel(ctx: CanvasRenderingContext2D, n: GNode, ink: Ink, s: number, strong: boolean) {
  const fs = 11 / s;
  ctx.font = `${strong ? 600 : 450} ${fs}px ${ink.font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const x = n.x ?? 0;
  const y = (n.y ?? 0) + n.r * 1.2 + 2 / s;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.2 / s;
  ctx.strokeStyle = ink.bg;
  ctx.strokeText(n.label, x, y);
  ctx.fillStyle = strong ? ink.ink : n.ghost ? ink.ink3 : ink.ink2;
  ctx.fillText(n.label, x, y);
}

/** Soft "continent" behind each area's papers, with the area's name above it. */
function drawAreas(
  ctx: CanvasRenderingContext2D,
  nodes: GNode[],
  areas: AreaInfo[],
  ink: Ink,
  s: number,
  dim: boolean,
) {
  const groups = new Map<string, GNode[]>();
  for (const n of nodes) {
    if (n.ghost || n.x === undefined) continue;
    const g = groups.get(n.areaId) ?? [];
    g.push(n);
    groups.set(n.areaId, g);
  }
  for (const a of areas) {
    const g = groups.get(a.id);
    if (!g?.length) continue;
    const cx = g.reduce((t, n) => t + n.x!, 0) / g.length;
    const cy = g.reduce((t, n) => t + n.y!, 0) / g.length;
    // 80th-percentile spread, so one paper pulled away by a link doesn't inflate the halo
    const ds = g.map((n) => Math.hypot(n.x! - cx, n.y! - cy) + n.r * 2).sort((x, y) => x - y);
    const rad = Math.max(18, ds[Math.floor((ds.length - 1) * 0.8)]!) + 12;
    if (a.id !== NO_AREA) {
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      const k = (ink.dark ? 0.1 : 0.09) * (dim ? 0.5 : 1);
      grad.addColorStop(0, alpha(a.color, k));
      grad.addColorStop(0.7, alpha(a.color, k * 0.6));
      grad.addColorStop(1, alpha(a.color, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    const fs = 12.5 / s;
    ctx.font = `600 ${fs}px ${ink.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = alpha(a.id === NO_AREA ? ink.ink3 : a.color, dim ? 0.35 : 0.9);
    ctx.fillText(a.name, cx, cy - rad * 0.86);
  }
}
