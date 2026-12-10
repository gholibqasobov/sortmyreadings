import { useEffect, useState } from 'react';
import { colorHex, type Annotation } from '@smr/core';
import { imageUrl } from './anchors';

/** Highlights and figures, in page order. */
export function MarksList({
  itemId,
  annotations,
  onPick,
  onHover,
}: {
  itemId: string;
  annotations: Annotation[];
  onPick: (id: string) => void;
  onHover?: (id: string | null) => void;
}) {
  const marks = annotations
    .filter((a) => a.type !== 'ink')
    .sort((a, b) => a.page - b.page || topOf(a) - topOf(b));
  const ink = annotations.filter((a) => a.type === 'ink');
  if (!marks.length)
    return (
      <p className="px-5 py-6 text-[12.5px] leading-relaxed text-ink-3">
        No highlights yet. Select text in the document and pick a color, or press{' '}
        <span className="kbd">S</span> to snip a figure.
      </p>
    );
  let lastPage = 0;
  return (
    <div className="px-3 py-3">
      {marks.map((a) => {
        const header = a.page !== lastPage;
        lastPage = a.page;
        return (
          <div key={a.id}>
            {header && (
              <div className="mt-2 mb-1 px-2 text-[11px] font-semibold text-ink-3">
                Page {a.page}
              </div>
            )}
            <button
              onClick={() => onPick(a.id)}
              onMouseEnter={() => onHover?.(a.id)}
              onMouseLeave={() => onHover?.(null)}
              className="flex w-full gap-2.5 rounded-sm px-2 py-1.5 text-left hover:bg-surface-2"
            >
              <span
                className="w-[3px] flex-none self-stretch rounded-sm"
                style={{
                  background: a.type === 'highlight' ? colorHex(a.color) : 'var(--primary)',
                }}
              />
              {a.type === 'highlight' ? (
                <span className="line-clamp-4 text-[12.5px] leading-relaxed text-ink-2">
                  {a.quote}
                </span>
              ) : a.type === 'snip' ? (
                <SnipThumb itemId={itemId} asset={a.asset} />
              ) : null}
            </button>
          </div>
        );
      })}
      {ink.length > 0 && (
        <p className="mt-3 px-2 text-[11px] text-ink-3">
          + {ink.length} pen stroke{ink.length > 1 ? 's' : ''}
        </p>
      )}
    </div>
  );
}

function topOf(a: Annotation) {
  return a.type === 'highlight'
    ? (a.rects[0]?.y ?? 0)
    : a.type === 'snip'
      ? a.rect.y
      : (a.points[0]?.[1] ?? 0);
}

function SnipThumb({ itemId, asset }: { itemId: string; asset: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    void imageUrl(itemId, asset).then(setUrl, () => {});
  }, [itemId, asset]);
  return url ? (
    <img
      src={url}
      alt="Figure"
      className="max-h-28 max-w-full rounded-sm bg-white ring-1 ring-line"
    />
  ) : (
    <span className="text-[12px] text-ink-3">Figure</span>
  );
}
