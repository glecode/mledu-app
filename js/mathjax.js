// Pinned local MathJax 3.2.2 (SVG) for app pages. Loaded on demand, never from a CDN.
import { url } from './dom.js';
let ready;
export function loadMathJax() {
  if (ready) return ready;
  window.MathJax = {
    tex: { inlineMath: [['\\(', '\\)']], displayMath: [['\\[', '\\]']] },
    svg: { fontCache: 'global' },
    options: { enableMenu: false },
    startup: { typeset: false }
  };
  ready = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = url('vendor/mathjax-3.2.2/es5/tex-svg.js');
    s.async = true;
    s.onload = () => window.MathJax.startup.promise.then(res, rej);
    s.onerror = () => rej(new Error('MathJax failed to load'));
    document.head.append(s);
  });
  return ready;
}
// UX12: content is hidden (space kept) until typeset, then revealed in one go.
export async function typeset(el) {
  el.classList.add('math-pending');
  try { await loadMathJax(); await window.MathJax.typesetPromise([el]); }
  catch (e) { console.warn('typeset failed', e); }
  el.classList.remove('math-pending');
}
