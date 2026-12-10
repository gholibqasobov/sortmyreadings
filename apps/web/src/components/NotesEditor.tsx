import { useEffect, useRef } from 'react';
import { EditorState, type Extension } from '@codemirror/state';
import {
  EditorView,
  keymap,
  placeholder as cmPlaceholder,
  drawSelection,
  highlightActiveLine,
  dropCursor,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import {
  autocompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { tags as t } from '@lezer/highlight';
import { useStore } from '../lib/store';
import { go } from '../lib/router';
import { anchorExtensions, type AnchorHandlers } from '../reader/anchors';

/** Quiet markdown colors: structure is visible, but it still reads as plain text. */
const quietMarkdown = HighlightStyle.define([
  { tag: t.heading1, fontWeight: '700', fontSize: '1.18em' },
  { tag: t.heading2, fontWeight: '700', fontSize: '1.08em' },
  { tag: [t.heading3, t.heading4], fontWeight: '700' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.quote, color: 'var(--ink-2)', fontStyle: 'italic' },
  { tag: [t.link, t.url], color: 'var(--primary)' },
  { tag: t.monospace, color: '#C2255C' },
  { tag: [t.processingInstruction, t.meta, t.punctuation], color: 'var(--ink-3)' },
  { tag: t.list, color: 'var(--ink-2)' },
]);

/** Override CodeMirror's bluish defaults: quiet active line, only while typing. */
const quietTheme = EditorView.theme({
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '&.cm-focused .cm-activeLine': {
    backgroundColor: 'color-mix(in oklab, var(--ink) 4%, transparent)',
  },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
    {
      backgroundColor: 'color-mix(in oklab, #2f6aa8 24%, transparent)',
    },
  '.cm-placeholder': { color: 'var(--ink-3)' },
});

/** `[[` → link to another library item (creates a "mentions" edge in the Atlas). */
function itemLinks(ctx: CompletionContext): CompletionResult | null {
  const m = ctx.matchBefore(/\[\[[^\]\n]*/);
  if (!m) return null;
  const q = m.text.slice(2).toLowerCase();
  const items = [...useStore.getState().data.items.values()];
  const options = items
    .filter(
      (i) =>
        !q ||
        i.title.toLowerCase().includes(q) ||
        i.id.includes(q) ||
        i.authors.some((a) => a.toLowerCase().includes(q)),
    )
    .slice(0, 40)
    .map((i) => {
      const short = i.title.length > 48 ? i.title.slice(0, 46) + '…' : i.title;
      return {
        label: `[[${i.title}`,
        displayLabel: i.title,
        detail: i.kind,
        apply: `[[${i.id}|${short}]]`,
      };
    });
  return { from: m.from, options, filter: false };
}

export interface NotesEditorProps {
  itemId: string;
  value: string;
  onChange: (text: string) => void;
  placeholder?: string;
  className?: string;
  font?: 'mono' | 'serif' | 'sans';
  extensions?: Extension[];
  onReady?: (view: EditorView) => void;
  /** What pills do when clicked. Default: open the reader at that highlight / time. */
  handlers?: { current: AnchorHandlers };
}

export function NotesEditor({
  itemId,
  value,
  onChange,
  placeholder,
  className,
  font = 'mono',
  extensions = [],
  onReady,
  handlers,
}: NotesEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const fallback = useRef<AnchorHandlers>({
    onHighlight: (hl) => go({ name: 'read', id: itemId, at: `hl-${hl}` }),
    onTime: (t) => go({ name: 'read', id: itemId, at: `t-${t}` }),
  });
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          drawSelection(),
          dropCursor(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          EditorView.lineWrapping,
          markdown(),
          syntaxHighlighting(quietMarkdown),
          quietTheme,
          autocompletion({ override: [itemLinks], icons: false }),
          keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
          cmPlaceholder(placeholder ?? 'Write anything. This is just a notepad.'),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onChangeRef.current(u.state.doc.toString());
          }),
          EditorView.contentAttributes.of({ spellcheck: 'true', 'aria-label': 'Notes' }),
          ...anchorExtensions(itemId, handlers ?? fallback),
          ...extensions,
        ],
      }),
    });
    view.current = v;
    onReady?.(v);
    return () => {
      v.destroy();
      view.current = null;
    };
    // Recreate only when switching items.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  // Remote updates (another device) — apply only if we're not mid-edit with different text.
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const cur = v.state.doc.toString();
    if (cur !== value && !v.hasFocus) {
      v.dispatch({ changes: { from: 0, to: cur.length, insert: value } });
    }
  }, [value]);

  const fontVar =
    font === 'serif'
      ? 'var(--font-serif)'
      : font === 'sans'
        ? 'var(--font-sans)'
        : 'var(--font-mono)';
  const size = font === 'mono' ? '13.5px' : '15px';
  return (
    <div
      ref={host}
      className={className}
      style={{ ['--notes-font' as string]: fontVar, ['--notes-size' as string]: size }}
    />
  );
}
