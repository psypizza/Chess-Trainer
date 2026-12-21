// Finds what a move does tactically, by geometry checked against the engine's line.
import { Chess } from '../lib/chess.js';
export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
DIRS.q = [...DIRS.b, ...DIRS.r];
const xy = s => [s.charCodeAt(0) - 97, +s[1] - 1];
const sq = (x, y) => x < 0 || x > 7 || y < 0 || y > 7 ? null : String.fromCharCode(97 + x) + (y + 1);
export const other = c => c === 'w' ? 'b' : 'w';
export const uci = m => m.from + m.to + (m.promotion || '');
export const play = (c, u) => { try { return c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { return null; } };
export const pieces = (c, col) => c.board().flat().filter(p => p && (!col || p.color === col));
export function flip(fen) {               // same position, other side to move; null if that would be illegal
  const f = fen.split(' '); f[1] = other(f[1]); f[3] = '-';
  try { const c = new Chess(f.join(' ')); const k = pieces(c, other(f[1])).find(p => p.type === 'k'); return c.isAttacked(k.square, f[1]) ? null : c; } catch { return null; }
}
export function material(c, col) { return pieces(c).reduce((s, p) => s + (p.type === 'k' ? 0 : p.color === col ? VAL[p.type] : -VAL[p.type]), 0); }
// Static exchange: what the side to move nets by capturing on target (never below 0).
export function see(c, target) {
  const caps = c.moves({ verbose: true }).filter(m => m.to === target && m.captured && (!m.promotion || m.promotion === 'q'));
  if (!caps.length) return 0;
  const m = caps.sort((a, b) => VAL[a.piece] - VAL[b.piece])[0];
  c.move(m); const r = VAL[m.captured] + (m.promotion ? 8 : 0) - see(c, target); c.undo();
  return Math.max(0, r);
}
export function hanging(c) {              // enemy pieces the side to move can win outright, best first
  const seen = new Set(), out = [];
  for (const m of c.moves({ verbose: true })) if (m.captured && !seen.has(m.to)) {
    seen.add(m.to); const g = see(c, m.to); if (g > 0) out.push({ square: m.to, type: m.captured, gain: g });
  }
  return out.sort((a, b) => b.gain - a.gain);
}
function ray(c, from, [dx, dy]) {         // occupied squares met along a ray
  let [x, y] = xy(from); const out = [];
  for (; ;) { x += dx; y += dy; const s = sq(x, y); if (!s) return out; const p = c.get(s); if (p) out.push({ ...p, square: s }); }
}
function attacksFrom(c, s) {              // enemy pieces attacked from square s
  const p = c.get(s); return pieces(c, other(p.color)).filter(t => c.attackers(t.square, p.color).includes(s));
}
const at = p => `${NAME[p.type]} on ${p.square}`;
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);

// Motifs created by one move. Returns [{key, text, squares}]; text completes "the move ...".
export function motifs(fen, u, pv = [u]) {
  const c = new Chess(fen), me = c.turn(), op = other(me);
  const before = new Chess(fen), m = play(c, u); if (!m) return [];
  const out = [], add = (key, text, squares = []) => { if (!out.some(o => o.key === key)) out.push({ key, text, squares }); };
  const k = pieces(c, op).find(p => p.type === 'k');
  if (c.isCheckmate()) {
    const rank = op === 'w' ? '1' : '8', giver = c.attackers(k.square, me).map(s => ({ ...c.get(s), square: s }));
    if (giver.some(g => 'rq'.includes(g.type) && g.square[1] === rank) && k.square[1] === rank) add('backRank', 'delivers a back-rank mate', [k.square]);
    else if (giver.length === 1 && giver[0].type === 'n') {
      const [kx, ky] = xy(k.square); let own = true;
      for (const [dx, dy] of DIRS.q) { const s = sq(kx + dx, ky + dy); if (s && c.get(s)?.color !== op) own = false; }
      if (own) add('smothered', 'is a smothered mate: the king is boxed in by its own pieces', [k.square]);
    }
    add('mate', 'is checkmate', [k.square]); return out;
  }
  // what the opponent can now win by capture
  const loose = hanging(c), here = loose.find(h => h.square === m.to), got = m.captured ? VAL[m.captured] : 0;
  const safe = !here;
  const targets = attacksFrom(c, m.to).filter(t => t.type === 'k' || VAL[t.type] > VAL[c.get(m.to).type] || (t.type !== 'p' && !c.attackers(t.square, op).length));
  const pvc = new Chess(fen), pvm = []; for (const x of pv.slice(0, 9)) { const y = play(pvc, x); if (!y) break; pvm.push(y); }
  // Sacrifice: more is offered than was taken.
  const offer = loose.filter(h => h.type !== 'p' && h.gain - got >= (h.type === 'r' || h.type === 'q' ? 1.5 : 2))
    .find(h => h.square === m.to || !c.attackers(m.to, me).includes(h.square) || true);
  if (offer) add('sacrifice', offer.square === m.to
    ? `sacrifices the ${NAME[offer.type]} on ${offer.square}${got ? ` for a ${NAME[m.captured]}` : ''}`
    : `leaves the ${NAME[offer.type]} on ${offer.square} to be taken`, [offer.square]);
  // double and discovered check, discovered attack
  if (c.inCheck()) {
    const ch = c.attackers(k.square, me);
    if (ch.length > 1) add('doubleCheck', 'gives double check, so the king must move', [...ch, k.square]);
    else if (ch[0] !== m.to && !m.isCastle?.()) add('discoveredAttack', `uncovers a check from the ${NAME[c.get(ch[0]).type]} on ${ch[0]}`, [ch[0], k.square]);
  }
  for (const p of pieces(c, me)) if ('brq'.includes(p.type) && p.square !== m.to) for (const d of DIRS[p.type]) {
    const t = ray(c, p.square, d)[0]; if (!t || t.color !== op || t.type === 'p' || t.type === 'k') continue;
    const was = before.get(p.square); if (!was || before.attackers(t.square, me).includes(p.square)) continue;
    if (VAL[t.type] > VAL[p.type] || !c.attackers(t.square, op).length) add('discoveredAttack', `uncovers the ${NAME[p.type]} on ${p.square} against the ${at(t)}`, [p.square, t.square]);
  }
  if (targets.length > 1 && (safe || pvm[2]?.captured)) add('fork', `forks the ${list(targets.map(at))}`, targets.map(t => t.square));
  // pins and skewers from the moved piece
  const mp = c.get(m.to);
  if ('brq'.includes(mp.type) && (safe || offer?.square !== m.to)) for (const d of DIRS[mp.type]) {
    const [a, b] = ray(c, m.to, d); if (!a || !b || a.color !== op || b.color !== op) continue;
    if (a.type !== 'k' && a.type !== 'p' && (b.type === 'k' || (VAL[b.type] > VAL[a.type] && VAL[b.type] > VAL[mp.type])))
      add('pin', `pins the ${at(a)} to the ${NAME[b.type]}`, [a.square, b.square]);
    else if ((a.type === 'k' || VAL[a.type] > VAL[b.type]) && VAL[a.type] > VAL[mp.type] && VAL[b.type] >= 3 && (VAL[b.type] > VAL[mp.type] || !c.attackers(b.square, op).filter(s => s !== a.square).length))
      add('skewer', `skewers the ${at(a)} with the ${NAME[b.type]} behind it on ${b.square}`, [a.square, b.square]);
  }
  // removing a guard / deflection / decoy, confirmed by the follow-up in the engine's line
  const [m1, r1, m2, , m3] = pvm;
  if (m2 && r1) {
    if (m1.captured && m1.captured !== 'p' && m2.captured && m2.to !== m1.to && before.attackers(m2.to, op).includes(m1.to))
      add('removeDefender', `removes a defender: that ${NAME[m1.captured]} was guarding ${m2.to}`, [m1.to, m2.to]);
    if (offer && offer.square === m.to && r1.to === m.to) {
      const c2 = new Chess(fen); play(c2, u); const guarded = c2.attackers(m2.to, op).includes(r1.from);
      if (r1.piece === 'k' && (m2.san.includes('+') || m2.san.includes('#'))) add('attraction', `drags the king to ${m.to}, where ${m2.san} follows`, [m.to, m2.to]);
      else if (guarded && (m2.captured || /[+#]/.test(m2.san))) add('deflection', `deflects the ${NAME[r1.piece]} from guarding ${m2.to}`, [r1.from, m2.to]);
      else if (r1.piece !== 'k' && m2.captured && m2.to !== m.to || m2.san.includes('#')) add('clearance', `opens the way for ${m2.san}`, [m2.to]);
    }
  }
  // trapped piece: attacked, and every escape loses material
  if (!c.inCheck()) for (const t of attacksFrom(c, m.to)) if ('nbrq'.includes(t.type)) {
    const fc = flip(c.fen()); if (!fc || see(fc, t.square) < 2) continue;
    const esc = c.moves({ verbose: true, square: t.square }); let out2 = false;
    for (const e of esc) { c.move(e); const lose = see(c, e.to) - (e.captured ? VAL[e.captured] : 0); c.undo(); if (lose < 2) { out2 = true; break; } }
    if (!out2) add('trapped', `traps the ${at(t)}: it has no safe square`, [t.square]);
  }
  if (m.promotion) add('promotion', `promotes to a ${NAME[m.promotion]}`, [m.to]);
  if (m.captured) { const g = see(before, m.to); if (g >= 1 && (before.attackers(m.to, op).length === 0) && m.captured !== 'p') add('hangingPiece', `takes an undefended ${NAME[m.captured]}`, [m.to]); }
  return out;
}

export const MOTIF = {
  mate: 'checkmate', backRank: 'back-rank mate', smothered: 'smothered mate', sacrifice: 'sacrifice', doubleCheck: 'double check', discoveredAttack: 'discovered attack',
  fork: 'fork', pin: 'pin', skewer: 'skewer', removeDefender: 'removing the defender', attraction: 'decoy', deflection: 'deflection', clearance: 'clearance', trapped: 'trapped piece',
  promotion: 'promotion', hangingPiece: 'loose piece', quietMove: 'quiet move', defensiveMove: 'defence', intermezzo: 'in-between move', endgame: 'endgame', attack: 'king attack', zugzwang: 'zugzwang'
};

// Follow a line: material won by the side that starts it, once captures settle.
export function lineGain(fen, pv, max = 10) {
  const c = new Chess(fen), me = c.turn(), start = material(c, me), sans = []; let gain = 0;
  for (let i = 0; i < Math.min(max, pv.length); i++) {
    const m = play(c, pv[i]); if (!m) break; sans.push(m);
    const quiet = !pv[i + 1] || (() => { const d = new Chess(c.fen()); const n = play(d, pv[i + 1]); return !n || !n.captured && !n.promotion; })();
    if (quiet) gain = material(c, me) - start;
  }
  return { gain, moves: sans };
}
// "12. Nf5 Qd7 13. Nxg7"
export function lineText(fen, pv, max = 6) {
  const c = new Chess(fen); let s = '', n = +fen.split(' ')[5];
  for (let i = 0; i < Math.min(max, pv.length); i++) {
    const w = c.turn() === 'w', m = play(c, pv[i]); if (!m) break;
    s += (w ? `${n}. ` : i ? '' : `${n}... `) + m.san + ' '; if (!w) n++;
  }
  return s.trim();
}
