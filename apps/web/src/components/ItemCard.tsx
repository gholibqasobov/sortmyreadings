import { memo } from 'react';
import { Code2, Globe, Video } from 'lucide-react';
import type { FlatNode, Item, Tag } from '@smr/core';
import { Cover, MustReadStar, StatusIcon, TagChip, KindIcon } from './bits';
import { cx } from './ui';
import { metaLine, compact } from '../lib/format';
import { go } from '../lib/router';
import { areaHex } from '../lib/hooks';

export const DRAG_MIME = 'application/x-smr-item';

function Materials({ item }: { item: Item }) {
  const code = item.links.find((l) => l.type === 'code');
  const video = item.links.find((l) => l.type === 'video');
  const project = item.links.find((l) => l.type === 'project');
  if (!code && !video && !project) return null;
  return (
    <div className="flex items-center gap-2 text-[11.5px] text-ink-3">
      {code && item.kind !== 'repo' && (
        <span className="inline-flex items-center gap-0.5">
          <Code2 size={12} />
          {code.stars !== undefined && compact(code.stars)}
        </span>
      )}
      {video && <Video size={12} />}
      {project && <Globe size={12} />}
    </div>
  );
}

export const ItemCard = memo(function ItemCard({
  item,
  idx,
  tagMap,
  secondary,
  enriching,
}: {
  item: Item;
  idx: Map<string, FlatNode>;
  tagMap: Map<string, Tag>;
  secondary?: boolean;
  enriching?: boolean;
}) {
  const hue = areaHex(item, idx);
  const tags = item.tags.map((t) => tagMap.get(t)).filter(Boolean) as Tag[];
  return (
    <article
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_MIME, item.id);
        e.dataTransfer.setData('text/plain', item.url ?? item.title);
        e.dataTransfer.effectAllowed = 'copyMove';
      }}
      onClick={() => go({ name: 'item', id: item.id })}
      className={cx(
        'group relative flex cursor-pointer flex-col overflow-hidden rounded-xl bg-surface p-2 shadow-card ring-1 ring-line transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-lift',
        secondary &&
          'ring-dashed bg-transparent opacity-90 shadow-none [box-shadow:none] outline-1 outline-line-strong outline-dashed',
      )}
    >
      <Cover item={item} hue={hue} className="aspect-[16/10] w-full" />
      <div className="flex flex-1 flex-col px-1.5 pt-2.5 pb-1">
        <h3 className="line-clamp-2 font-serif text-[15px] leading-snug font-semibold tracking-[-0.005em] text-ink">
          {enriching && item.enrich === 'pending' ? (
            <span className="skeleton inline-block h-4 w-4/5 rounded" />
          ) : (
            item.title
          )}
        </h3>
        <p className="mt-1 truncate text-[12px] text-ink-3">{metaLine(item)}</p>
        {tags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {tags.slice(0, 3).map((t) => (
              <TagChip key={t.id} tag={t} />
            ))}
            {tags.length > 3 && <span className="chip">+{tags.length - 3}</span>}
          </div>
        )}
        <div className="mt-auto flex items-center gap-2 pt-2.5">
          <StatusIcon status={item.status} size={13} />
          <Materials item={item} />
          {secondary && <span className="text-[11px] text-ink-3 italic">also here</span>}
          <span className="ml-auto">
            <MustReadStar on={item.priority === 'must-read'} size={13} />
          </span>
        </div>
      </div>
      {item.progress && item.status === 'reading' && item.progress.pages ? (
        <div className="absolute inset-x-0 bottom-0 h-0.5 bg-surface-3">
          <div
            className="h-full bg-ink-2"
            style={{ width: `${Math.min(100, (item.progress.page / item.progress.pages) * 100)}%` }}
          />
        </div>
      ) : null}
    </article>
  );
});

export const ItemRow = memo(function ItemRow({
  item,
  idx,
  tagMap,
  secondary,
  right,
}: {
  item: Item;
  idx: Map<string, FlatNode>;
  tagMap: Map<string, Tag>;
  secondary?: boolean;
  right?: React.ReactNode;
}) {
  const hue = areaHex(item, idx);
  const tags = item.tags.map((t) => tagMap.get(t)).filter(Boolean) as Tag[];
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_MIME, item.id);
        e.dataTransfer.setData('text/plain', item.url ?? item.title);
      }}
      onClick={() => go({ name: 'item', id: item.id })}
      className={cx(
        'group flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-surface-2',
        secondary && 'opacity-80',
      )}
    >
      <span className="h-8 w-1 flex-none rounded-full" style={{ background: hue }} />
      <span className="text-ink-3">
        <KindIcon kind={item.kind} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-medium text-ink">{item.title}</div>
        <div className="truncate text-[12px] text-ink-3">{metaLine(item)}</div>
      </div>
      <div className="hidden flex-none gap-1 md:flex">
        {tags.slice(0, 3).map((t) => (
          <TagChip key={t.id} tag={t} />
        ))}
      </div>
      <Materials item={item} />
      <MustReadStar on={item.priority === 'must-read'} size={13} />
      <StatusIcon status={item.status} size={14} />
      {right}
    </div>
  );
});
