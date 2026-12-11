import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Maximize, Orbit, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import { frontier } from '@smr/core';
import { useData, useEdges, useTagMap, useTaxIndex } from '../lib/hooks';
import { go } from '../lib/router';
import { Empty } from '../components/bits';
import { Button, IconButton, cx } from '../components/ui';
import { Galaxy, DEFAULT_PHYSICS, type GalaxyApi, type Physics } from './Galaxy';
import { MapView } from './MapView';
import { Drawer } from './Drawer';
import {
  DEFAULT_FILTER,
  areaList,
  buildGraph,
  placeOf,
  shortTitle,
  type AreaInfo,
  type AtlasFilter,
} from './model';
import { prefersReducedMotion, useInk } from './ink';

const KEY = 'smr.atlas';

interface Saved {
  filter: AtlasFilter;
  physics: Physics;
  motion: boolean;
  depth: number;
}

function load(): Saved {
  const d: Saved = {
    filter: DEFAULT_FILTER,
    physics: DEFAULT_PHYSICS,
    motion: !prefersReducedMotion(),
    depth: 2,
  };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    return {
      filter: { ...d.filter, ...s.filter },
      physics: { ...d.physics, ...s.physics },
      motion: s.motion ?? d.motion,
      depth: s.depth ?? d.depth,
    };
  } catch {
    return d;
  }
}

export function AtlasView({ view, around }: { view?: 'map' | undefined; around?: string }) {
  const data = useData();
  const idx = useTaxIndex();
  const edges = useEdges(data);
  const ink = useInk();
  const [saved, setSaved] = useState(load);
  const { filter, physics, motion, depth } = saved;
  const patch = (p: Partial<Saved>) => setSaved((s) => ({ ...s, ...p }));
  const setFilter = (f: Partial<AtlasFilter>) => patch({ filter: { ...filter, ...f } });
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(saved)), [saved]);

  const [selected, setSelected] = useState<string | null>(null);
  const [mapFocus, setMapFocus] = useState<string | null>(null);
  const [panel, setPanel] = useState<'filters' | 'forces' | null>(null);
  const galaxy = useRef<GalaxyApi>(null);
  useEffect(() => setSelected(null), [around]);

  const front = useMemo(() => frontier(data, 2), [data]);
  const areas = useMemo(() => areaList(data, idx), [data, idx]);
  const aroundItem = around ? data.items.get(around) : undefined;
  const graph = useMemo(
    () =>
      buildGraph({
        data,
        idx,
        edges,
        frontier: front,
        filter,
        around: aroundItem ? { id: aroundItem.id, depth } : undefined,
      }),
    [data, idx, edges, front, filter, aroundItem, depth],
  );
  const citedBy = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of edges) if (e.kind === 'cites') m.set(e.target, (m.get(e.target) ?? 0) + 1);
    return m;
  }, [edges]);

  const isMap = view === 'map' && !around;
  const ghost = selected?.startsWith('ghost:')
    ? graph.nodes.find((n) => n.id === selected)?.ghost
    : undefined;

  const pick = (id: string) => {
    setSelected(id);
    if (isMap) {
      const it = data.items.get(id);
      if (it) setMapFocus(placeOf(it, idx) ?? null);
    } else galaxy.current?.centerOn(id);
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target as HTMLElement)?.closest('input, textarea')) {
        setSelected(null);
        setPanel(null);
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  if (!data.items.size)
    return (
      <div className="grid h-full place-items-center">
        <Empty title="Nothing to draw yet" icon={<Orbit size={22} />}>
          Add a few papers and they will appear here, joined by their citations.
        </Empty>
      </div>
    );

  const items = graph.nodes.filter((n) => !n.ghost);
  const cites = graph.links.filter((l) => l.kind === 'cites').length;
  const ghosts = graph.nodes.length - items.length;

  return (
    <div className="flex h-full flex-col">
      {/* ------------------------------------------------ top bar */}
      <div className="flex h-11 flex-none items-center gap-3 border-b border-line bg-surface px-3">
        {aroundItem ? (
          <>
            <span className="text-[12.5px] text-ink-3">Around</span>
            <span className="max-w-[340px] truncate text-[13.5px] font-semibold">
              {shortTitle(aroundItem.title, 60)}
            </span>
            <Seg
              value={String(depth)}
              options={[
                ['1', '1 step'],
                ['2', '2 steps'],
              ]}
              onChange={(v) => patch({ depth: Number(v) })}
            />
            <Button size="sm" variant="ghost" onClick={() => go({ name: 'atlas' })}>
              <X size={13} /> Whole library
            </Button>
          </>
        ) : (
          <Seg
            value={isMap ? 'map' : 'galaxy'}
            options={[
              ['galaxy', 'Citations'],
              ['map', 'Areas map'],
            ]}
            onChange={(v) => {
              setSelected(null);
              go(v === 'map' ? { name: 'atlas', view: 'map' } : { name: 'atlas' });
            }}
          />
        )}
        <span className="truncate text-[12px] text-ink-3">
          {items.length} {items.length === 1 ? 'item' : 'items'}
          {!isMap && ` · ${cites} citation ${cites === 1 ? 'link' : 'links'}`}
          {!isMap && ghosts > 0 && ` · ${ghosts} unsaved`}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Find
            nodes={
              isMap
                ? [...data.items.values()].map((it) => ({ id: it.id, title: it.title }))
                : graph.nodes.map((n) => ({
                    id: n.id,
                    title: n.item?.title ?? n.ghost?.title ?? n.label,
                  }))
            }
            onPick={pick}
          />
          {!isMap && (
            <IconButton label="Fit everything in view" onClick={() => galaxy.current?.fit()}>
              <Maximize size={15} />
            </IconButton>
          )}
          {!aroundItem && (
            <IconButton
              label="Filters"
              onClick={() => setPanel(panel === 'filters' ? null : 'filters')}
              className={cx(panel === 'filters' && 'bg-surface-2 text-ink')}
            >
              <FilterIcon active={!sameFilter(filter, DEFAULT_FILTER)} />
            </IconButton>
          )}
          {!isMap && (
            <IconButton
              label="Forces and motion"
              onClick={() => setPanel(panel === 'forces' ? null : 'forces')}
              className={cx(panel === 'forces' && 'bg-surface-2 text-ink')}
            >
              <SlidersHorizontal size={15} />
            </IconButton>
          )}
        </div>
      </div>

      {/* ------------------------------------------------ canvas */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {isMap ? (
          <MapView
            data={data}
            idx={idx}
            filter={filter}
            citedBy={citedBy}
            ink={ink}
            selectedId={selected}
            focus={mapFocus}
            onSelect={setSelected}
            onFocus={setMapFocus}
          />
        ) : (
          <Galaxy
            ref={galaxy}
            nodes={graph.nodes}
            links={graph.links}
            areas={areas}
            ink={ink}
            physics={physics}
            motion={motion}
            clusters={!aroundItem}
            selectedId={selected}
            focusId={aroundItem?.id}
            onSelect={setSelected}
            onOpen={(id) => !id.startsWith('ghost:') && go({ name: 'item', id })}
          />
        )}

        {panel === 'filters' && !aroundItem && (
          <FilterPanel
            filter={filter}
            areas={areas}
            galaxy={!isMap}
            ghostCount={front.length}
            onChange={setFilter}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === 'forces' && !isMap && (
          <ForcesPanel
            physics={physics}
            motion={motion}
            onPhysics={(p) => patch({ physics: { ...physics, ...p } })}
            onMotion={(m) => patch({ motion: m })}
            onReset={() => patch({ physics: DEFAULT_PHYSICS })}
            onClose={() => setPanel(null)}
          />
        )}

        {selected && (
          <Drawer
            selected={selected}
            ghost={ghost}
            edges={edges}
            idx={idx}
            around={around}
            onPick={pick}
            onClose={() => setSelected(null)}
          />
        )}

        {!isMap && <Legend around={!!aroundItem} lonely={!!aroundItem && graph.nodes.length < 2} />}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ panels

function Panel({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="absolute top-3 left-3 z-10 w-[250px] animate-fade-in rounded-md bg-surface p-3 shadow-pop ring-1 ring-line">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
          {title}
        </span>
        <IconButton label="Close" onClick={onClose} className="size-6">
          <X size={13} />
        </IconButton>
      </div>
      {children}
    </div>
  );
}

function FilterPanel({
  filter,
  areas,
  galaxy,
  ghostCount,
  onChange,
  onClose,
}: {
  filter: AtlasFilter;
  areas: AreaInfo[];
  galaxy: boolean;
  ghostCount: number;
  onChange: (f: Partial<AtlasFilter>) => void;
  onClose: () => void;
}) {
  const tags = useTagMap();
  const hidden = new Set(filter.hiddenAreas);
  return (
    <Panel title="Show" onClose={onClose}>
      <div className="-mx-1 mb-3 max-h-[260px] overflow-y-auto">
        {areas
          .filter((a) => a.count > 0)
          .map((a) => {
            const off = hidden.has(a.id);
            return (
              <button
                key={a.id}
                onClick={() =>
                  onChange({
                    hiddenAreas: off
                      ? filter.hiddenAreas.filter((x) => x !== a.id)
                      : [...filter.hiddenAreas, a.id],
                  })
                }
                className={cx(
                  'flex w-full items-center gap-2 rounded-sm px-1 py-[3px] text-left text-[12.5px] hover:bg-surface-2',
                  off && 'text-ink-3',
                )}
              >
                <span
                  className="size-2.5 flex-none rounded-[2px] border"
                  style={{
                    background: off ? 'transparent' : a.color,
                    borderColor: a.color,
                  }}
                />
                <span className={cx('flex-1 truncate', off && 'line-through')}>{a.name}</span>
                <span className="text-[11px] text-ink-3 tabular-nums">{a.count}</span>
              </button>
            );
          })}
      </div>
      <div className="space-y-2.5 border-t border-line pt-3 text-[12.5px]">
        <Row label="Status">
          <Seg
            value={filter.status}
            options={[
              ['all', 'All'],
              ['unread', 'To read'],
              ['read', 'Read'],
            ]}
            onChange={(v) => onChange({ status: v as AtlasFilter['status'] })}
          />
        </Row>
        <Row label="Tag">
          <select
            value={filter.tag ?? ''}
            onChange={(e) => onChange({ tag: e.target.value || null })}
            className="h-7 w-[132px] rounded-sm bg-surface-2 px-1.5 text-[12px] outline-none focus:ring-1 focus:ring-primary"
          >
            <option value="">Any tag</option>
            {[...tags.values()]
              .sort((a, b) => a.label.localeCompare(b.label))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
          </select>
        </Row>
        <Toggle
          label="Papers only"
          on={filter.papersOnly}
          onChange={(v) => onChange({ papersOnly: v })}
        />
        {galaxy && (
          <>
            <Toggle
              label="Items without links"
              on={filter.unlinked}
              onChange={(v) => onChange({ unlinked: v })}
            />
            <Toggle
              label="Links from notes ([[…]])"
              on={filter.mentions}
              onChange={(v) => onChange({ mentions: v })}
            />
            <div>
              <div className="mb-1 text-ink-2">Unsaved papers you keep citing</div>
              <Seg
                value={String(filter.ghosts)}
                options={[
                  ['0', 'Off'],
                  ['2', '2+'],
                  ['3', '3+'],
                  ['4', '4+'],
                ]}
                onChange={(v) => onChange({ ghosts: Number(v) })}
              />
              <p className="mt-1 text-[11px] leading-snug text-ink-3">
                Papers cited by that many of yours but not saved
                {ghostCount ? '' : ' (none found yet)'}.
              </p>
            </div>
          </>
        )}
        {!sameFilter(filter, DEFAULT_FILTER) && (
          <button
            onClick={() => onChange({ ...DEFAULT_FILTER, ghosts: filter.ghosts })}
            className="text-[12px] text-primary hover:underline"
          >
            Show everything
          </button>
        )}
      </div>
    </Panel>
  );
}

function ForcesPanel({
  physics,
  motion,
  onPhysics,
  onMotion,
  onReset,
  onClose,
}: {
  physics: Physics;
  motion: boolean;
  onPhysics: (p: Partial<Physics>) => void;
  onMotion: (m: boolean) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const slider = (key: keyof Physics, label: string, min = 0, max = 1, step = 0.05) => (
    <label className="block">
      <div className="mb-0.5 flex justify-between text-[12px] text-ink-2">
        <span>{label}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={physics[key]}
        onChange={(e) => onPhysics({ [key]: Number(e.target.value) })}
        className="h-1 w-full cursor-pointer accent-[var(--primary)]"
      />
    </label>
  );
  return (
    <Panel title="Forces" onClose={onClose}>
      <div className="space-y-2.5">
        {slider('areas', 'Group by area')}
        {slider('center', 'Pull to the middle')}
        {slider('repel', 'Push apart')}
        {slider('link', 'Link pull')}
        {slider('distance', 'Link length', 15, 140, 1)}
        <div className="border-t border-line pt-2.5">
          <Toggle label="Floating motion" on={motion} onChange={onMotion} />
        </div>
        <button
          onClick={onReset}
          className="flex items-center gap-1 text-[12px] text-ink-3 hover:text-ink"
        >
          <RotateCcw size={12} /> Reset forces
        </button>
      </div>
    </Panel>
  );
}

function Legend({ around, lonely }: { around: boolean; lonely: boolean }) {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-surface/85 px-2.5 py-1.5 text-[11px] leading-relaxed text-ink-3 ring-1 ring-line backdrop-blur">
      {lonely ? (
        <div className="text-ink-2">No links to other items yet.</div>
      ) : (
        <div className="flex items-center gap-1.5">
          <svg width="26" height="8" aria-hidden className="flex-none">
            <line x1="1" y1="4" x2="20" y2="4" stroke="currentColor" strokeWidth="1" />
            <path d="M20 1 L25 4 L20 7 Z" fill="currentColor" />
            <circle cx="9" cy="4" r="1.8" fill="var(--primary)" />
          </svg>
          builds on — dots flow toward the earlier work
        </div>
      )}
      <div>Click for details · double-click to open{around ? '' : ' · scroll to zoom'}</div>
    </div>
  );
}

// ------------------------------------------------------------------ small controls

function Find({
  nodes,
  onPick,
}: {
  nodes: { id: string; title: string }[];
  onPick: (id: string) => void;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const hits = q.trim()
    ? nodes.filter((n) => n.title.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 7)
    : [];
  const choose = (id: string) => {
    onPick(id);
    setQ('');
    setOpen(false);
  };
  return (
    <div className="relative">
      <Search
        size={13}
        className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-ink-3"
      />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setI(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setI((x) => Math.min(x + 1, hits.length - 1));
          else if (e.key === 'ArrowUp') setI((x) => Math.max(x - 1, 0));
          else if (e.key === 'Enter' && hits[i]) choose(hits[i].id);
          else if (e.key === 'Escape') (e.target as HTMLInputElement).blur();
          else return;
          e.preventDefault();
        }}
        placeholder="Find a paper…"
        className="h-7 w-52 rounded-md bg-surface-2 pr-2 pl-7 text-[12.5px] outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-primary"
      />
      {open && hits.length > 0 && (
        <div className="absolute top-8 right-0 z-30 w-80 rounded-md bg-surface p-1 shadow-pop ring-1 ring-line">
          {hits.map((h, k) => (
            <button
              key={h.id}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(h.id)}
              className={cx(
                'block w-full truncate rounded-sm px-2 py-1.5 text-left text-[12.5px]',
                k === i ? 'bg-surface-2 text-ink' : 'text-ink-2',
              )}
            >
              {h.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Seg({
  value,
  options,
  onChange,
}: {
  value: string;
  options: [string, string][];
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex rounded-md bg-surface-2 p-0.5">
      {options.map(([v, label]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={cx(
            'rounded-sm px-2 py-0.5 text-[12px] font-medium whitespace-nowrap',
            v === value
              ? 'bg-surface text-ink shadow-[0_0_0_1px_var(--line)]'
              : 'text-ink-3 hover:text-ink',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-ink-2">{label}</span>
      {children}
    </div>
  );
}

function Toggle({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex w-full items-center justify-between gap-2 text-left text-ink-2 hover:text-ink"
    >
      <span>{label}</span>
      <span
        className={cx(
          'relative h-4 w-7 flex-none rounded-full transition-colors',
          on ? 'bg-primary' : 'bg-line-strong',
        )}
      >
        <span
          className={cx(
            'absolute top-0.5 size-3 rounded-full bg-white transition-[left] duration-200',
            on ? 'left-3.5' : 'left-0.5',
          )}
        />
      </span>
    </button>
  );
}

function FilterIcon({ active }: { active: boolean }) {
  return (
    <span className="relative">
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M3 5h18M6 12h12M10 19h4" />
      </svg>
      {active && <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-primary" />}
    </span>
  );
}

function sameFilter(a: AtlasFilter, b: AtlasFilter) {
  return (
    a.tag === b.tag &&
    a.status === b.status &&
    a.papersOnly === b.papersOnly &&
    a.unlinked === b.unlinked &&
    a.mentions === b.mentions &&
    a.hiddenAreas.length === b.hiddenAreas.length
  );
}
