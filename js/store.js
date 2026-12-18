// Storage: IndexedDB -> localStorage -> memory. Debounced autosave. Schema v1.0.
// University-computer mode (settings.mws_hint): tab-only sessionStorage instead, so progress disappears when the tab closes.
// D8 hold: no learner_code is generated or stored (the schema leaves it optional/absent).
export const FORMAT = 'learning-pwa-progress', SCHEMA = '1.0';
const DB = 'learning-pwa', LSKEY = 'lp:state:v1';
export function defaults(appVersion) {
  return { format: FORMAT, schema_version: SCHEMA, app_version: appVersion, rev: 0, saved_at: null,
    settings: { module_path_id: null, storage_note_seen: false, mws_hint: false, motion: 'device', first_run_done: false },
    position: null, steps: {}, mastery: {}, diagnostics: {}, survey: {}, review_queue: [], time_by_concept: {} };
}
const listeners = new Set();
export const status = { backend: 'none', lastSaved: null, saving: false, error: null, readOnly: false, persisted: null, fileSaved: null };
export const onStatus = (fn) => listeners.add(fn);
const emit = () => listeners.forEach(f => f(status));

function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('handles'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
const sess = {
  get() { try { const v = sessionStorage.getItem(LSKEY); return v ? JSON.parse(v) : null; } catch { return null; } },
  set(v) { sessionStorage.setItem(LSKEY, JSON.stringify(v)); },
  ok() { try { sessionStorage.setItem('lp:probe', '1'); sessionStorage.removeItem('lp:probe'); return true; } catch { return false; } }
};
let persistentBackend = 'memory';
export const isSessionOnly = () => status.backend === 'session';
// Remove this app's saved progress from the persistent stores (IndexedDB and localStorage).
async function wipePersistent() {
  try { if (db) await tx(db, 'kv', 'readwrite', s => s.delete('state')); } catch {}
  try { if (db) await tx(db, 'handles', 'readwrite', s => s.delete('progress')); } catch {}
  try { localStorage.removeItem(LSKEY); } catch {}
}
async function readPersistent() {
  let v = null;
  if (persistentBackend === 'idb') v = await backends.idb.get().catch(() => null);
  if (!v) { try { const t = localStorage.getItem(LSKEY); if (t) v = JSON.parse(t); } catch {} }
  return v;
}
// Switch between persistent storage and tab-only session storage (University computer tick).
async function switchSessionOnly(on) {
  if (on && status.backend !== 'session') {
    if (sess.ok()) {
      if (current) { try { sess.set(current); } catch {} }
      await wipePersistent();
      status.backend = 'session';
    }
  } else if (!on && status.backend === 'session') {
    status.backend = persistentBackend;
    if (current) { try { await backends[persistentBackend].set(current); } catch {} }
    try { sessionStorage.removeItem(LSKEY); } catch {}
  }
  emit();
}
const tx = (db, store, mode, fn) => new Promise((res, rej) => {
  const t = db.transaction(store, mode); const r = fn(t.objectStore(store));
  t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
});
let db = null, mem = null;
const backends = {
  idb: { async get() { return tx(db, 'kv', 'readonly', s => s.get('state')); }, async set(v) { await tx(db, 'kv', 'readwrite', s => s.put(v, 'state')); } },
  ls: { async get() { const v = localStorage.getItem(LSKEY); return v ? JSON.parse(v) : null; }, async set(v) { localStorage.setItem(LSKEY, JSON.stringify(v)); } },
  memory: { async get() { return mem; }, async set(v) { mem = structuredClone(v); } },
  session: { async get() { return sess.get(); }, async set(v) { sess.set(v); } }
};
export async function initStore() {
  const force = new URLSearchParams(location.search).get('force-storage');
  if (!force || force === 'idb') { try { if (force !== 'ls') { db = await idbOpen(); await backends.idb.get(); status.backend = 'idb'; } } catch (e) { db = null; } }
  if (status.backend === 'none' && force !== 'memory') { try { localStorage.setItem('lp:probe', '1'); localStorage.removeItem('lp:probe'); status.backend = 'ls'; } catch (e) {} }
  if (status.backend === 'none') status.backend = 'memory';
  persistentBackend = status.backend;
  // Tab-only copy first: a University-computer session keeps its progress across reloads of the same tab only.
  const sv = sess.get();
  if (sv && sv.settings?.mws_hint) {
    status.backend = 'session';
    await wipePersistent();
    emit();
    return sv;
  }
  const saved = await readPersistent();
  if (saved && saved.settings?.mws_hint && sess.ok()) {
    // The tick was saved persistently by an earlier version: move it into this tab and clear the persistent copy.
    try { sess.set(saved); status.backend = 'session'; await wipePersistent(); } catch {}
  }
  emit();
  return saved;
}
export async function getHandle() { if (!db) return null; try { return await tx(db, 'handles', 'readonly', s => s.get('progress')); } catch { return null; } }
export async function setHandle(hd) { if (db) try { await tx(db, 'handles', 'readwrite', s => s.put(hd, 'progress')); } catch {} }

export function setSessionOnly(on) { clearTimeout(timer); const p = chain.then(() => switchSessionOnly(on), () => switchSessionOnly(on)); chain = p.then(() => {}, () => {}); return p; }
let timer = null, current = null;
export function bind(state) { current = state; }
export function save(immediate = false) {
  if (status.readOnly) return;
  clearTimeout(timer);
  status.saving = true; emit();
  timer = setTimeout(flush, immediate ? 0 : 300);
}
// Writes are serialised, so a slow write to persistent storage can never land after the
// persistent copy has been cleared for University-computer (session-only) mode.
let chain = Promise.resolve();
export function flush() { chain = chain.then(doFlush, doFlush); return chain; }
async function doFlush() {
  if (!current || status.readOnly) return;
  current.rev++; current.saved_at = new Date().toISOString();
  try { await backends[status.backend].set(current); status.lastSaved = current.saved_at; status.error = null; }
  catch (e) {
    status.error = String(e);
    if (status.backend === 'session') { status.backend = 'memory'; return doFlush(); }
    if (status.backend !== 'memory') { status.backend = status.backend === 'idb' ? 'ls' : 'memory'; return doFlush(); }
  }
  if (status.backend === 'session') await wipePersistent();
  status.saving = false; emit();
}
export async function clearAll() { try { sessionStorage.removeItem(LSKEY); } catch {} try { if (db) await tx(db, 'kv', 'readwrite', s => s.delete('state')); } catch {} try { localStorage.removeItem(LSKEY); } catch {} mem = null; }
export async function persist(ask) {
  if (!navigator.storage?.persisted) { status.persisted = 'unavailable'; emit(); return; }
  let p = await navigator.storage.persisted();
  if (!p && (ask || navigator.userAgentData)) p = await navigator.storage.persist().catch(() => false);
  status.persisted = p ? 'granted' : 'not-granted'; emit();
}
export function tabGuard(onReadOnly, onTakeover) {
  if (!('BroadcastChannel' in window)) return;
  const ch = new BroadcastChannel('learning-pwa'), id = Math.random().toString(36).slice(2);
  ch.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'hello' && !status.readOnly) ch.postMessage({ type: 'here', to: m.id });
    if (m.type === 'here' && m.to === id) { status.readOnly = true; emit(); onReadOnly(); }
    if (m.type === 'takeover' && m.id !== id) { status.readOnly = true; emit(); onReadOnly(); }
  };
  ch.postMessage({ type: 'hello', id });
  return () => { ch.postMessage({ type: 'takeover', id }); status.readOnly = false; emit(); onTakeover(); };
}
