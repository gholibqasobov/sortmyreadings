import type { Connection } from '@web/lib/config';

/** The WebExtension API: `browser` in Firefox, `chrome` in Chrome (both promise-based in MV3). */
export const ext: typeof chrome =
  (globalThis as unknown as { browser?: typeof chrome }).browser ?? chrome;

/** What the extension keeps in its own storage (never synced, never sent anywhere). */
export interface Stored {
  conn?: Connection;
  token?: string;
  /** Where the app runs (`npm run app`), for "Open in app". */
  appUrl?: string;
  /** Keys of everything in the library, for the "✓ saved" badge. */
  savedKeys?: string[];
  savedAt?: number;
}

export const DEFAULT_APP_URL = 'http://localhost:5180/';

export async function getStored<K extends keyof Stored>(...keys: K[]): Promise<Pick<Stored, K>> {
  return (await ext.storage.local.get(keys)) as Pick<Stored, K>;
}

export async function setStored(v: Partial<Stored>): Promise<void> {
  await ext.storage.local.set(v);
}

/** A capture asked for from the context menu, handed to the popup. */
export interface Capture {
  url: string;
  /** The tab the page is open in (to read its title/meta), when saving the page itself. */
  tabId?: number;
  at: number;
}
