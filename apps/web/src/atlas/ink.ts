import { useEffect, useState } from 'react';

/** Theme colors for canvas/SVG drawing, read from the CSS variables. */
export interface Ink {
  dark: boolean;
  bg: string;
  surface: string;
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  lineStrong: string;
  primary: string;
  font: string;
}

export function readInk(): Ink {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  return {
    dark: document.documentElement.classList.contains('dark'),
    bg: v('--bg', '#f4f4f1'),
    surface: v('--surface', '#fcfcfa'),
    ink: v('--ink', '#1f2328'),
    ink2: v('--ink-2', '#474c54'),
    ink3: v('--ink-3', '#6e737b'),
    line: v('--line', '#dedcd6'),
    lineStrong: v('--line-strong', '#cbc9c2'),
    primary: v('--primary', '#2f6aa8'),
    font: v('--font-sans', 'system-ui, sans-serif'),
  };
}

/** Current theme colors; updates when the light/dark class on <html> changes. */
export function useInk(): Ink {
  const [ink, setInk] = useState(readInk);
  useEffect(() => {
    const mo = new MutationObserver(() => setInk(readInk()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);
  return ink;
}

/** '#rrggbb' (or '#rgb') → 'rgba(r,g,b,a)'. */
export function alpha(hex: string, a: number): string {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return hex;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export const prefersReducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
