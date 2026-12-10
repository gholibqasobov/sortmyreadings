import type { Canonical } from './canonical';
import type { Resolved } from './resolve';
import type { Item, ItemMeta } from './schema';
import { ItemMeta as ItemMetaSchema } from './schema';
import { uid } from './ids';

/** Build a new library item from a canonical link + resolved metadata. */
export function itemFromResolved(
  c: Canonical,
  r: Resolved | undefined,
  extra: Partial<ItemMeta> & { summary?: string } = {},
): Item {
  const meta = r?.meta ?? {};
  const { summary, ...rest } = extra;
  const base = ItemMetaSchema.parse({
    id: c.id,
    kind: meta.kind ?? c.kind,
    title: meta.title ?? c.titleHint ?? c.url,
    addedAt: new Date().toISOString(),
    url: c.url,
    ...(c.pdf ? { pdf: c.pdf } : {}),
    ...meta,
    ids: { ...c.ids, ...(meta.ids ?? {}) },
    ...(r?.paperHint ? { paperHint: r.paperHint } : {}),
    ...rest,
  });
  return { ...base, summary: summary ?? '' };
}

/** A concept/text note becomes its own item ("JEPA", "plenoptic camera", ...). */
export function noteItem(
  text: string,
  extra: Partial<ItemMeta> = {},
): { item: Item; notes: string } {
  const trimmed = text.trim();
  const firstLine = trimmed.split('\n')[0]!.trim();
  const sentence = firstLine.split(/(?<=[.!?])\s/)[0]!;
  const title = (sentence.length > 90 ? sentence.slice(0, 87) + '…' : sentence).replace(
    /[.:]$/,
    '',
  );
  const base = ItemMetaSchema.parse({
    id: `note-${uid()}`,
    kind: 'note',
    title,
    addedAt: new Date().toISOString(),
    ...extra,
  });
  const rest = trimmed.length > title.length + 2 ? trimmed : '';
  return { item: { ...base, summary: rest }, notes: '' };
}
