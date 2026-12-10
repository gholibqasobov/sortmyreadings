import { useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronRight, Layers, MoreHorizontal, Plus, Star } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { colorHex, indexTaxonomy, isWithin, nodeLabel, type TaxNodeT } from '@smr/core';
import { useStore } from '../lib/store';
import { useCounts, useTaxIndex } from '../lib/hooks';
import { go } from '../lib/router';
import { DRAG_MIME } from './ItemCard';
import { ColorSwatches, createPlace, PlaceList } from './Pickers';
import { hueStyle } from './bits';
import { cx } from './ui';
import { Popover } from 'radix-ui';

const EXPANDED_KEY = 'smr.treeExpanded';

/** File an item into a node. Dropping while viewing a node "moves" it from there. */
export function fileItem(itemId: string, nodeId: string, fromNode?: string) {
  const st = useStore.getState();
  const it = st.data.items.get(itemId);
  if (!it) return;
  const idx = indexTaxonomy(st.data.taxonomy);
  if (it.placements.some((p) => p === nodeId)) return;
  const before = it.placements;
  let next: string[];
  if (!before.length) next = [nodeId];
  else if (fromNode && before.some((p) => p === fromNode || isWithin(idx, p, fromNode))) {
    const i = before.findIndex((p) => p === fromNode || isWithin(idx, p, fromNode));
    next = before.map((p, j) => (j === i ? nodeId : p));
  } else next = [...before, nodeId];
  st.dispatch({
    t: 'item.patch',
    id: itemId,
    set: { placements: next, ...(it.status === 'inbox' ? { status: 'queue' } : {}) },
  });
  st.usePlace(nodeId);
  st.toast({
    text: `${before.length && next.length === before.length ? 'Moved' : 'Filed'} to ${nodeLabel(idx, nodeId)}`,
    tone: 'success',
    action: {
      label: 'Undo',
      run: () =>
        st.dispatch({
          t: 'item.patch',
          id: itemId,
          set: { placements: before, status: it.status },
        }),
    },
  });
}

export function TaxonomyTree({ selected }: { selected?: string | undefined }) {
  const tax = useStore((s) => s.data.taxonomy);
  const items = useStore((s) => s.data.items);
  const counts = useCounts();
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '[]') as string[]),
  );
  const [adding, setAdding] = useState<string | null | undefined>(undefined); // parent id, null = new area
  const idx = useTaxIndex();

  // Reveal the selected node.
  useEffect(() => {
    if (!selected) return;
    const f = idx.get(selected);
    if (!f) return;
    setExpanded((e) => {
      const n = new Set(e);
      f.path.slice(0, -1).forEach((p) => n.add(p.id));
      return n;
    });
  }, [selected, idx]);

  useEffect(() => localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded])), [expanded]);

  const toggle = (id: string) =>
    setExpanded((e) => {
      const n = new Set(e);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  let total = 0;
  let must = 0;
  let reading = 0;
  for (const it of items.values()) {
    total++;
    if (it.priority === 'must-read' && it.status !== 'read') must++;
    if (it.status === 'reading') reading++;
  }

  return (
    <nav className="flex h-full flex-col text-[13px]" aria-label="Library tree">
      <div className="space-y-px px-2 pt-3">
        <SpecialRow
          icon={<Layers size={14} />}
          label="Everything"
          count={total}
          active={selected === '~all'}
          onClick={() => go({ name: 'library', node: '~all' })}
        />
        <SpecialRow
          icon={<BookOpen size={14} className="text-primary" />}
          label="Reading"
          count={reading}
          active={selected === '~reading'}
          onClick={() => go({ name: 'library', node: '~reading' })}
        />
        <SpecialRow
          icon={<Star size={14} className="fill-[#FAB005] text-[#FAB005]" />}
          label="Must read"
          count={must}
          active={selected === '~must'}
          onClick={() => go({ name: 'library', node: '~must' })}
        />
      </div>
      <div className="mt-4 mb-1 flex items-center justify-between px-4">
        <span className="text-[11px] font-semibold tracking-wider text-ink-3 uppercase">Areas</span>
        <button
          onClick={() => setAdding(null)}
          className="grid size-5 place-items-center rounded text-ink-3 hover:bg-surface-3 hover:text-ink"
          aria-label="New area"
          title="New area"
        >
          <Plus size={13} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6">
        {tax.areas.map((a) => (
          <TreeNode
            key={a.id}
            node={a}
            depth={0}
            color={a.color}
            selected={selected}
            expanded={expanded}
            toggle={toggle}
            counts={counts}
            onAddChild={(id) => {
              setExpanded((e) => new Set(e).add(id));
              setAdding(id);
            }}
            adding={adding}
            doneAdding={() => setAdding(undefined)}
          />
        ))}
        {adding === null && (
          <NewNodeInput parentId={null} depth={0} onDone={() => setAdding(undefined)} />
        )}
        {!tax.areas.length && adding === undefined && (
          <button
            onClick={() => setAdding(null)}
            className="mx-2 mt-2 w-[calc(100%-1rem)] rounded-lg border border-dashed border-line-strong px-3 py-3 text-left text-[12.5px] text-ink-3 hover:text-ink"
          >
            Create your first area — e.g. “World Models”
          </button>
        )}
      </div>
    </nav>
  );
}

function SpecialRow({
  icon,
  label,
  count,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cx(
        'flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left transition-colors',
        active
          ? 'bg-surface-3 font-medium text-ink'
          : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
      )}
    >
      <span className="grid w-4 place-items-center text-ink-3">{icon}</span>
      <span className="flex-1">{label}</span>
      <span className="text-[11.5px] text-ink-3 tabular-nums">{count || ''}</span>
    </button>
  );
}

function TreeNode({
  node,
  depth,
  color,
  selected,
  expanded,
  toggle,
  counts,
  onAddChild,
  adding,
  doneAdding,
}: {
  node: TaxNodeT;
  depth: number;
  color: string | undefined;
  selected: string | undefined;
  expanded: Set<string>;
  toggle: (id: string) => void;
  counts: Map<string, { total: number; unread: number }>;
  onAddChild: (id: string) => void;
  adding: string | null | undefined;
  doneAdding: () => void;
}) {
  const [over, setOver] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const kids = node.children ?? [];
  const open = expanded.has(node.id);
  const c = counts.get(node.id);
  const active = selected === node.id;
  const dragDepth = useRef(0);

  return (
    <div>
      <div
        onDragEnter={(e) => {
          if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
          dragDepth.current++;
          setOver(true);
        }}
        onDragLeave={() => {
          if (--dragDepth.current <= 0) setOver(false);
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(DRAG_MIME)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
          }
        }}
        onDrop={(e) => {
          dragDepth.current = 0;
          setOver(false);
          const id = e.dataTransfer.getData(DRAG_MIME);
          if (id) {
            e.preventDefault();
            const route = location.hash.match(/^#\/place\/([^/]+)/)?.[1];
            fileItem(
              id,
              node.id,
              route && !route.startsWith('~') ? decodeURIComponent(route) : undefined,
            );
          }
        }}
        className={cx(
          'group relative flex h-8 items-center rounded-md pr-1 transition-colors',
          active ? 'bg-surface-3 text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
          over && 'bg-surface-3 ring-2 ring-[var(--c)] ring-inset',
        )}
        style={{ ...hueStyle(color), paddingLeft: 6 + depth * 14 }}
      >
        <button
          onClick={() => kids.length && toggle(node.id)}
          className={cx(
            'grid size-5 flex-none place-items-center rounded text-ink-3',
            !kids.length && 'invisible',
          )}
          aria-label={open ? 'Collapse' : 'Expand'}
          tabIndex={kids.length ? 0 : -1}
        >
          <ChevronRight size={13} className={cx('transition-transform', open && 'rotate-90')} />
        </button>
        <button
          onClick={() => go({ name: 'library', node: node.id })}
          onDoubleClick={() => setRenaming(true)}
          className="flex min-w-0 flex-1 items-center gap-2 py-1 pl-0.5 text-left"
        >
          {depth === 0 ? (
            <span
              className="size-2.5 flex-none rounded-[3px]"
              style={{ background: colorHex(color) }}
            />
          ) : (
            <span
              className="size-1.5 flex-none rounded-full opacity-70"
              style={{ background: colorHex(color) }}
            />
          )}
          {renaming ? (
            <RenameInput
              value={node.name}
              onDone={(name) => {
                setRenaming(false);
                if (name && name !== node.name)
                  useStore.getState().dispatch({ t: 'tax.update', id: node.id, set: { name } });
              }}
            />
          ) : (
            <span className={cx('truncate', depth === 0 && 'font-medium text-ink')}>
              {node.name}
            </span>
          )}
        </button>
        <span className="ml-1 text-[11.5px] text-ink-3 tabular-nums group-hover:hidden">
          {c?.total || ''}
        </span>
        <NodeMenu
          node={node}
          depth={depth}
          onRename={() => setRenaming(true)}
          onAddChild={() => onAddChild(node.id)}
        />
      </div>
      {open && (
        <div>
          {kids.map((k) => (
            <TreeNode
              key={k.id}
              node={k}
              depth={depth + 1}
              color={color}
              selected={selected}
              expanded={expanded}
              toggle={toggle}
              counts={counts}
              onAddChild={onAddChild}
              adding={adding}
              doneAdding={doneAdding}
            />
          ))}
        </div>
      )}
      {adding === node.id && (
        <NewNodeInput parentId={node.id} depth={depth + 1} color={color} onDone={doneAdding} />
      )}
    </div>
  );
}

function RenameInput({ value, onDone }: { value: string; onDone: (v: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <input
      autoFocus
      value={v}
      onChange={(e) => setV(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => onDone(v.trim())}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') onDone(v.trim());
        if (e.key === 'Escape') onDone(value);
      }}
      className="h-6 min-w-0 flex-1 rounded bg-surface px-1 text-[13px] text-ink ring-1 ring-line-strong outline-none"
    />
  );
}

function NewNodeInput({
  parentId,
  depth,
  color,
  onDone,
}: {
  parentId: string | null;
  depth: number;
  color?: string | undefined;
  onDone: () => void;
}) {
  const [v, setV] = useState('');
  const commit = () => {
    if (v.trim()) {
      const id = createPlace(v.trim(), parentId);
      go({ name: 'library', node: id });
    }
    onDone();
  };
  return (
    <div
      className="flex h-8 items-center gap-2 pr-2"
      style={{ ...hueStyle(color), paddingLeft: 6 + depth * 14 + 22 }}
    >
      <span
        className="size-2 flex-none rounded-full"
        style={{ background: colorHex(color, 'var(--line-strong)') }}
      />
      <input
        autoFocus
        value={v}
        placeholder={parentId ? 'New category…' : 'New area…'}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') onDone();
        }}
        className="h-6 min-w-0 flex-1 rounded bg-surface px-1.5 text-[13px] ring-1 ring-line-strong outline-none placeholder:text-ink-3"
      />
    </div>
  );
}

const menuItem =
  'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-ink-2 outline-none data-[highlighted]:bg-surface-2 data-[highlighted]:text-ink';

function NodeMenu({
  node,
  depth,
  onRename,
  onAddChild,
}: {
  node: TaxNodeT;
  depth: number;
  onRename: () => void;
  onAddChild: () => void;
}) {
  const dispatch = useStore((s) => s.dispatch);
  const toast = useStore((s) => s.toast);
  const idx = useTaxIndex();
  const [mergeOpen, setMergeOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            className="hidden size-6 flex-none place-items-center rounded text-ink-3 group-hover:grid hover:bg-surface-3 hover:text-ink data-[state=open]:grid"
            aria-label={`${node.name} options`}
          >
            <MoreHorizontal size={14} />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={4}
            className="z-[70] min-w-[200px] animate-pop-in rounded-xl bg-surface p-1 shadow-pop ring-1 ring-line"
          >
            {depth < 2 && (
              <DropdownMenu.Item className={menuItem} onSelect={onAddChild}>
                Add {depth === 0 ? 'category' : 'sub-category'}
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Item className={menuItem} onSelect={onRename}>
              Rename
            </DropdownMenu.Item>
            {depth === 0 && (
              <DropdownMenu.Item
                className={menuItem}
                onSelect={() => setTimeout(() => setColorOpen(true), 0)}
              >
                Change color
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Item
              className={menuItem}
              onSelect={() => setTimeout(() => setMergeOpen(true), 0)}
            >
              Merge into…
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <DropdownMenu.Item
              className={cx(menuItem, 'data-[highlighted]:text-[#e5484d]')}
              onSelect={() => {
                const parent = idx.get(node.id)?.parentId;
                const msg = parent
                  ? `Delete “${node.name}”? Items inside move up to “${idx.get(parent)?.node.name}”.`
                  : `Delete the area “${node.name}”? Items only filed here go back to the Inbox.`;
                if (confirm(msg)) {
                  dispatch({ t: 'tax.delete', id: node.id });
                  toast({ text: `Deleted ${node.name}` });
                  if (location.hash.includes(encodeURIComponent(node.id))) go({ name: 'library' });
                }
              }}
            >
              Delete…
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Popover.Root open={colorOpen} onOpenChange={setColorOpen}>
        <Popover.Anchor />
        <Popover.Portal>
          <Popover.Content
            side="right"
            sideOffset={8}
            className="z-[70] animate-pop-in rounded-xl bg-surface shadow-pop ring-1 ring-line"
          >
            <ColorSwatches
              value={node.color}
              onChange={(c) => {
                dispatch({ t: 'tax.update', id: node.id, set: { color: c } });
                setColorOpen(false);
              }}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <Popover.Root open={mergeOpen} onOpenChange={setMergeOpen}>
        <Popover.Anchor />
        <Popover.Portal>
          <Popover.Content
            side="right"
            sideOffset={8}
            className="z-[70] w-[320px] animate-pop-in overflow-hidden rounded-xl bg-surface shadow-pop ring-1 ring-line"
            onKeyDown={(e) => e.stopPropagation()}
          >
            <div className="border-b border-line px-3 py-2 text-[12.5px] text-ink-2">
              Merge <b className="text-ink">{node.name}</b> into…
            </div>
            <PlaceList
              placeholder="Pick the place to keep…"
              onPick={(into) => {
                setMergeOpen(false);
                if (into === node.id || isWithin(idx, into, node.id))
                  return toast({ text: 'Pick a place outside this one', tone: 'error' });
                dispatch({ t: 'tax.merge', fromId: node.id, intoId: into });
                toast({ text: `Merged into ${idx.get(into)?.node.name}`, tone: 'success' });
                go({ name: 'library', node: into });
              }}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </>
  );
}
