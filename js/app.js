import { Chess } from '../lib/chess.js';
import { Engine, cpOf, winPct, accuracy, evalText } from './engine.js';
import { MOTIF, motifs, lineText, lineGain, play, uci, flip, material } from './tactics.js';
import { tacticalMoment, threatOf, alertText, explain, GRADE } from './coach.js';
import { BOTS, bot, strength, pickMove } from './bots.js';
import { S, load, save, saveLive, connect, reset, backup, restore, rate, tally, did, streak, today, addMistake, gradeMistake, due } from './store.js';
import { STAGES, DRILLS, stage, gates } from './course.js';
import { Board } from './board.js';
import { makeGames } from './games.js';
import { makeOpenings, loadBook, theoryEnd } from './openings.js';

const $ = id => document.getElementById(id), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), wait = ms => new Promise(r => setTimeout(r, ms));
const opt = (list, cur) => list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`).join('');
const avatar = b => `<span class="av" style="background:${b.color}" aria-hidden="true">${b.name[0]}</span>`, eloText = (b, e) => e || b.elo || 'full strength';
load();

// ---------- engines
let brain, hand, openings = {}, puzzles = [], sample = null;
const cache = new Map();
async function boot() {
  const file = 'engine/stockfish-19-lite-single.js', start = async hash => { const e = Engine.worker(file + hash); await Promise.race([e.booted, wait(25000).then(() => { throw new Error('timed out'); })]).catch(x => { e.kill(); throw x; }); return e; };
  let hash = '';
  try { brain = await start(''); } catch {
    const b = await (await fetch('engine/stockfish-19-lite-single.wasm')).arrayBuffer(); hash = '#' + encodeURIComponent(URL.createObjectURL(new Blob([b], { type: 'application/wasm' })));
    brain = await start(hash);
  }
  hand = await start(hash); status();
}
const status = t => { $('status').classList.toggle('fine', !t); $('status').textContent = t || (S.sync === 'saved' ? 'Progress saved to your account' : 'Progress saved in this browser'); };
const engineUp = boot(); engineUp.catch(e => status('Stockfish could not start: ' + e.message));
// Analyse once per position; a deeper request replaces a shallower one.
async function anal(fen, o = {}) {
  const nodes = o.nodes || 450000, hit = cache.get(fen); if (hit && hit.nodes >= nodes) return hit;
  await engineUp; const a = await brain.go(fen, { nodes, multipv: o.multipv || 4, onInfo: o.onInfo }); a.nodes = a.stopped ? 0 : nodes; if (!a.stopped) { cache.set(fen, a); if (cache.size > 900) cache.delete(cache.keys().next().value); } return a;
}
const threat = async a => { const c = flip(a.fen); if (!c || new Chess(a.fen).inCheck()) return null; const t = await anal(c.fen(), { nodes: 120000, multipv: 1 }); return threatOf(a, t); };
const opening = c => { let n = null; for (const m of c.history({ verbose: true })) n = openings[m.after.split(' ').slice(0, 3).join(' ')] || n; return n; };
const inBook = fen => !!openings[fen.split(' ').slice(0, 3).join(' ')];

// ---------- shared table
const board = new Board($('board'), u => mode?.move?.(u)); let mode = null;
$('flip').onclick = () => { board.orient(!board.flip); mode?.strips?.(); bar(bar.cp); };
$('typed').onsubmit = e => { e.preventDefault(); const i = $('san'); try { const c = new Chess(board.fen), m = c.move(i.value.trim(), { strict: false }); if (board.movable && (board.movable === 'both' || board.movable === m.color)) { i.value = ''; mode.move(uci(m)); } } catch { i.select(); } };
function bar(cp) {                        // White's view; null hides it
  bar.cp = cp; $('bwrap').classList.toggle('nobar', cp == null); if (cp == null) return;
  const b = $('bar'), w = Math.abs(cp) > 8900 ? (cp > 0 ? 100 : 0) : winPct(cp); b.className = board.flip ? 'fl' : ''; b.children[0].style.height = w + '%'; b.children[1].textContent = evalText(cp).replace(/[+−]/, ''); b.children[1].className = cp < 0 ? 'up' : ''; b.setAttribute('aria-label', 'Evaluation ' + evalText(cp));
}
const white = a => a?.lines?.length ? cpOf(a.lines[0]) * (a.fen.includes(' w ') ? 1 : -1) : 0;
function strip(id, html) { $(id).innerHTML = html; }
function strips(w, b) { strip('bottom', board.flip ? b : w); strip('top', board.flip ? w : b); }
function movesHtml(hist, notes, at, base = 1) {
  let h = '', first = hist[0]?.color === 'b'; hist.forEach((m, i) => { const w = m.color === 'w'; if (w || !i) h += `<span>${base + Math.floor((i + (first ? 1 : 0)) / 2)}.</span>${first && !i ? '<span>…</span>' : ''}`; const g = notes[i] && GRADE[notes[i].key]; h += `<button data-act="goto" data-i="${i + 1}"${at === i + 1 ? ' class="on" aria-current="true"' : ''}>${esc(m.san)}${g?.[1] ? `<b class="${g[2]}">${g[1]}</b>` : ''}</button>`; });
  return `<div class="moves" id="moves">${h}</div>`;
}
// hide: the refutation is the puzzle, so show only what the move does
const badge = (m, n) => n && m && (GRADE[n.key][1] || n.key === 'best') ? [{ s: m.to, k: n.key, t: GRADE[n.key][1] || '★' }] : [];
function noteHtml(n, who, hide) { if (!n) return ''; const g = GRADE[n.key]; return `<div class="say"><h3>${who}<span class="tag ${g[2]} g-${n.key}">${g[0]}${g[1] ? ' ' + g[1] : ''}</span></h3>${(hide ? n.paras.slice(0, 1) : n.paras).map(p => `<p>${esc(p)}</p>`).join('')}</div>`; }
function panel(html) {
  const f = document.activeElement?.id, v = f && $('panel').contains(document.activeElement) && 'value' in document.activeElement ? document.activeElement.value : null, m = $('moves')?.scrollTop, q = $('q')?.value;
  $('panel').innerHTML = html; if ($('q') && q) $('q').value = q; if (f && $(f) && f !== 'board') { $(f).focus({ preventScroll: true }); if (v !== null && $(f).tagName === 'TEXTAREA') $(f).value = v; }
  const on = $('moves')?.querySelector('.on'); if (on) $('moves').scrollTop = on.offsetTop - 100; else if (m && $('moves')) $('moves').scrollTop = m;
}
$('panel').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && b.tagName !== 'SELECT' && b.type !== 'checkbox') mode?.[b.dataset.act]?.(b); });
$('panel').addEventListener('change', e => { const b = e.target.closest('[data-act]'); if (b && (b.tagName === 'SELECT' || b.type === 'checkbox')) mode?.[b.dataset.act]?.(b); });
$('panel').addEventListener('submit', e => { e.preventDefault(); mode?.[e.target.dataset.act]?.(e.target); });
addEventListener('keydown', e => { if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || $('table').hidden) return; if (e.key === 'ArrowLeft') mode?.step?.(-1); else if (e.key === 'ArrowRight') mode?.step?.(1); else return; e.preventDefault(); });

// ---------- free questions to Claude, grounded in engine output
const askHtml = () => sample ? `<form data-act="ask"><label for="q"><b>Ask the coach about this position</b></label><div class="row"><input id="q" style="flex:1" maxlength="300" placeholder="Why not take on e5?"><button>Ask</button></div><p class="ans" id="ans"></p></form>` : '';
async function askCoach(fen, last) {
  const q = $('q').value.trim(), out = $('ans'); if (!q) return; out.textContent = 'Checking the position…';
  try {
    const a = await anal(fen), lines = a.lines.map(l => `${evalText(cpOf(l) * (fen.includes(' w ') ? 1 : -1))} ${lineText(fen, l.pv, 8)}`).join('\n');
    let extra = ''; for (const w of q.match(/\b(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)\b/g)?.slice(0, 3) || []) { const c = new Chess(fen); try { const m = c.move(w, { strict: false }); const r = await anal(c.fen(), { nodes: 200000, multipv: 1 }); extra += `If ${m.san}: ${evalText(white(r))}, reply ${lineText(c.fen(), r.lines[0]?.pv || [], 7) || 'none, game over'}\n`; } catch { /* a square, not a move */ } }
    await sample(`You are a chess coach for a player rated about ${S.p.gameR} who wants to reach 2000. Answer the question in at most 120 words of plain text, no markdown. Rely on the Stockfish output below for every concrete claim; do not invent variations. If it does not settle the question, say so. Evaluations are from White's side in pawns.\nFEN: ${fen}\nLast move: ${last || 'none'}\nStockfish lines:\n${lines}\n${extra}\nQuestion: ${q}`, { cache: false, onText: ({ text }) => { if (out.isConnected) out.textContent = text; else if ($('ans')) $('ans').textContent = text; } });
  } catch (e) { const o = $('ans'); if (o) o.textContent = e?.code === 'rate_limited' ? 'Too many questions just now. Try again in a minute.' : 'The coach could not answer. The Stockfish explanations above still work.'; }
}

// ---------- Play
const ALERTS = [['nudge', 'Warn me that something is there'], ['motif', 'Name the idea'], ['full', 'Show me the move'], ['off', 'Stay silent, tell me afterwards']], DEPTHS = [[0, 'As this bot teaches'], [1, 'Short'], [2, 'Standard'], [3, 'Deep, with lines and plans']], CLOCKS = [['0', 'No clock'], ['5+3', '5 min + 3 s'], ['10+5', '10 min + 5 s'], ['15+10', '15 min + 10 s'], ['30+20', '30 min + 20 s']];
const Play = {
  g: null, setup: false, tk: 0,
  show() { if (!this.g) this.restore() || this.begin(); this.resume(); },
  hide() { this.tk++; brain?.stop(); hand?.stop(); this.persist(); clearInterval(this.iv); },
  restore() { const l = S.live; if (!l?.pgn) return false; try { const c = new Chess(); c.loadPgn(l.pgn); this.g = { ...l, chess: c, notes: l.notes || [], at: c.history().length, over: '' }; return true; } catch { return false; } },
  persist() { const g = this.g; if (!g) return; if (g.over) return saveLive(null); const { chess, moment, threat, ...r } = g; saveLive({ ...r, pgn: chess.pgn() }); },
  begin(fen, o = {}) {
    const s = { ...S.p.set, ...o }, col = s.color === 'r' ? (Math.random() < .5 ? 'w' : 'b') : s.color, ck = s.clock === '0' ? null : s.clock.split('+').map(Number);
    this.g = { chess: new Chess(fen), color: col, bot: s.bot, elo: +s.elo || 0, mode: s.mode, depth: +s.depth, alert: s.alert, retry: s.retry, notes: [], at: 0, over: '', used: 0, clock: ck ? { w: ck[0] * 60, b: ck[0] * 60, inc: ck[1] } : null };
    this.setup = false; board.orient(col === 'b'); cache.clear(); if (mode === this) this.resume();
  },
  resume() { const g = this.g; board.orient(g.color === 'b'); this.draw(); this.tick(); clearInterval(this.iv); if (g.clock) { this.t0 = performance.now(); this.iv = setInterval(() => this.clock(), 200); } },
  clock() { const g = this.g, n = performance.now(), d = (n - this.t0) / 1000; this.t0 = n; if (g.over || !g.chess.history().length || g.wait) return; const t = g.chess.turn(); g.clock[t] -= Math.min(d, 2); if (g.clock[t] <= 0) { g.clock[t] = 0; this.finish(t === 'w' ? '0-1' : '1-0', 'on time'); } this.strips(); },
  coach() { return this.g.mode === 'coach'; }, depth() { return this.g.depth || bot(this.g.bot).depth; },
  strips() {
    const g = this.g, b = bot(g.bot), T = c => { if (!g.clock) return ''; const s = Math.ceil(g.clock[c]); return `<time class="${g.chess.turn() === c && !g.over ? 'on' : ''}">${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</time>`; };
    const me = `<span class="av" style="background:var(--dk)" aria-hidden="true">Y</span>You <small>${S.p.gameR}</small>${T(g.color)}`, it = `${avatar(b)}${b.name} <small>${eloText(b, g.elo)}${g.thinking ? ', thinking' : ''}</small>${T(g.color === 'w' ? 'b' : 'w')}`; strips(g.color === 'w' ? me : it, g.color === 'w' ? it : me);
  },
  async tick() {
    const g = this.g, tk = ++this.tk, ok = () => tk === this.tk && this.g === g; if (g.over) return; const c = g.chess;
    if (c.isGameOver()) return this.finish(c.isCheckmate() ? (c.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2', c.isCheckmate() ? 'by checkmate' : c.isStalemate() ? 'by stalemate' : c.isInsufficientMaterial() ? 'by insufficient material' : c.isThreefoldRepetition() ? 'by repetition' : 'by the fifty-move rule');
    const fen = c.fen(), mine = c.turn() === g.color; g.moment = g.threat = null; g.reveal = false; g.thinking = !mine; this.strips();
    let a = null; const t0 = Date.now();
    if (!mine || this.coach()) { a = await anal(fen, mine ? {} : this.coach() ? {} : { nodes: 150000 }); if (!ok() || a.stopped) return; }
    if (this.coach()) {
      await this.annotate(a); if (!ok()) return; if (g.at === c.history().length) bar(white(a));
      if (mine) { g.moment = tacticalMoment(a, c.history({ verbose: true }).at(-1)); this.draw(); const t = await threat(a); if (!ok()) return; g.threat = t; this.draw(); return; }
      const n = g.notes[c.history().length - 1]; this.draw();
      if (g.retry && n && ['blunder', 'miss', 'mistake'].includes(n.key)) { g.wait = true; g.thinking = false; this.draw(); this.strips(); return; }
    }
    if (mine) return; await engineUp;
    const p = await pickMove(hand, bot(g.bot), c, a, g.elo); if (!ok() || !p) return; await wait(Math.max(0, 550 - (Date.now() - t0))); if (!ok()) return;
    this.push(p.u);
  },
  async annotate(after) {                 // explain the last move once both sides of it are analysed
    const g = this.g, h = g.chess.history({ verbose: true }), i = h.length - 1, m = h[i]; if (!m || g.notes[i]) return; const mine = m.color === g.color;
    const a = await anal(m.before); if (!a.lines.length) return; const n = explain({ a, move: m, after, prev: h[i - 1], depth: this.depth(), who: mine ? 'you' : 'bot', inBook: inBook(m.after), opening: opening(g.chess)?.slice(4) }); g.notes[i] = { ...n, moment: null };
    if (mine && n.moment) { tally(n.moment.keys, !['miss', 'mistake', 'blunder', 'inaccuracy'].includes(n.key)); save(); }
    if (mine && ['miss', 'mistake', 'blunder'].includes(n.key)) keep(a, m, n);
  },
  push(u) { const g = this.g, col = g.chess.turn(); if (!play(g.chess, u)) return; if (g.clock && g.chess.history().length > 1) g.clock[col] += g.clock.inc; g.at = g.chess.history().length; g.wait = false; g.hint = 0; this.persist(); this.draw(); this.tick(); },
  move(u) { const g = this.g; if (g.over || g.chess.turn() !== g.color || g.at !== g.chess.history().length) return; brain?.stop(); this.push(u); },
  finish(res, how) {
    const g = this.g; g.over = `${res === '1/2-1/2' ? 'Draw' : (res === '1-0') === (g.color === 'w') ? 'You won' : `${bot(g.bot).name} won`} ${how}`; g.res = res; g.thinking = false; g.chess.setHeader('Result', res); clearInterval(this.iv);
    if (g.chess.history().length >= 8) {
      const score = res === '1/2-1/2' ? .5 : (res === '1-0') === (g.color === 'w') ? 1 : 0, elo = g.elo || strength(bot(g.bot)), id = 'g' + Date.now(), rec = S.p.bots[g.bot] ||= [0, 0, 0]; rec[score === 1 ? 0 : score ? 1 : 2]++;
      if (g.mode === 'test') g.delta = rate('gameR', elo, score); g.id = id; did('g');
      S.games[id] = { id, t: Date.now(), mod: Date.now(), pgn: g.chess.pgn(), color: g.color, opp: bot(g.bot).name, elo, res, score, rated: g.mode === 'test', done: false }; save('g/' + id); save();
    }
    this.persist(); this.strips(); this.draw();
  },
  draw() {
    const g = this.g, h = g.chess.history({ verbose: true }), live = g.at === h.length, m = h[g.at - 1], b = bot(g.bot), coach = this.coach(), n = g.notes[g.at - 1];
    board.set(live ? g.chess.fen() : h[g.at].before, m && uci(m)); board.movable = live && !g.over && !g.wait ? g.color : null; if (!coach || g.over && !g.notes.length) bar(null); else if (bar.cp == null) bar(0);
    const show = [], mk = {}; if (live && g.reveal && g.moment) show.push({ u: g.moment.best }); if (live && g.threat && !g.moment && coach && g.alert !== 'off') show.push({ u: g.threat.move, k: 'bad' }); if (g.wait && n) { mk[m.to] = 'bad'; } if (!live && n && n.best !== uci(m)) mk[m.to] = GRADE[n.key][2] === 'bad' ? 'bad' : ''; if (g.hint === 1 && g.hintU) mk[g.hintU.slice(0, 2)] = 'hint'; if (g.hint === 2 && g.hintU) show.push({ u: g.hintU });
    const prev = h[g.at - 2], pn = live && m && m.color !== g.color ? g.notes[g.at - 2] : null;   // your last move stays on show after the reply
    const same = pn && prev.to === m.to, mineWins = same && ['brilliant', 'great'].includes(pn.key);   // a sacrifice keeps its badge when it is taken
    board.badges(coach || g.over ? [...(pn && (!same || mineWins) ? badge(prev, pn) : []), ...(mineWins ? [] : badge(m, n))] : []);
    board.arrows(show); board.mark(mk); this.strips(); if (this.setup) return this.drawSetup();
    let x = '';
    if (g.over) x += `<div class="say"><h2>${esc(g.over)}</h2>${g.delta != null ? `<p>Your training rating is now <b>${S.p.gameR}</b> (${g.delta >= 0 ? '+' : ''}${g.delta}).</p>` : ''}<div class="row">${g.id ? '<button class="go" data-act="review">Review this game</button>' : ''}<button data-act="again">Play again</button></div></div>`;
    else if (g.wait && live) x += `<div class="alert danger"><p>That move gives something away. Take it back and look again, or see what happens if you play on.</p><div class="row"><button data-act="undo">Take it back</button><button data-act="on">Play on</button><button data-act="why">Tell me why</button></div></div>`;
    else if (live && coach && g.alert !== 'off') {
      if (g.moment) x += `<div class="alert"><p>${esc(alertText(g.moment, g.reveal ? 'full' : g.alert))}</p>${g.reveal || g.alert === 'full' ? `<p>${esc(lineText(g.chess.fen(), g.moment.pv, 7))}</p>` : '<div class="row"><button data-act="revealIt">Show me the move</button></div>'}</div>`;
      if (g.threat) x += `<div class="alert danger"><p>Watch out: ${b.name} threatens ${esc(g.threat.san)}${g.threat.mate ? `, mating in ${g.threat.mate}` : g.threat.text ? `, which ${esc(g.threat.text)}` : ''}.</p></div>`;
    }
    if (coach && pn) x += noteHtml(pn, `Your move, ${esc(prev.san)}`);
    if (coach && n && !(g.wait && !g.why)) x += noteHtml(n, m.color === g.color ? `Your move, ${esc(m.san)}` : `${avatar(b)}${b.name} played ${esc(m.san)}`, live && !g.over && m.color !== g.color && g.moment && !g.reveal && g.alert !== 'full');
    if (!h.length) x += `<div class="say"><h3>${avatar(b)}${b.name}</h3><p>${esc(b.about)}</p><p>${coach ? 'I will explain my moves and yours as we play, and speak up when a tactic, a sacrifice or a threat appears.' : 'Test game: no hints, no takebacks. It counts towards your rating.'}</p></div>`;
    const o = opening(g.chess); if (o) x += `<p class="soft">${esc(o)}</p>`; if (h.length) x += movesHtml(h, g.notes, g.at, +(h[0].before.split(' ')[5]));
    x += `<div class="row"><button data-act="open" class="${h.length && !g.over ? '' : 'go'}">New game</button>${coach && !g.over ? `<button data-act="hintIt" ${g.chess.turn() === g.color && live && !g.wait ? '' : 'disabled'}>${g.hint ? 'Show the move' : 'Hint'}</button><button data-act="undo" ${h.length > 0 && live ? '' : 'disabled'}>Take back</button>` : ''}${!g.over && h.length ? `<button data-act="resign">${g.sure ? 'Confirm resign' : 'Resign'}</button>` : ''}${h.length ? '<button data-act="copy">Copy PGN</button>' : ''}</div>`;
    if (coach || g.over) x += askHtml(); panel(x);
  },
  drawSetup() {
    const s = S.p.set; panel(`<h2>New game</h2><div class="botlist">${BOTS.map(b => { const r = S.p.bots[b.id]; return `<button data-act="pick" data-id="${b.id}" aria-pressed="${s.bot === b.id}">${avatar(b)}<span><b>${b.name}</b><small>${esc(b.about)} Teaches: ${esc(b.teach.toLowerCase())}.</small></span><span><b>${b.elo || 'Max'}</b>${r ? `<small>${r.join('–')}</small>` : ''}</span></button>`; }).join('')}</div>
    <div class="fields"><label>Game type<select id="s-mode" data-act="pref" data-k="mode">${opt([['coach', 'Coached, unrated'], ['test', 'Test game, rated']], s.mode)}</select></label><label>You play<select id="s-color" data-act="pref" data-k="color">${opt([['w', 'White'], ['b', 'Black'], ['r', 'Random']], s.color)}</select></label>
    <label>Clock<select id="s-clock" data-act="pref" data-k="clock">${opt(CLOCKS, s.clock)}</select></label><label>Bot strength<select id="s-elo" data-act="pref" data-k="elo">${opt([[0, 'Its own level'], ...Array.from({ length: 12 }, (_, i) => [1350 + i * 100, 1350 + i * 100])], s.elo)}</select></label>
    ${s.mode === 'coach' ? `<label>When a tactic appears<select id="s-alert" data-act="pref" data-k="alert">${opt(ALERTS, s.alert)}</select></label><label>Explanations<select id="s-depth" data-act="pref" data-k="depth">${opt(DEPTHS, s.depth)}</select></label><label class="chk-l"><input type="checkbox" id="s-retry" data-act="pref" data-k="retry" ${s.retry ? 'checked' : ''}>Stop me after a mistake</label>` : ''}</div>
    <div class="row"><button class="go" data-act="again">Start game</button><button data-act="close">Cancel</button></div>`);
  },
  pick(b) { S.p.set.bot = b.dataset.id; save(); this.drawSetup(); }, pref(b) { S.p.set[b.dataset.k] = b.type === 'checkbox' ? b.checked : b.value; save(); this.drawSetup(); },
  open() { this.setup = true; this.draw(); }, close() { this.setup = false; this.draw(); }, again() { this.tk++; brain?.stop(); hand?.stop(); this.begin(); },
  revealIt() { this.g.reveal = true; this.g.used++; this.draw(); }, why() { this.g.why = true; this.draw(); this.g.why = false; },
  on() { const g = this.g; g.wait = false; const r = g.retry; g.retry = false; this.draw(); this.tick(); g.retry = r; },
  async hintIt() { const g = this.g, a = await anal(g.chess.fen()); if (!a.best) return; g.hintU = a.lines[0].pv[0]; g.hint = Math.min(2, (g.hint || 0) + 1); this.draw(); },
  undo() { const g = this.g; if (g.over || !this.coach()) return; this.tk++; brain?.stop(); hand?.stop(); g.wait = false; g.hint = 0; g.chess.undo(); if (g.chess.turn() !== g.color) g.chess.undo(); g.notes.length = g.at = g.chess.history().length; this.persist(); this.draw(); this.tick(); },
  resign() { const g = this.g; if (!g.sure) { g.sure = true; this.draw(); setTimeout(() => { g.sure = false; }, 4000); return; } this.tk++; brain?.stop(); hand?.stop(); this.finish(g.color === 'w' ? '0-1' : '1-0', 'by resignation'); },
  goto(b) { this.g.at = +b.dataset.i; this.draw(); this.evalAt(); }, step(d) { const g = this.g, n = g.at + d; if (n < 0 || n > g.chess.history().length) return; g.at = n; this.draw(); this.evalAt(); },
  evalAt() { const a = cache.get(board.fen); if (this.coach() && a) bar(white(a)); }, copy(b) { copy(this.g.chess.pgn(), b); },
  review() { Review.open(this.g.id); location.hash = 'review'; }, ask() { const h = this.g.chess.history(); askCoach(board.fen, h[this.g.at - 1]); }
};
const copy = (t, b) => navigator.clipboard.writeText(t).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = 'Copy was blocked'; });
function keep(a, m, n, only) { if (only && n.drop < 8) return false; const top = a.lines[0], ok = a.lines.filter(l => winPct(cpOf(top)) - winPct(cpOf(l)) < 3).map(l => l.pv[0]); if (winPct(cpOf(top)) < 25) return false; return addMistake({ fen: a.fen, ok, pv: top.pv.slice(0, 9), san: n.bestSan, played: m.san, playedU: uci(m), text: n.paras.slice(1).join(' '), keys: n.moment?.keys || [] }); }

// ---------- Arena
const Arena = {
  tk: 0, w: 'viktor', b: 'otto', speed: 1600, n: 1, depth: 2, quiz: true, score: [0, 0, 0], no: 1, chess: new Chess(), notes: [], at: 0, run: false, swap: false, setup: true, log: '',
  show() { board.orient(false); bar(0); this.draw(); }, hide() { this.pause(); },
  side(c) { return bot((c === 'w') !== this.swap ? this.w : this.b); },
  strips() { const f = c => { const b = this.side(c), i = (c === 'w') !== this.swap ? 0 : 1; return `${avatar(b)}${b.name} <small>${eloText(b)}${this.busy === c ? ', thinking' : ''}</small>${this.n > 1 ? `<time>${this.score[i] + this.score[2] / 2}</time>` : ''}`; }; strips(f('w'), f('b')); },
  start() { this.chess = new Chess(); this.notes = []; this.at = 0; this.score = [0, 0, 0]; this.no = 1; this.swap = false; this.setup = false; this.log = ''; cache.clear(); this.play(); },
  play() { if (this.over) return; this.run = true; this.at = this.chess.history().length; this.draw(); this.loop(); }, pause() { this.run = false; this.busy = null; this.tk++; brain?.stop(); hand?.stop(); if (mode === this) this.draw(); },
  once() { this.run = false; this.at = this.chess.history().length; this.loop(true); },
  async loop(one) {
    const tk = ++this.tk, ok = () => tk === this.tk && mode === this;
    do {
      const c = this.chess, h = c.history({ verbose: true }), t0 = Date.now(); if (c.isGameOver() || h.length >= 300) { this.end(); if (this.over) return; if (!ok()) return; await wait(1500); if (!ok()) return; this.next(); continue; }
      this.busy = c.turn(); this.strips(); const a = await anal(c.fen()); if (!ok() || a.stopped) return; await this.note(a); if (!ok()) return; if (this.at === h.length) bar(white(a));
      const t = tacticalMoment(a, h.at(-1)); this.tact = t; this.draw();
      if (t && this.quiz && this.asked !== c.fen()) { this.asked = c.fen(); this.q = { t, a, state: 'ask' }; this.busy = null; this.was = this.run; this.run = false; this.draw(); return; }
      const p = await pickMove(hand, this.side(c.turn()), c, a); if (!ok() || !p) return; await wait(Math.max(0, this.speed - (Date.now() - t0))); if (!ok()) return;
      play(c, p.u); this.at = c.history().length; this.busy = null; this.q = null; this.draw();
      if (one) { const z = c.isGameOver() ? null : await anal(c.fen()); if (!ok()) return; await this.note(z); if (z) bar(white(z)); this.draw(); }
    } while (this.run);
  },
  async note(after) { const h = this.chess.history({ verbose: true }), i = h.length - 1, m = h[i]; if (!m || this.notes[i]) return; const a = await anal(m.before); if (a.lines.length) this.notes[i] = explain({ a, move: m, after, prev: h[i - 1], depth: this.depth, who: 'arena', inBook: inBook(m.after), opening: opening(this.chess)?.slice(4) }); },
  end() {
    const c = this.chess, r = c.isCheckmate() ? (c.turn() === 'w' ? 'b' : 'w') : 'd'; this.note(null).then(() => mode === this && this.draw()); this.score[r === 'd' ? 2 : (r === 'w') !== this.swap ? 0 : 1]++; this.log = r === 'd' ? 'Draw' : `${this.side(r).name} wins by checkmate`; c.setHeader('White', this.side('w').name); c.setHeader('Black', this.side('b').name); c.setHeader('Result', r === 'd' ? '1/2-1/2' : r === 'w' ? '1-0' : '0-1');
    this.busy = null; this.over = this.no >= this.n; if (this.over) this.run = false; this.draw();
  },
  next() { this.no++; this.swap = !this.swap; this.chess = new Chess(); this.notes = []; this.at = 0; this.q = null; },
  move(u) {
    const q = this.q; if (!q || q.state !== 'ask') return; const top = q.a.lines[0], l = q.a.lines.find(x => x.pv[0] === u), good = u === q.t.best || l && winPct(cpOf(top)) - winPct(cpOf(l)) < 3;
    q.state = good ? 'right' : 'wrong'; q.u = u; tally(q.t.keys, good); did('q'); save(); this.draw();
  },
  giveUp() { this.q.state = 'shown'; tally(this.q.t.keys, false); save(); this.draw(); }, retry() { this.q.state = 'ask'; this.draw(); }, cont() { const w = this.was; this.q = null; this.run = w; this.loop(!w); },
  draw() {
    const c = this.chess, h = c.history({ verbose: true }), live = this.at === h.length, m = h[this.at - 1], q = live && this.q, n = this.notes[this.at - 1]; if (q?.state === 'ask') board.movable = c.turn(); else board.movable = null;
    board.set(live ? c.fen() : h[this.at].before, m && uci(m)); board.arrows(q && q.state !== 'ask' ? [...(q.state === 'wrong' ? [{ u: q.u, k: 'bad' }] : []), { u: q.t.best, k: 'good' }] : []); board.mark(); board.badges(badge(m, n)); this.strips();
    const names = BOTS.map(b => [b.id, `${b.name} ${b.elo || 'max'}`]); let x = '';
    if (this.setup) x += `<h2>Bot against bot</h2><p class="soft">Watch two styles collide. The game can stop whenever a tactic appears so you can find it before the bot does.</p><div class="fields"><label>White<select id="a-w" data-act="cfg" data-k="w">${opt(names, this.w)}</select></label><label>Black<select id="a-b" data-act="cfg" data-k="b">${opt(names, this.b)}</select></label><label>Games<select id="a-n" data-act="cfg" data-k="n">${opt([[1, '1 game'], [2, '2, colours swapped'], [4, '4 games'], [10, '10 games']], this.n)}</select></label><label>Explanations<select id="a-d" data-act="cfg" data-k="depth">${opt(DEPTHS.slice(1), this.depth)}</select></label></div>`;
    x += `<div class="fields"><label>Pace<select id="a-s" data-act="cfg" data-k="speed">${opt([[4500, 'Slow, time to read'], [1600, 'Normal'], [250, 'Fast']], this.speed)}</select></label><label class="chk-l"><input type="checkbox" id="a-q" data-act="cfg" data-k="quiz" ${this.quiz ? 'checked' : ''}>Stop so I can find tactics</label></div>`;
    if (q) x += q.state === 'ask' ? `<div class="alert"><p><b>${c.turn() === 'w' ? 'White' : 'Black'} to move.</b> ${esc(alertText(q.t, 'nudge'))} Play the move on the board.</p><div class="row"><button data-act="giveUp">Show the move</button></div></div>` : `<div class="alert"><p>${q.state === 'right' ? '<b>Correct.</b> ' : q.state === 'wrong' ? '<b>Not the best.</b> ' : ''}${esc(alertText(q.t, 'full'))}</p><p>${esc(lineText(c.fen(), q.t.pv, 8))}</p><div class="row"><button data-act="cont">See what the bot plays</button></div></div>`;
    if (this.log && (this.over || !h.length)) x += `<div class="say"><h2>${esc(this.log)}</h2>${this.n > 1 ? `<p>${bot(this.w).name} ${this.score[0] + this.score[2] / 2}, ${bot(this.b).name} ${this.score[1] + this.score[2] / 2}</p>` : ''}</div>`;
    if (!q || q.state !== 'ask') { if (live && this.tact && !q && !this.quiz && !this.over) x += `<div class="alert"><p>${esc(alertText(this.tact, 'full'))}</p></div>`; }
    if (n) x += noteHtml(n, `${avatar(this.side(m.color))}${this.side(m.color).name}`, q?.state === 'ask'); const o = opening(c); if (o) x += `<p class="soft">${this.n > 1 ? `Game ${this.no} of ${this.n}. ` : ''}${esc(o)}</p>`; if (h.length) x += movesHtml(h, this.notes, this.at);
    x += `<div class="row">${this.setup ? '<button class="go" data-act="start">Start</button>' : `${this.over ? '' : this.run ? '<button class="go" data-act="pause">Pause</button>' : q ? '' : '<button class="go" data-act="play">Continue</button><button data-act="once">One move</button>'}<button data-act="fresh">New match</button>`}${h.length ? `${c.isGameOver() ? '' : '<button data-act="take" data-c="w">Take over White</button><button data-act="take" data-c="b">Take over Black</button>'}<button data-act="copy">Copy PGN</button><button data-act="toReview">Review</button>` : ''}</div>`;
    if (!this.run && h.length && q?.state !== 'ask') x += askHtml(); panel(x);
  },
  cfg(b) { const k = b.dataset.k; this[k] = b.type === 'checkbox' ? b.checked : k === 'w' || k === 'b' ? b.value : +b.value; if (k === 'w' || k === 'b') this.strips(); },
  fresh() { this.pause(); this.setup = true; this.over = false; this.chess = new Chess(); this.notes = []; this.at = 0; this.q = this.tact = null; this.log = ''; bar(0); this.draw(); },
  goto(b) { if (this.run) this.pause(); this.at = +b.dataset.i; this.draw(); this.ev(); }, step(d) { const n = this.at + d; if (n < 0 || n > this.chess.history().length) return; if (this.run) this.pause(); this.at = n; this.draw(); this.ev(); }, ev() { const a = cache.get(board.fen); if (a) bar(white(a)); },
  take(b) { this.pause(); const col = b.dataset.c, foe = this.side(col === 'w' ? 'b' : 'w'); Play.setup = false; Play.g = null; const pgn = this.chess.pgn(); Play.begin(undefined, { color: col, bot: foe.id, mode: 'coach', clock: '0', elo: 0 }); Play.g.chess.loadPgn(pgn); Play.g.at = Play.g.chess.history().length; Play.g.notes = this.notes.slice(); location.hash = 'play'; },
  copy(b) { copy(this.chess.pgn(), b); }, toReview() { this.pause(); Review.load(this.chess.pgn(), 'w'); location.hash = 'review'; }, ask() { askCoach(board.fen, this.chess.history()[this.at - 1]); }
};

// ---------- Puzzles
const Puz = {
  kind: 'mix', p: null,
  show() { bar(null); if (this.p) this.draw(); else this.next(); }, hide() { this.tk = (this.tk || 0) + 1; },
  pool() {
    const r = S.p.puzR, seen = new Set(S.p.seen); let k = this.kind; if (k === 'weak') k = weak()[0]?.k || stage().keys[0]; const keys = k === 'mix' ? null : k === 'stage' ? stage().keys : [k];
    const fit = puzzles.filter(p => !seen.has(p.id) && (!keys || p.keys.some(x => keys.includes(x)))).map(p => [Math.abs(p.r - r - 20) + Math.random() * 90, p]).sort((a, b) => a[0] - b[0]); return fit.slice(0, 5).map(x => x[1]);
  },
  next() {
    this.tk = (this.tk || 0) + 1; let p;
    if (this.kind === 'mine') { const m = due()[0]; if (m) p = { mine: m, id: m.id, fen: m.fen, line: m.pv, ok: m.ok, keys: m.keys, r: 0 }; } else { const o = this.pool(); p = o[Math.floor(Math.random() * o.length)]; }
    this.p = p ? { ...p, i: 0, chess: new Chess(p.fen), state: 'go', clean: true, last: null } : null; if (!this.p) return this.draw();
    const q = this.p; if (!q.mine) { board.set(q.fen); const u = q.line[0]; q.i = 1; board.orient(q.chess.turn() === 'w'); q.busy = true; const tk = this.tk; this.draw(); setTimeout(() => { if (tk !== this.tk) return; play(q.chess, u); q.last = u; q.start = q.chess.fen(); q.busy = false; this.draw(); }, 500); } else { q.start = q.fen; board.orient(q.chess.turn() === 'b'); this.draw(); }
  },
  async move(u) {
    const q = this.p; if (!q || q.state === 'done' || q.busy) return; const want = q.line[q.i], c2 = new Chess(q.chess.fen()), m = play(c2, u), good = u === want || c2.isCheckmate() || q.mine && q.i === 0 && q.ok.includes(u);
    if (!good) { q.bad = { u, san: m.san, fen: q.chess.fen() }; this.fail(); q.state = 'wrong'; this.draw(); board.arrows([{ u, k: 'bad' }]); const tk = this.tk, a = await anal(c2.fen(), { nodes: 150000, multipv: 1 }); if (tk === this.tk && q.bad?.u === u && a.lines[0]) { const r = lineGain(c2.fen(), a.lines[0].pv), rm = motifs(c2.fen(), a.lines[0].pv[0], a.lines[0].pv)[0]; q.bad.why = `After ${m.san} the reply is ${r.moves[0]?.san}${rm ? `, which ${rm.text}` : ''}.`; this.draw(); } return; }
    q.state = 'go'; q.bad = null; q.hint = 0; play(q.chess, u); q.last = u; q.i++;
    if (q.i >= q.line.length || q.mine || c2.isCheckmate()) return this.done(); q.busy = true; this.draw(); const tk = this.tk; await wait(450); if (tk !== this.tk) return; const r = q.line[q.i++]; play(q.chess, r); q.last = r; q.busy = false; if (q.i >= q.line.length) return this.done(); this.draw();
  },
  fail() { const q = this.p; if (!q.clean) return; q.clean = false; this.score(false); },
  score(ok) { const q = this.p; if (q.scored) return; q.scored = true; if (q.mine) gradeMistake(q.id, ok); else { q.delta = rate('puzR', q.r, ok ? 1 : 0); S.p.seen.push(q.id); if (S.p.seen.length > 2500) S.p.seen.shift(); } if (q.keys.length) tally(q.keys, ok); did(q.mine ? 'm' : 'p'); save(); },
  done() { const q = this.p; q.state = 'done'; if (q.clean) this.score(true); this.draw(); },
  hintIt() { const q = this.p; this.fail(); q.hint = (q.hint || 0) + 1; if (q.hint > 2) { this.solve(); return; } this.draw(); },
  solve() { const q = this.p; this.fail(); q.state = 'done'; q.bad = null; while (q.i < q.line.length) { const u = q.line[q.i++]; if (!play(q.chess, u)) break; q.last = u; } this.draw(); },
  draw() {
    const q = this.p, keys = Object.entries(puzzles.reduce((o, p) => { p.keys.forEach(k => { if (MOTIF[k]) o[k] = (o[k] || 0) + 1; }); return o; }, {})).filter(x => x[1] > 14).sort((a, b) => b[1] - a[1]), nd = due().length;
    let x = `<div class="fields"><label>Practise<select id="pk" data-act="pickKind">${opt([['mix', 'Mixed, near your rating'], ['stage', `Stage theme: ${stage().name.toLowerCase()}`], ['weak', 'My weakest themes'], ['mine', `My own mistakes (${nd} due)`], ...keys.map(([k]) => [k, MOTIF[k][0].toUpperCase() + MOTIF[k].slice(1)])], this.kind)}</select></label><div><span class="soft">Puzzle rating</span><div class="big">${S.p.puzR}</div></div></div>`;
    if (!q) { board.movable = null; board.set(new Chess().fen()); board.arrows([]); board.mark(); strip('top', ''); strip('bottom', ''); return panel(x + `<div class="say"><p>${this.kind === 'mine' ? 'Nothing is due. Mistakes from your coached games and reviews appear here, and come back after 1, 3, 7, 21 and 60 days until you know them.' : puzzles.length ? 'You have solved every puzzle that fits. Choose another theme.' : 'Loading puzzles.'}</p></div>`); }
    const me = q.chess.turn(), done = q.state === 'done', side = (q.start || q.chess.fen()).split(' ')[1]; board.movable = done || q.busy ? null : me; board.set(q.chess.fen(), q.last); const w = q.line[q.i];
    board.arrows(!done && q.hint > 1 && w ? [{ u: w }] : []); board.mark(!done && q.hint === 1 && w ? { [w.slice(0, 2)]: 'hint' } : done ? { [q.last.slice(2, 4)]: 'good' } : {});
    strip('top', ''); strip('bottom', `${(q.mine ? side : side) === 'w' ? 'White' : 'Black'} to move <small>${q.mine ? `from your game: you played ${esc(q.mine.played)}` : done ? `puzzle rated ${q.r}` : 'find the best continuation'}</small>`);
    if (q.state === 'wrong') x += `<div class="alert danger"><p><b>${esc(q.bad.san)} is not it.</b> ${esc(q.bad.why || 'Checking what goes wrong.')}</p><p>Try again, or take a hint.</p></div>`;
    if (done) {
      const sol = q.mine ? q.line : q.line.slice(1), ms = this.why(q.start, sol), names = q.keys.filter(k => MOTIF[k]).map(k => MOTIF[k]);
      x += `<div class="say"><h3>${q.clean ? 'Solved' : 'Solution'}<span class="tag ${q.clean ? 'good' : 'bad'}">${q.mine ? (q.clean ? 'Back in a few days' : 'Back today') : `${q.delta >= 0 ? '+' : ''}${q.delta}`}</span></h3><p><b>${esc(lineText(q.start, sol, 12))}</b></p>${ms.map(t => `<p>${esc(t)}</p>`).join('')}${names.length ? `<p class="soft">Themes: ${esc(names.join(', '))}</p>` : ''}</div>`;
    } else if (!q.bad) x += `<div class="say"><p>${q.i > 1 && !q.mine ? 'Right. Keep going.' : 'Checks first, then captures, then threats. See the whole line before you touch a piece.'}</p></div>`;
    x += `<div class="row">${done ? '<button class="go" data-act="next">Next puzzle</button>' : `<button data-act="hintIt">${q.hint > 1 ? 'Show the solution' : q.hint ? 'Show the move' : 'Hint'}</button><button data-act="solve">Give up</button>`}</div>`; if (done) x += askHtml(); panel(x);
  },
  why(fen, line) { const c = new Chess(fen), out = [], used = new Set(); line.forEach((u, i) => { if (i % 2 === 0) { const ms = motifs(c.fen(), u, line.slice(i)).filter(m => !used.has(m.key)); const m = new Chess(c.fen()), s = play(m, u)?.san; if (ms.length) { ms.forEach(z => used.add(z.key)); out.push(`${s} ${ms.slice(0, 2).map(z => z.text).join(', and ')}.`); } } play(c, u); }); return out.slice(0, 4); },
  pickKind(b) { this.kind = b.value; this.next(); }, ask() { askCoach(this.p.start, ''); }
};
const weak = () => Object.entries(S.p.motifs).filter(([k, [n]]) => MOTIF[k] && n >= 4).map(([k, [n, o]]) => ({ k, n: Math.round(n), pct: o / n })).sort((a, b) => a.pct - b.pct);

// ---------- Openings
const Mine = makeGames({
  board, esc, opt, panel, bar, strip, anal, movesHtml, active: o => mode === o, stop: () => brain?.stop(), ready: () => openReady,
  nameAt: fen => openings[fen.split(' ').slice(0, 3).join(' ')]?.slice(4), keep: (a, m, n, quiet) => keep(a, m, n, quiet),
  noteTag: k => k === 'tactic' ? '<b class="mk g-miss">?!</b>' : `<b class="mk g-${k}">${GRADE[k][1]}</b>`,
  review: (pgn, color, at) => { Review.tk++; Review.load(pgn, color); Review.g.cc = true; Review.g.want = at; location.hash = 'review'; },
  explore: (path, color) => { Open.r = null; Open.view = 'explore'; Open.back = 'home'; Open.trail = path.slice(); Open.pathTo = path.slice(); board.orient(color === 'b'); location.hash = 'openings'; },
  learn: (name, color, path) => { Open.view = 'rep'; Open.add(name, color, path, true); location.hash = 'openings'; }, practise: () => { Puz.kind = 'mine'; Puz.p = null; location.hash = 'puzzles'; }
});
const Open = makeOpenings({
  own: Mine,
  board, esc, opt, panel, bar, strip, anal, movesHtml, white, active: o => mode === o, stop: () => brain?.stop(),
  openingName: path => { const c = new Chess(); let n = ''; for (const u of path) { if (!play(c, u)) break; n = openings[c.fen().split(' ').slice(0, 3).join(' ')]?.slice(4) || n; } return n; },
  playFrom: (path, color) => { const c = new Chess(); path.forEach(u => play(c, u)); Play.setup = false; Play.begin(undefined, { color, mode: 'coach', clock: '0' }); Play.g.chess.loadPgn(c.pgn()); Play.g.at = c.history().length; location.hash = 'play'; }
});

// ---------- Endgames
const End = {
  d: null, tk: 0, show() { board.orient(false); bar(null); this.d ? this.draw() : this.pick({ dataset: { id: stage().drills.find(d => !S.p.drills[d]) || DRILLS[0].id } }); }, hide() { this.tk++; brain?.stop(); },
  pick(b) { this.tk++; brain?.stop(); this.d = DRILLS.find(d => d.id === b.dataset.id); this.chess = new Chess(this.d.fen); this.me = this.chess.turn(); this.state = 'go'; this.msg = ''; this.n = 0; this.tip = false; board.orient(this.me === 'b'); this.draw(); },
  async move(u) {
    if (this.state !== 'go' || this.chess.turn() !== this.me) return; const tk = ++this.tk, c = this.chess, pre = c.fen(); const m = play(c, u); if (!m) return; this.n++; this.draw(); if (this.ended()) return;
    const a = await anal(c.fen(), { nodes: 700000, multipv: 1 }); if (tk !== this.tk || a.stopped) return; const cp = -cpOf(a.lines[0]), win = this.d.goal === 'win';
    if (win ? cp < 120 : cp < -450) { this.state = 'slip'; this.msg = `${m.san} lets it slip. Stockfish replies ${lineText(c.fen(), a.lines[0].pv, 5)}.`; this.pre = pre; return this.draw(); }
    if (win && cp > 600 && c.board().flat().some(p => p?.type === 'q' && p.color === this.me) && !c.board().flat().some(p => p && 'qr'.includes(p.type) && p.color !== this.me) && this.d.id !== 'queenpawn' || win && cpOf(a.lines[0]) < -9800 && this.n > 2 || !win && this.n >= 20) return this.good();
    await wait(300); if (tk !== this.tk) return; play(c, a.best); this.draw(); this.ended();
  },
  ended() { const c = this.chess; if (!c.isGameOver()) return false; const w = c.isCheckmate() && c.turn() !== this.me, dr = !c.isCheckmate(); if (this.d.goal === 'win' ? w : w || dr) this.good(); else { this.state = 'lost'; this.msg = dr ? 'That is only a draw.' : 'Checkmated.'; this.draw(); } return true; },
  good() { this.state = 'won'; this.msg = this.d.goal === 'win' ? 'Won. The rest is routine.' : 'Held. That is a draw.'; S.p.drills[this.d.id] = today(); did('e'); save(); this.draw(); },
  back() { this.chess.load(this.pre); this.state = 'go'; this.msg = ''; this.draw(); }, restart() { this.pick({ dataset: { id: this.d.id } }); }, showTip() { this.tip = true; this.draw(); },
  after() { const i = DRILLS.indexOf(this.d); this.pick({ dataset: { id: (DRILLS.slice(i + 1).find(d => !S.p.drills[d.id]) || DRILLS[(i + 1) % DRILLS.length]).id } }); },
  draw() {
    const d = this.d, c = this.chess; board.movable = this.state === 'go' ? this.me : null; board.set(c.fen(), c.history({ verbose: true }).at(-1) && uci(c.history({ verbose: true }).at(-1))); board.arrows([]); board.mark(); strip('top', 'Stockfish <small>full strength</small>'); strip('bottom', `You, ${this.me === 'w' ? 'White' : 'Black'} <small>${d.goal === 'win' ? 'win this' : 'hold the draw'}</small>`);
    panel(`<h2>${esc(d.name)}</h2>${this.msg ? `<div class="${this.state === 'won' ? 'say' : 'alert danger'}"><p>${esc(this.msg)}</p></div>` : ''}${this.tip || this.state !== 'go' ? `<div class="say"><p>${esc(d.tip)}</p></div>` : ''}<div class="row">${this.state === 'won' ? '<button class="go" data-act="after">Next drill</button>' : ''}${this.state === 'slip' ? '<button class="go" data-act="back">Take it back</button>' : ''}<button data-act="restart">Restart</button>${this.tip ? '' : '<button data-act="showTip">Show the method</button>'}</div>
    ${STAGES.map(s => `<div class="key"><h3>${s.from} to ${s.to}</h3>${s.drills.map(id => { const x = DRILLS.find(z => z.id === id); return `<button data-act="pick" data-id="${id}"${x === d ? ' aria-current="true" style="border-color:var(--act)"' : ''}>${esc(x.name)} <span class="soft">${x.goal === 'win' ? 'win' : 'draw'}${S.p.drills[id] ? ', done' : ''}</span></button>`; }).join('')}</div>`).join('')}`);
  }
};

// ---------- Review
const Review = {
  tk: 0, g: null, show() { this.draw(); }, hide() { this.tk++; brain?.stop(); if (this.g && !this.g.ready) this.g = null; },
  open(id) { const x = S.games[id]; if (x) this.load(x.pgn, x.color, x); },
  load(pgn, color, rec) { const c = new Chess(); c.loadPgn(pgn); if (!c.history().length) throw new Error('empty'); this.g = { chess: c, h: c.history({ verbose: true }), color, rec, notes: [], cps: [], at: 0, prog: 0 }; board.orient(color === 'b'); this.pending = true; if (mode === this) this.draw(); },
  async run() {
    this.pending = false; const g = this.g, tk = ++this.tk, fens = [g.h[0].before, ...g.h.map(m => m.after)]; let prev = null;
    for (let i = 0; i < fens.length; i++) {
      const over = new Chess(fens[i]).isGameOver(), a = over ? null : await anal(fens[i], { nodes: 220000, multipv: 3 }); if (tk !== this.tk || this.g !== g || a?.stopped) return; const end = new Chess(fens[i]);
      g.cps[i] = a ? white(a) : end.isCheckmate() ? (end.turn() === 'w' ? -10000 : 10000) : 0;
      if (i && prev) { const m = g.h[i - 1], n = explain({ a: prev, move: m, after: a, prev: g.h[i - 2], depth: 3, who: m.color === g.color ? 'you' : 'arena', inBook: i <= 24 && inBook(m.after), opening: openings[m.after.split(' ').slice(0, 3).join(' ')]?.slice(4) }); g.notes[i - 1] = n; if (m.color === g.color && ['miss', 'mistake', 'blunder'].includes(n.key) && (!g.rec || !g.rec.done) && keep(prev, m, n)) g.added = (g.added || 0) + 1; }
      prev = a; g.prog = (i + 1) / fens.length; const p = $('prog'); if (p) p.value = g.prog;
    }
    g.ready = true; this.sum(g); if (g.h[0].before === new Chess().fen()) loadBook().then(() => { g.theory = theoryEnd(g.h, g.color); if (mode === this && this.g === g) this.draw(); }).catch(() => { }); const first = g.notes.findIndex((n, i) => n && g.h[i].color === g.color && GRADE[n.key][2] === 'bad'); g.at = g.want || (first >= 0 ? first + 1 : g.h.length); this.draw();
  },
  sum(g) {
    const of = c => { const n = g.notes.filter((x, i) => x && g.h[i].color === c); return { acc: n.length ? n.reduce((s, x) => s + accuracy(x.drop), 0) / n.length : 0, bl: n.filter(x => x.key === 'blunder' || x.key === 'miss' && x.drop >= 15).length, mi: n.filter(x => ['mistake', 'miss'].includes(x.key)).length, best: n.filter(x => ['best', 'great', 'brilliant'].includes(x.key)).length, n: n.length }; }; g.s = { w: of('w'), b: of('b') }; const r = g.rec; if (!r || r.done) return;
    r.done = true; r.acc = Math.round(g.s[g.color].acc); r.mod = Date.now(); save('g/' + r.id); did('r');
    g.notes.forEach((x, i) => { if (!x || g.h[i].color !== g.color) return; const c = new Chess(g.h[i].before), big = c.board().flat().filter(p => p && 'nbrq'.includes(p.type)).length, ph = big <= 6 ? 'endgame' : i < 20 ? 'opening' : 'middlegame', z = S.p.phases[ph] ||= [0, 0]; z[0]++; z[1] += x.drop; if (r.rated && x.moment) tally(x.moment.keys, x.drop < 5); });
    if (r.rated) { S.p.recent.push({ id: r.id, elo: r.elo, score: r.score, acc: r.acc, blunders: g.s[g.color].bl }); if (S.p.recent.length > 60) S.p.recent.shift(); } save();
  },
  draw() {
    const g = this.g; if (this.pending && g) this.run();
    if (!g) { bar(null); board.movable = null; board.set(new Chess().fen()); board.arrows([]); board.mark(); strip('top', ''); strip('bottom', ''); const list = Object.values(S.games).sort((a, b) => b.t - a.t).slice(0, 25);
      return panel(`<h2>Review a game</h2><div class="key"><button data-act="toMine"><b>My chess.com games</b> <span class="soft">${Mine.has() ? `${Mine.count()} imported` : 'bring in your past games'}</span></button></div><form data-act="paste" class="key"><label for="pgn">Paste a PGN from any site</label><textarea id="pgn" placeholder="1. e4 e5 2. Nf3 Nc6"></textarea><p id="pgn-err" class="tag bad"></p><div class="row"><label for="pc-s">You played</label><select id="pc-s" style="width:auto">${opt([['w', 'White'], ['b', 'Black']], 'w')}</select><button class="go">Analyse</button></div></form><div class="key"><h3>Games played here</h3>${list.length ? list.map(x => `<button data-act="pickGame" data-id="${x.id}">${x.score === 1 ? 'Won' : x.score ? 'Drew' : 'Lost'} against ${esc(x.opp)} ${x.elo} <span class="soft">${new Date(x.t).toLocaleDateString()}${x.rated ? ', test' : ''}${x.done ? `, accuracy ${x.acc}` : ', not reviewed yet'}</span></button>`).join('') : '<p class="soft">Finished games are listed here. Reviewing test games is what fills in your stage progress.</p>'}</div>`); }
    const m = g.h[g.at - 1], n = g.notes[g.at - 1]; board.movable = null; board.set(m ? m.after : g.h[0].before, m && uci(m)); if (g.cps[g.at] != null) bar(g.cps[g.at]); board.arrows(n && m && n.best !== uci(m) && GRADE[n.key][2] !== 'good' ? [] : []);
    board.badges(badge(m, n)); if (n && GRADE[n.key][2] !== 'good') board.mark({ [m.to]: 'bad' }); else board.mark(); const hd = g.chess.getHeaders(), nm = c => esc(g.rec ? (c === g.color ? 'You' : g.rec.opp) : hd[c === 'w' ? 'White' : 'Black'] && hd[c === 'w' ? 'White' : 'Black'] !== '?' ? hd[c === 'w' ? 'White' : 'Black'] : c === 'w' ? 'White' : 'Black'), st = c => g.s ? ` <small>accuracy ${g.s[c].acc.toFixed(0)}, blunders ${g.s[c].bl}, mistakes ${g.s[c].mi}</small>` : ''; strips(nm('w') + st('w'), nm('b') + st('b'));
    let x = ''; if (!g.ready) x += `<div class="say"><p>Stockfish is going through ${g.h.length} moves.</p><progress id="prog" max="1" value="${g.prog}"></progress></div>`;
    else { x += `<div class="evbox"><svg class="graph" id="ev" role="img" aria-label="Evaluation through the game, White's view"></svg><p class="soft" id="ev-t">Up is good for White. Red dots are your mistakes, green dots your great and brilliant moves. Tap to jump.</p></div><div class="row tally"><span class="soft">${g.rec || g.cc ? 'Your moves' : g.color === 'w' ? 'White' : 'Black'}</span>${['brilliant', 'great', 'best', 'miss', 'mistake', 'blunder'].map(k => { const c = g.notes.filter((z, i) => z?.key === k && g.h[i].color === g.color).length; return `<button data-act="jump" data-k="${k}" ${c ? '' : 'disabled'}><b class="g-${k}">${GRADE[k][1] || '★'}</b>${c} ${GRADE[k][0].toLowerCase()}</button>`; }).join('')}</div>`; if (g.added) x += `<p class="soft evbox">${g.added} position${g.added > 1 ? 's' : ''} from this game added to My own mistakes.</p>`; }
    const th = g.theory; if (th) x += `<p class="evbox">${th.known ? `<b>Opening:</b> both sides followed known moves up to move ${Math.ceil(th.i / 2)}.` : `<b>Opening:</b> ${th.mine ? (g.rec || g.cc ? 'you' : g.color === 'w' ? 'White' : 'Black') : 'your opponent'} left the usual moves with ${Math.floor(th.i / 2) + 1}${th.i % 2 ? '…' : '.'} ${esc(th.san)}. Strong players prefer ${esc(th.best.filter(Boolean).join(', '))}.`}</p><div class="row evbox"><button data-act="toTheory">Look at it in Openings</button></div>`;
    if (n) x += noteHtml(n, `${Math.ceil(g.at / 2)}${m.color === 'w' ? '.' : '…'} ${esc(m.san)}`) + (GRADE[n.key][2] !== 'good' ? `<div class="row"><button data-act="better">Show ${esc(n.bestSan)} on the board</button></div>` : '');
    x += `<div class="row navrow"><button data-act="nav" data-d="-1" aria-label="Previous move">Back</button><button data-act="nav" data-d="1" aria-label="Next move">Forward</button><button data-act="keyNext" ${g.ready ? '' : 'disabled'}>Next key moment</button></div><div class="row late"><button data-act="leave">Other game</button><button data-act="copy">Copy PGN</button></div>` + movesHtml(g.h, g.notes, g.at, +(g.h[0].before.split(' ')[5])) + (g.ready ? askHtml() : ''); panel(x); if (g.ready) this.graph();
  },
  graph() {
    const g = this.g, s = $('ev'), W = s.clientWidth, H = s.clientHeight, y = c => H - winPct(c) / 100 * H, X = i => i / Math.max(1, g.cps.length - 1) * W, pt = g.cps.map((c, i) => `${X(i).toFixed(1)} ${y(c).toFixed(1)}`);
    s.innerHTML = `<rect width="${W}" height="${H}" fill="var(--field)"/><path d="M0 ${H}L${pt.join('L')}L${W} ${H}Z" fill="var(--dk)" opacity=".35"/><path d="M${pt.join('L')}" fill="none" stroke="var(--dk)" stroke-width="2"/><path d="M0 ${H / 2}H${W}" stroke="var(--line)"/>${g.notes.map((n, i) => n && g.h[i].color === g.color && GRADE[n.key][2] === 'bad' ? `<circle cx="${X(i + 1)}" cy="${y(g.cps[i + 1])}" r="5" fill="var(--bad)" stroke="var(--field)" stroke-width="2"/>` : n && g.h[i].color === g.color && ['brilliant', 'great'].includes(n.key) ? `<circle cx="${X(i + 1)}" cy="${y(g.cps[i + 1])}" r="5" fill="var(--good)" stroke="var(--field)" stroke-width="2"/>` : '').join('')}<path id="cur" d="M${X(g.at)} 0V${H}" stroke="var(--ink)" stroke-width="1.5"/>`;
    const at = e => Math.max(0, Math.min(g.h.length, Math.round((e.clientX - s.getBoundingClientRect().left) / W * g.h.length))); s.onclick = e => { g.at = at(e); this.draw(); }; s.onpointermove = e => { const i = at(e); $('ev-t').textContent = i ? `${Math.ceil(i / 2)}${g.h[i - 1].color === 'w' ? '.' : '…'} ${g.h[i - 1].san}: ${evalText(g.cps[i])}` : 'Start'; };
  },
  better() { const g = this.g, m = g.h[g.at - 1], n = g.notes[g.at - 1]; board.set(m.before); board.badges(); board.arrows([{ u: uci(m), k: 'bad' }, { u: n.best, k: 'good' }]); board.mark(); },
  paste() { try { this.load($('pgn').value.trim(), $('pc-s').value); } catch { $('pgn-err').textContent = 'That PGN could not be read. Paste the full move text of one game.'; } },
  pickGame(b) { this.open(b.dataset.id); }, leave() { this.tk++; brain?.stop(); this.g = null; this.draw(); }, copy(b) { copy(this.g.chess.pgn(), b); }, nav(b) { this.step(+b.dataset.d); }, step(d) { const g = this.g; if (!g) return; const n = g.at + d; if (n < 0 || n > g.h.length) return; g.at = n; this.draw(); }, goto(b) { this.g.at = +b.dataset.i; this.draw(); },
  toMine() { location.hash = 'games'; },
  toTheory() { const g = this.g; Open.r = null; Open.view = 'explore'; Open.back = 'home'; Open.trail = g.h.slice(0, g.theory.i + 1).map(uci); Open.pathTo = g.h.slice(0, g.theory.i).map(uci); location.hash = 'openings'; },
  jump(b) { const g = this.g, L = g.h.length; for (let k = 0, i = g.at; k < L; k++, i++) if (g.notes[i % L]?.key === b.dataset.k && g.h[i % L].color === g.color) { g.at = i % L + 1; return this.draw(); } },
  keyNext() { const g = this.g, f = i => g.notes[i] && g.h[i].color === g.color && (GRADE[g.notes[i].key][2] !== 'good' || ['brilliant', 'great'].includes(g.notes[i].key)); let i = g.at; for (let k = 0; k < g.h.length; k++, i++) if (f(i % g.h.length)) { g.at = i % g.h.length + 1; return this.draw(); } }, ask() { askCoach(board.fen, this.g.h[this.g.at - 1]?.san); }
};

// ---------- Today
function drawToday() {
  const s = stage(), gs = gates(s), d = S.p.days[today()] || {}, nd = due().length, w = weak(), n = streak(), steps = [[1600, 'p'], [1700, 'n'], [1800, 'b'], [1900, 'r'], [2000, 'q']], ph = Object.entries(S.p.phases).filter(x => x[1][0] > 20).map(([k, [c, t]]) => [k, t / c]).sort((a, b) => b[1] - a[1]), ot = Object.values(S.games).filter(x => x.rated && !x.done).length;
  const todo = [['#puzzles', 'Solve 10 puzzles', `Mixed or on this stage's themes: ${s.keys.slice(0, 3).map(k => MOTIF[k]).join(', ')}`, `${Math.min(10, d.p || 0)} of 10`], ['#puzzles', 'Repair your own mistakes', nd ? 'Positions you got wrong, back for another try' : 'Fills up as you play coached games and review', `${nd} due`], ['#openings', 'Keep your openings fresh', Object.keys(S.p.rep || {}).length ? 'Review what is due, then learn one new line' : 'Choose an opening and learn it as deep as you like', Open.allDue() ? `${Open.allDue()} due` : d.o ? 'done' : 'to do'], ['#play', 'Play one game', `Coached against ${bot(s.bot).name}, or a test game when you feel ready`, d.g ? 'done' : 'to do'], ['#review', 'Review it', ot ? `${ot} test game${ot > 1 ? 's' : ''} waiting. Unreviewed games do not count towards your stage` : 'Go through each critical moment while you still remember your thoughts', d.r ? 'done' : 'to do']];
  $('today-page').innerHTML = `<div class="hero"><div><h1>${esc(s.name)}</h1><p>${esc(s.why)}</p><div class="row" style="gap:12px 28px"><div><div class="big">${S.p.gameR}</div><span class="soft">training rating${S.p.rated ? '' : ', starting value'}</span></div><div><div class="big">${S.p.puzR}</div><span class="soft">puzzle rating</span></div><div><div class="big">${n}</div><span class="soft">day${n === 1 ? '' : 's'} in a row</span></div></div><div class="row"><a href="#puzzles"><button class="go" tabindex="-1">Start today's session</button></a></div></div>
  <div class="stairs" role="img" aria-label="Path from 1600 to 2000. You are working from ${s.from} to ${s.to}.">${steps.map(([e, p], i) => `<div class="${e === s.from ? 'now' : e < s.from ? 'done' : ''}"><div class="pc w${p}"></div>${Array.from({ length: i + 1 }, (_, k) => `<i>${k ? '' : e}</i>`).join('')}</div>`).join('')}</div></div>
  <div class="cols"><section><h2>Today</h2>${todo.map(([h, a, b, c]) => `<a class="todo" href="${h}"><b>${esc(a)}</b><span>${esc(b)}</span><em>${esc(c)}</em></a>`).join('')}</section>
  <section><h2>To reach ${s.to}</h2>${gs.map(g => `<div class="meter ${g.ok ? 'ok' : ''}"><a href="${g.go}">${esc(g.name)}</a><b>${g.ok ? 'Done' : esc(g.now)}</b><u><i style="width:${Math.max(0, Math.min(1, g.pct)) * 100}%"></i></u></div>`).join('')}<p class="soft">Recommended opponent: ${bot(s.bot).name}, ${bot(s.bot).elo}.</p></section>
  <section><h2>Where you miss things</h2>${w.length ? w.slice(0, 6).map(x => `<div class="meter"><span>${MOTIF[x.k][0].toUpperCase() + MOTIF[x.k].slice(1)}</span><b>${Math.round(x.pct * 100)}% found</b><u><i style="width:${x.pct * 100}%"></i></u></div>`).join('') : '<p class="soft">After about ten puzzles or two coached games, this ranks the tactics you overlook most. Puzzles can then target them.</p>'}${ph.length ? `<p>You lose the most ground in the <b>${ph[0][0]}</b>: ${ph[0][1].toFixed(1)} points of winning chance per move.</p>` : ''}</section>
  <section><h2>Rating over time</h2>${S.p.hist.length > 1 ? `<svg class="graph" id="rg" role="img" aria-label="Puzzle rating by day"></svg><p class="soft" id="rg-t">Puzzle rating by training day</p>` : '<p class="soft">Your graph starts on your second training day.</p>'}<details><summary>Ratings and settings</summary><p>Bot strengths come from Stockfish's own limiter, which is matched to engine rating lists. They are not Lichess, Chess.com or FIDE ratings, so check your progress with real games too.</p><div class="row" style="margin-top:12px"><label for="st">Starting rating</label><input id="st" type="number" min="800" max="2400" step="50" value="${S.p.start}" style="width:110px"><button id="rs">Reset ratings and statistics</button></div><p class="soft" id="rs-t"></p><h3 style="margin-top:16px">Backup</h3><p>Copy your progress and paste it into Notes every week or so. Paste it back here to restore it or to move to another device.</p><textarea id="bk" aria-label="Backup text" placeholder="Paste a backup here to restore it" style="margin-block:10px"></textarea><div class="row"><button id="bk-c">Copy my progress</button><button id="bk-r">Restore from the box</button></div><p class="soft" id="bk-t" role="status"></p></details></section></div>`;
  $('bk-c').onclick = () => { const t = backup(); navigator.clipboard.writeText(t).then(() => { $('bk-t').textContent = 'Copied. Paste it somewhere safe.'; }, () => { $('bk').value = t; $('bk').select(); $('bk-t').textContent = 'Select the text in the box and copy it.'; }); };
  let sureR = false; $('bk-r').onclick = () => { if (!$('bk').value.trim()) { $('bk-t').textContent = 'Paste a backup into the box first.'; return; } if (!sureR) { sureR = true; $('bk-r').textContent = 'Confirm: replace my progress'; return; } try { restore($('bk').value.trim()); drawToday(); $('status').textContent = 'Progress restored'; } catch { sureR = false; $('bk-r').textContent = 'Restore from the box'; $('bk-t').textContent = 'That is not a complete backup. Nothing was changed.'; } };
  let sure = false; $('rs').onclick = () => { const v = +$('st').value; if (!(v >= 800 && v <= 2400)) { $('rs-t').textContent = 'Enter a rating from 800 to 2400.'; return; } if (!sure) { sure = true; $('rs').textContent = `Confirm: restart at ${v}`; $('rs-t').textContent = 'Saved games and mistakes stay. Ratings, statistics and drills are cleared. Your openings stay.'; return; } reset(v); drawToday(); };
  const g = $('rg'); if (g) { const h = S.p.hist.slice(-90), W = g.clientWidth, H = g.clientHeight, lo = Math.min(...h.map(x => x.p)) - 20, hi = Math.max(...h.map(x => x.p)) + 20, X = i => 5 + i / (h.length - 1) * (W - 10), Y = v => H - (v - lo) / (hi - lo) * H; g.innerHTML = `<path d="M${h.map((x, i) => X(i) + ' ' + Y(x.p)).join('L')}" fill="none" stroke="var(--dk)" stroke-width="2"/><circle cx="${X(h.length - 1)}" cy="${Y(h.at(-1).p)}" r="4" fill="var(--dk)"/>`; g.onpointermove = e => { const i = Math.max(0, Math.min(h.length - 1, Math.round((e.clientX - g.getBoundingClientRect().left - 5) / (W - 10) * (h.length - 1)))); $('rg-t').textContent = `${h[i].d}: puzzles ${h[i].p}, games ${h[i].g}`; }; }
}

// ---------- routes
const MODES = { play: Play, games: Mine, arena: Arena, puzzles: Puz, openings: Open, endgames: End, review: Review };
function route() {
  const k = location.hash.slice(1), m = MODES[k]; mode?.hide?.(); mode = m || null; board.badges(); $('today-page').hidden = !!m; $('table').hidden = !m; document.querySelectorAll('#nav a').forEach(a => a.hash === '#' + (m ? k : 'today') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')); $('typed').hidden = k === 'review' || k === 'games'; const on = document.querySelector('#nav [aria-current]'); if (on) $('nav').scrollLeft = on.offsetLeft - 120; scrollTo(0, 0); m ? m.show() : drawToday();
}
addEventListener('hashchange', route); addEventListener('resize', () => { if (mode === Review && Review.g?.ready) Review.graph(); });
const json = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.json(); };
const openReady = json('data/openings.json').then(o => { openings = o; }).catch(() => { });
json('data/puzzles.json').then(rows => { puzzles = rows.map(([id, fen, line, r, keys]) => ({ id, fen, line: line.split(' '), r, keys: keys.split(' ') })); if (mode === Puz && !Puz.p) Puz.show(); }).catch(() => status('The puzzle file could not be loaded'));
route(); connect(fresh => { status(); if (fresh && !mode) drawToday(); });
window.claude?.use?.('sample').then(s => { sample = s; if (mode && mode !== Puz) mode.draw(); }).catch(() => { });
window.trainer = { Mine, Open, Play, Arena, Puz, End, Review, S, board };   // handy in the console and for tests
