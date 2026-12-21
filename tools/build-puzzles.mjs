// curl -s https://database.lichess.org/lichess_db_puzzle.csv.zst | zstd -dc | node tools/build-puzzles.mjs   (Lichess puzzle database, CC0)
import { createInterface } from 'node:readline'; import { writeFileSync } from 'node:fs'; import { Chess } from '../lib/chess.js';
const MAP = { backRankMate: 'backRank', smotheredMate: 'smothered', capturingDefender: 'removeDefender', trappedPiece: 'trapped', advancedPawn: 'promotion', kingsideAttack: 'attack', queensideAttack: 'attack' }, KEEP = 'mate fork pin skewer discoveredAttack doubleCheck deflection attraction sacrifice hangingPiece clearance intermezzo quietMove defensiveMove zugzwang promotion endgame'.split(' ');
const PER = 45, bins = {}, picked = new Map();       // up to PER puzzles for each theme in each 100-point band
let n = 0; for await (const line of createInterface({ input: process.stdin })) {
  if (!n++) continue; const [id, fen, moves, r, rd, pop, plays, themes] = line.split(','); if (r < 1400 || r >= 2300 || rd > 80 || pop < 93 || plays < 3000 || /\bmateIn1\b/.test(themes)) continue;
  const keys = [...new Set(themes.split(' ').map(t => MAP[t] || t).filter(t => KEEP.includes(t) || Object.values(MAP).includes(t)))]; if (!keys.length) continue; const band = Math.floor(r / 100);
  for (const k of keys) { const b = bins[k + band] ||= { n: 0, a: [] }; b.n++; const row = [id, fen, moves, +r, keys.join(' ')]; if (b.a.length < PER) b.a.push(row); else { const j = Math.floor(Math.random() * b.n); if (j < PER) b.a[j] = row; } }
}
for (const b of Object.values(bins)) for (const row of b.a) picked.set(row[0], row);
const rows = [...picked.values()].filter(([, fen, mv]) => { try { const c = new Chess(fen); for (const u of mv.split(' ')) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); return true; } catch { return false; } }).sort((a, b) => a[3] - b[3]);
writeFileSync(new URL('../data/puzzles.json', import.meta.url), '[\n' + rows.map(r => JSON.stringify(r)).join(',\n') + '\n]');
const c = {}; rows.forEach(r => r[4].split(' ').forEach(k => c[k] = (c[k] || 0) + 1)); console.log(n, 'read,', rows.length, 'kept', c);
