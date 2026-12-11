/**
 * Background: keeps the toolbar badge honest ("✓" on pages already in the library) and wires the
 * context menu. It reads the library only to know what's saved; it never commits anything —
 * saving happens in the popup, which owns the outbox.
 */
import { GitHubRemote, SyncEngine, type Persistence } from '@smr/core';
import { dexiePersistence } from '@web/lib/persistence';
import { libraryKey } from '@web/lib/config';
import { ext, getStored, setStored, type Capture } from './ext';
import { keyForUrl, savedKeys } from './capture';

// ---- "✓ saved" badge -------------------------------------------------------------------------

let keys: Promise<Set<string>> | null = null;
const loadKeys = () => (keys ??= getStored('savedKeys').then((s) => new Set(s.savedKeys ?? [])));

async function badge(tabId: number, url: string | undefined) {
  const key = keyForUrl(url);
  const saved = !!key && (await loadKeys()).has(key);
  await ext.action.setBadgeText({ tabId, text: saved ? '✓' : '' });
  if (saved) await ext.action.setBadgeBackgroundColor({ tabId, color: '#2F9E44' });
  await ext.action.setTitle({
    tabId,
    title: saved ? 'Already in your library — click to see where' : 'Save to SortMyReadings',
  });
}

async function badgeAll() {
  for (const t of await ext.tabs.query({}))
    if (t.id !== undefined) await badge(t.id, t.url).catch(() => {});
}

ext.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === 'complete') void badge(tabId, tab.url).catch(() => {});
});
ext.tabs.onActivated.addListener(({ tabId }) => {
  void ext.tabs
    .get(tabId)
    .then((t) => badge(tabId, t.url))
    .catch(() => {});
});

ext.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.savedKeys) {
    keys = Promise.resolve(new Set((changes.savedKeys.newValue as string[] | undefined) ?? []));
    void badgeAll();
  }
  if (changes.conn || changes.token) void refreshLibrary();
});

// ---- library refresh (what's saved, as of now) -----------------------------------------------

let refreshing: Promise<void> | null = null;

/** Fetch what changed in the library repo and recompute the saved keys. Read-only. */
function refreshLibrary(): Promise<void> {
  return (refreshing ??= (async () => {
    const { conn, token } = await getStored('conn', 'token');
    if (conn?.mode !== 'github' || !token || !conn.owner || !conn.repo) return;
    const shared = dexiePersistence(libraryKey(conn));
    // Shares the popup's cache (so the popup opens with fresh data) but never its outbox.
    const readOnly: Persistence = {
      load: async () => ({ base: (await shared.load()).base, pending: [] }),
      saveBase: (b) => shared.saveBase(b),
      savePending: async () => {},
    };
    const engine = new SyncEngine({
      remote: new GitHubRemote({
        owner: conn.owner,
        repo: conn.repo,
        token,
        ...(conn.branch ? { branch: conn.branch } : {}),
      }),
      persistence: readOnly,
    });
    try {
      await engine.start();
      if (engine.syncStatus.phase === 'idle')
        await setStored({ savedKeys: savedKeys(engine.data), savedAt: Date.now() });
    } finally {
      engine.dispose();
    }
  })().finally(() => (refreshing = null)));
}

ext.alarms.onAlarm.addListener((a) => {
  if (a.name === 'refresh') void refreshLibrary().catch(() => {});
});

function startup() {
  void ext.alarms.create('refresh', { periodInMinutes: 30 });
  void refreshLibrary().catch(() => {});
  void badgeAll();
}

// ---- context menu ----------------------------------------------------------------------------

ext.runtime.onInstalled.addListener(() => {
  void ext.contextMenus.removeAll().then(() => {
    ext.contextMenus.create({
      id: 'save-link',
      title: 'Save link to SortMyReadings',
      contexts: ['link'],
    });
    ext.contextMenus.create({
      id: 'save-page',
      title: 'Save this page to SortMyReadings',
      contexts: ['page'],
    });
  });
  startup();
});
ext.runtime.onStartup.addListener(startup);

ext.contextMenus.onClicked.addListener((info, tab) => {
  const page = info.menuItemId === 'save-page';
  const url = page ? (tab?.url ?? info.pageUrl) : info.linkUrl;
  if (!url) return;
  const capture: Capture = {
    url,
    ...(page && tab?.id !== undefined ? { tabId: tab.id } : {}),
    at: Date.now(),
  };
  // Hand the link to the popup, then open it — synchronously, while this still counts as the
  // user's click (Firefox requires that). Where the popup can't open, use a small window.
  void ext.storage.session.set({ capture });
  let opening: Promise<void>;
  try {
    opening = ext.action.openPopup();
  } catch (e) {
    opening = Promise.reject(e);
  }
  opening.catch(() => {
    void ext.storage.session.remove('capture');
    const q = new URLSearchParams({
      url,
      ...(capture.tabId !== undefined ? { tab: String(capture.tabId) } : {}),
    });
    void ext.windows.create({
      url: ext.runtime.getURL(`popup.html?${q}`),
      type: 'popup',
      width: 580,
      height: 660,
    });
  });
});
