import { useEffect, type ReactNode } from 'react';
import {
  AlertTriangle,
  Check,
  CloudOff,
  Download,
  Inbox,
  LayoutGrid,
  ListOrdered,
  Moon,
  Orbit,
  Plus,
  Search,
  Settings,
  Sun,
  SunMoon,
} from 'lucide-react';
import { useStore } from '../lib/store';
import { go, type Route } from '../lib/router';
import { isInbox } from '../lib/hooks';
import { relTime } from '../lib/format';
import { Kbd, Spinner, Tooltip, cx } from './ui';

function RailLink({
  icon,
  label,
  active,
  onClick,
  badge,
}: {
  icon: ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
  badge?: number;
}) {
  return (
    <Tooltip label={label} side="right">
      <button
        onClick={onClick}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        className={cx(
          'focus-ring relative grid size-10 place-items-center rounded-xl transition-colors',
          active
            ? 'bg-surface text-ink shadow-card ring-1 ring-line'
            : 'text-ink-3 hover:bg-surface-2 hover:text-ink',
        )}
      >
        {icon}
        {!!badge && (
          <span className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#FA5252] px-1 text-[10px] font-bold text-white tabular-nums">
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </button>
    </Tooltip>
  );
}

export function SyncPill() {
  const status = useStore((s) => s.status);
  const conn = useStore((s) => s.connection);
  const flush = () => void useStore.getState().engine?.flush();
  let icon: ReactNode;
  let text: string;
  let tone = 'text-ink-3';
  switch (status.phase) {
    case 'starting':
    case 'loading':
      icon = <Spinner size={12} />;
      text = status.progress
        ? `Loading ${status.progress.done}/${status.progress.total}`
        : 'Loading…';
      break;
    case 'syncing':
      icon = <Spinner size={12} />;
      text = 'Saving…';
      break;
    case 'offline':
      icon = <CloudOff size={13} />;
      text = `Offline${status.pending ? ` · ${status.pending} waiting` : ''}`;
      tone = 'text-[#E8590C]';
      break;
    case 'error':
      icon = <AlertTriangle size={13} />;
      text = 'Sync problem';
      tone = 'text-[#e5484d]';
      break;
    default:
      if (status.pending) {
        icon = <span className="size-1.5 rounded-full bg-[#FAB005]" />;
        text = 'Unsaved';
      } else {
        icon = <Check size={13} />;
        text = conn?.mode === 'demo' ? 'Demo · saved locally' : 'Saved';
      }
  }
  const title =
    status.phase === 'error'
      ? `${status.error ?? 'Unknown error'} — click to retry`
      : status.lastSyncedAt
        ? `Last synced ${relTime(status.lastSyncedAt)}${conn?.mode === 'github' ? ` with ${conn.owner}/${conn.repo}` : ''}`
        : '';
  return (
    <button
      onClick={flush}
      title={title}
      className={cx(
        'flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium whitespace-nowrap hover:bg-surface-2',
        tone,
      )}
    >
      {icon}
      {text}
    </button>
  );
}

function ThemeButton() {
  const theme = useStore((s) => s.prefs.theme);
  const setPrefs = useStore((s) => s.setPrefs);
  const next = theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system';
  const Icon = theme === 'system' ? SunMoon : theme === 'light' ? Sun : Moon;
  return (
    <Tooltip label={`Theme: ${theme} (click for ${next})`} side="right">
      <button
        onClick={() => setPrefs({ theme: next })}
        className="grid size-10 place-items-center rounded-xl text-ink-3 hover:bg-surface-2 hover:text-ink"
        aria-label="Toggle theme"
      >
        <Icon size={18} />
      </button>
    </Tooltip>
  );
}

export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const items = useStore((s) => s.data.items);
  const user = useStore((s) => s.user);
  const openAdd = useStore((s) => s.openAdd);
  const setPalette = useStore((s) => s.setPalette);
  let inbox = 0;
  for (const it of items.values()) if (isInbox(it)) inbox++;

  useGlobalKeys();

  return (
    <div className="flex h-full">
      {/* rail */}
      <aside className="flex w-[60px] flex-none flex-col items-center gap-1.5 border-r border-line bg-surface-2/50 py-3">
        <a
          href="#/"
          className="mb-3 grid size-10 place-items-center"
          aria-label="SortMyReadings home"
        >
          <Logo />
        </a>
        <RailLink
          icon={<LayoutGrid size={18} />}
          label="Library"
          active={route.name === 'library'}
          onClick={() => go({ name: 'library' })}
        />
        <RailLink
          icon={<Inbox size={18} />}
          label="Inbox — sort new things"
          active={route.name === 'inbox'}
          onClick={() => go({ name: 'inbox' })}
          badge={inbox}
        />
        <RailLink
          icon={<ListOrdered size={18} />}
          label="Reading queue"
          active={route.name === 'queue'}
          onClick={() => go({ name: 'queue' })}
        />
        <RailLink
          icon={<Orbit size={18} />}
          label="Atlas — citation graph"
          active={route.name === 'atlas'}
          onClick={() => go({ name: 'atlas' })}
        />
        <RailLink
          icon={<Download size={18} />}
          label="Import from Telegram"
          active={route.name === 'import'}
          onClick={() => go({ name: 'import' })}
        />
        <div className="mt-auto flex flex-col items-center gap-1.5">
          <ThemeButton />
          <RailLink
            icon={<Settings size={18} />}
            label="Settings"
            active={route.name === 'settings'}
            onClick={() => go({ name: 'settings' })}
          />
          {user?.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.login}
              title={user.login}
              className="mt-1 size-7 rounded-full ring-1 ring-line"
              referrerPolicy="no-referrer"
            />
          ) : null}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* top bar */}
        <header className="flex h-14 flex-none items-center gap-3 border-b border-line px-4">
          <button
            onClick={() => openAdd('')}
            className="group flex h-9 max-w-xl flex-1 items-center gap-2.5 rounded-xl bg-surface px-3 text-left text-[13.5px] text-ink-3 shadow-card ring-1 ring-line transition-shadow hover:ring-line-strong"
          >
            <Plus size={16} className="text-ink-2" />
            <span className="flex-1 truncate">Paste a link or write a note…</span>
            <span className="hidden items-center gap-1 sm:flex">
              <Kbd>Ctrl</Kbd>
              <Kbd>V</Kbd>
            </span>
          </button>
          <button
            onClick={() => setPalette(true)}
            className="flex h-9 items-center gap-2 rounded-xl px-3 text-[13px] text-ink-3 hover:bg-surface-2 hover:text-ink"
            aria-label="Search"
          >
            <Search size={16} />
            <span className="hidden md:inline">Search</span>
            <span className="hidden items-center gap-1 md:flex">
              <Kbd>Ctrl</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>
          <div className="ml-auto">
            <SyncPill />
          </div>
        </header>
        <main className="min-h-0 flex-1">{children}</main>
      </div>
    </div>
  );
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="15" className="fill-ink" />
      <g transform="rotate(-8 32 32)">
        <rect x="18" y="13" width="28" height="36" rx="4" className="fill-bg" />
        <rect x="23" y="21" width="15" height="4" rx="2" fill="#845EF7" />
        <rect x="23" y="29" width="18" height="2.6" rx="1.3" className="fill-ink-3" opacity=".5" />
        <rect x="23" y="34" width="14" height="2.6" rx="1.3" className="fill-ink-3" opacity=".5" />
      </g>
      <circle cx="47" cy="47" r="6" fill="#FAB005" />
    </svg>
  );
}

function isTyping(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) ||
    !!el.closest('.cm-editor')
  );
}

/** Ctrl+V anywhere → Add; Ctrl+K → palette; drop a link anywhere → Add. */
function useGlobalKeys() {
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const st = useStore.getState();
      if (isTyping(e.target) || st.add.open || st.paletteOpen) return;
      if (document.querySelector('[role="dialog"]')) return;
      const text = e.clipboardData?.getData('text/plain')?.trim();
      if (!text) return;
      e.preventDefault();
      st.openAdd(text);
    };
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        st.setPalette(!st.paletteOpen);
        return;
      }
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === '/' && !location.hash.startsWith('#/inbox')) {
        e.preventDefault();
        st.setPalette(true);
      } else if (e.key === 'n' && !location.hash.startsWith('#/inbox')) {
        e.preventDefault();
        st.openAdd('');
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (
        e.dataTransfer?.types.includes('text/uri-list') &&
        !e.dataTransfer.types.includes('application/x-smr-item')
      )
        e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!e.dataTransfer || e.dataTransfer.types.includes('application/x-smr-item')) return;
      const url = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
      if (url && /^https?:\/\//.test(url.trim())) {
        e.preventDefault();
        useStore.getState().openAdd(url.split('\n')[0]!.trim());
      }
    };
    document.addEventListener('paste', onPaste);
    document.addEventListener('keydown', onKey);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
}
