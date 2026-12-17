export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
export const url = (p) => new URL(p, document.baseURI).href;
export async function getJSON(p) { const r = await fetch(url(p)); if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); }
export function paras(text) { return String(text || '').split(/\n\n+/).map(t => h('p', {}, t)); }
export function bar(score) {
  const lvl = Math.floor(score || 0);
  return h('span', { class: 'm', 'aria-label': `Mastery ${lvl} of 4` }, [0,1,2,3].map(i => h('span', { class: 'seg' + (i < lvl ? ' f' : '') })), h('span', { class: 'lbl' }, `${lvl}/4`));
}
export const time = (iso) => iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
