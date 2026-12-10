import Dexie, { type Table } from 'dexie';
import type { BaseFiles, MemoryRemoteState, Op, Persistence } from '@smr/core';

interface KV {
  key: string;
  value: unknown;
}

class SmrDB extends Dexie {
  kv!: Table<KV, string>;
  blobs!: Table<{ key: string; bytes: Uint8Array; at: number }, string>;
  constructor() {
    super('sortmyreadings');
    this.version(1).stores({ kv: 'key', blobs: 'key, at' });
  }
}

export const db = new SmrDB();

/** Engine snapshot + outbox, namespaced per library (so demo and real data never mix). */
export function dexiePersistence(ns: string): Persistence {
  const k = (name: string) => `${ns}:${name}`;
  return {
    async load() {
      const [base, pending] = await Promise.all([db.kv.get(k('base')), db.kv.get(k('pending'))]);
      return {
        base: (base?.value as BaseFiles | undefined) ?? null,
        pending: (pending?.value as Op[] | undefined) ?? [],
      };
    },
    async saveBase(base) {
      await db.kv.put({ key: k('base'), value: base });
    },
    async savePending(pending) {
      await db.kv.put({ key: k('pending'), value: pending });
    },
  };
}

export async function loadDemoState(): Promise<MemoryRemoteState | null> {
  return ((await db.kv.get('demo:remote'))?.value as MemoryRemoteState | undefined) ?? null;
}

export async function saveDemoState(s: MemoryRemoteState) {
  await db.kv.put({ key: 'demo:remote', value: s });
}

export async function clearNamespace(ns: string) {
  await db.kv.bulkDelete([`${ns}:base`, `${ns}:pending`]);
  if (ns === 'demo') await db.kv.delete('demo:remote');
}

/** Cache of fetched binaries (PDFs, images) — keyed by URL or repo path. */
export const blobCache = {
  async get(key: string): Promise<Uint8Array | undefined> {
    return (await db.blobs.get(key))?.bytes;
  },
  async put(key: string, bytes: Uint8Array) {
    await db.blobs.put({ key, bytes, at: Date.now() });
  },
};
