import { BookOpen, ExternalLink, Network, Plus, X } from 'lucide-react';
import {
  colorHex,
  nodeLabel,
  type Edge,
  type FlatNode,
  type FrontierPaper,
  type Item,
} from '@smr/core';
import { useData, useTagMap } from '../lib/hooks';
import { useStore } from '../lib/store';
import { go } from '../lib/router';
import { metaLine } from '../lib/format';
import { KindIcon, TagChip } from '../components/bits';
import { Button, IconButton } from '../components/ui';
import { areaOf, placeOf, shortTitle } from './model';

/** Details of the selected paper (or unsaved paper) beside the graph / map. */
export function Drawer({
  selected,
  ghost,
  edges,
  idx,
  around,
  onPick,
  onClose,
}: {
  selected: string;
  ghost?: FrontierPaper | undefined;
  edges: Edge[];
  idx: Map<string, FlatNode>;
  around?: string | undefined;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const data = useData();
  const tags = useTagMap();
  const openAdd = useStore((s) => s.openAdd);
  const item = data.items.get(selected);

  const shell = (body: React.ReactNode) => (
    <aside className="absolute top-3 right-3 bottom-3 z-10 flex w-[320px] animate-fade-in flex-col overflow-hidden rounded-md bg-surface shadow-pop ring-1 ring-line">
      <div className="flex justify-end px-2 pt-2">
        <IconButton label="Close" onClick={onClose} className="size-7">
          <X size={14} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">{body}</div>
    </aside>
  );

  if (ghost) {
    const by = ghost.citedBy.map((id) => data.items.get(id)).filter((x): x is Item => !!x);
    const link = ghost.arxiv ?? (ghost.doi ? `https://doi.org/${ghost.doi}` : undefined);
    return shell(
      <>
        <div className="mb-1 text-[11.5px] font-medium text-ink-3">Not in your library</div>
        <h3 className="text-[15px] leading-snug font-semibold">
          {ghost.title ?? ghost.arxiv ?? ghost.key}
        </h3>
        {ghost.arxiv && <div className="mt-1 text-[12px] text-ink-3">arXiv {ghost.arxiv}</div>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {link ? (
            <Button size="sm" variant="primary" onClick={() => openAdd(link)}>
              <Plus size={13} /> Add to library
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() =>
                window.open(
                  `https://arxiv.org/search/?searchtype=title&query=${encodeURIComponent(ghost.title ?? '')}`,
                  '_blank',
                  'noopener,noreferrer',
                )
              }
            >
              <ExternalLink size={13} /> Find on arXiv
            </Button>
          )}
        </div>
        <List title={`Cited by ${by.length} of yours`} items={by} onPick={onPick} />
      </>,
    );
  }

  if (!item) return null;
  const cites = edges
    .filter((e) => e.source === item.id && e.kind === 'cites')
    .map((e) => data.items.get(e.target))
    .filter((x): x is Item => !!x);
  const citedBy = edges
    .filter((e) => e.target === item.id && e.kind === 'cites')
    .map((e) => data.items.get(e.source))
    .filter((x): x is Item => !!x);
  const linked = edges
    .filter((e) => e.kind === 'mentions' && (e.source === item.id || e.target === item.id))
    .map((e) => data.items.get(e.source === item.id ? e.target : e.source))
    .filter((x): x is Item => !!x);
  const place = placeOf(item, idx);
  const { filed } = areaOf(item, idx);
  const readable = item.kind === 'paper' || item.kind === 'video' || !!item.pdf;

  return shell(
    <>
      <div className="mb-1 flex items-center gap-1.5 text-[11.5px] text-ink-3">
        <KindIcon kind={item.kind} size={12} />
        <span className="truncate">{metaLine(item)}</span>
      </div>
      <button
        onClick={() => go({ name: 'item', id: item.id })}
        className="text-left text-[15px] leading-snug font-semibold hover:text-primary"
      >
        {item.title}
      </button>
      <div className="mt-1.5 text-[12px] text-ink-2">
        {place ? (
          <a href={`#/place/${encodeURIComponent(place)}`} className="hover:text-ink">
            <span
              className="mr-1.5 inline-block size-2 rounded-[2px] align-middle"
              style={{ background: colorHex(idx.get(place)?.color, '#9A9BA0') }}
            />
            {filed ? '' : 'Suggested: '}
            {nodeLabel(idx, place)}
          </a>
        ) : (
          <span className="text-ink-3">Not sorted yet</span>
        )}
      </div>
      {item.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {item.tags.map((t) => (
            <TagChip key={t} tag={tags.get(t) ?? { id: t, label: t }} />
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => go({ name: 'item', id: item.id })}>
          Open
        </Button>
        {readable && (
          <Button size="sm" onClick={() => go({ name: 'read', id: item.id })}>
            <BookOpen size={13} /> Read
          </Button>
        )}
        {around !== item.id && (
          <Button size="sm" variant="ghost" onClick={() => go({ name: 'atlas', around: item.id })}>
            <Network size={13} /> Around it
          </Button>
        )}
      </div>
      {item.summary.trim() && (
        <p className="mt-3 line-clamp-6 text-[12.5px] leading-relaxed text-ink-2">
          {item.summary.trim()}
        </p>
      )}
      <List title="Builds on" items={cites} onPick={onPick} empty="None of your papers." />
      <List title="Built upon by" items={citedBy} onPick={onPick} empty="None of your papers." />
      {linked.length > 0 && <List title="Linked in notes" items={linked} onPick={onPick} />}
    </>,
  );
}

function List({
  title,
  items,
  onPick,
  empty,
}: {
  title: string;
  items: Item[];
  onPick: (id: string) => void;
  empty?: string;
}) {
  if (!items.length && !empty) return null;
  return (
    <section className="mt-4">
      <h4 className="mb-1 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
        {title}
        {items.length ? ` · ${items.length}` : ''}
      </h4>
      {!items.length ? (
        <p className="text-[12px] text-ink-3">{empty}</p>
      ) : (
        <ul className="-mx-1.5">
          {items.map((it) => (
            <li key={it.id}>
              <button
                onClick={() => onPick(it.id)}
                className="w-full truncate rounded-sm px-1.5 py-1 text-left text-[12.5px] text-ink-2 hover:bg-surface-2 hover:text-ink"
                title={it.title}
              >
                {shortTitle(it.title, 60)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
