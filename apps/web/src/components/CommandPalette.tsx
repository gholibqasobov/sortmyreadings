import { useMemo, useState } from 'react';
import { Command } from 'cmdk';
import { Dialog } from 'radix-ui';
import {
  Download,
  Inbox,
  LayoutGrid,
  ListOrdered,
  Moon,
  Orbit,
  Plus,
  Settings,
  Star,
} from 'lucide-react';
import { nodeLabel } from '@smr/core';
import { useStore } from '../lib/store';
import { useSearchIndex, useTaxIndex, areaHex } from '../lib/hooks';
import { go } from '../lib/router';
import { metaLine } from '../lib/format';
import { KindIcon, hueStyle } from './bits';
import { CheckCircle2, X } from 'lucide-react';

const row =
  'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] text-ink-2 data-[selected=true]:bg-surface-2 data-[selected=true]:text-ink';
const groupCls =
  '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-ink-3 [&_[cmdk-group-heading]]:uppercase';

export function CommandPalette() {
  const open = useStore((s) => s.paletteOpen);
  const setOpen = useStore((s) => s.setPalette);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/20 dark:bg-black/45" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-[12vh] left-1/2 z-50 w-[calc(100vw-2rem)] max-w-[640px] -translate-x-1/2 animate-pop-in overflow-hidden rounded-2xl bg-surface shadow-pop ring-1 ring-line"
        >
          <Dialog.Title className="sr-only">Search and commands</Dialog.Title>
          {open && <Palette close={() => setOpen(false)} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Palette({ close }: { close: () => void }) {
  const [q, setQ] = useState('');
  const data = useStore((s) => s.data);
  const ms = useSearchIndex();
  const idx = useTaxIndex();
  const openAdd = useStore((s) => s.openAdd);
  const setPrefs = useStore((s) => s.setPrefs);
  const theme = useStore((s) => s.prefs.theme);

  const results = useMemo(() => {
    if (!q.trim()) {
      return [...data.items.values()]
        .filter((i) => i.status === 'reading' || i.priority === 'must-read')
        .sort((a, b) => (a.status === 'reading' ? -1 : 1) - (b.status === 'reading' ? -1 : 1))
        .slice(0, 6)
        .map((item) => ({ item, terms: [] as string[] }));
    }
    return ms
      .search(q)
      .slice(0, 30)
      .map((r) => ({ item: data.items.get(r.id as string)!, terms: r.terms }))
      .filter((r) => r.item);
  }, [q, ms, data.items]);

  const places = useMemo(() => {
    if (!q.trim()) return [];
    const ql = q.toLowerCase();
    return [...idx.values()]
      .filter((f) => f.path.some((n) => n.name.toLowerCase().includes(ql)))
      .slice(0, 6);
  }, [q, idx]);

  const run = (fn: () => void) => {
    close();
    fn();
  };

  return (
    <Command shouldFilter={false} loop>
      <div className="flex items-center gap-2 border-b border-line px-4">
        <Command.Input
          autoFocus
          value={q}
          onValueChange={setQ}
          placeholder="Search titles, authors, abstracts, your summaries and notes…"
          className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-3"
        />
        {q && (
          <button onClick={() => setQ('')} className="text-ink-3 hover:text-ink" aria-label="Clear">
            <X size={16} />
          </button>
        )}
      </div>
      <Command.List className="max-h-[60vh] overflow-y-auto p-2">
        {q && !results.length && !places.length && (
          <div className="px-3 py-8 text-center text-[13px] text-ink-3">
            Nothing matches “{q}”.{' '}
            <button
              className="font-medium text-ink underline-offset-2 hover:underline"
              onClick={() => run(() => openAdd(q))}
            >
              Add it as a new item?
            </button>
          </div>
        )}
        {results.length > 0 && (
          <Command.Group heading={q ? 'Items' : 'Continue'} className={groupCls}>
            {results.map(({ item }) => (
              <Command.Item
                key={item.id}
                value={item.id}
                onSelect={() => run(() => go({ name: 'item', id: item.id }))}
                className={row}
              >
                <span
                  className="grid size-7 flex-none place-items-center rounded-md text-white"
                  style={{ background: areaHex(item, idx) }}
                >
                  <KindIcon kind={item.kind} size={13} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-ink">{item.title}</div>
                  <div className="truncate text-[12px] text-ink-3">
                    {metaLine(item)}
                    {item.placements[0] ? ` · ${nodeLabel(idx, item.placements[0])}` : ' · Inbox'}
                  </div>
                </div>
                {item.status === 'read' && <CheckCircle2 size={14} className="text-ink-3" />}
                {item.priority === 'must-read' && (
                  <Star size={13} className="fill-[#FAB005] text-[#FAB005]" />
                )}
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {places.length > 0 && (
          <Command.Group heading="Places" className={groupCls}>
            {places.map((f) => (
              <Command.Item
                key={f.node.id}
                value={`place:${f.node.id}`}
                onSelect={() => run(() => go({ name: 'library', node: f.node.id }))}
                className={row}
                style={hueStyle(f.color)}
              >
                <span className="chip-dot ml-2" />
                <span className="ml-1.5">{f.path.map((n) => n.name).join(' › ')}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        <Command.Group heading="Go & do" className={groupCls}>
          {[
            {
              k: 'add',
              label: q ? `Add “${q.slice(0, 50)}”` : 'Add a link or note',
              icon: <Plus size={15} />,
              fn: () => openAdd(q),
            },
            {
              k: 'lib',
              label: 'Library',
              icon: <LayoutGrid size={15} />,
              fn: () => go({ name: 'library' }),
            },
            {
              k: 'inbox',
              label: 'Inbox — sort new things',
              icon: <Inbox size={15} />,
              fn: () => go({ name: 'inbox' }),
            },
            {
              k: 'queue',
              label: 'Reading queue',
              icon: <ListOrdered size={15} />,
              fn: () => go({ name: 'queue' }),
            },
            {
              k: 'atlas',
              label: 'Atlas — citation graph',
              icon: <Orbit size={15} />,
              fn: () => go({ name: 'atlas' }),
            },
            {
              k: 'import',
              label: 'Import from Telegram',
              icon: <Download size={15} />,
              fn: () => go({ name: 'import' }),
            },
            {
              k: 'theme',
              label: `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`,
              icon: <Moon size={15} />,
              fn: () => setPrefs({ theme: theme === 'dark' ? 'light' : 'dark' }),
            },
            {
              k: 'settings',
              label: 'Settings',
              icon: <Settings size={15} />,
              fn: () => go({ name: 'settings' }),
            },
          ]
            .filter((a) => !q || a.k === 'add' || a.label.toLowerCase().includes(q.toLowerCase()))
            .map((a) => (
              <Command.Item
                key={a.k}
                value={`act:${a.k}`}
                onSelect={() => run(a.fn)}
                className={row}
              >
                <span className="grid size-7 place-items-center text-ink-3">{a.icon}</span>
                {a.label}
              </Command.Item>
            ))}
        </Command.Group>
      </Command.List>
    </Command>
  );
}

export function Toaster() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div
      className="pointer-events-none fixed bottom-5 left-1/2 z-[90] flex -translate-x-1/2 flex-col items-center gap-2"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex max-w-[90vw] animate-pop-in items-center gap-3 rounded-xl bg-[#1c1c1e] py-2 pr-2 pl-3.5 text-[13px] text-white shadow-pop dark:bg-[#ededed] dark:text-[#0e0f12]"
        >
          {t.tone === 'success' && (
            <span className="size-1.5 flex-none rounded-full bg-[#40C057]" />
          )}
          {t.tone === 'error' && <span className="size-1.5 flex-none rounded-full bg-[#FA5252]" />}
          <span className="truncate">{t.text}</span>
          {t.action && (
            <button
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
              className="rounded-md px-2 py-1 text-[12.5px] font-semibold text-[#74C0FC] hover:bg-white/10 dark:text-[#1971C2] dark:hover:bg-black/5"
            >
              {t.action.label}
            </button>
          )}
          <button
            onClick={() => dismiss(t.id)}
            className="grid size-6 place-items-center rounded-md opacity-50 hover:opacity-100"
            aria-label="Dismiss"
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
