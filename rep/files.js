/* ============================================================
LSA FILES v1 · IndexedDB-хранилище файлов (PDF / аудио / фото)
для модулей Академии и глав мануала
============================================================ */
(() => {
'use strict';
const DB_NAME = 'lsa_files', STORE = 'files', VER = 1;
function openDB(){
  return new Promise((res, rej) => {
    const rq = indexedDB.open(DB_NAME, VER);
    rq.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    rq.onsuccess = e => res(e.target.result);
    rq.onerror = e => rej(e.target.error);
  });
}
async function put(rec){
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(rec);
    tx.oncomplete = () => res();
    tx.onerror = e => rej(e.target.error);
  });
}
async function get(id){
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readonly');
    const rq = tx.objectStore(STORE).get(id);
    rq.onsuccess = () => res(rq.result || null);
    rq.onerror = e => rej(e.target.error);
  });
}
async function del(id){
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => res();
    tx.onerror = e => rej(e.target.error);
  });
}
const urlCache = {};
async function url(id){
  if (urlCache[id]) return urlCache[id];
  const rec = await get(id);
  if (!rec) return null;
  const u = URL.createObjectURL(rec.blob);
  urlCache[id] = u;
  return u;
}
async function addFile(file){
  if (!(file.type.includes('pdf') || file.type.includes('audio') || file.type.startsWith('image/')))
    return { ok: false, err: 'Можно загружать PDF, аудио и изображения' };
  if (file.size > 25 * 1024 * 1024) return { ok: false, err: 'Файл больше 25 МБ' };
  const id = 'F-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  await put({ id, name: file.name, type: file.type, size: file.size, blob: file, createdAt: Date.now() });
  return { ok: true, meta: { id, name: file.name, type: file.type, size: file.size } };
}
function fmtSize(b){ return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
window.LSAFiles = { addFile, get, del, url, fmtSize };
})();