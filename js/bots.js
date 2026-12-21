// Opponents. Strength is Stockfish's own UCI_Elo limiter; style only chooses between moves of about equal value.
import { Chess } from '../lib/chess.js';
import { cpOf } from './engine.js';
import { motifs, play, uci, pieces } from './tactics.js';
export const BOTS = [
  { id: 'pip', name: 'Pip', elo: 1400, style: 'solid', depth: 1, color: '#2f7d8c', about: 'Guards everything and waits for you to leave a piece loose.', teach: 'Short notes on threats and loose pieces', w: ['d4 d5 Bf4 Nf6 e3', 'd4 Nf6 Bf4 e6 e3'], b: ['e4 e5 Nf3 Nc6 Bc4 Be7', 'd4 d5 c4 e6', 'e4 e5 Nf3 d6'] },
  { id: 'bruno', name: 'Bruno', elo: 1550, style: 'attack', depth: 2, color: '#b8432f', about: 'Throws pieces at your king, sound or not. Good defensive practice.', teach: 'Attacking ideas, checks and king safety', w: ['e4 e5 f4 exf4 Nf3', 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4', 'e4 c5 d4 cxd4 c3'], b: ['e4 e5 Nf3 Nc6 Bb5 f5', 'd4 f5', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5'] },
  { id: 'ines', name: 'Ines', elo: 1700, style: 'positional', depth: 3, color: '#4b5aa8', about: 'Takes space, good squares and open files. Punishes aimless moves.', teach: 'Plans, candidate moves and weak squares', w: ['c4 e5 Nc3 Nf6 g3', 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5', 'd4 Nf6 c4 e6 g3 d5 Bg2'], b: ['e4 c6 d4 d5', 'd4 Nf6 c4 e6 Nf3 b6', 'e4 e6 d4 d5'] },
  { id: 'viktor', name: 'Viktor', elo: 1800, style: 'attack', depth: 2, color: '#8a2f5c', about: 'A gambit player with real calculation behind the sacrifices.', teach: 'When a sacrifice works, and when it does not', w: ['e4 e5 d4 exd4 c3', 'e4 e5 Nf3 Nc6 d4 exd4 Bc4', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5'], b: ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6', 'd4 Nf6 c4 c5 d5 b5', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6'] },
  { id: 'otto', name: 'Otto', elo: 1900, style: 'trade', depth: 3, color: '#6b5a2e', about: 'Swaps pieces and squeezes endgames. Shows whether your technique holds.', teach: 'Trades, pawn structure and endgame technique', w: ['e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O', 'd4 d5 c4 c6 cxd5 cxd5 Nc3', 'e4 c6 d4 d5 exd5 cxd5'], b: ['e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4', 'd4 d5 c4 c6 Nf3 Nf6', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5'] },
  { id: 'sana', name: 'Sana', elo: 2000, style: 'attack', depth: 3, color: '#0f6e5c', about: 'Your target. Sharp openings, few free gifts.', teach: 'Full lines, alternatives and the critical moment', w: ['e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3'], b: ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O'] },
  { id: 'magda', name: 'Magda', elo: 2200, style: 'positional', depth: 3, color: '#5b3b82', about: 'Above your target. Expect to lose, then study why.', teach: 'Full lines and long-term plans', w: ['Nf3 d5 g3 Nf6 Bg2', 'd4 Nf6 c4 e6 Nc3 Bb4 e3'], b: ['e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7', 'd4 Nf6 c4 e6 Nc3 Bb4'] },
  { id: 'fish', name: 'Stockfish', elo: 0, style: 'none', depth: 3, color: '#30343a', about: 'The engine with no limit. For arena games and for testing won positions.', teach: 'Best play, explained', w: [], b: [] }
];
export const bot = id => BOTS.find(b => b.id === id) || BOTS[2];
export const strength = b => b.elo || 3190;

function book(b, history, color) {
  const opts = (color === 'w' ? b.w : b.b).map(l => l.split(' ')).filter(l => l.length > history.length && history.every((s, i) => l[i] === s));
  return opts.length ? opts[Math.floor(Math.random() * opts.length)][history.length] : null;
}
function taste(style, fen, u, pv) {        // centipawns of preference
  const c = new Chess(fen), foe = c.turn() === 'w' ? 'b' : 'w', k = pieces(c, foe).find(p => p.type === 'k').square, m = play(c, u); if (!m) return 0;
  const near = Math.max(Math.abs(m.to.charCodeAt(0) - k.charCodeAt(0)), Math.abs(m.to[1] - k[1])) <= 2, ms = motifs(fen, u, pv).map(x => x.key), castle = m.san.startsWith('O-O');
  if (style === 'attack') return (m.san.includes('+') ? 15 : 0) + (near ? 15 : 0) + (ms.includes('sacrifice') ? 30 : 0) + (m.captured === 'q' && m.piece === 'q' ? -25 : 0);
  if (style === 'solid') return (castle ? 25 : 0) + (ms.includes('sacrifice') ? -40 : 0) + (m.captured && m.captured === m.piece ? 8 : 0);
  if (style === 'trade') return (m.captured && m.captured === m.piece ? 25 : 0) + (ms.includes('sacrifice') ? -25 : 0);
  if (style === 'positional') return ('nbr'.includes(m.piece) && !m.captured ? 8 : 0) + (castle ? 15 : 0) + (['d4', 'e4', 'd5', 'e5'].includes(m.to) ? 10 : 0);
  return 0;
}
// a: full-strength analysis of the position (may be missing); engine: the worker used for limited play.
export async function pickMove(engine, b, chess, a, elo) {
  const fen = chess.fen(), h = chess.history(), col = chess.turn(), start = chess.getHeaders?.().FEN;
  if (!start) { const s = book(b, h, col); if (s && chess.moves().includes(s)) return { u: uci(new Chess(fen).move(s)), book: true }; }
  const limit = elo || b.elo, r = await engine.go(fen, limit ? { elo: limit, nodes: 150000 } : { nodes: 600000 });
  if (r.stopped || !r.best || r.best === '(none)') return null;
  const base = a?.lines?.find(l => l.pv[0] === r.best);
  if (!limit || !base || Math.abs(cpOf(base)) > 600) return { u: r.best };
  const near = a.lines.filter(l => Math.abs(cpOf(l) - cpOf(base)) <= 30).map(l => [l.pv[0], taste(b.style, fen, l.pv[0], l.pv) + (cpOf(l) < cpOf(base) ? cpOf(l) - cpOf(base) : 0) + (l === base ? 6 : 0)]);
  return { u: near.sort((x, y) => y[1] - x[1])[0][0] };
}
