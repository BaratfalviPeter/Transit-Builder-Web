/**
 * The reports written so far, kept in the browser (IndexedDB: the pictures
 * wouldn't fit beside the saved game) until the player empties the list.
 */

import type { Report } from './report';

const NAME = 'transit-builder-reports';
const STORE = 'reports';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const ask = indexedDB.open(NAME, 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore(STORE, { keyPath: 'at' });
    ask.onsuccess = () => resolve(ask.result);
    ask.onerror = () => reject(ask.error ?? new Error('indexedDB'));
  });
}

async function run<T>(mode: IDBTransactionMode, ask: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode), r = ask(t.objectStore(STORE));
      // (Only a finished transaction is on the disk.)
      t.oncomplete = () => resolve(r.result);
      t.onabort = () => reject(t.error ?? new Error('indexedDB'));
    });
  } finally {
    db.close();
  }
}

export const shelf = {
  /** All of them, the oldest first. */
  all: () => run<Report[]>('readonly', (s) => s.getAll()),
  put: (r: Report) => run('readwrite', (s) => s.put(r)),
  drop: (at: number) => run('readwrite', (s) => s.delete(at)),
  empty: () => run('readwrite', (s) => s.clear()),
};
