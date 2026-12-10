import { useMemo, useState, type ReactNode } from 'react';
import { Command } from 'cmdk';
import { Popover } from 'radix-ui';
import { Check, CornerDownLeft, FolderPlus, Plus } from 'lucide-react';
import {
  MAX_DEPTH,
  colorHex,
  flatten,
  makeNodeId,
  nextColor,
  slugify,
  type FlatNode,
  type Tag,
} from '@smr/core';
import { useStore } from '../lib/store';
import { useTaxIndex } from '../lib/hooks';
import { hueStyle } from './bits';
import { cx } from './ui';

const itemCls =
  'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-ink-2 data-[selected=true]:bg-surface-2 data-[selected=true]:text-ink';

/** Create a taxonomy node right now (dispatches the op) and return its id. */
export function createPlace(name: string, parentId: string | null): string {
  const st = useStore.getState();
  const tax = st.data.taxonomy;
  const id = makeNodeId(tax, name, parentId);
  const color = parentId ? undefined : nextColor(tax.areas.map((a) => a.color));
  st.dispatch({
    t: 'tax.add',
    parentId,
    node: { id, name: name.trim(), ...(color ? { color } : {}) },
  });
  return id;
}

export function PlaceList({
  selected = [],
  suggestions = [],
  onPick,
  autoFocus = true,
  placeholder = 'Find a place, or type a new name…',
}: {
  selected?: string[];
  suggestions?: string[];
  onPick: (id: string) => void;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const idx = useTaxIndex();
  const recent = useStore((s) => s.recentPlaces);
  const flat = useMemo(() => [...idx.values()], [idx]);
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState<string | null>(null);
  const exact = flat.some((f) => f.node.name.toLowerCase() === q.trim().toLowerCase());

  const row = (f: FlatNode, keyPrefix: string, showPath = false) => (
    <Command.Item
      key={keyPrefix + f.node.id}
      value={`${keyPrefix}${f.path.map((n) => n.name).join(' › ')} ${f.node.id}`}
      onSelect={() => onPick(f.node.id)}
      className={itemCls}
      style={hueStyle(f.color)}
    >
      <span style={{ width: showPath ? 0 : f.depth * 14 }} className="flex-none" />
      <span className="chip-dot" />
      <span className={cx('truncate', f.depth === 0 && !showPath && 'font-semibold text-ink')}>
        {showPath ? f.path.map((n) => n.name).join(' › ') : f.node.name}
      </span>
      {selected.includes(f.node.id) && <Check size={14} className="ml-auto text-ink" />}
    </Command.Item>
  );

  if (creating !== null) {
    const parents = flat.filter((f) => f.depth < MAX_DEPTH - 1);
    return (
      <Command key="create" className="flex flex-col" loop>
        <div className="border-b border-line px-3 py-2.5 text-[12.5px] text-ink-2">
          Where should <b className="text-ink">“{creating}”</b> go?
        </div>
        <Command.Input
          autoFocus
          placeholder="Pick a parent…"
          className="h-10 border-b border-line bg-transparent px-3 text-[13.5px] outline-none placeholder:text-ink-3"
        />
        <Command.List className="max-h-72 overflow-y-auto p-1.5">
          <Command.Item
            value="__new_area new area top level"
            forceMount
            onSelect={() => onPick(createPlace(creating, null))}
            className={itemCls}
            style={hueStyle(nextColor(flat.filter((f) => f.depth === 0).map((f) => f.color)))}
          >
            <FolderPlus size={14} />
            <span className="font-medium text-ink">As a new area</span>
          </Command.Item>
          {parents.map((f) => (
            <Command.Item
              key={f.node.id}
              value={`${f.path.map((n) => n.name).join(' › ')} ${f.node.id}`}
              onSelect={() => onPick(createPlace(creating, f.node.id))}
              className={itemCls}
              style={hueStyle(f.color)}
            >
              <span style={{ width: f.depth * 14 }} className="flex-none" />
              <span className="chip-dot" />
              <span className="truncate">Inside {f.node.name}</span>
            </Command.Item>
          ))}
        </Command.List>
        <button
          className="border-t border-line px-3 py-2 text-left text-[12px] text-ink-3 hover:text-ink"
          onClick={() => setCreating(null)}
        >
          ← back
        </button>
      </Command>
    );
  }

  const sugg = suggestions.filter((s) => idx.has(s));
  const rec = recent.filter((r) => idx.has(r) && !sugg.includes(r)).slice(0, 5);
  return (
    <Command key="pick" className="flex flex-col" loop>
      <Command.Input
        autoFocus={autoFocus}
        value={q}
        onValueChange={setQ}
        placeholder={placeholder}
        className="h-10 border-b border-line bg-transparent px-3 text-[13.5px] outline-none placeholder:text-ink-3"
      />
      <Command.List className="max-h-80 overflow-y-auto p-1.5">
        <Command.Empty className="px-2 py-3 text-[12.5px] text-ink-3">
          No place matches.
        </Command.Empty>
        {q.trim() && !exact && (
          <Command.Item
            value={`__create ${q}`}
            onSelect={() => setCreating(q.trim())}
            className={itemCls}
            forceMount
          >
            <Plus size={14} />
            <span>
              Create <b className="text-ink">“{q.trim()}”</b>…
            </span>
          </Command.Item>
        )}
        {!q && sugg.length > 0 && (
          <Command.Group
            heading="Suggested"
            className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-1.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-ink-3 [&_[cmdk-group-heading]]:uppercase"
          >
            {sugg.map((s) => row(idx.get(s)!, 's:', true))}
          </Command.Group>
        )}
        {!q && rec.length > 0 && (
          <Command.Group
            heading="Recent"
            className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-1.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-ink-3 [&_[cmdk-group-heading]]:uppercase"
          >
            {rec.map((s) => row(idx.get(s)!, 'r:', true))}
          </Command.Group>
        )}
        <Command.Group
          heading={q ? undefined : 'All places'}
          className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-1.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-ink-3 [&_[cmdk-group-heading]]:uppercase"
        >
          {flat.map((f) => row(f, '', !!q))}
        </Command.Group>
        {!flat.length && !q && (
          <div className="px-2 py-3 text-[12.5px] text-ink-3">
            No places yet — type a name to create your first area.
          </div>
        )}
      </Command.List>
      <div className="flex items-center gap-3 border-t border-line px-3 py-1.5 text-[11px] text-ink-3">
        <span className="inline-flex items-center gap-1">
          <CornerDownLeft size={11} /> choose
        </span>
        <span>Area › Category › Sub-category</span>
      </div>
    </Command>
  );
}

export function PlacePicker({
  trigger,
  ...p
}: { trigger: ReactNode } & Parameters<typeof PlaceList>[0]) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-[70] w-[340px] animate-pop-in overflow-hidden rounded-xl bg-surface shadow-pop ring-1 ring-line"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <PlaceList
            {...p}
            onPick={(id) => {
              p.onPick(id);
              setOpen(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Create a tag now and return its id. */
export function createTag(label: string): string {
  const st = useStore.getState();
  const id = slugify(label, 30);
  if (!st.data.tags.some((t) => t.id === id)) {
    st.dispatch({
      t: 'tag.upsert',
      tag: {
        id,
        label: label.trim(),
        color: nextColor(st.data.tags.map((t) => t.color)),
        group: 'other',
      },
    });
  }
  return id;
}

export function TagList({
  selected,
  onToggle,
  suggestions = [],
}: {
  selected: string[];
  onToggle: (id: string) => void;
  suggestions?: string[];
}) {
  const tags = useStore((s) => s.data.tags);
  const [q, setQ] = useState('');
  const exact = tags.some(
    (t) => t.label.toLowerCase() === q.trim().toLowerCase() || t.id === slugify(q),
  );
  const ordered = [...tags].sort(
    (a, b) =>
      Number(suggestions.includes(b.id)) - Number(suggestions.includes(a.id)) ||
      a.label.localeCompare(b.label),
  );
  return (
    <Command className="flex flex-col" loop>
      <Command.Input
        autoFocus
        value={q}
        onValueChange={setQ}
        placeholder="Find or create a tag…"
        className="h-10 border-b border-line bg-transparent px-3 text-[13.5px] outline-none placeholder:text-ink-3"
      />
      <Command.List className="max-h-72 overflow-y-auto p-1.5">
        {q.trim() && !exact && (
          <Command.Item
            value={`__create ${q}`}
            forceMount
            onSelect={() => {
              onToggle(createTag(q));
              setQ('');
            }}
            className={itemCls}
          >
            <Plus size={14} /> Create tag <b className="text-ink">“{q.trim()}”</b>
          </Command.Item>
        )}
        {ordered.map((t) => (
          <Command.Item
            key={t.id}
            value={`${t.label} ${t.id} ${t.group}`}
            onSelect={() => onToggle(t.id)}
            className={itemCls}
            style={hueStyle(t.color)}
          >
            <span className="chip-dot" />
            <span className="text-ink">{t.label}</span>
            <span className="text-[11px] text-ink-3">{t.group !== 'other' ? t.group : ''}</span>
            {suggestions.includes(t.id) && !selected.includes(t.id) && (
              <span className="text-[11px] text-ink-3">suggested</span>
            )}
            {selected.includes(t.id) && <Check size={14} className="ml-auto text-ink" />}
          </Command.Item>
        ))}
      </Command.List>
    </Command>
  );
}

export function TagPicker({
  trigger,
  ...p
}: { trigger: ReactNode } & Parameters<typeof TagList>[0]) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-[70] w-[280px] animate-pop-in overflow-hidden rounded-xl bg-surface shadow-pop ring-1 ring-line"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <TagList {...p} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Small palette picker for areas and tags. */
export function ColorSwatches({
  value,
  onChange,
}: {
  value?: string | undefined;
  onChange: (c: string) => void;
}) {
  const keys = [
    'coral',
    'orange',
    'amber',
    'lime',
    'green',
    'teal',
    'cyan',
    'sky',
    'indigo',
    'violet',
    'grape',
    'pink',
  ];
  return (
    <div className="grid grid-cols-6 gap-1.5 p-2">
      {keys.map((k) => (
        <button
          key={k}
          aria-label={k}
          onClick={() => onChange(k)}
          className={cx(
            'size-6 rounded-full ring-offset-2 ring-offset-surface transition-transform hover:scale-110',
            value === k && 'ring-2 ring-ink',
          )}
          style={{ background: colorHex(k) }}
        />
      ))}
    </div>
  );
}

export { flatten };
