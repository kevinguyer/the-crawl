/** Tiny key-value store on IndexedDB. Saves live in the browser; there is no server. */

const DB_NAME = 'the-crawl';
const STORE = 'kv';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open browser storage.'));
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? new Error('Browser storage failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('Browser storage was aborted.'));
    });
  } finally {
    db.close();
  }
}

export function kvGet(key: string): Promise<string | undefined> {
  return run<string | undefined>('readonly', (s) => s.get(key));
}

export async function kvSet(key: string, value: string): Promise<void> {
  await run('readwrite', (s) => s.put(value, key));
}

export async function kvDelete(key: string): Promise<void> {
  await run('readwrite', (s) => s.delete(key));
}
