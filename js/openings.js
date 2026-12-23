// Opening trainer. A repertoire is a starting line plus a side; everything after it is worked out on demand:
// your move comes from strong players' games (checked by Stockfish where games are few), replies from what people really play.
// Past the end of the book Stockfish supplies both sides, so a line can be as deep as you like.
import { Chess } from '../lib/chess.js';
import { S, save, did } from './store.js';
import { cpOf, evalText } from './engine.js';
import { motifs, play, uci, lineText } from './tactics.js';
import { ideas, explain } from './coach.js';
import { guide, PICKS } from './guides.js';

const DAY = 864e5, BOX = [0, 1, 3, 7, 16, 35, 90];
const DEPTH = [[6, '6 moves'], [8, '8 moves'], [10, '10 moves'], [12, '12 moves'], [15, '15 moves'], [20, '20 moves'], [25, '25 moves'], [30, '30 moves'], [40, '40 moves']];
const WIDTH = [[1, 'Main line only'], [2, 'Common replies'], [3, 'Almost everything']];
const epd = c => c.fen().split(' ').slice(0, 4).join(' ');
const hash = s => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
const key = c => hash(epd(c)), wait = ms => new Promise(r => setTimeout(r, ms)), pct = x => x >= .1 ? Math.round(x * 100) + '%' : x >= .01 ? (x * 100).toFixed(1) + '%' : 'under 1%';

// ---- the book: a graph of positions, reached by walking from the start
let book = null, lines = [], loading = null;
export const loadBook = () => loading ||= Promise.all(['data/book.json', 'data/lines.json'].map(u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); }))).then(([b, l]) => {
  lines = l; const parsed = new Map(), at = new Map(); book = { masters: b.masters, club: b.club,
    node(id) { if (id < 0 || !b.rows[id]) return []; let n = parsed.get(id); if (!n) { n = b.rows[id].split(';').map(x => { const [u, to, m, ms, c, cs] = x.split(','); return { u, to: to === '' ? -1 : +to, m: +m, ms: +ms, c: +c, cs: +cs }; }); const M = n.reduce((s, x) => s + x.m, 0), C = n.reduce((s, x) => s + x.c, 0); for (const x of n) { x.pm = M ? x.m / M : 0; x.pc = C ? x.c / C : 0; x.p = M >= 8 && C >= 40 ? (x.pm + x.pc) / 2 : C >= 40 ? x.pc : M ? x.pm : x.pc; } n.sort((x, y) => y.p - x.p); parsed.set(id, n); } return n; },
    // A game can leave the book and come back to it by another move order, so remember every position seen.
    at(path) { const c = new Chess(); let id = 0; for (const u of path) { const e = id >= 0 && this.node(id).find(x => x.u === u); if (!play(c, u)) return []; id = e ? e.to : -1; const k = epd(c); if (id >= 0) at.set(k, id); else if (at.has(k)) id = at.get(k); } return this.node(id); } };
}).catch(e => { loading = null; throw e; });
export const bookAt = path => book ? book.at(path) : [];
export const lineFor = name => lines.filter(l => l[1] === name).sort((a, b) => a[2].length - b[2].length)[0]?.[2].split(' ');
export const theoryEnd = (hist, color) => {   // first move by color that strong players do not play, while the position is still theirs
  if (!book) return null; for (let i = 0; i < Math.min(hist.length, 40); i++) { const n = book.at(hist.slice(0, i).map(uci)), M = n.reduce((s, x) => s + x.m, 0); if (M < 15) return { i, known: true }; const e = n.find(x => x.u === uci(hist[i])); if (!e || e.m / M < .03) return { i, mine: hist[i].color === color, san: hist[i].san, best: n.filter(x => x !== e && x.m / M >= .05).sort((x, y) => y.m - x.m).slice(0, 3).map(x => play(new Chess(hist[i].before), x.u)?.san) }; } return null;
};

export function makeOpenings(ctx) {
  const { board, esc, opt, panel, bar, strip, anal, own, openingName, movesHtml, white } = ctx;
  const reps = () => S.p.rep ||= {}, card = (r, k) => (r.cards ||= {})[k], dueOf = r => Object.entries(r.cards || {}).filter(([, c]) => c.d <= Date.now()), allDue = () => Object.values(reps()).reduce((n, r) => n + dueOf(r).length, 0);
  const known = r => Object.values(r.cards || {}).filter(c => c.b > 0).length;
  const O = {
    view: 'home', r: null, tk: 0, find: '', chess: new Chess(), path: [], notes: [], at: 0, allDue,
    async show() { this.tk++; if (!book) { board.movable = null; board.set(new Chess().fen()); bar(null); strip('top', ''); strip('bottom', ''); panel('<div class="say"><p>Loading the opening book.</p></div>'); try { await loadBook(); } catch { return panel('<div class="alert danger"><p>The opening book could not be loaded. Check your connection.</p><div class="row"><button data-act="show">Try again</button></div></div>'); } if (!ctx.active(this)) return; } if (own.has()) own.prepare().then(() => { if (ctx.active(this) && (this.view === 'explore' || this.view === 'learn')) this.draw(); }).catch(() => { }); if (this.view === 'learn' && this.state === 'busy') this.view = 'rep'; if (this.view === 'explore') { const p = this.pathTo || this.path; this.pathTo = null; return this.goPath(p); } this.draw(); },
    hide() { document.body.classList.remove('list'); this.tk++; ctx.stop(); },
    save() { save(); },
    pos() { return book.at(this.path); },

    // ---- what to play and what to expect
    onPath(r, path = this.path) { return path.length < r.path.length && path.every((u, i) => r.path[i] === u); },
    async answer(r, c = this.chess, path = this.path) {
      const k = key(c); if (this.onPath(r, path)) return r.path[path.length]; if (r.over?.[k]) return r.over[k]; if (r.auto?.[k]) return r.auto[k]; if (r.cards?.[k]) return r.cards[k].m;
      const n = book.at(path).slice().sort((a, b) => b.m - a.m); if (n[0]?.m >= 10) return n[0].u;
      const a = await anal(c.fen()); if (a.stopped || !a.lines.length) return null; const top = cpOf(a.lines[0]), ok = a.lines.filter(l => top - cpOf(l) <= 25).map(l => l.pv[0]), pick = n.filter(x => ok.includes(x.u)).sort((x, y) => y.p - x.p)[0]?.u || ok[0]; (r.auto ||= {})[k] = pick; return pick;
    },
    async reply(r) {                        // the opponent's move: likely ones first, then the ones you have seen least
      if (this.onPath(r)) return { u: r.path[this.path.length] };
      const n = this.pos(), tot = n.reduce((s, x) => s + x.m + x.c, 0), c = this.chess; let o;
      if (tot >= 12) { const min = r.width === 1 ? 1 : r.width === 2 ? .1 : .03; o = n.filter((x, i) => !i || x.p >= min).map(x => ({ u: x.u, w: x.p, b: x })); if (r.width === 1) o = o.slice(0, 1); }
      else { const a = await anal(c.fen()); if (a.stopped || !a.lines.length) return null; const t = cpOf(a.lines[0]); o = a.lines.filter(l => t - cpOf(l) <= 40).slice(0, r.width).map((l, i) => ({ u: l.pv[0], w: 1 / (i + 1), sf: true })); }
      for (const x of o) { const d = new Chess(c.fen()); play(d, x.u); x.k = key(d); x.s = x.w / (1 + 2 * (r.seen?.[x.k] || 0)); } o.sort((a, b) => b.s - a.s); return o[0];
    },
    // ---- words
    stats(u, mine) { const x = this.pos().find(y => y.u === u); if (!x) return ''; const w = this.chess.turn() === 'w', s = v => w ? v : 100 - v; const a = []; if (x.m) a.push(`${pct(x.pm)} of strong players choose it, scoring ${s(x.ms)}%`); if (x.c) a.push(`${mine ? 'at' : 'near'} your level it is ${pct(x.pc)}${mine ? `, scoring ${s(x.cs)}%` : ' of games'}`); return a.length ? a.join('; ').replace(/^./, z => z.toUpperCase()) + '.' : ''; },
    note(u, mine, how) {                   // built before the move is played
      const c = this.chess, fen = c.fen(), m = play(new Chess(fen), u), ms = motifs(fen, u).filter(x => x.key !== 'hangingPiece').map(x => x.text), id = [...ms, ...ideas(fen, u)].slice(0, 2), d = new Chess(fen); play(d, u); const nm = openingName([...this.path, u]), old = openingName(this.path);
      return { mine, san: m.san, u, ply: this.path.length, paras: [`${m.san} ${id.join(', and ')}.`, this.stats(u, mine), how || '', nm && nm !== old ? `This is the ${nm}.` : ''].filter(Boolean) };
    },
    html(n) { return `<div class="say"><h3>${n.mine ? 'Your move' : 'They play'}, ${esc(n.san)}${n.tag ? `<span class="tag ${n.tag[1]}">${n.tag[0]}</span>` : ''}</h3>${n.paras.map(p => `<p>${esc(p)}</p>`).join('')}</div>`; },

    // ---- learning a line
    begin(r, mode) { this.tk++; ctx.stop(); this.r = r; this.view = 'learn'; this.mode = mode; this.chess = new Chess(); this.path = []; this.log = []; this.wrong = null; this.fresh = 0; this.right = 0; board.orient(r.side === 'b'); if (mode === 'line') this.again = this.lastLine.slice(); this.go(); },
    async go() {
      const tk = ++this.tk, r = this.r, live = () => tk === this.tk && ctx.active(this); this.wrong = null; this.state = 'busy'; this.draw();
      for (; ;) {
        const c = this.chess, lim = this.mode === 'line' ? this.again.length : Math.max(r.path.length + 2, r.depth * 2); if (c.isGameOver() || this.path.length >= lim) return this.end();
        if (c.turn() === r.side) {
          const u = await this.answer(r); if (!live()) return; if (!u) return this.end();
          this.want = u; const cd = card(r, key(c)); this.state = this.mode === 'line' || cd && cd.m === u ? 'ask' : 'teach'; this.draw(); return;
        }
        const x = this.mode === 'line' ? { u: this.again[this.path.length] } : await this.reply(r); if (!live()) return; if (!x) return this.end();
        await wait(this.path.length ? 550 : 250); if (!live()) return; const n = this.note(x.u, false, x.sf ? 'Few games reach this position, so this is Stockfish’s choice.' : ''); play(c, x.u); this.path.push(x.u); this.log.push(n); const k = key(c); (r.seen ||= {})[k] = (r.seen[k] || 0) + 1; this.draw();
      }
    },
    put(u, ok) {                            // record the card and play your move
      const r = this.r, k = key(this.chess), old = card(r, k), now = Date.now(); let cd = old && old.m === u ? old : { m: u, b: 0, d: now, h: this.path.join(' ') };
      if (this.state === 'teach') { this.fresh++; cd = { ...cd, b: 0, d: now }; } else if (ok) { if (cd.d <= now) { cd.b = Math.min(6, cd.b + 1); cd.d = now + BOX[cd.b] * DAY; } this.right++; }
      (r.cards ||= {})[k] = cd; const n = this.note(u, true, this.why(r)); if (this.state !== 'teach') n.tag = ok ? ['Correct', 'good'] : ['Now you know', 'warn']; play(this.chess, u); this.path.push(u); this.log.push(n); this.save();
    },
    why(r) { const k = key(this.chess); return r.over?.[k] ? 'This is the move you chose.' : r.auto?.[k] ? 'Few strong games reach this position, so Stockfish picked it.' : ''; },
    async move(u) {
      if (this.view === 'explore') { if (!play(this.chess, u)) return; this.path = [...this.path, u]; this.trail = this.path.slice(); this.chosen = null; return this.explore(); }
      if (this.view !== 'learn' || !['teach', 'ask', 'wrong'].includes(this.state) || this.chess.turn() !== this.r.side) return;
      if (u === this.want) { const was = this.state; if (was === 'wrong') { this.state = 'ask'; this.put(u, false); } else this.put(u, true); if (this.mode === 'due') { this.state = 'got'; did('o'); this.save(); return this.draw(); } return this.go(); }
      if (this.state === 'teach') { this.hintMsg = 'Follow the arrow for this one. To use a different move, tap Explore this position.'; return this.draw(); }
      const c = this.chess, fen = c.fen(), alt = this.pos().find(x => x.u === u), m = play(new Chess(fen), u);
      if (alt && alt.m >= 10 && alt.pm >= .15) { this.hintMsg = `${m.san} is good too: ${pct(alt.pm)} of strong players choose it. Your line uses another move, so try again.`; return this.draw(); }
      const k = key(c), cd = card(this.r, k); (this.r.cards ||= {})[k] = { m: this.want, h: this.path.join(' '), ...cd, b: 0, d: Date.now() }; this.save(); const w = play(new Chess(fen), this.want);
      this.state = 'wrong'; this.hintMsg = ''; this.wrong = { u, san: m.san, paras: [`Your line is ${w.san}: it ${ideas(fen, this.want)[0]}.`, 'Checking your move with Stockfish.'] }; this.draw();
      const tk = this.tk, a = await anal(fen), over = new Chess(m.after).isGameOver(), z = over ? null : await anal(m.after, { nodes: 250000 }); if (tk !== this.tk || this.wrong?.u !== u || a.stopped || z?.stopped) return;
      const e = explain({ a, move: m, after: z, depth: 2, who: 'you' }); this.wrong.paras[1] = e.drop < 5 ? `${m.san} is playable, with about the same evaluation. It just is not your line.` : e.paras[1] || ''; this.draw();
    },
    end() { const r = this.r; this.lastLine = this.path.slice(); this.state = 'end'; r.last = Date.now(); if (this.mode !== 'line' || this.right) did('o'); this.save(); this.draw(); },
    learn(b) { this.begin(b?.dataset.id ? reps()[b.dataset.id] : this.r, 'new'); }, drill() { this.begin(this.r, 'line'); },
    deeper() { const r = this.r, need = Math.floor(this.path.length / 2) + 4; r.depth = DEPTH.map(d => d[0]).find(d => d >= need) || Math.min(60, need); this.mode = 'new'; this.save(); this.go(); },
    // ---- reviewing due positions
    review(b) { const list = b?.dataset.id ? [reps()[b.dataset.id]] : Object.values(reps()); this.queue = list.flatMap(r => dueOf(r).map(([k, c]) => ({ r, k, h: c.h, d: c.d }))).sort((a, z) => a.d - z.d || a.h.length - z.h.length).slice(0, 40); this.total = this.queue.length; this.nextDue(); },
    nextDue() {
      this.tk++; ctx.stop(); const q = this.queue.shift(); if (!q) { this.view = 'home'; return this.draw(); } const r = q.r; this.r = r; this.view = 'learn'; this.mode = 'due'; this.log = []; this.right = 0; this.wrong = null; this.hintMsg = ''; this.chess = new Chess(); this.path = [];
      for (const u of q.h ? q.h.split(' ') : []) { if (this.path.length === q.h.split(' ').length - 1) this.log.push(this.note(u, false)); play(this.chess, u); this.path.push(u); } this.want = r.cards[q.k].m; this.state = 'ask'; board.orient(r.side === 'b'); this.draw();
    },
    showIt() { const w = play(new Chess(this.chess.fen()), this.want), k = key(this.chess), cd = card(this.r, k); if (cd) { cd.b = 0; cd.d = Date.now(); } this.state = 'wrong'; this.wrong = { u: null, san: '', paras: [`${w.san} ${ideas(this.chess.fen(), this.want)[0]}. Play it to continue.`] }; this.save(); this.draw(); },
    stop() { this.tk++; ctx.stop(); this.view = this.mode === 'due' ? 'home' : 'rep'; this.draw(); },
    playOn() { ctx.playFrom(this.path, this.r.side); },

    // ---- exploring
    openExplore() { if (this.view !== 'learn') { this.path = this.view === 'rep' ? this.r.path.slice() : []; if (this.view === 'home') this.r = null; } this.tk++; ctx.stop(); this.back = this.view === 'home' ? 'home' : 'rep'; this.view = 'explore'; this.trail = this.path.slice(); this.goPath(this.path); },
    goPath(p) { this.path = p.slice(); this.chess = new Chess(); this.path.forEach(u => play(this.chess, u)); this.explore(); },
    async explore() { const tk = ++this.tk; ctx.stop(); this.evalNow = null; this.chosen = this.r && this.chess.turn() === this.r.side ? this.r.over?.[key(this.chess)] || (this.onPath(this.r) ? this.r.path[this.path.length] : this.r.cards?.[key(this.chess)]?.m) : null; this.draw(); if (this.chess.isGameOver()) return; const a = await anal(this.chess.fen()); if (tk !== this.tk || a.stopped || !ctx.active(this)) return; this.evalNow = a; this.draw(); },
    pick(b) { this.move(b.dataset.u); },
    step(d) { if (this.view !== 'explore') return; const n = this.path.length + d; if (n < 0 || n > this.trail.length) return; this.goPath(this.trail.slice(0, n)); }, goto(b) { if (this.view === 'explore') this.goPath(this.trail.slice(0, +b.dataset.i)); }, prev() { this.step(-1); }, fwd() { this.step(1); },
    mine() {                                 // use the last move played as my move in the position before it
      const r = this.r, p = this.path.slice(0, -1), u = this.path.at(-1), c = new Chess(); p.forEach(x => play(c, x)); const k = key(c); if (this.onPath(r, p)) { r.path = this.path.slice(); } else (r.over ||= {})[k] = u; if (r.cards?.[k] && r.cards[k].m !== u) delete r.cards[k]; this.save(); this.msg = 'Saved. Your line now uses that move.'; this.draw(); this.msg = '';
    },
    addHere(b) { const nm = openingName(this.path) || 'My line'; this.add(nm, b.dataset.c, this.path.slice()); },
    // ---- managing
    add(name, side, path, quiet) { const same = Object.values(reps()).find(r => r.side === side && r.path.join(' ') === path.join(' ')); if (!same) { const id = 'o' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36); reps()[id] = { id, name, side, path, depth: Math.max(10, Math.ceil(path.length / 2) + 4), width: 2, cards: {}, over: {}, seen: {} }; reps()[id].depth = DEPTH.map(d => d[0]).find(d => d >= reps()[id].depth) || 40; this.r = reps()[id]; } else this.r = same; this.view = 'rep'; this.save(); if (!quiet) this.draw(); },
    take(b) { const l = lines[+b.dataset.n]; this.add(l[1], b.dataset.c, l[2].split(' ')); }, open(b) { this.r = reps()[b.dataset.id]; this.view = 'rep'; this.sure = false; this.draw(); }, home() { this.view = 'home'; this.draw(); }, exit() { this.tk++; ctx.stop(); this.view = this.back; this.draw(); },
    setDepth(b) { this.r.depth = +b.value; this.save(); this.draw(); }, setWidth(b) { this.r.width = +b.value; this.save(); this.draw(); }, remove() { if (!this.sure) { this.sure = true; return this.draw(); } this.sure = false; delete reps()[this.r.id]; this.r = null; this.view = 'home'; this.save(); this.draw(); },
    search() { this.find = document.getElementById('oq').value; this.draw(); },

    guideHtml(name, side, open) { const g = guide(name); return g ? `<details${open ? ' open' : ''}><summary>The plan in the ${esc(g[0])}</summary><div class="say"><p><b>${side === 'w' ? 'Your plan' : 'White wants'}:</b> ${esc(g[1])}</p><p><b>${side === 'b' ? 'Your plan' : 'Black wants'}:</b> ${esc(g[2])}</p><p><b>Watch out:</b> ${esc(g[3])}</p></div></details>` : ''; },
    draw() {
      const v = this.view, r = this.r; document.body.classList.toggle('list', v === 'home'); if (v !== 'explore') bar(null); board.arrows([]); board.mark(); board.badges?.();
      if (v === 'home') return this.drawHome(); if (v === 'rep') return this.drawRep(); const last = this.path.at(-1); board.set(this.chess.fen(), last);
      if (v === 'explore') return this.drawExplore();
      const st = this.state, mine = this.chess.turn() === r.side, nm = openingName(this.path) || r.name, side = r.side === 'w' ? 'White' : 'Black'; board.movable = ['teach', 'ask', 'wrong'].includes(st) ? r.side : null;
      strip('top', `${esc(nm)}`); strip('bottom', `You play ${side} <small>move ${st === 'end' ? Math.ceil(this.path.length / 2) : Math.floor(this.path.length / 2) + 1}${this.mode === 'new' ? ` of ${Math.max(r.depth, Math.ceil(r.path.length / 2) + 1)}` : this.mode === 'due' ? `, ${this.queue.length} more to review` : ''}</small>`);
      if (st === 'teach') board.arrows([{ u: this.want, k: 'good' }]); if (st === 'wrong') board.arrows([...(this.wrong.u ? [{ u: this.wrong.u, k: 'bad' }] : []), { u: this.want, k: 'good' }]);
      let x = ''; const san = this.want && mine && st !== 'end' && st !== 'got' && st !== 'busy' ? play(new Chess(this.chess.fen()), this.want)?.san : '';
      if (st === 'teach') { const n = this.note(this.want, true, this.why(r)); x += `<div class="alert"><p><b>New move: ${esc(san)}.</b> Play it on the board.</p>${n.paras.map(p => `<p>${esc(p)}</p>`).join('')}${this.hintMsg ? `<p><b>${esc(this.hintMsg)}</b></p>` : ''}</div>${own.line(this.chess.fen(), r.side)}`; }
      if (st === 'ask') x += `<div class="alert"><p><b>Your move.</b> ${esc(this.hintMsg || 'What do you play here?')}</p><div class="row"><button data-act="showIt">Show me</button></div></div>`;
      if (st === 'wrong') { x += `<div class="alert danger"><p><b>${this.wrong.u ? `${esc(this.wrong.san)} is not your line.` : 'Here it is.'}</b></p>${this.wrong.paras.filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')}${this.wrong.u ? `<p>Play ${esc(san)} to continue. It will come back soon.</p>` : ''}</div>`; }
      if (st === 'got') x += `<div class="row navrow"><button class="go" data-act="nextDue">${this.queue.length ? 'Next position' : 'Finish'}</button></div>`;
      if (st === 'end') x += `<div class="alert"><p><b>${this.mode === 'line' ? `Line repeated: ${this.right} of ${this.path.filter((_, i) => (i % 2 === 0) === (r.side === 'w')).length} moves right.` : `End of this line, ${Math.ceil(this.path.length / 2)} moves deep.`}</b> ${this.mode === 'line' ? 'The moves you knew come back tomorrow, then at longer gaps.' : this.fresh ? `${this.fresh} new move${this.fresh > 1 ? 's' : ''}. Repeat it from memory now to fix it in place.` : 'You had met every move already.'}</p><div class="row"><button data-act="drill">Repeat from memory</button><button data-act="learn">Next line</button><button data-act="deeper">Go deeper</button><button data-act="playOn">Play it out against a bot</button></div></div>`;
      this.hintMsg = '';
      const two = this.log.slice(-2); x += two.slice().reverse().map(n => this.html(n)).join('');
      x += `<div class="row late"><button data-act="openExplore">Explore this position</button><button data-act="stop">Stop</button></div>${this.guideHtml(nm, r.side, false) || this.guideHtml(r.name, r.side, false)}`; if (this.path.length) x += this.movesHtml(this.path); panel(x);
    },
    movesHtml(p, at = p.length) { const c = new Chess(); p.forEach(u => play(c, u)); return movesHtml(c.history({ verbose: true }), [], at); },
    drawHome() {
      board.movable = null; board.orient(false); board.set(new Chess().fen()); strip('top', ''); strip('bottom', ''); const L = Object.values(reps()), n = allDue(), q = this.find.trim().toLowerCase();
      let x = `<h2>Openings</h2>${n ? `<div class="alert"><p><b>${n} move${n > 1 ? 's' : ''} to review.</b> A few minutes a day keeps your lines in memory.</p><div class="row"><button data-act="review">Review now</button></div></div>` : ''}`;
      x += L.length ? `<div class="key"><h3>My openings</h3>${L.map(r => `<button data-act="open" data-id="${r.id}"><b>${esc(r.name)}</b> <span class="soft">as ${r.side === 'w' ? 'White' : 'Black'}, ${known(r)} moves known${dueOf(r).length ? `, ${dueOf(r).length} due` : ''}</span></button>`).join('')}</div>` : '<p>Pick an opening below. You learn one line at a time, move by move, then repeat it from memory. A sensible start is one opening as White, one against 1. e4 and one against 1. d4.</p>';
      const row = (i, side) => `<button data-act="take" data-n="${i}" data-c="${side}"><b>${esc(lines[i][1])}</b> <span class="soft">${lines[i][0]}, ${esc(lineText(new Chess().fen(), lines[i][2].split(' '), 8))}${lines[i][2].split(' ').length > 8 ? ' …' : ''}</span></button>`;
      x += `<form data-act="search" class="key"><label for="oq"><b>Find any opening or variation</b></label><div class="row"><input id="oq" style="flex:1" value="${esc(this.find)}" placeholder="Najdorf, English Attack" autocomplete="off"><button>Search</button></div></form>`;
      if (q) { const words = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').split(/\s+/), norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ''), hit = lines.map((l, i) => [i, norm(l[0] + ' ' + l[1])]).filter(([, t]) => words.every(w => t.includes(w))).sort((a, b) => lines[a[0]][2].length - lines[b[0]][2].length); x += `<div class="key">${hit.length ? `<p class="soft">${hit.length} found${hit.length > 20 ? ', shortest 20 shown' : ''}. Choose your side.</p>` : '<p>Nothing found. Try one word, such as Dragon.</p>'}${hit.slice(0, 20).map(([i]) => `<div class="say"><p><b>${esc(lines[i][1])}</b> <span class="soft">${lines[i][0]}, ${esc(lineText(new Chess().fen(), lines[i][2].split(' '), 20))}</span></p><div class="row"><button data-act="take" data-n="${i}" data-c="w">Learn as White</button><button data-act="take" data-n="${i}" data-c="b">Learn as Black</button></div></div>`).join('')}</div>`; }
      x += PICKS.map(([t, side, names]) => `<div class="key"><h3>${t}</h3>${names.map(nm => row(lines.findIndex(l => l[1] === nm), side)).join('')}</div>`).join('');
      x += `<div class="row"><button data-act="openExplore">Explore from move one</button></div><p class="soft">Moves come from ${book.masters.toLocaleString()} tournament games between players rated 2200+ and ${book.club.toLocaleString()} online games between players rated 1600 to 2200.</p>`; panel(x);
    },
    drawRep() {
      const r = this.r, n = dueOf(r).length, c = new Chess(); r.path.forEach(u => play(c, u)); board.movable = null; board.orient(r.side === 'b'); board.set(c.fen(), r.path.at(-1)); strip('top', ''); strip('bottom', `You play ${r.side === 'w' ? 'White' : 'Black'}`); const total = Object.keys(r.cards).length;
      panel(`<h2>${esc(r.name)}</h2><div class="row navrow"><button class="go" data-act="learn">${total ? 'Learn next line' : 'Start learning'}</button><button data-act="review" data-id="${r.id}" ${n ? '' : 'disabled'}>Review ${n}</button></div>${this.guideHtml(r.name, r.side, true)}
      <div class="fields"><label>How deep<select id="o-d" data-act="setDepth">${opt(DEPTH.some(d => d[0] === r.depth) ? DEPTH : [...DEPTH, [r.depth, r.depth + ' moves']], r.depth)}</select></label><label>Opponent replies<select id="o-w" data-act="setWidth">${opt(WIDTH, r.width)}</select></label></div>
      <p>${total ? `${known(r)} of ${total} moves known from memory.` : 'Starts from move one.'} Where games run out, Stockfish continues the line, so you can go as deep as you like.</p><div class="row"><button data-act="openExplore">Explore the moves</button><button data-act="home">All openings</button><button data-act="remove">${this.sure ? 'Confirm: remove it and its progress' : 'Remove'}</button></div>`);
    },
    drawExplore() {
      const n = this.pos(), r = this.r, c = this.chess, w = c.turn() === 'w', a = this.evalNow, nm = openingName(this.path) || 'Start position'; board.movable = 'both'; if (a) bar(white(a)); else if (bar.cp == null) bar(0); strip('top', esc(nm)); strip('bottom', `${w ? 'White' : 'Black'} to move`);
      const rows = n.filter(x => x.p >= .005).slice(0, 12).map(x => { const m = play(new Chess(c.fen()), x.u); return `<button data-act="pick" data-u="${x.u}"${this.chosen === x.u ? ' class="mine"' : ''}><b>${esc(m.san)}${this.chosen === x.u ? ' ★' : ''}</b><span>${x.m ? pct(x.pm) : '–'}</span><span>${x.c ? pct(x.pc) : '–'}</span><span>${x.m >= 10 ? (w ? x.ms : 100 - x.ms) + '%' : x.c ? (w ? x.cs : 100 - x.cs) + '%' : '–'}</span></button>`; }).join('');
      const canSet = r && this.path.length && c.turn() !== r.side, was = canSet && (() => { const p = this.path.slice(0, -1), d = new Chess(); p.forEach(u => play(d, u)); const k = key(d); return (this.onPath(r, p) ? r.path[p.length] : r.over?.[k] || r.cards?.[k]?.m) === this.path.at(-1); })(), lastSan = this.path.length ? c.history().at(-1) : '';
      panel(`<div class="row navrow"><button data-act="prev" ${this.path.length ? '' : 'disabled'}>Back</button><button data-act="fwd" ${this.path.length < this.trail.length ? '' : 'disabled'}>Forward</button><button data-act="exit">Done</button></div>${this.msg ? `<div class="alert"><p>${esc(this.msg)}</p></div>` : ''}
      ${canSet ? was ? `<p class="soft">${esc(lastSan)} is your move here.</p>` : `<div class="row"><button class="go" data-act="mine">Make ${esc(lastSan)} my move here</button></div>` : ''}
      ${rows ? `<div class="btable"><p><span>Move</span><span>Strong players</span><span>Your level</span><span>Score</span></p>${rows}</div><p class="soft">Score is for the side to move.${this.chosen ? ' ★ is your move.' : ''} Tap a move to play it.</p>` : '<p>No games in the book reach this position. Stockfish can still guide you.</p>'}
      ${a ? `<div class="say"><h3>Stockfish</h3>${a.lines.slice(0, 3).map(l => `<p><b>${evalText(cpOf(l) * (w ? 1 : -1))}</b> ${esc(lineText(c.fen(), l.pv, 8))}</p>`).join('')}</div>` : c.isGameOver() ? '' : '<div class="say"><p>Stockfish is looking.</p></div>'}
      ${own.line(c.fen(), 'w', true)}${own.line(c.fen(), 'b', true)}<div class="row"><button data-act="addHere" data-c="w" ${this.path.length ? '' : 'disabled'}>Learn this as White</button><button data-act="addHere" data-c="b" ${this.path.length ? '' : 'disabled'}>Learn this as Black</button></div>${this.guideHtml(nm, r?.side || (w ? 'w' : 'b'), false)}${this.trail.length ? this.movesHtml(this.trail, this.path.length) : ''}`);
    }
  };
  return O;
}
