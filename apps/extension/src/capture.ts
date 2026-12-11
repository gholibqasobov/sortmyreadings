import {
  canonicalize,
  readPageMeta,
  type LibraryData,
  type PageMeta,
  type ResolveOptions,
} from '@smr/core';

/**
 * Every key under which a page counts as "already saved": the item's own id, its URL and PDF,
 * and the materials attached to it (so a paper's repo or project page shows ✓ too).
 */
export function savedKeys(data: LibraryData): string[] {
  const keys = new Set<string>();
  const add = (u: string | undefined) => {
    const k = keyForUrl(u);
    if (k) keys.add(k);
  };
  for (const it of data.items.values()) {
    keys.add(it.id);
    add(it.url);
    add(it.pdf);
    for (const l of it.links) add(l.url);
  }
  return [...keys].sort();
}

/** The library key a URL maps to, or null for pages that can't be saved (chrome://, about:, …). */
export function keyForUrl(url: string | undefined): string | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    return canonicalize(url).id;
  } catch {
    return null;
  }
}

/** The bits of a page the extension reads: its <title>, <meta> tags and arXiv links. */
export interface PageSnapshot {
  url: string;
  html: string;
}

/**
 * Runs inside the page (scripting.executeScript), so it must not use anything from outside its
 * own body. Reads only the title, <meta> tags and arXiv links — never the page's text.
 */
export function snapshotPage(): PageSnapshot {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const metas = Array.from(document.querySelectorAll('meta'))
    .slice(0, 400)
    .map((m) => m.outerHTML)
    .join('');
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="arxiv.org/"]'))
    .slice(0, 30)
    .map((a) => `<a href="${esc(a.href)}"></a>`)
    .join('');
  return {
    url: location.href,
    html: `<html><head><title>${esc(document.title)}</title>${metas}</head><body>${links}</body></html>`,
  };
}

/**
 * What to put in the Add form for an open page, and what the page says about itself.
 * Publisher pages that name their arXiv id or DOI are saved as that paper; any other page is
 * saved as itself, with its own title and description filling what the app can't fetch.
 */
export function planCapture(
  url: string,
  page?: PageSnapshot | null,
  opts: ResolveOptions = {},
): { text: string; hints?: PageMeta } {
  if (!/^https?:\/\//i.test(url)) return { text: '' };
  const c = canonicalize(url);
  if (c.ids.arxiv || c.ids.doi || c.ids.github || c.ids.youtube) return { text: url };
  if (!page) return { text: url };
  let pm: PageMeta;
  try {
    pm = readPageMeta(page.html, page.url, opts);
  } catch {
    return { text: url };
  }
  if (pm.arxiv) return { text: pm.arxiv };
  if (pm.doi) {
    const { title, authors } = pm.meta;
    return {
      text: `https://doi.org/${pm.doi}`,
      hints: { meta: { ...(title ? { title } : {}), ...(authors ? { authors } : {}) } },
    };
  }
  return { text: url, hints: pm };
}
