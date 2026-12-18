// Service worker registration. On a University computer (settings.mws_hint) the service worker is not
// registered; any existing registration for this app is removed and this app's own caches are cleared.
export async function clearAppCaches() {
  if (!('serviceWorker' in navigator)) { await clearCaches(); return; }
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    const scope = new URL('./', location.href).href;
    for (const r of regs) if (r.scope === scope) await r.unregister();
  } catch {}
  await clearCaches();
}
async function clearCaches() {
  try { if ('caches' in window) for (const k of await caches.keys()) if (k.startsWith('lp-')) await caches.delete(k); } catch {}
}
export function init(app, header, banner) {
  if (!('serviceWorker' in navigator)) return;
  if (app.state.settings.mws_hint) { app.offlineReady = false; clearAppCaches(); return; }
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'offline-ready') { app.offlineReady = true; header(); }
  });
  navigator.serviceWorker.register('sw.js').then(async (reg) => {
    const ask = (sw) => sw && sw.postMessage({ type: 'warm' });
    await navigator.serviceWorker.ready;
    ask(reg.active);
    const onWaiting = (sw) => banner('update', () => { sw.postMessage({ type: 'skip-waiting' }); });
    if (reg.waiting && navigator.serviceWorker.controller) onWaiting(reg.waiting);
    reg.addEventListener('updatefound', () => { const nw = reg.installing; nw?.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) onWaiting(nw); }); });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded && document.querySelector('#banners .note')) { reloaded = true; location.reload(); } });
  }).catch(e => console.warn('service worker not registered', e));
}
