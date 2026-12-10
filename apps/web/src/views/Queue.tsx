import { useMemo } from 'react';
import { Orbit } from 'lucide-react';
import type { Item } from '@smr/core';
import { useData, useEdges, useTagMap, useTaxIndex } from '../lib/hooks';
import { ItemRow } from '../components/ItemCard';
import { Empty } from '../components/bits';

export function QueueView() {
  const data = useData();
  const idx = useTaxIndex();
  const tagMap = useTagMap();
  const all = useMemo(() => [...data.items.values()], [data.items]);
  const reading = all.filter((i) => i.status === 'reading');
  const must = all.filter((i) => i.status === 'queue' && i.priority === 'must-read').sort(byAdded);
  const queue = all.filter((i) => i.status === 'queue' && i.priority !== 'must-read').sort(byAdded);
  const done = all
    .filter((i) => i.status === 'read')
    .sort((a, b) => (b.readAt ?? '').localeCompare(a.readAt ?? ''))
    .slice(0, 12);

  const Section = ({ title, items, hint }: { title: string; items: Item[]; hint?: string }) =>
    items.length ? (
      <section className="mb-8">
        <h2 className="mb-1.5 flex items-baseline gap-2 text-[13px] font-semibold tracking-wide text-ink-3 uppercase">
          {title} <span className="font-normal tabular-nums">{items.length}</span>
          {hint && (
            <span className="text-[12px] font-normal tracking-normal normal-case">— {hint}</span>
          )}
        </h2>
        <div className="-mx-3">
          {items.map((it) => (
            <ItemRow key={it.id} item={it} idx={idx} tagMap={tagMap} />
          ))}
        </div>
      </section>
    ) : null;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[920px] px-6 pt-6 pb-20">
        <h1 className="mb-6 font-serif text-[28px] font-semibold">Reading queue</h1>
        {!reading.length && !must.length && !queue.length && (
          <Empty title="Nothing queued">File things from the Inbox and they line up here.</Empty>
        )}
        <Section title="Reading now" items={reading} />
        <Section title="Must read" items={must} />
        <Section title="To read" items={queue} hint="oldest first" />
        <Section title="Finished recently" items={done} />
      </div>
    </div>
  );
}

const byAdded = (a: Item, b: Item) => a.addedAt.localeCompare(b.addedAt);

export function AtlasView() {
  const data = useData();
  const edges = useEdges(data);
  const papers = [...data.items.values()].filter((i) => i.kind === 'paper').length;
  const linked = new Set(edges.flatMap((e) => [e.source, e.target])).size;
  return (
    <div className="grid h-full place-items-center">
      <Empty title="The Atlas is being drawn" icon={<Orbit size={22} />}>
        Your papers will float here, joined by citation ropes and grouped by area.
        <br />
        Already found{' '}
        <b className="text-ink">
          {edges.filter((e) => e.kind === 'cites').length} citation links
        </b>{' '}
        connecting {linked} of your {papers} papers.
      </Empty>
    </div>
  );
}
