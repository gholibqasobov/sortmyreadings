import { useEffect, useState } from 'react';

export type Route =
  | { name: 'library'; node?: string }
  | { name: 'inbox' }
  | { name: 'queue' }
  | { name: 'atlas'; view?: 'map'; around?: string }
  | { name: 'settings' }
  | { name: 'item'; id: string; tab?: string }
  | { name: 'read'; id: string; at?: string };

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#\/?/, '');
  const [head, a, b] = h.split('/').map((s) => decodeURIComponent(s));
  switch (head) {
    case 'inbox':
      return { name: 'inbox' };
    case 'queue':
      return { name: 'queue' };
    case 'atlas':
      if (a === 'map') return { name: 'atlas', view: 'map' };
      if (a === 'around' && b) return { name: 'atlas', around: b };
      return { name: 'atlas' };
    case 'settings':
      return { name: 'settings' };
    case 'item':
      return a ? { name: 'item', id: a, ...(b ? { tab: b } : {}) } : { name: 'library' };
    case 'read':
      return a ? { name: 'read', id: a, ...(b ? { at: b } : {}) } : { name: 'library' };
    case 'place':
      return a ? { name: 'library', node: a } : { name: 'library' };
    default:
      return { name: 'library' };
  }
}

export function href(r: Route): string {
  switch (r.name) {
    case 'library':
      return r.node ? `#/place/${encodeURIComponent(r.node)}` : '#/';
    case 'item':
      return `#/item/${encodeURIComponent(r.id)}${r.tab ? `/${r.tab}` : ''}`;
    case 'atlas':
      return r.view === 'map'
        ? '#/atlas/map'
        : r.around
          ? `#/atlas/around/${encodeURIComponent(r.around)}`
          : '#/atlas';
    case 'read':
      return `#/read/${encodeURIComponent(r.id)}${r.at ? `/${encodeURIComponent(r.at)}` : ''}`;
    default:
      return `#/${r.name}`;
  }
}

let navigator: ((r: Route) => void) | null = null;

/** Somewhere other than this page handles navigation (the browser extension opens the app). */
export function setNavigator(fn: ((r: Route) => void) | null) {
  navigator = fn;
}

export function go(r: Route) {
  if (navigator) return navigator(r);
  const target = href(r);
  if (location.hash !== target) location.hash = target;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
