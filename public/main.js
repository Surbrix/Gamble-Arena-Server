// Gamble Arena: first-person player, other players' characters, networking, HUD.
import * as THREE from 'three';
import { buildWorld, ROOM } from './world.js';
import * as S from './shared.js';
import { createUI } from './ui.js';
import { createSound } from './sound.js';
import { createAvatar, nameTag, emoteBubble, faceTexture, EMOJI } from './avatar.js';
import { createHands } from './hands.js';
import { createTableBar } from './tablebar.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
const snd = createSound();

const $ = id => document.getElementById(id);
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.autoClear = false;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0608);
scene.fog = new THREE.Fog(0x0b0608, 35, 80);
const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 150);
camera.rotation.order = 'YXZ';
const hands = createHands(camera);
function resize() {
  // HUD scale as a plain number (CSS can't divide 100vw by 1400 into a unitless scale, so the old --ui was invalid and ignored)
  document.documentElement.style.setProperty('--ui', Math.max(0.8, Math.min(1.15, innerWidth / 1400, innerHeight / 800)).toFixed(3));
  renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); hands.setFov(camera.fov, camera.aspect); }
addEventListener('resize', resize); resize();

const W = buildWorld(scene);
// Lighting polish: lobby HDRI for believable reflections, soft shadows, a warm pool of light over each card/roulette table
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
scene.traverse(o => { if (o.isMesh && o.material && !o.material.isMeshBasicMaterial && !Array.isArray(o.material) || (o.isMesh && Array.isArray(o.material))) { o.castShadow = true; o.receiveShadow = true; } });
for (const [lx, lz] of [[9, -4.6], [-9, -4]]) { const l = new THREE.SpotLight(0xffe2b0, 50, 16, 0.8, 0.7, 1.5); l.position.set(lx, 5.8, lz); l.target.position.set(lx, 0.8, lz); l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.0005; scene.add(l, l.target); }
new RGBELoader().load('assets/lobby.hdr', hdr => {
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromEquirectangular(hdr).texture; hdr.dispose(); pm.dispose();
  scene.traverse(o => { const ms = o.material ? [].concat(o.material) : []; for (const m of ms) if (m.isMeshStandardMaterial) m.envMapIntensity = 0.5; });
});

// ------------------------------------------------------------------ options (saved in this browser)
const OPT_DEFAULT = { fov: 75, names: true, controls: false, hands: true, chatOff: false };
let opts = { ...OPT_DEFAULT };
try { opts = { ...OPT_DEFAULT, ...JSON.parse(localStorage.getItem('ga_opts') || '{}') }; } catch {}
const saveOptions = () => { localStorage.setItem('ga_opts', JSON.stringify(opts)); applyOptions(); };
function applyOptions() {
  $('controls').classList.toggle('hidden', !opts.controls);
  for (const av of avatars.values()) if (av.tag) av.tag.visible = opts.names;
}
let mutes = new Set(JSON.parse(localStorage.getItem('ga_mutes') || '[]'));
const isMuted = n => mutes.has(String(n).toLowerCase());
const setMuted = (n, on) => { n = String(n).toLowerCase(); on ? mutes.add(n) : mutes.delete(n); localStorage.setItem('ga_mutes', JSON.stringify([...mutes])); };

// ------------------------------------------------------------------ characters
const avatars = new Map(); // id -> avatar
const npcs = [];
function makeAvatar(color, name, lvl, x = 0, z = 0, ry = 0, eq) {
  const av = createAvatar(color);
  av.root.position.set(x, 0, z); scene.add(av.root);
  Object.assign(av, { tx: x, ty: 0, tz: z, ry, try: ry, an: 0, name, lvl, bubble: null, bubbleUntil: 0 });
  if (name) { av.tag = nameTag(name, color, lvl); av.root.add(av.tag); av.tag.visible = opts.names; }
  if (eq) av.setLook(eq);
  return av;
}
function emote(av, name) {
  if (!av) return;
  av.playEmote(name);
  if (av.bubble) av.root.remove(av.bubble);
  av.bubble = emoteBubble(name); av.root.add(av.bubble); av.bubbleUntil = performance.now() + 1800;
}
function removeAvatar(av) { scene.remove(av.root); }
// staff
for (const [color, name, spot] of [['#6d1118', 'Dealer', W.dealerSpot], ['#1f8a4c', 'Cashier', W.cashierSpot], ['#7a2bd6', 'Bartender', W.bartenderSpot]]) {
  const n = makeAvatar(color, name, 0, spot.x, spot.z, spot.ry); n.root.rotation.y = spot.ry + Math.PI; n.npc = true; npcs.push(n);
}
npcs[0].setLook({ head: 'tophat' }); npcs[2].setLook({ hand: 'drink' });

// ------------------------------------------------------------------ local player
const me = { x: 0, y: 0, z: 17, vx: 0, vz: 0, vy: 0, yaw: 0, pitch: 0, ground: true, id: 0, name: '', color: '#e5484d', coins: 0, third: false, av: null, seat: null, an: 0 };
let prof = { lvl: 1, xp: 0, xpPrev: 0, xpNext: 40, inv: [], eq: {}, daily: { ready: false, streak: 0 }, ch: [] };
let shopCatalog = {}, wheelPrizes = [], friendList = [];
const keys = {};
const EYE = 1.6, R = 0.35;
let joined = false, locked = false, lockFailed = false, chatOpen = false, dragging = false, reconnecting = false, leaving = false;

function blocked(x, z, r) {
  if (x < ROOM.x0 + r || x > ROOM.x1 - r || z < ROOM.z0 + r || z > ROOM.z1 - r) return true;
  for (const c of W.colliders) {
    if (c.t === 'box') { if (x > c.x0 - r && x < c.x1 + r && z > c.z0 - r && z < c.z1 + r) return true; }
    else if (Math.hypot(x - c.x, z - c.z) < c.r + r) return true;
  }
  return false;
}
function collide(p) {
  for (let pass = 0; pass < 2; pass++) {
    for (const c of W.colliders) {
      if (c.t === 'box') {
        const cx = Math.max(c.x0, Math.min(p.x, c.x1)), cz = Math.max(c.z0, Math.min(p.z, c.z1));
        const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
        if (d2 >= R * R) continue;
        if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = cx + dx / d * R; p.z = cz + dz / d * R; }
        else {
          const o = [[c.x0 - R - p.x, 0], [c.x1 + R - p.x, 0], [0, c.z0 - R - p.z], [0, c.z1 + R - p.z]].sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]))[0];
          p.x += o[0]; p.z += o[1];
        }
      } else {
        const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), min = c.r + R;
        if (d < min) { if (d < 1e-6) { p.x += min; continue; } p.x = c.x + dx / d * min; p.z = c.z + dz / d * min; }
      }
    }
    p.x = Math.max(ROOM.x0 + R, Math.min(ROOM.x1 - R, p.x));
    p.z = Math.max(ROOM.z0 + R, Math.min(ROOM.z1 - R, p.z));
  }
}

// ------------------------------------------------------------------ sitting
function sit(seat, pitch = -0.18) {
  if (!seat) return;
  me.seat = seat; me.x = seat.x; me.z = seat.z; me.y = seat.y - 0.5; me.vx = me.vz = me.vy = 0; me.ground = true;
  me.yaw = seat.ry; me.pitch = pitch; me.an = 4;
  snd.play('creak');
}
function stand(quiet) {
  if (!me.seat) return;
  if (tbar.kind() === 'bj' || tbar.kind() === 'slot') tbar.close(!!quiet);
  const s = me.seat; me.seat = null; me.x = s.fx; me.z = s.fz; me.y = 0; me.an = 0;
  collide(me);
}

function movePlayer(dt) {
  const canMove = joined && !ui.isOpen() && !chatOpen;
  const f = canMove ? (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) : 0;
  const s = canMove ? (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) : 0;
  if (me.seat) { if (f || s) stand(); else { me.an = 4; return; } }
  const run = keys.ShiftLeft || keys.ShiftRight;
  const sp = run ? 6.5 : 3.6;
  const sy = Math.sin(me.yaw), cy = Math.cos(me.yaw);
  let wx = -sy * f + cy * s, wz = -cy * f - sy * s;
  const l = Math.hypot(wx, wz); if (l > 0) { wx /= l; wz /= l; }
  const k = 1 - Math.exp(-(me.ground ? 14 : 3) * dt);
  me.vx += (wx * sp - me.vx) * k; me.vz += (wz * sp - me.vz) * k;
  me.x += me.vx * dt; me.z += me.vz * dt;
  collide(me);
  me.vy -= 22 * dt; me.y += me.vy * dt;
  if (me.y <= 0) { if (!me.ground && me.vy < -3) snd.play('land'); me.y = 0; me.vy = 0; me.ground = true; }
  const speed = Math.hypot(me.vx, me.vz);
  if (me.ground && speed > 0.5) { me.stepDist = (me.stepDist || 0) + speed * dt; if (me.stepDist > (speed > 4.5 ? 2.1 : 1.5)) { me.stepDist = 0; snd.play('step'); } }
  me.an = !me.ground ? 3 : speed > 4.5 ? 2 : speed > 0.4 ? 1 : 0;
}

// ------------------------------------------------------------------ input
const EMOTE_KEYS = { Digit1: 'Wave', Digit2: 'ThumbsUp', Digit3: 'Laugh', Digit4: 'Cheer', Digit5: 'Dance', Digit6: 'Heart', Digit7: 'Clap' };
function doEmote(name) {
  send({ t: 'emote', a: name }); hands.play(name);
  const i = Object.values(EMOTE_KEYS).indexOf(name), b = $('emotes').children[i];
  if (b) { b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 250); }
}
const PANEL_KEYS = { KeyI: 'inventory', KeyB: 'shop', KeyJ: 'challenges', KeyK: 'rewards', KeyP: 'players', KeyO: 'settings' };
addEventListener('keydown', e => {
  if (e.target === $('chatin')) {
    if (e.key === 'Enter') { const t = $('chatin').value.trim(); if (t) send({ t: 'chat', text: t }); $('chatin').value = ''; closeChat(); }
    if (e.key === 'Escape') closeChat();
    return;
  }
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') { if (e.key === 'Escape') ui.close(); return; }
  if (!joined) return;
  if (e.key === 'Escape' && ui.isOpen()) { ui.close(); return; }
  if (PANEL_KEYS[e.code] && ui.kind() === PANEL_KEYS[e.code]) { ui.close(); return; }
  if (!ui.isOpen() && tbar.key(e)) { e.preventDefault(); return; }
  keys[e.code] = true;
  if (ui.isOpen() && !PANEL_KEYS[e.code]) return;
  if (PANEL_KEYS[e.code]) { openPanel(PANEL_KEYS[e.code]); return; }
  if (e.code === 'Space') { e.preventDefault(); if (me.seat) stand(); else if (me.ground) { me.vy = 7.2; me.ground = false; } }
  if (e.code === 'KeyE') tryInteract();
  if (e.code === 'KeyV') me.third = !me.third;
  if (e.code === 'KeyH') { opts.controls = !opts.controls; saveOptions(); }
  if (e.code === 'KeyM') { opts.chatOff = !opts.chatOff; saveOptions(); toast(opts.chatOff ? 'Player chat hidden (M)' : 'Player chat shown (M)'); }
  if (e.code === 'KeyT' || e.key === 'Enter') { e.preventDefault(); openChat(); }
  if (EMOTE_KEYS[e.code]) doEmote(EMOTE_KEYS[e.code]);
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
function openChat() { const i = $('chatin'); if (document.pointerLockElement) document.exitPointerLock(); setTimeout(() => i.focus(), 0); }
function closeChat() { $('chatin').blur(); lock(); }
$('chatin').addEventListener('focus', () => { chatOpen = true; for (const k in keys) keys[k] = false; updateResume(); });
$('chatin').addEventListener('blur', () => { chatOpen = false; updateResume(); });

function lock() {
  if (lockFailed || !joined || ui.isOpen() || chatOpen) return;
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => { lockFailed = true; updateResume(); }); } catch { lockFailed = true; }
}
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; updateResume(); });
document.addEventListener('pointerlockerror', () => { lockFailed = true; updateResume(); });
function updateResume() { $('resume').classList.toggle('hidden', !joined || locked || lockFailed || ui.isOpen() || chatOpen); }
canvas.addEventListener('mousedown', () => { if (!joined || ui.isOpen()) return; snd.init(); if (!locked) { lock(); dragging = true; } });
addEventListener('mouseup', () => dragging = false);
addEventListener('mousemove', e => {
  if (!joined || ui.isOpen()) return;
  if (!locked && !(lockFailed && dragging)) return;
  me.yaw -= e.movementX * 0.0022;
  me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch - e.movementY * 0.0022));
});

// HUD buttons
document.querySelectorAll('#menu [data-open]').forEach(b => b.onclick = () => openPanel(b.dataset.open));
$('coinplus').onclick = () => openPanel('shop');
$('btnPlayers').onclick = () => openPanel('players');
$('btnChat').onclick = () => openChat();
$('gear').onclick = () => { snd.init(); openPanel('settings'); };
$('btnHelp').onclick = () => $('howto').classList.remove('hidden');
$('howgo').onclick = () => { $('howto').classList.add('hidden'); lock(); };
$('btnSound').onclick = () => { snd.init(); const m = snd.toggleMute(); $('btnSound').classList.toggle('off', m); $('btnSound').title = m ? 'Sound is off (click to turn on)' : 'Sound on/off'; };
const EMOTE_LABELS = { Wave: 'Wave', ThumbsUp: 'Thumbs up', Laugh: 'Laugh', Cheer: 'Cheer', Dance: 'Dance', Heart: 'Heart', Clap: 'Clap' };
$('emotes').innerHTML = Object.values(EMOTE_KEYS).map((n, i) => `<button data-e="${n}" title="${EMOTE_LABELS[n]} (${i + 1})"><kbd>${i + 1}</kbd>${EMOTE_LABELS[n]}</button>`).join('');
$('emotes').onclick = e => { const b = e.target.closest('button'); if (b && joined) { doEmote(b.dataset.e); $('emotes').classList.remove('open'); $('btnEmotes').classList.remove('on'); } };
$('btnEmotes').onclick = () => { const o = $('emotes').classList.toggle('open'); $('btnEmotes').classList.toggle('on', o); };

// ------------------------------------------------------------------ first-time tutorial (3 short steps instead of a wall of text)
const tut = {
  step: 0, // 0 = off
  start() { this.step = 1; $('objective').classList.remove('hidden'); this.show(); },
  show() {
    const t = { 1: ['Walk up to a glowing game', 'WASD to move · mouse to look'], 2: ['Press E to play', 'Look at the game while you stand close'], 3: ['Place a bet', 'Coins are pretend · no real money'] }[this.step];
    $('obstep').textContent = this.step + '/3';
    $('obtext').innerHTML = `<b>${S.esc(t[0])}</b><small>${S.esc(t[1])}</small>`;
    const o = $('objective'); o.classList.remove('pop'); void o.offsetWidth; o.classList.add('pop');
  },
  next(from) { if (this.step !== from) return; snd.play('chime'); if (from < 3) { this.step++; this.show(); } else this.finish(true); },
  finish(done) {
    this.step = 0; localStorage.setItem('ga_tut', '1'); $('objective').classList.add('hidden');
    if (done) toast('Tutorial done! Free coins: Daily Wheel (K) and Challenges (J)', true);
  },
};
$('obskip').onclick = () => tut.finish(false);

// ------------------------------------------------------------------ interaction (must be close AND facing it)
let nearest = null;
function findInteract() {
  let best = null, bs = -1e9;
  if (joined && !me.seat) {
    const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
    for (const it of W.interact) {
      const d = Math.hypot(me.x - it.x, me.z - it.z);
      if (d > it.r) continue;
      const p = it.look || it, lx = p.x - me.x, lz = p.z - me.z, ld = Math.hypot(lx, lz) || 1;
      const dot = (lx * fx + lz * fz) / ld;
      if (dot < 0.3 && ld > 1.1) continue;
      const score = dot * 2 - d / it.r;
      if (score > bs) { bs = score; best = it; }
    }
  }
  nearest = best;
  if (best && best.kind !== 'chair' && best.kind !== 'atm') tut.next(1);
  const p = $('prompt');
  if (best && !ui.isOpen() && !tbar.active()) { p.innerHTML = `<kbd>E</kbd>${S.esc(best.label)}`; p.style.setProperty('--acc', S.GAME_COLORS[best.kind] || '#e8bd68'); p.classList.remove('hidden'); }
  else if (me.seat && joined && !ui.isOpen() && !tbar.active()) { p.innerHTML = `<kbd>W</kbd>Stand up`; p.style.setProperty('--acc', '#e8bd68'); p.classList.remove('hidden'); }
  else p.classList.add('hidden');
}
// ---- live labels over the games + minimap
let hudT = 0, mapT = 0;
const GC = S.GAME_COLORS;
const KIND_MAP = { bj: [GC.bj, 'B'], roulette: [GC.roulette, 'R'], crash: [GC.crash, 'C'], slot: [GC.slot, 'S'], plinko: [GC.plinko, 'P'], dice: [GC.dice, 'D'], wheel: [GC.wheel, 'W'], atm: [GC.atm, '$'] };
function hudMap(now) {
  if (now - hudT > 400) {
    hudT = now;
    const rl = state.rl, bj = state.bj, sec = st => Math.max(0, Math.ceil((st.endAt - now) / 1000));
    if (rl) W.setLabel('rl', rl.phase === 'bet' ? 'BETS OPEN · ' + sec(rl) + 's' : rl.phase === 'spin' ? 'SPINNING...' : 'RESULT: ' + rl.result, rl.phase === 'bet' ? 'Press E to bet' : rl.phase === 'spin' ? 'No more bets' : 'Next round soon', rl.phase === 'show' ? GC.bj : GC.roulette);
    if (bj) { const used = bj.seats.filter(Boolean).length; W.setLabel('bj', used === 4 ? 'TABLE FULL' : 'SEATS ' + (4 - used) + '/4 FREE', bj.phase === 'idle' ? 'Press E to join' : bj.phase === 'bet' ? 'Betting: ' + sec(bj) + 's' : bj.phase === 'done' ? 'Hand over' : 'Hand in progress', GC.bj); }
    W.setLabel('slots', 'SLOT MACHINES', 'Walk up to any machine · press E', GC.slot);
    W.setLabel('dice0', 'DICE', 'Press E to throw', GC.dice); W.setLabel('dice1', 'DICE', 'Press E to throw', GC.dice);
    W.setLabel('pk0', 'PLINKO', 'Press E to drop', GC.plinko); W.setLabel('pk1', 'PLINKO', 'Press E to drop', GC.plinko);
  }
  if (now - mapT < 100) return; mapT = now;
  const c = document.getElementById('minimap'), g = c.getContext('2d'), sx = c.width / (ROOM.x1 - ROOM.x0), sz = c.height / (ROOM.z1 - ROOM.z0);
  const X = x => (x - ROOM.x0) * sx, Z = z => (z - ROOM.z0) * sz;
  g.clearRect(0, 0, c.width, c.height);
  g.strokeStyle = 'rgba(245,200,74,.35)'; g.strokeRect(1, 1, c.width - 2, c.height - 2);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 11px Segoe UI';
  for (const it of W.interact) { const k = KIND_MAP[it.kind]; if (!k) continue; g.fillStyle = k[0]; g.beginPath(); g.arc(X(it.x), Z(it.z), it.kind === 'slot' ? 4 : 8, 0, 7); g.fill(); if (it.kind !== 'slot') { g.fillStyle = '#1a0a05'; g.fillText(k[1], X(it.x), Z(it.z) + 1); } }
  g.fillStyle = 'rgba(160,220,255,.7)'; g.beginPath(); g.arc(X(0), Z(3.6), 9, 0, 7); g.fill();
  for (const a of avatars.values()) { g.fillStyle = a.color; g.beginPath(); g.arc(X(a.tx), Z(a.tz), 4, 0, 7); g.fill(); }
  g.save(); g.translate(X(me.x), Z(me.z)); g.rotate(-me.yaw); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.stroke(); g.restore();
}
function openPanel(kind, idx) {
  snd.init(); snd.play('open');
  ui.open(kind, idx);
  for (const k in keys) keys[k] = false;
  if (document.pointerLockElement) document.exitPointerLock();
  updateResume();
}
function tryInteract() {
  if (!nearest) return;
  hands.play('interact');
  const it = nearest;
  if (it.kind === 'chair') { sit(W.seats[it.idx]); return; }
  if (it.kind !== 'atm') tut.next(2);
  snd.init();
  if (it.kind === 'slot') { sit(W.slots[it.idx].seat, 0.1); tbar.open('slot', it.idx); return; }
  if (it.kind === 'dice') { tbar.open('dice'); return; }
  if (it.kind === 'bj') {
    const free = W.bjSeats.map((s, i) => [i, Math.hypot(s.x - me.x, s.z - me.z)]).filter(([i]) => !(state.bj.seats[i])).sort((a, b) => a[1] - b[1])[0];
    if (!free) { toast('The blackjack table is full.'); return; }
    tbar.open('bj'); send({ t: 'bj_sit', seat: free[0] }); return;
  }
  openPanel(it.kind === 'wheel' ? 'rewards' : it.kind, it.idx);
}

// ------------------------------------------------------------------ network
let ws = null;
const state = { rl: null, bj: null, cr: { phase: null } };
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
const ui = createUI({
  send, state, snd,
  myId: () => me.id, coins: () => me.coins, localNow: () => performance.now(),
  profile: () => prof, shop: () => shopCatalog, wheel: () => wheelPrizes,
  players: () => [{ name: me.name, color: me.color, lvl: prof.lvl, me: true }, ...[...avatars.values()].map(a => ({ name: a.name, color: a.color, lvl: a.lvl }))],
  friends: () => friendList, where: () => (nearest ? nearest.label.replace(/^(Play|Sit at|Spin|Talk to) (the )?/, '') : 'the casino'),
  isMuted, setMuted, options: () => opts, saveOptions,
  onClose: () => { updateResume(); lock(); },
  logout: () => { leaving = true; send({ t: 'logout', token: localStorage.getItem('ga_token') }); localStorage.removeItem('ga_token'); joined = false; setTimeout(() => location.reload(), 200); },
});
function banner(text, cls = 'info', sub = '') { const d = document.createElement('div'); d.className = cls; d.innerHTML = S.esc(text) + (sub ? '<small>' + S.esc(sub) + '</small>' : ''); document.getElementById("banner").replaceChildren(d); setTimeout(() => d.remove(), 2700); }
const tbar = createTableBar({ banner, state, send, snd, myId: () => me.id, now: () => performance.now(), stand: () => stand(), nearDice: () => W.dice.some(t => Math.hypot(t.x - me.x, t.z - me.z) < 3.4) });
const spot = (kind, idx) => W.interact.find(i => i.kind === kind && (idx == null || i.idx === idx));
const WHEEL_POS = spot('roulette'), BJ_POS = spot('bj'), CRASH_POS = { x: 0, z: -21 }, PRIZE_POS = spot('wheel');
W.onWheelTick = () => snd.play('reelTick', PRIZE_POS);

function toast(text, big) {
  const d = document.createElement('div'); d.textContent = text; if (big) d.className = 'big';
  $('toasts').append(d); setTimeout(() => d.remove(), 4600);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
}
function chatLine(name, color, text) {
  const d = document.createElement('div');
  d.innerHTML = name ? `<b style="color:${color}">${S.esc(name)}:</b> ${S.esc(text)}` : `<i>${S.esc(text)}</i>`;
  $('chatlog').append(d);
  while ($('chatlog').children.length > 8) $('chatlog').firstChild.remove();
  setTimeout(() => { d.style.transition = 'opacity 1.5s'; d.style.opacity = 0; }, 20000);
}
function setCoins(c) {
  const up = c > me.coins;
  if (c !== me.coins && joined) tut.next(3);
  me.coins = c; $('coinval').textContent = c.toLocaleString();
  if (up) { const el = $('coins'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
}
function renderHud() {
  $('pname').textContent = me.name;
  $('plvl').textContent = 'Lv. ' + prof.lvl;
  $('pxp').style.width = Math.max(0, Math.min(100, (prof.xp - prof.xpPrev) / Math.max(1, prof.xpNext - prof.xpPrev) * 100)) + '%';
  $('chdot').classList.toggle('hidden', !prof.ch.some(c => c.done && !c.claimed));
  $('rwdot').classList.toggle('hidden', !prof.daily.ready);
  $('pcount').textContent = 1 + avatars.size;
  const g = $('pface').getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(faceTexture('happy').image, 0, 0, 48, 48);
}
function addRemote(p) {
  if (avatars.has(p.id)) return;
  const av = makeAvatar(p.color, p.name, p.lvl, p.x, p.z, p.ry, p.eq);
  av.id = p.id;
  avatars.set(p.id, av);
}
function setRl(m, now) {
  const prev = state.rl;
  state.rl = { ...m, endAt: now + m.left };
  const rl = W.roulette;
  if (m.phase === 'spin' && (!prev || prev.phase !== 'spin' || rl.phase !== 'spin')) {
    rl.spinAt = now - (8000 - m.left);
    if (prev && m.left > 6000) snd.play('ballRoll', WHEEL_POS, 7.6 - (8000 - m.left) / 1000);
  }
  if (prev && m.bets.length > prev.bets.length) { snd.play('chip', WHEEL_POS); if (m.bets.filter(b => b[0] === me.id).length > prev.bets.filter(b => b[0] === me.id).length) hands.play('chip'); }
  rl.phase = m.phase; rl.result = m.result;
  if (m.phase === 'show') rl.last = m.result;
  else if (m.phase === 'bet' && rl.last == null && m.history && m.history.length) rl.last = m.history[0];
  W.rlChips(m.bets);
}
function setCr(m, now) {
  const prev = state.cr;
  state.cr = { ...m, endAt: now + m.left, runAt: now - m.el };
  if (prev && prev.phase === 'run' && m.phase === 'crashed') { snd.crashHum(false); snd.play('boom', ui.isOpen() ? null : CRASH_POS); }
  if (m.phase !== 'run') snd.crashHum(false);
  if (prev && prev.bets && m.bets.some(b => b[0] === me.id) && !prev.bets.some(b => b[0] === me.id)) hands.play('chip');
}
const cardCount = st => (st.dealer || []).length + (st.seats || []).reduce((s, x) => s + (x ? x.cards.length : 0), 0);
function setBj(m, now) {
  const prev = state.bj;
  const mine = m.seats.findIndex(s => s && s.id === me.id);
  state.bj = { ...m, endAt: now + m.left }; W.bjShow(m, mine);
  const unusedMine = m.seats.findIndex(s => s && s.id === me.id), was = prev ? prev.seats.findIndex(s => s && s.id === me.id) : -1;
  if (mine >= 0 && was < 0) sit(W.bjSeats[mine]);
  if (mine < 0 && was >= 0 && me.seat === W.bjSeats[was]) stand(true);
  W.bjBets(m);
  if (prev) {
    const added = cardCount(m) - cardCount(prev);
    for (let i = 0; i < Math.min(added, 8); i++) setTimeout(() => snd.play('card', BJ_POS), 60 + i * 230);
    if (m.dealer.length === prev.dealer.length && m.dealer[1] !== prev.dealer[1] && prev.dealer[1] === '??') snd.play('card', BJ_POS);
    if (m.seats.some((s, i) => s && s.bet && !(prev.seats[i] && prev.seats[i].bet))) snd.play('chip', BJ_POS);
    if (mine >= 0 && m.seats[mine].bet && !(prev.seats[mine] && prev.seats[mine].bet)) hands.play('chip');
  }
}
const winLevel = (win, bet) => win >= bet * 20 ? 3 : win >= bet * 4 ? 2 : 1;

function handle(m) {
  const now = performance.now();
  switch (m.t) {
    case 'welcome':
      for (const av of avatars.values()) removeAvatar(av);
      avatars.clear();
      me.id = m.id; me.name = m.name; me.color = m.color || me.color; setCoins(m.coins); joined = true; snd.play('chime');
      shopCatalog = m.shop || {}; wheelPrizes = m.wheel || [];
      for (const p of m.players) addRemote(p);
      state.rl = null; state.bj = null;
      setRl(m.rl, now); setBj(m.bj, now); setCr(m.cr, now); W.drawLeaderboard(m.lb);
      $('start').classList.add('hidden'); $('hud').classList.remove('hidden');
      if (!me.av) { me.av = makeAvatar(me.color, null, 0, me.x, me.z); me.av.root.visible = false; }
      hands.setSleeve(0x3a2450);
      if (reconnecting) { reconnecting = false; $('reconnect').classList.add('hidden'); toast('Rejoined! Your coins and items are safe.', true); }
      renderHud(); applyOptions(); updateResume();
      if (!localStorage.getItem('ga_tut') && !tut.step) tut.start();
      lock();
      break;
    case 'profile':
      prof = m; renderHud();
      if (me.av) me.av.setLook(m.eq);
      break;
    case 'friends': friendList = m.list; break;
    case 'look': { const av = m.id === me.id ? me.av : avatars.get(m.id); if (av) av.setLook(m.eq); break; }
    case 'lvl': { const av = avatars.get(m.id); if (av) { av.lvl = m.lvl; av.root.remove(av.tag); av.tag = nameTag(av.name, av.color, m.lvl); av.tag.visible = opts.names; av.root.add(av.tag); } break; }
    case 'levelup': toast(`LEVEL UP! You are now level ${m.lvl} (+${(m.lvl * 100).toLocaleString()} coins)`, true); snd.play('fanfare'); hands.play('Cheer'); break;
    case 'auth': if (m.token) localStorage.setItem('ga_token', m.token); localStorage.setItem('ga_name', m.name); break;
    case 'auth_fail':
      if (reconnecting) { reconnecting = false; location.reload(); return; }
      if (m.expired) { localStorage.removeItem('ga_token'); showLogin(); }
      $('status').textContent = m.msg; setBusy(false); break;
    case 'kicked': leaving = true; joined = false; toast(m.msg, true); $('status').textContent = m.msg; $('start').classList.remove('hidden'); break;
    case 'join': addRemote(m.p); renderHud(); snd.play('chime'); break;
    case 'leave': { const av = avatars.get(m.id); if (av) { removeAvatar(av); avatars.delete(m.id); } renderHud(); break; }
    case 'pp':
      for (const [id, x, y, z, ry, an] of m.p) { const av = avatars.get(id); if (av) { av.tx = x; av.ty = y; av.tz = z; av.try = ry; av.an = an; } }
      break;
    case 'coins': setCoins(m.coins); break;
    case 'chat': if (opts.chatOff || isMuted(m.name)) break; chatLine(m.name, m.color, m.text); snd.play('pop'); break;
    case 'toast': toast(m.text, m.big); snd.play(m.big ? 'fanfare' : 'ding'); break;
    case 'err': if (!ui.isOpen()) toast(m.msg); snd.play('err'); break;
    case 'emote': emote(m.id === me.id ? me.av : avatars.get(m.id), m.a); if (m.id === me.id && !hands.anim) hands.play(m.a); break;
    case 'lb': W.drawLeaderboard(m.lb); break;
    case 'bought': snd.play('cashout'); hands.play('Cheer'); break;
    case 'claimed': snd.play('win', null, 2); toast(`Challenge reward: +${m.reward.toLocaleString()} coins`, true); break;
    case 'wheel_spin': W.wheelSpin(m.idx); break;
    case 'wheel_res': setTimeout(() => snd.play('win', null, m.prize >= 2500 ? 3 : 2), 5600); break;
    case 'slot': {
      W.slotSpin(m.m, m.reels, m.win);
      const p = spot('slot', m.m), mine = m.id === me.id;
      if (mine) hands.play('chip');
      snd.play('lever', p);
      for (let t = 300; t < 2000; t += 90) setTimeout(() => snd.play('reelTick', p), t);
      [1100, 1550, 2000].forEach(t => setTimeout(() => snd.play('reelStop', p), t));
      setTimeout(() => { if (m.win) snd.play('win', mine ? null : p, winLevel(m.win, m.win / m.mult)); else if (mine) snd.play('lose'); }, 2100);
      break;
    }
    case 'pk': {
      const av = avatars.get(m.id), mine = m.id === me.id, p = spot('plinko', m.b);
      if (mine) hands.play('chip');
      W.plinkoDrop(m.b, m.path, mine ? me.color : av ? av.color : '#fff');
      for (let i = 0; i < 12; i++) setTimeout(() => snd.play('peg', mine && ui.isOpen() ? null : p, i), 300 + (i + 1) * S.PK_STEP * 1000);
      setTimeout(() => { snd.play('pegLand', p); if (mine) snd.play(m.mult >= 2 ? 'win' : m.mult >= 1 ? 'cashout' : 'lose', null, m.mult >= 10 ? 3 : 1); }, 300 + 12.5 * S.PK_STEP * 1000);
      break;
    }
    case 'dice': { const av = avatars.get(m.id); if (av) { W.diceThrow(av.tx, av.tz, m.roll); snd.play('dice', { x: av.tx, z: av.tz }); } break; }
    case 'dice_res': W.diceThrow(me.x, me.z, m.roll); hands.play('interact'); snd.play('dice'); setTimeout(() => snd.play(m.won ? 'win' : 'lose', null, m.mult >= 5 ? 2 : 1), 850); break;
    case 'rl_res': setTimeout(() => banner(m.win ? 'YOU WON +' + m.win.toLocaleString() : 'YOU LOST ' + m.bet.toLocaleString(), m.win ? 'win' : 'lose', 'Roulette: ' + m.n), 200); setTimeout(() => snd.play(m.win ? 'win' : 'lose', null, m.win ? winLevel(m.win, m.bet) : 1), 200); break;
    case 'bj_res': snd.play(m.win > m.bet ? 'win' : m.win ? 'chip' : 'lose', null, m.result === 'Blackjack!' ? 2 : 1); if (m.win > m.bet) npcs[0].playEmote('Clap'); break;
    case 'cr_res': banner(m.win ? 'CASHED OUT +' + m.win.toLocaleString() : 'CRASHED', m.win ? 'win' : 'lose', m.mult.toFixed(2) + 'x'); if (m.win) snd.play('cashout'); break;
    case 'rl': setRl(m, now); break;
    case 'bj': setBj(m, now); break;
    case 'cr': setCr(m, now); break;
  }
  ui.onMsg(m); tbar.onMsg(m);
}

// Opens the connection (once) and sends a login / resume message.
let pending = null;
function serverUrl() {
  const server = String(window.GA_SERVER || '').trim().replace(/\/+$/, '');
  return server ? server.replace(/^http/, 'ws') + '/ws' : (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
}
function connect(msg) {
  if (!reconnecting) { $('status').textContent = 'Connecting...'; setBusy(true); }
  if (ws && ws.readyState === 1) { send(msg); return; }
  pending = msg;
  ws = new WebSocket(serverUrl());
  ws.onopen = () => { send(pending); };
  ws.onmessage = e => { try { handle(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = () => {
    ws = null; setBusy(false);
    if ((joined || reconnecting) && !leaving) startReconnect();
    else if (!joined && !/somewhere else/.test($('status').textContent)) $('status').textContent = 'Could not reach the casino server. If it is hosted online it may be waking up: wait a minute and try again.';
  };
}
let rcTries = 0;
function startReconnect() {
  const token = localStorage.getItem('ga_token');
  if (!token) { location.reload(); return; }
  if (!reconnecting) { reconnecting = true; rcTries = 0; joined = false; $('reconnect').classList.remove('hidden'); if (document.pointerLockElement) document.exitPointerLock(); }
  rcTries++;
  $('rcmsg').textContent = rcTries > 1 ? `Still trying (attempt ${rcTries})... The server may be restarting.` : 'Lost connection to the casino. Trying again.';
  if (rcTries > 40) { $('rcmsg').textContent = 'Could not reconnect. Reload the page to try again.'; return; }
  setTimeout(() => connect({ t: 'resume', token, color: me.color }), Math.min(5000, 1000 + rcTries * 500));
}
function setBusy(b) { for (const id of ['btnLogin', 'btnCreate', 'btnResume']) $(id).disabled = b; }

// ------------------------------------------------------------------ start screen
const COLORS = ['#e5484d', '#f5a524', '#f5d90a', '#46a758', '#12a594', '#3e63dd', '#8e4ec6', '#d6409f', '#f0f0f0', '#555555'];
let pick = localStorage.getItem('ga_color') || COLORS[Math.floor(Math.random() * COLORS.length)];
for (const c of COLORS) {
  const i = document.createElement('i'); i.style.background = c; if (c === pick) i.className = 'on';
  i.onclick = () => { pick = c; document.querySelectorAll('#colors i').forEach(x => x.className = ''); i.className = 'on'; };
  $('colors').append(i);
}
$('name').value = localStorage.getItem('ga_name') || '';
function showLogin() { $('welcomeback').classList.add('hidden'); $('loginform').classList.remove('hidden'); }
function login(create) {
  snd.init(); leaving = false;
  const name = $('name').value.trim(), pass = $('pass').value;
  if (name.length < 3) { $('status').textContent = 'Name must be at least 3 characters.'; return; }
  if (pass.length < 4) { $('status').textContent = 'Password must be at least 4 characters.'; return; }
  localStorage.setItem('ga_color', pick);
  connect({ t: 'login', name, pass, create, color: pick });
  $('pass').value = '';
}
$('btnLogin').onclick = () => login(false);
$('btnCreate').onclick = () => login(true);
$('pass').addEventListener('keydown', e => { if (e.key === 'Enter') login(false); });
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') $('pass').focus(); });
$('btnResume').onclick = () => { snd.init(); leaving = false; connect({ t: 'resume', token: localStorage.getItem('ga_token'), color: localStorage.getItem('ga_color') }); };
$('switchacct').onclick = e => { e.preventDefault(); localStorage.removeItem('ga_token'); $('name').value = ''; showLogin(); };
if (localStorage.getItem('ga_token')) {
  $('wbname').textContent = localStorage.getItem('ga_name') || '';
  $('loginform').classList.add('hidden'); $('welcomeback').classList.remove('hidden');
}

// ------------------------------------------------------------------ main loop
let last = performance.now(), posT = 0, crT = 0;
const tmpV = new THREE.Vector3();
function angLerp(a, b, k) { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * k; }
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (joined) movePlayer(dt);

  posT += dt;
  if (joined && posT > 0.066) { posT = 0; send({ t: 'pos', x: me.x, y: me.y, z: me.z, ry: me.yaw, an: me.an }); }

  // other players
  const k = 1 - Math.exp(-12 * dt);
  for (const av of avatars.values()) {
    av.root.position.x += (av.tx - av.root.position.x) * k;
    av.root.position.y += (av.ty - av.root.position.y) * k;
    av.root.position.z += (av.tz - av.root.position.z) * k;
    av.ry = angLerp(av.ry, av.try, k);
    av.root.rotation.y = av.ry + Math.PI;
  }
  if (me.av) { me.av.root.position.set(me.x, me.y, me.z); me.av.root.rotation.y = me.yaw + Math.PI; me.av.an = me.an; me.av.root.visible = me.third; }
  for (const av of [...avatars.values(), ...npcs, ...(me.av ? [me.av] : [])]) {
    av.state = av.an || 0; av.update(dt);
    if (av.bubble && now > av.bubbleUntil) { av.root.remove(av.bubble); av.bubble = null; }
  }

  // camera (third person stops before walls and props)
  if (camera.fov !== opts.fov) { camera.fov = opts.fov; camera.updateProjectionMatrix(); hands.setFov(camera.fov, camera.aspect); }
  const eyeY = me.seat ? me.y + EYE - 0.42 : me.y + EYE;
  const eye = tmpV.set(me.x, eyeY, me.z);
  if (me.third) {
    const fx = -Math.sin(me.yaw) * Math.cos(me.pitch), fz = -Math.cos(me.yaw) * Math.cos(me.pitch), fy = Math.sin(me.pitch);
    let back = 0.3;
    while (back < 3.2) { const nb = back + 0.1; if (blocked(eye.x - fx * nb, eye.z - fz * nb, 0.15)) break; back = nb; }
    camera.position.set(eye.x - fx * back, Math.max(0.3, Math.min(ROOM.h - 0.3, eye.y - fy * back + 0.35)), eye.z - fz * back);
  } else camera.position.copy(eye);
  camera.rotation.set(me.pitch, me.yaw, 0);
  snd.listener(me.x, me.z, me.yaw);
  if (joined && state.cr.phase === 'run') snd.crashHum(true, S.crMult(now - state.cr.runAt), ui.kind() === 'crash' ? null : CRASH_POS);

  crT += dt;
  if (crT > 0.05) { crT = 0; S.drawCrash(W.crashCanvas.g, 1024, 512, state.cr, now); W.crashCanvas.t.needsUpdate = true; }
  W.update(dt, now);
  findInteract(); hudMap(now);
  W.highlight(nearest, now);
  ui.tick(now); tbar.tick(now);
  hands.update(dt, Math.hypot(me.vx, me.vz) > 0.5 && !me.seat, Math.hypot(me.vx, me.vz));

  renderer.clear();
  renderer.render(scene, camera);
  if (joined && opts.hands && !me.third) { renderer.clearDepth(); renderer.render(hands.scene, hands.cam); }
}
requestAnimationFrame(frame);

window.__ga = { me, W, state, avatars, ui, send, scene, camera, renderer, snd, hands, npcs, sit, stand, opts }; // for testing from the console
