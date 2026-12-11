import { z } from 'zod';

// The app and the extension run under a strict Content-Security-Policy (no eval), so zod's
// compiled fast path is unavailable anyway; skip its probe, which would log a CSP violation.
z.config({ jitless: true });

/** What kind of thing an item is. Concept notes ("JEPA", "plenoptic camera") are `note`. */
export const ItemKind = z.enum(['paper', 'repo', 'video', 'page', 'note']);
export type ItemKind = z.infer<typeof ItemKind>;

/** Supporting material attached to an item. */
export const LinkType = z.enum([
  'code',
  'project',
  'video',
  'slides',
  'blog',
  'dataset',
  'pdf',
  'other',
]);
export type LinkType = z.infer<typeof LinkType>;

export const Status = z.enum(['inbox', 'queue', 'reading', 'read']);
export type Status = z.infer<typeof Status>;

export const ItemLink = z.object({
  type: LinkType,
  url: z.string(),
  label: z.string().optional(),
  stars: z.number().optional(),
});
export type ItemLink = z.infer<typeof ItemLink>;

export const ItemIds = z.object({
  arxiv: z.string().optional(),
  arxivVersion: z.number().optional(),
  doi: z.string().optional(),
  openalex: z.string().optional(),
  github: z.string().optional(),
  youtube: z.string().optional(),
});
export type ItemIds = z.infer<typeof ItemIds>;

export const Figure = z.object({
  src: z.string(),
  caption: z.string().optional(),
});
export type Figure = z.infer<typeof Figure>;

/** Everything stored in the frontmatter of `items/<id>/item.md`. */
export const ItemMeta = z.object({
  id: z.string(),
  kind: ItemKind,
  title: z.string(),
  authors: z.array(z.string()).default([]),
  year: z.number().int().optional(),
  venue: z.string().optional(),
  ids: ItemIds.default({}),
  url: z.string().optional(),
  pdf: z.string().optional(),
  abstract: z.string().optional(),
  description: z.string().optional(),
  thumbnail: z.string().optional(),
  figures: z.array(Figure).default([]),
  links: z.array(ItemLink).default([]),
  /** Taxonomy node ids. The first one is the primary ("home") placement. */
  placements: z.array(z.string()).default([]),
  /** Hints shown in triage (seed proposal / resolver hints). */
  suggestedPlacements: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  suggestedTags: z.array(z.string()).default([]),
  status: Status.default('inbox'),
  priority: z.enum(['must-read']).optional(),
  rating: z.number().min(0).max(5).optional(),
  /** Where I stopped: PDF page (of pages) or video time in seconds. */
  progress: z
    .object({ page: z.number(), pages: z.number().optional(), time: z.number().optional() })
    .optional(),
  addedAt: z.string(),
  /** Last time it was opened in the reader (drives "Reading now"). */
  openedAt: z.string().optional(),
  readAt: z.string().optional(),
  /** Spaced resurfacing: when this item was last reviewed and how many times. */
  reviewedAt: z.string().optional(),
  reviews: z.number().optional(),
  source: z.string().optional(),
  /** Original capture text, e.g. the Telegram message that came with the link. */
  sourceNote: z.string().optional(),
  /** Hint: a paper this repo/page/video probably belongs to (canonical item id). */
  paperHint: z.string().optional(),
  enrich: z.enum(['pending', 'done', 'failed']).optional(),
});
export type ItemMeta = z.infer<typeof ItemMeta>;
export type ItemMetaInput = z.input<typeof ItemMeta>;

/** A fully loaded item: frontmatter + body (my summary) + lazily loaded companions. */
export interface Item extends ItemMeta {
  /** Body of item.md — the summary, in my own words. */
  summary: string;
}

export const TaxNode: z.ZodType<TaxNodeT> = z.lazy(() =>
  z.object({
    id: z.string(),
    name: z.string(),
    color: z.string().optional(),
    description: z.string().optional(),
    overview: z.string().optional(),
    children: z.array(TaxNode).optional(),
  }),
);
export interface TaxNodeT {
  id: string;
  name: string;
  color?: string | undefined;
  description?: string | undefined;
  overview?: string | undefined;
  children?: TaxNodeT[] | undefined;
}

export const Taxonomy = z.object({
  areas: z.array(TaxNode).default([]),
});
export type Taxonomy = { areas: TaxNodeT[] };

export const TagGroup = z.enum(['model', 'method', '3d', 'sim', 'type', 'org', 'other']);
export type TagGroup = z.infer<typeof TagGroup>;

export const Tag = z.object({
  id: z.string(),
  label: z.string(),
  color: z.string(),
  group: TagGroup.default('other'),
  /** One line saying what the tag means (shown on hover). */
  description: z.string().optional(),
});
export type Tag = z.infer<typeof Tag>;

export const Tags = z.object({ tags: z.array(Tag).default([]) });

export const LibrarySettings = z.object({
  name: z.string().default('My readings'),
  version: z.number().default(1),
});
export type LibrarySettings = z.infer<typeof LibrarySettings>;

/** A reference extracted from a paper's bibliography (used for citation edges). */
export const Ref = z.object({
  arxiv: z.string().optional(),
  doi: z.string().optional(),
  openalex: z.string().optional(),
  title: z.string().optional(),
});
export type Ref = z.infer<typeof Ref>;

export const RefsFile = z.object({
  source: z.string().optional(),
  updatedAt: z.string().optional(),
  refs: z.array(Ref).default([]),
});
export type RefsFile = z.infer<typeof RefsFile>;

// ---------- annotations (M2) ----------

export const Rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
export type Rect = z.infer<typeof Rect>;

export const Highlight = z.object({
  id: z.string(),
  type: z.literal('highlight'),
  page: z.number(),
  rects: z.array(Rect),
  color: z.string(),
  quote: z.string(),
  prefix: z.string().optional(),
  suffix: z.string().optional(),
  createdAt: z.string(),
  orphaned: z.boolean().optional(),
});
export type Highlight = z.infer<typeof Highlight>;

export const Snip = z.object({
  id: z.string(),
  type: z.literal('snip'),
  page: z.number(),
  rect: Rect,
  asset: z.string(),
  caption: z.string().optional(),
  createdAt: z.string(),
});
export type Snip = z.infer<typeof Snip>;

export const Stroke = z.object({
  id: z.string(),
  type: z.literal('ink'),
  page: z.number(),
  color: z.string(),
  size: z.number(),
  /** Points in page fractions [x, y, pressure]. */
  points: z.array(z.tuple([z.number(), z.number(), z.number()])),
  createdAt: z.string(),
});
export type Stroke = z.infer<typeof Stroke>;

export const Annotation = z.discriminatedUnion('type', [Highlight, Snip, Stroke]);
export type Annotation = z.infer<typeof Annotation>;

export const AnnotationsFile = z.object({
  pdf: z
    .object({
      url: z.string().optional(),
      fingerprint: z.string().optional(),
      pages: z.number().optional(),
    })
    .optional(),
  annotations: z.array(Annotation).default([]),
});
export type AnnotationsFile = z.infer<typeof AnnotationsFile>;
