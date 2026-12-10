import { describe, expect, it } from 'vitest';
import { parseCapture, parseTelegramJson, parseTelegramText, planImport } from '../src/telegram';

const DUMP = `Some Person, [13.10.2026 12:24]
https://example-lab.github.io/project/

Some Person, [13.10.2026 12:25]
https://arxiv.org/pdf/1706.03762

Some Person, [13.10.2026 12:51]
Human-in-the-loop Learning

Some Person, [14.10.2026 18:40]
https://arxiv.org/pdf/1912.00001

Some Person, [14.10.2026 18:40]
Some famous paper. MUST READ

Some Person, [15.10.2026 17:09]
Special tokens explained: they encode time and viewpoint for each observation

Some Person, [15.10.2026 17:09]
https://arxiv.org/pdf/2509.00002

Some Person, [16.10.2026 10:00]
https://arxiv.org/abs/1706.03762v2

Some Person, [17.10.2026 09:00]
https://research.example.com/labs/x/projects/y/

Some Person, [18.10.2026 09:00]
https://research.example.com/labs/x/projects/y/`;

describe('parseTelegramText', () => {
  it('splits by headers and parses dates', () => {
    const msgs = parseTelegramText(DUMP);
    expect(msgs).toHaveLength(10);
    expect(msgs[0]!.urls).toEqual(['https://example-lab.github.io/project/']);
    expect(new Date(msgs[0]!.date!).getMonth()).toBe(9);
    expect(msgs[2]!.urls).toEqual([]);
  });

  it('falls back to one message per line for plain link lists', () => {
    const msgs = parseCapture('https://arxiv.org/abs/1706.03762\nhttps://github.com/a/b\n\n');
    expect(msgs.map((m) => m.urls.length)).toEqual([1, 1]);
  });
});

describe('planImport', () => {
  it('dedupes, attaches nearby comments, flags must-read, keeps standalone notes', () => {
    const plan = planImport(parseTelegramText(DUMP), new Set(['arxiv-2509.00002']));
    const ids = plan.map((c) => c.canonical?.id ?? `note:${c.noteText}`);
    // arxiv 1706.03762 appears twice (pdf + abs v2) → one candidate; repeated page → one.
    expect(ids.filter((i) => i === 'arxiv-1706.03762')).toHaveLength(1);
    expect(ids.filter((i) => i.startsWith('web-research-example'))).toHaveLength(1);
    const mustRead = plan.find((c) => c.canonical?.id === 'arxiv-1912.00001')!;
    expect(mustRead.mustRead).toBe(true);
    expect(mustRead.noteText).toContain('MUST READ');
    // The tokens explanation was saved the same minute as the link *after* it.
    const tok = plan.find((c) => c.canonical?.id === 'arxiv-2509.00002')!;
    expect(tok.noteText).toContain('Special tokens');
    expect(tok.duplicateOf).toBe('arxiv-2509.00002');
    // A lone concept stays a note.
    expect(plan.some((c) => !c.canonical && c.noteText === 'Human-in-the-loop Learning')).toBe(
      true,
    );
    const dup = plan.find((c) => c.canonical?.id === 'arxiv-1706.03762')!;
    expect(dup.mergedCount).toBe(2);
  });
});

describe('parseTelegramJson', () => {
  it('reads Telegram Desktop exports with rich text entities', () => {
    const json = {
      name: 'Saved Messages',
      type: 'saved_messages',
      messages: [
        {
          id: 1,
          type: 'message',
          date: '2026-10-13T12:24:00',
          text: 'https://arxiv.org/abs/1706.03762',
        },
        {
          id: 2,
          type: 'message',
          date: '2026-10-13T12:30:00',
          text: ['look ', { type: 'text_link', text: 'this', href: 'https://github.com/a/b' }],
        },
        { id: 3, type: 'service', date: '2026-10-13T12:31:00', text: '' },
      ],
    };
    const msgs = parseTelegramJson(json);
    expect(msgs).toHaveLength(2);
    expect(msgs[1]!.urls).toEqual(['https://github.com/a/b']);
  });
});
