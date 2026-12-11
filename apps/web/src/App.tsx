import { Suspense, lazy, useEffect, useState } from 'react';
import { Tooltip } from 'radix-ui';
import { useStore } from './lib/store';
import { useRoute } from './lib/router';
import { useEnrichQueue } from './lib/enrich';
import { Shell } from './components/Shell';
import { AddDialog } from './components/AddDialog';
import { CommandPalette, Toaster } from './components/CommandPalette';
import { Spinner } from './components/ui';
import { LibraryView } from './views/Library';
import { InboxView } from './views/Inbox';
import { ItemPage } from './views/ItemPage';
import { QueueView } from './views/Queue';
import { SettingsView } from './views/Settings';
import { Welcome } from './views/Welcome';

// The reader carries pdf.js (~2 MB) — load it only when something is opened.
const AtlasView = lazy(() => import('./atlas/Atlas').then((m) => ({ default: m.AtlasView })));
const ReaderView = lazy(() => import('./views/Reader').then((m) => ({ default: m.ReaderView })));

/** Text passed in the address bar, e.g. by a “Save to SortMyReadings” bookmarklet: ?url=… */
function takeSharedText(): string | null {
  const p = new URLSearchParams(location.search);
  const shared = [p.get('url'), p.get('text'), p.get('title')].filter(Boolean).join('\n').trim();
  if (!shared) return null;
  history.replaceState(null, '', location.pathname + location.hash);
  return shared;
}

let booted = false;

export function App() {
  const connection = useStore((s) => s.connection);
  const engine = useStore((s) => s.engine);
  const [booting, setBooting] = useState(!!connection);

  useEffect(() => {
    if (booted) return; // StrictMode runs effects twice in dev
    booted = true;
    const shared = takeSharedText();
    const c = useStore.getState().connection;
    if (!c) {
      if (shared) sessionStorage.setItem('smr.pendingShare', shared);
      return;
    }
    useStore
      .getState()
      .connect(c)
      .catch((e: Error) => {
        // e.g. the session-only token is gone: ask to connect again.
        useStore.setState({ connection: null });
        localStorage.setItem('smr.lastRepo', c.owner && c.repo ? `${c.owner}/${c.repo}` : '');
        useStore.getState().toast({ text: e.message, tone: 'error' });
      })
      .finally(() => {
        setBooting(false);
        const pending = shared ?? sessionStorage.getItem('smr.pendingShare');
        sessionStorage.removeItem('smr.pendingShare');
        if (pending && useStore.getState().engine) useStore.getState().openAdd(pending);
      });
  }, []);

  return (
    <Tooltip.Provider delayDuration={350}>
      {!connection ? (
        <Welcome />
      ) : booting && !engine ? (
        <div className="grid h-full place-items-center">
          <Spinner size={22} />
        </div>
      ) : (
        <Connected />
      )}
      <Toaster />
    </Tooltip.Provider>
  );
}

function Connected() {
  const route = useRoute();
  useEnrichQueue();
  let view;
  switch (route.name) {
    case 'inbox':
      view = <InboxView />;
      break;
    case 'queue':
      view = <QueueView />;
      break;
    case 'atlas':
      view = (
        <Suspense fallback={<Loading />}>
          <AtlasView view={route.view} {...(route.around ? { around: route.around } : {})} />
        </Suspense>
      );
      break;
    case 'settings':
      view = <SettingsView />;
      break;
    case 'item':
      view = <ItemPage id={route.id} tab={route.tab} />;
      break;
    case 'read':
      view = (
        <Suspense fallback={<Loading />}>
          <ReaderView id={route.id} at={route.at} />
        </Suspense>
      );
      break;
    default:
      view = <LibraryView node={route.node} />;
  }
  return (
    <>
      {route.name === 'read' ? (
        <div className="h-full">{view}</div>
      ) : (
        <Shell route={route}>{view}</Shell>
      )}
      <AddDialog />
      <CommandPalette />
    </>
  );
}

function Loading() {
  return (
    <div className="grid h-full place-items-center">
      <Spinner />
    </div>
  );
}
