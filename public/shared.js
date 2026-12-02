// Things both the 3D world and the game panels use.
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
// One accent color per game: used by signs, station lights, minimap, E prompt and panels (2026-12-02 restyle).
export const GAME_COLORS = { roulette: '#ef5261', bj: '#2dd49a', slot: '#9564ff', crash: '#ff9944', plinko: '#39bdf5', dice: '#e8bd68', wheel: '#ff7ad9', atm: '#f5f2ea', chair: '#e8bd68' };
export const numColor =n => n === 0 ? '#1f8a4c' : RED.has(n) ? '#b3262e' : '#1d1d1d';

export const SYMS = { cherry: '🍒', lemon: '🍋', bell: '🔔', star: '⭐', diamond: '💎', seven: '7' };
export const SYM_KEYS = Object.keys(SYMS);
export const TRIPLE = { cherry: 5, lemon: 10, bell: 25, star: 50, diamond: 100, seven: 300 };
export const randSym = () => SYM_KEYS[Math.floor(Math.random() * SYM_KEYS.length)];
export function drawSym(g, s, x, y, size) {
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (s === 'seven') { g.fillStyle = '#d0141c'; g.font = `900 ${size}px Georgia, serif`; g.fillText('7', x, y + size * 0.04); g.lineWidth = size / 30; g.strokeStyle = '#ffd34a'; g.strokeText('7', x, y + size * 0.04); }
  else { g.font = `${size * 0.85}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`; g.fillStyle = '#000'; g.fillText(SYMS[s] || '?', x, y + size * 0.05); }
}

export const PK = {
  low: [10, 3, 1.6, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 1.6, 3, 10],
  mid: [33, 11, 4, 2, 1.1, 0.6, 0.3, 0.6, 1.1, 2, 4, 11, 33],
  high: [170, 24, 8.1, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8.1, 24, 170],
};
export const PK_ROWS = 12, PK_STEP = 0.21;
export const binColor = (i) => { const d = Math.abs(i - 6) / 6; return `hsl(${50 - d * 50}, 95%, ${55 - d * 8}%)`; };
// Ball position for a plinko path at time t (seconds). x: peg spacings from the centre, y: rows from the top peg row.
export function plinkoPos(path, t) {
  if (t < 0) return { x: 0, y: -1 + Math.min(1, (t + 0.3) / 0.3), done: false };
  const i = Math.floor(t / PK_STEP);
  if (i >= path.length) {
    const k = path.reduce((s, b) => s + b, 0);
    return { x: k - path.length / 2, y: path.length + 0.5, done: t > path.length * PK_STEP + 0.5, bin: k };
  }
  let rights = 0;
  for (let j = 0; j < i; j++) rights += path[j];
  const f = (t - i * PK_STEP) / PK_STEP;
  return { x: rights - i / 2 + (path[i] ? 0.5 : -0.5) * f, y: i + f - Math.sin(f * Math.PI) * 0.45, done: false };
}

export const CR_RATE = 0.00009;
export const crMult = ms => Math.floor(Math.exp(CR_RATE * ms) * 100) / 100;
// st: { phase, endAt (local ms), runAt (local ms), point, history, bets }
export function drawCrash(g, W, H, st, now) {
  const k = H / 512;
  g.fillStyle = '#0d0710'; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1;
  for (let x = 0; x < W; x += 64 * k) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y < H; y += 64 * k) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const sideW = st.bets && st.bets.length ? 230 * k : 0, plotW = W - sideW;
  if (!st.phase) { g.fillStyle = '#fff'; g.font = `700 ${40 * k}px Segoe UI`; g.fillText('CRASH', plotW / 2, H / 2); return; }
  if (st.phase === 'run' || st.phase === 'crashed') {
    const el = st.phase === 'run' ? now - st.runAt : Math.log(st.point || 1) / CR_RATE;
    const m = st.phase === 'run' ? crMult(el) : st.point;
    const tMax = Math.max(8000, el * 1.1), mMax = Math.max(2, m * 1.15);
    const X = t => 50 * k + t / tMax * (plotW - 90 * k), Y = v => H - 50 * k - (v - 1) / (mMax - 1) * (H - 140 * k);
    g.beginPath(); g.moveTo(X(0), Y(1));
    for (let i = 1; i <= 60; i++) { const t = el * i / 60; g.lineTo(X(t), Y(Math.exp(CR_RATE * t))); }
    const col = st.phase === 'run' ? '#41ff8a' : '#ff3b4a';
    g.strokeStyle = col; g.lineWidth = 6 * k; g.shadowColor = col; g.shadowBlur = 18 * k; g.stroke(); g.shadowBlur = 0;
    g.lineTo(X(el), Y(1)); g.closePath(); g.fillStyle = st.phase === 'run' ? 'rgba(65,255,138,.12)' : 'rgba(255,59,74,.12)'; g.fill();
    g.fillStyle = col; g.font = `900 ${110 * k}px Segoe UI`; g.fillText(m.toFixed(2) + 'x', plotW / 2, H * 0.42);
    if (st.phase === 'crashed') { g.font = `800 ${44 * k}px Segoe UI`; g.fillText('CRASHED', plotW / 2, H * 0.62); }
  } else {
    const left = Math.max(0, (st.endAt - now) / 1000);
    g.fillStyle = '#f5d27a'; g.font = `800 ${46 * k}px Segoe UI`; g.fillText('PLACE YOUR BETS', plotW / 2, H * 0.38);
    g.fillStyle = '#fff'; g.font = `700 ${80 * k}px Segoe UI`; g.fillText(left.toFixed(1) + 's', plotW / 2, H * 0.58);
  }
  // history
  g.font = `700 ${22 * k}px Segoe UI`; g.textAlign = 'center';
  (st.history || []).slice(0, 8).forEach((v, i) => {
    const x = 60 * k + i * 82 * k, y = 30 * k;
    g.fillStyle = v >= 2 ? 'rgba(65,255,138,.25)' : 'rgba(255,59,74,.25)'; g.fillRect(x - 36 * k, y - 15 * k, 72 * k, 30 * k);
    g.fillStyle = v >= 2 ? '#41ff8a' : '#ff6b76'; g.fillText(v.toFixed(2) + 'x', x, y);
  });
  // players
  if (sideW) {
    g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(plotW, 0, sideW, H);
    g.textAlign = 'left'; g.font = `700 ${20 * k}px Segoe UI`;
    st.bets.slice(0, 12).forEach(([, name, color, amt, out], i) => {
      const y = 34 * k + i * 36 * k;
      g.fillStyle = color; g.fillText(name, plotW + 12 * k, y);
      g.textAlign = 'right'; g.fillStyle = out ? '#41ff8a' : (st.phase === 'crashed' ? '#ff6b76' : '#ddd');
      g.fillText(out ? out.toFixed(2) + 'x' : amt.toLocaleString(), W - 12 * k, y); g.textAlign = 'left';
    });
  }
}

const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const cardParts = code => ({ r: code.slice(0, -1), s: SUIT[code.slice(-1)] || '', red: /[HD]$/.test(code) });
export function drawCard(g, code, x, y, w, h) {
  g.save();
  g.beginPath(); g.roundRect(x, y, w, h, w * 0.08); g.clip();
  if (code === '??') {            // Arena card back: oxblood with a gold lattice and monogram
    g.fillStyle = '#5a0f1e'; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(212,164,64,.55)'; g.lineWidth = w * 0.012;
    const st = w * 0.14;
    for (let i = -h; i < w + h; i += st) { g.beginPath(); g.moveTo(x + i, y); g.lineTo(x + i + h, y + h); g.stroke(); g.beginPath(); g.moveTo(x + i + h, y); g.lineTo(x + i, y + h); g.stroke(); }
    g.fillStyle = '#5a0f1e'; g.beginPath(); g.ellipse(x + w / 2, y + h / 2, w * 0.26, w * 0.26, 0, 0, 7); g.fill(); g.lineWidth = w * 0.025; g.strokeStyle = '#d4a440'; g.stroke();
    g.fillStyle = '#d4a440'; g.font = '700 ' + w * 0.24 + 'px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('GA', x + w / 2, y + h / 2 + w * 0.01);
    g.lineWidth = w * 0.04; g.strokeStyle = '#f3ead6'; g.strokeRect(x + w * 0.04, y + w * 0.04, w * 0.92, h - w * 0.08);
    g.restore(); return;
  }
  g.fillStyle = '#f7f2e4'; g.fillRect(x, y, w, h);
  g.restore();
  g.save(); g.lineWidth = w * 0.015; g.strokeStyle = '#b9b19b'; g.beginPath(); g.roundRect(x, y, w, h, w * 0.08); g.stroke(); g.restore();
  const p = cardParts(code), col = p.red ? '#b3151d' : '#16161a';
  g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle';
  const corner = (rot) => {
    g.save(); g.translate(x + w / 2, y + h / 2); if (rot) g.rotate(Math.PI); g.translate(-w / 2, -h / 2);
    g.font = '700 ' + w * 0.3 + 'px Georgia, serif'; g.fillText(p.r, w * 0.15, h * 0.1);
    g.font = w * 0.24 + 'px Segoe UI Symbol, sans-serif'; g.fillText(p.s, w * 0.15, h * 0.22);
    g.restore();
  };
  corner(false); corner(true);
  g.font = w * 0.62 + 'px Segoe UI Symbol, sans-serif'; g.fillText(p.s, x + w / 2, y + h * 0.52);
  if ('JQK'.includes(p.r)) { g.fillStyle = 'rgba(247,242,228,.85)'; g.font = '700 ' + w * 0.3 + 'px Georgia, serif'; g.fillText(p.r, x + w / 2, y + h * 0.52); }
}
export function handTotal(cards) {
  let t = 0, a = 0;
  for (const c of cards) { if (c === '??') continue; const r = c.slice(0, -1); if (r === 'A') { a++; t += 11; } else if ('JQK'.includes(r)) t += 10; else t += +r; }
  while (t > 21 && a) { t -= 10; a--; }
  return t;
}
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
