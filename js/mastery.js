// Approved mastery rule (phase1_proposal.md section 6; approved 13 Dec 2026).
export const HINT_FACTOR = [1, 0.75, 0.5, 0.35];
export function outcome(correct, hintLevel, confidence) {
  if (!correct) return 0;
  let o = HINT_FACTOR[Math.min(3, hintLevel || 0)];
  if (confidence === 'low') o *= 0.9;
  return o;
}
export function seen(state, concepts) {
  for (const c of concepts) { const m = ensure(state, c); m.score = Math.max(m.score, 1); }
}
function ensure(state, c) { return state.mastery[c] ||= { score: 0, attempts: 0, updated: null }; }
export function update(state, items, hintLevel, confidence, ref) {
  const by = {};
  for (const it of items) {
    (by[it.concept] ||= []).push(outcome(it.correct, hintLevel, confidence));
    if (!it.correct && confidence === 'high') state.review_queue.push({ concept: it.concept, ref, added: new Date().toISOString() });
  }
  for (const [c, os] of Object.entries(by)) {
    const m = ensure(state, c);
    const o = os.reduce((a, b) => a + b, 0) / os.length;
    const k = m.attempts < 2 ? 0.4 : 0.25;
    const oldLevel = Math.floor(m.score);
    let s = m.score + k * (4 * o - m.score);
    s = Math.max(s, oldLevel - 1);
    m.score = Math.min(4, Math.max(0, Math.round(s * 1000) / 1000));
    m.attempts++; m.updated = new Date().toISOString();
  }
}
export const level = (state, c) => Math.floor(state.mastery[c]?.score || 0);
