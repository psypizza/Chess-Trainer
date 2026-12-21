// The path from 1600 to 2000: stages, their exit tests, and endgame drills.
import { S } from './store.js';
export const STAGES = [
  { from: 1600, to: 1700, pc: 'n', name: 'Stop losing material', why: 'Many games at 1600 turn on a one or two move oversight. Before every move, check what your opponent attacks and what your move leaves behind.', keys: ['fork', 'pin', 'hangingPiece', 'skewer', 'backRank', 'mate'], bot: 'ines', blunders: 1.5, drills: ['opp', 'square', 'lucena'] },
  { from: 1700, to: 1800, pc: 'b', name: 'See one move further', why: 'Combinations now need a preparatory move: chase off a defender, open a line, then strike.', keys: ['discoveredAttack', 'removeDefender', 'deflection', 'trapped', 'doubleCheck'], bot: 'viktor', blunders: 1.2, drills: ['philidor', 'break', 'queenpawn'] },
  { from: 1800, to: 1900, pc: 'r', name: 'Convert and defend', why: 'You will reach better positions often. Points now come from winning them, and from holding the worse ones.', keys: ['attraction', 'sacrifice', 'defensiveMove', 'clearance', 'endgame'], bot: 'otto', blunders: 1, drills: ['reti', 'wrongb', 'outside'] },
  { from: 1900, to: 2000, pc: 'q', name: 'Find the critical moment', why: 'Know when a position needs ten minutes of thought, and find the quiet move that others overlook.', keys: ['quietMove', 'intermezzo', 'sacrifice', 'zugzwang', 'promotion'], bot: 'sana', blunders: .8, drills: ['shortside', 'rookpawn', 'triangle'] }
];
export const DRILLS = [
  { id: 'opp', name: 'King and pawn: take the opposition', fen: '4k3/8/8/4K3/4P3/8/8/8 w - - 0 1', goal: 'win', tip: 'Lead with the king, not the pawn. Step in front so the kings face each other with one square between them and Black to move.' },
  { id: 'square', name: 'Blocked pawns: keep the opposition', fen: '8/8/3k4/3p4/3P4/3K4/8/8 w - - 0 1', goal: 'draw', tip: 'You cannot win this, but you can lose it. When their king comes round to attack your pawn, answer so that you keep the opposition once it falls.' },
  { id: 'lucena', name: 'Lucena: build the bridge', fen: '3K4/3P1k2/8/8/8/8/2r5/4R3 w - - 0 1', goal: 'win', tip: 'Bring your rook to the fourth rank. When the king steps out and the checks start, the rook blocks them.' },
  { id: 'philidor', name: 'Philidor: hold the sixth rank', fen: '4k3/R7/1r6/3KP3/8/8/8/8 b - - 0 1', goal: 'draw', tip: 'Keep your rook on the sixth rank until the pawn steps there. Then drop to the far end and check from behind.' },
  { id: 'break', name: 'Pawn breakthrough', fen: '8/ppp5/8/PPP5/6k1/8/8/6K1 w - - 0 1', goal: 'win', tip: 'Count tempi. You can give up two pawns if the third one queens.' },
  { id: 'queenpawn', name: 'Queen against a pawn on the seventh', fen: '8/8/8/8/8/1Q6/3pk3/K7 w - - 0 1', goal: 'win', tip: 'Check and pin until the king has to stand in front of its own pawn. Each time it does, bring your king one step closer.' },
  { id: 'reti', name: 'Réti: chase two goals at once', fen: '7K/8/k1P5/7p/8/8/8/8 w - - 0 1', goal: 'draw', tip: 'The king cannot catch the pawn by running straight at it. Walk the diagonal, where each step also helps your own pawn.' },
  { id: 'wrongb', name: 'Wrong-coloured bishop', fen: '8/8/8/8/5k2/6bp/8/5K2 w - - 0 1', goal: 'draw', tip: 'The bishop does not control the corner where the pawn queens. Get your king there and do not leave.' },
  { id: 'outside', name: 'Outside passed pawn', fen: '8/5pk1/6p1/P6p/7P/5KP1/5P2/8 w - - 0 1', goal: 'win', tip: 'The far pawn is a decoy. It drags their king across the board while yours eats the other pawns.' },
  { id: 'shortside', name: 'Rook ending: hold from the side', fen: '6k1/8/8/4PK2/8/8/7R/r7 b - - 0 1', goal: 'draw', tip: 'Keep your king on the short side of the pawn, so your rook has room to check from the long side.' },
  { id: 'rookpawn', name: 'Rook and pawn against rook, cut off', fen: '8/1k6/8/3KP3/8/8/2R5/7r w - - 0 1', goal: 'win', tip: 'Their king is cut off. Advance the pawn with your king beside it and head for the Lucena position.' },
  { id: 'triangle', name: 'Triangulate to lose a move', fen: '2k5/8/p1P5/P2K4/8/8/8/8 w - - 0 1', goal: 'win', tip: 'You need this position with the other side to move. Your king has more spare squares than theirs, so take three steps where they can only take two.' }
];
export function stage() { return STAGES.find(s => !gates(s).every(g => g.ok)) || STAGES.at(-1); }
export function gates(s) {
  const rg = S.p.recent.slice(-6), strong = S.p.recent.filter(g => g.elo >= s.to).slice(-6), pts = strong.reduce((n, g) => n + g.score, 0), bl = rg.length ? rg.reduce((n, g) => n + g.blunders, 0) / rg.length : null, dr = s.drills.filter(d => S.p.drills[d]).length;
  return [
    { name: `Puzzle rating ${s.to}, over at least 50 puzzles`, now: `${S.p.puzR} after ${S.p.solved}`, pct: Math.min((S.p.puzR - s.from) / 100, S.p.solved / 50), ok: S.p.puzR >= s.to && S.p.solved >= 50, go: '#puzzles' },
    { name: `Score 3 points from 6 test games against ${s.to}+`, now: strong.length ? `${pts} from ${strong.length}` : 'none yet', pct: pts / 3, ok: strong.length >= 6 && pts >= 3, go: '#play' },
    { name: `At most ${s.blunders} blunders per test game`, now: bl === null ? 'none yet' : `${bl.toFixed(1)} in the last ${rg.length}`, pct: rg.length ? Math.min(1, rg.length / 6) * Math.min(1, s.blunders / Math.max(.01, bl)) : 0, ok: rg.length >= 6 && bl <= s.blunders, go: '#review' },
    { name: 'Endgame drills', now: `${dr} of 3`, pct: dr / 3, ok: dr === 3, go: '#endgames' }
  ];
}
