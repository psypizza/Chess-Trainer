// A small UCI client. One Engine = one Stockfish worker; jobs run one at a time.
export class Engine {
  // port: {post(line), listen(fn), kill()}
  constructor(port) {
    this.port = port; this.jobs = []; this.job = null; this.opts = {}; this.ready = false;
    this.booted = new Promise((ok, no) => { this._ok = ok; this._no = no; });
    port.listen(l => this._line(String(l)));
    port.post('uci');
  }
  static worker(url, onError) {
    const w = new Worker(url);
    const e = new Engine({ post: l => w.postMessage(l), listen: f => { w.onmessage = m => typeof m.data === 'string' && f(m.data); }, kill: () => w.terminate() });
    w.onerror = x => { e._no(new Error(x.message || 'The engine could not start')); onError?.(x); };
    return e;
  }
  _line(l) {
    if (l === 'uciok') { this.set('Hash', 16); this.port.post('isready'); return; }
    if (l === 'readyok') { this.ready = true; this._ok(); this._next(); return; }
    const j = this.job; if (!j) return;
    if (l.startsWith('info') && l.includes(' pv ')) {
      if (/ (upper|lower)bound /.test(l)) return;
      const g = k => { const m = l.match(new RegExp(` ${k} (-?\\d+)`)); return m ? +m[1] : null; };
      const line = { depth: g('depth'), cp: g('cp'), mate: g('mate'), pv: l.split(' pv ')[1].trim().split(' ') };
      j.lines[(g('multipv') || 1) - 1] = line;
      j.onInfo?.(j.lines);
    } else if (l.startsWith('bestmove')) {
      this.job = null;
      j.done({ fen: j.fen, best: l.split(' ')[1], lines: tidy(j.lines), stopped: j.stopped });
      this._next();
    }
  }
  set(k, v) { if (this.opts[k] !== v) { this.opts[k] = v; this.port.post(`setoption name ${k} value ${v}`); } }
  // o: {nodes, multipv, elo, onInfo}
  go(fen, o = {}) { return new Promise(done => { this.jobs.push({ fen, ...o, lines: [], done }); this._next(); }); }
  // Drops queued work and ends the current search early (its promise still resolves, with stopped:true).
  stop() {
    for (const j of this.jobs.splice(0)) j.done({ fen: j.fen, best: null, lines: [], stopped: true });
    if (this.job && !this.job.stopped) { this.job.stopped = true; this.port.post('stop'); }
  }
  _next() {
    if (!this.ready || this.job || !this.jobs.length) return;
    const j = this.job = this.jobs.shift();
    this.set('MultiPV', j.multipv || 1);
    this.set('UCI_LimitStrength', !!j.elo);
    if (j.elo) this.set('UCI_Elo', Math.max(1320, Math.min(3190, Math.round(j.elo))));
    this.port.post('position fen ' + j.fen);
    this.port.post('go nodes ' + (j.nodes || 200000));
  }
  kill() { this.port.kill(); }
}

// Lines from different depths can repeat a move; keep the deepest of each, best first.
const tidy = a => { const by = new Map(); for (const l of a) if (l && !(by.get(l.pv[0])?.depth >= l.depth)) by.set(l.pv[0], l); return [...by.values()].sort((x, y) => cpOf(y) - cpOf(x)); };
// Scores: centipawns from the side to move. Mate is folded in as a very large number.
export const cpOf = l => !l ? 0 : l.mate != null ? (l.mate > 0 ? 1 : -1) * (10000 - Math.min(99, Math.abs(l.mate)) * 10) : l.cp;
// Lichess's published win-probability and accuracy curves.
export const winPct = cp => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp)))) - 1);
export const accuracy = drop => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, drop)) - 3.1669));
export const evalText = (cp) => Math.abs(cp) > 8900 ? '#' + Math.ceil((10000 - Math.abs(cp)) / 10) : (cp > 0 ? '+' : cp < 0 ? '−' : '') + (Math.abs(cp) / 100).toFixed(1);
