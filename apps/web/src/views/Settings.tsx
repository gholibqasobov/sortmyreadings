import { useState, type ReactNode } from 'react';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { Popover } from 'radix-ui';
import { colorHex, nextColor, slugify, type Tag, TagGroup } from '@smr/core';
import { useStore } from '../lib/store';
import { loadToken, saveToken } from '../lib/config';
import { Button, Kbd, cx } from '../components/ui';
import { ColorSwatches } from '../components/Pickers';
import { TagChip } from '../components/bits';

function Card({ title, children, desc }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl bg-surface p-5 shadow-card ring-1 ring-line">
      <h2 className="text-[15px] font-semibold">{title}</h2>
      {desc && <p className="mt-0.5 text-[12.5px] text-ink-3">{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Seg<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex rounded-lg bg-surface-2 p-0.5">
      {options.map(([k, label]) => (
        <button
          key={k}
          onClick={() => onChange(k)}
          className={cx(
            'h-7 rounded-md px-3 text-[12.5px] font-medium',
            value === k ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function SettingsView() {
  const conn = useStore((s) => s.connection);
  const user = useStore((s) => s.user);
  const prefs = useStore((s) => s.prefs);
  const setPrefs = useStore((s) => s.setPrefs);
  const disconnect = useStore((s) => s.disconnect);
  const status = useStore((s) => s.status);
  const [oa, setOa] = useState(prefs.openAlexKey ?? '');
  const [storage, setStorage] = useState<'local' | 'session'>(conn?.tokenStorage ?? 'local');

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[760px] space-y-5 px-6 pt-6 pb-24">
        <h1 className="text-[22px] font-semibold">Settings</h1>

        <Card title="Library">
          {conn?.mode === 'github' ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                {user?.avatarUrl && (
                  <img
                    src={user.avatarUrl}
                    alt=""
                    className="size-9 rounded-full"
                    referrerPolicy="no-referrer"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <a
                    href={`https://github.com/${conn.owner}/${conn.repo}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[13.5px] font-medium hover:underline"
                  >
                    {conn.owner}/{conn.repo} <ExternalLink size={12} />
                  </a>
                  <div className="text-[12px] text-ink-3">
                    branch {conn.branch ?? 'main'} ·{' '}
                    {user ? `signed in as ${user.login}` : 'checking…'} ·{' '}
                    {status.pending ? `${status.pending} changes waiting` : 'all saved'}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[12.5px] text-ink-2">
                Keep the token
                <Seg
                  value={storage}
                  options={[
                    ['local', 'on this device'],
                    ['session', 'only this session'],
                  ]}
                  onChange={(v) => {
                    setStorage(v);
                    const t = loadToken();
                    if (t) saveToken(t, v);
                    useStore.setState({ connection: { ...conn, tokenStorage: v } });
                    localStorage.setItem(
                      'smr.connection',
                      JSON.stringify({ ...conn, tokenStorage: v }),
                    );
                  }}
                />
              </div>
              <Button
                variant="ghost"
                onClick={() => {
                  if (
                    confirm(
                      'Disconnect this browser from the library? Your data stays safe in the GitHub repo.',
                    )
                  )
                    void disconnect({ wipeCache: true });
                }}
              >
                Disconnect &amp; forget token
              </Button>
            </div>
          ) : (
            <div className="space-y-3 text-[13px] text-ink-2">
              <p>You’re using the demo library. It lives only in this browser.</p>
              <Button variant="primary" onClick={() => void disconnect({ wipeCache: false })}>
                Connect my GitHub library instead
              </Button>
            </div>
          )}
        </Card>

        <Card title="Appearance">
          <div className="space-y-3 text-[13px]">
            <div className="flex items-center justify-between gap-4">
              <span className="text-ink-2">Theme</span>
              <Seg
                value={prefs.theme}
                options={[
                  ['system', 'System'],
                  ['light', 'Light'],
                  ['dark', 'Dark'],
                ]}
                onChange={(theme) => setPrefs({ theme })}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-ink-2">Notes font</span>
              <Seg
                value={prefs.notesFont}
                options={[
                  ['mono', 'Monospace'],
                  ['serif', 'Serif'],
                  ['sans', 'Sans'],
                ]}
                onChange={(notesFont) => setPrefs({ notesFont })}
              />
            </div>
          </div>
        </Card>

        <Card
          title="Paper details"
          desc={
            <>
              Optional free{' '}
              <a
                href="https://openalex.org/settings/api"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                OpenAlex key
              </a>{' '}
              — better venues, DOIs and reference lists. Stays in this browser.
            </>
          }
        >
          <div className="flex gap-2">
            <input
              value={oa}
              onChange={(e) => setOa(e.target.value)}
              placeholder="OpenAlex API key"
              type="password"
              className="h-9 flex-1 rounded-lg bg-surface-2 px-3 font-mono text-[13px] outline-none"
            />
            <Button
              onClick={() => setPrefs({ openAlexKey: oa.trim() || undefined })}
              disabled={(oa.trim() || undefined) === prefs.openAlexKey}
            >
              Save
            </Button>
          </div>
        </Card>

        <TagsCard />

        <Card title="Keyboard">
          <div className="grid gap-x-8 gap-y-2 text-[12.5px] text-ink-2 sm:grid-cols-2">
            {[
              [['Ctrl', 'V'], 'Add whatever is on the clipboard'],
              [['Ctrl', 'K'], 'Search & commands'],
              [['n'], 'Add something'],
              [['/'], 'Search'],
              [['Enter'], 'Inbox: file to selection / suggestion'],
              [['1–9'], 'Inbox: pick a place'],
              [['t'], 'Inbox: tags'],
              [['!'], 'Inbox: must read'],
              [['a'], 'Inbox: attach to a paper'],
              [['s', 'd'], 'Inbox: skip / delete'],
            ].map(([keys, label]) => (
              <div key={label as string} className="flex items-center gap-3">
                <span className="flex w-20 flex-none gap-1">
                  {(keys as string[]).map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </span>
                {label as string}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

function TagsCard() {
  const tags = useStore((s) => s.data.tags);
  const items = useStore((s) => s.data.items);
  const dispatch = useStore((s) => s.dispatch);
  const [label, setLabel] = useState('');
  const usage = new Map<string, number>();
  for (const it of items.values()) for (const t of it.tags) usage.set(t, (usage.get(t) ?? 0) + 1);
  const groups = TagGroup.options;

  const add = () => {
    const l = label.trim();
    if (!l) return;
    dispatch({
      t: 'tag.upsert',
      tag: {
        id: slugify(l, 30),
        label: l,
        color: nextColor(tags.map((t) => t.color)),
        group: 'other',
      },
    });
    setLabel('');
  };

  return (
    <Card
      title="Tags"
      desc="Cross-cutting concepts like VLA, RL or 3DGS. Places are for problems; tags are for methods."
    >
      <div className="mb-3 flex gap-2">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="New tag…"
          className="h-9 flex-1 rounded-lg bg-surface-2 px-3 text-[13px] outline-none"
        />
        <Button onClick={add} disabled={!label.trim()}>
          <Plus size={14} /> Add
        </Button>
      </div>
      <div className="divide-y divide-line">
        {groups.map((g) => {
          const list = tags.filter((t) => t.group === g);
          if (!list.length) return null;
          return (
            <div key={g} className="py-2.5">
              <div className="mb-1.5 text-[11px] font-semibold tracking-wider text-ink-3 uppercase">
                {g}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {list.map((t) => (
                  <TagEditor key={t.id} tag={t} count={usage.get(t.id) ?? 0} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function TagEditor({ tag, count }: { tag: Tag; count: number }) {
  const dispatch = useStore((s) => s.dispatch);
  const [label, setLabel] = useState(tag.label);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button>
          <TagChip tag={{ ...tag, label: count ? `${tag.label} · ${count}` : tag.label }} />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          className="z-[70] w-[260px] animate-pop-in rounded-xl bg-surface p-3 shadow-pop ring-1 ring-line"
        >
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={() =>
              label.trim() &&
              label.trim() !== tag.label &&
              dispatch({ t: 'tag.upsert', tag: { ...tag, label: label.trim() } })
            }
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            className="h-8 w-full rounded-md bg-surface-2 px-2 text-[13px] outline-none"
          />
          <textarea
            defaultValue={tag.description ?? ''}
            placeholder="What does this tag mean? (shown on hover)"
            rows={2}
            onBlur={(e) => {
              const d = e.target.value.trim();
              if (d !== (tag.description ?? ''))
                dispatch({
                  t: 'tag.upsert',
                  tag: { ...tag, ...(d ? { description: d } : { description: undefined }) },
                });
            }}
            className="mt-2 w-full resize-none rounded-md bg-surface-2 px-2 py-1.5 text-[12.5px] outline-none"
          />
          <div className="-mx-2">
            <ColorSwatches
              value={tag.color}
              onChange={(c) => dispatch({ t: 'tag.upsert', tag: { ...tag, color: c } })}
            />
          </div>
          <select
            value={tag.group}
            onChange={(e) =>
              dispatch({ t: 'tag.upsert', tag: { ...tag, group: e.target.value as Tag['group'] } })
            }
            className="h-8 w-full rounded-md bg-surface-2 px-2 text-[12.5px] outline-none"
          >
            {TagGroup.options.map((g) => (
              <option key={g} value={g}>
                group: {g}
              </option>
            ))}
          </select>
          <button
            onClick={() =>
              confirm(`Delete tag “${tag.label}”${count ? ` from ${count} items` : ''}?`) &&
              dispatch({ t: 'tag.delete', id: tag.id })
            }
            className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-3 hover:text-[#e5484d]"
          >
            <Trash2 size={12} /> Delete tag
          </button>
          <div className="mt-2 h-1 rounded-sm" style={{ background: colorHex(tag.color) }} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
