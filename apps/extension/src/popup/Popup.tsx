import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, ExternalLink, KeyRound, Settings } from 'lucide-react';
import { Tooltip as RTooltip } from 'radix-ui';
import { GitHubRemote, type PageMeta } from '@smr/core';
import { useStore } from '@web/lib/store';
import { href, setNavigator, type Route } from '@web/lib/router';
import type { Connection } from '@web/lib/config';
import { AddFlow } from '@web/components/AddDialog';
import { Button, IconButton, Spinner, cx } from '@web/components/ui';
import { DEFAULT_APP_URL, ext, getStored, setStored, type Capture } from '../ext';
import { planCapture, savedKeys, snapshotPage, type PageSnapshot } from '../capture';

type Target = { text: string; hints?: PageMeta };
type SaveState =
  | { phase: 'saving' }
  | { phase: 'saved'; text: string; open?: () => void }
  | { phase: 'error'; text: string };

export function Popup() {
  const [conn, setConn] = useState<Connection | null | undefined>(undefined);
  const [connError, setConnError] = useState<string | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [view, setView] = useState<'form' | 'settings'>('form');
  const [save, setSave] = useState<SaveState | null>(null);
  const appUrl = useRef(DEFAULT_APP_URL);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const status = useStore((s) => s.status);
  const data = useStore((s) => s.data);
  const ready = !!conn && status.phase !== 'starting' && status.phase !== 'loading';

  function openApp(r: Route) {
    const base = appUrl.current.replace(/#.*$/, '');
    void ext.tabs.create({ url: base + href(r) }).then(() => window.close());
  }

  function connect(c: Connection, token: string | undefined) {
    setConn(c);
    setConnError(null);
    useStore
      .getState()
      .connect(c, token)
      .catch((e: Error) => setConnError(e.message));
  }

  useEffect(() => {
    setNavigator(openApp);
    void (async () => {
      const stored = await getStored('conn', 'token', 'appUrl');
      appUrl.current = stored.appUrl || DEFAULT_APP_URL;
      if (stored.conn) connect(stored.conn, stored.token);
      else setConn(null);
      setTarget(await findTarget());
    })();
    return () => setNavigator(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the badge's list of saved pages current whenever the library has loaded.
  const lastKeys = useRef('');
  useEffect(() => {
    if (!ready || status.phase !== 'idle') return;
    const t = setTimeout(() => {
      const keys = savedKeys(useStore.getState().data);
      const sig = keys.join('\n');
      if (sig === lastKeys.current) return;
      lastKeys.current = sig;
      void setStored({ savedKeys: keys, savedAt: Date.now() });
    }, 250);
    return () => clearTimeout(t);
  }, [ready, status.phase, data]);

  /** After the form saves: commit now, and only then say "saved". */
  async function done() {
    const engine = useStore.getState().engine;
    if (!engine?.pendingOps.length) return; // nothing changed (e.g. "Open it")
    setSave({ phase: 'saving' });
    await engine.flush();
    const st = engine.syncStatus;
    if (engine.pendingOps.length) {
      setSave({
        phase: 'error',
        text:
          st.phase === 'offline'
            ? 'You’re offline.'
            : (st.error ?? 'GitHub didn’t accept the change.'),
      });
      return;
    }
    const keys = savedKeys(useStore.getState().data);
    lastKeys.current = keys.join('\n');
    await setStored({ savedKeys: keys, savedAt: Date.now() });
    const t = useStore.getState().toasts.at(-1);
    setSave({
      phase: 'saved',
      text: t?.text ?? 'Saved',
      ...(t?.action ? { open: t.action.run } : {}),
    });
    closeTimer.current = setTimeout(() => window.close(), 1600);
  }

  async function disconnect() {
    await useStore.getState().disconnect({ wipeCache: true });
    await ext.storage.local.remove(['conn', 'token', 'savedKeys', 'savedAt']);
    setConn(null);
    setView('form');
  }

  let body: React.ReactNode;
  if (conn === undefined)
    body = (
      <Centered>
        <Spinner />
      </Centered>
    );
  else if (conn === null) body = <Setup onConnected={(c, token) => connect(c, token)} />;
  else if (view === 'settings')
    body = (
      <SettingsPanel
        conn={conn}
        appUrl={appUrl.current}
        onAppUrl={(u) => {
          appUrl.current = u || DEFAULT_APP_URL;
          void setStored({ appUrl: u || DEFAULT_APP_URL });
        }}
        onDisconnect={() => void disconnect()}
        onBack={() => setView('form')}
      />
    );
  else if (save)
    body = (
      <SaveView
        save={save}
        onRetry={() => void done()}
        onHold={() => clearTimeout(closeTimer.current)}
      />
    );
  else if (connError || (!ready && status.phase === 'error'))
    body = (
      <Centered>
        <AlertTriangle size={20} className="text-danger" />
        <p className="max-w-[380px] text-center text-[13px] text-ink-2">
          Couldn’t open your library: {friendly(connError ?? status.error ?? '')}
        </p>
        <Button size="sm" onClick={() => setView('settings')}>
          Settings
        </Button>
      </Centered>
    );
  else if (!ready || !target)
    body = (
      <Centered>
        <Spinner />
        <p className="text-[12.5px] text-ink-3">
          {status.progress
            ? `Loading your library… ${status.progress.done} / ${status.progress.total}`
            : status.phase === 'loading'
              ? 'Loading your library for the first time…'
              : 'Reading this page…'}
        </p>
      </Centered>
    );
  else
    body = (
      <AddFlow
        key={target.text}
        initial={target.text}
        {...(target.hints ? { hints: target.hints } : {})}
        focusInput
        source="extension"
        onDone={() => void done()}
      />
    );

  return (
    <RTooltip.Provider delayDuration={350}>
      <div className="flex max-h-[600px] w-[560px] flex-col bg-bg text-ink">
        <header className="flex h-10 flex-none items-center gap-2 border-b border-line pr-1.5 pl-3">
          <Logo size={18} />
          <span className="text-[13px] font-semibold tracking-[-0.005em]">SortMyReadings</span>
          {conn?.mode === 'github' && (
            <span className="min-w-0 truncate text-[12px] text-ink-3">
              {conn.owner}/{conn.repo}
            </span>
          )}
          {conn?.mode === 'demo' && <span className="text-[12px] text-ink-3">demo</span>}
          {conn && <SyncDot phase={status.phase} pending={status.pending} />}
          <div className="ml-auto flex items-center">
            {conn && (
              <>
                <IconButton label="Open the app" onClick={() => openApp({ name: 'library' })}>
                  <ExternalLink size={15} />
                </IconButton>
                <IconButton
                  label="Settings"
                  active={view === 'settings'}
                  onClick={() => setView(view === 'settings' ? 'form' : 'settings')}
                >
                  <Settings size={15} />
                </IconButton>
              </>
            )}
          </div>
        </header>
        <main className="flex min-h-0 flex-1 flex-col">{body}</main>
      </div>
    </RTooltip.Provider>
  );
}

/** The link to save: from the context menu, the fallback window's URL, or the active tab. */
async function findTarget(): Promise<{ text: string; hints?: PageMeta }> {
  const q = new URLSearchParams(location.search);
  let url = q.get('url') ?? undefined;
  let tabId = q.get('tab') ? Number(q.get('tab')) : undefined;
  if (!url) {
    const got = (await ext.storage.session.get('capture').catch(() => ({}))) as {
      capture?: Capture;
    };
    if (got.capture) {
      void ext.storage.session.remove('capture');
      if (Date.now() - got.capture.at < 15_000) {
        url = got.capture.url;
        tabId = got.capture.tabId;
      }
    }
  }
  if (!url) {
    const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
    url = tab?.url;
    tabId = tab?.id;
  }
  if (!url) return { text: '' };
  const snap = tabId !== undefined ? await snapshot(tabId) : null;
  return planCapture(url, snap && snap.url === url ? snap : null);
}

/** Read the page's title and meta tags (allowed because the user just clicked the extension). */
async function snapshot(tabId: number): Promise<PageSnapshot | null> {
  try {
    const run = ext.scripting.executeScript({ target: { tabId }, func: snapshotPage });
    const res = await Promise.race([
      run,
      new Promise<null>((r) => setTimeout(() => r(null), 1500)),
    ]);
    return (res?.[0]?.result as PageSnapshot | undefined) ?? null;
  } catch {
    return null; // browser pages, the PDF viewer, stores: nothing to read
  }
}

function friendly(msg: string): string {
  if (/401|Bad credentials/i.test(msg))
    return 'GitHub rejected the token — it may have expired. Reconnect in Settings.';
  if (/404|Not Found/i.test(msg)) return 'the repository wasn’t found, or the token can’t see it.';
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'GitHub can’t be reached right now.';
  return msg;
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[220px] flex-1 flex-col items-center justify-center gap-3 px-6 py-8">
      {children}
    </div>
  );
}

function SyncDot({ phase, pending }: { phase: string; pending: number }) {
  const label =
    phase === 'syncing'
      ? 'Saving…'
      : phase === 'loading'
        ? 'Loading…'
        : phase === 'offline'
          ? `Offline${pending ? ` · ${pending} waiting` : ''}`
          : phase === 'error'
            ? 'Can’t reach GitHub'
            : 'Up to date';
  return (
    <span
      title={label}
      className={cx(
        'size-1.5 flex-none rounded-full',
        phase === 'idle' && 'bg-[#40C057]',
        (phase === 'syncing' || phase === 'loading' || phase === 'starting') &&
          'animate-pulse bg-[#FAB005]',
        (phase === 'offline' || phase === 'error') && 'bg-danger',
      )}
    />
  );
}

function SaveView({
  save,
  onRetry,
  onHold,
}: {
  save: SaveState;
  onRetry: () => void;
  onHold: () => void;
}) {
  if (save.phase === 'saving')
    return (
      <Centered>
        <Spinner />
        <p className="text-[13px] text-ink-2">Saving to your library…</p>
      </Centered>
    );
  if (save.phase === 'error')
    return (
      <Centered>
        <AlertTriangle size={20} className="text-danger" />
        <div className="max-w-[400px] text-center">
          <p className="text-[13.5px] font-medium">Not saved to GitHub yet</p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">
            {friendly(save.text)} It’s kept here and goes out the next time you open this.
          </p>
        </div>
        <Button size="sm" onClick={onRetry}>
          Try again
        </Button>
      </Centered>
    );
  return (
    <div onMouseEnter={onHold} className="flex flex-1 flex-col">
      <Centered>
        <span className="grid size-9 place-items-center rounded-full bg-[color-mix(in_oklab,#40C057_16%,transparent)] text-[#2F9E44]">
          <Check size={18} strokeWidth={2.4} />
        </span>
        <p className="text-[14px] font-medium">{save.text}</p>
        {save.open && (
          <Button size="sm" variant="ghost" onClick={save.open}>
            Open in the app <ExternalLink size={13} />
          </Button>
        )}
      </Centered>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-[12.5px] font-medium text-ink">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-[11.5px] leading-relaxed text-ink-3">{hint}</span>}
    </label>
  );
}

const inputCls =
  'h-8 w-full rounded-md bg-surface-2 px-2.5 font-mono text-[12.5px] text-ink outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-line-strong';

function Setup({ onConnected }: { onConnected: (c: Connection, token: string) => void }) {
  const [repo, setRepo] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPublic, setIsPublic] = useState(false);
  const [owner, name] = repo
    .trim()
    .replace(/^https?:\/\/github\.com\//, '')
    .replace(/\.git$/, '')
    .split('/');
  const valid = !!owner && !!name && token.trim().length > 20;

  async function go(force = false) {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const t = token.trim();
      const remote = new GitHubRemote({ owner: owner!, repo: name!, token: t });
      const access = await remote.checkAccess();
      if (!access.canWrite)
        throw new Error(
          'This token can read the repository but not write to it. Give it “Contents: Read and write”.',
        );
      if (access.empty)
        throw new Error(
          'This repository is empty. Connect it in the app first — the app sets up the library.',
        );
      if (!access.private && !force) {
        setIsPublic(true);
        return;
      }
      const c: Connection = {
        mode: 'github',
        owner: owner!,
        repo: name!,
        branch: access.defaultBranch,
        tokenStorage: 'local',
      };
      await setStored({ conn: c, token: t });
      onConnected(c, t);
    } catch (e) {
      const msg = (e as Error).message;
      setError(
        /401|Bad credentials/i.test(msg)
          ? 'GitHub rejected the token. Check that it was copied fully and hasn’t expired.'
          : /404|Not Found/i.test(msg)
            ? 'Repository not found — check the name, and that the token has access to it.'
            : msg,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-4 px-5 py-5"
      onSubmit={(e) => {
        e.preventDefault();
        void go();
      }}
    >
      <div>
        <h1 className="text-[15px] font-semibold">Connect your library</h1>
        <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">
          Use the same private repository and fine-grained token as the app. The token stays in this
          browser’s extension storage and is only ever sent to GitHub.
        </p>
      </div>
      <Field label="Library repository">
        <input
          autoFocus
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          placeholder="your-github-name/readings-library"
          spellCheck={false}
          autoComplete="off"
          className={inputCls}
        />
      </Field>
      <Field
        label="Access token"
        hint={
          <>
            Fine-grained, for just that repository, with “Contents: Read and write”.{' '}
            <a
              href="https://github.com/settings/personal-access-tokens/new"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-ink-2 underline-offset-2 hover:underline"
            >
              Make one on GitHub
            </a>
          </>
        }
      >
        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="github_pat_…"
          spellCheck={false}
          autoComplete="off"
          className={inputCls}
        />
      </Field>
      {error && (
        <p className="rounded-md bg-[color-mix(in_oklab,#d1453b_10%,transparent)] px-3 py-2 text-[12.5px] text-danger">
          {error}
        </p>
      )}
      {isPublic ? (
        <div className="rounded-md bg-surface-2 px-3 py-2.5 text-[12.5px] leading-relaxed">
          <p className="font-medium">This repository is public.</p>
          <p className="text-ink-2">Anyone could read your library and notes.</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="danger" type="button" onClick={() => void go(true)}>
              Connect anyway
            </Button>
            <Button size="sm" type="button" onClick={() => setIsPublic(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="primary" type="submit" disabled={!valid || busy} className="w-full">
          {busy ? <Spinner /> : <KeyRound size={14} />} Connect
        </Button>
      )}
    </form>
  );
}

function SettingsPanel({
  conn,
  appUrl,
  onAppUrl,
  onDisconnect,
  onBack,
}: {
  conn: Connection;
  appUrl: string;
  onAppUrl: (u: string) => void;
  onDisconnect: () => void;
  onBack: () => void;
}) {
  const [url, setUrl] = useState(appUrl);
  const prefs = useStore((s) => s.prefs);
  const setPrefs = useStore((s) => s.setPrefs);
  const [oa, setOa] = useState(prefs.openAlexKey ?? '');
  const firefox = navigator.userAgent.includes('Firefox');
  return (
    <div className="space-y-4 overflow-y-auto px-5 py-4">
      <button
        onClick={onBack}
        className="-ml-1 inline-flex items-center gap-1 rounded-md px-1 text-[12.5px] text-ink-2 hover:text-ink"
      >
        <ArrowLeft size={13} /> Back
      </button>
      <Field label="Library">
        <div className="font-mono text-[12.5px] text-ink-2">
          {conn.mode === 'github'
            ? `${conn.owner}/${conn.repo} · ${conn.branch ?? 'main'}`
            : 'Demo library'}
        </div>
      </Field>
      <Field
        label="App address"
        hint="Where the app runs (npm run app). “Open in the app” goes here."
      >
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={() => onAppUrl(url.trim())}
          spellCheck={false}
          className={inputCls}
        />
      </Field>
      <Field
        label="OpenAlex key (optional)"
        hint="Same as in the app’s Settings: venues, DOIs and references for papers."
      >
        <input
          value={oa}
          onChange={(e) => setOa(e.target.value)}
          onBlur={() => setPrefs({ openAlexKey: oa.trim() || undefined })}
          spellCheck={false}
          className={inputCls}
        />
      </Field>
      <Field label="Shortcut">
        <div className="text-[12.5px] text-ink-2">
          <kbd className="rounded-sm bg-surface-3 px-1 font-mono text-[11.5px]">Alt</kbd> +{' '}
          <kbd className="rounded-sm bg-surface-3 px-1 font-mono text-[11.5px]">Shift</kbd> +{' '}
          <kbd className="rounded-sm bg-surface-3 px-1 font-mono text-[11.5px]">S</kbd> opens this.
          Change it in{' '}
          {firefox ? 'Add-ons › ⚙ › Manage Extension Shortcuts' : 'chrome://extensions/shortcuts'}.
        </div>
      </Field>
      <div className="border-t border-line pt-3">
        <button
          onClick={onDisconnect}
          className="focus-ring h-7 rounded-md px-2.5 text-[12.5px] font-medium text-danger hover:bg-[color-mix(in_oklab,#d1453b_10%,transparent)]"
        >
          Disconnect and forget the token
        </button>
      </div>
    </div>
  );
}

export function Logo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className="flex-none">
      <rect width="64" height="64" rx="10" fill="#2F6AA8" />
      <g transform="rotate(-8 32 32)">
        <rect x="17" y="14" width="26" height="34" rx="3" fill="#FCFCFA" />
        <path d="M35 14h5A3 3 0 0 1 43 17V22z" fill="#DEDCD6" />
        <rect x="22" y="22" width="13" height="2.6" rx="1" fill="#845EF7" />
        <rect x="22" y="28" width="16" height="2.6" rx="1" fill="#CBC9C2" />
        <rect x="22" y="34" width="11" height="2.6" rx="1" fill="#CBC9C2" />
      </g>
      <circle cx="47" cy="45" r="7" fill="#FAB005" stroke="#2F6AA8" strokeWidth="3" />
    </svg>
  );
}
