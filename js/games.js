// The player's chess.com games: import, openings report, and a scan for tactics. Uses chess.com's public data, which needs a username only.
// Games stay in this browser under their own key, because they can always be fetched again.
import { Chess } from '../lib/chess.js';
import { S, save, did } from './store.js';
import { play, uci } from './tactics.js';
import { grade, explain, GRADE } from './coach.js';
import { loadBook, bookAt, lineFor } from './openings.js';

const API = 'https://api.chess.com/pub/player/', KEY = 'chess-trainer-cc', MAX = 1500, PACE = 1200, PLY = 24, SPANS = [[3, 'Last 3 months'], [12, 'Last 12 months'], [36, 'Last 3 years'], [999, 'Everything']];
const KINDS = [['std', 'All except bullet'], ['rapid', 'Rapid'], ['blitz', 'Blitz'], ['bullet', 'Bullet'], ['daily', 'Daily'], ['all', 'Everything']];
const epd = f => f.split(' ').slice(0, 4).join(' '), wait = ms => new Promise(r => setTimeout(r, ms)), pct = (s, n) => Math.round(s / n * 100) + '%', times = n => n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times', moveNo = i => Math.floor(i / 2) + 1 + (i % 2 ? '…' : '.');
const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];

// One game as chess.com sends it, reduced to what the trainer needs. Null for variants, odd starts and unfinished games.
export function slim(g, user) {
  if (g?.rules !== 'chess' || !g.pgn || !g.white || !g.black || /\[(SetUp|FEN) "/.test(g.pgn) && !/\[FEN "rnbqkbnr\/pppppppp\/8\/8\/8\/8\/PPPPPPPP\/RNBQKBNR w KQkq/.test(g.pgn)) return null;
  const me = user.toLowerCase(), c = String(g.white.username).toLowerCase() === me ? 'w' : String(g.black.username).toLowerCase() === me ? 'b' : null; if (!c) return null;
  const mine = c === 'w' ? g.white : g.black, opp = c === 'w' ? g.black : g.white, body = g.pgn.replace(/^\s*\[[^\n]*\]\s*$/gm, '').replace(/\{[^}]*\}/g, ' '), m = body.split(/\s+/).filter(t => /^(O-O|[a-hKQRBN])/.test(t)).map(t => t.replace(/[?!]+$/, '')); if (m.length < 6) return null;
  const s = mine.result === 'win' ? 1 : DRAWS.includes(mine.result) ? .5 : 0;
  return { id: String(g.url || g.uuid || g.end_time).split('/').pop(), t: (g.end_time || 0) * 1000, c, o: String(opp.username), e: +opp.rating || 0, r: +mine.rating || 0, s, how: s === 1 ? opp.result : mine.result, k: g.time_class, u: /^https:\/\/www\.chess\.com\//.test(g.url) ? g.url : '', m: m.join(' ') };
}
async function get(url) {
  for (let i = 0; ; i++) {
    let r; try { r = await fetch(url); } catch { throw new Error('Chess.com could not be reached. Check your connection and try again.'); }
    if (r.ok) { try { return await r.json(); } catch { throw new Error('Chess.com sent an answer that could not be read. Try again later.'); } } if (r.status === 404 || r.status === 410) throw new Error('Chess.com has no player with that username. Check the spelling.'); if (r.status === 429 && i < 2) { await wait(5000 * (i + 1)); continue; } if (r.status === 429 || r.status === 403) throw Object.assign(new Error('Chess.com is limiting downloads right now. Wait about an hour, then try again.'), { slow: true });
    throw new Error(`Chess.com answered with an error (${r.status}). Try again in a few minutes.`);
  }
}
let D = null; try { D = JSON.parse(localStorage.getItem(KEY)); } catch { /* none */ } if (!D?.games) D = null;
function store() { for (; D;) { try { localStorage.setItem(KEY, JSON.stringify(D)); return true; } catch { if (D.games.length < 60) return false; D.games.length = Math.floor(D.games.length * .8); D.trimmed = true; } } localStorage.removeItem(KEY); return true; }

export function makeGames(ctx) {
  const { board, esc, opt, panel, bar, strip, anal, nameAt, keep, movesHtml, noteTag, ready } = ctx; let idx = null, idxKey = '', building = null;
  const kind = () => S.p.set.cc || 'std', pool = () => (D?.games || []).filter(g => kind() === 'all' || (kind() === 'std' ? g.k !== 'bullet' : g.k === kind()));
  const pgnOf = g => { const q = s => String(s).replace(/["\\]/g, ''), res = g.s === .5 ? '1/2-1/2' : (g.s === 1) === (g.c === 'w') ? '1-0' : '0-1'; return `[White "${q(g.c === 'w' ? D.user : g.o)}"]\n[Black "${q(g.c === 'w' ? g.o : D.user)}"]\n[Date "${new Date(g.t).toISOString().slice(0, 10).replace(/-/g, '.')}"]\n[Result "${res}"]\n\n${g.m} ${res}`; };
  // Every opening position from the chosen games: how often, how it scored, and what was played. Shared starts are worked out once.
  async function build() {
    const key = kind() + '|' + (D?.games.length || 0) + '|' + (D?.at || 0); if (idx && idxKey === key) return idx; if (building?.key === key) return building.p;
    const p = (async () => {
      await ready(); const root = { fen: new Chess().fen(), path: [], nm: '', kids: new Map() }, out = { w: new Map(), b: new Map(), fam: { w: {}, b: {} } }; let t0 = performance.now();
      for (const g of pool()) {
        let n = root; const at = [], seen = new Set();
        for (const san of g.m.split(' ').slice(0, PLY)) { let k = n.kids.get(san); if (!k) { let m; try { m = new Chess(n.fen).move(san); } catch { break; } k = { fen: m.after, u: uci(m), path: [...n.path, uci(m)], nm: nameAt(m.after) || n.nm, kids: new Map() }; n.kids.set(san, k); } at.push([n, san, k]); n = k; }
        const full = n.nm || 'Unnamed opening', fam = full.split(':')[0].split(',')[0], f = out.fam[g.c][fam] ||= { name: fam, color: g.c, n: 0, s: 0, games: [], vars: {} }; f.n++; f.s += g.s; f.games.push(g); const v = f.vars[full] ||= [0, 0]; v[0]++; v[1] += g.s;
        for (const [a, san, b] of at) { const k = epd(a.fen); if (seen.has(k)) continue; seen.add(k); let x = out[g.c].get(k); if (!x) out[g.c].set(k, x = { fen: a.fen, path: a.path, n: 0, s: 0, by: {}, fams: new Set() }); x.n++; x.s += g.s; x.fams.add(fam); const y = x.by[san] ||= { san, u: b.u, n: 0, s: 0, g: g.id, after: b.fen }; y.n++; y.s += g.s; }
        if (performance.now() - t0 > 40) { await wait(0); t0 = performance.now(); }
      }
      idx = out; idxKey = key; building = null; return out;
    })(); building = { key, p }; return p;
  }
  const seenAt = (fen, color) => idx && idx[color].get(epd(fen));
  const M = {
    view: 'home', tk: 0, show() { this.err = ''; this.draw(); }, hide() { this.tk++; ctx.stop(); document.body.classList.remove('list'); this.busy = this.busy === 'import' ? 'import' : ''; },
    has: () => !!D, count: () => D?.games.length || 0, prepare: () => D ? build() : Promise.resolve(null), seenAt,
    // Shown inside the opening trainer: what the player did here before.
    line(fen, color, buttons) { const x = seenAt(fen, color); if (!x) return ''; const mv = Object.values(x.by).sort((a, b) => b.n - a.n), me = fen.split(' ')[1] === color; return `<div class="say own"><h3>In your games</h3><p>You reached this ${times(x.n)} as ${color === 'w' ? 'White' : 'Black'} and scored ${pct(x.s, x.n)}. ${me ? 'You played' : 'They played'} ${mv.slice(0, 4).map(y => `<b>${esc(y.san)}</b> ${times(y.n)} (${pct(y.s, y.n)})`).join(', ')}.</p>${buttons ? `<div class="row">${mv.slice(0, 4).map(y => `<button data-act="pick" data-u="${y.u}">${esc(y.san)}</button>`).join('')}</div>` : ''}</div>`; },

    // ---- import
    async connect(f) { const u = document.getElementById('cc-u').value.trim().replace(/^@/, '').replace(/^.*chess\.com\/(?:member|players?)\//i, '').replace(/\/.*$/, ''); this.typed = u; if (!/^[\w-]{2,40}$/.test(u)) { this.err = 'Enter your chess.com username, for example the name shown on your profile.'; return this.draw(); } await this.pull(u, +document.getElementById('cc-s').value); },
    refresh() { this.pull(D.name, D.span); },
    async pull(name, span) {
      if (this.busy) return; this.busy = 'import'; this.err = ''; this.prog = [0, 1, 0]; this.draw(); const user = name.toLowerCase();
      try {
        const list = (await get(API + encodeURIComponent(user) + '/games/archives')).archives || [], months = list.map(u => /\/(\d{4})\/(\d{2})$/.exec(u)).filter(Boolean).map(m => m[1] + '/' + m[2]).sort().reverse();
        const now = new Date(), from = new Date(now.getFullYear(), now.getMonth() - span + 1, 1), min = span > 900 ? '' : `${from.getFullYear()}/${String(from.getMonth() + 1).padStart(2, '0')}`, old = D?.user === user ? D : null, have = new Set(old?.done || []), todo = months.filter(m => m >= min && !have.has(m)), thisMonth = months[0]; let slow = null;
        const games = new Map(); let shown = name, got = 0;
        for (const [i, m] of todo.entries()) { this.prog = [i, todo.length, got]; this.drawProg(); if (i) await wait(PACE); let r; try { r = await get(API + encodeURIComponent(user) + '/games/' + m); } catch (e) { if (!games.size && !old) throw e; slow = [e, todo.length - i]; break; } if (m !== thisMonth) have.add(m); for (const g of r.games || []) { const x = slim(g, user); if (!x) continue; games.set(x.id, x); got++; const w = g.white.username; shown = w.toLowerCase() === user ? w : g.black.username; } if (games.size >= MAX) break; }
        for (const g of old?.games || []) if (!games.has(g.id)) games.set(g.id, g); const all = [...games.values()].sort((a, b) => b.t - a.t).slice(0, MAX), before = new Set((old?.games || []).map(g => g.id));
        if (!all.length) throw new Error(months.length ? 'No standard chess games were found in that period. Try a longer one.' : 'That account has no finished games yet.');
        const add = all.filter(g => !before.has(g.id)).length; D = { user, name: shown, span, done: [...have], at: Date.now(), games: all, scan: old?.scan || {}, found: old?.found || [], habits: {} }; idx = null; S.p.cc = shown; save(); if (!store()) this.err = 'Your browser has no room to keep the games, so they will be gone when you close the app.';
        this.msg = old ? (add ? `${add} new game${add > 1 ? 's' : ''} added.` : 'You are up to date.') : `${all.length} games imported.`; if (slow) this.err = `${slow[0].message} ${slow[1]} month${slow[1] > 1 ? 's are' : ' is'} still missing. Everything downloaded so far is saved, and Get new games will fetch the rest.`;
      } catch (e) { this.err = e.message; }
      this.busy = ''; if (ctx.active(this)) this.draw(); this.msg = '';
    },
    drawProg() { const p = document.getElementById('cc-p'); if (p) { p.max = this.prog[1] || 1; p.value = this.prog[0]; document.getElementById('cc-pt').textContent = `Month ${this.prog[0] + 1} of ${this.prog[1]}, ${this.prog[2]} games so far.`; } },
    setKind(b) { S.p.set.cc = b.value; save(); this.shown = 20; this.draw(); }, forget() { if (!this.sure) { this.sure = true; return this.draw(); } this.sure = false; this.busy = ''; D = null; idx = null; store(); delete S.p.cc; save(); this.draw(); },
    go(b) { this.view = b.dataset.v; this.tk++; ctx.stop(); this.busy = ''; scrollTo(0, 0); this.draw(); }, more() { this.shown = (this.shown || 20) + 20; this.draw(); },
    full(b) { const g = D.games.find(x => x.id === b.dataset.id); if (g) ctx.review(pgnOf(g), g.c, +b.dataset.at || 0); },

    // ---- openings
    fam(b) { this.f = [b.dataset.c, b.dataset.n]; this.view = 'fam'; scrollTo(0, 0); this.draw(); },
    async habits(f) {                       // repeated opening moves that strong players avoid or Stockfish dislikes
      const key = [kind(), f.color, f.name].join('|'), sig = f.n + '|' + D.at, done = D.habits[key]; if (done?.sig === sig || this.busy === 'habits') return; this.busy = 'habits'; const tk = ++this.tk, live = () => tk === this.tk && ctx.active(this); await loadBook().catch(() => { }); if (!live()) return;
      const list = [], min = f.n >= 6 ? 2 : 1;
      for (const x of idx[f.color].values()) if (x.fams.has(f.name) && x.fen.split(' ')[1] === f.color && x.n >= min) { const rows = bookAt(x.path), T = rows.reduce((s, r) => s + r.m, 0); for (const y of Object.values(x.by)) { if (y.n < min) continue; const r = rows.find(z => z.u === y.u), share = T >= 20 ? (r?.m || 0) / T : null; if (share === null || share < .05) list.push({ x, y, share }); } }
      list.sort((a, b) => b.y.n - a.y.n || a.x.path.length - b.x.path.length); const todo = list.slice(0, 12), out = [];
      for (const [i, { x, y, share }] of todo.entries()) {
        this.hp = [i, todo.length]; const p = document.getElementById('hb'); if (p) { p.max = todo.length; p.value = i; }
        const a = await anal(x.fen, { nodes: 300000, multipv: 3 }); if (!live() || a.stopped) return; const m = play(new Chess(x.fen), y.u), z = await anal(m.after, { nodes: 220000, multipv: 3 }); if (!live() || z.stopped) return; const n = explain({ a, move: m, after: z, depth: 2, who: 'you' }); if (n.drop < 5) continue;
        keep(a, m, n, true); out.push({ g: y.g, i: x.path.length, c: f.color, n: y.n, sc: y.s, k: n.key, san: m.san, u: y.u, best: n.best, bestSan: n.bestSan, fen: x.fen, last: x.path.at(-1), paras: n.paras, share, path: x.path, loss: n.drop });
      }
      out.sort((a, b) => b.loss * b.n - a.loss * a.n); D.habits[key] = { sig, list: out.slice(0, 8), checked: todo.length }; store(); this.busy = ''; this.draw();
    },
    walk() { const f = this.cur, first = f.games.length ? this.common(f) : []; ctx.explore(first, f.color); },
    common(f) { const l = lineFor(f.name); if (l) return l; let p = f.games[0].m.split(' ').slice(0, 10); for (const g of f.games) { const q = g.m.split(' '); let i = 0; while (i < p.length && p[i] === q[i]) i++; p = p.slice(0, i); } const c = new Chess(); return p.map(s => uci(c.move(s))); },
    learn() { const f = this.cur; ctx.learn(f.name, f.color, this.common(f)); },

    // ---- tactics scan: a quick pass over every move, then a careful look at the ones that stand out
    async scan() {
      if (this.busy) { this.tk++; ctx.stop(); this.busy = ''; return this.draw(); } const todo = pool().filter(g => !D.scan[g.id]).slice(0, 10); if (!todo.length) return; this.busy = 'scan'; const tk = ++this.tk, live = () => tk === this.tk && ctx.active(this); this.sp = [0, todo.length, 0]; this.draw(); const WANT = ['brilliant', 'great', 'miss', 'mistake', 'blunder'];
      for (const [gi, g] of todo.entries()) {
        const c = new Chess(); try { c.loadPgn(pgnOf(g)); } catch { D.scan[g.id] = 1; continue; } const h = c.history({ verbose: true }), cand = []; let prev = null;
        for (let i = 0; i <= h.length; i++) {
          const fen = i ? h[i - 1].after : h[0].before, over = i === h.length && new Chess(fen).isGameOver(), a = over ? null : await anal(fen, { nodes: 45000, multipv: 2 }); if (!live() || a?.stopped) return;
          if (prev && h[i - 1].color === g.c && !(i <= 16 && nameAt(fen))) { const q = grade(prev, h[i - 1], a, false, h[i - 2]); if (WANT.includes(q.key)) cand.push({ i: i - 1, k: q.key, d: q.drop }); } prev = a; this.sp = [gi + i / h.length, todo.length, this.sp[2]]; const p = document.getElementById('sc'); if (p) p.value = this.sp[0];
        }
        const good = cand.filter(x => ['brilliant', 'great'].includes(x.k)).slice(0, 5), bad = cand.filter(x => !good.includes(x)).sort((a, b) => b.d - a.d).slice(0, 5), hits = [];
        for (const x of [...good, ...bad]) {
          const m = h[x.i], a = await anal(m.before, { nodes: 350000, multipv: 3 }); if (!live() || a.stopped) return; const end = new Chess(m.after).isGameOver(), z = end ? null : await anal(m.after, { nodes: 250000, multipv: 3 }); if (!live() || z?.stopped) return;
          const n = explain({ a, move: m, after: z, prev: h[x.i - 1], depth: 2, who: 'you' }); if (!WANT.includes(n.key)) continue; const t = n.moment, bad = ['miss', 'mistake', 'blunder'].includes(n.key);
          hits.push({ g: g.id, i: x.i, c: g.c, k: n.key, san: m.san, u: uci(m), best: n.best, bestSan: n.bestSan, fen: m.before, last: x.i ? uci(h[x.i - 1]) : '', paras: n.paras, loss: n.drop, prize: bad && t ? (t.kind === 'sacrifice' ? 'brilliant' : t.gap >= 18 ? 'great' : 'tactic') : '' }); if (bad && hits.filter(y => y.kept).length < 3 && keep(a, m, n)) hits.at(-1).kept = 1;
        }
        D.found = [...hits, ...D.found.filter(y => y.g !== g.id)].slice(0, 400); D.scan[g.id] = 1; this.sp = [gi + 1, todo.length, this.sp[2] + hits.length]; store(); if (gi < todo.length - 1) this.draw();
      }
      this.busy = ''; did('r'); save(); this.draw();
    },
    lists() { const f = D.found, ids = new Set(pool().map(g => g.id)), F = f.filter(x => ids.has(x.g)); return { missed: F.filter(x => x.prize).sort((a, b) => ['brilliant', 'great', 'tactic'].indexOf(a.prize) - ['brilliant', 'great', 'tactic'].indexOf(b.prize) || b.loss - a.loss), played: F.filter(x => ['brilliant', 'great'].includes(x.k)).sort((a, b) => (a.k === 'great') - (b.k === 'great')), errors: F.filter(x => !x.prize && ['mistake', 'blunder', 'miss'].includes(x.k)).sort((a, b) => b.loss - a.loss) }; },
    // ---- looking at one position
    look(b) { this.from = this.view; this.list = b.dataset.l === 'habits' ? this.hab : this.lists()[b.dataset.l]; this.at = +b.dataset.i; this.what = b.dataset.l; this.view = 'look'; scrollTo(0, 0); this.draw(); },
    nav(b) { this.step(+b.dataset.d); }, step(d) { if (this.view !== 'look') return; const n = this.at + d; if (n < 0 || n >= this.list.length) return; this.at = n; this.open = false; this.draw(); }, back() { this.view = this.from; this.open = false; this.draw(); }, reveal() { this.open = true; this.draw(); },
    toOpen() { const x = this.list[this.at]; ctx.explore(x.path, x.c); }, practise() { ctx.practise(); },
    move(u) { const x = this.list?.[this.at]; if (this.view !== 'look' || !x) return; const m = play(new Chess(x.fen), u); if (!m) return; this.tried = u === x.best ? `Yes, ${m.san} is the move.` : `${m.san} is not it.${u === x.u ? ' That is what you played in the game.' : ''} Look at every check, capture and threat.`; if (u === x.best) this.open = true; this.draw(); this.tried = ''; },

    draw() {
      if (!ctx.active(this)) return; const v = D ? this.view : 'home'; document.body.classList.toggle('list', v !== 'look'); board.badges(); board.arrows([]); board.mark(); bar(null); board.movable = null; if (v !== 'look') { board.orient(false); board.set(new Chess().fen()); strip('top', ''); strip('bottom', ''); }
      ({ home: this.dHome, openings: this.dOpen, fam: this.dFam, tactics: this.dTac, look: this.dLook, games: this.dGames })[v].call(this);
    },
    err_() { return (this.err ? `<div class="alert danger"><p>${esc(this.err)}</p></div>` : '') + (this.msg ? `<div class="alert"><p>${esc(this.msg)}</p></div>` : ''); },
    top(t) { return `<h2>${t}</h2><div class="row"><button data-act="go" data-v="home">My games</button></div>`; },
    kindSel() { return `<label>Which games<select id="cc-k" data-act="setKind">${opt(KINDS, kind())}</select></label>`; },
    form() { return `<form data-act="connect" class="key"><label for="cc-u"><b>Your chess.com username</b></label><input id="cc-u" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(this.typed ?? D?.name ?? S.p.cc ?? '')}"><div class="row"><select id="cc-s" aria-label="How far back" style="width:auto">${opt(SPANS, D?.span || 12)}</select><button class="go" ${this.busy ? 'disabled' : ''}>Get my games</button></div></form>`; },
    dHome() {
      const load = this.busy === 'import' ? `<div class="say"><p id="cc-pt">Asking chess.com for your games. Longer periods download slowly, one month at a time, because chess.com limits the speed.</p><progress id="cc-p" max="1" value="0"></progress></div>` : '';
      if (!D) return panel(`<h2>My chess.com games</h2><p>Bring in your past games to see how you really play each opening, what the better move was and why, and which tactics you missed.</p>${this.err_()}${load || this.form()}<p class="soft">Only your username is needed, never your password. Your games go straight from chess.com to this device.</p>`);
      const P = pool(), sc = c => { const l = P.filter(g => g.c === c), s = l.reduce((a, g) => a + g.s, 0); return l.length ? `<div><div class="big">${pct(s, l.length)}</div><span class="soft">as ${c === 'w' ? 'White' : 'Black'}, ${l.length} games</span></div>` : ''; }, L = this.lists();
      panel(`<h2>${esc(D.name)}’s games</h2>${this.err_()}${load}<div class="row" style="gap:12px 28px">${sc('w')}${sc('b')}</div><div class="fields">${this.kindSel()}</div>
      <div class="key"><button data-act="go" data-v="openings"><b>My openings</b> <span class="soft">how you play each one, and what to change</span></button><button data-act="go" data-v="tactics"><b>Tactics and brilliant moves</b> <span class="soft">${L.missed.length + L.played.length ? `${L.missed.length} missed, ${L.played.length} found` : 'let Stockfish search your games'}</span></button><button data-act="go" data-v="games"><b>All games</b> <span class="soft">open any one for a full review</span></button></div>
      <div class="row"><button data-act="refresh" ${this.busy ? 'disabled' : ''}>Get new games</button></div><details><summary>Account and period</summary>${this.form()}<div class="row" style="margin-top:10px"><button data-act="forget">${this.sure ? 'Confirm: remove these games' : 'Remove my games from this device'}</button></div></details><p class="soft">${D.games.length} games, updated ${new Date(D.at).toLocaleDateString()}.${D.games.length >= MAX || D.trimmed ? ' Only the most recent are kept, to save space.' : ''}</p>`);
    },
    need(then) { const key = kind() + '|' + D.games.length + '|' + D.at; if (idx && idxKey === key) return false; panel('<div class="say"><p>Sorting your games by opening.</p></div>'); build().then(() => { if (ctx.active(this) && D) this.draw(); }).catch(() => panel('<div class="alert danger"><p>Your games could not be sorted. Reload the page.</p></div>')); return true; },
    dOpen() {
      if (this.need()) return; const col = c => { const l = Object.values(idx.fam[c]).sort((a, b) => b.n - a.n); return l.length ? `<div class="key"><h3>As ${c === 'w' ? 'White' : 'Black'}</h3>${l.slice(0, this['all' + c] ? 99 : 8).map(f => `<button data-act="fam" data-c="${c}" data-n="${esc(f.name)}"><b>${esc(f.name)}</b> <span class="soft">${f.n} game${f.n > 1 ? 's' : ''}, scored ${pct(f.s, f.n)}</span></button>`).join('')}${l.length > 8 && !this['all' + c] ? `<button data-act="showAll" data-c="${c}">Show all ${l.length}</button>` : ''}</div>` : ''; };
      const all = [...Object.values(idx.fam.w), ...Object.values(idx.fam.b)], big = all.filter(f => f.n >= 8).sort((a, b) => a.s / a.n - b.s / b.n), w = big[0], b = big.at(-1); panel(`${this.top('My openings')}<div class="fields">${this.kindSel()}</div>${big.length > 1 ? `<div class="say"><p><b>Work on:</b> ${esc(w.name)} as ${w.color === 'w' ? 'White' : 'Black'}, ${pct(w.s, w.n)} from ${w.n} games.</p><p><b>Going well:</b> ${esc(b.name)} as ${b.color === 'w' ? 'White' : 'Black'}, ${pct(b.s, b.n)} from ${b.n} games.</p></div>` : ''}${col('w')}${col('b')}<p class="soft">A score counts a win as 1 and a draw as half. Opponents near your rating should leave you around 50%.</p>`);
    },
    showAll(b) { this['all' + b.dataset.c] = true; this.draw(); },
    dFam() {
      if (this.need()) return; const f = this.cur = idx.fam[this.f[0]][this.f[1]]; if (!f) { this.view = 'openings'; return this.draw(); } const key = [kind(), f.color, f.name].join('|'), H = D.habits[key]?.sig === f.n + '|' + D.at ? D.habits[key] : null; this.hab = H?.list || [];
      const vars = Object.entries(f.vars).sort((a, b) => b[1][0] - a[1][0]).slice(0, 5);
      panel(`<h2>${esc(f.name)}</h2><div class="row"><button data-act="go" data-v="openings">All my openings</button></div><p>${f.n} game${f.n > 1 ? 's' : ''} as ${f.color === 'w' ? 'White' : 'Black'}, scoring <b>${pct(f.s, f.n)}</b>.</p>
      <h3>What to change</h3>${H ? H.list.length ? H.list.map((x, i) => `<div class="say"><h3>${moveNo(x.i)} ${esc(x.san)}<span class="tag ${GRADE[x.k][2]}">${GRADE[x.k][0]}</span></h3><p>You played this ${times(x.n)}, scoring ${pct(x.sc, x.n)}. <b>Better: ${esc(x.bestSan)}.</b>${x.share !== null ? ` ${x.share < .005 ? 'Strong players almost never play yours.' : `Only ${Math.max(1, Math.round(x.share * 100))}% of strong players play yours.`}` : ''}</p><div class="row"><button data-act="look" data-l="habits" data-i="${i}">Show me why</button></div></div>`).join('') : `<p>${H.checked ? 'Stockfish found nothing costly in the opening moves you repeat. Your results here are decided later in the game.' : 'Your opening moves here are ones strong players use too.'}</p>` : `<div class="say"><p>Stockfish is checking the moves you repeat.</p><progress id="hb" max="${this.hp?.[1] || 1}" value="${this.hp?.[0] || 0}"></progress></div>`}
      <div class="row"><button class="go" data-act="learn">Learn this opening</button><button data-act="walk">Walk through my moves</button></div>${vars.length > 1 ? `<h3>Variations you reached</h3>${vars.map(([n, [c, s]]) => `<p>${esc(n)} <span class="soft">${c} game${c > 1 ? 's' : ''}, ${pct(s, c)}</span></p>`).join('')}` : ''}<div class="key"><h3>Latest games</h3>${f.games.slice(0, 5).map(g => this.gRow(g)).join('')}</div>`);
      if (!H) this.habits(f);
    },
    gRow(g) { return `<button data-act="full" data-id="${esc(g.id)}">${g.s === 1 ? 'Won' : g.s ? 'Drew' : 'Lost'} against ${esc(g.o)} ${g.e || ''} <span class="soft">${new Date(g.t).toLocaleDateString()}, ${g.c === 'w' ? 'White' : 'Black'}, ${esc(g.k)}</span></button>`; },
    dGames() { const P = pool(), n = this.shown || 20; panel(`${this.top('All games')}<div class="fields">${this.kindSel()}</div><div class="key">${P.slice(0, n).map(g => this.gRow(g)).join('') || '<p>No games of this kind.</p>'}${P.length > n ? '<button data-act="more"><b>Show more</b></button>' : ''}</div>`); },
    dTac() {
      const P = pool(), left = P.filter(g => !D.scan[g.id]).length, L = this.lists(), b = this.busy === 'scan', gm = new Map(D.games.map(g => [g.id, g])), sec = (k, t, none) => L[k].length ? `<div class="key"><h3>${t} (${L[k].length})</h3>${L[k].slice(0, this['s' + k] || 8).map((x, i) => { const g = gm.get(x.g); return `<button data-act="look" data-l="${k}" data-i="${i}">${noteTag(x.prize && x.prize !== 'tactic' ? x.prize : x.prize ? 'tactic' : x.k)} <b>${k === 'missed' ? `Move ${moveNo(x.i).replace(/\W/g, '')}` : `${moveNo(x.i)} ${esc(x.san)}`}</b> <span class="soft">against ${esc(g?.o)}, ${new Date(g?.t).toLocaleDateString()}</span></button>`; }).join('')}${L[k].length > (this['s' + k] || 8) ? `<button data-act="moreOf" data-k="${k}"><b>Show more</b></button>` : ''}</div>` : none ? `<p class="soft">${none}</p>` : '';
      panel(`${this.top('Tactics and brilliant moves')}<div class="fields">${this.kindSel()}</div>${b ? `<div class="say"><p>Going through game ${Math.min(this.sp[1], Math.floor(this.sp[0]) + 1)} of ${this.sp[1]}. Keep this page open. Finished games are saved.</p><progress id="sc" max="${this.sp[1]}" value="${this.sp[0]}"></progress></div>` : ''}<div class="row"><button class="go" data-act="scan" ${left || b ? '' : 'disabled'}>${b ? 'Stop' : left ? `Search my ${P.length > left ? 'next' : 'latest'} ${Math.min(10, left)} games` : 'Every game searched'}</button>${L.missed.length + L.errors.length ? '<button data-act="practise">Practise my mistakes</button>' : ''}</div><p class="soft">${P.length - left} of ${P.length} games searched.</p>
      ${sec('missed', 'Chances you missed', P.length > left ? 'No missed tactics in the games searched so far.' : '')}${sec('played', 'Brilliant and great moves you played')}${sec('errors', 'Mistakes to learn from')}`);
    },
    moreOf(b) { const k = 's' + b.dataset.k; this[k] = (this[k] || 8) + 12; this.draw(); },
    dLook() {
      const x = this.list[this.at], g = D.games.find(y => y.id === x.g), good = ['brilliant', 'great'].includes(x.k), quiz = this.what === 'missed' && !this.open; board.orient(x.c === 'b');
      if (good) { const m = play(new Chess(x.fen), x.u); board.set(m.after, x.u); board.badges([{ s: m.to, k: x.k, t: GRADE[x.k][1] }]); } else { board.set(x.fen, x.last || undefined); if (quiz) board.movable = x.c; else board.arrows([{ u: x.u, k: 'bad' }, { u: x.best, k: 'good' }]); }
      strip('top', ''); strip('bottom', `${x.c === 'w' ? 'White' : 'Black'} to move <small>move ${Math.floor(x.i / 2) + 1}${g ? `, against ${esc(g.o)}` : ''}</small>`); if (good) strip('bottom', `You played ${esc(x.san)} <small>${g ? `against ${esc(g.o)}` : ''}</small>`);
      panel(`<div class="row navrow"><button data-act="nav" data-d="-1" ${this.at ? '' : 'disabled'}>Back</button><button data-act="nav" data-d="1" ${this.at < this.list.length - 1 ? '' : 'disabled'}>Next</button><button data-act="back">Close</button></div>
      ${quiz ? `<div class="alert"><p><b>${x.prize === 'brilliant' ? 'You had a brilliant move here.' : x.prize === 'great' ? 'You had a great move here.' : 'You had a tactic here.'}</b> ${esc(this.tried || 'Can you find it now? Play it on the board.')}</p><div class="row"><button data-act="reveal">Show me</button></div></div>` : `${this.tried ? `<div class="alert"><p><b>${esc(this.tried)}</b></p></div>` : ''}<div class="say"><h3>You played ${esc(x.san)}<span class="tag ${GRADE[x.k][2]} g-${x.k}">${GRADE[x.k][0]}${GRADE[x.k][1] ? ' ' + GRADE[x.k][1] : ''}</span></h3>${x.paras.map(p => `<p>${esc(p)}</p>`).join('')}</div>`}
      <div class="row late">${this.what === 'habits' ? '<button data-act="toOpen">Explore this position</button>' : ''}${g && !quiz ? `<button data-act="full" data-id="${esc(g.id)}" data-at="${x.i + 1}">Review the whole game</button>` : ''}</div>`);
    }
  };
  return M;
}
