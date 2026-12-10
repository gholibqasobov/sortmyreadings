import { canonicalize, extractBareArxiv, extractUrls, type Canonical } from './canonical';

/** One captured message: when it was saved, its text, and the links in it. */
export interface CapturedMessage {
  date?: string; // ISO
  text: string;
  urls: string[];
}

const HEADER =
  /^(.{1,80}?),\s*\[(\d{1,2})[./](\d{1,2})[./](\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?\]\s*$/i;

function toIso(
  d: string,
  m: string,
  y: string,
  hh: string,
  mm: string,
  ss?: string,
  ampm?: string,
): string {
  let year = Number(y);
  if (year < 100) year += 2000;
  let hour = Number(hh);
  if (ampm) {
    const pm = ampm.toUpperCase() === 'PM';
    if (pm && hour < 12) hour += 12;
    if (!pm && hour === 12) hour = 0;
  }
  const dt = new Date(year, Number(m) - 1, Number(d), hour, Number(mm), Number(ss ?? 0));
  return dt.toISOString();
}

/**
 * Parse text copied from Telegram (Web or Desktop): blocks that start with
 * "Name, [13.10.2026 12:24]". Falls back to one message per non-empty line when
 * there are no headers (e.g. a plain list of links).
 */
export function parseTelegramText(text: string): CapturedMessage[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const messages: CapturedMessage[] = [];
  let current: { date?: string; lines: string[] } | null = null;
  let sawHeader = false;
  const flush = () => {
    if (!current) return;
    const body = current.lines.join('\n').trim();
    if (body)
      messages.push({
        ...(current.date ? { date: current.date } : {}),
        text: body,
        urls: findLinks(body),
      });
    current = null;
  };
  for (const line of lines) {
    const h = line.match(HEADER);
    if (h) {
      sawHeader = true;
      flush();
      current = { date: toIso(h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7], h[8]), lines: [] };
      continue;
    }
    if (!current) current = { lines: [] };
    current.lines.push(line);
  }
  flush();
  if (sawHeader) return messages;
  // No headers: each non-empty line is its own message.
  return lines
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => ({ text: l, urls: findLinks(l) }));
}

function findLinks(text: string): string[] {
  const urls = extractUrls(text);
  if (urls.length) return urls;
  const bare = extractBareArxiv(text);
  return bare ? [bare] : [];
}

type TgText = string | { type?: string; text?: string; href?: string };

/** Parse a Telegram Desktop JSON export (single chat, or full export with chats.list). */
export function parseTelegramJson(json: unknown): CapturedMessage[] {
  const root = json as Record<string, unknown>;
  let msgs: unknown[] = [];
  if (Array.isArray(root?.messages)) msgs = root.messages as unknown[];
  else {
    const list = ((root?.chats as Record<string, unknown>)?.list ?? []) as Record<
      string,
      unknown
    >[];
    const saved = list.find((c) => c.type === 'saved_messages') ?? list[0];
    msgs = (saved?.messages as unknown[]) ?? [];
  }
  const out: CapturedMessage[] = [];
  for (const raw of msgs) {
    const m = raw as Record<string, unknown>;
    if (m.type && m.type !== 'message') continue;
    const parts: TgText[] = Array.isArray(m.text) ? (m.text as TgText[]) : [String(m.text ?? '')];
    let text = '';
    const hrefs: string[] = [];
    for (const p of parts) {
      if (typeof p === 'string') text += p;
      else {
        text += p.text ?? '';
        if (p.href) hrefs.push(p.href);
      }
    }
    text = text.trim();
    const urls = [...new Set([...hrefs, ...findLinks(text)])];
    if (!text && !urls.length) continue;
    const date = typeof m.date === 'string' ? new Date(m.date).toISOString() : undefined;
    out.push({ ...(date ? { date } : {}), text: text || urls.join(' '), urls });
  }
  return out;
}

export function parseCapture(input: string): CapturedMessage[] {
  const trimmed = input.trim();
  if (trimmed.startsWith('{')) {
    try {
      return parseTelegramJson(JSON.parse(trimmed));
    } catch {
      /* fall through to text */
    }
  }
  return parseTelegramText(input);
}

/** A planned import: one future item (deduped), plus everything learned from the messages. */
export interface ImportCandidate {
  canonical: Canonical | null; // null → standalone text note
  rawUrl?: string;
  noteText?: string; // text that came with the link, or the note itself
  addedAt?: string;
  mustRead: boolean;
  duplicateOf?: string; // existing library id
  mergedCount: number; // how many messages folded into this candidate
}

const MUST_READ = /\bmust[\s-]*read\b/i;
const ATTACH_WINDOW_MS = 3 * 60 * 1000;

function timeDiff(a?: string, b?: string): number {
  if (!a || !b) return Infinity;
  return Math.abs(new Date(a).getTime() - new Date(b).getTime());
}

/**
 * Turn messages into deduped import candidates. A short text-only message saved within
 * 3 minutes of a link is treated as a comment on that link (previous one preferred), e.g.
 * "Learning by cheating. MUST READ" right after its arXiv link.
 */
export function planImport(
  messages: CapturedMessage[],
  existingIds: Set<string> = new Set(),
): ImportCandidate[] {
  const byId = new Map<string, ImportCandidate>();
  const order: ImportCandidate[] = [];
  const msgCandidates: (ImportCandidate | null)[] = [];

  for (const m of messages) {
    if (!m.urls.length) {
      msgCandidates.push(null);
      continue;
    }
    let first: ImportCandidate | null = null;
    for (const u of m.urls) {
      const c = canonicalize(u);
      const existing = byId.get(c.id);
      const extraText = stripUrls(m.text);
      if (existing) {
        existing.mergedCount++;
        if (extraText) existing.noteText = joinNote(existing.noteText, extraText);
        if (MUST_READ.test(m.text)) existing.mustRead = true;
        first ??= existing;
        continue;
      }
      const cand: ImportCandidate = {
        canonical: c,
        rawUrl: u,
        ...(extraText ? { noteText: extraText } : {}),
        ...(m.date ? { addedAt: m.date } : {}),
        mustRead: MUST_READ.test(m.text),
        ...(existingIds.has(c.id) ? { duplicateOf: c.id } : {}),
        mergedCount: 1,
      };
      byId.set(c.id, cand);
      order.push(cand);
      first ??= cand;
    }
    msgCandidates.push(first);
  }

  // Second pass: text-only messages → attach to a neighbour link or become notes.
  messages.forEach((m, i) => {
    if (m.urls.length) return;
    const text = m.text.trim();
    if (!text) return;
    const prev = i > 0 ? msgCandidates[i - 1] : null;
    const next = i + 1 < messages.length ? msgCandidates[i + 1] : null;
    const short = text.length <= 400;
    const target =
      short && prev && timeDiff(messages[i - 1]?.date, m.date) <= ATTACH_WINDOW_MS
        ? prev
        : short && next && timeDiff(messages[i + 1]?.date, m.date) <= ATTACH_WINDOW_MS
          ? next
          : null;
    if (target) {
      target.noteText = joinNote(target.noteText, text);
      if (MUST_READ.test(text)) target.mustRead = true;
      return;
    }
    const note: ImportCandidate = {
      canonical: null,
      noteText: text,
      ...(m.date ? { addedAt: m.date } : {}),
      mustRead: MUST_READ.test(text),
      mergedCount: 1,
    };
    order.push(note);
  });

  // Keep chronological order of first appearance.
  return order.sort((a, b) => (a.addedAt ?? '').localeCompare(b.addedAt ?? ''));
}

function stripUrls(text: string): string {
  return text
    .replace(/\bhttps?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function joinNote(a: string | undefined, b: string): string {
  if (!a) return b;
  if (a.includes(b)) return a;
  return `${a}\n${b}`;
}
