(() => {
  const DATABASE_NAME = "snaptray";
  const DATABASE_VERSION = 2;
  const STORE_NAME = "snippets";
  let databasePromise;

  function openDatabase() {
    if (databasePromise) {
      return databasePromise;
    }

    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = (event) => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          const store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
          store.createIndex("capturedAt", "capturedAt");
        } else if (event.oldVersion < DATABASE_VERSION) {
          const store = request.transaction.objectStore(STORE_NAME);
          if (store.indexNames.contains("category")) {
            store.deleteIndex("category");
          }
          const cursorRequest = store.openCursor();
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) {
              return;
            }
            const record = cursor.value;
            if (Object.hasOwn(record, "category")) {
              delete record.category;
              cursor.update(record);
            }
            cursor.continue();
          };
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        databasePromise = undefined;
        reject(request.error || new Error("Could not open the local snippet library."));
      };
      request.onblocked = () => {
        databasePromise = undefined;
        reject(new Error("SnapTray storage is busy. Close other SnapTray tabs and try again."));
      };
    });
    return databasePromise;
  }

  async function create(input) {
    const record = {
      id: crypto.randomUUID(),
      imageBlob: input.imageBlob,
      sourceUrl: input.sourceUrl,
      sourceDomain: new URL(input.sourceUrl).hostname,
      capturedAt: input.capturedAt,
      selectionShape: input.selectionShape
    };
    const database = await openDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).add(record);
      transaction.oncomplete = resolve;
      transaction.onerror = () =>
        reject(transaction.error || new Error("Could not save this snippet."));
      transaction.onabort = () =>
        reject(transaction.error || new Error("Saving this snippet was cancelled."));
    });
    return {
      id: record.id,
      sourceUrl: record.sourceUrl,
      sourceDomain: record.sourceDomain,
      capturedAt: record.capturedAt,
      selectionShape: record.selectionShape
    };
  }

  async function list() {
    const database = await openDatabase();
    const records = await new Promise((resolve, reject) => {
      const request = database.transaction(STORE_NAME, "readonly")
        .objectStore(STORE_NAME)
        .getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error || new Error("Could not load saved snippets."));
    });
    return records.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  }

  async function count() {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(STORE_NAME, "readonly")
        .objectStore(STORE_NAME)
        .count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error || new Error("Could not count saved snippets."));
    });
  }

  async function remove(id) {
    if (typeof id !== "string" || !id) {
      throw new Error("The selected snippet could not be identified.");
    }
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);
      let found = false;
      request.onsuccess = () => {
        found = Boolean(request.result);
        if (found) {
          store.delete(id);
        }
      };
      transaction.oncomplete = () => resolve(found);
      transaction.onerror = () =>
        reject(transaction.error || new Error("Could not delete this snippet."));
      transaction.onabort = () =>
        reject(transaction.error || new Error("Deleting this snippet was cancelled."));
    });
  }

  self.SnapTrayStorage = { create, list, count, remove };
})();
