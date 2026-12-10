import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Eraser,
  ExternalLink,
  FileUp,
  Minus,
  MousePointer2,
  PanelRightClose,
  PanelRightOpen,
  PenLine,
  Plus,
  Scissors,
} from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { EditorView } from '@codemirror/view';
import {
  colorHex,
  type Annotation,
  type AnnotationsFile,
  type Highlight,
  type Item,
  type Rect,
} from '@smr/core';
import { useData } from '../lib/hooks';
import { useStore } from '../lib/store';
import { go } from '../lib/router';
import { blobCache } from '../lib/persistence';
import { Empty, KindIcon } from '../components/bits';
import { NotesEditor } from '../components/NotesEditor';
import { Button, IconButton, Kbd, Tooltip, cx } from '../components/ui';
import { PdfView, PEN_COLORS, type PdfApi, type Tool } from '../reader/PdfView';
import { VideoView, type VideoApi } from '../reader/VideoView';
import {
  PdfFetchError,
  STORED_PDF,
  isPdf,
  loadPdfBytes,
  openPdf,
  pdfSourceFor,
  toBase64,
  uid,
} from '../reader/pdf';
import { MarksList } from '../reader/Marks';
import {
  fmtTime,
  hoverAnchor,
  insertBlock,
  insertInline,
  revealAnchor,
  saveAsset,
  type AnchorHandlers,
} from '../reader/anchors';

const SPLIT_KEY = 'smr.readerSplit';

export function ReaderView({ id, at }: { id: string; at?: string | undefined }) {
  const item = useData().items.get(id);
  if (!item) return <Empty title="Item not found" />;
  return <Reader key={id} item={item} at={at} />;
}

function youtubeId(it: Item): string | undefined {
  if (it.id.startsWith('yt-')) return it.id.slice(3);
  const v = it.links.find((l) => l.type === 'video')?.url;
  return v?.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/)?.[1];
}

function Reader({ item, at }: { item: Item; at?: string | undefined }) {
  const dispatch = useStore((s) => s.dispatch);
  const data = useData();
  const notes = data.notes.get(item.id) ?? '';
  const font = useStore((s) => s.prefs.notesFont);
  const annFile = data.annotations.get(item.id);
  const anns = useMemo(() => annFile?.annotations ?? [], [annFile]);
  const annsRef = useRef<Annotation[]>(anns);
  const lastAnns = useRef(anns);
  if (lastAnns.current !== anns) {
    lastAnns.current = anns;
    annsRef.current = anns;
  }
  const pdfInfo = useRef<AnnotationsFile['pdf']>(annFile?.pdf);

  const [notesOpen, setNotesOpen] = useState(true);
  const [pane, setPane] = useState<'notes' | 'marks'>('notes');
  const [split, setSplit] = useState(() => Number(localStorage.getItem(SPLIT_KEY)) || 0.6);
  const [dragging, setDragging] = useState(false);
  const [tool, setTool] = useState<Tool>('select');
  const [penColor, setPenColor] = useState(() => localStorage.getItem('smr.penColor') ?? 'coral');
  const [hlColor, setHlColor] = useState(() => localStorage.getItem('smr.hlColor') ?? 'amber');
  const [page, setPage] = useState(item.progress?.page ?? 1);
  const [pages, setPages] = useState(item.progress?.pages ?? 0);
  const [zoom, setZoom] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const pdfApi = useRef<PdfApi>(null);
  const videoApi = useRef<VideoApi>(null);
  const notesView = useRef<EditorView | null>(null);
  const notesTouched = useRef(false);

  useEffect(() => localStorage.setItem('smr.penColor', penColor), [penColor]);
  useEffect(() => localStorage.setItem('smr.hlColor', hlColor), [hlColor]);

  // Opening something = I'm reading it.
  useEffect(() => {
    dispatch({
      t: 'item.patch',
      id: item.id,
      set: {
        openedAt: new Date().toISOString(),
        ...(item.status === 'inbox' || item.status === 'queue'
          ? { status: 'reading' as const }
          : {}),
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  // split drag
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

  // ---------------------------------------------------------------- annotations
  const saveAnns = useCallback(
    (next: Annotation[]) => {
      annsRef.current = next;
      dispatch({
        t: 'ann.set',
        id: item.id,
        data: { ...(pdfInfo.current ? { pdf: pdfInfo.current } : {}), annotations: next },
      });
    },
    [dispatch, item.id],
  );
  const addAnn = (a: Annotation) => saveAnns([...annsRef.current, a]);
  const updateAnn = (a: Annotation) =>
    saveAnns(annsRef.current.map((x) => (x.id === a.id ? a : x)));
  const deleteAnns = (ids: string[]) =>
    saveAnns(annsRef.current.filter((x) => !ids.includes(x.id)));

  // ---------------------------------------------------------------- notes
  const addToNotes = (text: string) => {
    const v = notesView.current;
    if (v) {
      insertBlock(v, text, notesTouched.current ? undefined : v.state.doc.length);
      notesTouched.current = true;
      const id = text.match(/#hl:([\w-]+)/)?.[1];
      if (id) requestAnimationFrame(() => revealAnchor(v, id));
    } else {
      const cur = useStore.getState().data.notes.get(item.id) ?? '';
      dispatch({
        t: 'notes.set',
        id: item.id,
        text: `${cur.trimEnd()}${cur.trim() ? '\n\n' : ''}${text}\n`,
      });
    }
  };
  const quoteToNotes = (h: Highlight) => {
    setPane('notes');
    addToNotes(`> ${h.quote} [p.${h.page}](#hl:${h.id})`);
  };
  const snipToNotes = async (pg: number, rect: Rect, bytes: Uint8Array) => {
    const name = await saveAsset(item.id, bytes, 'webp', `fig-p${pg}`);
    const id = uid('s');
    addAnn({ id, type: 'snip', page: pg, rect, asset: name, createdAt: new Date().toISOString() });
    setPane('notes');
    addToNotes(`![Figure, p.${pg}](${name}) [p.${pg}](#hl:${id})`);
  };
  const insertTime = () => {
    const t = Math.floor(videoApi.current?.time() ?? 0);
    const v = notesView.current;
    if (v) insertInline(v, `[${fmtTime(t)}](#t=${t}) `);
  };

  const handlers = useRef<AnchorHandlers>({});
  handlers.current = {
    onHighlight: (id) => pdfApi.current?.scrollToAnnotation(id),
    onTime: (t) => videoApi.current?.seek(t),
    onHover: (id) => pdfApi.current?.hover(id),
  };

  // ---------------------------------------------------------------- progress
  const savedPage = useRef(item.progress?.page);
  useEffect(() => {
    if (!pages || page === savedPage.current) return;
    const t = setTimeout(() => {
      savedPage.current = page;
      dispatch(
        { t: 'item.patch', id: item.id, set: { progress: { page, pages } } },
        { typing: true },
      );
    }, 2500);
    return () => clearTimeout(t);
  }, [page, pages, dispatch, item.id]);

  const savedTime = useRef(item.progress?.time ?? 0);
  const onVideoTime = (t: number) => {
    if (Math.abs(t - savedTime.current) < 15) return;
    savedTime.current = t;
    dispatch(
      { t: 'item.patch', id: item.id, set: { progress: { page: 0, time: Math.floor(t) } } },
      { typing: true },
    );
  };

  // ---------------------------------------------------------------- keys
  const yt = youtubeId(item);
  const src = pdfSourceFor(item, data.assets.get(item.id));
  const isPdfDoc = !yt && !!src;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (yt && e.altKey && (e.key === 't' || e.key === 'T')) {
        e.preventDefault();
        insertTime();
        return;
      }
      const t = e.target as HTMLElement | null;
      if (t?.closest('.cm-editor, input, textarea, select')) return;
      if (e.ctrlKey || e.metaKey || e.altKey || !isPdfDoc) return;
      const tools: Record<string, Tool> = { v: 'select', s: 'snip', p: 'pen', e: 'erase' };
      const k = e.key.toLowerCase();
      if (tools[k]) {
        setTool(tools[k]);
        e.preventDefault();
      } else if (e.key === '+' || e.key === '=') pdfApi.current?.zoomBy(1.15);
      else if (e.key === '-') pdfApi.current?.zoomBy(1 / 1.15);
      else if (e.key === '0') pdfApi.current?.zoomFit();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // deep links: #/read/<id>/hl-<annotation> or /t-<seconds>
  const wantAnn = at?.startsWith('hl-') ? at.slice(3) : undefined;
  const startTime = at?.startsWith('t-') ? Number(at.slice(2)) : item.progress?.time;

  // ---------------------------------------------------------------- your own PDF file
  const fileInput = useRef<HTMLInputElement>(null);
  const usePdfFile = async (f: File) => {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const toast = useStore.getState().toast;
    if (!isPdf(bytes)) return toast({ text: 'That file is not a PDF', tone: 'error' });
    if (bytes.length > 60 * 1024 * 1024)
      return toast({
        text: 'That PDF is over 60 MB — too big to store with the library',
        tone: 'error',
      });
    await blobCache.put(`repo:items/${item.id}/${STORED_PDF}`, bytes);
    dispatch({ t: 'asset.add', id: item.id, name: STORED_PDF, base64: toBase64(bytes) });
    toast({ text: 'PDF saved with this item', tone: 'success' });
  };

  const pageUrl =
    !yt && !src && (item.kind === 'page' || item.kind === 'repo') ? item.url : undefined;
  const external = yt ? `https://www.youtube.com/watch?v=${yt}` : (src?.url ?? item.url);

  return (
    <div
      className="flex h-full flex-col"
      onDragOver={(e) => {
        if ([...e.dataTransfer.items].some((i) => i.type === 'application/pdf')) e.preventDefault();
      }}
      onDrop={(e) => {
        const f = [...e.dataTransfer.files].find((x) => x.type === 'application/pdf');
        if (f) {
          e.preventDefault();
          void usePdfFile(f);
        }
      }}
    >
      {/* ------------------------------------------------ top bar */}
      <div className="flex h-11 flex-none items-center gap-1.5 border-b border-line bg-surface px-2.5">
        <IconButton label="Back to the item" onClick={() => go({ name: 'item', id: item.id })}>
          <ArrowLeft size={16} />
        </IconButton>
        <span className="text-ink-3">
          <KindIcon kind={item.kind} size={14} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{item.title}</span>

        {isPdfDoc && (
          <div className="flex items-center gap-0.5 rounded-md bg-surface-2 p-0.5">
            <ToolBtn
              on={tool === 'select'}
              onClick={() => setTool('select')}
              label="Select & highlight"
              k="V"
            >
              <MousePointer2 size={14} />
            </ToolBtn>
            <ToolBtn
              on={tool === 'snip'}
              onClick={() => setTool('snip')}
              label="Snip a figure (or Ctrl+drag)"
              k="S"
            >
              <Scissors size={14} />
            </ToolBtn>
            <ToolBtn on={tool === 'pen'} onClick={() => setTool('pen')} label="Pen" k="P">
              <PenLine size={14} />
            </ToolBtn>
            <ToolBtn on={tool === 'erase'} onClick={() => setTool('erase')} label="Eraser" k="E">
              <Eraser size={14} />
            </ToolBtn>
            {tool === 'pen' && (
              <div className="ml-1 flex items-center gap-0.5 pr-1">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setPenColor(c)}
                    className={cx(
                      'grid size-5 place-items-center rounded-sm',
                      penColor === c && 'bg-surface',
                    )}
                    aria-label={`Pen color ${c}`}
                  >
                    <span className="size-3 rounded-full" style={{ background: colorHex(c) }} />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {isPdfDoc && pages > 0 && (
          <div className="ml-1 flex items-center gap-0.5 text-[12px] text-ink-2 tabular-nums">
            <IconButton
              label="Zoom out (−)"
              onClick={() => pdfApi.current?.zoomBy(1 / 1.15)}
              className="size-7"
            >
              <Minus size={13} />
            </IconButton>
            <button
              onClick={() => pdfApi.current?.zoomFit()}
              className="w-11 rounded-sm py-0.5 text-center hover:bg-surface-2"
              title="Fit width (0)"
            >
              {Math.round(zoom * 100)}%
            </button>
            <IconButton
              label="Zoom in (+)"
              onClick={() => pdfApi.current?.zoomBy(1.15)}
              className="size-7"
            >
              <Plus size={13} />
            </IconButton>
            <PageJump page={page} pages={pages} onGo={(n) => pdfApi.current?.scrollToPage(n)} />
          </div>
        )}
        {yt && (
          <Tooltip label="Insert the current time into your notes (Alt+T)">
            <Button size="sm" variant="ghost" onClick={insertTime}>
              <Clock size={13} /> Timestamp
            </Button>
          </Tooltip>
        )}
        {(item.kind === 'paper' || isPdfDoc) && (
          <>
            <input
              ref={fileInput}
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void usePdfFile(f);
                e.target.value = '';
              }}
            />
            <IconButton
              label="Use a PDF file from your computer"
              onClick={() => fileInput.current?.click()}
            >
              <FileUp size={15} />
            </IconButton>
          </>
        )}
        {external && (
          <IconButton
            label="Open the original in a new tab"
            onClick={() => window.open(external, '_blank', 'noopener,noreferrer')}
          >
            <ExternalLink size={15} />
          </IconButton>
        )}
        {item.status !== 'read' ? (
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
        ) : (
          <span className="flex items-center gap-1 px-2 text-[12px] text-ink-3">
            <Check size={13} /> Read
          </span>
        )}
        <IconButton
          label={notesOpen ? 'Hide notes' : 'Show notes'}
          onClick={() => setNotesOpen(!notesOpen)}
        >
          {notesOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
        </IconButton>
      </div>

      {/* ------------------------------------------------ body */}
      <div
        ref={box}
        className={cx('flex min-h-0 flex-1', dragging && 'cursor-col-resize select-none')}
      >
        <div
          className={cx('relative min-w-0', dragging && '[&_iframe]:pointer-events-none')}
          style={{ width: notesOpen ? `${split * 100}%` : '100%' }}
        >
          {yt ? (
            <VideoView
              ref={videoApi}
              videoId={yt}
              {...(startTime ? { start: startTime } : {})}
              onTime={onVideoTime}
              dragging={dragging}
            />
          ) : src ? (
            <PdfDocument
              key={src.key}
              item={item}
              src={src}
              onOpen={(doc) => {
                setPages(doc.numPages);
                pdfInfo.current = {
                  ...(src.url ? { url: src.url } : {}),
                  ...(doc.fingerprints[0] ? { fingerprint: doc.fingerprints[0] } : {}),
                  pages: doc.numPages,
                };
                if (wantAnn) setTimeout(() => pdfApi.current?.scrollToAnnotation(wantAnn), 300);
              }}
              onChoose={() => fileInput.current?.click()}
            >
              {(doc) => (
                <PdfView
                  ref={pdfApi}
                  doc={doc}
                  annotations={anns}
                  tool={tool}
                  penColor={penColor}
                  hlColor={hlColor}
                  initialPage={wantAnn ? 1 : (item.progress?.page ?? 1)}
                  onPage={setPage}
                  onZoom={setZoom}
                  onAdd={addAnn}
                  onUpdate={updateAnn}
                  onDelete={deleteAnns}
                  onQuote={quoteToNotes}
                  onSnip={(pg, r, b) => void snipToNotes(pg, r, b)}
                  onReveal={(id) => {
                    if (notesView.current) revealAnchor(notesView.current, id);
                  }}
                  onHover={(id) => hoverAnchor(notesView.current, id)}
                  onHlColor={setHlColor}
                />
              )}
            </PdfDocument>
          ) : pageUrl ? (
            <PageFrame url={pageUrl} dragging={dragging} />
          ) : (
            <Empty title="Nothing to show here">
              This item has no PDF, video or page. Your notes are on the right.
            </Empty>
          )}
        </div>
        {notesOpen && (
          <>
            <div
              onPointerDown={() => setDragging(true)}
              className="w-1 flex-none cursor-col-resize bg-line transition-colors hover:bg-line-strong"
              role="separator"
              aria-orientation="vertical"
            />
            <div className="flex min-w-0 flex-1 flex-col bg-surface">
              <div className="flex h-9 flex-none items-center gap-1 border-b border-line px-3 text-[12.5px]">
                <PaneTab on={pane === 'notes'} onClick={() => setPane('notes')}>
                  Notes
                </PaneTab>
                {isPdfDoc && (
                  <PaneTab on={pane === 'marks'} onClick={() => setPane('marks')}>
                    Highlights
                    {anns.some((a) => a.type !== 'ink')
                      ? ` · ${anns.filter((a) => a.type !== 'ink').length}`
                      : ''}
                  </PaneTab>
                )}
                <span className="ml-auto truncate text-[11px] text-ink-3">
                  {isPdfDoc
                    ? 'Select text, then H to highlight · Q to quote'
                    : yt
                      ? 'Alt+T inserts the current time'
                      : ''}
                </span>
              </div>
              <div className={cx('min-h-0 flex-1 overflow-y-auto', pane !== 'notes' && 'hidden')}>
                <NotesEditor
                  itemId={item.id}
                  value={notes}
                  font={font}
                  className="min-h-full"
                  handlers={handlers}
                  placeholder={
                    isPdfDoc
                      ? 'Your notes. Select text in the PDF and press Q to quote it here;\nS snips a figure. Paste pictures anywhere.'
                      : 'Your notes. Plain text, like a notepad.'
                  }
                  onReady={(v) => {
                    notesView.current = v;
                    v.contentDOM.addEventListener('focus', () => (notesTouched.current = true));
                  }}
                  onChange={(text) =>
                    dispatch({ t: 'notes.set', id: item.id, text }, { typing: true })
                  }
                />
              </div>
              {pane === 'marks' && (
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <MarksList
                    itemId={item.id}
                    annotations={anns}
                    onPick={(id) => pdfApi.current?.scrollToAnnotation(id)}
                    onHover={(id) => pdfApi.current?.hover(id)}
                  />
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ PDF loading

function PdfDocument({
  item,
  src,
  onOpen,
  onChoose,
  children,
}: {
  item: Item;
  src: NonNullable<ReturnType<typeof pdfSourceFor>>;
  onOpen: (doc: PDFDocumentProxy) => void;
  onChoose: () => void;
  children: (doc: PDFDocumentProxy) => ReactNode;
}) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [progress, setProgress] = useState<number | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  useEffect(() => {
    const ctrl = new AbortController();
    let task: ReturnType<typeof openPdf> | null = null;
    void (async () => {
      try {
        const bytes = await loadPdfBytes(item, src, setProgress, ctrl.signal);
        if (ctrl.signal.aborted) return;
        task = openPdf(bytes);
        const opened = await task.promise;
        if (ctrl.signal.aborted) return;
        setDoc(opened);
        onOpenRef.current(opened);
      } catch (e) {
        if (!ctrl.signal.aborted) setError(e as Error);
      }
    })();
    return () => {
      ctrl.abort();
      void task?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src.key]);

  if (doc) return <>{children(doc)}</>;
  if (error) {
    const blocked = error instanceof PdfFetchError && error.blocked;
    return (
      <div className="flex size-full flex-col bg-surface-2">
        <div className="flex flex-none items-center gap-3 border-b border-line bg-surface px-4 py-2.5 text-[12.5px]">
          <span className="text-ink-2">
            {error.message}{' '}
            {blocked &&
              'To highlight and take notes on it here, drop the PDF file on this page or choose it.'}
          </span>
          <Button size="sm" variant="primary" className="ml-auto flex-none" onClick={onChoose}>
            <FileUp size={13} /> Choose PDF…
          </Button>
        </div>
        {blocked && src.url ? (
          <iframe
            src={src.url}
            title={item.title}
            className="min-h-0 flex-1 border-0"
            referrerPolicy="no-referrer"
          />
        ) : (
          <Empty title="Couldn’t open the PDF">You can still write notes on the right.</Empty>
        )}
      </div>
    );
  }
  return (
    <div className="grid size-full place-items-center bg-surface-2">
      <div className="w-64 text-center">
        <div className="mb-2 text-[12.5px] text-ink-2">
          {src.kind === 'stored'
            ? 'Opening your copy…'
            : `Downloading from ${new URL(src.url!).host}…`}
        </div>
        <div className="h-1 overflow-hidden rounded-sm bg-surface-3">
          <div
            className={cx(
              'h-full bg-primary transition-[width] duration-300',
              progress === undefined && 'w-1/3 animate-pulse',
            )}
            style={progress !== undefined ? { width: `${Math.round(progress * 100)}%` } : undefined}
          />
        </div>
        <div className="mt-2 text-[11px] text-ink-3">Kept on this device after the first time.</div>
      </div>
    </div>
  );
}

function PageFrame({ url, dragging }: { url: string; dragging: boolean }) {
  return (
    <div className="flex size-full flex-col bg-surface-2">
      <div className="flex-none border-b border-line bg-surface px-4 py-1.5 text-[11.5px] text-ink-3">
        Some sites refuse to be shown inside another page — if this stays blank, open it in a new
        tab (↗ above) and keep your notes here.
      </div>
      <iframe
        src={url}
        title="Page"
        className={cx('min-h-0 flex-1 border-0 bg-white', dragging && 'pointer-events-none')}
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
      />
    </div>
  );
}

// ------------------------------------------------------------------ small parts

function ToolBtn({
  on,
  onClick,
  label,
  k,
  children,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  k: string;
  children: ReactNode;
}) {
  return (
    <Tooltip
      label={
        <span className="flex items-center gap-1.5">
          {label} <Kbd>{k}</Kbd>
        </span>
      }
    >
      <button
        onClick={onClick}
        aria-label={label}
        aria-pressed={on}
        className={cx(
          'grid size-7 place-items-center rounded-sm text-ink-3 hover:text-ink',
          on && 'bg-surface text-ink shadow-[0_0_0_1px_var(--line)]',
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

function PaneTab({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={cx(
        'h-full border-b-2 px-2 font-medium',
        on ? 'border-primary text-ink' : 'border-transparent text-ink-3 hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}

function PageJump({
  page,
  pages,
  onGo,
}: {
  page: number;
  pages: number;
  onGo: (n: number) => void;
}) {
  const [v, setV] = useState<string | null>(null);
  return (
    <span className="ml-1 flex items-center gap-1 text-ink-3">
      <input
        value={v ?? String(page)}
        onFocus={(e) => {
          setV(String(page));
          e.target.select();
        }}
        onChange={(e) => setV(e.target.value.replace(/\D/g, ''))}
        onBlur={() => setV(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            onGo(Number(v) || page);
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === 'Escape') (e.target as HTMLInputElement).blur();
        }}
        className="h-6 w-8 rounded-sm bg-surface-2 text-center text-ink outline-none focus:ring-1 focus:ring-primary"
        aria-label="Page"
      />
      / {pages}
    </span>
  );
}
