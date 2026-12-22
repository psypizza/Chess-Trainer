import test from 'node:test'; import assert from 'node:assert'; import { readFileSync } from 'node:fs'; import { Chess } from '../lib/chess.js';
const read = f => JSON.parse(readFileSync(new URL('../data/' + f, import.meta.url))), book = read('book.json'), lines = read('lines.json');
const rows = book.rows.map(r => r ? r.split(';').map(x => x.split(',')) : []);
test('every book move is legal and every link lands on the right position', () => {
  const at = new Map([[0, new Chess().fen()]]), todo = [0]; let moves = 0;
  while (todo.length) { const id = todo.pop(), fen = at.get(id), c = new Chess(fen); for (const [u, to, m, ms, n, ns] of rows[id]) { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); moves++; assert.ok(+m >= 4 || +n >= 20); for (const s of [ms, ns]) assert.ok(+s >= 0 && +s <= 100); if (to !== '') { const key = f => f.split(' ').slice(0, 4).join(' '); if (at.has(+to)) assert.equal(key(at.get(+to)), key(c.fen())); else { at.set(+to, c.fen()); todo.push(+to); } } c.undo(); } }
  assert.ok(moves > 10000);
});
test('main lines are where they should be', () => {
  const walk = ucis => ucis.split(' ').filter(Boolean).reduce((id, u) => +rows[id].find(x => x[0] === u)[1], 0), top = (p, u) => assert.ok(rows[walk(p)].slice(0, 2).some(x => x[0] === u), p + ' ' + u);
  top('', 'e2e4'); top('e2e4 e7e5', 'g1f3'); top('e2e4 c7c5 g1f3 d7d6', 'd2d4'); top('d2d4 d7d5', 'c2c4');
});
test('named lines replay legally', () => { for (const [, , p] of lines) { const c = new Chess(); for (const u of p.split(' ')) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } });
