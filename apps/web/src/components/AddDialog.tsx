import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Link2,
  ListPlus,
  MapPin,
  Paperclip,
  Plus,
  Sparkle,
  Tag as TagIcon,
} from 'lucide-react';
import {
  canonicalize,
  extractBareArxiv,
  extractUrls,
  fromArxiv,
  itemFromResolved,
  noteItem,
  resolveCanonical,
  suggestPlacementsForText,
  suggestTagsForText,
  type Canonical,
  type Item,
  type LinkType,
  type Resolved,
} from '@smr/core';
import { useStore } from '../lib/store';
import { useSearchIndex, useTagMap, useTaxIndex, areaHex } from '../lib/hooks';
import { loadToken } from '../lib/config';
import { go } from '../lib/router';
import { metaLine } from '../lib/format';
import { Button, Kbd, Modal, Spinner, cx } from './ui';
import { Cover, KindIcon, MustReadStar, PlaceChip, TagChip } from './bits';
import { PlaceList, PlacePicker, TagPicker } from './Pickers';
import { Command } from 'cmdk';
import { Popover } from 'radix-ui';

type Mode =
  | { kind: 'empty' }
  | { kind: 'multi'; urls: string[] }
  | { kind: 'note'; text: string }
  | { kind: 'link'; c: Canonical; raw: string };

function classify(text: string): Mode {
  const t = text.trim();
  if (!t) return { kind: 'empty' };
  const urls = extractUrls(t);
  if (urls.length > 1) return { kind: 'multi', urls };
  if (urls.length === 1) return { kind: 'link', c: canonicalize(urls[0]!), raw: urls[0]! };
  const bare = extractBareArxiv(t);
  if (bare) return { kind: 'link', c: fromArxiv(bare), raw: bare };
  return { kind: 'note', text: t };
}

const MATERIAL_TYPE: Record<string, LinkType> = {
  repo: 'code',
  video: 'video',
  page: 'project',
  paper: 'other',
  note: 'other',
};

export function AddDialog() {
  const { open, text: initial } = useStore((s) => s.add);
  const close = useStore((s) => s.closeAdd);
  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && close()}
      title="Add to library"
      hideTitle
      width="max-w-[680px]"
    >
      {open && <AddFlow initial={initial} onDone={close} />}
    </Modal>
  );
}

function AddFlow({ initial, onDone }: { initial: string; onDone: () => void }) {
  const data = useStore((s) => s.data);
  const dispatch = useStore((s) => s.dispatch);
  const toast = useStore((s) => s.toast);
  const usePlace = useStore((s) => s.usePlace);
  const prefs = useStore((s) => s.prefs);
  const conn = useStore((s) => s.connection);
  const idx = useTaxIndex();
  const tagMap = useTagMap();
  const ms = useSearchIndex();

  const [text, setText] = useState(initial);
  const mode = useMemo(() => classify(text), [text]);
  const [resolved, setResolved] = useState<Resolved | null>(null);
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState('');
  const [placements, setPlacements] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [mustRead, setMustRead] = useState(false);
  const [note, setNote] = useState('');
  const [usePaperInstead, setUsePaperInstead] = useState(false);
  const [extraLinks, setExtraLinks] = useState<{ type: LinkType; url: string }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  // When the link is the project page / repo of an arXiv paper, offer to add the paper instead.
  const linkCanonical = mode.kind === 'link' ? mode.c : null;
  const hint = resolved?.paperHint;
  const hintInLibrary = hint ? data.items.get(hint) : undefined;
  const effective: Canonical | null =
    linkCanonical && usePaperInstead && hint
      ? fromArxiv(hint.replace(/^arxiv-/, ''))
      : linkCanonical;
  const duplicate = effective ? data.items.get(effective.id) : undefined;

  useEffect(() => {
    setResolved(null);
    setUsePaperInstead(false);
    setTitle('');
    setLoading(false);
    if (mode.kind !== 'link' || data.items.has(mode.c.id)) return;
    const ctl = new AbortController();
    const c = mode.c;
    setLoading(true);
    // Small delay so typing a URL by hand doesn't fire a request per keystroke (paste is instant enough).
    const timer = setTimeout(
      () => {
        const token = conn?.mode === 'github' ? loadToken() : null;
        resolveCanonical(c, {
          signal: ctl.signal,
          ...(prefs.openAlexKey ? { openAlexKey: prefs.openAlexKey } : {}),
          ...(token ? { githubToken: token } : {}),
        })
          .then((r) => {
            if (ctl.signal.aborted) return;
            setResolved(r);
            setTitle(r.meta.title ?? '');
          })
          .catch(() => {})
          .finally(() => !ctl.signal.aborted && setLoading(false));
      },
      text === initial ? 0 : 350,
    );
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode.kind === 'link' ? mode.c.id : mode.kind]);

  // Switching to "add the paper instead" resolves the paper.
  useEffect(() => {
    if (!usePaperInstead || !hint || !linkCanonical) return;
    if (data.items.has(hint)) return;
    const c = fromArxiv(hint.replace(/^arxiv-/, ''));
    setLoading(true);
    const pageLink = { type: MATERIAL_TYPE[linkCanonical.kind] ?? 'other', url: linkCanonical.url };
    resolveCanonical(c, prefs.openAlexKey ? { openAlexKey: prefs.openAlexKey } : {})
      .then((r) => {
        setResolved({ ...r, paperHint: hint });
        setTitle(r.meta.title ?? '');
        setExtraLinks([pageLink]);
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usePaperInstead]);

  const suggestText = [
    title,
    resolved?.meta.abstract ?? resolved?.meta.description ?? '',
    mode.kind === 'note' ? mode.text : '',
  ].join(' ');
  const suggestions = useMemo(
    () => suggestPlacementsForText(data, suggestText, ms),
    [data, ms, suggestText],
  );
  const tagSuggestions = useMemo(
    () => suggestTagsForText(data, suggestText, ms, undefined, tags),
    [data, ms, suggestText, tags],
  );

  const canSave = mode.kind === 'note' || (mode.kind === 'link' && !duplicate && !loading);

  function save() {
    if (!canSave) return;
    const status = placements.length ? 'queue' : 'inbox';
    const common = {
      placements,
      tags,
      status,
      source: 'web',
      ...(mustRead ? { priority: 'must-read' as const } : {}),
    } as const;
    let item: Item;
    let notes: string | undefined;
    if (mode.kind === 'note') {
      const n = noteItem(mode.text, common);
      item = { ...n.item, ...(title.trim() ? { title: title.trim() } : {}) };
      notes = note.trim() || undefined;
    } else if (mode.kind === 'link' && effective) {
      item = itemFromResolved(effective, resolved ?? undefined, {
        ...common,
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(resolved && !resolved.sources.length ? { enrich: 'pending' as const } : {}),
        ...(!resolved ? { enrich: 'pending' as const } : {}),
      });
      if (extraLinks.length)
        item.links = [
          ...item.links,
          ...extraLinks.filter((l) => !item.links.some((x) => x.url === l.url)),
        ];
      if (usePaperInstead) delete item.paperHint;
      notes = note.trim() || undefined;
    } else return;
    const ops: Parameters<typeof dispatch>[0] = [
      { t: 'item.add', item, ...(notes ? { notes } : {}) },
    ];
    if (resolved?.refs?.length)
      ops.push({
        t: 'refs.set',
        id: item.id,
        data: {
          source: resolved.refsSource,
          updatedAt: new Date().toISOString(),
          refs: resolved.refs,
        },
      });
    dispatch(ops);
    placements.forEach(usePlace);
    toast({
      text: placements.length
        ? `Saved to ${idx.get(placements[0]!)?.node.name ?? 'library'}`
        : 'Saved to Inbox',
      tone: 'success',
      action: { label: 'Open', run: () => go({ name: 'item', id: item.id }) },
    });
    onDone();
  }

  function attachTo(paperId: string) {
    if (!linkCanonical) return;
    const paper = data.items.get(paperId);
    if (!paper) return;
    const type = MATERIAL_TYPE[linkCanonical.kind] ?? 'other';
    const stars = resolved?.meta.links?.find((l) => l.type === 'code')?.stars;
    if (paper.links.some((l) => l.url.toLowerCase() === linkCanonical.url.toLowerCase())) {
      toast({ text: 'Already attached to that paper' });
    } else {
      dispatch({
        t: 'item.patch',
        id: paperId,
        set: {
          links: [
            ...paper.links,
            { type, url: linkCanonical.url, ...(stars !== undefined ? { stars } : {}) },
          ],
        },
      });
      toast({
        text: `Attached to “${paper.title}”`,
        tone: 'success',
        action: { label: 'Open', run: () => go({ name: 'item', id: paperId }) },
      });
    }
    onDone();
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const inTextArea = (e.target as HTMLElement).tagName === 'TEXTAREA';
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !inTextArea) && !e.shiftKey) {
      if ((e.target as HTMLElement).closest('[cmdk-root]')) return;
      e.preventDefault();
      save();
    }
  };

  const previewItem: Item | null =
    mode.kind === 'link' && effective && !duplicate
      ? itemFromResolved(effective, resolved ?? undefined, {
          title: title || resolved?.meta.title || effective.titleHint || effective.url,
          placements,
        })
      : null;

  return (
    <div className="flex min-h-0 flex-col" onKeyDown={onKeyDown}>
      {/* input */}
      <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
        <Link2 size={17} className="flex-none text-ink-3" />
        <input
          ref={inputRef}
          autoFocus={!initial}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste a link (arXiv, GitHub, YouTube, any page), an arXiv id, or write a note…"
          className="h-8 flex-1 bg-transparent text-[14.5px] outline-none placeholder:text-ink-3"
        />
        {loading && <Spinner />}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {mode.kind === 'empty' && (
          <div className="px-5 py-8 text-[13.5px] leading-relaxed text-ink-2">
            <p className="mb-3 font-medium text-ink">
              Anything you’d have sent to Saved Messages goes here.
            </p>
            <ul className="space-y-1.5 text-ink-2">
              <li>
                • arXiv in any form — abs, pdf, html, v2, or just{' '}
                <code className="rounded bg-surface-2 px-1">2406.09414</code>
              </li>
              <li>• GitHub repos, YouTube videos, project pages, blogs, docs</li>
              <li>• A plain thought like “plenoptic camera” becomes a concept note</li>
              <li>• Many links at once? Paste them all — they’ll go to the Inbox for sorting</li>
            </ul>
          </div>
        )}

        {mode.kind === 'multi' && (
          <div className="px-5 py-6">
            <p className="text-[14px] font-medium">Found {mode.urls.length} links.</p>
            <p className="mt-1 text-[13px] text-ink-2">
              Import them all into the Inbox — duplicates are merged and details are fetched in the
              background.
            </p>
            <Button
              variant="primary"
              className="mt-4"
              onClick={() => {
                sessionStorage.setItem('smr.importDraft', text);
                onDone();
                go({ name: 'import' });
              }}
            >
              <ListPlus size={15} /> Review &amp; import {mode.urls.length} links
            </Button>
          </div>
        )}

        {duplicate && <DuplicatePanel item={duplicate} onDone={onDone} />}

        {(previewItem || mode.kind === 'note') && (
          <div className="px-5 pt-4 pb-2">
            {previewItem && (
              <div className="flex gap-4">
                <Cover
                  item={previewItem}
                  hue={areaHex(previewItem, idx)}
                  className="h-[92px] w-[148px] flex-none"
                />
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center gap-1.5 text-[11.5px] font-medium tracking-wide text-ink-3 uppercase">
                    <KindIcon kind={previewItem.kind} size={12} />
                    {previewItem.kind}
                    {resolved?.sources.length ? (
                      <span className="font-normal normal-case">
                        · via {resolved.sources.join(', ')}
                      </span>
                    ) : null}
                  </div>
                  {loading && !resolved ? (
                    <>
                      <div className="skeleton mb-2 h-5 w-4/5 rounded" />
                      <div className="skeleton h-3.5 w-1/2 rounded" />
                    </>
                  ) : (
                    <>
                      <input
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Title"
                        className="w-full rounded-md bg-transparent font-serif text-[18px] leading-snug font-semibold outline-none hover:bg-surface-2 focus:bg-surface-2"
                      />
                      <p className="mt-0.5 truncate text-[12.5px] text-ink-3">
                        {metaLine(previewItem)}
                      </p>
                    </>
                  )}
                </div>
              </div>
            )}

            {mode.kind === 'note' && (
              <div className="rounded-xl bg-surface-2 p-4">
                <div className="mb-1 flex items-center gap-1.5 text-[11.5px] font-medium tracking-wide text-ink-3 uppercase">
                  <KindIcon kind="note" size={12} /> Concept note
                </div>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={noteItem(mode.text).item.title}
                  className="w-full bg-transparent font-serif text-[17px] font-semibold outline-none placeholder:text-ink"
                />
              </div>
            )}

            {/* paper hint */}
            {hint && !usePaperInstead && linkCanonical && linkCanonical.kind !== 'paper' && (
              <div className="mt-3 flex items-center gap-3 rounded-lg bg-surface-2 px-3 py-2.5 text-[13px]">
                <Sparkle size={15} className="flex-none text-[#845EF7]" />
                {hintInLibrary ? (
                  <>
                    <span className="min-w-0 flex-1">
                      This looks like the{' '}
                      {linkCanonical.kind === 'repo'
                        ? 'code'
                        : linkCanonical.kind === 'video'
                          ? 'video'
                          : 'project page'}{' '}
                      of <b className="font-semibold">{hintInLibrary.title}</b>, already in your
                      library.
                    </span>
                    <Button size="sm" variant="primary" onClick={() => attachTo(hintInLibrary.id)}>
                      <Paperclip size={13} /> Attach
                    </Button>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1">
                      This {linkCanonical.kind === 'repo' ? 'repo' : 'page'} belongs to arXiv{' '}
                      <b>{hint.replace('arxiv-', '')}</b>.
                    </span>
                    <Button size="sm" onClick={() => setUsePaperInstead(true)}>
                      Add the paper with this attached <ArrowRight size={13} />
                    </Button>
                  </>
                )}
              </div>
            )}
            {usePaperInstead && extraLinks.length > 0 && (
              <div className="mt-3 flex items-center gap-2 text-[12.5px] text-ink-2">
                <Paperclip size={13} /> with {extraLinks[0]!.url} attached as {extraLinks[0]!.type}
              </div>
            )}

            {resolved?.meta.abstract && (
              <p className="mt-3 line-clamp-3 text-[13px] leading-relaxed text-ink-2">
                {resolved.meta.abstract}
              </p>
            )}
          </div>
        )}

        {canSave && (
          <div className="space-y-3 px-5 pt-2 pb-4">
            {/* placement */}
            <div className="flex flex-wrap items-center gap-1.5">
              <MapPin size={14} className="mr-1 text-ink-3" />
              {placements.map((p, i) => (
                <PlaceChip
                  key={p}
                  id={p}
                  idx={idx}
                  primary={i === 0}
                  onRemove={() => setPlacements(placements.filter((x) => x !== p))}
                />
              ))}
              {suggestions
                .filter((s) => !placements.includes(s))
                .map((s) => (
                  <button
                    key={s}
                    onClick={() => setPlacements([...placements, s])}
                    className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[12px] text-ink-3 ring-1 ring-line ring-inset hover:bg-surface-2 hover:text-ink"
                  >
                    <Plus size={11} /> {idx.get(s)?.node.name}
                  </button>
                ))}
              <PlacePicker
                selected={placements}
                suggestions={suggestions}
                onPick={(id) =>
                  setPlacements(placements.includes(id) ? placements : [...placements, id])
                }
                trigger={
                  <button className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
                    {placements.length ? 'Add another place' : 'Choose a place…'}
                  </button>
                }
              />
              {!placements.length && (
                <span className="text-[12px] text-ink-3">— or leave it for Inbox triage</span>
              )}
            </div>
            {/* tags */}
            <div className="flex flex-wrap items-center gap-1.5">
              <TagIcon size={14} className="mr-1 text-ink-3" />
              {tags.map((t) => {
                const tag = tagMap.get(t);
                return tag ? (
                  <TagChip
                    key={t}
                    tag={tag}
                    onRemove={() => setTags(tags.filter((x) => x !== t))}
                  />
                ) : null;
              })}
              {tagSuggestions.map((t) => {
                const tag = tagMap.get(t);
                return tag ? (
                  <TagChip key={t} tag={tag} dim onClick={() => setTags([...tags, t])} />
                ) : null;
              })}
              <TagPicker
                selected={tags}
                suggestions={tagSuggestions}
                onToggle={(id) =>
                  setTags(tags.includes(id) ? tags.filter((x) => x !== id) : [...tags, id])
                }
                trigger={
                  <button className="inline-flex h-6 items-center rounded-md px-2 text-[12px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
                    Tags…
                  </button>
                }
              />
            </div>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="A quick note — why you saved it, what to check (optional)"
              className="w-full resize-none rounded-lg bg-surface-2 px-3 py-2 text-[13px] outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-line-strong"
            />
          </div>
        )}
      </div>

      {canSave && (
        <div className="flex items-center gap-2 border-t border-line bg-surface-2/60 px-4 py-2.5">
          <MustReadStar on={mustRead} onToggle={() => setMustRead(!mustRead)} />
          <span className="text-[12px] text-ink-3">{mustRead ? 'Must read' : ''}</span>
          {mode.kind === 'link' &&
            linkCanonical &&
            linkCanonical.kind !== 'paper' &&
            !usePaperInstead && <AttachToPaper onPick={attachTo} />}
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-[11.5px] text-ink-3 sm:inline">
              <Kbd>Enter</Kbd> save
            </span>
            <Button variant="primary" onClick={save} disabled={!canSave}>
              <Check size={15} /> Save
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function DuplicatePanel({ item, onDone }: { item: Item; onDone: () => void }) {
  const idx = useTaxIndex();
  const dispatch = useStore((s) => s.dispatch);
  const toast = useStore((s) => s.toast);
  return (
    <div className="px-5 py-4">
      <div className="mb-3 flex items-center gap-2 text-[13px] font-medium text-ink">
        <Check size={15} className="text-[#40C057]" /> Already in your library
      </div>
      <div className="flex gap-4 rounded-xl bg-surface-2 p-3">
        <Cover item={item} hue={areaHex(item, idx)} className="h-[72px] w-[116px] flex-none" />
        <div className="min-w-0 flex-1">
          <div className="font-serif text-[16px] leading-snug font-semibold">{item.title}</div>
          <div className="mt-0.5 truncate text-[12px] text-ink-3">{metaLine(item)}</div>
          <div className="mt-2 flex flex-wrap gap-1">
            {item.placements.length ? (
              item.placements.map((p, i) => (
                <PlaceChip key={p} id={p} idx={idx} primary={i === 0} />
              ))
            ) : (
              <span className="text-[12px] text-ink-3">In the Inbox</span>
            )}
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="primary"
          onClick={() => {
            onDone();
            go({ name: 'item', id: item.id });
          }}
        >
          Open it
        </Button>
        <PlacePicker
          selected={item.placements}
          onPick={(id) => {
            if (!item.placements.includes(id))
              dispatch({
                t: 'item.patch',
                id: item.id,
                set: {
                  placements: [...item.placements, id],
                  ...(item.status === 'inbox' ? { status: 'queue' } : {}),
                },
              });
            toast({ text: `Also placed in ${idx.get(id)?.node.name ?? id}`, tone: 'success' });
            onDone();
          }}
          trigger={<Button>Add another place…</Button>}
        />
        {item.priority !== 'must-read' && (
          <Button
            onClick={() => {
              dispatch({ t: 'item.patch', id: item.id, set: { priority: 'must-read' } });
              toast({ text: 'Marked as must read', tone: 'success' });
              onDone();
            }}
          >
            Mark must read
          </Button>
        )}
      </div>
    </div>
  );
}

function AttachToPaper({ onPick }: { onPick: (id: string) => void }) {
  const items = useStore((s) => s.data.items);
  const papers = useMemo(() => [...items.values()].filter((i) => i.kind === 'paper'), [items]);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button className="ml-2 inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-ink-2 hover:bg-surface-3 hover:text-ink">
          <Paperclip size={13} /> Attach to a paper…
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={6}
          className="z-[70] w-[380px] animate-pop-in overflow-hidden rounded-xl bg-surface shadow-pop ring-1 ring-line"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Command loop>
            <Command.Input
              autoFocus
              placeholder="Which paper is this material for?"
              className="h-10 w-full border-b border-line bg-transparent px-3 text-[13.5px] outline-none placeholder:text-ink-3"
            />
            <Command.List className="max-h-72 overflow-y-auto p-1.5">
              <Command.Empty className="px-2 py-3 text-[12.5px] text-ink-3">
                No paper found.
              </Command.Empty>
              {papers.map((p) => (
                <Command.Item
                  key={p.id}
                  value={`${p.title} ${p.authors.join(' ')} ${p.ids.arxiv ?? ''}`}
                  onSelect={() => onPick(p.id)}
                  className={cx(
                    'cursor-pointer rounded-md px-2 py-1.5 text-[13px] text-ink-2 data-[selected=true]:bg-surface-2 data-[selected=true]:text-ink',
                  )}
                >
                  <div className="truncate font-medium">{p.title}</div>
                  <div className="truncate text-[11.5px] text-ink-3">{metaLine(p)}</div>
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export { PlaceList };
