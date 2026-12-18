// Export / import of progress files. JSON.parse only, 1 MB cap, field whitelist, unknown major version rejected.
import { FORMAT, defaults, status, getHandle, setHandle } from './store.js';
const MAX = 1024 * 1024;
const TOP = ['format','schema_version','app_version','rev','saved_at','settings','position','steps','mastery','diagnostics','survey','review_queue','time_by_concept','learner_code'];
export const fsaAvailable = () => 'showSaveFilePicker' in window && ((navigator.userAgentData?.platform || navigator.platform || '').toLowerCase().includes('win') || new URLSearchParams(location.search).get('fsa') === 'force');
export function serialise(state) { const o = structuredClone(state); delete o.learner_code; return JSON.stringify(o, null, 1); }
export function fileName() { return `learning-progress-${new Date().toISOString().slice(0, 10)}.json`; }
export function download(state) {
  const blob = new Blob([serialise(state)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fileName();
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export async function saveToFile(state, again) {
  let hd = again ? await getHandle() : null;
  if (hd && (await hd.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await hd.requestPermission({ mode: 'readwrite' })) !== 'granted') hd = null;
  if (!hd) { hd = await window.showSaveFilePicker({ id: 'lp-progress', suggestedName: 'learning-progress.json', types: [{ description: 'Progress file', accept: { 'application/json': ['.json'] } }] }); await setHandle(hd); }
  const w = await hd.createWritable(); await w.write(serialise(state)); await w.close();
  status.fileSaved = { name: hd.name, at: new Date().toISOString() };
  return hd.name;
}
export async function pickFile() { const [hd] = await window.showOpenFilePicker({ id: 'lp-progress', types: [{ description: 'Progress file', accept: { 'application/json': ['.json'] } }] }); return hd.getFile(); }
export class ImportError extends Error {}
export async function parseFile(file, appVersion, known) {
  if (file.size > MAX) throw new ImportError('This file is too large to be a progress file from this app.');
  let o; try { o = JSON.parse(await file.text()); } catch { throw new ImportError("This file isn't a progress file from this app, or it is damaged."); }
  if (!o || typeof o !== 'object' || o.format !== FORMAT) throw new ImportError("This file isn't a progress file from this app, or it is damaged.");
  const major = String(o.schema_version || '').split('.')[0];
  if (major !== '1') throw new ImportError('This file was made by a newer version of the app, so it can’t be loaded here yet.');
  const s = defaults(appVersion);
  for (const k of TOP) if (k in o && k !== 'learner_code') s[k] = o[k];
  for (const k of ['settings','steps','mastery','diagnostics','survey','time_by_concept']) if (typeof s[k] !== 'object' || Array.isArray(s[k]) || !s[k]) s[k] = defaults(appVersion)[k];
  if (!Array.isArray(s.review_queue)) s.review_queue = [];
  s.settings = Object.assign(defaults(appVersion).settings, s.settings, { first_run_done: true });
  const dropped = Object.keys(s.steps).filter(k => !known.has(k.split('/')[1]));
  dropped.forEach(k => delete s.steps[k]);
  for (const [c, m] of Object.entries(s.mastery)) if (typeof m?.score !== 'number' || m.score < 0 || m.score > 4) delete s.mastery[c];
  return { state: s, dropped };
}

// iPhone / iPad: offer the native share sheet (Save to Files) for a copy of the progress file.
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export function canShareFile() {
  try { if (!isIOS() || !navigator.share || !navigator.canShare) return false; return navigator.canShare({ files: [new File(['{}'], fileName(), { type: 'application/json' })] }); } catch { return false; }
}
// Returns 'shared', 'cancelled' or 'unsupported' (caller then uses the normal download).
export async function shareFile(state) {
  if (!canShareFile()) return 'unsupported';
  const file = new File([serialise(state)], fileName(), { type: 'application/json' });
  try { await navigator.share({ files: [file], title: 'Your progress file' }); return 'shared'; }
  catch (e) { return e && e.name === 'AbortError' ? 'cancelled' : 'unsupported'; }
}
