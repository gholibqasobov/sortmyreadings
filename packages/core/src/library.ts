import {
  parseAnnotations,
  parseItem,
  parseRefs,
  parseSettings,
  parseTags,
  parseTaxonomy,
  serializeItem,
  serializeTags,
  serializeTaxonomy,
  serializeYaml,
} from './frontmatter';
import type { FileChange, FileEntry, ItemDir } from './remote';
import type {
  AnnotationsFile,
  Item,
  ItemLink,
  ItemMeta,
  LibrarySettings,
  LinkType,
  RefsFile,
  Tag,
  Taxonomy,
} from './schema';
import {
  addNode,
  deleteNode,
  mergeNodes,
  moveNode,
  rewritePlacements,
  updateNode,
} from './taxonomy';
import { normTitle } from './ids';

/** The repository as last fetched: the "base" that pending operations are applied on. */
export interface BaseFiles {
  headOid: string | null;
  root: Record<string, FileEntry>;
  items: Record<string, ItemDir>;
}

export const emptyBase = (): BaseFiles => ({ headOid: null, root: {}, items: {} });

/** Parsed, ready-to-render library. Maps are replaced (not mutated) on change. */
export interface LibraryData {
  settings: LibrarySettings;
  taxonomy: Taxonomy;
  tags: Tag[];
  items: Map<string, Item>;
  notes: Map<string, string>;
  annotations: Map<string, AnnotationsFile>;
  refs: Map<string, RefsFile>;
  /** Item id → asset file names ("assets/fig-x.webp"). */
  assets: Map<string, string[]>;
  /** Assets added locally and not yet committed: "items/<id>/assets/x" → base64. */
  localAssets: Map<string, string>;
}

// ------------------------------------------------------------------ operations

export type ItemPatch = Partial<Omit<ItemMeta, 'id'>> & { summary?: string };

export type Op = { opId: string; ts: string } & (
  | { t: 'item.add'; item: Item; notes?: string }
  | { t: 'item.patch'; id: string; set: ItemPatch; unset?: (keyof ItemMeta)[] }
  | { t: 'item.delete'; id: string }
  | { t: 'item.attach'; id: string; to: string; linkType: LinkType }
  | { t: 'notes.set'; id: string; text: string }
  | { t: 'ann.set'; id: string; data: AnnotationsFile }
  | { t: 'refs.set'; id: string; data: RefsFile }
  | { t: 'asset.add'; id: string; name: string; base64: string }
  | {
      t: 'tax.add';
      parentId: string | null;
      node: { id: string; name: string; color?: string; description?: string };
    }
  | {
      t: 'tax.update';
      id: string;
      set: { name?: string; color?: string; description?: string; overview?: string };
    }
  | { t: 'tax.delete'; id: string }
  | { t: 'tax.move'; id: string; parentId: string | null; index?: number }
  | { t: 'tax.merge'; fromId: string; intoId: string }
  | { t: 'tag.upsert'; tag: Tag }
  | { t: 'tag.delete'; id: string }
  | { t: 'settings.set'; set: Partial<LibrarySettings> }
);

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type OpInput = DistributiveOmit<Op, 'opId' | 'ts'>;

// ------------------------------------------------------------------ build from files

export function buildData(base: BaseFiles): LibraryData {
  const items = new Map<string, Item>();
  const notes = new Map<string, string>();
  const annotations = new Map<string, AnnotationsFile>();
  const refs = new Map<string, RefsFile>();
  const assets = new Map<string, string[]>();
  for (const [id, dir] of Object.entries(base.items)) {
    const itemFile = dir.files['item.md'];
    if (!itemFile?.text) continue;
    items.set(id, parseItem(itemFile.text, id));
    const n = dir.files['notes.md']?.text;
    if (n) notes.set(id, n);
    const a = dir.files['annotations.json']?.text;
    if (a) annotations.set(id, parseAnnotations(a));
    const r = parseRefs(dir.files['refs.json']?.text);
    if (r) refs.set(id, r);
    const files = Object.keys(dir.files).filter((f) => f.startsWith('assets/'));
    if (files.length) assets.set(id, files.sort());
  }
  return {
    settings: parseSettings(base.root['library.yaml']?.text),
    taxonomy: parseTaxonomy(base.root['taxonomy.yaml']?.text),
    tags: parseTags(base.root['tags.yaml']?.text),
    items,
    notes,
    annotations,
    refs,
    assets,
    localAssets: new Map(),
  };
}

export function cloneData(d: LibraryData): LibraryData {
  return {
    settings: d.settings,
    taxonomy: d.taxonomy,
    tags: d.tags,
    items: new Map(d.items),
    notes: new Map(d.notes),
    annotations: new Map(d.annotations),
    refs: new Map(d.refs),
    assets: new Map(d.assets),
    localAssets: new Map(d.localAssets),
  };
}

// ------------------------------------------------------------------ apply

function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

function mergeLinks(a: ItemLink[], b: ItemLink[]): ItemLink[] {
  const out = [...a];
  const key = (u: string) => u.replace(/\/+$/, '').toLowerCase();
  for (const l of b) {
    const ex = out.find((x) => key(x.url) === key(l.url));
    if (ex) Object.assign(ex, { ...l, ...ex, stars: l.stars ?? ex.stars });
    else out.push(l);
  }
  return out;
}

/** Merge an incoming copy of an item into an existing one (same canonical id). */
export function mergeItems(existing: Item, incoming: Item): Item {
  const out: Item = { ...existing };
  for (const [k, v] of Object.entries(incoming) as [keyof Item, unknown][]) {
    const cur = out[k];
    const empty = cur === undefined || cur === '' || (Array.isArray(cur) && cur.length === 0);
    if (empty && v !== undefined) (out as unknown as Record<string, unknown>)[k] = v;
  }
  out.placements = uniq([...existing.placements, ...incoming.placements]);
  out.tags = uniq([...existing.tags, ...incoming.tags]);
  out.links = mergeLinks(existing.links, incoming.links);
  if (incoming.priority) out.priority = incoming.priority;
  if (
    incoming.sourceNote &&
    existing.sourceNote &&
    !existing.sourceNote.includes(incoming.sourceNote)
  ) {
    out.sourceNote = `${existing.sourceNote}\n${incoming.sourceNote}`;
  }
  out.addedAt = existing.addedAt < incoming.addedAt ? existing.addedAt : incoming.addedAt;
  return out;
}

const P = {
  item: (id: string) => `items/${id}/item.md`,
  notes: (id: string) => `items/${id}/notes.md`,
  ann: (id: string) => `items/${id}/annotations.json`,
  refs: (id: string) => `items/${id}/refs.json`,
  asset: (id: string, name: string) => `items/${id}/${name}`,
  dir: (id: string) => `items/${id}`,
};

/** Apply one operation in place (on a cloned LibraryData). Returns the paths it touched. */
export function applyOp(d: LibraryData, op: Op): Set<string> {
  const dirty = new Set<string>();
  const touchItem = (id: string) => dirty.add(P.item(id));
  switch (op.t) {
    case 'item.add': {
      const ex = d.items.get(op.item.id);
      d.items.set(op.item.id, ex ? mergeItems(ex, op.item) : { ...op.item });
      touchItem(op.item.id);
      if (op.notes && !d.notes.get(op.item.id)) {
        d.notes.set(op.item.id, op.notes);
        dirty.add(P.notes(op.item.id));
      }
      break;
    }
    case 'item.patch': {
      const ex = d.items.get(op.id);
      if (!ex) break; // deleted elsewhere — drop silently
      const next: Item = { ...ex, ...(op.set as Partial<Item>) };
      for (const k of op.unset ?? []) delete (next as Partial<Item>)[k];
      d.items.set(op.id, next);
      touchItem(op.id);
      break;
    }
    case 'item.delete': {
      if (!d.items.has(op.id)) break;
      d.items.delete(op.id);
      d.notes.delete(op.id);
      d.annotations.delete(op.id);
      d.refs.delete(op.id);
      d.assets.delete(op.id);
      dirty.add(P.dir(op.id));
      break;
    }
    case 'item.attach': {
      const material = d.items.get(op.id);
      const paper = d.items.get(op.to);
      if (!material || !paper || op.id === op.to) break;
      const url = material.url ?? material.links[0]?.url;
      const stars = material.links.find((l) => l.type === 'code')?.stars;
      const link: ItemLink = {
        type: op.linkType,
        url: url ?? '',
        ...(stars !== undefined ? { stars } : {}),
      };
      const moreLinks = material.links.filter((l) => l.url !== url && l.type !== 'code');
      const merged: Item = {
        ...paper,
        links: url ? mergeLinks(paper.links, [link, ...moreLinks]) : paper.links,
        tags: uniq([...paper.tags, ...material.tags]),
        placements: paper.placements.length ? paper.placements : material.placements,
        ...(material.priority ? { priority: material.priority } : {}),
      };
      if (material.sourceNote) {
        merged.sourceNote = paper.sourceNote
          ? `${paper.sourceNote}\n${material.sourceNote}`
          : material.sourceNote;
      }
      d.items.set(op.to, merged);
      touchItem(op.to);
      const mNotes = d.notes.get(op.id);
      if (mNotes?.trim()) {
        d.notes.set(
          op.to,
          `${d.notes.get(op.to) ?? ''}\n\n## From ${material.title}\n\n${mNotes}`.trim() + '\n',
        );
        dirty.add(P.notes(op.to));
      }
      d.items.delete(op.id);
      d.notes.delete(op.id);
      d.annotations.delete(op.id);
      d.refs.delete(op.id);
      dirty.add(P.dir(op.id));
      break;
    }
    case 'notes.set':
      if (!d.items.has(op.id)) break;
      d.notes.set(op.id, op.text);
      dirty.add(P.notes(op.id));
      break;
    case 'ann.set':
      if (!d.items.has(op.id)) break;
      d.annotations.set(op.id, op.data);
      dirty.add(P.ann(op.id));
      break;
    case 'refs.set':
      if (!d.items.has(op.id)) break;
      d.refs.set(op.id, op.data);
      dirty.add(P.refs(op.id));
      break;
    case 'asset.add': {
      const path = P.asset(op.id, op.name);
      d.localAssets.set(path, op.base64);
      d.assets.set(op.id, uniq([...(d.assets.get(op.id) ?? []), op.name]).sort());
      dirty.add(path);
      break;
    }
    case 'tax.add':
      try {
        d.taxonomy = addNode(d.taxonomy, op.parentId, op.node).tax;
        dirty.add('taxonomy.yaml');
      } catch {
        /* parent gone or depth exceeded on replay — ignore */
      }
      break;
    case 'tax.update':
      d.taxonomy = updateNode(d.taxonomy, op.id, op.set);
      dirty.add('taxonomy.yaml');
      break;
    case 'tax.delete': {
      const res = deleteNode(d.taxonomy, op.id);
      d.taxonomy = res.tax;
      dirty.add('taxonomy.yaml');
      const rewrite = new Map<string, string | null>();
      for (const r of res.removed) rewrite.set(r, res.parentId);
      rewriteAll(d, rewrite, touchItem);
      break;
    }
    case 'tax.move':
      d.taxonomy = moveNode(d.taxonomy, op.id, op.parentId, op.index);
      dirty.add('taxonomy.yaml');
      break;
    case 'tax.merge': {
      const res = mergeNodes(d.taxonomy, op.fromId, op.intoId);
      d.taxonomy = res.tax;
      dirty.add('taxonomy.yaml');
      rewriteAll(d, res.rewrite, touchItem);
      break;
    }
    case 'tag.upsert': {
      const i = d.tags.findIndex((t) => t.id === op.tag.id);
      d.tags = i >= 0 ? d.tags.map((t, j) => (j === i ? op.tag : t)) : [...d.tags, op.tag];
      dirty.add('tags.yaml');
      break;
    }
    case 'tag.delete': {
      d.tags = d.tags.filter((t) => t.id !== op.id);
      dirty.add('tags.yaml');
      for (const [id, it] of d.items) {
        if (it.tags.includes(op.id)) {
          d.items.set(id, { ...it, tags: it.tags.filter((t) => t !== op.id) });
          touchItem(id);
        }
      }
      break;
    }
    case 'settings.set':
      d.settings = { ...d.settings, ...op.set };
      dirty.add('library.yaml');
      break;
  }
  return dirty;
}

function rewriteAll(
  d: LibraryData,
  rewrite: Map<string, string | null>,
  touch: (id: string) => void,
) {
  if (!rewrite.size) return;
  for (const [id, it] of d.items) {
    const hit =
      it.placements.some((p) => rewrite.has(p)) ||
      it.suggestedPlacements.some((p) => rewrite.has(p));
    if (!hit) continue;
    d.items.set(id, {
      ...it,
      placements: rewritePlacements(it.placements, rewrite),
      suggestedPlacements: rewritePlacements(it.suggestedPlacements, rewrite),
    });
    touch(id);
  }
}

// ------------------------------------------------------------------ to file changes

/** Turn the touched paths of `data` into concrete file changes against `base`. */
export function computeChanges(
  base: BaseFiles,
  data: LibraryData,
  dirty: Set<string>,
): FileChange[] {
  const changes: FileChange[] = [];
  const baseText = (path: string): string | undefined => {
    if (!path.includes('/')) return base.root[path]?.text;
    const m = path.match(/^items\/([^/]+)\/(.+)$/);
    return m ? base.items[m[1]!]?.files[m[2]!]?.text : undefined;
  };
  const baseHas = (path: string): boolean => {
    if (!path.includes('/')) return !!base.root[path];
    const m = path.match(/^items\/([^/]+)\/(.+)$/);
    return !!(m && base.items[m[1]!]?.files[m[2]!]);
  };
  const put = (path: string, text: string) => {
    if (baseText(path) === text) return;
    changes.push({ path, contents: text });
  };
  const del = (path: string) => {
    if (baseHas(path)) changes.push({ path, delete: true });
  };

  for (const path of [...dirty].sort()) {
    if (path === 'taxonomy.yaml') put(path, serializeTaxonomy(data.taxonomy));
    else if (path === 'tags.yaml') put(path, serializeTags(data.tags));
    else if (path === 'library.yaml') put(path, serializeYaml(data.settings));
    else {
      const dirMatch = path.match(/^items\/([^/]+)$/);
      if (dirMatch) {
        const id = dirMatch[1]!;
        if (!data.items.has(id))
          for (const f of Object.keys(base.items[id]?.files ?? {})) del(`items/${id}/${f}`);
        continue;
      }
      const m = path.match(/^items\/([^/]+)\/(.+)$/);
      if (!m) continue;
      const [, id, file] = m as unknown as [string, string, string];
      const item = data.items.get(id);
      if (!item) continue; // deleted later in the same batch
      if (file === 'item.md') put(path, serializeItem(item));
      else if (file === 'notes.md') {
        const n = data.notes.get(id) ?? '';
        if (n) put(path, n.endsWith('\n') ? n : n + '\n');
        else del(path);
      } else if (file === 'annotations.json')
        put(path, JSON.stringify(data.annotations.get(id) ?? { annotations: [] }, null, 1) + '\n');
      else if (file === 'refs.json')
        put(path, JSON.stringify(data.refs.get(id) ?? { refs: [] }, null, 1) + '\n');
      else if (file.startsWith('assets/')) {
        const b64 = data.localAssets.get(path);
        if (b64 && !baseHas(path)) changes.push({ path, contents: b64, encoding: 'base64' });
      }
    }
  }
  // Deleting a whole folder plus re-adding files in it is fine: additions win.
  return changes;
}

/** A readable commit message for a batch of operations. */
export function commitMessage(ops: Op[], data: LibraryData): string {
  const title = (id: string) => {
    const t = data.items.get(id)?.title ?? id;
    return t.length > 60 ? t.slice(0, 57) + '…' : t;
  };
  if (ops.length === 1) {
    const op = ops[0]!;
    switch (op.t) {
      case 'item.add':
        return `add: ${title(op.item.id)}`;
      case 'item.patch':
        return `edit: ${title(op.id)} (${Object.keys(op.set)
          .concat(op.unset ?? [])
          .join(', ')})`;
      case 'item.delete':
        return `delete: ${op.id}`;
      case 'item.attach':
        return `attach: ${op.id} → ${title(op.to)}`;
      case 'notes.set':
        return `notes: ${title(op.id)}`;
      case 'ann.set':
        return `annotate: ${title(op.id)}`;
      case 'refs.set':
        return `refs: ${title(op.id)}`;
      case 'asset.add':
        return `asset: ${title(op.id)} ${op.name}`;
      case 'tag.upsert':
        return `tag: ${op.tag.label}`;
      case 'tag.delete':
        return `untag: ${op.id}`;
      case 'settings.set':
        return 'settings';
      default:
        return `taxonomy: ${op.t.replace('tax.', '')}`;
    }
  }
  const counts = new Map<string, number>();
  for (const op of ops) counts.set(op.t, (counts.get(op.t) ?? 0) + 1);
  const label: Record<string, string> = {
    'item.add': 'add',
    'item.patch': 'edit',
    'item.delete': 'delete',
    'item.attach': 'attach',
    'notes.set': 'notes',
    'ann.set': 'annotate',
    'refs.set': 'refs',
    'asset.add': 'assets',
  };
  const parts = [...counts].map(
    ([t, n]) => `${label[t] ?? t.replace('tax.', 'taxonomy ').replace('tag.', 'tag ')} ×${n}`,
  );
  const firstItem = ops.find((o) => 'id' in o || o.t === 'item.add');
  const subject = firstItem
    ? firstItem.t === 'item.add'
      ? title(firstItem.item.id)
      : 'id' in firstItem
        ? title(firstItem.id)
        : ''
    : '';
  return `update: ${parts.join(', ')}${subject && counts.size === 1 && new Set(ops.map((o) => ('id' in o ? o.id : ''))).size === 1 ? ` — ${subject}` : ''}`;
}

// ------------------------------------------------------------------ queries

/** Find an existing item that is probably the same work (by id or by near-identical title). */
export function findDuplicate(data: LibraryData, id: string, title?: string): Item | undefined {
  const direct = data.items.get(id);
  if (direct) return direct;
  if (!title || title.length < 12) return undefined;
  const nt = normTitle(title);
  for (const it of data.items.values()) if (normTitle(it.title) === nt) return it;
  return undefined;
}
