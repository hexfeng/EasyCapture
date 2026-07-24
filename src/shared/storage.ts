const DB_NAME = "easycapture";
const STORE_NAME = "blobs";
const DB_VERSION = 1;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IDB_OPEN_FAILED"));
  });
}

async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const request = run(transaction.objectStore(STORE_NAME));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IDB_REQUEST_FAILED"));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => reject(transaction.error ?? new Error("IDB_TRANSACTION_FAILED"));
  });
}

export function putBlob(key: string, blob: Blob): Promise<IDBValidKey> {
  return transact("readwrite", (store) => store.put(blob, key));
}

export async function getBlob(key: string): Promise<Blob> {
  const blob = await transact<Blob | undefined>("readonly", (store) => store.get(key));
  if (!(blob instanceof Blob)) throw new Error("BLOB_NOT_FOUND");
  return blob;
}

export function deleteBlob(key: string): Promise<undefined> {
  return transact("readwrite", (store) => store.delete(key)) as Promise<undefined>;
}

export function clearBlobs(): Promise<undefined> {
  return transact("readwrite", (store) => store.clear()) as Promise<undefined>;
}
