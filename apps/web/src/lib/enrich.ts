import { useEffect } from 'react';
import { canonicalize, resolveCanonical, type ItemPatch, type Item } from '@smr/core';
import { useStore } from './store';
import { loadToken } from './config';

const attempted = new Set<string>();
let running = false;

/** Only fill what is missing — never overwrite what the user wrote or chose. */
export function missingOnly(it: Item, meta: Partial<Item>): ItemPatch {
  const patch: ItemPatch = {};
  for (const [k, v] of Object.entries(meta) as [keyof Item, unknown][]) {
    if (
      k === 'id' ||
      k === 'kind' ||
      k === 'status' ||
      k === 'placements' ||
      k === 'tags' ||
      k === 'addedAt'
    )
      continue;
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    const cur = it[k];
    const empty = cur === undefined || cur === '' || (Array.isArray(cur) && !cur.length);
    const titleIsPlaceholder =
      k === 'title' &&
      (it.title === it.url || /^(arXiv \d|https?:\/\/)/.test(it.title) || it.title === it.id);
    if (k === 'ids' && typeof v === 'object') {
      (patch as Record<string, unknown>).ids = { ...(v as object), ...it.ids };
      continue;
    }
    if (k === 'links' && Array.isArray(v)) {
      const have = new Set(it.links.map((l) => l.url.toLowerCase()));
      const extra = (v as Item['links']).filter((l) => !have.has(l.url.toLowerCase()));
      if (extra.length) patch.links = [...it.links, ...extra];
      continue;
    }
    if (empty || titleIsPlaceholder) (patch as Record<string, unknown>)[k] = v;
  }
  return patch;
}

/** Resolve one item now (used by triage and the item page "refresh details" button). */
export async function enrichItem(it: Item, force = false): Promise<boolean> {
  const st = useStore.getState();
  const c = canonicalize(it.url ?? it.ids.arxiv ?? it.id);
  if (c.id !== it.id && !force) return false;
  const r = await resolveCanonical(c, {
    ...(st.prefs.openAlexKey ? { openAlexKey: st.prefs.openAlexKey } : {}),
    ...(st.connection?.mode === 'github' && loadToken() ? { githubToken: loadToken()! } : {}),
  });
  const fresh = useStore.getState().data.items.get(it.id);
  if (!fresh) return false;
  const patch = missingOnly(fresh, r.meta as Partial<Item>);
  const gotSomething = r.sources.length > 0;
  patch.enrich = gotSomething && !r.meta.enrich ? 'done' : 'failed';
  if (r.paperHint && !fresh.paperHint) patch.paperHint = r.paperHint;
  const ops: Parameters<typeof st.dispatch>[0] = [{ t: 'item.patch', id: it.id, set: patch }];
  if (r.refs?.length && !useStore.getState().data.refs.get(it.id)) {
    ops.push({
      t: 'refs.set',
      id: it.id,
      data: { source: r.refsSource, updatedAt: new Date().toISOString(), refs: r.refs },
    });
  }
  st.dispatch(ops);
  return gotSomething;
}

/** Resolve an item right away (e.g. it is on screen in triage), once per session. */
export function enrichNow(it: Item) {
  if (it.enrich !== 'pending' || attempted.has(it.id)) return;
  attempted.add(it.id);
  void enrichItem(it).catch(() => {});
}

/** Background queue: politely resolves items marked `enrich: pending`, one at a time. */
export function useEnrichQueue() {
  const items = useStore((s) => s.data.items);
  const phase = useStore((s) => s.status.phase);
  useEffect(() => {
    if (running || phase === 'starting' || phase === 'loading') return;
    const next = [...items.values()]
      .filter((it) => it.enrich === 'pending' && !attempted.has(it.id))
      // newest-in-inbox first so triage has details ready
      .sort(
        (a, b) =>
          (a.status === 'inbox' ? -1 : 0) - (b.status === 'inbox' ? -1 : 0) ||
          a.addedAt.localeCompare(b.addedAt),
      );
    if (!next.length) return;
    running = true;
    void (async () => {
      for (const it of next.slice(0, 6)) {
        attempted.add(it.id);
        try {
          await enrichItem(it);
        } catch {
          /* keep going */
        }
        await new Promise((r) => setTimeout(r, 350));
      }
      running = false;
      // Trigger another pass if more remain (state change will re-run the effect).
      useStore.setState({});
    })();
  }, [items, phase]);
}

export function enrichProgress(items: Map<string, Item>) {
  let pending = 0;
  for (const it of items.values()) if (it.enrich === 'pending') pending++;
  return pending;
}
