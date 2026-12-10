/**
 * Bright accent palette. The UI itself stays neutral; these hues are reserved for
 * areas, tags, highlights and the graph so that color always *means* something.
 */
export const PALETTE = {
  coral: '#FF6B5B',
  orange: '#FF922B',
  amber: '#FAB005',
  lime: '#82C91E',
  green: '#40C057',
  teal: '#12B886',
  cyan: '#15AABF',
  sky: '#339AF0',
  indigo: '#5C7CFA',
  violet: '#845EF7',
  grape: '#CC5DE8',
  pink: '#F06595',
} as const;

export type PaletteKey = keyof typeof PALETTE;
export const PALETTE_KEYS = Object.keys(PALETTE) as PaletteKey[];

/** Highlight colors for the reader (subset, chosen to stay readable over text). */
export const HIGHLIGHT_COLORS: PaletteKey[] = ['amber', 'green', 'sky', 'pink', 'violet'];

export function colorHex(key: string | undefined, fallback = '#8A8F98'): string {
  if (!key) return fallback;
  if (key.startsWith('#')) return key;
  return (PALETTE as Record<string, string>)[key] ?? fallback;
}

/** Pick the next palette color not yet used (cycles when exhausted). */
export function nextColor(used: Iterable<string | undefined>): PaletteKey {
  const counts = new Map<string, number>();
  for (const u of used) if (u) counts.set(u, (counts.get(u) ?? 0) + 1);
  let best: PaletteKey = PALETTE_KEYS[0]!;
  let bestCount = Infinity;
  for (const k of PALETTE_KEYS) {
    const c = counts.get(k) ?? 0;
    if (c < bestCount) {
      best = k;
      bestCount = c;
    }
  }
  return best;
}
