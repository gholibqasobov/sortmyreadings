import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as RPointerEvent,
} from 'react';
import { TextLayer, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist';
import { getStroke } from 'perfect-freehand';
import { Copy, MessageSquareQuote, Trash2 } from 'lucide-react';
import {
  colorHex,
  type Annotation,
  type Highlight,
  type Rect,
  type Snip,
  type Stroke,
} from '@smr/core';
import { cx } from '../components/ui';
import { uid } from './util';

export type Tool = 'select' | 'snip' | 'pen' | 'erase';
export const HL_COLORS = ['amber', 'green', 'sky', 'pink', 'violet'] as const;
export const PEN_COLORS = ['coral', 'sky', 'green', 'grape'] as const;

const GAP = 14;
const PAD = 18;

export interface PdfApi {
  scrollToAnnotation(id: string): void;
  scrollToPage(n: number): void;
  hover(id: string | null): void;
  zoomBy(f: number): void;
  zoomFit(): void;
}

export interface PdfViewProps {
  doc: PDFDocumentProxy;
  annotations: Annotation[];
  tool: Tool;
  penColor: string;
  hlColor: string;
  initialPage?: number;
  onPage: (page: number) => void;
  onZoom?: (z: number) => void;
  onAdd: (a: Annotation) => void;
  onUpdate: (a: Annotation) => void;
  onDelete: (ids: string[]) => void;
  onQuote: (h: Highlight) => void;
  onSnip: (page: number, rect: Rect, bytes: Uint8Array) => void;
  /** A highlight or snip was clicked in the document: show it in the notes. */
  onReveal: (id: string) => void;
  onHover: (id: string | null) => void;
  onHlColor: (c: string) => void;
}

interface Pending {
  segments: { page: number; rects: Rect[]; quote: string; prefix?: string; suffix?: string }[];
  x: number;
  y: number;
}

interface Active {
  id: string;
  x: number;
  y: number;
}

export const PdfView = forwardRef<PdfApi, PdfViewProps>(function PdfView(props, ref) {
  const { doc, annotations, tool } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<{ w: number; h: number }[] | null>(null);
  const [width, setWidth] = useState(0);
  const [viewH, setViewH] = useState(0);
  const [zoom, setZoom] = useState(() => Number(localStorage.getItem('smr.pdfZoom')) || 1);
  const [scrollTop, setScrollTop] = useState(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  // page sizes at scale 1
  useEffect(() => {
    let off = false;
    void Promise.all(
      Array.from({ length: doc.numPages }, (_, i) =>
        doc.getPage(i + 1).then((p) => {
          const v = p.getViewport({ scale: 1 });
          return { w: v.width, h: v.height };
        }),
      ),
    ).then((d) => !off && setDims(d));
    return () => {
      off = true;
    };
  }, [doc]);

  // container size
  useLayoutEffect(() => {
    const el = scroller.current!;
    const ro = new ResizeObserver(() => {
      setWidth(el.clientWidth);
      setViewH(el.clientHeight);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const maxW = dims ? Math.max(...dims.map((d) => d.w)) : 612;
  const fit = width ? Math.max(0.3, (width - 40) / maxW) : 1;
  const scale = fit * zoom;

  const offsets = useMemo(() => {
    if (!dims) return [];
    const o: number[] = [];
    let y = PAD;
    for (const d of dims) {
      o.push(y);
      y += d.h * scale + GAP;
    }
    o.push(y);
    return o;
  }, [dims, scale]);

  useEffect(() => {
    localStorage.setItem('smr.pdfZoom', String(zoom));
    propsRef.current.onZoom?.(zoom);
  }, [zoom]);

  // keep the reading position when the scale changes
  const lastScale = useRef(scale);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || lastScale.current === scale) return;
    const ratio = scale / lastScale.current;
    const mid = el.scrollTop + el.clientHeight / 2;
    el.scrollTop = Math.max(0, (mid - PAD) * ratio + PAD - el.clientHeight / 2);
    lastScale.current = scale;
  }, [scale]);

  // first position
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (placed.current || !dims || !width || !offsets.length) return;
    placed.current = true;
    const p = Math.min(Math.max(1, props.initialPage ?? 1), dims.length);
    if (p > 1) scroller.current!.scrollTop = offsets[p - 1]! - 8;
  }, [dims, width, offsets, props.initialPage]);

  const pageAt = useCallback(
    (y: number) => {
      let lo = 0;
      let hi = Math.max(0, offsets.length - 2);
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (offsets[mid]! <= y) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    },
    [offsets],
  );

  const current = dims ? pageAt(scrollTop + viewH * 0.35) : 1;
  useEffect(() => {
    if (dims) propsRef.current.onPage(current);
  }, [current, dims]);

  const onScroll = () => {
    const el = scroller.current!;
    setScrollTop(el.scrollTop);
  };

  // ctrl + wheel zooms
  useEffect(() => {
    const el = scroller.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom((z) => clampZoom(z * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const flash = (id: string) => {
    setFlashId(null);
    requestAnimationFrame(() => setFlashId(id));
    setTimeout(() => setFlashId((f) => (f === id ? null : f)), 1500);
  };

  useImperativeHandle(
    ref,
    () => ({
      scrollToAnnotation(id) {
        const a = propsRef.current.annotations.find((x) => x.id === id);
        if (!a || !dims) return;
        const d = dims[a.page - 1];
        if (!d) return;
        const y =
          a.type === 'highlight'
            ? (a.rects[0]?.y ?? 0)
            : a.type === 'snip'
              ? a.rect.y
              : (a.points[0]?.[1] ?? 0);
        scroller.current!.scrollTo({
          top: offsets[a.page - 1]! + y * d.h * scale - scroller.current!.clientHeight * 0.3,
          behavior: 'smooth',
        });
        flash(id);
      },
      scrollToPage(n) {
        if (!dims) return;
        const i = Math.min(Math.max(1, n), dims.length) - 1;
        scroller.current!.scrollTo({ top: offsets[i]! - 8, behavior: 'smooth' });
      },
      hover: (id) => setHoverId(id),
      zoomBy: (f) => setZoom((z) => clampZoom(z * f)),
      zoomFit: () => setZoom(1),
    }),
    [dims, offsets, scale],
  );

  // ---------------------------------------------------------------- text selection → highlight
  const readSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!content.current?.contains(range.commonAncestorContainer)) return null;
    const segments: Pending['segments'] = [];
    let last: DOMRect | undefined;
    for (const pageEl of content.current.querySelectorAll<HTMLElement>('[data-page]')) {
      const tl = pageEl.querySelector<HTMLElement>('.textLayer');
      if (!tl || !range.intersectsNode(tl)) continue;
      const sub = range.cloneRange();
      if (!tl.contains(range.startContainer)) sub.setStart(tl, 0);
      if (!tl.contains(range.endContainer)) sub.setEnd(tl, tl.childNodes.length);
      const quote = rangeText(sub);
      if (!quote) continue;
      const pr = pageEl.getBoundingClientRect();
      const raw = [...sub.getClientRects()].filter(
        (r) => r.width > 0.5 && r.height > 0.5 && r.height < pr.height * 0.08,
      );
      if (!raw.length) continue;
      last = raw[raw.length - 1];
      const rects = mergeRects(
        raw.map((r) => ({
          x: clamp01((r.left - pr.left) / pr.width),
          y: clamp01((r.top - pr.top) / pr.height),
          w: Math.min(r.width / pr.width, 1),
          h: Math.min(r.height / pr.height, 1),
        })),
      );
      const text = norm(tl.textContent ?? '');
      const at = text.indexOf(quote);
      segments.push({
        page: Number(pageEl.dataset.page),
        rects,
        quote,
        ...(at >= 0
          ? {
              prefix: text.slice(Math.max(0, at - 40), at),
              suffix: text.slice(at + quote.length, at + quote.length + 40),
            }
          : {}),
      });
    }
    if (!segments.length || !last) return null;
    const cr = content.current.getBoundingClientRect();
    return { segments, x: last.right - cr.left, y: last.bottom - cr.top };
  };

  const createHighlights = (color: string): Highlight[] => {
    if (!pending) return [];
    const now = new Date().toISOString();
    const made = pending.segments.map((s): Highlight => ({
      id: uid('h'),
      type: 'highlight',
      page: s.page,
      rects: s.rects,
      color,
      quote: s.quote,
      ...(s.prefix ? { prefix: s.prefix } : {}),
      ...(s.suffix ? { suffix: s.suffix } : {}),
      createdAt: now,
    }));
    for (const h of made) props.onAdd(h);
    window.getSelection()?.removeAllRanges();
    setPending(null);
    return made;
  };

  const highlight = (color = props.hlColor) => {
    props.onHlColor(color);
    createHighlights(color);
  };
  const quote = () => {
    const made = createHighlights(props.hlColor);
    if (made[0]) props.onQuote({ ...made[0], quote: made.map((h) => h.quote).join(' ') });
  };

  // keys while a selection or an annotation is active
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('.cm-editor, input, textarea')) return;
      if (e.key === 'Escape') {
        setPending(null);
        setActive(null);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (pending && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        highlight();
      } else if (pending && (e.key === 'q' || e.key === 'Q')) {
        e.preventDefault();
        quote();
      } else if (active && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        props.onDelete([active.id]);
        setActive(null);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const hitTest = (pageNum: number, fx: number, fy: number): Annotation | undefined => {
    const onPage = annotations.filter((a) => a.page === pageNum);
    for (let i = onPage.length - 1; i >= 0; i--) {
      const a = onPage[i]!;
      if (a.type === 'highlight' && a.rects.some((r) => inside(r, fx, fy, 0.002))) return a;
      if (a.type === 'snip' && inside(a.rect, fx, fy, 0)) {
        const r = a.rect;
        const edge = Math.min(fx - r.x, r.x + r.w - fx, fy - r.y, r.y + r.h - fy);
        if (edge < 0.012) return a; // only the dashed border reacts, the inside stays selectable
      }
    }
    return undefined;
  };

  const onMouseUp = (e: React.MouseEvent) => {
    if (tool !== 'select' || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-toolbar]')) return;
    setTimeout(() => {
      const p = readSelection();
      if (p) {
        setPending(p);
        setActive(null);
        return;
      }
      setPending(null);
      const pageEl = target.closest<HTMLElement>('[data-page]');
      if (!pageEl) return setActive(null);
      const pr = pageEl.getBoundingClientRect();
      const a = hitTest(
        Number(pageEl.dataset.page),
        (e.clientX - pr.left) / pr.width,
        (e.clientY - pr.top) / pr.height,
      );
      if (!a) return setActive(null);
      const cr = content.current!.getBoundingClientRect();
      setActive({ id: a.id, x: e.clientX - cr.left, y: e.clientY - cr.top + 10 });
      props.onReveal(a.id);
    }, 0);
  };

  const hoverRaf = useRef(0);
  const onMouseMove = (e: React.MouseEvent) => {
    if (tool !== 'select' || e.buttons) return;
    const { clientX, clientY } = e;
    const target = e.target as HTMLElement;
    cancelAnimationFrame(hoverRaf.current);
    hoverRaf.current = requestAnimationFrame(() => {
      const pageEl = target.closest<HTMLElement>('[data-page]');
      let id: string | null = null;
      if (pageEl) {
        const pr = pageEl.getBoundingClientRect();
        id =
          hitTest(
            Number(pageEl.dataset.page),
            (clientX - pr.left) / pr.width,
            (clientY - pr.top) / pr.height,
          )?.id ?? null;
      }
      if (id !== hoverId) {
        setHoverId(id);
        props.onHover(id);
      }
    });
  };

  // ---------------------------------------------------------------- render
  const live = (i: number) => {
    const top = offsets[i]!;
    const bottom = offsets[i + 1]! - GAP;
    return bottom > scrollTop - viewH && top < scrollTop + viewH * 2;
  };
  const byPage = useMemo(() => {
    const m = new Map<number, Annotation[]>();
    for (const a of annotations) m.set(a.page, [...(m.get(a.page) ?? []), a]);
    return m;
  }, [annotations]);
  const activeAnn = active ? annotations.find((a) => a.id === active.id) : undefined;

  return (
    <div
      ref={scroller}
      onScroll={onScroll}
      className={cx('relative size-full overflow-auto bg-surface-2', `pdf-tools-${tool}`)}
    >
      <div
        ref={content}
        className="relative"
        style={{ height: offsets.length ? offsets[offsets.length - 1]! + PAD : '100%' }}
        onMouseUp={onMouseUp}
        onMouseMove={onMouseMove}
        onMouseLeave={() => {
          if (hoverId) {
            setHoverId(null);
            props.onHover(null);
          }
        }}
      >
        {dims?.map((d, i) => (
          <div
            key={i}
            className="absolute inset-x-0"
            style={{ top: offsets[i], height: d.h * scale }}
          >
            <PdfPage
              doc={doc}
              num={i + 1}
              w={d.w}
              h={d.h}
              scale={scale}
              live={live(i)}
              tool={tool}
              annotations={byPage.get(i + 1)}
              hoverId={hoverId}
              flashId={flashId}
              activeId={active?.id ?? null}
              penColor={props.penColor}
              onStroke={props.onAdd}
              onErase={props.onDelete}
              onSnip={props.onSnip}
            />
          </div>
        ))}

        {pending && (
          <div
            data-toolbar
            className="absolute z-20 flex animate-fade-in items-center gap-0.5 rounded-md bg-surface p-1 whitespace-nowrap shadow-pop ring-1 ring-line"
            style={{
              left: Math.max(8, Math.min(pending.x - 140, width - 320)),
              top: pending.y + 8,
            }}
            onMouseDown={(e) => e.preventDefault()}
          >
            {HL_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => highlight(c)}
                title={`Highlight${c === props.hlColor ? ' (H)' : ''}`}
                className={cx(
                  'grid size-6 place-items-center rounded-sm hover:bg-surface-2',
                  c === props.hlColor && 'bg-surface-2',
                )}
              >
                <span className="size-3.5 rounded-sm" style={{ background: colorHex(c) }} />
              </button>
            ))}
            <span className="mx-1 h-4 w-px bg-line" />
            <button
              onClick={quote}
              className="flex h-6 items-center gap-1.5 rounded-sm px-2 text-[12px] font-medium text-ink hover:bg-surface-2"
              title="Highlight and quote it in your notes (Q)"
            >
              <MessageSquareQuote size={13} /> Quote to notes
            </button>
            <button
              onClick={() => {
                void navigator.clipboard.writeText(pending.segments.map((s) => s.quote).join(' '));
                setPending(null);
              }}
              className="grid size-6 place-items-center rounded-sm text-ink-3 hover:bg-surface-2 hover:text-ink"
              title="Copy"
            >
              <Copy size={13} />
            </button>
          </div>
        )}

        {active && activeAnn && (
          <div
            data-toolbar
            className="absolute z-20 flex animate-fade-in items-center gap-0.5 rounded-md bg-surface p-1 whitespace-nowrap shadow-pop ring-1 ring-line"
            style={{ left: Math.max(8, Math.min(active.x - 120, width - 300)), top: active.y }}
            onMouseDown={(e) => e.preventDefault()}
          >
            {activeAnn.type === 'highlight' && (
              <>
                {HL_COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => props.onUpdate({ ...activeAnn, color: c })}
                    className={cx(
                      'grid size-6 place-items-center rounded-sm hover:bg-surface-2',
                      c === activeAnn.color && 'bg-surface-2',
                    )}
                    title="Change color"
                  >
                    <span className="size-3.5 rounded-sm" style={{ background: colorHex(c) }} />
                  </button>
                ))}
                <span className="mx-1 h-4 w-px bg-line" />
                <button
                  onClick={() => {
                    props.onQuote(activeAnn);
                    setActive(null);
                  }}
                  className="flex h-6 items-center gap-1.5 rounded-sm px-2 text-[12px] font-medium text-ink hover:bg-surface-2"
                >
                  <MessageSquareQuote size={13} /> Quote
                </button>
                <button
                  onClick={() => void navigator.clipboard.writeText(activeAnn.quote)}
                  className="grid size-6 place-items-center rounded-sm text-ink-3 hover:bg-surface-2 hover:text-ink"
                  title="Copy text"
                >
                  <Copy size={13} />
                </button>
              </>
            )}
            <button
              onClick={() => {
                props.onDelete([activeAnn.id]);
                setActive(null);
              }}
              className="flex h-6 items-center gap-1 rounded-sm px-1.5 text-[12px] text-ink-3 hover:bg-surface-2 hover:text-danger"
              title="Delete (Del)"
            >
              <Trash2 size={13} />
              {activeAnn.type === 'snip' ? 'Remove frame' : ''}
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

function clampZoom(z: number) {
  return Math.min(4, Math.max(0.4, Math.round(z * 100) / 100));
}

// ------------------------------------------------------------------ one page

interface PageProps {
  doc: PDFDocumentProxy;
  num: number;
  w: number;
  h: number;
  scale: number;
  live: boolean;
  tool: Tool;
  annotations: Annotation[] | undefined;
  hoverId: string | null;
  flashId: string | null;
  activeId: string | null;
  penColor: string;
  onStroke: (s: Stroke) => void;
  onErase: (ids: string[]) => void;
  onSnip: (page: number, rect: Rect, bytes: Uint8Array) => void;
}

const PdfPage = memo(function PdfPage(p: PageProps) {
  const holder = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const pageEl = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<
    | { kind: 'snip'; x0: number; y0: number; x1: number; y1: number }
    | { kind: 'pen'; pts: [number, number, number][] }
    | { kind: 'erase'; ids: Set<string> }
    | null
  >(null);
  const [busy, setBusy] = useState(false);

  // canvas + text layer, only while near the viewport
  useEffect(() => {
    const host = holder.current!;
    const tl = text.current!;
    if (!p.live) {
      host.replaceChildren();
      tl.replaceChildren();
      return;
    }
    let off = false;
    let task: RenderTask | null = null;
    let layer: TextLayer | null = null;
    void (async () => {
      const page = await p.doc.getPage(p.num);
      if (off) return;
      const vp = page.getViewport({ scale: p.scale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width * dpr);
      c.height = Math.floor(vp.height * dpr);
      c.style.width = '100%';
      c.style.height = '100%';
      task = page.render({
        canvas: c,
        viewport: vp,
        ...(dpr !== 1 ? { transform: [dpr, 0, 0, dpr, 0, 0] } : {}),
      });
      try {
        await task.promise;
      } catch {
        return;
      }
      if (off) return;
      host.replaceChildren(c);
      tl.replaceChildren();
      layer = new TextLayer({
        textContentSource: page.streamTextContent(),
        container: tl,
        viewport: vp,
      });
      await layer.render().catch(() => {});
    })();
    return () => {
      off = true;
      task?.cancel();
      layer?.cancel();
    };
  }, [p.doc, p.num, p.scale, p.live]);

  const frac = (e: { clientX: number; clientY: number }) => {
    const r = pageEl.current!.getBoundingClientRect();
    return [
      clamp01((e.clientX - r.left) / r.width),
      clamp01((e.clientY - r.top) / r.height),
    ] as const;
  };

  const strokes = (p.annotations ?? []).filter((a): a is Stroke => a.type === 'ink');

  const down = (e: RPointerEvent) => {
    const snipping = p.tool === 'snip' || (p.tool === 'select' && e.ctrlKey);
    if (e.button !== 0 || (!snipping && p.tool !== 'pen' && p.tool !== 'erase')) return;
    e.preventDefault();
    window.getSelection()?.removeAllRanges();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const [x, y] = frac(e);
    if (snipping) setDrag({ kind: 'snip', x0: x, y0: y, x1: x, y1: y });
    else if (p.tool === 'pen') setDrag({ kind: 'pen', pts: [[x, y, pressureOf(e)]] });
    else setDrag({ kind: 'erase', ids: new Set(hitStrokes(strokes, x, y, p.w, p.h)) });
  };
  const move = (e: RPointerEvent) => {
    if (!drag) return;
    if (drag.kind === 'snip') {
      const [x, y] = frac(e);
      setDrag({ ...drag, x1: x, y1: y });
    } else if (drag.kind === 'pen') {
      const evs = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
      const pts = [...drag.pts];
      for (const ev of evs) {
        const [x, y] = frac(ev);
        pts.push([x, y, pressureOf(ev)]);
      }
      setDrag({ kind: 'pen', pts });
    } else {
      const [x, y] = frac(e);
      const ids = new Set(drag.ids);
      for (const id of hitStrokes(strokes, x, y, p.w, p.h)) ids.add(id);
      if (ids.size !== drag.ids.size) setDrag({ kind: 'erase', ids });
    }
  };
  const up = () => {
    const d = drag;
    setDrag(null);
    if (!d) return;
    if (d.kind === 'pen' && d.pts.length > 1) {
      p.onStroke({
        id: uid('i'),
        type: 'ink',
        page: p.num,
        color: p.penColor,
        size: 2.2,
        points: d.pts.map(([x, y, pr]) => [round4(x), round4(y), Math.round(pr * 100) / 100]),
        createdAt: new Date().toISOString(),
      });
    } else if (d.kind === 'erase' && d.ids.size) {
      p.onErase([...d.ids]);
    } else if (d.kind === 'snip') {
      const rect = {
        x: Math.min(d.x0, d.x1),
        y: Math.min(d.y0, d.y1),
        w: Math.abs(d.x1 - d.x0),
        h: Math.abs(d.y1 - d.y0),
      };
      if (rect.w * p.w * p.scale < 12 || rect.h * p.h * p.scale < 12) return;
      setBusy(true);
      void renderRegion(p.doc, p.num, rect)
        .then((bytes) => p.onSnip(p.num, roundRect(rect), bytes))
        .finally(() => setBusy(false));
    }
  };

  const hl = (p.annotations ?? []).filter((a): a is Highlight => a.type === 'highlight');
  const snips = (p.annotations ?? []).filter((a): a is Snip => a.type === 'snip');
  const erasing = drag?.kind === 'erase' ? drag.ids : undefined;

  return (
    <div
      ref={pageEl}
      data-page={p.num}
      className="pdf-page"
      style={{
        width: p.w * p.scale,
        height: p.h * p.scale,
        ['--total-scale-factor' as string]: p.scale,
        cursor:
          p.tool === 'snip'
            ? 'crosshair'
            : p.tool === 'pen'
              ? 'crosshair'
              : p.tool === 'erase'
                ? 'cell'
                : undefined,
      }}
      onPointerDownCapture={down}
      onMouseDownCapture={(e) => {
        if (p.tool === 'select' && e.ctrlKey) e.preventDefault();
      }}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
    >
      <div ref={holder} className="pdf-layer" />
      <div className="pdf-layer z-[1]">
        {hl.map((a) =>
          a.rects.map((r, i) => (
            <div
              key={`${a.id}-${i}`}
              className={cx(
                'pdf-hl',
                (p.hoverId === a.id || p.activeId === a.id) && 'is-hover',
                p.flashId === a.id && 'is-flash',
              )}
              style={{
                ['--c' as string]: colorHex(a.color),
                left: `${r.x * 100}%`,
                top: `${r.y * 100}%`,
                width: `${r.w * 100}%`,
                height: `${r.h * 100}%`,
                background: `color-mix(in srgb, ${colorHex(a.color)} 42%, transparent)`,
              }}
            />
          )),
        )}
        {snips.map((s) => (
          <div
            key={s.id}
            className={cx('pdf-snip', p.flashId === s.id && 'is-flash')}
            style={{
              left: `${s.rect.x * 100}%`,
              top: `${s.rect.y * 100}%`,
              width: `${s.rect.w * 100}%`,
              height: `${s.rect.h * 100}%`,
              opacity: p.hoverId === s.id || p.activeId === s.id ? 1 : 0.55,
            }}
          />
        ))}
      </div>
      <div ref={text} className="textLayer" />
      <svg
        className="pdf-layer z-[3]"
        style={{ pointerEvents: 'none' }}
        viewBox={`0 0 ${p.w} ${p.h}`}
        preserveAspectRatio="none"
      >
        {strokes.map((s) => (
          <path
            key={s.id}
            d={strokePath(s.points, s.size, p.w, p.h)}
            fill={colorHex(s.color)}
            opacity={erasing?.has(s.id) ? 0.2 : 0.9}
          />
        ))}
        {drag?.kind === 'pen' && (
          <path d={strokePath(drag.pts, 2.2, p.w, p.h)} fill={colorHex(p.penColor)} opacity={0.9} />
        )}
      </svg>
      {drag?.kind === 'snip' && (
        <div
          className="pdf-layer z-[4] border-[1.5px] border-primary bg-[var(--primary-soft)]"
          style={{
            left: `${Math.min(drag.x0, drag.x1) * 100}%`,
            top: `${Math.min(drag.y0, drag.y1) * 100}%`,
            width: `${Math.abs(drag.x1 - drag.x0) * 100}%`,
            height: `${Math.abs(drag.y1 - drag.y0) * 100}%`,
            right: 'auto',
            bottom: 'auto',
          }}
        />
      )}
      {busy && (
        <div className="absolute top-2 right-2 z-[5] rounded-sm bg-surface px-2 py-1 text-[11px] text-ink-2 shadow-pop">
          Saving figure…
        </div>
      )}
    </div>
  );
});

// ------------------------------------------------------------------ helpers

function norm(s: string) {
  return s.replace(/\s+/g, ' ').trim();
}

/**
 * The text of a selection in the pdf.js text layer. Lines are separate spans with <br> between
 * them, which Range.toString() ignores — so add the missing spaces and undo end-of-line hyphens.
 */
function rangeText(range: Range): string {
  const root = range.commonAncestorContainer;
  const walker = document.createTreeWalker(
    root.nodeType === Node.TEXT_NODE ? root.parentNode! : root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  );
  let out = '';
  for (let n = walker.currentNode as Node | null; n; n = walker.nextNode()) {
    if (!range.intersectsNode(n)) continue;
    if (n.nodeName === 'BR') {
      if (/[A-Za-z]-$/.test(out)) out = out.slice(0, -1);
      else out += ' ';
    } else if (n.nodeType === Node.TEXT_NODE) {
      const t = n.textContent ?? '';
      const from = n === range.startContainer ? range.startOffset : 0;
      const to = n === range.endContainer ? range.endOffset : t.length;
      out += t.slice(from, to);
    }
  }
  return norm(out);
}
function clamp01(v: number) {
  return Math.min(1, Math.max(0, v));
}
function round4(v: number) {
  return Math.round(v * 10000) / 10000;
}
function roundRect(r: Rect): Rect {
  return { x: round4(r.x), y: round4(r.y), w: round4(r.w), h: round4(r.h) };
}
function inside(r: Rect, x: number, y: number, pad: number) {
  return x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
}
function pressureOf(e: { pressure: number; pointerType: string }) {
  return e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
}

/** Join the many small boxes of one text line into a single rectangle per line. */
function mergeRects(rs: Rect[]): Rect[] {
  const sorted = [...rs].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: Rect[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (
      last &&
      Math.abs(last.y + last.h / 2 - (r.y + r.h / 2)) < Math.min(last.h, r.h) * 0.5 &&
      r.x <= last.x + last.w + Math.max(last.h, r.h) * 0.8
    ) {
      const x = Math.min(last.x, r.x);
      const y = Math.min(last.y, r.y);
      last.w = Math.max(last.x + last.w, r.x + r.w) - x;
      last.h = Math.max(last.y + last.h, r.y + r.h) - y;
      last.x = x;
      last.y = y;
    } else out.push({ ...r });
  }
  return out.map(roundRect);
}

function hitStrokes(strokes: Stroke[], x: number, y: number, w: number, h: number) {
  const tol = 7; // page units (points)
  return strokes
    .filter((s) => s.points.some(([px, py]) => Math.hypot((px - x) * w, (py - y) * h) < tol))
    .map((s) => s.id);
}

function strokePath(points: [number, number, number][], size: number, w: number, h: number) {
  const simulate = points.every((p) => p[2] === 0.5);
  const outline = getStroke(
    points.map(([x, y, pr]) => [x * w, y * h, pr]),
    {
      size: size * 1.6,
      thinning: 0.55,
      smoothing: 0.6,
      streamline: 0.45,
      simulatePressure: simulate,
    },
  );
  if (!outline.length) return '';
  const d = outline.reduce(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length]!;
      acc.push(
        x0!.toFixed(2),
        y0!.toFixed(2),
        ((x0! + x1!) / 2).toFixed(2),
        ((y0! + y1!) / 2).toFixed(2),
      );
      return acc;
    },
    ['M', ...outline[0]!.map((v) => v.toFixed(2)), 'Q'],
  );
  return d.join(' ') + ' Z';
}

/** Render just the clipped region of a page at high resolution and encode it as WebP. */
async function renderRegion(doc: PDFDocumentProxy, num: number, r: Rect): Promise<Uint8Array> {
  const page = await doc.getPage(num);
  const base = page.getViewport({ scale: 1 });
  let s = Math.min(4, Math.max(2, 1600 / (r.w * base.width)));
  if (r.w * base.width * s > 4000) s = 4000 / (r.w * base.width);
  const vp = page.getViewport({
    scale: s,
    offsetX: -r.x * base.width * s,
    offsetY: -r.y * base.height * s,
  });
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(r.w * base.width * s));
  c.height = Math.max(1, Math.round(r.h * base.height * s));
  await page.render({ canvas: c, viewport: vp }).promise;
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/webp', 0.92));
  if (!blob) throw new Error('Could not encode the figure');
  return new Uint8Array(await blob.arrayBuffer());
}
