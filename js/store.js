// Progress. Saved in this browser at once, and in the artifact's private per-person storage when that is available.
const KEY = 'chess-trainer-v1';
export const fresh = () => ({ v: 1, updated: 0, start: 1600, gameR: 1600, puzR: 1600, rated: 0, solved: 0, hist: [], motifs: {}, phases: {}, recent: [], bots: {}, drills: {}, days: {}, seen: [], rep: {}, set: { bot: 'ines', color: 'w', mode: 'coach', depth: 0, alert: 'motif', clock: '0', elo: 0, retry: true } });
export const S = { p: fresh(), mistakes: {}, games: {}, live: null, sync: 'local' };
let db = null, base = '', timer = 0, writing = false; const dirty = new Set();
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function local() { try { localStorage.setItem(KEY, JSON.stringify({ p: S.p, mistakes: S.mistakes, games: S.games, live: S.live })); } catch { /* storage unavailable */ } }
export function load() { try { const d = JSON.parse(localStorage.getItem(KEY)); if (d?.p) { S.p = { ...fresh(), ...d.p, set: { ...fresh().set, ...d.p.set } }; S.mistakes = d.mistakes || {}; S.games = d.games || {}; S.live = d.live; } } catch { /* start fresh */ } }
export function saveLive(x) { S.live = x; local(); }
// what: 'p', 'm/<id>' or 'g/<id>'
export function save(what = 'p') { if (what === 'p') S.p.updated = Date.now(); dirty.add(what); local(); clearTimeout(timer); timer = setTimeout(flush, 1500); }
const plain = x => JSON.parse(JSON.stringify(x));
async function flush() {
  if (!db || writing) return; writing = true;
  try {
    for (const w of [...dirty]) {
      dirty.delete(w); const [k, id] = w.split('/');
      const [path, val] = k === 'p' ? [base + '/profile', S.p] : k === 'm' ? [base + '/mistakes/items/' + id, S.mistakes[id]] : [base + '/games/items/' + id, S.games[id]];
      try { val ? await db.doc(path).set(plain(val)) : await db.doc(path).delete(); } catch (e) { dirty.add(w); throw e; }
    }
    S.sync = 'saved';
  } catch { S.sync = 'local'; clearTimeout(timer); timer = setTimeout(flush, 30000); }
  writing = false; onSync?.();
}
let onSync = null;
export async function connect(cb) {
  onSync = cb; const use = window.claude?.use; if (!use) return;
  try {
    const [d, u] = await Promise.all([use('db'), use('user')]); if (!d || !u) return;
    const id = await u.id(); if (!id) return; const b = 'data/users/' + id;
    const [p, m, g] = await Promise.all([d.doc(b + '/profile').get(), d.collection(b + '/mistakes/items').get(), d.collection(b + '/games/items').get()]);
    if (p.metadata?.fromCache || m.metadata?.fromCache || g.metadata?.fromCache) return;   // not a real answer: never write over it
    if (p.exists && p.data().updated > S.p.updated) { const x = plain(p.data()); S.p = { ...fresh(), ...x, set: { ...fresh().set, ...x.set } }; } else if (S.p.updated) dirty.add('p');
    const mix = (docs, mine, k) => { const there = new Set(); for (const s of docs) { const x = plain(s.data()); there.add(x.id); if (!mine[x.id] || (x.mod || 0) > (mine[x.id].mod || 0)) mine[x.id] = x; else if ((mine[x.id].mod || 0) > (x.mod || 0)) dirty.add(k + x.id); } for (const i in mine) if (!there.has(i)) dirty.add(k + i); };
    mix(m.docs, S.mistakes, 'm/'); mix(g.docs, S.games, 'g/');
    db = d; base = b; S.sync = 'saved'; local(); cb(true); flush();
  } catch { /* keep working locally */ }
}
// Backup as text, for moving between devices or surviving cleared browser data. Restoring replaces the profile and adds games and mistakes.
export const backup = () => JSON.stringify({ app: KEY, p: S.p, mistakes: S.mistakes, games: S.games });
export function restore(text) {
  const d = JSON.parse(text), o = x => x && typeof x === 'object' && !Array.isArray(x); if (d.app !== KEY || !o(d.p) || !Number.isFinite(d.p.gameR) || !Number.isFinite(d.p.puzR)) throw new Error('not a backup');
  S.p = { ...fresh(), ...d.p, set: { ...fresh().set, ...d.p.set } };
  for (const [k, from, to] of [['m/', d.mistakes, S.mistakes], ['g/', d.games, S.games]]) for (const [id, x] of Object.entries(o(from) ? from : {})) if (/^\w{1,90}$/.test(id) && o(x)) { to[id] = x; save(k + id); }
  save();
}
export function reset(start) { const s = S.p.set, rep = S.p.rep || {}, cc = S.p.cc; S.p = { ...fresh(), start, gameR: start, puzR: start, set: s, rep, ...(cc && { cc }) }; save(); }

// ---- ratings and training statistics
const exp = (a, b) => 1 / (1 + 10 ** ((b - a) / 400));
export function rate(kind, opp, score) {
  const n = kind === 'gameR' ? S.p.rated : S.p.solved, K = kind === 'gameR' ? (n < 10 ? 40 : 24) : (n < 30 ? 32 : 16), d = Math.round(K * (score - exp(S.p[kind], opp)));
  S.p[kind] += d; kind === 'gameR' ? S.p.rated++ : S.p.solved++;
  const t = today(), h = S.p.hist, l = h.at(-1), row = { d: t, g: S.p.gameR, p: S.p.puzR }; if (l?.d === t) h[h.length - 1] = row; else h.push(row); if (h.length > 400) h.shift();
  return d;
}
export function tally(keys, ok) { for (const k of new Set(keys)) { const m = S.p.motifs[k] ||= [0, 0]; m[0]++; if (ok) m[1]++; if (m[0] > 60) { m[1] *= .8; m[0] *= .8; } } }
export function did(k) { const d = S.p.days[today()] ||= {}; d[k] = (d[k] || 0) + 1; }
export function streak() { let n = 0; const d = new Date(); if (!S.p.days[today(d)]) d.setDate(d.getDate() - 1); while (S.p.days[today(d)]) { n++; d.setDate(d.getDate() - 1); } return n; }
const DAY = 864e5, BOX = [0, 1, 3, 7, 21, 60];
export function addMistake(x) { const id = 'm' + x.fen.split(' ').slice(0, 2).join('').replace(/[^\w]/g, '').slice(0, 80); if (S.mistakes[id]) return false; S.mistakes[id] = { ...x, id, box: 0, due: Date.now(), t: Date.now(), mod: Date.now() }; save('m/' + id); return true; }
export function gradeMistake(id, ok) { const m = S.mistakes[id]; if (!m) return; m.box = ok ? Math.min(5, m.box + 1) : 0; m.due = Date.now() + (ok ? BOX[m.box] * DAY : 6e5); m.mod = Date.now(); save('m/' + id); }
export const due = () => Object.values(S.mistakes).filter(m => m.due <= Date.now()).sort((a, b) => a.due - b.due);
