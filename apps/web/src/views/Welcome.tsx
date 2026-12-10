import { useState } from 'react';
import { ArrowRight, ExternalLink, FlaskConical, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { GitHubRemote } from '@smr/core';
import { useStore } from '../lib/store';
import { starterFiles } from '../lib/demo';
import { Logo } from '../components/Shell';
import { Button, Spinner, cx } from '../components/ui';

export function Welcome() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[980px] flex-col px-6 pt-14 pb-20">
        <div className="mb-10 flex items-center gap-4">
          <Logo size={48} />
          <div>
            <h1 className="font-serif text-[32px] leading-tight font-semibold tracking-[-0.015em]">
              SortMyReadings
            </h1>
            <p className="text-[14.5px] text-ink-2">
              Save, sort, read and remember your papers — organized by problem, stored in your own
              private GitHub repo.
            </p>
          </div>
        </div>
        <div className="grid gap-5 md:grid-cols-[1.35fr_1fr]">
          <ConnectCard />
          <DemoCard />
        </div>
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 grid size-6 flex-none place-items-center rounded-full bg-surface-3 text-[12px] font-semibold">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-semibold">{title}</div>
        <div className="mt-1 text-[12.5px] leading-relaxed text-ink-2">{children}</div>
      </div>
    </div>
  );
}

function ConnectCard() {
  const connect = useStore((s) => s.connect);
  const [repo, setRepo] = useState(() => localStorage.getItem('smr.lastRepo') ?? '');
  const [token, setToken] = useState('');
  const [storage, setStorage] = useState<'local' | 'session'>('local');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [owner, name] = repo
    .trim()
    .replace(/^https?:\/\/github\.com\//, '')
    .replace(/\.git$/, '')
    .split('/');
  const valid = !!owner && !!name && token.trim().length > 20;

  async function go() {
    if (!valid) return;
    setError(null);
    try {
      setBusy('Checking access…');
      const remote = new GitHubRemote({ owner: owner!, repo: name!, token: token.trim() });
      const access = await remote.checkAccess();
      if (!access.canWrite)
        throw new Error(
          'This token can read the repository but not write to it. Give it “Contents: Read and write”.',
        );
      if (
        !access.private &&
        !confirm(
          'This repository is PUBLIC — anyone could read your library and notes. Continue anyway?',
        )
      ) {
        setBusy(null);
        return;
      }
      if (access.empty) {
        setBusy('Setting up your library…');
        const r = await remote.commit(null, starterFiles(), 'init: SortMyReadings library');
        if (!r.ok) throw new Error(r.message);
      }
      setBusy('Loading…');
      await connect(
        {
          mode: 'github',
          owner: owner!,
          repo: name!,
          branch: access.defaultBranch,
          tokenStorage: storage,
        },
        token.trim(),
      );
    } catch (e) {
      const msg = (e as Error).message;
      setError(
        /401|Bad credentials/i.test(msg)
          ? 'GitHub rejected the token. Check that it was copied fully and hasn’t expired.'
          : /404|Not Found/i.test(msg)
            ? 'Repository not found — check the name, and that the token has access to it.'
            : msg,
      );
      setBusy(null);
    }
  }

  return (
    <div className="rounded-2xl bg-surface p-6 shadow-card ring-1 ring-line">
      <div className="mb-5 flex items-center gap-2">
        <Lock size={16} className="text-ink-2" />
        <h2 className="text-[16px] font-semibold">Connect your private library</h2>
      </div>
      <div className="space-y-5">
        <Step n={1} title="Create an empty private repository">
          Name it anything, e.g. <code className="rounded bg-surface-2 px-1">readings-library</code>
          .{' '}
          <a
            className="inline-flex items-center gap-0.5 font-medium text-ink underline-offset-2 hover:underline"
            href="https://github.com/new?name=readings-library&visibility=private"
            target="_blank"
            rel="noopener noreferrer"
          >
            Create it on GitHub <ExternalLink size={11} />
          </a>
          <input
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            placeholder="your-github-name/readings-library"
            className="mt-2 h-9 w-full rounded-lg bg-surface-2 px-3 font-mono text-[13px] text-ink outline-none focus:ring-1 focus:ring-line-strong"
            spellCheck={false}
            autoComplete="off"
          />
        </Step>
        <Step n={2} title="Make a fine-grained token for just that repo">
          <a
            className="inline-flex items-center gap-0.5 font-medium text-ink underline-offset-2 hover:underline"
            href="https://github.com/settings/personal-access-tokens/new"
            target="_blank"
            rel="noopener noreferrer"
          >
            New fine-grained token <ExternalLink size={11} />
          </a>{' '}
          → Repository access: <b>Only select repositories</b> → your library repo → Permissions:{' '}
          <b>Contents: Read and write</b>.
          <div className="relative mt-2">
            <KeyRound size={14} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void go()}
              placeholder="github_pat_…"
              className="h-9 w-full rounded-lg bg-surface-2 pr-3 pl-8 font-mono text-[13px] text-ink outline-none focus:ring-1 focus:ring-line-strong"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="mt-2 flex gap-1 rounded-lg bg-surface-2 p-0.5 text-[12px]">
            {(
              [
                ['local', 'Remember on this device'],
                ['session', 'Only until I close the browser'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setStorage(k)}
                className={cx(
                  'h-7 flex-1 rounded-md font-medium',
                  storage === k ? 'bg-surface text-ink shadow-card' : 'text-ink-3',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </Step>
      </div>
      {error && (
        <div className="mt-4 rounded-lg bg-[color-mix(in_oklab,#FA5252_10%,var(--surface))] px-3 py-2 text-[12.5px] text-[#C92A2A] dark:text-[#FF8787]">
          {error}
        </div>
      )}
      <Button
        variant="primary"
        className="mt-5 w-full"
        disabled={!valid || !!busy}
        onClick={() => void go()}
      >
        {busy ? (
          <>
            <Spinner /> {busy}
          </>
        ) : (
          <>
            Connect <ArrowRight size={15} />
          </>
        )}
      </Button>
      <p className="mt-3 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-ink-3">
        <ShieldCheck size={13} className="mt-px flex-none" />
        The token stays in this browser and is only sent to api.github.com. Your library is plain
        Markdown files you own — it also opens in Obsidian.
      </p>
    </div>
  );
}

function DemoCard() {
  const connect = useStore((s) => s.connect);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col rounded-2xl bg-surface-2/70 p-6 ring-1 ring-line">
      <div className="mb-3 flex items-center gap-2">
        <FlaskConical size={16} className="text-ink-2" />
        <h2 className="text-[16px] font-semibold">Just looking?</h2>
      </div>
      <p className="text-[13px] leading-relaxed text-ink-2">
        Open a small demo library that lives only in this browser. Everything works — adding links,
        sorting, notes — nothing is sent to GitHub.
      </p>
      <ul className="mt-4 space-y-1.5 text-[12.5px] text-ink-2">
        <li>• Paste any arXiv / GitHub / YouTube link with Ctrl+V</li>
        <li>• Sort the Inbox with the keyboard</li>
        <li>• Write notes next to the PDF</li>
      </ul>
      <Button
        className="mt-auto w-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await connect({ mode: 'demo' });
        }}
      >
        {busy ? <Spinner /> : null} Open the demo
      </Button>
    </div>
  );
}
