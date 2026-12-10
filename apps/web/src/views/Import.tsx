import { useMemo, useState } from 'react';
import { AlertTriangle, Check, FileJson, Link2, StickyNote, Star, Upload } from 'lucide-react';
import {
  itemFromResolved,
  noteItem,
  parseCapture,
  parseTelegramJson,
  planImport,
  type CapturedMessage,
  type ImportCandidate,
  type OpInput,
} from '@smr/core';
import { useStore } from '../lib/store';
import { useData } from '../lib/hooks';
import { go } from '../lib/router';
import { hostOf, shortDate } from '../lib/format';
import { Button, cx } from '../components/ui';
import { KindIcon } from '../components/bits';

export function ImportView() {
  const data = useData();
  const dispatch = useStore((s) => s.dispatch);
  const toast = useStore((s) => s.toast);
  const [text, setText] = useState(() => {
    const d = sessionStorage.getItem('smr.importDraft') ?? '';
    sessionStorage.removeItem('smr.importDraft');
    return d;
  });
  const [json, setJson] = useState<CapturedMessage[] | null>(null);
  const [skip, setSkip] = useState<Set<number>>(new Set());

  const messages = useMemo(() => json ?? (text.trim() ? parseCapture(text) : []), [json, text]);
  const candidates = useMemo(
    () => planImport(messages, new Set(data.items.keys())),
    [messages, data.items],
  );
  const fresh = candidates.filter((c) => !c.duplicateOf);
  const chosen = candidates.filter((c, i) => !c.duplicateOf && !skip.has(i));
  const merged = messages.length - candidates.length;

  async function onFile(f: File) {
    try {
      const parsed = parseTelegramJson(JSON.parse(await f.text()));
      setJson(parsed);
      toast({ text: `Read ${parsed.length} messages from ${f.name}` });
    } catch {
      toast({ text: 'That file is not a Telegram export (result.json)', tone: 'error' });
    }
  }

  function run() {
    const ops: OpInput[] = [];
    for (const c of chosen) {
      const common = {
        status: 'inbox' as const,
        source: 'telegram',
        ...(c.addedAt ? { addedAt: c.addedAt } : {}),
        ...(c.mustRead ? { priority: 'must-read' as const } : {}),
      };
      if (!c.canonical) {
        const n = noteItem(c.noteText ?? '', common);
        ops.push({ t: 'item.add', item: n.item });
      } else {
        const it = itemFromResolved(c.canonical, undefined, {
          ...common,
          enrich: 'pending',
          ...(c.noteText ? { sourceNote: c.noteText } : {}),
        });
        ops.push({ t: 'item.add', item: it });
      }
    }
    dispatch(ops);
    toast({
      text: `${ops.length} items added to the Inbox — fetching details in the background`,
      tone: 'success',
    });
    setText('');
    setJson(null);
    go({ name: 'inbox' });
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[980px] px-6 pt-6 pb-24">
        <h1 className="font-serif text-[28px] font-semibold">Import from Telegram</h1>
        <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-ink-2">
          Paste your Saved Messages, a plain list of links, or upload the{' '}
          <code className="rounded bg-surface-2 px-1">result.json</code> from Telegram Desktop’s
          “Export chat history”. Duplicates are merged, notes written right after a link stay
          attached to it, and “MUST READ” is kept.
        </p>

        {!messages.length ? (
          <div className="mt-6 grid gap-4 md:grid-cols-[1fr_260px]">
            <textarea
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                'Name, [13.10.2026 12:24]\nhttps://arxiv.org/abs/…\n\nName, [13.10.2026 12:25]\nLearning by cheating. MUST READ'
              }
              className="min-h-[320px] w-full resize-y rounded-2xl bg-surface p-4 font-mono text-[12.5px] leading-relaxed shadow-card ring-1 ring-line outline-none placeholder:text-ink-3 focus:ring-line-strong"
            />
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong p-6 text-center text-[13px] text-ink-2 hover:bg-surface-2">
              <FileJson size={24} className="text-ink-3" />
              <span className="font-medium text-ink">Telegram export</span>
              <span className="text-[12px] text-ink-3">result.json</span>
              <span className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-surface px-3 py-1.5 text-[12.5px] font-medium ring-1 ring-line">
                <Upload size={13} /> Choose file
              </span>
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])}
              />
            </label>
          </div>
        ) : (
          <>
            <div className="sticky top-0 z-10 -mx-2 mt-6 flex flex-wrap items-center gap-3 bg-bg/90 px-2 py-3 backdrop-blur">
              <div className="text-[13.5px]">
                <b>{messages.length}</b> messages → <b>{fresh.length}</b> new items
                {merged > 0 && (
                  <span className="text-ink-3"> · {merged} merged (duplicates or notes)</span>
                )}
                {candidates.length - fresh.length > 0 && (
                  <span className="text-ink-3">
                    {' '}
                    · {candidates.length - fresh.length} already in library
                  </span>
                )}
              </div>
              <div className="ml-auto flex gap-2">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setText('');
                    setJson(null);
                    setSkip(new Set());
                  }}
                >
                  Start over
                </Button>
                <Button variant="primary" onClick={run} disabled={!chosen.length}>
                  <Check size={15} /> Add {chosen.length} to Inbox
                </Button>
              </div>
            </div>
            <div className="mt-2 divide-y divide-line overflow-hidden rounded-2xl bg-surface shadow-card ring-1 ring-line">
              {candidates.map((c, i) => (
                <CandidateRow
                  key={i}
                  c={c}
                  on={!skip.has(i) && !c.duplicateOf}
                  toggle={() =>
                    setSkip((s) => {
                      const n = new Set(s);
                      if (n.has(i)) n.delete(i);
                      else n.add(i);
                      return n;
                    })
                  }
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function CandidateRow({ c, on, toggle }: { c: ImportCandidate; on: boolean; toggle: () => void }) {
  const dup = !!c.duplicateOf;
  return (
    <label
      className={cx(
        'flex cursor-pointer items-start gap-3 px-4 py-3',
        dup && 'cursor-default opacity-55',
      )}
    >
      <input
        type="checkbox"
        checked={on}
        disabled={dup}
        onChange={toggle}
        className="mt-1 size-4 accent-[var(--ink)]"
      />
      <span className="mt-0.5 text-ink-3">
        {c.canonical ? <KindIcon kind={c.canonical.kind} size={15} /> : <StickyNote size={15} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[13.5px] font-medium">
            {c.canonical
              ? (c.canonical.titleHint ??
                (c.canonical.ids.arxiv ? `arXiv ${c.canonical.ids.arxiv}` : c.canonical.url))
              : c.noteText?.split('\n')[0]}
          </span>
          {c.mustRead && <Star size={13} className="flex-none fill-[#FAB005] text-[#FAB005]" />}
          {c.mergedCount > 1 && (
            <span className="chip flex-none" style={{ ['--c' as string]: '#4C6EF5' }}>
              ×{c.mergedCount} merged
            </span>
          )}
          {dup && <span className="chip flex-none">already saved</span>}
          {c.canonical?.shortLink && (
            <span className="flex flex-none items-center gap-1 text-[11.5px] text-[#E8590C]">
              <AlertTriangle size={12} /> short link
            </span>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-3">
          {c.canonical && (
            <span className="flex items-center gap-1 truncate">
              <Link2 size={11} /> {hostOf(c.canonical.url)}
            </span>
          )}
          {c.addedAt && <span>· {shortDate(c.addedAt)}</span>}
        </div>
        {c.canonical && c.noteText && (
          <div className="mt-1 line-clamp-2 border-l-2 border-[#FAB005] pl-2 text-[12.5px] text-ink-2">
            {c.noteText}
          </div>
        )}
      </div>
    </label>
  );
}
