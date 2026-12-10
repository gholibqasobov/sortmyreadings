import { useState, type CSSProperties, type ReactNode } from 'react';
import {
  BookOpen,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  FileText,
  Globe,
  Star,
  StickyNote,
  X,
} from 'lucide-react';
import {
  colorHex,
  nodeLabel,
  type FlatNode,
  type Item,
  type ItemKind,
  type Status,
  type Tag,
} from '@smr/core';
import { GithubIcon, YoutubeIcon, cx, Tooltip } from './ui';

export const hueStyle = (color: string | undefined): CSSProperties => ({
  ['--c' as string]: colorHex(color),
});

export function TagChip({
  tag,
  onRemove,
  onClick,
  dim,
}: {
  tag: Tag | { id: string; label: string; color?: string };
  onRemove?: () => void;
  onClick?: () => void;
  dim?: boolean;
}) {
  return (
    <span
      className={cx('chip', onClick && 'cursor-pointer hover:brightness-95', dim && 'opacity-55')}
      style={hueStyle(tag.color)}
      title={'description' in tag ? tag.description : undefined}
      onClick={onClick}
    >
      {tag.label}
      {onRemove && (
        <button
          className="-mr-0.5 grid size-3 place-items-center rounded-sm opacity-60 hover:opacity-100"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label={`Remove ${tag.label}`}
        >
          <X size={9} strokeWidth={2.5} />
        </button>
      )}
    </span>
  );
}

/** "World Models › Belief-based" with the area's color dot. */
export function PlaceChip({
  id,
  idx,
  onRemove,
  onClick,
  primary,
  compact,
}: {
  id: string;
  idx: Map<string, FlatNode>;
  onRemove?: () => void;
  onClick?: () => void;
  primary?: boolean;
  compact?: boolean;
}) {
  const f = idx.get(id);
  const label = compact ? (f?.node.name ?? id) : nodeLabel(idx, id);
  return (
    <span
      className={cx(
        'inline-flex h-6 max-w-full items-center gap-1.5 rounded-md px-2 text-[12px] font-medium text-ink-2 ring-1 ring-line',
        primary ? 'bg-surface' : 'border-dashed bg-transparent',
        onClick && 'cursor-pointer hover:bg-surface-2 hover:text-ink',
      )}
      style={hueStyle(f?.color)}
      onClick={onClick}
      title={nodeLabel(idx, id)}
    >
      <span className="chip-dot" />
      <span className="truncate">{label}</span>
      {onRemove && (
        <button
          className="-mr-0.5 grid size-4 place-items-center rounded text-ink-3 hover:text-ink"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label="Remove placement"
        >
          <X size={11} strokeWidth={2.5} />
        </button>
      )}
    </span>
  );
}

export function KindIcon({ kind, size = 14 }: { kind: ItemKind; size?: number }) {
  switch (kind) {
    case 'paper':
      return <FileText size={size} />;
    case 'repo':
      return <GithubIcon size={size} />;
    case 'video':
      return <YoutubeIcon size={size} />;
    case 'note':
      return <StickyNote size={size} />;
    default:
      return <Globe size={size} />;
  }
}

export const STATUS_LABEL: Record<Status, string> = {
  inbox: 'Inbox',
  queue: 'To read',
  reading: 'Reading',
  read: 'Read',
};

export function StatusIcon({ status, size = 14 }: { status: Status; size?: number }) {
  const s = { size, strokeWidth: 2.2 };
  switch (status) {
    case 'inbox':
      return <CircleDashed {...s} className="text-ink-3" />;
    case 'queue':
      return <Circle {...s} className="text-ink-3" />;
    case 'reading':
      return <CircleDot {...s} className="text-ink-2" />;
    case 'read':
      return <CircleCheck {...s} className="text-ink-2" />;
  }
}

export function MustReadStar({
  on,
  onToggle,
  size = 15,
}: {
  on: boolean;
  onToggle?: () => void;
  size?: number;
}) {
  const star = (
    <Star
      size={size}
      strokeWidth={2}
      className={on ? 'fill-[#FAB005] text-[#FAB005]' : 'text-ink-3'}
    />
  );
  if (!onToggle) return on ? star : null;
  return (
    <Tooltip label={on ? 'Must read' : 'Mark as must read'}>
      <button
        className="focus-ring grid size-7 place-items-center rounded-md hover:bg-surface-2"
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        aria-pressed={on}
        aria-label="Must read"
      >
        {star}
      </button>
    </Tooltip>
  );
}

/**
 * Item cover: teaser figure / OG image / YouTube thumbnail, falling back to a calm
 * generated "paper sheet" in the area's hue — so a grid never looks broken.
 */
export function Cover({
  item,
  hue,
  className,
  rounded = 'rounded-lg',
}: {
  item: Item;
  hue: string;
  className?: string;
  rounded?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = !failed ? item.thumbnail : undefined;
  if (src) {
    return (
      <div className={cx('relative overflow-hidden bg-white', rounded, className)}>
        <img
          src={src}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={cx('size-full', item.kind === 'paper' ? 'object-contain p-2' : 'object-cover')}
        />
        <div
          className="pointer-events-none absolute inset-0 ring-1 ring-black/5 ring-inset dark:ring-white/5"
          style={{ borderRadius: 'inherit' }}
        />
      </div>
    );
  }
  return (
    <div
      className={cx('relative overflow-hidden', rounded, className)}
      style={{
        background: `linear-gradient(140deg, color-mix(in oklab, ${hue} 16%, var(--surface)) 0%, color-mix(in oklab, ${hue} 6%, var(--surface)) 100%)`,
      }}
    >
      <div
        className="paper-fold absolute top-[14%] left-1/2 h-[72%] w-[46%] -translate-x-1/2 rotate-[-4deg] rounded-[5px] bg-surface p-[7%] shadow-lift"
        style={{ ['--bg' as string]: `color-mix(in oklab, ${hue} 12%, var(--surface))` }}
      >
        <div
          className="mb-[10%] h-[7%] w-[70%] rounded-full"
          style={{ background: hue, opacity: 0.85 }}
        />
        {[88, 95, 72, 90, 60].map((w, i) => (
          <div
            key={i}
            className="mb-[7%] h-[4.5%] rounded-full bg-surface-3"
            style={{ width: `${w}%` }}
          />
        ))}
      </div>
      <div className="absolute right-2 bottom-2 grid size-6 place-items-center rounded-md bg-surface/80 text-ink-2 backdrop-blur">
        <KindIcon kind={item.kind} size={13} />
      </div>
    </div>
  );
}

export function Section({
  title,
  right,
  children,
  className,
}: {
  title: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className}>
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <h3 className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Empty({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-6 py-16 text-center">
      <div className="mb-4 grid size-12 place-items-center rounded-2xl bg-surface-2 text-ink-3">
        {icon ?? <BookOpen size={22} />}
      </div>
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {children && (
        <div className="mt-1.5 text-[13.5px] leading-relaxed text-ink-2">{children}</div>
      )}
    </div>
  );
}
