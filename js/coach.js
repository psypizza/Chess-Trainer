// Turns engine lines + motifs into explanations at three depths.
import { Chess } from '../lib/chess.js';
import { cpOf, winPct, evalText } from './engine.js';
import { VAL, NAME, MOTIF, motifs, lineGain, lineText, play, uci, other, pieces, hanging, flip, see } from './tactics.js';

export const GRADE = {
  brilliant: ['Brilliant', '!!', 'good'], great: ['Great', '!', 'good'], best: ['Best', '', 'good'], excellent: ['Excellent', '', 'good'], good: ['Good', '', 'good'], book: ['Book', '', 'good'],
  inaccuracy: ['Inaccuracy', '?!', 'warn'], miss: ['Missed chance', '?!', 'warn'], mistake: ['Mistake', '?', 'bad'], blunder: ['Blunder', '??', 'bad']
};
const pts = g => g >= 9 ? 'a queen' : g >= 5 ? 'a rook' : g >= 3 ? 'a piece' : g >= 2 ? 'the exchange or two pawns' : 'a pawn';
const sanOf = (fen, u) => { const m = play(new Chess(fen), u); return m ? m.san : u; };

// Is this a moment to stop and calculate? Returns null or {best, san, keys, motifs, gain, mate, sac, kind}
export function tacticalMoment(a, last) {
  const l = a?.lines; if (!l?.length) return null;
  const c = new Chess(a.fen); if (c.moves().length < 2) return null;
  const b = l[0], cp = cpOf(b), w = winPct(cp), second = l[1] ? winPct(cpOf(l[1])) : 0, gap = w - second;
  const best = b.pv[0], ms = motifs(a.fen, best, b.pv), { gain, moves } = lineGain(a.fen, b.pv), first = moves[0]; if (!first) return null;
  const recapture = last && last.captured && last.to === first.to && first.captured;
  const mate = b.mate > 0 ? b.mate : 0, sac = ms.find(m => m.key === 'sacrifice');
  // motifs may arrive a move later in the line
  const c2 = new Chess(a.fen), later = [];
  for (let i = 0; i < Math.min(5, moves.length); i++) { if (i && i % 2 === 0) later.push(...motifs(c2.fen(), b.pv[i], b.pv.slice(i))); if (!play(c2, b.pv[i])) break; }
  const all = [...ms]; for (const x of later) if (!all.some(y => y.key === x.key) && x.key !== 'sacrifice') all.push(x);
  const pack = kind => ({ kind, best, san: first.san, pv: b.pv, motifs: all, keys: all.map(m => m.key), gain, mate, sac, cp, gap });
  if (mate && mate <= 6 && (gap > 1 || mate <= 3)) return pack('mate');
  if (cp < -120 && gap < 15) return null;
  if (recapture && !sac) return null;
  if (sac && gap >= 4 && cp > -60) return pack('sacrifice');
  if (gap >= 9 && gain >= 1.5 && w >= 45) return pack('win');
  if (gap >= 18 && w >= 40) return pack(gain >= 1 || all.length ? 'win' : 'only');
  return null;
}
// What is the opponent threatening? t = analysis of the same position with the turn passed.
export function threatOf(a, t) {
  if (!t?.lines?.length || !a?.lines?.length) return null;
  const mine = cpOf(a.lines[0]), theirs = cpOf(t.lines[0]), b = t.lines[0];
  const { gain, moves } = lineGain(t.fen, b.pv); if (!moves[0]) return null;
  if (!(b.mate > 0 && b.mate <= 5) && (gain < 2 || theirs + mine < 170)) return null;
  const ms = motifs(t.fen, b.pv[0], b.pv);
  return { san: moves[0].san, move: b.pv[0], mate: b.mate > 0 ? b.mate : 0, gain, text: ms[0]?.text, keys: ms.map(m => m.key) };
}
export function alertText(t, mode) {      // mode: nudge | motif | full
  if (!t) return '';
  const what = t.kind === 'mate' ? 'There is a forced mate here' : t.kind === 'sacrifice' ? 'There is a sound sacrifice here' : t.kind === 'only' ? 'Only one move keeps your position together' : 'There is a tactic here';
  if (mode === 'nudge') return (t.kind === 'only' ? what : 'Stop and calculate. Something concrete is available') + '. Look at every check, capture and threat before you move.';
  const names = [...new Set(t.keys)].filter(k => k !== 'mate' || t.kind !== 'mate').slice(0, 3).map(k => MOTIF[k]);
  if (mode === 'motif') return `${what}${t.kind === 'mate' ? `, in ${t.mate}` : ''}.${names.length ? ` Idea: ${names.join(', ')}.` : ''}`;
  const m = t.motifs[0];
  return `${what}: ${t.san}${t.kind === 'mate' ? `, mating in ${t.mate}` : ''}.${m ? ` It ${m.text}.` : ''}${t.gain >= 1.5 && t.kind !== 'mate' ? ` The line wins ${pts(t.gain)}.` : ''}`;
}

export function grade(a, move, after, inBook, prev) {
  // a: analysis before (mover's view), after: analysis after (opponent's view)
  const bestCp = cpOf(a.lines[0]), u = uci(move), own = a.lines.find(l => l.pv[0] === u);
  let cp = after?.lines?.length ? -cpOf(after.lines[0]) : own ? cpOf(own) : bestCp;
  const c = new Chess(move.after); if (c.isCheckmate()) cp = 10000; else if (c.isDraw() || c.isStalemate()) cp = 0;
  if (u === a.lines[0].pv[0]) cp = Math.max(cp, bestCp);
  const drop = Math.max(0, winPct(bestCp) - winPct(cp)), t = tacticalMoment(a, prev);
  let g;
  if (u === a.lines[0].pv[0] || drop < 1) {
    const gap = a.lines[1] ? winPct(bestCp) - winPct(cpOf(a.lines[1])) : 0;
    const sac = motifs(a.fen, u, [u, ...(after?.lines?.[0]?.pv || [])]).some(m => m.key === 'sacrifice');
    g = sac && gap > 3 && cp > -50 ? 'brilliant' : gap >= 18 && t ? 'great' : 'best';
  } else if (drop < 2.5) g = 'excellent'; else if (drop < 5) g = 'good';
  else if (drop < 10) g = 'inaccuracy'; else if (drop < 15) g = 'mistake'; else g = 'blunder';
  if (t && u !== t.best && drop >= 5 && winPct(cp) >= 48) g = 'miss';
  if (inBook && drop < 7) g = 'book';
  return { key: g, drop, cp, bestCp, moment: t };
}

// Positional reasons for a quiet move, most important first. Each completes "It ..."
export function ideas(fen, u) {
  const b = new Chess(fen), c = new Chess(fen), m = play(c, u); if (!m) return [];
  const me = m.color, op = other(me), out = [], end = pieces(c).filter(p => 'nbrq'.includes(p.type)).length <= 5, rel = s => me === 'w' ? +s[1] : 9 - s[1];
  if (m.isKingsideCastle() || m.isQueensideCastle()) out.push('gets the king to safety and brings a rook towards the centre');
  const opb = flip(fen), dang = opb ? hanging(opb) : [];
  if (dang[0]?.square === m.from && dang[0].gain >= 1) out.push(`moves the ${NAME[m.piece]} out of danger on ${m.from}`);
  else { const saved = dang.find(h => h.gain >= 2 && h.square !== m.from && see(c, h.square) < 1); if (saved) out.push(`protects the ${NAME[saved.type]} on ${saved.square}`); }
  const f1 = flip(c.fen());
  if (f1) {
    const mates = f1.moves().filter(s => s.endsWith('#')); if (mates.length) out.push(`threatens ${mates[0]}`);
    const now = hanging(f1), was = new Map(hanging(b).map(h => [h.square, h.gain])), t = now.find(h => h.gain >= 1 && h.gain > (was.get(h.square) || 0) && h.square !== m.to);
    if (t && !mates.length) out.push(`threatens to win the ${NAME[t.type]} on ${t.square}`);
  } else if (c.inCheck()) out.push('gives check and forces a reply');
  if (m.captured) out.push(VAL[m.captured] === VAL[m.piece] ? `trades ${NAME[m.piece]}s` : see(b, m.to) >= VAL[m.captured] ? `wins a ${NAME[m.captured]}` : `captures the ${NAME[m.captured]} on ${m.to}`);
  if ('nb'.includes(m.piece) && rel(m.from) === 1 && rel(m.to) > 1) out.push(`develops the ${NAME[m.piece]}`);
  const file = [...'12345678'].map(r => c.get(m.to[0] + r)).filter(p => p?.type === 'p');
  if (m.piece === 'r' && m.from[0] !== m.to[0]) { if (!file.length) out.push(`takes the open ${m.to[0]}-file`); else if (!file.some(p => p.color === me)) out.push(`uses the half-open ${m.to[0]}-file`); }
  if (m.piece === 'r' && rel(m.to) === 7) out.push('puts a rook on the seventh rank, where it attacks pawns and hems in the king');
  if (m.piece === 'p') {
    if (!m.captured && ['d4', 'e4', 'd5', 'e5'].includes(m.to)) out.push('stakes a claim in the centre');
    const x = m.to.charCodeAt(0), ahead = pieces(c, op).filter(p => p.type === 'p' && Math.abs(p.square.charCodeAt(0) - x) < 2 && rel(p.square) > rel(m.to));
    if (!ahead.length) out.push(rel(m.to) >= 6 ? `pushes the passed pawn to within ${8 - rel(m.to)} of queening` : 'advances a passed pawn');
    else if (!m.captured && c.attackers(m.to, op).some(s => c.get(s).type === 'p')) out.push('challenges the pawn chain and asks for a decision');
  }
  if (m.piece === 'n' && rel(m.to) >= 5) {
    const x = m.to.charCodeAt(0), kick = pieces(c, op).some(p => p.type === 'p' && Math.abs(p.square.charCodeAt(0) - x) === 1 && rel(p.square) > rel(m.to));
    if (!kick && c.attackers(m.to, me).some(s => c.get(s).type === 'p')) out.push(`plants the knight on ${m.to}, an outpost no pawn can challenge`);
  }
  if (m.piece === 'k' && end && !m.captured) out.push('activates the king, a fighting piece in the endgame');
  if (!out.length) {
    const mob = (g, s) => g.moves({ square: s }).length, f0 = mob(b, m.from), f = flip(c.fen()), n = f ? mob(f, m.to) : 0;
    if ('nbrq'.includes(m.piece) && n > f0 + 1) out.push(`improves the ${NAME[m.piece]}: it now has ${n} moves instead of ${f0}`);
    else if (m.piece === 'p' && rel(m.to) === 3 && 'ah'.includes(m.to[0])) out.push('takes a square away from enemy pieces and gives the king air');
    else out.push(m.piece === 'p' ? (rel(m.to) <= 3 ? 'supports the pawns in front of it and opens a line for the pieces behind' : 'gains space') : `repositions the ${NAME[m.piece]}`);
  }
  return out;
}
function plan(fen) {                       // one standing feature worth knowing
  const c = new Chess(fen), me = c.turn(), mine = pieces(c, me), opp = pieces(c, other(me)), rel = s => me === 'w' ? +s[1] : 9 - s[1];
  const lazy = mine.filter(p => 'nb'.includes(p.type) && rel(p.square) === 1);
  if (+fen.split(' ')[5] <= 14 && lazy.length >= 2) return `Finish developing: the ${lazy.map(p => NAME[p.type] + ' on ' + p.square).slice(0, 2).join(' and the ')} are still at home.`;
  const pf = opp.filter(p => p.type === 'p'), iso = pf.find(p => !pf.some(q => Math.abs(q.square.charCodeAt(0) - p.square.charCodeAt(0)) === 1));
  const files = [...'abcdefgh'].filter(f => !pieces(c).some(p => p.type === 'p' && p.square[0] === f)), r = mine.filter(p => p.type === 'r');
  if (files.length && r.length && !r.some(p => files.includes(p.square[0]))) return `The ${files[0]}-file is open. A rook belongs there.`;
  if (iso) return `The pawn on ${iso.square} is isolated. Pieces must guard it, so pile up on it.`;
  if (mine.filter(p => p.type === 'b').length === 2 && opp.filter(p => p.type === 'b').length < 2) return 'You have the bishop pair. Open the position when you can.';
  const worst = mine.filter(p => 'nbr'.includes(p.type)).map(p => [p, c.moves({ square: p.square }).length]).sort((a, b) => a[1] - b[1])[0];
  return worst && !c.inCheck() ? `Your least active piece is the ${NAME[worst[0].type]} on ${worst[0].square}. Look for a better square for it.` : '';
}
// Explains one played move. who: 'you' | 'bot'. depth: 1 short, 2 standard, 3 deep.
export function explain({ a, move, after, prev, depth = 2, who = 'you', inBook, opening }) {
  const g = grade(a, move, after, inBook, prev), u = uci(move), best = a.lines[0], paras = [], bad = ['inaccuracy', 'mistake', 'blunder', 'miss'].includes(g.key);
  const rep = after?.lines?.[0], full = u === best.pv[0] ? best.pv : [u, ...(rep?.pv || [])];
  const re = prev?.captured && prev.to === move.to && move.captured, mated = new Chess(move.after).isCheckmate();
  const ms = motifs(a.fen, u, full).filter(m => !re || m.key !== 'hangingPiece'), id = re ? [`recaptures the ${NAME[move.captured]}`, ...ideas(a.fen, u).filter(x => !/^(wins|captures|trades|moves)/.test(x))] : ideas(a.fen, u), good = !bad;
  const sound = ms.filter(m => good || !['sacrifice'].includes(m.key)), I = { bot: 'I', you: 'you', arena: move.color === 'w' ? 'White' : 'Black' }[who];
  // 1. what it does
  const main = sound.length ? sound.map(m => m.text) : id;
  let head = `${move.san} ${main[0]}.`;
  if (depth > 1 && good) { const extra = (sound.length ? [...main.slice(1).filter(x => x !== 'is checkmate'), ...id.filter(x => !x.startsWith('gives check') && !x.startsWith('captures') && !(x.startsWith('wins') && sound.some(m => m.key === 'hangingPiece')))] : id.slice(1)).filter(x => !main[0].includes(x)).slice(0, depth === 3 ? 2 : 1); if (extra.length) head += ` It also ${extra.join(', and ')}.`; }
  if (inBook && opening) head += ` This is the ${opening}.`;
  paras.push(head);
  // 2. why it is good, or what it costs
  if (mated) { /* nothing to add */ }
  else if (g.key === 'brilliant') { const f = lineGain(a.fen, full); paras.push(`The sacrifice is sound${best.mate > 0 ? ` and forces mate in ${best.mate}` : f.gain > 0 ? `: ${I} ${who === 'arena' ? 'comes' : 'come'} out ahead by ${pts(f.gain)}` : ', because the attack is worth more than the material'}. Main line: ${lineText(a.fen, full, 7)}.`); }
  else if (g.key === 'great') paras.push(`It is the only good move. The next best, ${a.lines[1] ? sanOf(a.fen, a.lines[1].pv[0]) : ''}, is clearly worse.`);
  else if (bad) {
    if (rep && g.key !== 'miss' || rep && lineGain(move.after, rep.pv).gain - (move.captured ? VAL[move.captured] : 0) >= 2) {
      const back = move.captured && rep.pv[0].slice(2, 4) === move.to, rm = motifs(move.after, rep.pv[0], rep.pv).filter(m => !back || m.key !== 'hangingPiece'), lg = lineGain(move.after, rep.pv), rs = sanOf(move.after, rep.pv[0]);
      lg.gain -= move.captured ? VAL[move.captured] : 0;
      paras.push(`${back ? 'The trouble starts with the recapture' : 'The problem is'} ${rs}${rm[0] ? `, which ${rm[0].text}` : ''}.` + (rep.mate > 0 ? ` It leads to mate in ${rep.mate}.` : lg.gain >= 1 ? ` It costs about ${pts(lg.gain)}.` : g.cp > 60 ? ' It gives back part of the advantage.' : ' It hands over the initiative.') + (depth > 1 ? ` Line: ${lineText(move.after, rep.pv, depth === 3 ? 8 : 4)}.` : ''));
    }
    const t = g.moment, bm = motifs(a.fen, best.pv[0], best.pv), bi = ideas(a.fen, best.pv[0]), bs = sanOf(a.fen, best.pv[0]);
    const prize = t && (t.kind === 'sacrifice' ? 'brilliant' : t.gap >= 18 ? 'great' : '');
    paras.push(`${prize ? `${I[0].toUpperCase() + I.slice(1)} missed a ${prize} move,` : t ? 'The chance was' : 'Better was'} ${bs}: it ${(bm[0] || {}).text || bi[0]}.` + (best.mate > 0 ? ` That mates in ${best.mate}.` : t && t.gain >= 1.5 ? ` It wins ${pts(t.gain)}.` : '') + (depth > 1 ? ` Line: ${lineText(a.fen, best.pv, depth === 3 ? 8 : 4)}.` : ''));
  } else if (depth === 3 && u !== best.pv[0] && g.key !== 'book') paras.push(`The engine slightly prefers ${sanOf(a.fen, best.pv[0])}, which ${ideas(a.fen, best.pv[0])[0]}.`);
  // 3. deeper context
  if (depth === 3) {
    if (good && a.lines[1] && g.key !== 'great') paras.push(`Candidates: ${a.lines.slice(0, 3).map(l => `${sanOf(a.fen, l.pv[0])} (${evalText(cpOf(l) * (move.color === 'w' ? 1 : -1))})`).join(', ')}.`);
    if (who === 'bot' && !new Chess(move.after).isGameOver()) { const p = plan(move.after); if (p) paras.push('For your reply: ' + p[0].toLowerCase() + p.slice(1)); }
  }
  return { ...g, paras, motifs: sound, san: move.san, best: best.pv[0], bestSan: sanOf(a.fen, best.pv[0]) };
}
