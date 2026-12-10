// Phase 5A: the hub desk's local storage for working through connection
// drops. Two things are kept in IndexedDB, both encrypted with AES-GCM:
//   - "ops":   visit changes (check-in, vitals, history, ready, discharge)
//              waiting to be sent; each has its own operation id, so the
//              server applies it once however often it is replayed.
//   - "cache": the last desk the server returned, to show while offline.
// The key is a non-extractable WebCrypto key: page scripts can use it but
// cannot read it out. This stops casual reading of the browser's storage
// files; it does not protect against someone using this same signed-in
// browser profile. Everything is deleted on sign-out.

const dbName = "hub-desk";
const dbVersion = 1;
const stores = ["keys", "ops", "cache"];

const request = (idbRequest) =>
  new Promise((resolve, reject) => {
    idbRequest.onsuccess = () => resolve(idbRequest.result);
    idbRequest.onerror = () => reject(idbRequest.error);
  });

let dbPromise = null;
const openDb = () => {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined" || !globalThis.crypto?.subtle) {
        reject(new Error("Offline storage is not available in this browser"));
        return;
      }
      const opening = indexedDB.open(dbName, dbVersion);
      opening.onupgradeneeded = () => {
        const db = opening.result;
        if (!db.objectStoreNames.contains("keys")) db.createObjectStore("keys");
        if (!db.objectStoreNames.contains("ops")) db.createObjectStore("ops", { keyPath: "opId" });
        if (!db.objectStoreNames.contains("cache")) db.createObjectStore("cache");
      };
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    }).catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
};

const withStore = async (name, mode, action) => {
  const db = await openDb();
  const transaction = db.transaction(name, mode);
  const result = await action(transaction.objectStore(name));
  await new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
  return result;
};

let keyPromise = null;
const getKey = () => {
  if (!keyPromise) {
    keyPromise = (async () => {
      const existing = await withStore("keys", "readonly", (store) => request(store.get("main")));
      if (existing) return existing;
      const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
        "encrypt",
        "decrypt",
      ]);
      await withStore("keys", "readwrite", (store) => request(store.put(key, "main")));
      return key;
    })().catch((error) => {
      keyPromise = null;
      throw error;
    });
  }
  return keyPromise;
};

const encrypt = async (value) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await getKey(),
    new TextEncoder().encode(JSON.stringify(value))
  );
  return { iv, data };
};

const decrypt = async ({ iv, data }) => {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await getKey(), data);
  return JSON.parse(new TextDecoder().decode(plain));
};

// Saves or replaces one queued operation. `entry` = { op, staffId, status,
// error, createdAt }; only `opId` and `createdAt` stay readable for ordering.
export const saveOp = async (entry) => {
  const sealed = await encrypt(entry);
  await withStore("ops", "readwrite", (store) =>
    request(store.put({ opId: entry.op.opId, createdAt: entry.createdAt, ...sealed }))
  );
};

export const listOps = async () => {
  const rows = await withStore("ops", "readonly", (store) => request(store.getAll()));
  const entries = [];
  for (const row of rows.sort((first, second) => first.createdAt - second.createdAt)) {
    try {
      entries.push(await decrypt(row));
    } catch {
      // Unreadable (key was reset): it cannot be sent, so drop it.
      await removeOp(row.opId);
    }
  }
  return entries;
};

export const removeOp = (opId) =>
  withStore("ops", "readwrite", (store) => request(store.delete(opId)));

export const saveDeskCache = async (desk) => {
  const sealed = await encrypt(desk);
  await withStore("cache", "readwrite", (store) => request(store.put(sealed, "desk")));
};

export const loadDeskCache = async () => {
  const row = await withStore("cache", "readonly", (store) => request(store.get("desk")));
  if (!row) return null;
  try {
    return await decrypt(row);
  } catch {
    return null;
  }
};

// Sign-out: delete the queue, the cached desk and the key.
export const clearOfflineData = async () => {
  try {
    const db = await openDb();
    const transaction = db.transaction(stores, "readwrite");
    for (const name of stores) transaction.objectStore(name).clear();
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    keyPromise = null;
  }
};

export const offlineStorageAvailable = () =>
  typeof indexedDB !== "undefined" && Boolean(globalThis.crypto?.subtle);
