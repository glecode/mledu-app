export function init(app, header, banner) {
  if (!('serviceWorker' in navigator)) return;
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
