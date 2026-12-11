import { useEffect, useMemo, useRef, useState } from 'react';
import { hierarchy, pack, type HierarchyCircularNode } from 'd3-hierarchy';
import { colorHex, type FlatNode, type Item, type LibraryData, type TaxNodeT } from '@smr/core';
import { cx } from '../components/ui';
import { itemVisible, placeOf, shortTitle, type AtlasFilter } from './model';
import { alpha, type Ink } from './ink';

const SIZE = 1000;
const NEUTRAL = '#9A9BA0';

interface MNode {
  id: string;
  name: string;
  color: string;
  item?: Item;
  filed?: boolean;
  value?: number;
  children?: MNode[];
}

type C = HierarchyCircularNode<MNode>;

function buildTree(
  data: LibraryData,
  idx: Map<string, FlatNode>,
  filter: AtlasFilter,
  citedBy: Map<string, number>,
): MNode {
  const byPlace = new Map<string, Item[]>();
  const unsorted: Item[] = [];
  for (const it of data.items.values()) {
    if (!itemVisible(it, filter, idx)) continue;
    const p = placeOf(it, idx);
    if (!p) unsorted.push(it);
    else byPlace.set(p, [...(byPlace.get(p) ?? []), it]);
  }
  const leaf = (it: Item, color: string): MNode => ({
    id: it.id,
    name: it.title,
    color,
    item: it,
    filed: it.placements.some((p) => idx.has(p)),
    value: 1 + 0.7 * (citedBy.get(it.id) ?? 0),
  });
  const walk = (n: TaxNodeT): MNode | null => {
    const color = colorHex(idx.get(n.id)?.color, NEUTRAL);
    const kids = (n.children ?? []).map(walk).filter((x): x is MNode => !!x);
    const leaves = (byPlace.get(n.id) ?? []).map((it) => leaf(it, color));
    if (!kids.length && !leaves.length) return null;
    return { id: n.id, name: n.name, color, children: [...kids, ...leaves] };
  };
  const areas = data.taxonomy.areas.map(walk).filter((x): x is MNode => !!x);
  if (unsorted.length)
    areas.push({
      id: '~unsorted',
      name: 'Not sorted',
      color: NEUTRAL,
      children: unsorted.map((it) => leaf(it, NEUTRAL)),
    });
  return { id: '~root', name: 'All areas', color: NEUTRAL, children: areas };
}

interface View {
  x: number;
  y: number;
  r: number;
}

export function MapView({
  data,
  idx,
  filter,
  citedBy,
  ink,
  selectedId,
  focus,
  onSelect,
  onFocus,
}: {
  data: LibraryData;
  idx: Map<string, FlatNode>;
  filter: AtlasFilter;
  citedBy: Map<string, number>;
  ink: Ink;
  selectedId: string | null;
  focus: string | null;
  onSelect: (id: string | null) => void;
  onFocus: (id: string | null) => void;
}) {
  const root = useMemo(() => {
    const h = hierarchy(buildTree(data, idx, filter, citedBy))
      .sum((d) => d.value ?? 0)
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    return pack<MNode>()
      .size([SIZE, SIZE])
      .padding((d) => (d.depth === 0 ? 16 : d.depth === 1 ? 9 : 5))(h);
  }, [data, idx, filter, citedBy]);
  const all = useMemo(() => root.descendants(), [root]);
  const focusNode = all.find((d) => d.data.id === focus && d.children) ?? root;

  // ---------------------------------------------------------------- animated zoom
  const box = useRef<HTMLDivElement>(null);
  const [px, setPx] = useState(800);
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setPx(Math.min(el.clientWidth, el.clientHeight)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const target: View = { x: focusNode.x, y: focusNode.y, r: focusNode.r * 1.04 };
  const [view, setView] = useState<View>(target);
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    const from = viewRef.current;
    const to = target;
    if (Math.abs(from.x - to.x) + Math.abs(from.y - to.y) + Math.abs(from.r - to.r) < 0.5) return;
    const t0 = performance.now();
    const dur = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 520;
    let raf = 0;
    const step = () => {
      const t = dur ? Math.min(1, (performance.now() - t0) / dur) : 1;
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      // zoom in log space so the motion feels even
      const r = Math.exp(Math.log(from.r) + (Math.log(to.r) - Math.log(from.r)) * e);
      setView({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, r });
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.x, target.y, target.r]);

  const k = px / (view.r * 2); // screen px per layout unit
  const [hover, setHover] = useState<string | null>(null);
  const parentOf = (d: C) => (d.parent && d.parent.depth > 0 ? d.parent.data.id : null);

  const labelFor = (d: C) => {
    if (!d.children || d.depth === 0) return false;
    const sr = d.r * k;
    if (sr < 26) return false;
    return d.parent === focusNode || (sr > 90 && d.depth <= focusNode.depth + 2);
  };
  const leafCount = (d: C) => d.leaves().filter((l) => l.data.item).length;

  const crumbs = focusNode.ancestors().reverse();

  return (
    <div ref={box} className="absolute inset-0">
      <svg
        viewBox={`${view.x - view.r} ${view.y - view.r} ${view.r * 2} ${view.r * 2}`}
        className="size-full select-none"
        onClick={() => {
          onSelect(null);
          if (focusNode !== root) onFocus(parentOf(focusNode));
        }}
      >
        {all.map((d) => {
          if (d.depth === 0) return null;
          if (d.children) {
            const on = hover === d.data.id;
            return (
              <circle
                key={d.data.id}
                cx={d.x}
                cy={d.y}
                r={d.r}
                fill={alpha(d.data.color, (ink.dark ? 0.07 : 0.06) + (on ? 0.05 : 0))}
                stroke={alpha(d.data.color, d.depth === 1 ? 0.55 : 0.35)}
                strokeWidth={d.depth === 1 ? 1.2 : 0.8}
                vectorEffect="non-scaling-stroke"
                className="cursor-pointer transition-[fill] duration-200"
                onMouseEnter={() => setHover(d.data.id)}
                onMouseLeave={() => setHover((h) => (h === d.data.id ? null : h))}
                onClick={(e) => {
                  e.stopPropagation();
                  onFocus(d === focusNode ? parentOf(d) : d.data.id);
                }}
              />
            );
          }
          const it = d.data.item!;
          const sel = selectedId === it.id;
          const on = hover === it.id;
          return (
            <circle
              key={d.data.id}
              cx={d.x}
              cy={d.y}
              r={d.r}
              fill={d.data.filed ? d.data.color : alpha(d.data.color, 0.22)}
              fillOpacity={on ? 1 : 0.88}
              stroke={sel ? ink.primary : d.data.filed ? 'none' : d.data.color}
              strokeWidth={sel ? 2.2 : 1}
              strokeDasharray={!sel && !d.data.filed ? '3 2' : undefined}
              vectorEffect="non-scaling-stroke"
              className="cursor-pointer"
              onMouseEnter={() => setHover(it.id)}
              onMouseLeave={() => setHover((h) => (h === it.id ? null : h))}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(it.id);
              }}
            >
              <title>{it.title}</title>
            </circle>
          );
        })}

        {/* labels on top */}
        <g className="pointer-events-none">
          {all.map((d) => {
            if (labelFor(d)) {
              const fs = (d.depth === 1 ? 13 : 12) / k;
              return (
                <text
                  key={`l-${d.data.id}`}
                  x={d.x}
                  y={d.y - d.r + fs * 1.55}
                  textAnchor="middle"
                  fontSize={fs}
                  fontWeight={600}
                  fill={d.depth === 1 ? d.data.color : ink.ink2}
                  style={{ paintOrder: 'stroke' }}
                  stroke={ink.bg}
                  strokeWidth={3 / k}
                  strokeLinejoin="round"
                >
                  {d.data.name}
                  <tspan fontWeight={400} fill={ink.ink3}>
                    {' '}
                    · {leafCount(d)}
                  </tspan>
                </text>
              );
            }
            if (d.children || !d.data.item) return null;
            const sr = d.r * k;
            if (sr < 20 && hover !== d.data.id) return null;
            const fs = 10.5 / k;
            const max = Math.max(6, Math.floor((sr * 2) / 6.2));
            const inside = sr >= 20;
            return (
              <text
                key={`l-${d.data.id}`}
                x={d.x}
                y={inside ? d.y + fs * 0.35 : d.y + d.r + fs * 1.2}
                textAnchor="middle"
                fontSize={fs}
                fontWeight={500}
                fill={inside && d.data.filed ? '#fff' : ink.ink}
                stroke={inside ? undefined : ink.bg}
                strokeWidth={inside ? undefined : 3 / k}
                style={{ paintOrder: 'stroke' }}
              >
                {shortTitle(d.data.item.title, inside ? max : 40)}
              </text>
            );
          })}
        </g>
      </svg>

      <div className="absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-md bg-surface/90 px-2 py-1 text-[12px] ring-1 ring-line backdrop-blur">
        {crumbs.map((c, i) => (
          <span key={c.data.id} className="flex items-center gap-1">
            {i > 0 && <span className="text-ink-3">›</span>}
            <button
              onClick={() => onFocus(c.depth === 0 ? null : c.data.id)}
              className={cx(
                'rounded-sm px-1 hover:bg-surface-2',
                c === focusNode ? 'font-semibold text-ink' : 'text-ink-3',
              )}
            >
              {c.data.name}
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}

/** The tree node an item sits in on the map (for "find" and the drawer). */
export function mapPlaceOf(it: Item, idx: Map<string, FlatNode>): string | null {
  return placeOf(it, idx) ?? null;
}
