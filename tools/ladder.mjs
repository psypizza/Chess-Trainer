// Quick strength check: node tools/ladder.mjs botA botB seconds
import { nodeEngine } from './node-engine.mjs'; import { Chess } from '../lib/chess.js'; import { bot, pickMove } from '../js/bots.js'; import { play } from '../js/tactics.js';
const [A, B, secs] = process.argv.slice(2), e = nodeEngine(), end = Date.now() + secs * 1000; let s = 0, n = 0;
while (Date.now() < end) {
  const c = new Chess(), white = n % 2 ? B : A; let ply = 0, res = .5;
  while (!c.isGameOver() && ply++ < 160) { const me = bot((c.turn() === 'w') === (white === A) ? A : B), a = await e.go(c.fen(), { nodes: 25000, multipv: 4 }), cp = a.lines[0]?.mate != null ? 9999 * Math.sign(a.lines[0].mate) : a.lines[0]?.cp; if (Math.abs(cp) > 900) { res = (cp > 0) === (c.turn() === 'w') ? 1 : 0; break; } const m = await pickMove(e, me, c, a); if (!m || !play(c, m.u)) throw new Error('no move ' + c.fen()); }
  if (c.isCheckmate()) res = c.turn() === 'w' ? 0 : 1; s += white === A ? res : 1 - res; n++;
}
console.log(`${A} ${s} - ${n - s} ${B}`); e.kill();
