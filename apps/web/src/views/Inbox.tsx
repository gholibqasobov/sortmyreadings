import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CornerDownLeft,
  ExternalLink,
  Paperclip,
  PartyPopper,
  Sparkle,
  Trash2,
  SkipForward,
  Search,
  Star,
  AlertTriangle,
} from 'lucide-react';
import {
  findDuplicate,
  fromArxiv,
  itemFromResolved,
  nodeLabel,
  resolveCanonical,
  suggestPlacementsForText,
  suggestTagsForText,
  type Item,
  type LinkType,
} from '@smr/core';
import { useStore } from '../lib/store';
import { useData, useSearchIndex, useTagMap, useTaxIndex, isInbox, areaHex } from '../lib/hooks';
import { enrichNow } from '../lib/enrich';
import { go } from '../lib/router';
import { hostOf, metaLine, relTime } from '../lib/format';
import {
  Cover,
  Empty,
  KindIcon,
  MustReadStar,
  PlaceChip,
  TagChip,
  hueStyle,
} from '../components/bits';
import { PlaceList, TagList, TagPicker } from '../components/Pickers';
import { Button, Kbd, Spinner, cx } from '../components/ui';
import { Command } from 'cmdk';
import { Dialog, Popover } from 'radix-ui';

const MATERIAL: Record<string, LinkType> = {
  repo: 'code',
  video: 'video',
  page: 'project',
  note: 'other',
  paper: 'other',
};

export function InboxView() {
  const data = useData();
  const queue = useMemo(
    () =>
      [...data.items.values()].filter(isInbox).sort((a, b) => b.addedAt.localeCompare(a.addedAt)),
    [data.items],
  );
  const [skipped, setSkipped] = useState<string[]>([]);
  const [done, setDone] = useState(0);
  const ordered = useMemo(() => {
    const s = new Set(skipped);
    return [
      ...queue.filter((i) => !s.has(i.id)),
      ...skipped.map((id) => queue.find((q) => q.id === id)).filter(Boolean),
    ] as Item[];
  }, [queue, skipped]);
  const current = ordered[0];

  if (!current) {
    return (
      <div className="grid h-full place-items-center">
        <Empty
          title={done ? `Inbox zero — ${done} sorted` : 'Inbox zero'}
          icon={<PartyPopper size={22} />}
        >
          Everything is filed. New links you paste without choosing a place land here.
          <div className="mt-4 flex justify-center gap-2">
            <Button size="sm" onClick={() => go({ name: 'library' })}>
              Open the library
            </Button>
          </div>
        </Empty>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1180px] px-6 pt-5 pb-20 lg:px-10">
        <div className="mb-4 flex items-center gap-4">
          <h1 className="text-[24px] font-semibold">Inbox</h1>
          <div className="h-1.5 max-w-sm flex-1 overflow-hidden rounded-full bg-surface-3">
            <div
              className="h-full rounded-full bg-[#40C057] transition-[width] duration-500"
              style={{ width: `${(done / Math.max(done + queue.length, 1)) * 100}%` }}
            />
          </div>
          <span className="text-[12.5px] text-ink-3 tabular-nums">
            {queue.length} left{done ? ` · ${done} sorted` : ''}
          </span>
        </div>
        <Triage
          key={current.id}
          item={current}
          next={ordered[1]}
          onDone={() => setDone((d) => d + 1)}
          onSkip={() => setSkipped((s) => [...s.filter((x) => x !== current.id), current.id])}
        />
      </div>
    </div>
  );
}

function Triage({
  item,
  next,
  onDone,
  onSkip,
}: {
  item: Item;
  next?: Item | undefined;
  onDone: () => void;
  onSkip: () => void;
}) {
  const data = useData();
  const idx = useTaxIndex();
  const tagMap = useTagMap();
  const ms = useSearchIndex();
  const recent = useStore((s) => s.recentPlaces);
  const dispatch = useStore((s) => s.dispatch);
  const toast = useStore((s) => s.toast);
  const usePlace = useStore((s) => s.usePlace);

  // A proposal that came with the item (seed import / resolver hints) starts pre-selected,
  // so accepting it is a single Enter.
  const [placements, setPlacements] = useState<string[]>(() =>
    item.placements.length ? item.placements : item.suggestedPlacements.filter((p) => idx.has(p)),
  );
  const [tags, setTags] = useState<string[]>(() => [
    ...new Set([...item.tags, ...item.suggestedTags.filter((t) => tagMap.has(t))]),
  ]);
  const [must, setMust] = useState(item.priority === 'must-read');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => enrichNow(item), [item]);
  // Warm up the next one too, so it's ready when we get there.
  useEffect(() => {
    if (next) enrichNow(next);
  }, [next]);

  const text = [item.title, item.abstract ?? item.description ?? '', item.sourceNote ?? ''].join(
    ' ',
  );
  const suggested = useMemo(() => {
    const seed = item.suggestedPlacements.filter((p) => idx.has(p));
    const sim = suggestPlacementsForText(data, text, ms, item.id, 4);
    return [...new Set([...seed, ...sim])].slice(0, 5);
  }, [item, data, ms, idx, text]);
  const quick = useMemo(
    () => [...new Set([...suggested, ...recent.filter((r) => idx.has(r))])].slice(0, 9),
    [suggested, recent, idx],
  );
  const tagSugg = useMemo(
    () =>
      [
        ...new Set([
          ...item.suggestedTags.filter((t) => tagMap.has(t)),
          ...suggestTagsForText(data, text, ms, item.id, tags),
        ]),
      ]
        .filter((t) => !tags.includes(t))
        .slice(0, 6),
    [item, data, ms, text, tags, tagMap],
  );

  const dup = useMemo(() => {
    const d = findDuplicate(data, item.id, item.title);
    return d && d.id !== item.id ? d : undefined;
  }, [data, item]);
  const hint = item.paperHint && item.paperHint !== item.id ? item.paperHint : undefined;
  const hintItem = hint ? data.items.get(hint) : undefined;
  const target = placements.length ? placements : suggested[0] ? [suggested[0]] : [];

  function file() {
    if (!target.length) {
      setPickerOpen(true);
      return;
    }
    dispatch({
      t: 'item.patch',
      id: item.id,
      set: {
        placements: target,
        tags,
        status: 'queue',
        suggestedPlacements: [],
        suggestedTags: [],
        ...(must ? { priority: 'must-read' as const } : {}),
      },
      ...(must ? {} : { unset: ['priority' as const] }),
    });
    target.forEach(usePlace);
    toast({ text: `Filed in ${nodeLabel(idx, target[0]!)}`, tone: 'success' });
    onDone();
  }

  function remove() {
    const notes = data.notes.get(item.id);
    dispatch({ t: 'item.delete', id: item.id });
    toast({
      text: 'Deleted',
      action: {
        label: 'Undo',
        run: () => dispatch({ t: 'item.add', item, ...(notes ? { notes } : {}) }),
      },
    });
    onDone();
  }

  function attach(paperId: string) {
    const paper = data.items.get(paperId);
    if (!paper) return;
    dispatch({
      t: 'item.attach',
      id: item.id,
      to: paperId,
      linkType: MATERIAL[item.kind] ?? 'other',
    });
    toast({
      text: `Attached to “${paper.title}”`,
      tone: 'success',
      action: { label: 'Open', run: () => go({ name: 'item', id: paperId }) },
    });
    onDone();
  }

  async function addPaperWithThis() {
    if (!hint) return;
    setBusy(true);
    try {
      const c = fromArxiv(hint.replace(/^arxiv-/, ''));
      const prefs = useStore.getState().prefs;
      const r = await resolveCanonical(
        c,
        prefs.openAlexKey ? { openAlexKey: prefs.openAlexKey } : {},
      ).catch(() => undefined);
      const paper = itemFromResolved(c, r, {
        placements: target,
        tags,
        status: target.length ? 'queue' : 'inbox',
        addedAt: item.addedAt,
        source: item.source ?? 'web',
        ...(item.sourceNote ? { sourceNote: item.sourceNote } : {}),
        ...(must || item.priority ? { priority: 'must-read' as const } : {}),
        ...(r?.sources.length ? {} : { enrich: 'pending' as const }),
      });
      paper.links = [
        ...paper.links.filter((l) => l.url !== item.url),
        {
          type: MATERIAL[item.kind] ?? 'other',
          url: item.url ?? '',
          ...(item.links.find((l) => l.type === 'code')?.stars !== undefined
            ? { stars: item.links.find((l) => l.type === 'code')!.stars! }
            : {}),
        },
      ];
      const ops: Parameters<typeof dispatch>[0] = [
        { t: 'item.add', item: paper },
        { t: 'item.delete', id: item.id },
      ];
      if (r?.refs?.length)
        ops.push({
          t: 'refs.set',
          id: paper.id,
          data: { source: r.refsSource, updatedAt: new Date().toISOString(), refs: r.refs },
        });
      dispatch(ops);
      toast({
        text: `Added “${paper.title}” with the ${item.kind === 'repo' ? 'code' : 'page'} attached`,
        tone: 'success',
      });
      onDone();
    } finally {
      setBusy(false);
    }
  }

  // keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable) return;
      if (pickerOpen || tagOpen || attachOpen || document.querySelector('[role="dialog"]')) return;
      const k = e.key;
      if (k === 'Enter') {
        e.preventDefault();
        file();
      } else if (/^[1-9]$/.test(k)) {
        const p = quick[Number(k) - 1];
        if (p) setPlacements((ps) => (ps.includes(p) ? ps.filter((x) => x !== p) : [...ps, p]));
      } else if (k === '/') {
        e.preventDefault();
        setPickerOpen(true);
      } else if (k === 't') {
        e.preventDefault();
        setTagOpen(true);
      } else if (k === '!') setMust((m) => !m);
      else if (k === 'a' && item.kind !== 'paper') {
        e.preventDefault();
        if (hintItem) attach(hintItem.id);
        else setAttachOpen(true);
      } else if (k === 's') onSkip();
      else if (k === 'd' || k === 'Delete') remove();
      else if (k === 'o' && item.url) window.open(item.url, '_blank', 'noopener');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const pending = item.enrich === 'pending';
  const hue = areaHex({ ...item, placements: target }, idx);

  return (
    <div ref={rootRef} className="grid animate-pop-in gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      {/* the thing */}
      <article className="overflow-hidden rounded-2xl bg-surface shadow-card ring-1 ring-line">
        <div className="flex flex-col gap-5 p-5 sm:flex-row">
          <Cover item={item} hue={hue} className="aspect-[16/10] w-full flex-none sm:w-[240px]" />
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11.5px] font-medium tracking-wide text-ink-3 uppercase">
              <KindIcon kind={item.kind} size={12} />
              {item.kind}
              {item.url && <span className="normal-case">· {hostOf(item.url)}</span>}
              <span className="normal-case">· saved {relTime(item.addedAt)}</span>
              {pending && (
                <span className="ml-1 inline-flex items-center gap-1 normal-case">
                  <Spinner size={11} /> fetching details
                </span>
              )}
            </div>
            <h2 className="text-[22px] leading-snug font-semibold tracking-[-0.01em]">
              {item.title}
            </h2>
            <p className="mt-1 text-[13px] text-ink-2">{metaLine(item)}</p>
            {item.url && (
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-[12.5px] text-ink-3 hover:text-ink"
              >
                Open original <ExternalLink size={12} /> <Kbd>o</Kbd>
              </a>
            )}
          </div>
        </div>

        {item.sourceNote && (
          <div className="mx-5 mb-4 rounded-xl border-l-[3px] border-[#FAB005] bg-surface-2 px-4 py-2.5 text-[13.5px] whitespace-pre-wrap text-ink">
            <div className="mb-0.5 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
              Your note when saving
            </div>
            {item.sourceNote}
          </div>
        )}
        {(item.summary || item.abstract || item.description) && (
          <p className="mx-5 mb-5 line-clamp-[8] text-[14.5px] leading-relaxed text-ink-2">
            {item.summary || item.abstract || item.description}
          </p>
        )}
        {pending && !item.abstract && (
          <div className="mx-5 mb-5 space-y-2">
            <div className="skeleton h-3 w-full rounded" />
            <div className="skeleton h-3 w-11/12 rounded" />
            <div className="skeleton h-3 w-4/5 rounded" />
          </div>
        )}

        {item.links.length > 0 && (
          <div className="mx-5 mb-5 flex flex-wrap gap-2">
            {item.links.map((l) => (
              <a
                key={l.url}
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 text-[12.5px] font-medium text-ink-2 hover:text-ink"
              >
                {l.type}
                {l.stars !== undefined && <span className="text-ink-3">★ {l.stars}</span>}
                <ExternalLink size={11} />
              </a>
            ))}
          </div>
        )}

        {dup && (
          <div className="mx-5 mb-4 flex items-center gap-3 rounded-xl bg-[color-mix(in_oklab,#FD7E14_12%,var(--surface))] px-4 py-3 text-[13px]">
            <AlertTriangle size={16} className="flex-none text-[#E8590C]" />
            <span className="min-w-0 flex-1">
              Looks like <b>{dup.title}</b>, which is already in your library.
            </span>
            <Button size="sm" onClick={() => remove()}>
              Delete this copy
            </Button>
          </div>
        )}

        {hint && item.kind !== 'paper' && (
          <div className="mx-5 mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-[color-mix(in_oklab,#845EF7_10%,var(--surface))] px-4 py-3 text-[13px]">
            <Sparkle size={16} className="flex-none text-[#845EF7]" />
            {hintItem ? (
              <>
                <span className="min-w-0 flex-1">
                  This is the{' '}
                  {item.kind === 'repo' ? 'code' : item.kind === 'video' ? 'video' : 'project page'}{' '}
                  of <b>{hintItem.title}</b>.
                </span>
                <Button size="sm" variant="primary" onClick={() => attach(hintItem.id)}>
                  <Paperclip size={13} /> Attach to it <Kbd>a</Kbd>
                </Button>
              </>
            ) : (
              <>
                <span className="min-w-0 flex-1">
                  This {item.kind === 'repo' ? 'repo' : 'page'} belongs to paper{' '}
                  <b>arXiv {hint.replace('arxiv-', '')}</b>.
                </span>
                <Button size="sm" onClick={() => void addPaperWithThis()} disabled={busy}>
                  {busy ? <Spinner /> : <ArrowRight size={13} />} Save the paper, attach this
                </Button>
              </>
            )}
          </div>
        )}
      </article>

      {/* where it goes */}
      <aside className="space-y-5">
        <div className="rounded-2xl bg-surface p-4 shadow-card ring-1 ring-line">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">
              File to
            </h3>
            <button
              className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[12px] text-ink-2 hover:bg-surface-2 hover:text-ink"
              onClick={() => setPickerOpen(true)}
            >
              <Search size={12} /> Find or create <Kbd>/</Kbd>
            </button>
            {/* controlled open via keyboard */}
            {pickerOpen && (
              <KeyboardPlacePicker
                selected={placements}
                suggestions={suggested}
                onClose={() => setPickerOpen(false)}
                onPick={(id) => {
                  setPlacements((ps) => (ps.includes(id) ? ps : [...ps, id]));
                  setPickerOpen(false);
                }}
              />
            )}
          </div>
          <div className="space-y-1">
            {quick.map((p, i) => {
              const on = placements.includes(p);
              const f = idx.get(p);
              const isSugg = suggested.includes(p);
              return (
                <button
                  key={p}
                  onClick={() =>
                    setPlacements((ps) => (on ? ps.filter((x) => x !== p) : [...ps, p]))
                  }
                  className={cx(
                    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors',
                    on
                      ? 'bg-surface-3 text-ink ring-1 ring-line-strong'
                      : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
                  )}
                  style={hueStyle(f?.color)}
                >
                  <Kbd>{i + 1}</Kbd>
                  <span className="chip-dot" />
                  <span className="min-w-0 flex-1 truncate">
                    {f?.path.slice(0, -1).map((n) => (
                      <span key={n.id} className="text-ink-3">
                        {n.name} ›{' '}
                      </span>
                    ))}
                    <span className="font-medium">{f?.node.name}</span>
                  </span>
                  {on ? (
                    <Check size={14} />
                  ) : (
                    isSugg && <span className="text-[10.5px] text-ink-3">suggested</span>
                  )}
                </button>
              );
            })}
            {!quick.length && (
              <p className="py-2 text-[12.5px] text-ink-3">
                No suggestions yet. Press / to pick a place or type a new one.
              </p>
            )}
          </div>
          {placements.filter((p) => !quick.includes(p)).length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {placements
                .filter((p) => !quick.includes(p))
                .map((p) => (
                  <PlaceChip
                    key={p}
                    id={p}
                    idx={idx}
                    primary
                    onRemove={() => setPlacements((ps) => ps.filter((x) => x !== p))}
                  />
                ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-surface p-4 shadow-card ring-1 ring-line">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Tags</h3>
            <Popover.Root open={tagOpen} onOpenChange={setTagOpen}>
              <Popover.Trigger asChild>
                <button className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[12px] text-ink-2 hover:bg-surface-2 hover:text-ink">
                  Edit <Kbd>t</Kbd>
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  align="end"
                  sideOffset={6}
                  className="z-[70] w-[280px] animate-pop-in overflow-hidden rounded-xl bg-surface shadow-pop ring-1 ring-line"
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <TagPickerInline
                    selected={tags}
                    suggestions={tagSugg}
                    onToggle={(id) =>
                      setTags((ts) => (ts.includes(id) ? ts.filter((x) => x !== id) : [...ts, id]))
                    }
                  />
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {tags.map((t) =>
              tagMap.get(t) ? (
                <TagChip
                  key={t}
                  tag={tagMap.get(t)!}
                  onRemove={() => setTags((ts) => ts.filter((x) => x !== t))}
                />
              ) : null,
            )}
            {tagSugg.map((t) =>
              tagMap.get(t) ? (
                <TagChip
                  key={t}
                  tag={tagMap.get(t)!}
                  dim
                  onClick={() => setTags((ts) => [...ts, t])}
                />
              ) : null,
            )}
            {!tags.length && !tagSugg.length && (
              <span className="text-[12.5px] text-ink-3">No tags.</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="primary" className="flex-1" onClick={file}>
            <CornerDownLeft size={14} />
            {target.length ? `File${placements.length ? '' : ' to suggestion'}` : 'Choose a place'}
          </Button>
          <button
            onClick={() => setMust(!must)}
            className={cx(
              'grid size-9 place-items-center rounded-lg ring-1 ring-line',
              must ? 'bg-[color-mix(in_oklab,#FAB005_18%,var(--surface))]' : 'hover:bg-surface-2',
            )}
            title="Must read (!)"
            aria-pressed={must}
          >
            <Star size={16} className={must ? 'fill-[#FAB005] text-[#FAB005]' : 'text-ink-3'} />
          </button>
          {item.kind !== 'paper' && (
            <AttachPopover open={attachOpen} setOpen={setAttachOpen} onPick={attach} />
          )}
          <button
            onClick={onSkip}
            className="grid size-9 place-items-center rounded-lg text-ink-3 ring-1 ring-line hover:bg-surface-2 hover:text-ink"
            title="Skip for now (s)"
          >
            <SkipForward size={16} />
          </button>
          <button
            onClick={remove}
            className="grid size-9 place-items-center rounded-lg text-ink-3 ring-1 ring-line hover:bg-surface-2 hover:text-[#e5484d]"
            title="Delete (d)"
          >
            <Trash2 size={16} />
          </button>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-[11.5px] text-ink-3">
          <span>
            <Kbd>Enter</Kbd> file
          </span>
          <span>
            <Kbd>1</Kbd>–<Kbd>9</Kbd> pick
          </span>
          <span>
            <Kbd>/</Kbd> find
          </span>
          <span>
            <Kbd>t</Kbd> tags
          </span>
          <span>
            <Kbd>!</Kbd> must read
          </span>
          {item.kind !== 'paper' && (
            <span>
              <Kbd>a</Kbd> attach
            </span>
          )}
          <span>
            <Kbd>s</Kbd> skip
          </span>
          <span>
            <Kbd>d</Kbd> delete
          </span>
        </div>
        {must && (
          <div className="flex items-center gap-1.5 text-[12px] text-ink-2">
            <MustReadStar on size={12} /> Will be marked must-read
          </div>
        )}
      </aside>
    </div>
  );
}

function KeyboardPlacePicker({
  selected,
  suggestions,
  onPick,
  onClose,
}: {
  selected: string[];
  suggestions: string[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/15" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-[16vh] left-1/2 z-50 w-[420px] -translate-x-1/2 animate-pop-in overflow-hidden rounded-2xl bg-surface shadow-pop ring-1 ring-line"
        >
          <Dialog.Title className="sr-only">Choose a place</Dialog.Title>
          <PlaceList selected={selected} suggestions={suggestions} onPick={onPick} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function TagPickerInline(p: Parameters<typeof TagList>[0]) {
  return <TagList {...p} />;
}

function AttachPopover({
  open,
  setOpen,
  onPick,
}: {
  open: boolean;
  setOpen: (o: boolean) => void;
  onPick: (id: string) => void;
}) {
  const items = useStore((s) => s.data.items);
  const papers = useMemo(() => [...items.values()].filter((i) => i.kind === 'paper'), [items]);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          className="grid size-9 place-items-center rounded-lg text-ink-3 ring-1 ring-line hover:bg-surface-2 hover:text-ink"
          title="Attach to a paper (a)"
        >
          <Paperclip size={16} />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          className="z-[70] w-[400px] animate-pop-in overflow-hidden rounded-xl bg-surface shadow-pop ring-1 ring-line"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Command loop>
            <Command.Input
              autoFocus
              placeholder="Attach as material of which paper?"
              className="h-10 w-full border-b border-line bg-transparent px-3 text-[13.5px] outline-none placeholder:text-ink-3"
            />
            <Command.List className="max-h-72 overflow-y-auto p-1.5">
              <Command.Empty className="px-2 py-3 text-[12.5px] text-ink-3">
                No paper found.
              </Command.Empty>
              {papers.map((p) => (
                <Command.Item
                  key={p.id}
                  value={`${p.title} ${p.authors.join(' ')} ${p.ids.arxiv ?? ''}`}
                  onSelect={() => {
                    setOpen(false);
                    onPick(p.id);
                  }}
                  className="cursor-pointer rounded-md px-2 py-1.5 text-[13px] text-ink-2 data-[selected=true]:bg-surface-2 data-[selected=true]:text-ink"
                >
                  <div className="truncate font-medium">{p.title}</div>
                  <div className="truncate text-[11.5px] text-ink-3">{metaLine(p)}</div>
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export { TagPicker };
