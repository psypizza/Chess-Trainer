// The board: click or drag to move, arrows, square marks, promotion picker.
import { Chess } from '../lib/chess.js';
const F = 'abcdefgh';
export class Board {
  constructor(el, onMove) {
    this.el = el; this.onMove = onMove; this.flip = false; this.movable = null; this.fen = null; this.pcs = new Map(); this.sel = null; this.marksMap = {};
    el.innerHTML = '<div class="sqs"></div><svg class="arrows" viewBox="0 0 800 800" aria-hidden="true"></svg><div class="pcs"></div><div class="badges" aria-hidden="true"></div><div class="promo" hidden></div>';
    [this.sqs, this.svg, this.layer, this.badgeEl, this.promo] = el.children;
    this._squares();
    el.addEventListener('pointerdown', e => this._down(e)); el.addEventListener('pointermove', e => this._move(e));
    el.addEventListener('pointerup', e => this._up(e)); el.addEventListener('pointercancel', () => this._drop());
  }
  _xy(s) { const x = F.indexOf(s[0]), y = 8 - s[1]; return this.flip ? [7 - x, 7 - y] : [x, y]; }
  _squares() {
    let h = ''; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const s = this.flip ? F[7 - x] + (y + 1) : F[x] + (8 - y);
      h += `<i class="${(x + y) % 2 ? 'dk' : 'lt'}" data-s="${s}">${x === 0 ? `<b class="rk">${s[1]}</b>` : ''}${y === 7 ? `<b class="fl">${s[0]}</b>` : ''}</i>`;
    }
    this.sqs.innerHTML = h; this.byS = Object.fromEntries([...this.sqs.children].map(i => [i.dataset.s, i]));
  }
  orient(black) { if (this.flip === !!black) return; this.flip = !!black; this._squares(); for (const [s, p] of this.pcs) this._place(p, s); this._paint(); this.arrows(this.arr); this.badges(this.bad); }
  _place(p, s) { const [x, y] = this._xy(s); p.style.transform = `translate(${x * 100}%,${y * 100}%)`; }
  set(fen, last) {
    this.promo.hidden = true;
    if (fen !== this.fen) {
      this.fen = fen; this.chess = new Chess(fen, { skipValidation: true }); this.sel = null;
      const want = new Map(this.chess.board().flat().filter(Boolean).map(p => [p.square, p.color + p.type])), next = new Map(), free = [];
      for (const [s, p] of this.pcs) if (want.get(s) === p.dataset.p) { next.set(s, p); want.delete(s); } else free.push(p);
      for (const [s, k] of want) {
        let i = free.findIndex(p => p.dataset.p === k), p = i >= 0 ? free.splice(i, 1)[0] : null;
        if (!p) { p = document.createElement('div'); p.className = 'pc ' + k; p.dataset.p = k; this.layer.append(p); }
        this._place(p, s); next.set(s, p);
      }
      free.forEach(p => p.remove()); this.pcs = next;
      this.el.setAttribute('aria-label', 'Chess board. ' + (this.chess.turn() === 'w' ? 'White' : 'Black') + ' to move. ' + this.chess.board().flat().filter(Boolean).map(p => p.color + p.type.toUpperCase() + p.square).join(' '));
    }
    this.last = last ? [last.slice(0, 2), last.slice(2, 4)] : []; this._paint();
  }
  mark(m) { this.marksMap = m || {}; this._paint(); }
  _paint() {
    const dots = this.sel ? this.chess.moves({ square: this.sel, verbose: true }) : [], k = this.chess?.inCheck() ? this.chess.board().flat().find(p => p && p.type === 'k' && p.color === this.chess.turn())?.square : null;
    for (const s in this.byS) {
      const c = this.byS[s].classList; c.toggle('last', !!this.last?.includes(s)); c.toggle('sel', s === this.sel); c.toggle('chk', s === k);
      const d = dots.find(m => m.to === s); c.toggle('dot', !!d && !d.captured); c.toggle('cap', !!d?.captured);
      for (const x of ['good', 'bad', 'hint']) c.toggle(x, this.marksMap[s] === x);
    }
  }
  // [{s: square, k: grade, t: symbol}] drawn on the corner of a square
  badges(a = []) { this.bad = a; this.badgeEl.innerHTML = a.map(({ s, k, t }) => { const [x, y] = this._xy(s); return `<b class="g-${k}" style="left:${Math.min(x * 12.5 + 8.6, 93.4)}%;top:${Math.max(y * 12.5 - 2.4, .4)}%">${t}</b>`; }).join(''); }
  arrows(a = []) {
    this.arr = a;
    this.svg.innerHTML = a.map(({ u, k = 'best' }) => {
      const [x1, y1] = this._xy(u.slice(0, 2)).map(v => v * 100 + 50), [x2, y2] = this._xy(u.slice(2, 4)).map(v => v * 100 + 50), L = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / L, uy = (y2 - y1) / L;
      const tx = x2 - ux * 8, ty = y2 - uy * 8, bx = tx - ux * 38, by = ty - uy * 38, sx = x1 + ux * 28, sy = y1 + uy * 28;
      return `<g class="${k}"><path d="M${sx} ${sy}L${bx} ${by}" stroke-width="16"/><path class="hd" d="M${tx} ${ty}L${bx - uy * 24} ${by + ux * 24}L${bx + uy * 24} ${by - ux * 24}Z"/></g>`;
    }).join('');
  }
  _at(e) { const r = this.el.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * 8), y = Math.floor((e.clientY - r.top) / r.height * 8); return x < 0 || x > 7 || y < 0 || y > 7 ? null : this.flip ? F[7 - x] + (y + 1) : F[x] + (8 - y); }
  _mine(s) { const p = s && this.chess.get(s); return p && this.movable && p.color === this.chess.turn() && (this.movable === 'both' || p.color === this.movable); }
  _down(e) {
    if (!this.chess || e.button || e.target.closest('.promo')) return; const s = this._at(e);
    if (this.sel && s !== this.sel && this._try(this.sel, s)) return;
    if (this._mine(s)) { this.was = this.sel; this.sel = s; this.drag = { s, p: this.pcs.get(s), x: e.clientX, y: e.clientY, on: false }; this.el.setPointerCapture(e.pointerId); } else this.sel = null;
    this._paint();
  }
  _move(e) {
    const d = this.drag; if (!d) return; if (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.on = true; d.p.classList.add('drag'); const r = this.el.getBoundingClientRect(), q = r.width / 8; d.p.style.transform = `translate(${e.clientX - r.left - q / 2}px,${e.clientY - r.top - q / 2}px)`;
  }
  _drop() { const d = this.drag; this.drag = null; if (d) { d.p.classList.remove('drag'); this._place(d.p, d.s); } }
  _up(e) {
    const d = this.drag; if (!d) return; const s = this._at(e); this._drop();
    if (d.on && s && s !== d.s) { if (!this._try(d.s, s)) { this.sel = null; this._paint(); } } else if (!d.on && this.was === d.s) { this.sel = null; this._paint(); }
  }
  _try(a, b) {
    const ms = b ? this.chess.moves({ square: a, verbose: true }).filter(m => m.to === b) : []; if (!ms.length) return false;
    this.sel = null; this._paint();
    if (ms[0].promotion) { this._promote(a, b); return true; }
    this.onMove(a + b); return true;
  }
  _promote(a, b) {
    const c = this.chess.turn(); this.promo.hidden = false;
    this.promo.innerHTML = '<span>Promote to</span>' + [['q', 'queen'], ['r', 'rook'], ['b', 'bishop'], ['n', 'knight']].map(([k, n]) => `<button data-k="${k}" aria-label="${n}"><div class="pc ${c}${k}"></div></button>`).join('');
    this.promo.querySelectorAll('button').forEach(x => x.onclick = () => { this.promo.hidden = true; this.onMove(a + b + x.dataset.k); });
  }
}
