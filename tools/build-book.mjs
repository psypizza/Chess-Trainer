// Opening book from real games. Usage:
//   node tools/build-book.mjs pick masters < pgn > a.txt       (2200+ tournament games: Lichess broadcasts, CC BY-SA 4.0)
//   node tools/build-book.mjs pick club < pgn > b.txt          (1600-2200 online games, 3 minutes and slower: Lichess, CC0)
//   cat a.txt | node tools/build-book.mjs count masters masters.json    (the same with club; several files can be joined)
//   node tools/build-book.mjs merge masters.json club.json     (writes data/book.json)
//   node tools/build-book.mjs lines <folder with a.tsv..e.tsv> (writes data/lines.json)
import { createInterface } from 'node:readline'; import { readFileSync, writeFileSync } from 'node:fs'; import { Chess } from '../lib/chess.js';
const [, , cmd, x, y] = process.argv, PLIES = 44, key = c => c.fen().split(' ').slice(0, 4).join(' ');
if (cmd === 'pick') {
  let h = {}, out = []; const flush = () => { if (out.length) process.stdout.write(out.join('\n') + '\n'); out = []; };
  for await (const l of createInterface({ input: process.stdin })) {
    if (l[0] === '[') { const m = l.match(/^\[(\w+) "(.*)"\]/); if (m) h[m[1]] = m[2]; continue; } if (!l) continue;
    const g = h; h = {}; const a = +g.WhiteElo, b = +g.BlackElo, sc = { '1-0': 1, '0-1': 0, '1/2-1/2': .5 }[g.Result]; if (sc === undefined || g.FEN || g.Variant && g.Variant !== 'Standard') continue;
    if (x === 'masters' ? !(a >= 2200 && b >= 2200) : !(a >= 1600 && a <= 2200 && b >= 1600 && b <= 2200 && parseInt(g.TimeControl) >= 180)) continue;
    const mv = l.replace(/\{[^}]*\}|\([^)]*\)|\$\d+/g, ' ').split(/\s+/).filter(t => /^[a-hKQRBNO]/.test(t)).slice(0, PLIES).map(t => t.replace(/[?!]+$/, '')); if (mv.length < 10) continue;
    out.push(sc + ' ' + mv.join(' ')); if (out.length > 5000) flush();
  } flush();
} else if (cmd === 'count') {
  // A trie of SAN moves; a node only grows children once it has been reached a few times, which keeps memory small.
  const root = { n: 0, s: 0, k: new Map() }; let games = 0;
  for await (const l of createInterface({ input: process.stdin })) {
    const mv = l.split(' '), sc = +mv.shift(); games++; let n = root; n.n++; n.s += sc; for (const t of mv) { if (n !== root && n.n < 3) break; let k = n.k.get(t); if (!k) n.k.set(t, k = { n: 0, s: 0, k: new Map() }); k.n++; k.s += sc; n = k; }
  }
  const min = x === 'masters' ? 2 : 6, out = {}; const walk = (n, path, c) => { const k = key(c), o = out[k] ||= {}; for (const [t, d] of n.k) { if (d.n < min) continue; let m; try { m = c.move(t); } catch { continue; } const u = m.from + m.to + (m.promotion || ''), e = o[u] ||= [0, 0]; e[0] += d.n; e[1] += d.s; walk(d, path, c); c.undo(); } };
  walk(root, [], new Chess()); writeFileSync(y, JSON.stringify({ games, pos: out })); console.log(x, games, 'games', Object.keys(out).length, 'positions');
} else if (cmd === 'merge') {
  const A = JSON.parse(readFileSync(x)), B = JSON.parse(readFileSync(y)), ids = new Map(), rows = [], c = new Chess();
  const visit = (k) => { if (ids.has(k)) return ids.get(k); const id = rows.length; ids.set(k, id); rows.push(null); const a = A.pos[k] || {}, b = B.pos[k] || {}, list = [];
    for (const u of new Set([...Object.keys(a), ...Object.keys(b)])) { const [m, ms] = a[u] || [0, 0], [n, ns] = b[u] || [0, 0]; if (m < 4 && n < 20) continue; list.push([u, m, ms, n, ns]); }
    list.sort((p, q) => q[1] * 5 + q[3] - p[1] * 5 - p[3]); const save = c.fen();
    rows[id] = list.map(([u, m, ms, n, ns]) => { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); const k2 = key(c), go = A.pos[k2] || B.pos[k2] ? visit(k2) : -1; c.undo(); return [u, go, m, m ? Math.round(ms / m * 100) : 0, n, n ? Math.round(ns / n * 100) : 0].join(','); }).join(';'); return id; };
  visit(key(c)); const empty = i => i < 0 || !rows[i]; const text = rows.map(r => r.split(';').map(m => { const p = m.split(','); if (p.length > 1 && empty(+p[1])) p[1] = ''; return p.join(','); }).join(';'));
  writeFileSync(new URL('../data/book.json', import.meta.url), JSON.stringify({ masters: A.games, club: B.games }).slice(0, -1) + ',"rows":[\n' + text.map(r => JSON.stringify(r)).join(',\n') + '\n]}'); console.log(rows.length, 'positions', rows.filter(Boolean).length, 'with moves');
} else if (cmd === 'lines') {
  const out = []; for (const l of 'abcde') for (const row of readFileSync(`${x}/${l}.tsv`, 'utf8').trim().split('\n').slice(1)) { const [eco, name, pgn] = row.split('\t'), c = new Chess(); c.loadPgn(pgn); out.push([eco, name, c.history({ verbose: true }).map(m => m.from + m.to + (m.promotion || '')).join(' ')]); }
  writeFileSync(new URL('../data/lines.json', import.meta.url), '[\n' + out.map(r => JSON.stringify(r)).join(',\n') + '\n]'); console.log(out.length, 'named lines');
}
