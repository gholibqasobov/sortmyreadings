import { parse as yamlParse, stringify as yamlStringify } from 'yaml';
import {
  ItemMeta,
  type Item,
  LibrarySettings,
  RefsFile,
  AnnotationsFile,
  Tags,
  Taxonomy,
  type Tag,
  type TaxNodeT,
} from './schema';

const KEY_ORDER = Object.keys(ItemMeta.shape);

function isEmpty(v: unknown): boolean {
  if (v === undefined || v === null || v === '') return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') return Object.values(v as object).every(isEmpty);
  return false;
}

function prune(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (isEmpty(v)) continue;
    if (v && typeof v === 'object' && !Array.isArray(v))
      out[k] = prune(v as Record<string, unknown>);
    else out[k] = v;
  }
  return out;
}

const YAML_OPTS = { lineWidth: 0, defaultStringType: 'PLAIN', defaultKeyType: 'PLAIN' } as const;

/** Split a markdown document into its YAML frontmatter and body. */
export function splitFrontmatter(text: string): { data: unknown; body: string } {
  const normalized = text.replace(/\r\n/g, '\n');
  const m = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: normalized };
  return { data: yamlParse(m[1]!) ?? {}, body: m[2]!.replace(/^\n/, '') };
}

/** Serialize an item to the content of `items/<id>/item.md`. Stable key order. */
export function serializeItem(item: Item): string {
  const { summary, ...meta } = item;
  const ordered: Record<string, unknown> = {};
  for (const k of KEY_ORDER) {
    const v = (meta as Record<string, unknown>)[k];
    if (v !== undefined) ordered[k] = v;
  }
  const yaml = yamlStringify(prune(ordered), YAML_OPTS).trimEnd();
  const body = (summary ?? '').trim();
  return `---\n${yaml}\n---\n${body ? `\n${body}\n` : ''}`;
}

/** Parse `item.md`. Unknown/invalid fields are dropped rather than failing the load. */
export function parseItem(text: string, fallbackId?: string): Item {
  const { data, body } = splitFrontmatter(text);
  const raw = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  if (!raw.id && fallbackId) raw.id = fallbackId;
  if (!raw.title) raw.title = String(raw.id ?? fallbackId ?? 'Untitled');
  if (!raw.kind) raw.kind = 'page';
  if (!raw.addedAt) raw.addedAt = new Date(0).toISOString();
  const res = ItemMeta.safeParse(raw);
  if (res.success) return { ...res.data, summary: body.trim() };
  // Salvage: drop the offending fields one by one.
  const salvaged: Record<string, unknown> = { ...raw };
  for (const issue of res.error.issues) {
    const key = issue.path[0];
    if (typeof key === 'string' && !['id', 'kind', 'title', 'addedAt'].includes(key))
      delete salvaged[key];
  }
  const again = ItemMeta.safeParse(salvaged);
  if (again.success) return { ...again.data, summary: body.trim() };
  return {
    ...ItemMeta.parse({
      id: String(raw.id ?? fallbackId),
      kind: 'page',
      title: String(raw.title),
      addedAt: new Date(0).toISOString(),
    }),
    summary: body.trim(),
  };
}

export function serializeYaml(data: unknown): string {
  return yamlStringify(data, YAML_OPTS);
}

export function parseTaxonomy(text: string | undefined): { areas: TaxNodeT[] } {
  if (!text) return { areas: [] };
  const res = Taxonomy.safeParse(yamlParse(text) ?? {});
  return res.success ? (res.data as { areas: TaxNodeT[] }) : { areas: [] };
}

export function serializeTaxonomy(tax: { areas: TaxNodeT[] }): string {
  const clean = (n: TaxNodeT): Record<string, unknown> =>
    prune({
      id: n.id,
      name: n.name,
      color: n.color,
      description: n.description,
      overview: n.overview,
      children: n.children?.map(clean),
    });
  return (
    '# Areas › Categories › Sub-categories. Ids are stable; names can change freely.\n' +
    yamlStringify({ areas: tax.areas.map(clean) }, YAML_OPTS)
  );
}

export function parseTags(text: string | undefined): Tag[] {
  if (!text) return [];
  const res = Tags.safeParse(yamlParse(text) ?? {});
  return res.success ? res.data.tags : [];
}

export function serializeTags(tags: Tag[]): string {
  return (
    '# Cross-cutting tags: specific approaches and what a work offers. Keep this list short.\n' +
    yamlStringify({ tags: tags.map((t) => prune({ ...t })) }, YAML_OPTS)
  );
}

export function parseSettings(text: string | undefined) {
  const res = LibrarySettings.safeParse(text ? (yamlParse(text) ?? {}) : {});
  return res.success ? res.data : LibrarySettings.parse({});
}

export function parseRefs(text: string | undefined) {
  if (!text) return undefined;
  try {
    const res = RefsFile.safeParse(JSON.parse(text));
    return res.success ? res.data : undefined;
  } catch {
    return undefined;
  }
}

export function parseAnnotations(text: string | undefined) {
  if (!text) return AnnotationsFile.parse({});
  try {
    const res = AnnotationsFile.safeParse(JSON.parse(text));
    return res.success ? res.data : AnnotationsFile.parse({});
  } catch {
    return AnnotationsFile.parse({});
  }
}
