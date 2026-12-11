import { describe, expect, it } from 'vitest';
import { stripInlineHandlers } from '../src/resolve';

describe('stripInlineHandlers', () => {
  it('removes event handlers from tags and leaves text alone', () => {
    const html =
      `<button type="button" onclick="showModalForm();" title="Report">Report</button>` +
      `<img src=x onerror=alert(1)><p data-on="1">where one = 5 and onset=2</p>` +
      `<a href="/x" ONMOUSEOVER='y()'>x</a>`;
    expect(stripInlineHandlers(html)).toBe(
      `<button type="button" title="Report">Report</button>` +
        `<img src=x><p data-on="1">where one = 5 and onset=2</p><a href="/x">x</a>`,
    );
  });
});
