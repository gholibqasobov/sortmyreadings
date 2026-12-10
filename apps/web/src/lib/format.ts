import type { Item } from '@smr/core';

export function authorsShort(authors: string[], max = 2): string {
  if (!authors.length) return '';
  if (authors.length <= max) return authors.join(', ');
  return `${authors[0]} et al.`;
}

export function relTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso).getTime();
  const s = (Date.now() - d) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: s > 86400 * 300 ? 'numeric' : undefined,
  });
}

export function shortDate(iso?: string): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function hostOf(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function metaLine(it: Item): string {
  const parts: string[] = [];
  if (it.kind === 'paper') {
    if (it.year) parts.push(String(it.year));
    if (it.venue) parts.push(shortVenue(it.venue));
    else if (it.ids.arxiv) parts.push('arXiv');
    if (it.authors.length) parts.push(authorsShort(it.authors));
  } else if (it.kind === 'repo') {
    parts.push('GitHub');
    const stars = it.links.find((l) => l.type === 'code')?.stars;
    if (stars !== undefined) parts.push(`★ ${compact(stars)}`);
  } else if (it.kind === 'video') {
    parts.push('Video');
    if (it.authors[0]) parts.push(it.authors[0]);
  } else if (it.kind === 'page') {
    parts.push(hostOf(it.url));
  } else parts.push('Note');
  return parts.join(' · ');
}

const VENUES: [RegExp, string][] = [
  [/neural information processing/i, 'NeurIPS'],
  [/computer vision and pattern recognition|\bcvpr\b/i, 'CVPR'],
  [/international conference on computer vision|\biccv\b/i, 'ICCV'],
  [/european conference on computer vision|\beccv\b/i, 'ECCV'],
  [/international conference on learning representations|\biclr\b/i, 'ICLR'],
  [/international conference on machine learning|\bicml\b/i, 'ICML'],
  [/conference on robot learning|\bcorl\b/i, 'CoRL'],
  [/robotics: science and systems|\brss\b/i, 'RSS'],
  [/international conference on robotics and automation|\bicra\b/i, 'ICRA'],
  [/intelligent robots and systems|\biros\b/i, 'IROS'],
  [/robotics and automation letters/i, 'RA-L'],
  [/transactions on robotics/i, 'T-RO'],
  [/international journal of robotics research/i, 'IJRR'],
  [/aaai/i, 'AAAI'],
];

export function shortVenue(v: string): string {
  for (const [re, s] of VENUES) if (re.test(v)) return s;
  return v.length > 28 ? v.slice(0, 26) + '…' : v;
}

export function compact(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

export function plural(n: number, one: string, many = one + 's'): string {
  return `${n} ${n === 1 ? one : many}`;
}
