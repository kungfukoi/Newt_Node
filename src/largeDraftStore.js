// Keep one complete draft per editor window. Only publish its Web Storage
// pointer after the transaction commits, so reloads never point at a partial save.
let connection;
function database() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const request = window.indexedDB.open("newt-workspace-drafts", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("drafts", { keyPath: "sessionId" }).createIndex("updatedAt", "updatedAt");
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Workspace database is blocked"));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = undefined; };
      resolve(db);
    };
  }).catch(error => { connection = undefined; throw error; });
  return connection;
}

export async function writeLargeDraft(sessionId, revision, updatedAt, raw) {
  const db = await database();
  await new Promise((resolve, reject) => {
    const tx = db.transaction("drafts", "readwrite");
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error("Workspace draft write aborted"));
    const store = tx.objectStore("drafts");
    store.put({ sessionId, revision, updatedAt, raw });
    const cursor = store.index("updatedAt").openKeyCursor(null, "prev");
    let retained = 0;
    cursor.onsuccess = () => {
      const item = cursor.result;
      if (!item) return;
      if (++retained > 20) store.delete(item.primaryKey);
      item.continue();
    };
  });
}

export async function readLargeDraft(sessionId) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction("drafts").objectStore("drafts").get(sessionId);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
