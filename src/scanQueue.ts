// Scans waiting to be saved, kept on the device (IndexedDB) so they survive a reload, the app being closed, or iOS
// killing the tab. A record is written once the frames are ready and deleted once the items are saved (or the person
// dismisses a failed scan). If IndexedDB isn't available (private mode), scans still run, they just don't survive a restart.

export type PendingScan = {
  id: number;
  uid: string;
  mode: "video" | "pile" | "receipt";
  images: string[]; // base64 JPEGs sent to rail-ai
  startedAt: number;
};

const DB = "rail-scans", STORE = "pending";

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(req.result ?? null); };
      tx.onerror = tx.onabort = () => { db.close(); resolve(null); };
    } catch { db.close(); resolve(null); }
  });
}

export const savePending = (s: PendingScan) => run("readwrite", (st) => st.put(s)).then(() => undefined);
export const clearPending = (id: number) => run("readwrite", (st) => st.delete(id)).then(() => undefined);
export const pendingFor = async (uid: string) => ((await run("readonly", (st) => st.getAll())) as PendingScan[] | null ?? []).filter((s) => s.uid === uid);
