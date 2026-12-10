import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ExternalLink, PanelRightClose, PanelRightOpen } from 'lucide-react';
import type { Item } from '@smr/core';
import { useData } from '../lib/hooks';
import { useStore } from '../lib/store';
import { go } from '../lib/router';
import { Empty, KindIcon } from '../components/bits';
import { NotesBox } from './ItemPage';
import { Button, IconButton, cx } from '../components/ui';

const SPLIT_KEY = 'smr.readerSplit';

/**
 * Reading view: the document on the left, your notepad on the right.
 * (M2 replaces the browser's PDF frame with our own pdf.js reader — highlights, quotes, ink.)
 */
export function ReaderView({ id }: { id: string }) {
  const item = useData().items.get(id);
  if (!item) return <Empty title="Item not found" />;
  return <Reader key={id} item={item} />;
}

function youtubeId(it: Item): string | undefined {
  if (it.id.startsWith('yt-')) return it.id.slice(3);
  const v = it.links.find((l) => l.type === 'video')?.url;
  return v?.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/)?.[1];
}

function Reader({ item }: { item: Item }) {
  const dispatch = useStore((s) => s.dispatch);
  const [notesOpen, setNotesOpen] = useState(true);
  const [split, setSplit] = useState(() => Number(localStorage.getItem(SPLIT_KEY)) || 0.6);
  const [dragging, setDragging] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => {
      const r = box.current!.getBoundingClientRect();
      setSplit(Math.min(0.8, Math.max(0.3, (e.clientX - r.left) / r.width)));
    };
    const up = () => setDragging(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [dragging]);
  useEffect(() => localStorage.setItem(SPLIT_KEY, String(split)), [split]);

  const yt = youtubeId(item);
  const src = yt
    ? `https://www.youtube-nocookie.com/embed/${yt}`
    : item.pdf
      ? item.pdf
      : item.kind === 'page' || item.kind === 'repo'
        ? item.url
        : undefined;

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 flex-none items-center gap-2 border-b border-line px-3">
        <IconButton label="Back to the item" onClick={() => go({ name: 'item', id: item.id })}>
          <ArrowLeft size={16} />
        </IconButton>
        <span className="text-ink-3">
          <KindIcon kind={item.kind} size={14} />
        </span>
        <span className="min-w-0 flex-1 truncate font-serif text-[15px] font-semibold">
          {item.title}
        </span>
        {src && (
          <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] text-ink-3 hover:bg-surface-2 hover:text-ink"
          >
            New tab <ExternalLink size={12} />
          </a>
        )}
        {item.status !== 'read' && (
          <Button
            size="sm"
            onClick={() =>
              dispatch({
                t: 'item.patch',
                id: item.id,
                set: { status: 'read', readAt: new Date().toISOString() },
              })
            }
          >
            <Check size={13} /> Done reading
          </Button>
        )}
        <IconButton
          label={notesOpen ? 'Hide notes' : 'Show notes'}
          onClick={() => setNotesOpen(!notesOpen)}
        >
          {notesOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
        </IconButton>
      </div>
      <div
        ref={box}
        className={cx('flex min-h-0 flex-1', dragging && 'cursor-col-resize select-none')}
      >
        <div
          className="relative min-w-0 bg-surface-2"
          style={{ width: notesOpen ? `${split * 100}%` : '100%' }}
        >
          {src ? (
            <iframe
              key={src}
              src={src}
              title={item.title}
              className={cx('size-full border-0', dragging && 'pointer-events-none')}
              allow="fullscreen; picture-in-picture; encrypted-media"
              referrerPolicy="no-referrer"
            />
          ) : (
            <Empty title="Nothing to show here">
              This item has no PDF or page. Your notes are on the right.
            </Empty>
          )}
        </div>
        {notesOpen && (
          <>
            <div
              onPointerDown={() => setDragging(true)}
              className="group w-1.5 flex-none cursor-col-resize bg-line transition-colors hover:bg-line-strong"
              role="separator"
              aria-orientation="vertical"
            />
            <div className="min-w-0 flex-1 overflow-y-auto bg-surface">
              <NotesBox item={item} className="min-h-full" />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
