import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { Engine } from '../js/engine.js';
export function nodeEngine() {
  const p = spawn('node', [fileURLToPath(new URL('../engine/stockfish-19-lite-single.js', import.meta.url))], { cwd: fileURLToPath(new URL('../engine', import.meta.url)) }); let buf = '';
  return new Engine({ post: l => p.stdin.write(l + '\n'), kill: () => p.kill(), listen: f => p.stdout.on('data', d => { buf += d; const a = buf.split(/\r?\n/); buf = a.pop(); a.forEach(f); }) });
}
