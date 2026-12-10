// Photos and booth state live in IndexedDB on this laptop, so a refresh, crash or
// lost Wi-Fi never loses anything.
//
// photo record: { id, event, session, createdAt, blob, thumb (blob), w, h, kind: 'photo'|'grid',
//                 status: 'processing'|'pending'|'uploaded'|'local', fileUrl, folderUrl, tries }

const DB = 'laipaizhao', VER = 1;
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('photos')) d.createObjectStore('photos', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    let out;
    const r = fn(s);
    if (r) r.onsuccess = () => (out = r.result);
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export const putPhoto = p => tx('photos', 'readwrite', s => s.put(p));
export const getPhoto = id => tx('photos', 'readonly', s => s.get(id));
export const deletePhoto = id => tx('photos', 'readwrite', s => s.delete(id));
export const allPhotos = async () => ((await tx('photos', 'readonly', s => s.getAll())) || []).sort((a, b) => b.createdAt - a.createdAt);
export async function updatePhoto(id, patch) {
  const p = await getPhoto(id); if (!p) return null;
  Object.assign(p, patch); await putPhoto(p); return p;
}

export const kvGet = k => tx('kv', 'readonly', s => s.get(k));
export const kvSet = (k, v) => tx('kv', 'readwrite', s => s.put(v, k));
export const kvDel = k => tx('kv', 'readwrite', s => s.delete(k));

export const newId = (n = 10) => {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789', b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, x => a[x % a.length]).join('');
};
