/**
 * CodeMirror additions that tie notes to the document:
 *  - `[p.4](#hl:ID)`      → a small colored pill; click = show that highlight in the PDF
 *  - `[12:34](#t=754)`    → a ▶ 12:34 pill; click = seek the video
 *  - `![…](assets/x.webp)` → the picture is shown under the line
 *  - pasting / dropping an image stores it with the item and inserts `![](assets/…)`
 * Everything stays plain Markdown, so the notes still read well in Obsidian or on GitHub.
 */
import { RangeSetBuilder, StateField, type Extension } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  MatchDecorator,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { colorHex } from '@smr/core';
import { blobCache } from '../lib/persistence';
import { useStore } from '../lib/store';
import { toBase64, uid } from './util';

export interface AnchorHandlers {
  onHighlight?: (id: string) => void;
  onTime?: (seconds: number) => void;
  onHover?: (id: string | null) => void;
}

export const HL_LINK = /\[([^\]\n]{1,24})\]\(#hl:([\w-]+)\)/g;
const TIME_LINK = /\[(\d{1,2}:\d{2}(?::\d{2})?)\]\(#t=(\d+)\)/g;
const IMAGE = /!\[([^\]\n]*)\]\(([^)\s]+)\)/g;

// ------------------------------------------------------------------ pills

class HighlightPill extends WidgetType {
  constructor(
    readonly label: string,
    readonly id: string,
    readonly color: string | undefined,
    readonly h: { current: AnchorHandlers },
  ) {
    super();
  }
  override eq(o: HighlightPill) {
    return o.label === this.label && o.id === this.id && o.color === this.color;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-anchor';
    el.dataset.hl = this.id;
    el.style.setProperty('--c', colorHex(this.color ?? 'amber'));
    el.textContent = this.label;
    el.title = 'Show in the document';
    el.onmousedown = (e) => e.preventDefault();
    el.onclick = () => this.h.current.onHighlight?.(this.id);
    el.onmouseenter = () => this.h.current.onHover?.(this.id);
    el.onmouseleave = () => this.h.current.onHover?.(null);
    return el;
  }
  override ignoreEvent() {
    return false;
  }
}

class TimePill extends WidgetType {
  constructor(
    readonly label: string,
    readonly t: number,
    readonly h: { current: AnchorHandlers },
  ) {
    super();
  }
  override eq(o: TimePill) {
    return o.label === this.label && o.t === this.t;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-anchor cm-anchor-time';
    el.textContent = `▶ ${this.label}`;
    el.title = 'Play from here';
    el.onmousedown = (e) => e.preventDefault();
    el.onclick = () => this.h.current.onTime?.(this.t);
    return el;
  }
  override ignoreEvent() {
    return false;
  }
}

function pills(itemId: string, h: { current: AnchorHandlers }) {
  const colorOf = (id: string) => {
    const anns = useStore.getState().data.annotations.get(itemId)?.annotations ?? [];
    const a = anns.find((x) => x.id === id);
    return a && 'color' in a ? a.color : a ? 'sky' : undefined;
  };
  const hl = new MatchDecorator({
    regexp: HL_LINK,
    decoration: (m) =>
      Decoration.replace({ widget: new HighlightPill(m[1]!, m[2]!, colorOf(m[2]!), h) }),
  });
  const time = new MatchDecorator({
    regexp: TIME_LINK,
    decoration: (m) => Decoration.replace({ widget: new TimePill(m[1]!, Number(m[2]), h) }),
  });
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = merge(hl.createDeco(view), time.createDeco(view));
      }
      update(u: ViewUpdate) {
        this.decorations = merge(
          hl.updateDeco(u, this.decorations),
          time.createDeco(u.view), // cheap: time links are rare
        );
      }
    },
    {
      decorations: (v) => v.decorations,
      provide: (p) =>
        EditorView.atomicRanges.of((view) => view.plugin(p)?.decorations ?? Decoration.none),
    },
  );
  return plugin;
}

function merge(a: DecorationSet, b: DecorationSet): DecorationSet {
  if (b.size === 0) return a;
  const all: { from: number; to: number; d: Decoration }[] = [];
  for (const set of [a, b]) {
    const it = set.iter();
    while (it.value) {
      all.push({ from: it.from, to: it.to, d: it.value });
      it.next();
    }
  }
  all.sort((x, y) => x.from - y.from || x.to - y.to);
  const out = new RangeSetBuilder<Decoration>();
  let last = -1;
  for (const r of all) {
    if (r.from < last) continue; // overlapping matches: keep the first
    out.add(r.from, r.to, r.d);
    last = r.to;
  }
  return out.finish();
}

// ------------------------------------------------------------------ pictures

const urlCache = new Map<string, Promise<string>>();

/** Resolve `assets/x.webp` (stored with the item in the data repo) or an http(s) URL. */
export function imageUrl(itemId: string, src: string): Promise<string> {
  if (/^(https?:|data:|blob:)/.test(src)) return Promise.resolve(src);
  const path = `items/${itemId}/${src.replace(/^\.?\//, '')}`;
  let p = urlCache.get(path);
  if (!p) {
    p = (async () => {
      const key = `repo:${path}`;
      let bytes = await blobCache.get(key);
      if (!bytes) {
        const engine = useStore.getState().engine;
        if (!engine) throw new Error('not connected');
        bytes = await engine.readBinary(path);
        await blobCache.put(key, bytes);
      }
      const type = src.endsWith('.png')
        ? 'image/png'
        : src.endsWith('.jpg') || src.endsWith('.jpeg')
          ? 'image/jpeg'
          : src.endsWith('.gif')
            ? 'image/gif'
            : 'image/webp';
      return URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
    })();
    p.catch(() => urlCache.delete(path));
    urlCache.set(path, p);
  }
  return p;
}

class Picture extends WidgetType {
  constructor(
    readonly itemId: string,
    readonly src: string,
    readonly alt: string,
  ) {
    super();
  }
  override eq(o: Picture) {
    return o.src === this.src && o.alt === this.alt && o.itemId === this.itemId;
  }
  toDOM() {
    const wrap = document.createElement('div');
    wrap.className = 'cm-picture';
    const img = document.createElement('img');
    img.alt = this.alt;
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    wrap.append(img);
    imageUrl(this.itemId, this.src)
      .then((u) => (img.src = u))
      .catch(() => {
        wrap.classList.add('cm-picture-missing');
        wrap.textContent = 'Picture not available offline yet';
      });
    return wrap;
  }
  override get estimatedHeight() {
    return 220;
  }
}

function pictures(itemId: string) {
  const build = (doc: string) => {
    const b = new RangeSetBuilder<Decoration>();
    const seen: number[] = [];
    for (const m of doc.matchAll(IMAGE)) {
      const end = doc.indexOf('\n', m.index! + m[0].length);
      const at = end === -1 ? doc.length : end;
      if (seen.includes(at)) continue;
      seen.push(at);
      b.add(
        at,
        at,
        Decoration.widget({ widget: new Picture(itemId, m[2]!, m[1]!), block: true, side: 1 }),
      );
    }
    return b.finish();
  };
  return StateField.define<DecorationSet>({
    create: (s) => build(s.doc.toString()),
    update: (deco, tr) => (tr.docChanged ? build(tr.state.doc.toString()) : deco),
    provide: (f) => EditorView.decorations.from(f),
  });
}

// ------------------------------------------------------------------ paste / drop images

async function toWebp(file: Blob): Promise<{ bytes: Uint8Array; ext: string }> {
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') {
    return {
      bytes: new Uint8Array(await file.arrayBuffer()),
      ext: file.type === 'image/gif' ? 'gif' : 'svg',
    };
  }
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.9));
  if (!blob) return { bytes: new Uint8Array(await file.arrayBuffer()), ext: 'png' };
  return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: 'webp' };
}

/** Store picture bytes with the item; returns the `assets/…` path to put in the notes. */
export async function saveAsset(itemId: string, bytes: Uint8Array, ext: string, stem = 'img') {
  const name = `assets/${stem}-${uid()}.${ext}`;
  await blobCache.put(`repo:items/${itemId}/${name}`, bytes);
  useStore.getState().dispatch({ t: 'asset.add', id: itemId, name, base64: toBase64(bytes) });
  return name;
}

function imagePaste(itemId: string) {
  const handle = (files: FileList | undefined | null, view: EditorView, pos?: number) => {
    const imgs = [...(files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return false;
    void (async () => {
      for (const f of imgs) {
        const { bytes, ext } = await toWebp(f);
        const name = await saveAsset(itemId, bytes, ext, 'img');
        insertBlock(view, `![](${name})`, pos);
      }
    })();
    return true;
  };
  return EditorView.domEventHandlers({
    paste: (e, view) => {
      if (handle(e.clipboardData?.files, view)) {
        e.preventDefault();
        return true;
      }
      return false;
    },
    drop: (e, view) => {
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? undefined;
      if (handle(e.dataTransfer?.files, view, pos)) {
        e.preventDefault();
        return true;
      }
      return false;
    },
  });
}

// ------------------------------------------------------------------ helpers

/** Insert text as its own paragraph at the cursor (or `pos`), leaving the cursor after it. */
export function insertBlock(view: EditorView, text: string, pos?: number) {
  const st = view.state;
  const at = pos ?? st.selection.main.head;
  const line = st.doc.lineAt(at);
  const before =
    at > line.from && line.text.trim()
      ? '\n\n'
      : at === line.from && line.number > 1 && st.doc.line(line.number - 1).text.trim()
        ? '\n'
        : '';
  const after = '\n\n';
  const insert = before + text + after;
  view.dispatch({
    changes: { from: at, insert },
    selection: { anchor: at + insert.length },
    scrollIntoView: true,
  });
}

/** Insert inline text at the cursor. */
export function insertInline(view: EditorView, text: string) {
  const at = view.state.selection.main.head;
  view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length } });
  view.focus();
}

/** Scroll the notes to the line that references a highlight and flash it. Returns false if none. */
export function revealAnchor(view: EditorView, id: string): boolean {
  const doc = view.state.doc.toString();
  const at = doc.indexOf(`(#hl:${id})`);
  if (at < 0) return false;
  const line = view.state.doc.lineAt(at);
  view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
  requestAnimationFrame(() => {
    const dom = view.domAtPos(line.from).node;
    const el = (dom instanceof HTMLElement ? dom : dom.parentElement)?.closest('.cm-line');
    if (el) {
      el.classList.remove('cm-flash');
      void (el as HTMLElement).offsetWidth;
      el.classList.add('cm-flash');
      setTimeout(() => el.classList.remove('cm-flash'), 1500);
    }
  });
  return true;
}

/** Mark the pills of one highlight as hovered (the PDF side calls this). */
export function hoverAnchor(view: EditorView | null, id: string | null) {
  if (!view) return;
  for (const el of view.dom.querySelectorAll<HTMLElement>('.cm-anchor[data-hl]'))
    el.classList.toggle('is-hover', el.dataset.hl === id);
}

export function anchorExtensions(
  itemId: string,
  handlers: { current: AnchorHandlers },
): Extension[] {
  return [pills(itemId, handlers), pictures(itemId), imagePaste(itemId)];
}

export function fmtTime(s: number) {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(sec).padStart(2, '0')}`;
}
