import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ExternalLink,
  FileText,
  Globe,
  History as HistoryIcon,
  Link2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Trash2,
  Network,
  Quote,
} from 'lucide-react';
import { DropdownMenu, Popover } from 'radix-ui';
import {
  canonicalize,
  frontier,
  nodeLabel,
  refMatcher,
  type CommitInfo,
  type Item,
  type LinkType,
  type Status,
} from '@smr/core';
import { useStore } from '../lib/store';
import { useData, useEdges, useTagMap, useTaxIndex, areaHex } from '../lib/hooks';
import { enrichItem } from '../lib/enrich';
import { go } from '../lib/router';
import { compact, hostOf, metaLine, relTime, shortDate, shortVenue } from '../lib/format';
import {
  Cover,
  Empty,
  KindIcon,
  MustReadStar,
  PlaceChip,
  STATUS_LABEL,
  StatusIcon,
  TagChip,
} from '../components/bits';
import { PlacePicker, TagPicker } from '../components/Pickers';
import { NotesEditor } from '../components/NotesEditor';
import { MarksList } from '../reader/Marks';
import { Button, GithubIcon, Spinner, Tooltip, YoutubeIcon, cx } from '../components/ui';

type Tab = 'overview' | 'notes' | 'highlights' | 'connections' | 'history';

export function ItemPage({ id, tab = 'overview' }: { id: string; tab?: string | undefined }) {
  const data = useData();
  const item = data.items.get(id);
  const phase = useStore((s) => s.status.phase);
  if (!item) {
    if (phase === 'loading' || phase === 'starting')
      return (
        <div className="grid h-full place-items-center">
          <Spinner size={20} />
        </div>
      );
    return (
      <Empty title="Item not found">
        It may have been deleted or merged.{' '}
        <a href="#/" className="font-medium text-ink underline">
          Back to the library
        </a>
      </Empty>
    );
  }
  return (
    <ItemPageInner
      key={id}
      item={item}
      tab={
        (['overview', 'notes', 'highlights', 'connections', 'history'].includes(tab)
          ? tab
          : 'overview') as Tab
      }
    />
  );
}

function ItemPageInner({ item, tab }: { item: Item; tab: Tab }) {
  const idx = useTaxIndex();
  const hue = areaHex(item, idx);
  const dispatch = useStore((s) => s.dispatch);
  const setTab = (t: Tab) =>
    go({ name: 'item', id: item.id, ...(t !== 'overview' ? { tab: t } : {}) });
  const data = useData();
  const notes = data.notes.get(item.id) ?? '';
  const marks = (data.annotations.get(item.id)?.annotations ?? []).filter((a) => a.type !== 'ink');

  return (
    <div className="h-full overflow-y-auto">
      {/* hue wash */}
      <div
        className="pointer-events-none absolute inset-x-0 h-64"
        style={{
          background: `linear-gradient(180deg, color-mix(in oklab, ${hue} 9%, transparent), transparent)`,
        }}
      />
      <div className="relative mx-auto max-w-[1180px] px-6 pt-5 pb-24 lg:px-10">
        <div className="mb-4 flex items-center gap-2 text-[12.5px] text-ink-3">
          <button
            onClick={() => history.back()}
            className="flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-surface-2 hover:text-ink"
          >
            <ArrowLeft size={14} /> Back
          </button>
          {item.placements[0] && (
            <>
              <span>·</span>
              <a
                href={`#/place/${encodeURIComponent(item.placements[0])}`}
                className="hover:text-ink"
              >
                {nodeLabel(idx, item.placements[0])}
              </a>
            </>
          )}
        </div>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0">
            <Header item={item} hue={hue} />
            <div className="mt-6 mb-5 flex gap-1 border-b border-line">
              {(
                [
                  ['overview', 'Overview'],
                  [
                    'notes',
                    `Notes${notes.trim() ? ` · ${notes.trim().split(/\s+/).length}w` : ''}`,
                  ],
                  ...(marks.length || tab === 'highlights'
                    ? [['highlights', `Highlights · ${marks.length}`]]
                    : []),
                  ['connections', 'Connections'],
                  ['history', 'History'],
                ] as [Tab, string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setTab(k)}
                  className={cx(
                    '-mb-px border-b-2 px-3 py-2 text-[13.5px] font-medium transition-colors',
                    tab === k
                      ? 'border-primary text-ink'
                      : 'border-transparent text-ink-3 hover:text-ink',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === 'overview' && <Overview item={item} />}
            {tab === 'notes' && (
              <div className="min-h-[60vh] rounded-md bg-surface ring-1 ring-line">
                <NotesBox item={item} />
              </div>
            )}
            {tab === 'highlights' && (
              <div className="rounded-md bg-surface ring-1 ring-line">
                <MarksList
                  itemId={item.id}
                  annotations={marks}
                  onPick={(hl) => go({ name: 'read', id: item.id, at: `hl-${hl}` })}
                />
              </div>
            )}
            {tab === 'connections' && <Connections item={item} />}
            {tab === 'history' && <HistoryTab item={item} />}
          </div>
          <SidePanel
            item={item}
            onStatus={(s) =>
              dispatch({
                t: 'item.patch',
                id: item.id,
                set: {
                  status: s,
                  ...(s === 'read' && !item.readAt ? { readAt: new Date().toISOString() } : {}),
                },
              })
            }
          />
        </div>
      </div>
    </div>
  );
}

export function NotesBox({ item, className = 'min-h-[60vh]' }: { item: Item; className?: string }) {
  const notes = useData().notes.get(item.id) ?? '';
  const dispatch = useStore((s) => s.dispatch);
  const font = useStore((s) => s.prefs.notesFont);
  return (
    <NotesEditor
      itemId={item.id}
      value={notes}
      font={font}
      className={className}
      placeholder={
        'Notes for this one. Plain text, like a notepad.\n\nType [[ to link another paper.'
      }
      onChange={(text) => dispatch({ t: 'notes.set', id: item.id, text }, { typing: true })}
    />
  );
}

// ------------------------------------------------------------------ header

function linkIcon(type: LinkType | 'arxiv' | 'pdf', size = 14) {
  switch (type) {
    case 'code':
      return <GithubIcon size={size} />;
    case 'video':
      return <YoutubeIcon size={size} />;
    case 'project':
      return <Globe size={size} />;
    case 'pdf':
      return <FileText size={size} />;
    case 'arxiv':
      return <span className="text-[11px] font-bold">arXiv</span>;
    default:
      return <Link2 size={size} />;
  }
}

function Header({ item, hue }: { item: Item; hue: string }) {
  const dispatch = useStore((s) => s.dispatch);
  const [showAll, setShowAll] = useState(false);
  const [title, setTitle] = useState(item.title);
  useEffect(() => setTitle(item.title), [item.title]);
  const canRead = !!(item.pdf || item.kind === 'video' || item.url);

  return (
    <div className="flex flex-col gap-5 sm:flex-row">
      <Cover item={item} hue={hue} className="aspect-[16/10] w-full flex-none sm:w-[220px]" />
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-1.5 text-[11.5px] font-medium tracking-wide text-ink-3 uppercase">
          <KindIcon kind={item.kind} size={12} /> {item.kind}
          {item.year ? <span>· {item.year}</span> : null}
          {item.venue ? <span className="normal-case">· {shortVenue(item.venue)}</span> : null}
          {item.enrich === 'pending' && (
            <span className="inline-flex items-center gap-1 normal-case">
              · <Spinner size={11} /> fetching details
            </span>
          )}
        </div>
        <textarea
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() =>
            title.trim() &&
            title.trim() !== item.title &&
            dispatch({ t: 'item.patch', id: item.id, set: { title: title.trim() } })
          }
          onKeyDown={(e) =>
            e.key === 'Enter' && (e.preventDefault(), (e.target as HTMLTextAreaElement).blur())
          }
          rows={1}
          className="field-sizing-content w-full resize-none rounded-md bg-transparent text-[22px] leading-[1.25] font-semibold tracking-[-0.012em] outline-none hover:bg-surface-2/60 focus:bg-surface-2"
          aria-label="Title"
        />
        {item.authors.length > 0 && (
          <p className="mt-1.5 text-[13.5px] text-ink-2">
            {showAll || item.authors.length <= 6
              ? item.authors.join(', ')
              : `${item.authors.slice(0, 5).join(', ')}, `}
            {!showAll && item.authors.length > 6 && (
              <button onClick={() => setShowAll(true)} className="text-ink-3 hover:text-ink">
                +{item.authors.length - 5} more
              </button>
            )}
          </p>
        )}
        {item.kind !== 'paper' && item.description && (
          <p className="mt-1.5 text-[13.5px] text-ink-2">{item.description}</p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {canRead && (
            <Button
              variant="primary"
              onClick={() => {
                if (item.status !== 'reading' && item.status !== 'read')
                  dispatch({ t: 'item.patch', id: item.id, set: { status: 'reading' } });
                go({ name: 'read', id: item.id });
              }}
            >
              <BookOpen size={15} /> {item.kind === 'video' ? 'Watch' : 'Read'}
            </Button>
          )}
          {item.ids.arxiv && (
            <LinkButton
              href={`https://arxiv.org/abs/${item.ids.arxiv}`}
              icon={linkIcon('arxiv')}
              label=""
            />
          )}
          {item.pdf && <LinkButton href={item.pdf} icon={linkIcon('pdf')} label="PDF" />}
          {item.links.map((l) => (
            <LinkButton
              key={l.url}
              href={l.url}
              icon={linkIcon(l.type)}
              label={
                l.type === 'code'
                  ? l.stars !== undefined
                    ? `Code ★${compact(l.stars)}`
                    : 'Code'
                  : l.type[0]!.toUpperCase() + l.type.slice(1)
              }
              title={l.url}
            />
          ))}
          {item.url &&
            !item.ids.arxiv &&
            item.kind !== 'note' &&
            !item.links.some((l) => l.url === item.url) && (
              <LinkButton
                href={item.url}
                icon={<ExternalLink size={13} />}
                label={hostOf(item.url)}
              />
            )}
          <AddMaterial item={item} />
          <ItemMenu item={item} />
        </div>
      </div>
    </div>
  );
}

function LinkButton({
  href,
  icon,
  label,
  title,
}: {
  href: string;
  icon: ReactNode;
  label: string;
  title?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title ?? href}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-surface px-3 text-[13px] font-medium text-ink-2 shadow-card ring-1 ring-line hover:text-ink hover:ring-line-strong"
    >
      {icon}
      {label}
    </a>
  );
}

function AddMaterial({ item }: { item: Item }) {
  const dispatch = useStore((s) => s.dispatch);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [type, setType] = useState<LinkType>('code');
  useEffect(() => {
    const c = url ? canonicalize(url) : null;
    if (c?.kind === 'repo') setType('code');
    else if (c?.kind === 'video') setType('video');
    else if (c && /slides|\.pptx?$|speakerdeck|slideshare/i.test(url)) setType('slides');
    else if (c && /huggingface\.co\/datasets/i.test(url)) setType('dataset');
    else if (c && /blog|medium\.com|substack/i.test(url)) setType('blog');
    else if (c?.kind === 'page') setType('project');
  }, [url]);
  const save = () => {
    const u = url.trim();
    if (!/^https?:\/\//.test(u)) return;
    if (!item.links.some((l) => l.url === u))
      dispatch({ t: 'item.patch', id: item.id, set: { links: [...item.links, { type, url: u }] } });
    setUrl('');
    setOpen(false);
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-[13px] text-ink-3 ring-1 ring-line ring-inset hover:bg-surface-2 hover:text-ink">
          <Plus size={14} /> Material
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-[70] w-[360px] animate-pop-in rounded-xl bg-surface p-3 shadow-pop ring-1 ring-line"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="mb-2 text-[12.5px] font-medium text-ink-2">Add supporting material</div>
          <input
            autoFocus
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
            placeholder="https://github.com/…, YouTube, project page, slides…"
            className="h-9 w-full rounded-lg bg-surface-2 px-3 text-[13px] outline-none"
          />
          <div className="mt-2 flex flex-wrap gap-1">
            {(['code', 'project', 'video', 'slides', 'blog', 'dataset', 'other'] as LinkType[]).map(
              (t) => (
                <button
                  key={t}
                  onClick={() => setType(t)}
                  className={cx(
                    'h-7 rounded-md px-2 text-[12px] font-medium',
                    type === t ? 'bg-ink text-bg' : 'bg-surface-2 text-ink-2 hover:text-ink',
                  )}
                >
                  {t}
                </button>
              ),
            )}
          </div>
          <Button
            variant="primary"
            size="sm"
            className="mt-3 w-full"
            onClick={save}
            disabled={!/^https?:\/\//.test(url.trim())}
          >
            Add
          </Button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const menuItem =
  'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-ink-2 outline-none data-[highlighted]:bg-surface-2 data-[highlighted]:text-ink';

function ItemMenu({ item }: { item: Item }) {
  const dispatch = useStore((s) => s.dispatch);
  const toast = useStore((s) => s.toast);
  const conn = useStore((s) => s.connection);
  const [busy, setBusy] = useState(false);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          className="grid size-9 place-items-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink"
          aria-label="More"
        >
          {busy ? <Spinner /> : <MoreHorizontal size={16} />}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-[70] min-w-[220px] animate-pop-in rounded-xl bg-surface p-1 shadow-pop ring-1 ring-line"
        >
          {item.kind !== 'note' && (
            <DropdownMenu.Item
              className={menuItem}
              onSelect={async () => {
                setBusy(true);
                const ok = await enrichItem(item, true).catch(() => false);
                setBusy(false);
                toast({
                  text: ok ? 'Details refreshed' : 'Could not fetch details',
                  tone: ok ? 'success' : 'error',
                });
              }}
            >
              <RefreshCw size={14} /> Refresh details
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item
            className={menuItem}
            onSelect={() => {
              void navigator.clipboard.writeText(citeKey(item));
              toast({ text: 'Citation copied' });
            }}
          >
            <Quote size={14} /> Copy citation
          </DropdownMenu.Item>
          {conn?.mode === 'github' && (
            <DropdownMenu.Item
              className={menuItem}
              onSelect={() =>
                window.open(
                  `https://github.com/${conn.owner}/${conn.repo}/tree/${conn.branch ?? 'main'}/items/${item.id}`,
                  '_blank',
                  'noopener',
                )
              }
            >
              <GithubIcon size={14} /> Open files on GitHub
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Item
            className={cx(menuItem, 'data-[highlighted]:text-[#e5484d]')}
            onSelect={() => {
              if (!confirm(`Delete “${item.title}” with its notes and highlights?`)) return;
              dispatch({ t: 'item.delete', id: item.id });
              toast({ text: 'Deleted' });
              history.back();
            }}
          >
            <Trash2 size={14} /> Delete…
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function citeKey(it: Item): string {
  const first = it.authors[0]?.split(' ').slice(-1)[0] ?? 'Anon';
  const authors = it.authors.length > 2 ? `${first} et al.` : it.authors.join(' & ');
  return `${authors}${it.year ? ` (${it.year})` : ''}. ${it.title}.${it.venue ? ` ${shortVenue(it.venue)}.` : ''}${it.ids.arxiv ? ` arXiv:${it.ids.arxiv}.` : it.url ? ` ${it.url}` : ''}`;
}

// ------------------------------------------------------------------ overview

function Overview({ item }: { item: Item }) {
  const dispatch = useStore((s) => s.dispatch);
  const [summary, setSummary] = useState(item.summary);
  const [focused, setFocused] = useState(false);
  const [absOpen, setAbsOpen] = useState(!item.summary);
  const [fig, setFig] = useState<number | null>(null);
  useEffect(() => {
    if (!focused) setSummary(item.summary);
  }, [item.summary, focused]);
  const commit = (v: string) =>
    v !== item.summary &&
    dispatch({ t: 'item.patch', id: item.id, set: { summary: v } }, { typing: true });

  return (
    <div className="space-y-7">
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">
            In my words
          </h3>
          {!summary && item.abstract && (
            <button
              onClick={() => {
                setSummary(item.abstract!);
                commit(item.abstract!);
              }}
              className="text-[12px] text-ink-3 hover:text-ink"
            >
              Start from the abstract
            </button>
          )}
        </div>
        <textarea
          value={summary}
          onChange={(e) => {
            setSummary(e.target.value);
            commit(e.target.value);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            void useStore.getState().engine?.flush();
          }}
          placeholder="What is it, why does it matter to you, what would you reuse? A few lines is plenty."
          className="field-sizing-content min-h-[120px] w-full resize-none rounded-2xl bg-surface px-5 py-4 text-[16px] leading-[1.7] shadow-card ring-1 ring-line outline-none placeholder:text-ink-3 focus:ring-line-strong"
        />
      </section>

      {item.sourceNote && (
        <section>
          <h3 className="mb-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">
            Note when saved
          </h3>
          <div className="rounded-xl border-l-[3px] border-[#FAB005] bg-surface-2 px-4 py-2.5 text-[13.5px] whitespace-pre-wrap">
            {item.sourceNote}
          </div>
        </section>
      )}

      {item.abstract && (
        <section>
          <button
            onClick={() => setAbsOpen(!absOpen)}
            className="mb-2 flex items-center gap-1 text-[12px] font-semibold tracking-wide text-ink-3 uppercase hover:text-ink"
          >
            Abstract{' '}
            <ChevronDown
              size={13}
              className={cx('transition-transform', !absOpen && '-rotate-90')}
            />
          </button>
          {absOpen && <p className="text-[15px] leading-[1.7] text-ink-2">{item.abstract}</p>}
        </section>
      )}

      {item.figures.length > 0 && (
        <section>
          <h3 className="mb-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">
            Figures
          </h3>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {item.figures.slice(0, 30).map((f, i) => (
              <button key={i} onClick={() => setFig(i)} className="w-[180px] flex-none text-left">
                <div className="grid aspect-[4/3] place-items-center overflow-hidden rounded-lg bg-white p-1.5 ring-1 ring-line">
                  <img
                    src={f.src}
                    alt={f.caption ?? ''}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
                {f.caption && (
                  <div className="mt-1 line-clamp-2 text-[11.5px] text-ink-3">{f.caption}</div>
                )}
              </button>
            ))}
          </div>
          {fig !== null && item.figures[fig] && (
            <div
              className="fixed inset-0 z-[60] grid animate-fade-in place-items-center bg-black/70 p-8"
              onClick={() => setFig(null)}
            >
              <figure
                className="max-h-full max-w-5xl overflow-auto rounded-2xl bg-white p-4"
                onClick={(e) => e.stopPropagation()}
              >
                <img
                  src={item.figures[fig]!.src}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="max-h-[70vh] w-auto"
                />
                {item.figures[fig]!.caption && (
                  <figcaption className="mt-3 max-w-3xl text-[13px] text-[#55565b]">
                    {item.figures[fig]!.caption}
                  </figcaption>
                )}
              </figure>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ side panel

function SidePanel({ item, onStatus }: { item: Item; onStatus: (s: Status) => void }) {
  const idx = useTaxIndex();
  const tagMap = useTagMap();
  const dispatch = useStore((s) => s.dispatch);
  const usePlace = useStore((s) => s.usePlace);
  const setPlacements = (placements: string[]) =>
    dispatch({
      t: 'item.patch',
      id: item.id,
      set: {
        placements,
        ...(placements.length && item.status === 'inbox' ? { status: 'queue' } : {}),
      },
    });

  return (
    <aside className="space-y-6 lg:pt-2">
      <div>
        <h3 className="mb-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">
          Status
        </h3>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1">
          {(['queue', 'reading', 'read'] as Status[]).map((s) => (
            <button
              key={s}
              onClick={() => onStatus(s)}
              className={cx(
                'flex h-8 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-medium',
                item.status === s ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink',
              )}
            >
              <StatusIcon status={s} size={13} />
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <MustReadStar
            on={item.priority === 'must-read'}
            onToggle={() =>
              dispatch(
                item.priority
                  ? { t: 'item.patch', id: item.id, set: {}, unset: ['priority'] }
                  : { t: 'item.patch', id: item.id, set: { priority: 'must-read' } },
              )
            }
          />
          <span className="text-[12.5px] text-ink-2">
            {item.priority === 'must-read' ? 'Must read' : 'Mark as must read'}
          </span>
          <Rating
            value={item.rating}
            onChange={(r) =>
              dispatch(
                r
                  ? { t: 'item.patch', id: item.id, set: { rating: r } }
                  : { t: 'item.patch', id: item.id, set: {}, unset: ['rating'] },
              )
            }
          />
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">
          Filed in
        </h3>
        <div className="flex flex-col items-start gap-1.5">
          {item.placements.map((p, i) => (
            <Tooltip key={p} label={i === 0 ? 'Home place' : 'Also here'} side="left">
              <span>
                <PlaceChip
                  id={p}
                  idx={idx}
                  primary={i === 0}
                  onClick={() => go({ name: 'library', node: p })}
                  onRemove={() => setPlacements(item.placements.filter((x) => x !== p))}
                />
              </span>
            </Tooltip>
          ))}
          <PlacePicker
            selected={item.placements}
            suggestions={item.suggestedPlacements}
            onPick={(id) => {
              if (!item.placements.includes(id)) setPlacements([...item.placements, id]);
              usePlace(id);
            }}
            trigger={
              <button className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[12px] text-ink-3 hover:bg-surface-2 hover:text-ink">
                <Plus size={12} /> {item.placements.length ? 'Also file in…' : 'Choose a place…'}
              </button>
            }
          />
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Tags</h3>
        <div className="flex flex-wrap gap-1.5">
          {item.tags.map((t) => {
            const tag = tagMap.get(t) ?? { id: t, label: t };
            return (
              <TagChip
                key={t}
                tag={tag}
                onRemove={() =>
                  dispatch({
                    t: 'item.patch',
                    id: item.id,
                    set: { tags: item.tags.filter((x) => x !== t) },
                  })
                }
              />
            );
          })}
          <TagPicker
            selected={item.tags}
            suggestions={item.suggestedTags}
            onToggle={(id) =>
              dispatch({
                t: 'item.patch',
                id: item.id,
                set: {
                  tags: item.tags.includes(id)
                    ? item.tags.filter((x) => x !== id)
                    : [...item.tags, id],
                },
              })
            }
            trigger={
              <button className="inline-flex h-[20px] items-center gap-1 rounded-sm px-1.5 text-[12px] text-ink-3 ring-1 ring-line ring-inset hover:text-ink">
                <Plus size={11} /> Tag
              </button>
            }
          />
        </div>
      </div>

      <dl className="space-y-1.5 text-[12.5px]">
        <Meta k="Added" v={shortDate(item.addedAt)} />
        {item.readAt && <Meta k="Read" v={shortDate(item.readAt)} />}
        {item.ids.arxiv && (
          <Meta
            k="arXiv"
            v={item.ids.arxiv + (item.ids.arxivVersion ? `v${item.ids.arxivVersion}` : '')}
          />
        )}
        {item.ids.doi && <Meta k="DOI" v={item.ids.doi} />}
        {item.source && <Meta k="From" v={item.source} />}
      </dl>
    </aside>
  );
}

function Meta({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-3">
      <dt className="w-14 flex-none text-ink-3">{k}</dt>
      <dd className="min-w-0 truncate text-ink-2" title={v}>
        {v}
      </dd>
    </div>
  );
}

function Rating({
  value,
  onChange,
}: {
  value?: number | undefined;
  onChange: (v: number) => void;
}) {
  const [hover, setHover] = useState(0);
  const v = hover || value || 0;
  return (
    <div className="ml-auto flex" onMouseLeave={() => setHover(0)} title="How useful was it?">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          onMouseEnter={() => setHover(n)}
          onClick={() => onChange(value === n ? 0 : n)}
          className="p-0.5"
          aria-label={`${n} of 5`}
        >
          <span
            className={cx(
              'block size-2.5 rounded-full transition-colors',
              n <= v ? 'bg-ink-2' : 'bg-surface-3',
            )}
          />
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ connections

function Connections({ item }: { item: Item }) {
  const data = useData();
  const idx = useTaxIndex();
  const edges = useEdges(data);
  const openAdd = useStore((s) => s.openAdd);
  const cites = edges
    .filter((e) => e.source === item.id && e.kind === 'cites')
    .map((e) => data.items.get(e.target)!)
    .filter(Boolean);
  const citedBy = edges
    .filter((e) => e.target === item.id && e.kind === 'cites')
    .map((e) => data.items.get(e.source)!)
    .filter(Boolean);
  const mentions = edges
    .filter((e) => e.kind === 'mentions' && (e.source === item.id || e.target === item.id))
    .map((e) => data.items.get(e.source === item.id ? e.target : e.source)!)
    .filter(Boolean);
  const refs = data.refs.get(item.id)?.refs ?? [];
  const match = useMemo(() => refMatcher(data), [data]);
  const missing = refs.filter((r) => !match(r));
  const front = useMemo(
    () =>
      new Set(
        frontier(data, 2)
          .map((f) => f.arxiv)
          .filter(Boolean),
      ),
    [data],
  );
  const materials = [...data.items.values()].filter((i) => i.paperHint === item.id);

  return (
    <div className="space-y-7">
      <Button size="sm" variant="ghost" onClick={() => go({ name: 'atlas', around: item.id })}>
        <Network size={13} /> See it in the Atlas
      </Button>
      <ConnList
        title="Builds on (in your library)"
        items={cites}
        idx={idx}
        empty={
          refs.length ? 'None of its references are in your library yet.' : 'No reference list yet.'
        }
      />
      <ConnList
        title="Built upon by (in your library)"
        items={citedBy}
        idx={idx}
        empty="None of your papers cite this one yet."
      />
      {mentions.length > 0 && (
        <ConnList title="Linked in notes" items={mentions} idx={idx} empty="" />
      )}
      {materials.length > 0 && (
        <ConnList title="Unattached materials pointing here" items={materials} idx={idx} empty="" />
      )}
      {missing.length > 0 && (
        <section>
          <h3 className="mb-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">
            Other references · {missing.length}
          </h3>
          <div className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
            {missing.slice(0, 80).map((r, i) => (
              <div key={i} className="flex items-center gap-3 bg-surface px-3 py-2 text-[13px]">
                <span className="min-w-0 flex-1 truncate text-ink-2">
                  {r.title ?? r.arxiv ?? r.doi ?? r.openalex}
                </span>
                {r.arxiv && front.has(r.arxiv) && (
                  <span className="chip" style={{ ['--c' as string]: '#845EF7' }}>
                    cited by several of yours
                  </span>
                )}
                {(r.arxiv || r.doi) && (
                  <button
                    onClick={() => openAdd(r.arxiv ?? `https://doi.org/${r.doi}`)}
                    className="flex-none rounded-md px-2 py-0.5 text-[12px] text-ink-3 hover:bg-surface-2 hover:text-ink"
                  >
                    <Plus size={12} className="mr-0.5 inline" /> Add
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function ConnList({
  title,
  items,
  idx,
  empty,
}: {
  title: string;
  items: Item[];
  idx: ReturnType<typeof useTaxIndex>;
  empty: string;
}) {
  return (
    <section>
      <h3 className="mb-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">
        {title}
        {items.length ? ` · ${items.length}` : ''}
      </h3>
      {!items.length ? (
        <p className="text-[13px] text-ink-3">{empty}</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {items.map((it) => (
            <a
              key={it.id}
              href={`#/item/${encodeURIComponent(it.id)}`}
              className="flex items-center gap-3 rounded-xl bg-surface p-2.5 shadow-card ring-1 ring-line hover:ring-line-strong"
            >
              <span
                className="h-9 w-1 flex-none rounded-full"
                style={{ background: areaHex(it, idx) }}
              />
              <div className="min-w-0">
                <div className="truncate text-[13.5px] font-medium">{it.title}</div>
                <div className="truncate text-[12px] text-ink-3">{metaLine(it)}</div>
              </div>
            </a>
          ))}
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ history

function HistoryTab({ item }: { item: Item }) {
  const engine = useStore((s) => s.engine);
  const [log, setLog] = useState<CommitInfo[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!engine) return;
    engine.remote
      .history(`items/${item.id}`, 50)
      .then(setLog)
      .catch((e: Error) => setErr(e.message));
  }, [engine, item.id]);
  if (err) return <p className="text-[13px] text-ink-3">Couldn’t load history: {err}</p>;
  if (!log) return <Spinner />;
  if (!log.length) return <p className="text-[13px] text-ink-3">No saved changes yet.</p>;
  return (
    <ol className="relative ml-2 space-y-4 border-l border-line pl-5">
      {log.map((c) => (
        <li key={c.oid} className="relative">
          <span className="absolute top-1.5 -left-[25px] size-2 rounded-full bg-line-strong ring-4 ring-bg" />
          <div className="text-[13.5px]">{c.message.split('\n')[0]}</div>
          <div className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-3">
            <HistoryIcon size={11} /> {relTime(c.date)}
            {c.url && (
              <a href={c.url} target="_blank" rel="noopener noreferrer" className="hover:text-ink">
                view diff <ExternalLink size={10} className="inline" />
              </a>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
