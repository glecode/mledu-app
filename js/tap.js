// Tap-to-place + keyboard layer for an UNCHANGED quiz in a same-origin iframe (AC26 step 3).
const CSS = `
.draggable,.dropzone{min-height:44px}
.lp-sel{outline:3px solid #1d5d99!important;box-shadow:0 0 0 5px #dbe9f6!important;position:relative}
.lp-sel::after{content:"Selected";margin-left:8px;font-size:12px;font-weight:700;color:#fff;background:#1d5d99;border-radius:999px;padding:1px 8px}
.lp-armed .dropzone:not(:has(.draggable)){outline:2px dashed #1d5d99;outline-offset:-4px;cursor:pointer}
.draggable:focus-visible,.dropzone:focus-visible{outline:3px solid #f5b400!important;outline-offset:2px}
.lp-live{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}`;
export async function attach(ctx) {
  const d = ctx.frame.contentDocument, w = ctx.frame.contentWindow;
  const zones = () => [...d.querySelectorAll('.dropzone')];
  const ready = () => { const z = zones()[0]; if (!z) return false; const ev = new w.DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: new w.DataTransfer() }); z.dispatchEvent(ev); return ev.defaultPrevented; };
  for (let i = 0; i < 200 && !ready(); i++) await new Promise(r => setTimeout(r, 50));
  const st = d.createElement('style'); st.textContent = CSS; d.head.append(st);
  const live = d.createElement('div'); live.className = 'lp-live'; live.setAttribute('aria-live', 'polite'); d.body.append(live);
  const say = (t) => { live.textContent = t; };
  const label = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim();
  const initialOrder = [...d.querySelectorAll('.draggable')].map(x => x.id);
  let sel = null; const hist = [];
  const refresh = () => {
    zones().forEach((z, i) => { const t = z.querySelector('.draggable'); z.setAttribute('aria-label', `Box ${i + 1}: ${label(z).slice(0, 120)}. ${t ? 'Contains ' + label(t) : 'Empty'}`); });
    d.querySelectorAll('.draggable').forEach(t => t.setAttribute('aria-pressed', t === sel ? 'true' : 'false'));
    d.body.classList.toggle('lp-armed', !!sel);
  };
  d.querySelectorAll('.draggable').forEach(t => { t.tabIndex = 0; t.setAttribute('role', 'button'); });
  zones().forEach(z => { z.tabIndex = 0; z.setAttribute('role', 'button'); z.dataset.lpReady = '1'; });
  const select = (t) => { if (sel) sel.classList.remove('lp-sel'); sel = (sel === t) ? null : t; if (sel) { sel.classList.add('lp-sel'); say(`${label(sel)} selected. Choose a box to place it.`); } else say('Selection cancelled.'); refresh(); };
  function place(t, z) {
    if (z.querySelector('.draggable')) { say('That box already has a term. Choose an empty box.'); return false; }
    const from = t.parentElement;
    const dt = new w.DataTransfer(); dt.setData('text/plain', t.id); dt.setData('text', t.id);
    z.dispatchEvent(new w.DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    z.dispatchEvent(new w.DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    if (t.parentElement !== z) z.appendChild(t);
    hist.push({ id: t.id, from });
    t.classList.remove('lp-sel'); sel = null;
    say(`${label(t)} placed in box ${zones().indexOf(z) + 1}.`); refresh(); ctx.onChange(); return true;
  }
  d.addEventListener('click', (e) => {
    const t = e.target.closest('.draggable'); const z = e.target.closest('.dropzone');
    if (t && !(sel && z && z !== t.parentElement && !z.contains(sel))) { select(t); return; }
    if (z && sel) place(sel, z);
  });
  d.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sel) { select(sel); return; }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = e.target.closest('.draggable'), z = e.target.closest('.dropzone');
    if (t && !sel) { e.preventDefault(); select(t); }
    else if (z && sel) { e.preventDefault(); place(sel, z); }
    else if (t && sel) { e.preventDefault(); select(t); }
  });
  d.addEventListener('drop', (e) => { const z = e.target.closest?.('.dropzone'); if (z && e.isTrusted) setTimeout(() => { refresh(); ctx.onChange(); }); });
  const pl = ctx.st.draft?.placements || {};
  for (const [id, key] of Object.entries(pl)) { const t = d.getElementById(id); const z = zones().find(z => z.dataset.correct === key); if (t && z && !z.querySelector('.draggable')) place(t, z); }
  hist.length = 0; refresh();
  return {
    initialOrder,
    undo() { const h = hist.pop(); if (!h) { say('Nothing to undo.'); return; } const t = d.getElementById(h.id); h.from.appendChild(t); t.parentElement?.closest('.dropzone')?.classList.remove('correct', 'incorrect'); say(`${label(t)} moved back.`); refresh(); ctx.onChange(); },
    clear() { hist.length = 0; if (sel) sel.classList.remove('lp-sel'); sel = null; refresh(); }
  };
}
