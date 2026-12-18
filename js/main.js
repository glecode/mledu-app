import { h, getJSON, paras, bar, time, url } from './dom.js';
import * as S from './store.js';
import * as M from './mastery.js';
import { typeset } from './mathjax.js';
import * as F from './files.js';
import { renderQuizHost } from './quizhost.js';

export const app = { cfg: null, index: null, cat: null, paths: {}, units: {}, state: null };
const $ = (s) => document.querySelector(s);
const TYPE = { primer: ['P', 'Primer · read and recall'], workedexample: ['W', 'Worked example'], dragmatch: ['D', 'Drag-match · tap or drag each term'], jumbledcode: ['J', 'Jumbled lines · put the steps in order'], diagnostic: ['?', 'Optional'] };
const conceptTitle = (c) => (app.cat.concepts.find(x => x.id === c)?.title || c).split(/[,;(]/)[0].trim();
const LEVELS = ['not started', 'seen', 'practising', 'secure', 'mastered'];

async function boot() {
  app.cfg = await getJSON('config/app-config.json');
  [app.index, app.cat] = await Promise.all([getJSON('content/index.json'), getJSON('content/catalogue.json')]);
  const visible = app.index.entries.filter(e => e.status !== 'retired');
  await Promise.all(visible.map(async e => {
    const d = await getJSON('content/' + e.path);
    if (e.type === 'unit') app.units[e.id] = d; else if (e.type === 'path') app.paths[e.id] = d; else app[e.type + ':' + e.id] = d;
  }));
  const saved = await S.initStore();
  app.state = saved && saved.format === S.FORMAT ? saved : S.defaults(app.cfg.app_version);
  app.state.settings.module_path_id ||= app.cfg.default_path;
  S.bind(app.state);
  applyMotion();
  S.onStatus(header);
  window.__takeover = S.tabGuard(() => banner('readonly'), async () => { const s = await S.initStore(); if (s) Object.assign(app.state, s); banner(null); route(); });
  if (app.state.settings.first_run_done) S.persist(false);
  window.addEventListener('hashchange', route);
  window.addEventListener('online', header); window.addEventListener('offline', header);
  route();
  import('./swclient.js').then(m => m.init(app, header, banner)).catch(() => {});
}
export function save(now) { S.save(now); }
// University-computer mode: tab-only storage, no service worker, this app's caches cleared.
const SW = { clearAppCaches: () => import('./swclient.js').then(m => m.clearAppCaches()).catch(() => {}) };
async function setUniversityMode(on) {
  app.state.settings.mws_hint = on;
  await S.flush();
  await S.setSessionOnly(on);
  if (on) { app.offlineReady = false; await SW.clearAppCaches(); }
  else import('./swclient.js').then(m => m.init(app, header, banner)).catch(() => {});
  save(true);
}
function applyMotion() { const m = app.state.settings.motion; if (m === 'device') delete document.documentElement.dataset.motion; else document.documentElement.dataset.motion = m === 'on' ? 'reduce' : 'full'; }

export function banner(kind, extra) {
  const b = $('#banners'); b.textContent = '';
  if (kind === 'readonly') b.append(h('div', { class: 'banner' }, h('div', { class: 'warn row', role: 'status' }, 'This app is open in another tab. This tab will not save, so your work stays safe. ', h('button', { class: 'btn secondary', onclick: () => window.__takeover?.() }, 'Use this tab instead'))));
  if (kind === 'update') b.append(h('div', { class: 'banner' }, h('div', { class: 'note row', role: 'status' }, 'A new version of the app is ready. Your progress is kept. ', h('button', { class: 'btn primary', onclick: extra }, 'Update now'))));
}
app.offlineReady = false;
export function header() {
  const hd = $('#hdr'); const st = S.status; const r = (location.hash.split('/')[1] || 'path');
  hd.textContent = '';
  hd.append(h('div', { class: 'brand' }, h('span', { class: 'logo', 'aria-hidden': 'true' }, '▢'), app.cfg.app_name));
  if (!app.state.settings.first_run_done) { hd.append(h('div', { class: 'status' }, 'Welcome')); return; }
  const nav = h('nav', { class: 'menu', 'aria-label': 'Main' });
  for (const [k, t] of [['path', 'My path'], ['overall', 'Overall path'], ['progress', 'My progress'], ['help', 'Help'], ['settings', 'Settings']])
    nav.append(h('a', { href: '#/' + k, 'aria-current': (r === k || (k === 'path' && ['step', 'survey'].includes(r))) ? 'page' : null }, t));
  hd.append(nav);
  const sess = st.backend === 'session';
  let saved = st.readOnly ? 'Not saving in this tab' : st.saving ? 'Saving…' : sess ? (st.lastSaved ? `✓ Saved for this tab only · ${time(st.lastSaved)}` : '✓ Saved for this tab only') : st.lastSaved ? `✓ Saved on this device · ${time(st.lastSaved)}` : '✓ Saved on this device';
  if (st.backend === 'memory') saved = 'Not saved: this browser is blocking storage. Download a copy in Settings.';
  hd.append(h('div', { class: 'status', role: 'status', 'aria-live': 'polite' }, h('span', { id: 'savestate' }, saved),
    !navigator.onLine ? h('span', { class: 'pill off' }, 'Offline') : null,
    app.offlineReady ? h('span', { class: 'pill', id: 'offready' }, '● Ready to use offline') : null));
}

let lastRoute = null, prevRoute = null; // routes shown now and before, so returning to the map can tell where from
function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  prevRoute = lastRoute; lastRoute = parts[0] || 'path';
  const here = parts[0] || 'path';
  // Leaving a step for anywhere other than the Overall path ends the "opened from the Overall path" visit,
  // except when moving on to the next step of the same topic.
  if (here !== 'step' && here !== 'overall') sessionStorage.removeItem(FROM_OVERALL);
  document.querySelector('.mlayer')?.remove(); document.body.classList.remove('panel-open'); for (const el of document.querySelectorAll('[inert]')) el.inert = false;
  const main = $('#main'); main.textContent = '';
  if (!app.state.settings.first_run_done && parts[0] !== 'quiz' && parts[0] !== 'quizzes') { header(); return firstRun(main); }
  header();
  const v = { '': home, path: home, overall: overall, step: stepView, progress, help, settings, survey, quiz: quizView, quizzes: quizList }[parts[0]] || home;
  v(main, parts.slice(1));
  main.focus({ preventScroll: true }); window.scrollTo(0, 0);
}

function firstRun(main) {
  const tick = h('input', { type: 'checkbox', id: 'uni' });
  main.append(h('div', { class: 'card', style: 'max-width:640px;margin:60px auto;padding:30px' },
    h('div', { class: 'small', style: 'color:var(--blue);font-weight:700;letter-spacing:.06em' }, 'GETTING STARTED'),
    h('h1', {}, 'Welcome to MLedu'),
    h('p', { class: 'muted' }, 'Short weekly paths: read a primer, follow a worked example, then practise with matching and ordering activities.'),
    h('div', { class: 'note' }, 'Your progress is saved only on this device, and nothing is sent anywhere.', h('br'), 'On a University computer, also save a copy to a file (for example M:) before you log off.'),
    h('label', { class: 'check', style: 'margin:14px 0' }, tick, h('span', {}, h('b', {}, 'This is a University computer'), h('br'), h('span', { class: 'small muted' }, 'Helps the app remind you to save a copy before you log off. On a University computer, progress is kept only while this tab is open. Optional.'))),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', id: 'start', onclick: () => {
      app.state.settings.first_run_done = true; app.state.settings.storage_note_seen = true; app.state.settings.mws_hint = tick.checked;
      if (tick.checked) { S.setSessionOnly(true).then(() => SW.clearAppCaches()); }
      save(true); S.persist(false); location.hash = '#/path'; route();
    } }, 'Start →'), h('span', { class: 'small muted' }, 'Takes you to this week’s path.'))));
}

export function pathSteps() {
  const p = app.paths[app.state.settings.module_path_id] || Object.values(app.paths)[0];
  const usable = (id) => { const u = app.units[id]; return u && u.status !== 'needs-source-material' && u.status !== 'retired'; };
  const steps = p.steps.map(s => s.units.filter(u => u.tier === 'core').map(u => u.unit).filter(usable))
    .filter(ids => ids.length)
    .map((ids, i) => ({ n: i + 1, unit: app.units[ids[0]], key: p.id + '/' + ids[0], units: ids.map(id => app.units[id]), keys: ids.map(id => p.id + '/' + id), optional: false }));
  return { p, steps };
}
const stepStatus = (s) => { const st = s.keys.map(k => app.state.steps[k]?.status || 'not-started'); return st.every(x => x === 'done') ? 'done' : st.some(x => x !== 'not-started') ? 'in-progress' : 'not-started'; };
const stepTitle = (s) => s.units.length > 1 ? s.units.map(u => u.title).join(' · ') : s.unit.title;
const neutral = (t) => String(t || '').replace(/\s*\(proof of concept\)/gi, '').trim();
// Brief 003: suggested order and suggested links (suggestions only; every topic stays open).
const TOPIC_ORDER = ['mp-bias-variance-knn', 'mp-dimensionality-reduction', 'mp-regularisation', 'mp-sample-week', 'mp-trees-ensembles-more-practice', 'mp-post-double-lasso', 'mp-nn-layers-losses', 'mp-gradient-descent-backprop', 'mp-sgd-variants'];
const TOPIC_LINKS = {
  'mp-bias-variance-knn': { next: 'mp-regularisation' },
  'mp-dimensionality-reduction': {},
  'mp-regularisation': { before: 'mp-bias-variance-knn', next: 'mp-post-double-lasso' },
  'mp-sample-week': { next: 'mp-trees-ensembles-more-practice' },
  'mp-trees-ensembles-more-practice': { before: 'mp-sample-week' },
  'mp-post-double-lasso': { before: 'mp-regularisation' },
  'mp-nn-layers-losses': { next: 'mp-gradient-descent-backprop' },
  'mp-gradient-descent-backprop': { before: 'mp-nn-layers-losses', next: 'mp-sgd-variants' },
  'mp-sgd-variants': { before: 'mp-gradient-descent-backprop' }
};
// Sample-week title is left exactly as it is (brief 003).
const pathTitle = (id) => id === 'mp-sample-week' ? app.paths[id].title : neutral(app.paths[id]?.title || id);
function switchPath(id) { app.state.settings.module_path_id = id; sessionStorage.removeItem('lp:filter'); save(); location.hash = '#/path'; route(); }
function topicLink(id, label) { return h('button', { class: 'btn secondary', 'data-topic': id, onclick: () => switchPath(id) }, label + ': ' + pathTitle(id) + ' →'); }
const stepState = (key) => app.state.steps[key] ||= { status: 'not-started', tier: 'core', attempts: 0, hints_used: [], confidence: [], last_result: null, draft: null };
export { stepState };
function chip(st) { return st === 'done' ? h('span', { class: 'chip done' }, '✓ Done') : st === 'in-progress' ? h('span', { class: 'chip now' }, 'In progress') : h('span', { class: 'chip' }, 'Not started'); }
function mwsReminder() {
  if (!app.state.settings.mws_hint || sessionStorage.getItem('lp:mws-hide')) return null;
  const box = h('div', { class: 'warn', role: 'note', id: 'mws' }, h('b', {}, 'Using a University computer? '), 'Progress may be cleared when you log off. Save a copy to a file (for example your M: drive) before you leave. ',
    h('div', { class: 'row', style: 'margin-top:8px' }, h('a', { class: 'btn secondary', href: '#/settings' }, 'Save a copy'), h('button', { class: 'btn light', onclick: () => { sessionStorage.setItem('lp:mws-hide', '1'); box.remove(); } }, 'Hide for now')));
  return box;
}
const TRAIL_LABEL = { primer: 'Primer', workedexample: 'Worked example', dragmatch: 'Match terms', jumbledcode: 'Put in order' };
// Option A "a trail above the list": every stop keeps its step number (no ticks); the optional concept check is a smaller dashed stop.
function trail(steps, cur, dg) {
  const nodes = [];
  if (dg) { const d = app.state.diagnostics[dg.id]; const done = !!(d?.pre || d?.post);
    nodes.push(h('a', { class: 'nd opt', href: '#/step/diagnostic', 'data-stop': 'check' }, h('span', { class: 'circ opt' + (done ? ' done' : ''), 'aria-hidden': 'true' }), h('small', {}, 'Optional check'), h('span', { class: 'sr' }, done ? ' (done)' : ' (not done)'))); }
  for (const s of steps) {
    const st = stepStatus(s); const now = s === cur && st !== 'done';
    nodes.push(h('a', { class: 'nd' + (now ? ' now' : ''), href: '#/step/' + s.n, 'data-stop': s.n, 'aria-current': now ? 'step' : null },
      h('span', { class: 'circ' + (st === 'done' ? ' done' : now ? ' now' : st === 'in-progress' ? ' started' : ''), 'aria-hidden': 'true' }, String(s.n)),
      h('small', {}, `${s.n} · ${TRAIL_LABEL[s.unit.type] || s.unit.type}`), now ? h('span', { class: 'here' }, 'You are here') : null,
      h('span', { class: 'sr' }, st === 'done' ? ' (done)' : st === 'in-progress' ? ' (in progress)' : ' (not started)')));
  }
  const box = h('nav', { class: 'trail', id: 'trail', 'aria-label': 'Where you are in this path' }, h('div', { class: 'lab' }, 'Where you are in this path'), h('div', { class: 'nodes' }, h('div', { class: 'fill', 'aria-hidden': 'true' }), nodes));
  // progress line runs from the first stop to the current stop (or the last stop when all are done)
  const idx = nodes.findIndex(n => n.classList.contains('now')); const target = idx >= 0 ? idx : nodes.length - 1;
  const pct = nodes.length > 1 ? (target / (nodes.length - 1)) * 100 : 0;
  box.querySelector('.nodes').style.setProperty('--stops', nodes.length);
  box.querySelector('.fill').style.width = `calc((100% - 100% / ${nodes.length}) * ${pct / 100})`;
  return box;
}
// Descriptive heading for each topic's list of steps (replaces the generic "Steps in this path").
const STEPS_HEADING = {
  'mp-sample-week': 'Trees, random forests and ensemble methods',
  'mp-trees-ensembles-more-practice': 'More practice with trees, random forests and ensembles',
  'mp-dimensionality-reduction': 'High dimensionality, principal components and principal component regression',
  'mp-regularisation': 'Regularisation, ridge and lasso',
  'mp-bias-variance-knn': 'Bias, variance and nearest neighbours',
  'mp-post-double-lasso': 'Post-double lasso',
  'mp-nn-layers-losses': 'Neural network layers, loss functions and regularisation',
  'mp-gradient-descent-backprop': 'Gradient descent and backpropagation',
  'mp-sgd-variants': 'Batch, mini-batch and stochastic gradient descent'
};
function home(main) {
  const { p, steps } = pathSteps();
  const cur = steps.find(s => stepStatus(s) !== 'done') || steps[steps.length - 1];
  const filt = sessionStorage.getItem('lp:filter') || '';
  const avail = app.index.entries.filter(e => e.type === 'path' && app.paths[e.id] && app.paths[e.id].status !== 'retired').map(e => e.id);
  const ordered = TOPIC_ORDER.filter(id => avail.includes(id)).concat(avail.filter(id => !TOPIC_ORDER.includes(id)));
  const sel = h('select', { id: 'pathsel', 'aria-label': 'Topic path', onchange: (e) => switchPath(e.target.value) },
    ordered.map(id => h('option', { value: id, selected: id === p.id || null }, pathTitle(id))));
  const links = TOPIC_LINKS[p.id] || {};
  const before = links.before && app.paths[links.before] ? h('p', { class: 'small', id: 'suggested-before' }, 'Suggested before this: ', h('a', { href: '#/path', 'data-topic': links.before, onclick: (e) => { e.preventDefault(); switchPath(links.before); } }, pathTitle(links.before)), h('span', { class: 'muted' }, ' (a suggestion only; you can open any topic)')) : null;
  const nextTopic = links.next && app.paths[links.next] ? links.next : null;
  const cf = h('select', { id: 'conceptfilter', 'aria-label': 'Show steps for concept', onchange: (e) => { sessionStorage.setItem('lp:filter', e.target.value); route(); } },
    h('option', { value: '' }, 'All concepts'), p.concepts.map(c => h('option', { value: c, selected: c === filt || null }, conceptTitle(c))));
  const list = h('ol', { class: 'steps' });
  for (const s of steps.filter(s => !filt || s.units.some(u => u.concepts.includes(filt)))) {
    const st = { status: stepStatus(s) };
    list.append(h('li', {}, h('a', { class: 'step' + (s === cur ? ' current' : ''), href: '#/step/' + s.n },
      h('span', {}, s.n), h('span', { class: 'icon-tile', 'aria-hidden': 'true' }, TYPE[s.unit.type]?.[0] || '•'),
      h('span', {}, h('div', { class: 't' }, stepTitle(s)), h('div', { class: 'd' }, (TYPE[s.unit.type]?.[1] || s.unit.type) + (s.units.length > 1 ? ` · ${s.units.length} matching sets` : ''))),
      h('span', { class: 'chip tierc' }, 'Core'), chip(st.status), bar(app.state.mastery[s.unit.concept]?.score))));
  }
  const dg = pathDiagnostic(p);
  if (dg) { const d = app.state.diagnostics[dg.id]; list.append(h('li', {}, h('a', { class: 'step', href: '#/step/diagnostic' }, h('span', {}, '+'), h('span', { class: 'icon-tile' }, '?'), h('span', {}, h('div', { class: 't' }, neutral(dg.title)), h('div', { class: 'd' }, TYPE.diagnostic[1])), h('span', { class: 'chip tierc' }, 'Core'), h('span', { class: 'chip' }, d?.post ? 'Done (before & after)' : d?.pre ? 'Done (before)' : 'Optional'), h('span', {})))); }
  const queued = Object.values(app.state.survey).some(s => s.queued);
  main.append(h('div', { class: 'grid2' },
    h('div', {},
      h('h1', {}, 'Welcome back'), h('p', { class: 'muted' }, 'Your path: ' + pathTitle(p.id) + '.'), before,
      h('div', { class: 'row small' }, h('label', {}, 'Path ', sel), h('label', {}, 'Show ', cf), h('span', { class: 'chip' }, 'Tier: Core')),
      h('div', { class: 'hero' }, h('div', {}, h('div', { class: 'k' }, 'Continue where you left off'), h('div', { class: 't' }, `Step ${cur.n} of ${steps.length} · ${stepTitle(cur)}`), h('div', { class: 'small' }, TYPE[cur.unit.type]?.[1])),
        h('a', { class: 'btn light', href: '#/step/' + cur.n, id: 'continue' }, 'Continue →')),
      trail(steps, cur, dg),
      h('div', { class: 'row', style: 'justify-content:space-between' }, h('h2', { id: 'steps-heading' }, STEPS_HEADING[p.id] || pathTitle(p.id)), h('span', { class: 'small muted' }, `Step ${cur.n} of ${steps.length} · you can jump to any step`)),
      list,
      h('div', { class: 'row', style: 'margin-top:16px' }, h('a', { class: 'btn secondary', href: '#/survey', id: 'finish' }, 'Finish this session'), nextTopic ? h('span', { id: 'related-next' }, topicLink(nextTopic, 'Related next')) : null)),
    h('div', {},
      mwsReminder(),
      queued ? h('div', { class: 'note', style: 'margin:12px 0' }, 'You have feedback waiting to send. ', h('a', { href: '#/survey' }, 'Send or discard it')) : null,
      h('div', { class: 'card', style: 'margin-top:12px' }, h('h2', {}, 'Concepts in this path'),
        p.concepts.map(c => h('div', { class: 'row', style: 'justify-content:space-between;margin:8px 0' }, h('span', {}, conceptTitle(c)), bar(app.state.mastery[c]?.score))),
        h('p', { class: 'small muted' }, 'Mastery 0–4: ' + LEVELS.join(' · ') + '.')))));
}

// Brief 006: a step or the optional concept check opened from the Overall path panel goes back to the Overall path.
const FROM_OVERALL = 'lp:from-overall';
const fromOverall = () => { try { const o = JSON.parse(sessionStorage.getItem(FROM_OVERALL) || 'null'); return o && o.pid === app.state.settings.module_path_id ? o : null; } catch { return null; } };
const backHref = () => fromOverall() ? '#/overall' : '#/path';
function backLink(long) {
  const o = fromOverall();
  if (o) return h('a', { class: 'btn secondary', href: '#/overall', 'data-back': 'overall' }, long ? 'Back to Overall path' : '← Overall path');
  return h('a', { class: 'btn secondary', href: '#/path', 'data-back': 'path' }, long ? 'Back to my path' : '← My path');
}
function unitHead(s, total, extra, title) {
  return h('div', { class: 'unit-head' }, backLink(),
    h('div', {}, h('h1', {}, title || s.unit.title), h('div', { class: 'small muted' }, `Step ${s.n} of ${total} · ${TYPE[s.unit.type]?.[1].split(' ·')[0]}${extra || ''}`)), h('span', { class: 'chip', style: 'margin-left:auto' }, 'Core'));
}
function nextLink(s, steps) { const nx = steps[s.n]; return nx ? h('a', { class: 'btn primary', href: '#/step/' + nx.n, id: 'next' }, 'Next: ' + nx.unit.title + ' →') : h('a', { class: 'btn primary', href: '#/survey', id: 'next' }, 'Finish this session →'); }
function hintLadder(hints, st) {
  const box = h('div', { 'aria-live': 'polite' }); let lvl = st.draft?.hint_level || 0;
  const btn = h('button', { class: 'btn secondary', id: 'hint' });
  const draw = () => { box.textContent = ''; hints.slice(0, lvl).forEach((t, i) => box.append(h('p', { class: 'note' }, `Hint ${i + 1}: `, t))); btn.textContent = lvl < hints.length ? `Hint ${lvl + 1} of ${hints.length}` : 'All hints shown'; btn.disabled = lvl >= hints.length; typeset(box); };
  btn.addEventListener('click', () => { lvl++; (st.draft ||= {}).hint_level = lvl; st.hints_used.push(lvl); save(); draw(); });
  draw(); return { btn, box, level: () => lvl, reset: () => { lvl = 0; if (st.draft) st.draft.hint_level = 0; draw(); } };
}
function stepView(main, [n]) {
  const { steps } = pathSteps();
  if (n === 'diagnostic') return diagnostic(main);
  const s = steps.find(x => String(x.n) === n); if (!s) return home(main);
  app.state.position = s.key;
  if (s.unit.type === 'dragmatch' && s.units.length > 1) return dragmatchMulti(main, s, steps);
  const st = stepState(s.key);
  if (st.status === 'not-started') { st.status = 'in-progress'; } save();
  const fn = { primer, workedexample: worked, dragmatch: dragmatchStep, jumbledcode: jumbled }[s.unit.type];
  fn(main, s, steps, st);
}
function dragmatchMulti(main, s, steps) {
  main.append(unitHead(s, steps.length, ` · ${s.units.length} matching sets`, 'Match the terms: ' + s.units.length + ' sets'));
  s.units.forEach((u, i) => {
    const st = stepState(s.keys[i]); if (st.status === 'not-started') st.status = 'in-progress';
    const box = h('section', { class: 'card', id: 'set-' + (i + 1), 'data-unit': u.id });
    main.append(box);
    renderQuizHost(box, { file: quizFile(u), unit: u, st, idSuffix: '-' + (i + 1),
      head: h('h2', {}, `Set ${i + 1} of ${s.units.length}: ${u.title}`), next: i === s.units.length - 1 ? nextLink(s, steps) : null, back: backHref(), backText: fromOverall() ? 'Back to Overall path' : 'Back to my path',
      onCheck: (items, hint, conf, score, n) => {
        st.attempts++; st.confidence.push(conf || null); st.last_result = { score, n, at: new Date().toISOString() };
        if (score === n) st.status = 'done';
        M.update(app.state, items, hint, conf, s.keys[i]); save(true);
      }, onDraft: () => save() });
  });
  save();
}
function markDone(s, st) { st.status = 'done'; save(true); }
function primer(main, s, steps, st) {
  const c = s.unit.content; M.seen(app.state, s.unit.concepts); save();
  const hl = hintLadder(s.unit.hints, st);
  const body = h('div', {}, h('div', { class: 'note' }, h('b', {}, 'Before you read: '), c.recall_prompt.replace(/^Before you read:\s*/, '')), h('div', { class: 'row', style: 'margin:8px 0' }, hl.btn), hl.box,
    c.sections.map(x => h('section', { class: 'card section' }, h('h2', {}, x.heading), paras(x.body), h('p', { class: 'small muted' }, 'Key terms: ' + x.key_terms.join(', ')))),
    h('p', { class: 'muted' }, s.unit.feedback.on_complete));
  main.append(unitHead(s, steps.length, ` · about ${c.estimated_minutes} minutes`), body,
    h('div', { class: 'row' }, h('button', { class: 'btn secondary', id: 'done', onclick: (e) => { markDone(s, st); e.target.textContent = '✓ Marked as done'; } }, st.status === 'done' ? '✓ Marked as done' : 'Mark as done'), nextLink(s, steps)));
  typeset(body);
}
function worked(main, s, steps, st) {
  const c = s.unit.content; M.seen(app.state, s.unit.concepts); save();
  const hl = hintLadder(s.unit.hints, st);
  const body = h('div', {}, h('div', { class: 'note' }, h('b', {}, 'Try first: '), c.recall_first_prompt), h('p', {}, c.scenario), h('div', { class: 'row' }, hl.btn), hl.box,
    c.steps.map((x, i) => h('section', { class: 'card section' }, h('h2', {}, `Step ${i + 1}: ${x.heading}`), paras(x.explanation), x.working ? h('details', { class: 'work' }, h('summary', {}, 'Show the working'), paras(x.working)) : null)),
    h('p', { class: 'muted' }, s.unit.feedback.on_complete));
  main.append(unitHead(s, steps.length), body, h('div', { class: 'row' }, h('button', { class: 'btn secondary', id: 'done', onclick: (e) => { markDone(s, st); e.target.textContent = '✓ Marked as done'; } }, st.status === 'done' ? '✓ Marked as done' : 'Mark as done'), nextLink(s, steps)));
  typeset(body);
}
function quizFile(unit) { const src = unit.content.delivery?.source_quiz || unit.source_file; return app.cfg.quiz_files[src] || 'quizzes/' + src.split('/').pop(); }
function dragmatchStep(main, s, steps, st) {
  renderQuizHost(main, { file: quizFile(s.unit), unit: s.unit, st, head: unitHead(s, steps.length), next: nextLink(s, steps), back: backHref(), backText: fromOverall() ? 'Back to Overall path' : 'Back to my path',
    onCheck: (items, hint, conf, score, n) => {
      st.attempts++; st.confidence.push(conf || null); st.last_result = { score, n, at: new Date().toISOString() };
      if (score === n) st.status = 'done';
      M.update(app.state, items, hint, conf, s.key); save(true);
    }, onDraft: () => save() });
}
function quizView(main, [file]) {
  const f = decodeURIComponent(file || '');
  if (!/^[A-Za-z0-9_.-]+\.html$/.test(f)) return quizList(main);
  const st = app.state.steps['quiz/' + f] ||= { status: 'not-started', attempts: 0, hints_used: [], confidence: [], draft: null };
  renderQuizHost(main, { file: 'quizzes/' + f, unit: null, st, head: h('div', { class: 'unit-head' }, h('a', { class: 'btn secondary', href: '#/quizzes' }, '← All quizzes'), h('h1', {}, QUIZZES.find(([q]) => q + '.html' === f)?.[1] || 'Matching quiz')), next: null, back: '#/quizzes',
    onCheck: (items, hint, conf, score, n) => { st.attempts++; st.last_result = { score, n }; save(); }, onDraft: () => save() });
}
const QUIZZES = [['dimensionality-reduction-matching-1', 'Dimensionality reduction: matching 1'], ['dimensionality-reduction-matching-2', 'Dimensionality reduction: matching 2'], ['regularisation-matching-1', 'Regularisation: matching 1'], ['regularisation-matching-2', 'Regularisation: matching 2'], ['trees-ensembles-matching-1', 'Trees and ensembles: matching 1'], ['trees-ensembles-matching-2', 'Trees and ensembles: matching 2'], ['bias-variance-matching-1', 'Bias, variance and prediction error: matching'], ['nearest-neighbours-matching-2', 'Nearest neighbours and error: matching'], ['post-double-lasso-matching-1', 'Post-double lasso: matching'], ['gradient-descent-backpropagation-matching-1', 'Gradient descent and backpropagation: matching'], ['neural-network-layers-matching-1', 'Neural network layers, losses and regularisation: matching'], ['gradient-descent-variants-matching-1', 'Gradient descent variants: matching']];
function quizList(main) {
  main.append(h('h1', {}, 'Practice quizzes'), h('p', { class: 'muted' }, 'The matching quizzes, with tap-to-place added.'),
    h('ul', {}, QUIZZES.map(([q, t]) => h('li', {}, h('a', { href: '#/quiz/' + q + '.html' }, t)))));
}
function jumbled(main, s, steps, st) {
  const c = s.unit.content; const lines = c.lines; const n = c.solution.length;
  st.draft ||= {}; let order = st.draft.order || Array(n).fill(null); let sel = null; const hist = [];
  const pool = st.draft.pool || shuffle(lines.map(l => l.id)); st.draft.pool = pool;
  const hl = hintLadder(s.unit.hints, st); const live = h('p', { class: 'sr', 'aria-live': 'polite' });
  const conf = confidence(st); const wrap = h('div'); const res = h('div', { 'aria-live': 'polite' });
  const byId = Object.fromEntries(lines.map(l => [l.id, l]));
  function draw() {
    wrap.textContent = '';
    const left = h('ul', { class: 'jl', 'aria-label': 'Lines to place' }, pool.map(id => { const used = order.includes(id);
      return h('li', {}, h('button', { class: used ? 'used' : '', 'aria-pressed': sel === id ? 'true' : 'false', 'data-line': id, onclick: () => { if (used) return; sel = sel === id ? null : id; live.textContent = sel ? 'Line selected. Choose a position.' : 'Selection cancelled.'; draw(); } }, byId[id].text, used ? ' (placed)' : '')); }));
    const right = h('ol', { class: 'jl', 'aria-label': 'Your order' }, h('li', {}, h('div', { class: 'slot', style: 'background:#f4f6f8' }, c.fixed_lines[0].text, ' (given)')),
      order.map((id, i) => h('li', {}, h('button', { class: 'slot ' + (id ? (byId[id].indent === 2 ? 'ind2' : byId[id].indent ? 'ind1' : '') : 'empty'), 'data-slot': i, onclick: () => {
        if (sel) { hist.push(order.slice()); const j = order.indexOf(sel); if (j >= 0) order[j] = null; order[i] = sel; live.textContent = `Placed in position ${i + 1}.`; sel = null; }
        else if (id) { hist.push(order.slice()); order[i] = null; }
        st.draft.order = order; save(); draw(); } }, id ? byId[id].text : `Empty · position ${i + 1} · tap to place`))));
    wrap.append(h('div', { class: 'grid2s' }, h('div', {}, h('h3', {}, 'Lines · tap one to select'), left), h('div', {}, h('h3', {}, 'Your order · tap a position'), right)));
    typeset(wrap);
  }
  document.addEventListener('keydown', function esc(e) { if (!wrap.isConnected) return document.removeEventListener('keydown', esc); if (e.key === 'Escape' && sel) { sel = null; draw(); } });
  const check = h('button', { class: 'btn primary', id: 'check', onclick: () => {
    const items = c.solution.map((id, i) => ({ concept: byId[id].concept, correct: order[i] === id, id }));
    const score = items.filter(x => x.correct).length;
    st.attempts++; st.confidence.push(conf.get()); st.last_result = { score, n, at: new Date().toISOString() }; if (score === n) st.status = 'done';
    M.update(app.state, items, hl.level(), conf.get(), s.key); save(true);
    res.textContent = ''; res.append(h('div', { class: 'card' }, h('h2', {}, `${score} of ${n} lines in the right place`), h('p', { class: 'muted' }, 'This is practice, so nothing here is marked.'),
      h('ul', { class: 'res' }, items.map((it, i) => h('li', { class: it.correct ? '' : 'bad' }, h('span', { class: 'ic' }, it.correct ? '✓' : '✗'), h('span', {}, `Position ${i + 1}: `, order[i] ? byId[order[i]].text : '(empty)'), h('span', { class: 'ans' }, h('div', { class: 'lab' }, it.correct ? '✓ CORRECT' : '✗ NOT YET'), it.correct ? byId[it.id].why_here : 'Hint: ' + byId[it.id].why_here)))),
      score === n ? h('p', {}, c.explanation) : null, h('div', { class: 'row' }, h('button', { class: 'btn secondary', onclick: reset }, 'Try again'), nextLink(s, steps))));
    typeset(res);
  } }, 'Check answers');
  function reset() { order = Array(n).fill(null); st.draft.order = order; hl.reset(); res.textContent = ''; save(); draw(); }
  main.append(unitHead(s, steps.length), touchHint(), h('p', {}, c.instructions.replace('Drag the lines into the right order (or tap a line, then tap its position)', 'Tap a line, then tap its position')), live, wrap, hl.box, conf.el,
    h('div', { class: 'qfoot' }, hl.btn, h('button', { class: 'btn secondary', id: 'undo', onclick: () => { if (hist.length) { order = hist.pop(); st.draft.order = order; save(); draw(); } } }, 'Undo last placement'), h('button', { class: 'btn secondary', onclick: reset }, 'Reset this step'), h('span', { class: 'grow' }, 'Your work is saved automatically'), check), res);
  draw();
}
// Shown only on touch screens / coarse pointers (CSS), where dragging does not work well.
export function touchHint() { return h('p', { class: 'note touch-hint', id: 'touchhint' }, 'Tap an item, then tap a slot to place it.'); }
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } if (a.join() === a.slice().sort().join() && a.length > 1) a.reverse(); return a; }
export function confidence(st) {
  let v = st.draft?.confidence || null; const ctl = h('div', { class: 'seg-ctl', role: 'group', 'aria-label': 'How sure are you' });
  const draw = () => { ctl.textContent = ''; for (const [k, t] of [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]) ctl.append(h('button', { 'aria-pressed': v === k ? 'true' : 'false', 'data-conf': k, onclick: () => { v = v === k ? null : k; (st.draft ||= {}).confidence = v; save(); draw(); } }, (v === k ? '✓ ' : '') + t)); };
  draw();
  return { el: h('div', { class: 'conf card' }, h('div', { style: 'flex:1' }, h('b', {}, 'How sure are you about your answers?'), h('div', { class: 'small muted' }, 'Optional. You can check without answering. Helps you spot answers you were sure about but got wrong.')), ctl), get: () => v, clear: () => { v = null; if (st.draft) st.draft.confidence = null; draw(); } };
}
function pathDiagnostic(p) { const id = (p.diagnostic || '').split('/').pop().replace(/\.json$/, ''); return app['diagnostic:' + (id || 'dg-trees-ensembles-poc')]; }
function diagnostic(main) {
  const { p } = pathSteps(); const dg = pathDiagnostic(p); if (!dg) return home(main); const rec = app.state.diagnostics[dg.id] ||= {};
  const form = rec.pre ? 'post' : 'pre'; const items = dg.items.filter(i => i.form === form);
  const ans = {}; const res = h('div', { 'aria-live': 'polite' });
  const body = h('div', {}, items.map((it, k) => h('fieldset', { class: 'card' }, h('legend', {}, h('b', {}, `Question ${k + 1}. `), it.stem),
    it.options.map(o => h('label', { class: 'opt' }, h('input', { type: 'radio', name: it.id, value: o.id, onchange: () => { ans[it.id] = o.id; } }), h('span', {}, o.text))))));
  main.append(h('div', { class: 'unit-head' }, backLink(), h('div', {}, h('h1', {}, neutral(dg.title)), h('div', { class: 'small muted' }, (form === 'pre' ? 'Before you start' : 'After the session') + ' · optional · suggests a starting tier, never a gate'))),
    rec.pre && rec.post ? h('p', { class: 'okbox' }, `You have done both checks: before ${rec.pre.correct}/${items.length}, after ${rec.post.correct}/${items.length}. You can do the after check again.`) : null,
    body, h('div', { class: 'row' }, h('button', { class: 'btn primary', id: 'dgcheck', onclick: () => {
      const correct = items.filter(i => ans[i.id] === i.correct).length;
      rec[form] = { done: new Date().toISOString(), answers: ans, correct };
      rec.suggested_tier = 'core'; save(true);
      res.textContent = ''; res.append(h('div', { class: 'card' }, h('h2', {}, `${correct} of ${items.length} correct`), items.map(i => h('p', {}, (ans[i.id] === i.correct ? '✓ ' : '✗ '), i.feedback.why)), h('p', { class: 'muted' }, 'Suggested starting tier: Core. This is a suggestion only.'), backLink('long')));
      typeset(res);
    } }, 'Check answers'), h('a', { class: 'btn light', href: backHref() }, 'Skip')), res);
  typeset(body);
}

function survey(main) {
  const sv = app['survey:sv-session-v1']; const { p, steps } = pathSteps(); const sid = p.session_id || p.id;
  const rec = app.state.survey[sid] ||= {}; const ans = { session_id: sid };
  const types = new Set(steps.map(s => s.unit.type));
  const link = h('a', { class: 'btn primary', id: 'sendfb', target: '_blank', rel: 'noopener', href: '#' }, 'Send feedback');
  const mock = h('div', { 'aria-live': 'polite' });
  const build = () => { const u = buildUrl(sv, ans); link.href = u || '#/survey'; };
  link.addEventListener('click', (e) => {
    if (!navigator.onLine) { e.preventDefault(); rec.queued = { ...ans }; save(true); mock.textContent = 'You are offline. Your answers are kept on this device; you can send or discard them when you are back online.'; return; }
    if (!buildUrl(sv, ans)) { e.preventDefault(); mock.textContent = ''; mock.append(h('div', { class: 'note' }, 'Mock mode (no form set up yet). This would open Microsoft Forms in a new tab with only these answers: ' + JSON.stringify(ans))); }
    rec.sent_by_tap = new Date().toISOString(); delete rec.queued; save(true);
  });
  const q = (it) => {
    if (it.kind === 'free-text') return h('label', { class: 'field' }, h('b', {}, it.prompt), h('br'), h('textarea', { maxlength: it.maxLength || 500, rows: 3, style: 'width:100%', oninput: (e) => { ans[it.id] = e.target.value; build(); } }), h('div', { class: 'small muted' }, it.helper));
    const opts = it.options.filter(o => !o.step_type || types.has(o.step_type));
    return h('fieldset', { class: 'card' }, h('legend', {}, h('b', {}, it.prompt)), opts.map(o => h('label', { class: 'opt' }, h('input', { type: 'radio', name: it.id, value: o.id, onchange: () => { ans[it.id] = o.id; build(); } }), h('span', {}, o.label || o.text || o.id))));
  };
  const done = steps.filter(s => stepStatus(s) === 'done'); const nx = TOPIC_LINKS[p.id]?.next;
  main.append(h('h1', {}, 'End of session'),
    h('div', { class: 'grid2' }, h('div', {},
      h('div', { class: 'card' }, h('h2', {}, 'What you practised'), h('p', {}, `${done.length} of ${steps.length} steps done.`), p.concepts.map(c => h('div', { class: 'row', style: 'justify-content:space-between' }, conceptTitle(c), bar(app.state.mastery[c]?.score)))),
      rec.queued ? h('div', { class: 'warn' }, 'You have feedback saved from when you were offline. ', h('button', { class: 'btn secondary', onclick: () => { Object.assign(ans, rec.queued); build(); location.href = link.href; } }, 'Send it now'), h('button', { class: 'btn light', onclick: () => { delete rec.queued; save(true); route(); } }, 'Discard')) : null,
      h('div', { class: 'card' }, h('div', { class: 'small muted' }, 'Optional · takes 30 seconds · opens Microsoft Forms in a new tab'), h('h2', {}, 'Quick feedback'),
        sv.items.map(q), h('p', { class: 'small muted' }, sv.privacy_notice || 'Only your answers to these questions are sent. No name, ID or progress data.'),
        h('div', { class: 'row' }, link, h('a', { class: 'btn light', href: '#/path', onclick: () => { rec.skipped = new Date().toISOString(); save(); } }, 'Skip')), mock)),
      h('div', {}, mwsReminder() || h('div', { class: 'note' }, 'Your progress is saved on this device. You can save a copy in ', h('a', { href: '#/settings' }, 'Settings'), '.'),
        nx && app.paths[nx] ? h('div', { class: 'card', id: 'related-next-end', style: 'margin-top:12px' }, h('h2', {}, 'Related next'), h('p', { class: 'small muted' }, 'A suggestion only. You can open any topic from the Path menu.'), topicLink(nx, 'Open')) : null)));
  build();
}
function buildUrl(sv, ans) {
  const base = app.cfg.survey.form_url || sv.delivery.form_url; if (!base) return null;
  const u = new URL(base); for (const k of sv.delivery.sent_fields) { const id = sv.delivery.field_ids[k]; if (id && ans[k]) u.searchParams.set(id, ans[k]); } return u.href;
}

function progress(main) {
  const { p, steps } = pathSteps(); const dg = app.state.diagnostics[pathDiagnostic(p)?.id];
  main.append(h('h1', {}, 'My progress'), h('p', { class: 'muted' }, 'This is for your own learning and is never marked.'),
    h('div', { class: 'grid2s' }, h('div', { class: 'card' }, h('h2', {}, 'Concepts in this path'), p.concepts.map(c => h('div', { class: 'row', style: 'justify-content:space-between;margin:8px 0' }, h('span', {}, conceptTitle(c), h('span', { class: 'small muted' }, ' · ' + LEVELS[M.level(app.state, c)])), bar(app.state.mastery[c]?.score)))),
      h('div', { class: 'card' }, h('h2', {}, 'Steps'), steps.map(s => h('div', { class: 'row', style: 'justify-content:space-between;margin:6px 0' }, `${s.n}. ${stepTitle(s)}`, chip(stepStatus(s)))),
        h('p', { class: 'small muted' }, dg?.pre ? `Concept check before: ${dg.pre.correct}/2` + (dg.post ? `, after: ${dg.post.correct}/2` : '') : 'Concept check not done (optional).'))));
}
function help(main) {
  main.append(h('h1', {}, 'Help'), h('div', { class: 'grid2s' },
    h('div', { class: 'card' }, h('h2', {}, 'How it works'), h('p', {}, 'Each week has a short path. You can do the steps in any order.'), h('p', {}, 'Mastery goes from 0 to 4: ' + LEVELS.join(', ') + '. It moves up as you get answers right, a bit less if you used hints.'), h('p', {}, 'Before you check, you can say how sure you are. Answers you were sure about but got wrong are worth revisiting.')),
    h('div', { class: 'card' }, h('h2', {}, 'Matching activities'), h('p', {}, 'Tap a term, then tap the box where it belongs. Or drag with a mouse. With a keyboard: Tab to a term, press Enter, Tab to a box, press Enter. Press Esc to cancel.')),
    h('div', { class: 'card' }, h('h2', {}, 'Saving and privacy'), h('p', {}, 'Your progress is saved only in this browser on this device. Nothing is sent anywhere. On a University computer, save a copy to a file (for example your M: drive) before you log off: go to Settings.'), h('p', {}, 'The optional end-of-session feedback opens Microsoft Forms in a new tab and sends only your answers to those questions.')),
    h('div', { class: 'card' }, h('h2', {}, 'Offline'), h('p', {}, 'After the first visit the app works without an internet connection. “Ready to use offline” shows when it is ready.'), h('p', {}, h('a', { href: '#/quizzes' }, 'All practice quizzes')))));
}

// ---- Overall path: every topic path in the context of the whole topic tree ----
// Prerequisite links come from the catalogue's concept prerequisites. Opening a NEW node from this view
// needs its prerequisites to be completed (the steps that teach them are done; mastery is not required).
// Nodes already started or done stay open. The numbered topic paths themselves are never gated.
const usableUnit = (id) => { const u = app.units[id]; return u && u.status !== 'needs-source-material' && u.status !== 'retired'; };
function stepsOf(pid) {
  const p = app.paths[pid];
  return p.steps.map(s => s.units.filter(u => u.tier === 'core').map(u => u.unit).filter(usableUnit))
    .filter(ids => ids.length)
    .map((ids, i) => ({ n: i + 1, pid, unit: app.units[ids[0]], key: pid + '/' + ids[0], units: ids.map(id => app.units[id]), keys: ids.map(id => pid + '/' + id) }));
}
const allTopicIds = () => { const avail = app.index.entries.filter(e => e.type === 'path' && app.paths[e.id] && app.paths[e.id].status !== 'retired').map(e => e.id); return TOPIC_ORDER.filter(id => avail.includes(id)).concat(avail.filter(id => !TOPIC_ORDER.includes(id))); };
const catConcept = (c) => app.cat.concepts.find(x => x.id === c);
const SHORT = { 'c-high-dimensionality': 'High dimensionality', 'c-pca': 'Principal components', 'c-pcr': 'Principal component regression', 'c-regularisation': 'Regularisation', 'c-ridge': 'Ridge regression', 'c-lasso': 'Lasso', 'c-regression-trees': 'Regression trees', 'c-bagging': 'Bagging', 'c-random-forests': 'Random forests', 'c-bias-variance': 'Bias and variance', 'c-error-estimation': 'Estimating prediction error', 'c-model-selection-cv': 'Cross-validation', 'c-knn': 'Nearest neighbours', 'c-post-double-lasso': 'Post-double lasso', 'c-gradient-descent': 'Gradient descent', 'c-sgd-variants': 'Gradient descent variants', 'c-backpropagation': 'Backpropagation', 'c-nn-layers': 'Neural network layers', 'c-nn-losses': 'Neural network losses', 'c-nn-regularisation': 'Neural network regularisation' };
const shortName = (c) => SHORT[c] || conceptTitle(c);
const uniq = (a) => [...new Set(a)];
// Concepts a step teaches: the main concept of each of its units.
const stepConcepts = (s) => uniq(s.units.map(u => u.concept).filter(Boolean));
// Prerequisite concepts of a step, ignoring prerequisites the step teaches itself.
let TEACH = null;
const lists = (s, c) => s.units.some(u => u.concept === c || (u.concepts || []).includes(c));
// Steps that teach concept c: the steps whose main concept is c; if there are none (for example high
// dimensionality, lasso), the first step of the topic that covers c and does not itself build on c.
function teachingSteps(c) {
  if (!TEACH) {
    TEACH = {};
    const all = allTopicIds().flatMap(pid => stepsOf(pid));
    for (const c of app.cat.concepts.map(x => x.id)) {
      const prim = all.filter(s => s.units.some(u => u.concept === c));
      if (prim.length) { TEACH[c] = prim; continue; }
      const intro = [];
      for (const pid of allTopicIds()) { const st = stepsOf(pid).filter(s => lists(s, c)); if (st.length) intro.push(st[0]); }
      TEACH[c] = intro;
    }
  }
  return TEACH[c] || [];
}
const conceptDone = (c) => { const t = teachingSteps(c); return t.length > 0 && t.every(s => stepStatus(s) === 'done'); };
// Prerequisite concepts of a step:
//  - the prerequisites recorded on its units, plus the catalogue prerequisites of its main concepts;
//  - plus catalogue prerequisites of a concept it covers, when that concept is introduced in this step or earlier
//    in the same topic and the prerequisite is taught in another topic (for example ridge and lasso build on bias and variance).
// Prerequisites that this step itself teaches or introduces are left out.
function stepPrereqs(s) {
  const prim = stepConcepts(s);
  const out = s.units.flatMap(u => u.prerequisites || []).concat(prim.flatMap(c => catConcept(c)?.prerequisites || []));
  const covered = uniq(s.units.flatMap(u => u.concepts || []));
  for (const c of covered) {
    const ts = teachingSteps(c);
    const introHere = ts.some(t => t.pid === s.pid && t.n <= s.n);
    if (!introHere) continue;
    for (const q of catConcept(c)?.prerequisites || []) if (!teachingSteps(q).some(t => t.pid === s.pid)) out.push(q);
  }
  return uniq(out).filter(c => !prim.includes(c) && !teachingSteps(c).some(t => t.key === s.key));
}
const topicStatus = (pid) => { const st = stepsOf(pid).map(stepStatus); return st.length && st.every(x => x === 'done') ? 'done' : st.some(x => x !== 'not-started') ? 'in-progress' : 'not-started'; };
function topicPrereqs(pid) {
  const steps = stepsOf(pid);
  const cs = uniq(steps.flatMap(s => s.units.flatMap(u => [u.concept, ...(u.concepts || [])])).concat(app.paths[pid].concepts || []).filter(Boolean));
  return uniq(cs.flatMap(c => catConcept(c)?.prerequisites || [])).filter(c => !teachingSteps(c).some(t => t.pid === pid));
}
const missingFor = (node, prereqs) => (node !== 'not-started' ? [] : prereqs.filter(c => !conceptDone(c)));
// Brief 006: inside a topic, a step that builds on an earlier step of the same topic waits on that earlier step,
// not on a later step of the same topic that teaches the same concept. A prerequisite taught only by later steps
// of the same topic does not hold the step back. Prerequisites taught in other topics keep the concept rule and wording.
// Returns the names of what is still missing: step names for earlier steps of this topic, concept names otherwise.
const stepShort = (t) => STEP_SHORT[t.unit.type] || t.unit.type;
function stepMissing(s) {
  if (stepStatus(s) !== 'not-started') return [];
  const out = [];
  for (const c of stepPrereqs(s)) {
    const teach = teachingSteps(c);
    const earlier = teach.filter(t => t.pid === s.pid && t.n < s.n);
    if (earlier.length) { for (const t of earlier) if (stepStatus(t) !== 'done') out.push(stepShort(t)); continue; }
    const elsewhere = teach.filter(t => t.pid !== s.pid);
    if (elsewhere.length && !elsewhere.every(t => stepStatus(t) === 'done')) out.push(shortName(c));
  }
  return uniq(out);
}
const joinList = (xs) => xs.length > 2 ? xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1] : xs.join(' and ');
function buildsOn(prereqs) { return prereqs.length ? h('div', { class: 'builds', 'data-builds': prereqs.join(' ') }, 'Builds on: ' + prereqs.map(shortName).join(' and ')) : null; }
function missingNote(missing) { return missing.length ? h('div', { class: 'missing', 'data-missing': missing.join(' ') }, 'Opens after you finish ' + missing.map(shortName).join(' and ') + '.') : null; }
function openFromOverall(pid, n, missing) {
  if (missing.length) return;
  app.state.settings.module_path_id = pid; sessionStorage.removeItem('lp:filter'); save();
  location.hash = n ? '#/step/' + n : '#/path'; route();
}
// Overall path never shows "(proof of concept)".
const overallTitle = (id) => STEPS_HEADING[id] || neutral(app.paths[id]?.title || id);
// Brief 004: the four coloured areas of the approved bird's-eye sketch.
const MAP_AREAS = [
  { id: 'shrinkage', label: ['Model assessment', 'and shrinkage'], topics: ['mp-bias-variance-knn', 'mp-regularisation', 'mp-post-double-lasso'] },
  { id: 'trees', label: ['Trees and', 'ensembles'], topics: ['mp-sample-week', 'mp-trees-ensembles-more-practice'] },
  { id: 'dimred', label: ['Dimensionality reduction'], topics: ['mp-dimensionality-reduction'] },
  { id: 'nn', label: ['Neural networks and optimisation'], topics: ['mp-nn-layers-losses', 'mp-gradient-descent-backprop', 'mp-sgd-variants'] }
];
// Positions in the sketch's 370 × 1040 map (circle centres; label placement as in the sketch).
const MAP_POS = {
  'mp-bias-variance-knn': { x: 92, y: 108, lab: 'below', lx: 17, ly: 154, lw: 150 },
  'mp-regularisation': { x: 92, y: 268, lab: 'below', lx: 17, ly: 316, lw: 150 },
  'mp-post-double-lasso': { x: 92, y: 428, lab: 'below', lx: 17, ly: 474, lw: 150 },
  'mp-sample-week': { x: 278, y: 108, lab: 'below', lx: 203, ly: 154, lw: 150 },
  'mp-trees-ensembles-more-practice': { x: 278, y: 278, lab: 'below', lx: 203, ly: 324, lw: 150 },
  'mp-dimensionality-reduction': { x: 185, y: 590, lab: 'below', lx: 70, ly: 636, lw: 230 },
  'mp-nn-layers-losses': { x: 185, y: 800, lab: 'right', lx: 228, ly: 786, lw: 130 },
  'mp-gradient-descent-backprop': { x: 168, y: 900, lab: 'left', lx: 8, ly: 886, lw: 118 },
  'mp-sgd-variants': { x: 200, y: 992, lab: 'right', lx: 236, ly: 972, lw: 126 }
};
const MAP_H = 1040, MAP_W = 370;
const SVGNS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const pct = (v, of) => (v / of * 100).toFixed(3) + '%';
const STEP_SHORT = { primer: 'Primer', workedexample: 'Worked example', dragmatch: 'Match the terms', jumbledcode: 'Put the steps in order' };
const MAP_STATUS = { done: 'Done', 'in-progress': 'In progress', 'not-started': 'Not started', waiting: 'Waiting' };
const joinNames = (cs) => cs.map(shortName).join(' and ');
let mapReturn = null; // topic whose panel was open when leaving the map, so coming back returns to the same place

function mapTopic(pid) {
  const steps = stepsOf(pid); const tst = topicStatus(pid); const tpre = topicPrereqs(pid); const tmiss = missingFor(tst, tpre);
  const done = steps.filter(s => stepStatus(s) === 'done').length;
  const ms = tmiss.length ? 'waiting' : tst;
  const line = tmiss.length ? 'Waiting on ' + joinNames(tmiss) : tst === 'not-started' ? 'Not started' : `${done} of ${steps.length} steps done`;
  return { pid, steps, tst, tpre, tmiss, done, ms, line };
}
function mapBackground(topics) {
  const svg = svgEl('svg', { class: 'bg', viewBox: `0 0 ${MAP_W} ${MAP_H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' });
  svg.append(svgEl('rect', { width: MAP_W, height: MAP_H, fill: '#e8eef1' }));
  svg.append(svgEl('path', { d: 'M0 0 H370 V300 C280 330 200 290 120 322 C60 346 20 320 0 334 Z', fill: '#dce8d4' }));
  svg.append(svgEl('path', { d: 'M0 500 C90 470 160 520 250 486 C310 464 345 496 370 482 V680 C280 710 190 670 110 704 C50 728 20 700 0 714 Z', fill: '#f0e7d4' }));
  svg.append(svgEl('path', { d: 'M0 760 C80 730 170 780 250 748 C310 726 345 756 370 744 V1040 H0 Z', fill: '#e4dcf0' }));
  const SOLID = { shrinkage: '#7eaa78', trees: '#8fb0a0', nn: '#b3a4cc' };
  const DASH = { shrinkage: '#b7c3b4', trees: '#9bb4cc', nn: '#c3b6d8' };
  for (const t of topics) {
    const from = TOPIC_LINKS[t.pid]?.before; if (!from || !MAP_POS[from] || !MAP_POS[t.pid] || !topics.some(x => x.pid === from)) continue;
    const a = MAP_POS[from], b = MAP_POS[t.pid];
    const waiting = t.ms === 'waiting';
    const area = MAP_AREAS.find(g => g.topics.includes(t.pid))?.id;
    const src = topics.find(x => x.pid === from);
    let d;
    if (a.x === b.x) d = `M${a.x} ${a.y} C${a.x} ${a.y + 67} ${b.x} ${b.y - 63} ${b.x} ${b.y}`;
    else { const my = (a.y + b.y) / 2; d = `M${a.x} ${a.y} C${a.x - 35} ${my - 10} ${b.x - 23} ${my - 5} ${b.x} ${b.y}`; }
    const stroke = waiting ? DASH[area] : (src?.tst === 'done' ? SOLID[area] : SOLID[area]);
    svg.append(svgEl('path', { d, class: 'road' + (waiting ? ' dashed' : ''), stroke, 'data-road': from + '>' + t.pid, ...(waiting ? { 'stroke-dasharray': '2 16' } : {}) }));
  }
  return svg;
}

function overall(main) {
  TEACH = null;
  const ids = allTopicIds();
  const known = MAP_AREAS.flatMap(g => g.topics);
  const topics = ids.map(mapTopic);
  const byId = Object.fromEntries(topics.map(t => [t.pid, t]));
  const here = app.state.settings.module_path_id;

  const key = h('ul', { class: 'mapkey', 'aria-label': 'Key' },
    [['done', 'Done'], ['in-progress', 'In progress'], ['not-started', 'Not started'], ['waiting', 'Waiting']].map(([k, t]) => h('li', {}, h('i', { class: 'k-' + k, 'aria-hidden': 'true' }), t)));

  const map = h('div', { class: 'omap', id: 'overall-map', role: 'group', 'aria-label': 'Map of topics' });
  map.append(mapBackground(topics));
  for (const g of MAP_AREAS) {
    if (!g.topics.some(p => byId[p])) continue;
    const first = MAP_POS[g.topics[0]];
    const cls = 'mreg r-' + g.id;
    const lab = h('div', { class: cls, 'aria-hidden': 'true' }, g.label.flatMap((t, i) => [i ? h('br') : null, t]));
    if (g.id === 'trees') { lab.style.right = pct(16, MAP_W); lab.style.top = pct(12, MAP_H); }
    else if (g.id === 'shrinkage') { lab.style.left = pct(16, MAP_W); lab.style.top = pct(12, MAP_H); }
    else if (g.id === 'dimred') { lab.style.left = pct(16, MAP_W); lab.style.top = pct(530, MAP_H); }
    else { lab.style.left = pct(16, MAP_W); lab.style.top = pct(730, MAP_H); }
    map.append(lab);
  }
  const order = MAP_AREAS.flatMap(g => g.topics).filter(p => byId[p]).concat(ids.filter(p => !known.includes(p)));
  for (const pid of order) {
    const t = byId[pid]; const pos = MAP_POS[pid];
    if (!pos) continue; // topics outside the sketch are listed below the map
    const title = overallTitle(pid); const isHere = pid === here;
    const name = [title, MAP_STATUS[t.ms] + (t.ms === 'waiting' ? ' on ' + joinNames(t.tmiss) : ''), t.tst !== 'not-started' || t.ms === 'waiting' ? `${t.done} of ${t.steps.length} steps done` : null, isHere ? 'You are here' : null].filter(Boolean).join(', ');
    const btn = h('button', { type: 'button', class: 'mnode s-' + t.ms + (isHere ? ' here' : ''), 'data-topic-node': pid, 'data-status': t.tst, 'data-map-status': t.ms, 'aria-label': name, 'aria-haspopup': 'dialog',
      onclick: () => openPanel(pid, btn) },
      isHere ? h('span', { class: 'ring', 'aria-hidden': 'true' }) : null,
      h('span', { class: 'face', 'aria-hidden': 'true' }, t.ms === 'done' ? '✓' : ''));
    btn.style.left = pct(pos.x, MAP_W); btn.style.top = pct(pos.y, MAP_H);
    map.append(btn);
    const lab = h('div', { class: 'mlab l-' + pos.lab, 'aria-hidden': 'true', 'data-label-for': pid }, title, h('small', {}, t.line));
    lab.style.left = pct(pos.lx, MAP_W); lab.style.top = pct(pos.ly, MAP_H); lab.style.width = pct(pos.lw, MAP_W);
    lab.addEventListener('click', () => { btn.focus({ preventScroll: true }); openPanel(pid, btn); });
    if (isHere) {
      const tag = h('span', { class: 'mhere', 'aria-hidden': 'true' }, 'You are here');
      if (pos.lab === 'below' && pid !== 'mp-dimensionality-reduction') {
        // beside the circle, on the side facing the middle of the map (as in the sketch)
        tag.style.top = pct(pos.y - 22, MAP_H);
        if (pos.x < MAP_W / 2) tag.style.left = pct(pos.x + 40, MAP_W); else { tag.style.right = pct(MAP_W - pos.x + 40, MAP_W); }
      } else { tag.style.left = pct(pos.x, MAP_W); tag.style.top = pct(pos.y - 58, MAP_H); tag.classList.add('above'); }
      map.append(tag);
    }
    map.append(lab);
  }
  const extra = ids.filter(p => !MAP_POS[p]);
  main.append(h('h1', {}, 'Overall path'),
    h('p', { class: 'muted' }, 'All the topics on one map. Tap a topic to see its steps. Some topics build on earlier ones: a new topic or step opens from here once the parts it builds on are finished. Anything you have already started stays open.'),
    key, map);
  if (extra.length) main.append(h('ul', { class: 'mapextra' }, extra.map(pid => h('li', {}, h('button', { type: 'button', class: 'btn secondary', onclick: (e) => openPanel(pid, e.currentTarget) }, overallTitle(pid))))));

  // ---- panel ----
  let panel = null, opener = null, savedScroll = 0, inerted = [];
  function closePanel(restore = true) {
    if (!panel) return;
    panel.remove(); panel = null;
    for (const el of inerted) el.inert = false; inerted = [];
    document.body.classList.remove('panel-open');
    window.scrollTo(0, savedScroll);
    if (restore && opener?.isConnected) opener.focus({ preventScroll: true });
    window.scrollTo(0, savedScroll);
  }
  function leaveTo(pid, n, missing) {
    mapReturn = { pid, y: savedScroll }; closePanel(false);
    if (n && !missing.length) sessionStorage.setItem(FROM_OVERALL, JSON.stringify({ pid, y: savedScroll }));
    else sessionStorage.removeItem(FROM_OVERALL); // "Open this topic" goes to the topic's normal path
    openFromOverall(pid, n, missing);
  }
  function openPanel(pid, from) {
    if (panel) closePanel(false);
    opener = from; savedScroll = window.scrollY;
    const t = byId[pid]; const title = overallTitle(pid);
    const sub = [t.tpre.length ? 'Builds on: ' + joinNames(t.tpre) : null, `${t.done} of ${t.steps.length} steps done`].filter(Boolean).join(' · ');
    const list = h('ul', { class: 'psteps' });
    for (const s of t.steps) {
      const st = stepStatus(s); const pre = stepPrereqs(s); const miss = stepMissing(s);
      const stTxt = st === 'done' ? 'Done' : st === 'in-progress' ? 'In progress' : 'Not started';
      const row = h('button', { type: 'button', class: 'prow' + (miss.length ? ' waiting' : ''), 'data-step-node': pid + '/' + s.n, 'data-status': st, 'aria-disabled': miss.length ? 'true' : null,
        'aria-label': `Step ${s.n}: ${stepTitle(s)}, ${stTxt}${miss.length ? ', waiting: opens after you finish ' + joinList(miss) : ''}`,
        onclick: miss.length ? null : () => leaveTo(pid, s.n, miss) },
        h('span', { class: 'sn' + (st === 'done' ? ' d' : st === 'in-progress' ? ' n' : ''), 'aria-hidden': 'true' }, String(s.n)),
        h('span', { class: 'x' }, h('span', { class: 'pn' }, STEP_SHORT[s.unit.type] || s.unit.type), s.units.length > 1 ? h('small', {}, s.units.length + ' sets') : null,
          pre.length ? h('small', { class: 'builds', 'data-builds': pre.join(' ') }, 'Builds on: ' + joinNames(pre)) : null,
          miss.length ? h('small', { class: 'missing', 'data-missing': miss.join(' ') }, 'Opens after you finish ' + joinList(miss) + '.') : null),
        h('span', { class: 'chip' + (st === 'done' ? ' done' : st === 'in-progress' ? ' now' : '') + (miss.length ? ' wait' : ''), 'aria-hidden': 'true' }, miss.length ? 'Waiting' : st === 'done' ? '✓ Done' : stTxt));
      list.append(h('li', {}, row));
    }
    const dg = pathDiagnostic(app.paths[pid]);
    if (dg) { const d = app.state.diagnostics[dg.id]; const dt = d?.post ? 'Done (before and after)' : d?.pre ? 'Done (before)' : 'Optional';
      // Brief 006: on a topic that is still waiting, the optional concept check does not open from the panel either
      // (unless it was already started). It stays optional and ungated on the numbered topic path.
      const cwait = t.tmiss.length > 0 && !(d?.pre || d?.post);
      list.append(h('li', {}, h('button', { type: 'button', class: 'prow check' + (cwait ? ' waiting' : ''), 'data-step-node': pid + '/check', 'aria-disabled': cwait ? 'true' : null,
        'aria-label': 'Optional concept check, ' + dt + (cwait ? ', waiting: opens after you finish ' + joinNames(t.tmiss) : ''), onclick: cwait ? null : () => leaveTo(pid, 'diagnostic', []) },
        h('span', { class: 'sn opt', 'aria-hidden': 'true' }, '?'), h('span', { class: 'x' }, h('span', { class: 'pn' }, 'Optional concept check'),
          cwait ? h('small', { class: 'missing', 'data-missing': t.tmiss.join(' ') }, 'Opens after you finish ' + joinNames(t.tmiss) + '.') : null),
        h('span', { class: 'chip' + (d?.pre ? ' done' : '') + (cwait ? ' wait' : ''), 'aria-hidden': 'true' }, cwait ? 'Waiting' : d?.post ? '✓ Done (before & after)' : d?.pre ? '✓ Done (before)' : 'Optional')))); }
    const closeBtn = h('button', { type: 'button', class: 'pclose', 'aria-label': 'Close', onclick: () => closePanel() }, h('span', { 'aria-hidden': 'true' }, '×'));
    const go = t.tmiss.length
      ? h('button', { type: 'button', class: 'pgo waiting', id: 'panel-open-topic', 'aria-disabled': 'true' }, 'Open this topic')
      : h('button', { type: 'button', class: 'pgo', id: 'panel-open-topic', onclick: () => leaveTo(pid, null, []) }, 'Open this topic');
    const box = h('div', { class: 'mpanel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'panel-title', id: 'topic-panel', 'data-topic': pid, tabindex: '-1' },
      h('div', { class: 'grab', 'aria-hidden': 'true' }), closeBtn,
      h('h2', { id: 'panel-title' }, title),
      h('p', { class: 'b', 'data-builds': t.tpre.join(' ') }, sub),
      t.tmiss.length ? h('p', { class: 'missing', 'data-missing': t.tmiss.join(' ') }, 'Opens after you finish ' + joinNames(t.tmiss) + '. You can look at its steps now.') : null,
      list, go);
    const dim = h('div', { class: 'mdim', id: 'topic-dim' });
    dim.addEventListener('click', () => closePanel());
    panel = h('div', { class: 'mlayer' }, dim, box);
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); closePanel(); return; }
      if (e.key !== 'Tab') return;
      const f = [...box.querySelectorAll('button:not([disabled])')]; if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === f.length - 1 || i === -1)) { e.preventDefault(); f[0].focus(); }
    });
    document.body.append(panel);
    for (const el of [document.querySelector('#hdr'), document.querySelector('#main'), document.querySelector('#banners'), document.querySelector('.skip')]) if (el) { el.inert = true; inerted.push(el); }
    document.body.classList.add('panel-open');
    window.scrollTo(0, savedScroll);
    closeBtn.focus({ preventScroll: true });
  }
  const back = prevRoute === 'step' ? fromOverall() : null;
  sessionStorage.removeItem(FROM_OVERALL);
  if (back && byId[back.pid]) {
    mapReturn = null;
    const btn = map.querySelector(`[data-topic-node="${back.pid}"]`);
    requestAnimationFrame(() => { window.scrollTo(0, back.y); openPanel(back.pid, btn); window.scrollTo(0, back.y); });
  } else if (mapReturn) {
    const r = mapReturn; mapReturn = null;
    const btn = map.querySelector(`[data-topic-node="${r.pid}"]`);
    requestAnimationFrame(() => { window.scrollTo(0, r.y); btn?.focus({ preventScroll: true }); window.scrollTo(0, r.y); });
  }
}

function settings(main) {
  const st = S.status; const s = app.state.settings; const msg = h('div', { 'aria-live': 'polite' }); const imp = h('div', { 'aria-live': 'polite' });
  const known = new Set(Object.keys(app.units)); const fsa = F.fsaAvailable();
  const doneCount = Object.values(app.state.steps).filter(x => x.status === 'done').length;
  const say = (cls, t) => { msg.textContent = ''; msg.append(h('p', { class: cls }, t)); };
  async function handleFile(file) {
    imp.textContent = '';
    try {
      const { state, dropped } = await F.parseFile(file, app.cfg.app_version, known);
      const n = Object.values(state.steps).filter(x => x.status === 'done').length;
      imp.append(h('div', { class: 'warn', id: 'confirm' }, h('b', {}, 'Replace your progress?'), h('p', {}, `This replaces your progress on this device (${doneCount} steps done${st.lastSaved ? ', saved ' + time(st.lastSaved) : ''}) with the progress in the file (${n} steps done${state.saved_at ? ', saved ' + new Date(state.saved_at).toLocaleString('en-GB') : ''}).` + (dropped.length ? ` ${dropped.length} item(s) in the file are not in this version and will be skipped.` : '')),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', id: 'replace', onclick: async () => { for (const k of Object.keys(app.state)) delete app.state[k]; Object.assign(app.state, state); await S.flush(); imp.textContent = ''; imp.append(h('p', { class: 'okbox' }, 'Progress loaded from the file.')); header(); } }, 'Replace'), h('button', { class: 'btn secondary', onclick: () => { imp.textContent = ''; } }, 'Cancel'))));
    } catch (e) {
      imp.append(h('div', { class: 'err', id: 'importerr' }, h('b', {}, 'This file couldn’t be loaded. '), (e instanceof F.ImportError ? e.message : 'Something went wrong reading the file.') + ' Nothing on this device was changed. Choose a file you saved from this app, or go back to ', h('a', { href: '#/path' }, 'My path'), '.'));
    }
  }
  const upload = h('input', { type: 'file', accept: '.json,application/json', class: 'sr', id: 'uploadinput', onchange: (e) => e.target.files[0] && handleFile(e.target.files[0]) });
  const pers = { granted: '✓ Granted', 'not-granted': 'Not granted', unavailable: 'Not available' }[st.persisted] || 'Not asked yet';
  main.append(h('div', { class: 'row' }, h('h1', {}, 'Settings'), h('span', { class: 'muted' }, 'Save, load and look after your progress. Everything stays on this device.')),
    h('div', { class: 'grid2s', style: 'margin-top:12px' }, h('div', {},
      h('section', { class: 'card', id: 'save' }, h('h2', {}, 'Save or export your progress'), h('p', { class: 'muted small' }, 'Keep a copy as a file, for example on your M: drive on a University computer. The copy contains no name or personal details.'),
        h('div', { class: 'row' }, fsa ? h('button', { class: 'btn primary', id: 'savefile', onclick: async () => { try { const n = await F.saveToFile(app.state, !!st.fileSaved); say('okbox', `Saved to ${n} at ${time(new Date().toISOString())}.`); } catch (e) { if (e.name !== 'AbortError') say('err', 'The file couldn’t be saved. Use “Download a copy” instead; nothing was lost.'); } } }, 'Save to a file…') : null,
          h('button', { class: fsa ? 'btn secondary' : 'btn primary', id: 'download', onclick: async () => {
            if (F.canShareFile()) { const r = await F.shareFile(app.state); if (r === 'shared') return say('okbox', 'Your progress file was shared. Choose Save to Files to keep it.'); if (r === 'cancelled') return say('note', 'Your progress file was not saved. Tap again when you are ready.'); }
            F.download(app.state); say('okbox', 'A copy of your progress file was downloaded. On a University computer, move it to your M: drive.'); } }, F.canShareFile() ? 'Save a copy…' : 'Download a copy')),
        h('p', { class: 'small muted' }, F.canShareFile() ? '“Save a copy…” opens the share sheet, where you can choose Save to Files.' : '“Download a copy” always works, including when saving to a file isn’t available in your browser.'), msg),
      h('section', { class: 'card', id: 'load' }, h('h2', {}, 'Load progress from a file'), h('p', { class: 'muted small' }, 'Use a copy you saved earlier, for example to carry on from another computer.'),
        h('div', { class: 'row' }, fsa ? h('button', { class: 'btn secondary', onclick: async () => { try { handleFile(await F.pickFile()); } catch {} } }, 'Load from a file…') : null, h('label', { class: 'btn secondary', for: 'uploadinput' }, 'Upload a downloaded copy'), upload), imp)),
    h('div', {},
      h('section', { class: 'card' }, h('h2', {}, 'Where your progress is kept'),
        h('div', { class: 'row', style: 'justify-content:space-between' }, h('span', {}, h('b', {}, st.backend === 'session' ? 'Saved for this tab only' : 'Saved on this device'), h('br'), h('span', { class: 'small muted' }, st.backend === 'session' ? 'University computer: progress disappears when this tab closes. Save your progress file before you leave.' : st.lastSaved ? 'Last saved automatically at ' + time(st.lastSaved) : 'Saves automatically as you work')), h('span', { class: 'chip ' + (st.backend === 'memory' ? '' : 'done'), id: 'backend' }, { idb: '✓ Working', ls: '✓ Working (simple storage)', memory: 'Not saving – download a copy', session: '✓ This tab only (University computer)' }[st.backend])),
        h('div', { class: 'row', style: 'justify-content:space-between;margin-top:10px' }, h('span', {}, h('b', {}, 'Protected from automatic clearing'), h('br'), h('span', { class: 'small muted' }, 'Your browser can be asked to keep this app’s data')), h('span', { class: 'chip', id: 'persist' }, pers), st.persisted !== 'granted' && st.persisted !== 'unavailable' ? h('button', { class: 'btn secondary', onclick: async () => { await S.persist(true); route(); } }, 'Ask the browser') : null),
        h('p', { class: 'small muted' }, 'University computers: progress may be cleared when you log off, so save a copy to a file before you leave.')),
      h('section', { class: 'card' }, h('h2', {}, 'University computer'), h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'unitick', checked: s.mws_hint || null, onchange: async (e) => { await setUniversityMode(e.target.checked); route(); } }), h('span', {}, h('b', {}, 'This is a University computer'), h('br'), h('span', { class: 'small muted' }, 'Shows the reminder to save a copy before you log off. Progress is then kept only while this tab is open, and disappears when you close it, so save your progress file before you leave. Optional.')))),
      h('section', { class: 'card' }, h('h2', {}, 'Motion'), h('div', { class: 'row', style: 'justify-content:space-between' }, h('span', {}, h('b', {}, 'Reduce motion'), h('br'), h('span', { class: 'small muted' }, 'Follows your device setting. You can also choose here.')),
        h('div', { class: 'seg-ctl', role: 'group', 'aria-label': 'Reduce motion' }, [['device', 'Use device setting'], ['on', 'On'], ['off', 'Off']].map(([k, t]) => h('button', { 'aria-pressed': s.motion === k ? 'true' : 'false', onclick: () => { s.motion = k; applyMotion(); save(); route(); } }, t))))),
      h('section', { class: 'card' }, h('h2', {}, 'Start again'), h('p', { class: 'small muted' }, 'Removes all progress from this device. Download a copy first if you might want it back.'), h('button', { class: 'btn secondary', id: 'clear', onclick: (e) => {
        const c = h('div', { class: 'warn' }, 'Remove all progress from this device? ', h('button', { class: 'btn danger', id: 'clearyes', onclick: async () => { await S.clearAll(); location.hash = ''; location.reload(); } }, 'Remove'), h('button', { class: 'btn secondary', onclick: () => c.remove() }, 'Cancel'));
        e.target.after(c); } }, 'Remove my progress…')))));
}
boot().catch(e => { document.querySelector('#main').textContent = 'The app could not start: ' + e.message; console.error(e); });
