import test from 'node:test'; import assert from 'node:assert'; import { motifs } from '../js/tactics.js'; import { BOTS } from '../js/bots.js'; import { DRILLS, STAGES } from '../js/course.js'; import { Chess } from '../lib/chess.js'; import { readFileSync } from 'node:fs';
import { nodeEngine } from './node-engine.mjs'; import { tacticalMoment, explain } from '../js/coach.js';
const has = (fen, u, k, pv) => assert.ok(motifs(fen, u, pv).some(m => m.key === k), `${u}: ${motifs(fen, u, pv).map(m => m.key)}`);
test('motifs', () => {
  has('r3k2r/ppp2ppp/8/3N4/8/8/PPP2PPP/R3K2R w KQkq - 0 1', 'd5c7', 'fork'); has('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'd1d8', 'backRank'); has('6rk/6pp/7N/8/8/8/8/6K1 w - - 0 1', 'h6f7', 'smothered');
  has('rnbq1rk1/pppnbppp/4p3/3pP3/3P3P/2NB1N2/PPP2PP1/R1BQK2R w KQ - 0 1', 'd3h7', 'attraction', ['d3h7', 'g8h7', 'f3g5']); has('3qk3/8/5n2/8/8/8/8/2B1K3 w - - 0 1', 'c1g5', 'pin'); has('4q3/8/4k3/8/8/8/8/3RK3 w - - 0 1'.replace('3RK3', 'R5K1'), 'a1e1', 'skewer');
});
test('a quiet move has no motif', () => assert.deepEqual(motifs(new Chess().fen(), 'g1f3'), []));
test('repertoires are legal', () => { for (const b of BOTS) for (const l of [...b.w, ...b.b]) { const c = new Chess(); l.split(' ').forEach(s => c.move(s)); } });
test('stages point at real drills and bots', () => { for (const s of STAGES) { assert.ok(BOTS.some(b => b.id === s.bot)); s.drills.forEach(d => assert.ok(DRILLS.some(x => x.id === d))); } });
test('puzzles are legal', () => { const p = JSON.parse(readFileSync(new URL('../data/puzzles.json', import.meta.url))); assert.ok(p.length > 1000); for (const [, f, l] of p) { const c = new Chess(f); l.split(' ').forEach(u => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })); } });
test('engine: finds the sacrifice, explains the miss', async () => {
  const e = nodeEngine(), fen = 'rnbq1rk1/pppnbppp/4p3/3pP3/3P3P/2NB1N2/PPP2PP1/R1BQK2R w KQ - 0 1', a = await e.go(fen, { nodes: 400000, multipv: 4 }), t = tacticalMoment(a);
  assert.equal(t.san, 'Bxh7+'); assert.equal(t.kind, 'sacrifice'); const c = new Chess(fen), m = c.move('a3'), n = explain({ a, move: m, after: await e.go(c.fen(), { nodes: 200000, multipv: 3 }) }); e.kill(); assert.equal(n.key, 'miss'); assert.match(n.paras.join(' '), /Bxh7\+/);
});
