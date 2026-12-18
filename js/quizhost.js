// Host layer around an UNCHANGED quiz page in a same-origin iframe.
// Reads results from the quiz's own DOM (data-correct on each .dropzone, the id of the placed .draggable).
import { h } from './dom.js';
import { typeset } from './mathjax.js';
import { confidence, save, touchHint } from './main.js';

export function texOf(win, node) {
  const items = win.MathJax?.startup?.document ? Array.from(win.MathJax.startup.document.math) : [];
  let out = '';
  const walk = (n) => {
    if (n.nodeType === 3) { out += n.textContent; return; }
    if (n.nodeType !== 1) return;
    if (n !== node && n.classList.contains('draggable')) return;
    if (n.tagName.toLowerCase() === 'mjx-container') { const it = items.find(i => i.typesetRoot === n); if (it) out += it.display ? `\\[${it.math}\\]` : `\\(${it.math}\\)`; return; }
    if (n.tagName === 'BR') { out += ' '; return; }
    n.childNodes.forEach(walk);
  };
  walk(node); return out.replace(/\s+/g, ' ').trim();
}

export function renderQuizHost(main, o) {
  const { unit, st } = o;
  // A step with two matching sets renders two hosts; the second gets suffixed ids so ids stay unique.
  const sfx = o.idSuffix || '';
  const frame = h('iframe', { class: 'quizframe', src: o.file, title: 'Quiz activity', id: 'quizframe' + sfx });
  const counter = h('span', { class: 'grow', id: 'counter' + sfx }, 'Your work is saved automatically');
  const res = h('div', { id: 'results' + sfx, 'aria-live': 'polite' });
  const work = h('div', { id: 'work' + sfx });
  const conf = confidence(st);
  let hint = st.draft?.hint_level || 0; const hints = unit?.hints || [];
  const hintBox = h('div', { 'aria-live': 'polite' });
  const hintBtn = h('button', { class: 'btn secondary', id: 'hint' + sfx });
  const drawHint = () => { hintBox.textContent = ''; hints.slice(0, hint).forEach((t, i) => hintBox.append(h('p', { class: 'note' }, `Hint ${i + 1}: ${t}`))); hintBtn.textContent = hints.length ? (hint < hints.length ? `Hint ${hint + 1} of ${hints.length}` : 'All hints shown') : 'No hints'; hintBtn.disabled = hint >= hints.length; typeset(hintBox); };
  hintBtn.addEventListener('click', () => { hint++; (st.draft ||= {}).hint_level = hint; st.hints_used.push(hint); save(); drawHint(); });
  drawHint();
  const ctx = { frame, st, onChange: null, layer: null };
  const undoBtn = h('button', { class: 'btn secondary', id: 'undo' + sfx, onclick: () => ctx.layer?.undo() }, 'Undo last placement');
  const resetBtn = h('button', { class: 'btn secondary', id: 'reset' + sfx, onclick: () => reset() }, 'Reset this step');
  const checkBtn = h('button', { class: 'btn primary', id: 'hostcheck' + sfx, onclick: () => check() }, 'Check Answers');
  work.append(frame, hintBox, conf.el, h('div', { class: 'qfoot' }, hintBtn, undoBtn, resetBtn, counter, checkBtn));
  main.append(o.head, touchHint(), work, res);

  const doc = () => frame.contentDocument, win = () => frame.contentWindow;
  function fit() { try { frame.style.height = (doc().documentElement.scrollHeight + 4) + 'px'; } catch {} }
  function count() {
    const zones = doc().querySelectorAll('.dropzone'); const placed = [...zones].filter(z => z.querySelector('.draggable')).length;
    counter.textContent = `${placed} of ${zones.length} placed · your work is saved automatically`;
    const pl = {}; zones.forEach(z => { const d = z.querySelector('.draggable'); if (d) pl[d.id] = z.dataset.correct; });
    (st.draft ||= {}).placements = pl; o.onDraft();
  }
  ctx.onChange = () => { count(); fit(); };
  frame.addEventListener('load', async () => {
    const d = doc();
    const style = d.createElement('style'); style.id = 'lp-host-style';
    style.textContent = '#checkBtn,#feedback{display:none!important} body{margin:8px!important}';
    d.head.append(style);
    try { await win().MathJax?.startup?.promise; } catch {}
    new ResizeObserver(fit).observe(d.body); fit();
    new MutationObserver(ctx.onChange).observe(d.body, { childList: true, subtree: true });
    try { const m = await import('./tap.js'); ctx.layer = await m.attach(ctx); } catch (e) { if (!/tap\.js/.test(String(e))) console.warn(e); }
    count();
  });
  function reset() {
    const d = doc(); const home = d.querySelector('.draggables');
    const ids = ctx.layer?.initialOrder || [...d.querySelectorAll('.draggable')].map(x => x.id);
    ids.forEach(id => { const t = d.getElementById(id); if (t) home.append(t); });
    d.querySelectorAll('.dropzone').forEach(z => z.classList.remove('correct', 'incorrect'));
    const fb = d.getElementById('feedback'); if (fb) fb.textContent = '';
    ctx.layer?.clear?.(); hint = 0; if (st.draft) st.draft.hint_level = 0; drawHint(); conf.clear();
    res.textContent = ''; work.hidden = false; count();
  }
  function check() {
    const d = doc(); d.getElementById('checkBtn').click();
    const quizText = d.getElementById('feedback')?.textContent || '';
    const zones = [...d.querySelectorAll('.dropzone')];
    const rows = zones.map(z => { const t = z.querySelector('.draggable'); return { key: z.dataset.correct, placed: t?.id || null, label: t ? texOf(win(), t) : '', def: texOf(win(), z), correct: !!t && t.id === z.dataset.correct }; });
    const score = rows.filter(r => r.correct).length, n = rows.length;
    const items = rows.map(r => ({ concept: unit?.items?.find(i => i.term_id === r.key)?.concept || unit?.concept || 'quiz', correct: r.correct }));
    o.onCheck(items, hint, conf.get(), score, n, quizText);
    const labelOf = (id) => texOf(win(), d.getElementById(id) || d.createElement('span')) || id;
    const wrong = rows.filter(r => !r.correct);
    const why = wrong.map(r => { const it = unit?.items?.find(i => i.term_id === r.key); if (!it) return h('p', {}, h('b', {}, `The right term for “${r.def.slice(0, 60)}…” is ${labelOf(r.key)}.`));
      return h('div', {}, h('p', {}, h('b', {}, `The right term is ${labelOf(r.key)}. `), it.feedback.why), r.placed && it.feedback.confusions?.[r.placed] ? h('p', {}, it.feedback.confusions[r.placed]) : null); });
    res.textContent = ''; work.hidden = true;
    res.append(...[h('div', { class: 'card row' }, h('div', { style: 'font-size:34px;font-weight:700', id: 'score' + sfx }, `${score} `, h('span', { style: 'font-size:16px;font-weight:600' }, `of ${n} matched`)),
      h('div', { style: 'flex:1' }, score === n ? 'All the terms are in the right place.' : `${score} in the right place. ${n - score} worth another look.`, ' This is practice, so nothing here is marked.')),
      h('ul', { class: 'res' }, rows.map(r => h('li', { class: r.correct ? '' : 'bad' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, r.correct ? '✓' : '✗'), h('span', {}, r.def), h('span', { class: 'ans' }, h('div', { class: 'lab' }, r.correct ? '✓ CORRECT' : '✗ YOUR ANSWER'), r.placed ? r.label : 'Not placed')))),
      wrong.length ? h('div', { class: 'warn' }, h('h3', {}, 'Why'), why, h('p', {}, h('b', {}, 'Where to next: '), unit ? unit.feedback.on_complete : 'Try again with the ones you missed.')) : null,
      h('div', { class: 'qfoot' }, h('a', { class: 'btn secondary', href: o.back }, o.backText || 'Back to my path'), h('span', { class: 'grow' }), h('button', { class: 'btn secondary', id: 'tryagain' + sfx, onclick: reset }, 'Try again'), o.next)].filter(x => x != null));
    typeset(res); window.scrollTo(0, 0);
  }
}
