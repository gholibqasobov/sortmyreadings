import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  History,
  LayoutGrid,
  List,
  Plus,
  RotateCcw,
  Star,
} from 'lucide-react';
import {
  colorHex,
  nodeLabel,
  type FlatNode,
  type Item,
  type ItemKind,
  type Status,
  type TaxNodeT,
} from '@smr/core';
import { useStore } from '../lib/store';
import {
  itemsIn,
  useCounts,
  useData,
  useEdges,
  useTagMap,
  useTaxIndex,
  areaHex,
} from '../lib/hooks';
import { go } from '../lib/router';
import { metaLine, plural, relTime } from '../lib/format';
import { TaxonomyTree } from '../components/TaxonomyTree';
import { ItemCard, ItemRow } from '../components/ItemCard';
import { Empty, KindIcon, TagChip, hueStyle } from '../components/bits';
import { Button, cx } from '../components/ui';

type Sort = 'added' | 'year' | 'title' | 'cited';

const KINDS: { k: ItemKind | 'all'; label: string }[] = [
  { k: 'all', label: 'All' },
  { k: 'paper', label: 'Papers' },
  { k: 'repo', label: 'Code' },
  { k: 'video', label: 'Videos' },
  { k: 'page', label: 'Pages' },
  { k: 'note', label: 'Notes' },
];

export function LibraryView({ node }: { node?: string | undefined }) {
  return (
    <div className="flex h-full">
      <aside className="hidden w-[264px] flex-none border-r border-line md:block">
        <TaxonomyTree selected={node} />
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto">
        {node ? <NodePage nodeId={node} /> : <Home />}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ home

const RESURFACE_DAYS = [3, 7, 14, 30, 90, 180];

function dueForResurface(it: Item, now = Date.now()): boolean {
  if (it.status !== 'read') return false;
  const last = it.reviewedAt ?? it.readAt;
  if (!last) return false;
  const gap = RESURFACE_DAYS[Math.min(it.reviews ?? 0, RESURFACE_DAYS.length - 1)]!;
  return now - new Date(last).getTime() > gap * 86400_000;
}

function Home() {
  const data = useData();
  const idx = useTaxIndex();
  const counts = useCounts();
  const items = useMemo(() => [...data.items.values()], [data.items]);
  const reading = items
    .filter((i) => i.status === 'reading')
    .sort((a, b) => (b.openedAt ?? b.addedAt).localeCompare(a.openedAt ?? a.addedAt));
  const must = items.filter(
    (i) => i.priority === 'must-read' && i.status !== 'read' && i.status !== 'reading',
  );
  const resurface = items
    .filter((i) => dueForResurface(i))
    .sort((a, b) => (a.reviewedAt ?? a.readAt ?? '').localeCompare(b.reviewedAt ?? b.readAt ?? ''));
  const inbox = items.filter((i) => i.status === 'inbox' || !i.placements.length).length;
  const recent = [...items].sort((a, b) => b.addedAt.localeCompare(a.addedAt)).slice(0, 12);
  const tagMap = useTagMap();

  if (!items.length && !data.taxonomy.areas.length) {
    return (
      <Empty title="Your library is empty" icon={<BookOpen size={22} />}>
        Paste any link with <span className="kbd">Ctrl V</span> — a paper, repo, video or page — or
        just write a thought to keep it as a note.
      </Empty>
    );
  }

  return (
    <div className="mx-auto max-w-[1280px] px-6 pt-6 pb-16 lg:px-10">
      <div className="mb-6 flex flex-wrap items-end gap-x-6 gap-y-2">
        <div>
          <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.01em]">
            {greeting()}
          </h1>
          <p className="mt-1 text-[13.5px] text-ink-2">
            {plural(items.length, 'item')} across {plural(data.taxonomy.areas.length, 'area')}
            {inbox ? (
              <>
                {' · '}
                <a
                  href="#/inbox"
                  className="font-medium text-ink underline-offset-2 hover:underline"
                >
                  {inbox} waiting in the Inbox
                </a>
              </>
            ) : null}
          </p>
        </div>
      </div>

      <ReadingNow items={reading} idx={idx} />

      {(must.length > 0 || resurface.length > 0) && (
        <div className="mb-8 grid gap-4 md:grid-cols-2">
          <TodayList
            title="Must read"
            icon={<Star size={14} className="fill-[#FAB005] text-[#FAB005]" />}
            items={must}
            idx={idx}
            empty="No must-reads waiting."
          />
          <ResurfaceCard items={resurface} />
        </div>
      )}

      <AreaOverview counts={counts} />

      {recent.length > 0 && (
        <section className="mt-10">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[13px] font-semibold tracking-wide text-ink-3 uppercase">
              Recently added
            </h2>
            <a
              href="#/place/~all"
              className="flex items-center gap-1 text-[12.5px] font-medium text-ink-2 hover:text-ink"
            >
              Everything <ArrowRight size={13} />
            </a>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
            {recent.map((it) => (
              <ItemCard key={it.id} item={it} idx={idx} tagMap={tagMap} enriching />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 5
    ? 'Late reading'
    : h < 12
      ? 'Good morning'
      : h < 18
        ? 'Good afternoon'
        : 'Good evening';
}

function TodayList({
  title,
  icon,
  items,
  idx,
  empty,
  show,
}: {
  title: string;
  icon: ReactNode;
  items: Item[];
  idx: Map<string, FlatNode>;
  empty: string;
  show?: 'progress';
}) {
  return (
    <div className="rounded-md bg-surface p-4 ring-1 ring-line">
      <div className="mb-2 flex items-center gap-2 text-[12.5px] font-semibold text-ink-2">
        {icon}
        {title}
        <span className="ml-auto font-normal text-ink-3">{items.length || ''}</span>
      </div>
      {!items.length && <p className="py-3 text-[12.5px] text-ink-3">{empty}</p>}
      <div className="-mx-2">
        {items.slice(0, 4).map((it) => (
          <button
            key={it.id}
            onClick={() => go({ name: 'item', id: it.id })}
            className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2"
          >
            <span
              className="h-7 w-1 flex-none rounded-full"
              style={{ background: areaHex(it, idx) }}
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium">{it.title}</div>
              {show === 'progress' && it.progress?.pages ? (
                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-surface-3">
                  <div
                    className="h-full rounded-full bg-ink-2"
                    style={{ width: `${(it.progress.page / it.progress.pages) * 100}%` }}
                  />
                </div>
              ) : (
                <div className="truncate text-[11.5px] text-ink-3">{metaLine(it)}</div>
              )}
            </div>
          </button>
        ))}
        {items.length > 4 && (
          <a
            href={title === 'Must read' ? '#/place/~must' : '#/queue'}
            className="block px-2 pt-1 text-[12px] text-ink-3 hover:text-ink"
          >
            +{items.length - 4} more
          </a>
        )}
      </div>
    </div>
  );
}

/** What I'm in the middle of: one row per open paper/video, newest first, with where I stopped. */
function ReadingNow({ items, idx }: { items: Item[]; idx: Map<string, FlatNode> }) {
  return (
    <section className="mb-8">
      <div className="mb-2.5 flex items-center gap-2">
        <BookOpen size={14} className="text-primary" />
        <h2 className="text-[13px] font-semibold text-ink-2">Reading now</h2>
        <span className="text-[12px] text-ink-3">{items.length || ''}</span>
        {items.length > 3 && (
          <a
            href="#/place/~reading"
            className="ml-auto flex items-center gap-1 text-[12px] text-ink-3 hover:text-ink"
          >
            All <ArrowRight size={12} />
          </a>
        )}
      </div>
      {!items.length ? (
        <div className="rounded-md bg-surface px-4 py-3.5 text-[12.5px] text-ink-3 ring-1 ring-line">
          Nothing open. Press <span className="font-medium text-ink-2">Read</span> on any paper or
          video — it stays here, with the page you stopped at, until you mark it done.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {items.slice(0, 6).map((it) => {
            const pct = it.progress?.pages
              ? Math.min(100, Math.round((it.progress.page / it.progress.pages) * 100))
              : undefined;
            const where =
              it.kind === 'video' && it.progress?.time
                ? `at ${fmtTime(it.progress.time)}`
                : it.progress?.page
                  ? `page ${it.progress.page}${it.progress.pages ? ` of ${it.progress.pages}` : ''}`
                  : 'not started';
            return (
              <div
                key={it.id}
                className="card-hover group flex items-center gap-3 rounded-md bg-surface p-2.5 ring-1 ring-line"
              >
                <button
                  onClick={() => go({ name: 'item', id: it.id })}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span
                    className="h-10 w-1 flex-none rounded-sm"
                    style={{ background: areaHex(it, idx) }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-medium text-ink">{it.title}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-ink-3">
                      <span>{where}</span>
                      {it.openedAt && <span>· {relTime(it.openedAt)}</span>}
                    </div>
                    {pct !== undefined && (
                      <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-sm bg-surface-3">
                        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </div>
                </button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => go({ name: 'read', id: it.id })}
                >
                  Continue
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function fmtTime(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

function ResurfaceCard({ items }: { items: Item[] }) {
  const dispatch = useStore((s) => s.dispatch);
  const [i, setI] = useState(0);
  const it = items[i % Math.max(items.length, 1)];
  return (
    <div className="flex flex-col rounded-md bg-surface p-4 ring-1 ring-line">
      <div className="mb-2 flex items-center gap-2 text-[12.5px] font-semibold text-ink-2">
        <History size={14} /> Remember this?
        <span className="ml-auto font-normal text-ink-3">{items.length || ''}</span>
      </div>
      {!it ? (
        <p className="py-3 text-[12.5px] text-ink-3">
          Papers you finish come back here after 3, 7, 14, 30… days, so they stick.
        </p>
      ) : (
        <>
          <button onClick={() => go({ name: 'item', id: it.id })} className="text-left">
            <div className="line-clamp-2 text-[15px] leading-snug font-semibold">{it.title}</div>
            <p className="mt-1.5 line-clamp-3 text-[13px] leading-relaxed text-ink-2">
              {it.summary || it.abstract || 'No summary yet — open it and write one line.'}
            </p>
          </button>
          <div className="mt-auto flex items-center gap-2 pt-3">
            <Button
              size="sm"
              onClick={() => {
                dispatch({
                  t: 'item.patch',
                  id: it.id,
                  set: { reviewedAt: new Date().toISOString(), reviews: (it.reviews ?? 0) + 1 },
                });
              }}
            >
              <RotateCcw size={12} /> Got it
            </Button>
            {items.length > 1 && (
              <Button size="sm" variant="ghost" onClick={() => setI(i + 1)}>
                Next
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function AreaOverview({ counts }: { counts: Map<string, { total: number; unread: number }> }) {
  const tax = useStore((s) => s.data.taxonomy);
  const total = tax.areas.reduce((s, a) => s + (counts.get(a.id)?.total ?? 0), 0);
  if (!tax.areas.length) return null;
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[13px] font-semibold tracking-wide text-ink-3 uppercase">Areas</h2>
      </div>
      {/* proportion strip: the whole library at a glance */}
      {total > 0 && (
        <div className="mb-4 flex h-2.5 w-full overflow-hidden rounded-full bg-surface-3">
          {tax.areas.map((a) => {
            const n = counts.get(a.id)?.total ?? 0;
            return n ? (
              <a
                key={a.id}
                href={`#/place/${encodeURIComponent(a.id)}`}
                title={`${a.name}: ${n}`}
                className="h-full transition-opacity hover:opacity-80"
                style={{ width: `${(n / total) * 100}%`, background: colorHex(a.color) }}
              />
            ) : null;
          })}
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3">
        {tax.areas.map((a) => (
          <AreaTile key={a.id} area={a} counts={counts} />
        ))}
      </div>
    </section>
  );
}

function AreaTile({
  area,
  counts,
}: {
  area: TaxNodeT;
  counts: Map<string, { total: number; unread: number }>;
}) {
  const c = counts.get(area.id) ?? { total: 0, unread: 0 };
  const hex = colorHex(area.color);
  const kids = area.children ?? [];
  return (
    <a
      href={`#/place/${encodeURIComponent(area.id)}`}
      className="group relative flex flex-col overflow-hidden card-hover rounded-md p-4 ring-1 ring-line"
      style={{
        background: `linear-gradient(160deg, color-mix(in oklab, ${hex} 13%, var(--surface)), var(--surface) 75%)`,
      }}
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-1 size-3 flex-none rounded-[4px]" style={{ background: hex }} />
        <div className="min-w-0 flex-1">
          <div className="text-[17px] leading-snug font-semibold">{area.name}</div>
          {area.description && (
            <div className="mt-0.5 line-clamp-2 text-[12.5px] text-ink-2">{area.description}</div>
          )}
        </div>
        <div className="text-right">
          <div className="text-[20px] leading-none font-semibold tabular-nums">{c.total}</div>
          <div className="mt-1 text-[11px] text-ink-3">
            {c.unread ? `${c.unread} unread` : c.total ? 'all read' : ''}
          </div>
        </div>
      </div>
      {kids.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1">
          {kids.slice(0, 6).map((k) => (
            <span
              key={k.id}
              className="rounded-md bg-surface/70 px-1.5 py-0.5 text-[11.5px] text-ink-2 ring-1 ring-line"
            >
              {k.name}
              <span className="ml-1 text-ink-3 tabular-nums">{counts.get(k.id)?.total || ''}</span>
            </span>
          ))}
          {kids.length > 6 && (
            <span className="px-1 text-[11.5px] text-ink-3">+{kids.length - 6}</span>
          )}
        </div>
      )}
      {c.total > 0 && (
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-surface-3">
          <div
            className="h-full rounded-full"
            style={{ width: `${((c.total - c.unread) / c.total) * 100}%`, background: hex }}
          />
        </div>
      )}
    </a>
  );
}

// ------------------------------------------------------------------ a place (area / category) or a smart list

function NodePage({ nodeId }: { nodeId: string }) {
  const data = useData();
  const idx = useTaxIndex();
  const counts = useCounts();
  const f = idx.get(nodeId);
  const special = nodeId.startsWith('~');

  const entries = useMemo(() => {
    if (nodeId === '~all')
      return [...data.items.values()].map((item) => ({ item, secondary: false }));
    if (nodeId === '~reading')
      return [...data.items.values()]
        .filter((i) => i.status === 'reading')
        .sort((a, b) => (b.openedAt ?? '').localeCompare(a.openedAt ?? ''))
        .map((item) => ({ item, secondary: false }));
    if (nodeId === '~must')
      return [...data.items.values()]
        .filter((i) => i.priority === 'must-read' && i.status !== 'read')
        .map((item) => ({ item, secondary: false }));
    return f ? itemsIn(data, idx, nodeId) : [];
  }, [data, idx, nodeId, f]);

  if (!special && !f) {
    return (
      <Empty title="This place no longer exists">
        It may have been renamed or merged.{' '}
        <a href="#/" className="font-medium text-ink underline">
          Back to the library
        </a>
      </Empty>
    );
  }

  const title =
    nodeId === '~all'
      ? 'Everything'
      : nodeId === '~must'
        ? 'Must read'
        : nodeId === '~reading'
          ? 'Reading'
          : f!.node.name;
  const hex = f ? colorHex(f.color) : undefined;
  const kids = f?.node.children ?? [];

  return (
    <div className="mx-auto max-w-[1280px] px-6 pt-5 pb-16 lg:px-10">
      {f && (
        <nav className="mb-2 flex flex-wrap items-center gap-1 text-[12.5px] text-ink-3">
          <a href="#/" className="hover:text-ink">
            Library
          </a>
          {f.path.slice(0, -1).map((n) => (
            <span key={n.id} className="flex items-center gap-1">
              <ChevronRight size={12} />
              <a href={`#/place/${encodeURIComponent(n.id)}`} className="hover:text-ink">
                {n.name}
              </a>
            </span>
          ))}
        </nav>
      )}
      <div className="mb-5 flex items-start gap-3">
        {hex && (
          <span className="mt-2.5 size-3.5 flex-none rounded-[4px]" style={{ background: hex }} />
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.01em]">{title}</h1>
          {f && <Description nodeId={nodeId} value={f.node.description} />}
        </div>
      </div>

      {kids.length > 0 && (
        <div className="mb-6 flex flex-wrap gap-2">
          {kids.map((k) => {
            const c = counts.get(k.id);
            return (
              <a
                key={k.id}
                href={`#/place/${encodeURIComponent(k.id)}`}
                className="group flex items-center gap-2 rounded-xl bg-surface px-3 py-2 text-[13px] shadow-card ring-1 ring-line hover:ring-line-strong"
                style={hueStyle(f?.color)}
              >
                <span className="chip-dot" />
                <span className="font-medium">{k.name}</span>
                <span className="text-[12px] text-ink-3 tabular-nums">{c?.total ?? 0}</span>
                {(k.children?.length ?? 0) > 0 && (
                  <span className="text-[11.5px] text-ink-3">
                    · {plural(k.children!.length, 'sub')}
                  </span>
                )}
              </a>
            );
          })}
        </div>
      )}

      <FilteredItems
        entries={entries}
        idx={idx}
        emptyText={
          f
            ? `Nothing in ${f.node.name} yet — drag cards onto it in the tree, or file from the Inbox.`
            : 'Nothing here yet.'
        }
      />
    </div>
  );
}

function Description({ nodeId, value }: { nodeId: string; value?: string | undefined }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(value ?? '');
  const dispatch = useStore((s) => s.dispatch);
  if (editing) {
    return (
      <input
        autoFocus
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          setEditing(false);
          if (v.trim() !== (value ?? ''))
            dispatch({ t: 'tax.update', id: nodeId, set: { description: v.trim() } });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setV(value ?? '');
            setEditing(false);
          }
        }}
        placeholder="What problem does this place collect?"
        className="mt-1 w-full max-w-2xl rounded-md bg-surface-2 px-2 py-1 text-[13.5px] outline-none"
      />
    );
  }
  return (
    <button
      onClick={() => {
        setV(value ?? '');
        setEditing(true);
      }}
      className={cx(
        'mt-1 max-w-2xl text-left text-[13.5px]',
        value ? 'text-ink-2' : 'text-ink-3 italic hover:text-ink-2',
      )}
    >
      {value || 'Add a one-line description…'}
    </button>
  );
}

export function FilteredItems({
  entries,
  idx,
  emptyText,
}: {
  entries: { item: Item; secondary: boolean }[];
  idx: Map<string, FlatNode>;
  emptyText: string;
}) {
  const data = useData();
  const tagMap = useTagMap();
  const view = useStore((s) => s.prefs.libraryView);
  const setPrefs = useStore((s) => s.setPrefs);
  const [kind, setKind] = useState<ItemKind | 'all'>('all');
  const [status, setStatus] = useState<Status | 'any' | 'unread'>('any');
  const [tags, setTags] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>('added');
  const edges = useEdges(data);

  const citedCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of edges) if (e.kind === 'cites') m.set(e.target, (m.get(e.target) ?? 0) + 1);
    return m;
  }, [edges]);

  const kindCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const { item } of entries) m.set(item.kind, (m.get(item.kind) ?? 0) + 1);
    return m;
  }, [entries]);

  const tagFacets = useMemo(() => {
    const m = new Map<string, number>();
    for (const { item } of entries) for (const t of item.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [entries]);

  const shown = useMemo(() => {
    let out = entries.filter(({ item }) => {
      if (kind !== 'all' && item.kind !== kind) return false;
      if (status === 'unread' && item.status === 'read') return false;
      if (status !== 'any' && status !== 'unread' && item.status !== status) return false;
      if (tags.length && !tags.every((t) => item.tags.includes(t))) return false;
      return true;
    });
    out = [...out].sort((a, b) => {
      if (a.secondary !== b.secondary) return a.secondary ? 1 : -1;
      switch (sort) {
        case 'year':
          return (
            (b.item.year ?? 0) - (a.item.year ?? 0) || b.item.addedAt.localeCompare(a.item.addedAt)
          );
        case 'title':
          return a.item.title.localeCompare(b.item.title);
        case 'cited':
          return (citedCount.get(b.item.id) ?? 0) - (citedCount.get(a.item.id) ?? 0);
        default:
          return b.item.addedAt.localeCompare(a.item.addedAt);
      }
    });
    return out;
  }, [entries, kind, status, tags, sort, citedCount]);

  if (!entries.length) {
    return (
      <div className="rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center text-[13.5px] text-ink-3">
        {emptyText}
        <div className="mt-4">
          <Button size="sm" onClick={() => useStore.getState().openAdd('')}>
            <Plus size={13} /> Add something
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="sticky top-0 z-10 -mx-2 mb-4 flex flex-wrap items-center gap-2 bg-bg/90 px-2 py-2 backdrop-blur">
        <div className="flex rounded-lg bg-surface-2 p-0.5">
          {KINDS.filter((k) => k.k === 'all' || kindCounts.get(k.k)).map((k) => (
            <button
              key={k.k}
              onClick={() => setKind(k.k)}
              className={cx(
                'flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium transition-colors',
                kind === k.k ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink',
              )}
            >
              {k.k !== 'all' && <KindIcon kind={k.k} size={12} />}
              {k.label}
              {k.k !== 'all' && (
                <span className="text-[11px] text-ink-3 tabular-nums">{kindCounts.get(k.k)}</span>
              )}
            </button>
          ))}
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as typeof status)}
          className="h-8 rounded-lg bg-surface-2 px-2 text-[12.5px] font-medium text-ink-2 outline-none"
          aria-label="Status filter"
        >
          <option value="any">Any status</option>
          <option value="unread">Unread</option>
          <option value="queue">To read</option>
          <option value="reading">Reading</option>
          <option value="read">Read</option>
          <option value="inbox">Inbox</option>
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
          className="h-8 rounded-lg bg-surface-2 px-2 text-[12.5px] font-medium text-ink-2 outline-none"
          aria-label="Sort"
        >
          <option value="added">Recently added</option>
          <option value="year">Newest papers</option>
          <option value="cited">Most cited by my papers</option>
          <option value="title">Title A–Z</option>
        </select>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-[12px] text-ink-3 tabular-nums">{shown.length}</span>
          <div className="flex rounded-lg bg-surface-2 p-0.5">
            <button
              onClick={() => setPrefs({ libraryView: 'cards' })}
              className={cx(
                'grid size-7 place-items-center rounded-md',
                view === 'cards' ? 'bg-surface text-ink shadow-card' : 'text-ink-3',
              )}
              aria-label="Cards"
            >
              <LayoutGrid size={14} />
            </button>
            <button
              onClick={() => setPrefs({ libraryView: 'list' })}
              className={cx(
                'grid size-7 place-items-center rounded-md',
                view === 'list' ? 'bg-surface text-ink shadow-card' : 'text-ink-3',
              )}
              aria-label="List"
            >
              <List size={14} />
            </button>
          </div>
        </div>
        {tagFacets.length > 0 && (
          <div className="flex w-full flex-wrap gap-1.5">
            {tagFacets.slice(0, 16).map(([t, n]) => {
              const tag = tagMap.get(t) ?? { id: t, label: t };
              const on = tags.includes(t);
              return (
                <button
                  key={t}
                  onClick={() => setTags(on ? tags.filter((x) => x !== t) : [...tags, t])}
                  className={cx('transition-opacity', !on && tags.length > 0 && 'opacity-50')}
                >
                  <TagChip tag={{ ...tag, label: `${tag.label} ${n}` }} />
                </button>
              );
            })}
            {tags.length > 0 && (
              <button
                onClick={() => setTags([])}
                className="px-1.5 text-[12px] text-ink-3 hover:text-ink"
              >
                clear
              </button>
            )}
          </div>
        )}
      </div>
      {view === 'cards' ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
          {shown.map(({ item, secondary }) => (
            <ItemCard
              key={item.id}
              item={item}
              idx={idx}
              tagMap={tagMap}
              secondary={secondary}
              enriching
            />
          ))}
        </div>
      ) : (
        <div className="-mx-3">
          {shown.map(({ item, secondary }) => (
            <ItemRow key={item.id} item={item} idx={idx} tagMap={tagMap} secondary={secondary} />
          ))}
        </div>
      )}
    </>
  );
}

export function placeTitle(idx: Map<string, FlatNode>, id: string) {
  return nodeLabel(idx, id);
}
