/** Small, dependency-free helpers for ids, hashing and slugs (browser + node). */

/** FNV-1a 32-bit hash rendered in base36 — stable, fast, good enough for ids. */
export function hash36(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36).padStart(6, '0');
}

export function slugify(input: string, max = 48): string {
  const s = input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length <= max) return s || 'x';
  const cut = s.slice(0, max);
  const lastDash = cut.lastIndexOf('-');
  return (lastDash > max * 0.5 ? cut.slice(0, lastDash) : cut).replace(/-+$/g, '');
}

const CROCKFORD = '0123456789abcdefghjkmnpqrstvwxyz';

/** Time-sortable unique id (ULID-like, lowercase, 16 chars). */
export function uid(now = Date.now()): string {
  let t = now;
  let time = '';
  for (let i = 0; i < 9; i++) {
    time = CROCKFORD[t % 32] + time;
    t = Math.floor(t / 32);
  }
  let rand = '';
  const bytes = new Uint8Array(7);
  globalThis.crypto.getRandomValues(bytes);
  for (const b of bytes) rand += CROCKFORD[b % 32];
  return time + rand;
}

/** Short random id for annotations etc. */
export function shortId(len = 6): string {
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += CROCKFORD[b % 32];
  return s;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Normalize a title for fuzzy comparisons (dedupe, citation matching). */
export function normTitle(t: string): string {
  return t
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Token-set Jaccard similarity of two titles (0..1). */
export function titleSimilarity(a: string, b: string): number {
  const ta = new Set(
    normTitle(a)
      .split(' ')
      .filter((w) => w.length > 1),
  );
  const tb = new Set(
    normTitle(b)
      .split(' ')
      .filter((w) => w.length > 1),
  );
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const w of ta) if (tb.has(w)) inter++;
  return inter / (ta.size + tb.size - inter);
}

export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function utf8ToBase64(text: string): string {
  return toBase64(new TextEncoder().encode(text));
}

export function base64ToUtf8(b64: string): string {
  return new TextDecoder().decode(fromBase64(b64));
}
