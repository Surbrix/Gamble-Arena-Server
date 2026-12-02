// Builds the 3D casino floor and animates the machines/tables everyone can see.
import * as THREE from 'three';
import * as S from './shared.js';

export const ROOM = { x0: -30, x1: 30, z0: -22, z1: 22, h: 7 };

const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0, ...o });
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (draw) draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return { c, g, t };
}
function neon(text, w, h, color, font) {
  return canvasTex(w, h, (g) => {
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font;
    g.shadowColor = color; g.shadowBlur = h * 0.25; g.fillStyle = color;
    for (let i = 0; i < 3; i++) g.fillText(text, w / 2, h / 2);
    g.shadowBlur = 0; g.fillStyle = '#fff8ee'; g.fillText(text, w / 2, h / 2);
  });
}
const basic = (map, o = {}) => new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false, ...o });

export function buildWorld(scene) {
  const W = { colliders: [], interact: [], slots: [], plinko: [], dice: [], updaters: [] };
  const box = (w, h, d, mat, x, y, z, parent = scene) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); parent.add(m); return m; };
  const cyl = (rt, rb, h, mat, x, y, z, seg = 24, parent = scene) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat); m.position.set(x, y, z); parent.add(m); return m; };
  const solidBox = (x0, x1, z0, z1) => W.colliders.push({ t: 'box', x0, x1, z0, z1 });
  const solidCircle = (x, z, r) => W.colliders.push({ t: 'circle', x, z, r });

  const gold = M(0xd4a440, { metalness: 0.85, roughness: 0.3 });
  // Real CC0 textures (see assets/CREDITS.txt)
  const TL = new THREE.TextureLoader();
  const tex = (u, rep, srgb = true) => { const t = TL.load(u); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const darkWood = M(0xb9835d, { map: tex('assets/walnut.jpg', 1), roughness: 0.38 });
  const feltN = tex('assets/felt_normal.jpg', 10, false);
  const felt = M(0x14693a, { map: tex('assets/felt_color.jpg', 10), normalMap: feltN, roughnessMap: tex('assets/felt_rough.jpg', 10, false), roughness: 1 });
  const marble = M(0xffffff, { map: tex('assets/marble.jpg', 1), roughness: 0.18, metalness: 0 });
  const velvet = M(0x9a1622, { roughness: 0.85 });

  // Floating text labels (live status over each game). W.setLabel(id, line1, line2, color); line1 = null hides it.
  const labels = {};
  W.addLabel = (id, x, y, z, w = 2.8, h = 0.7) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, fog: false, transparent: true }));
    s.scale.set(w, h, 1); s.position.set(x, y, z); s.visible = false; scene.add(s);
    labels[id] = { s, c, t, key: '' };
  };
  W.setLabel = (id, l1, l2 = '', color = '#f5d27a') => {
    const L = labels[id]; if (!L) return;
    const key = l1 + '|' + l2 + '|' + color; if (key === L.key) return; L.key = key;
    if (l1 == null) { L.s.visible = false; return; }
    L.s.visible = true;
    const g = L.c.getContext('2d'), w = L.c.width, h = L.c.height;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(22,9,14,.88)'; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 26); g.fill();
    g.strokeStyle = color; g.lineWidth = 4; g.stroke();
    g.fillStyle = color; g.fillRect(28, 4, w - 56, 6);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color;
    g.font = `800 ${l2 ? h * 0.38 : h * 0.5}px Inter, "Segoe UI", sans-serif`; g.fillText(l1, w / 2, l2 ? h * 0.38 : h / 2);
    if (l2) { g.fillStyle = '#f5f2ea'; g.font = `600 ${h * 0.24}px Inter, "Segoe UI", sans-serif`; g.fillText(l2, w / 2, h * 0.75); }
    L.t.needsUpdate = true;
  };

  // Red velvet casino chair with gold frame. ry = the way the person sitting in it faces (yaw: 0 = facing -z).
  W.seats = [];
  function chair(x, z, ry, { sittable = true, label = 'Sit', solid = true } = {}) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
    box(0.56, 0.12, 0.52, velvet, 0, 0.47, 0, g);                      // cushion
    box(0.6, 0.05, 0.56, gold, 0, 0.4, 0, g);                          // seat frame
    const back = box(0.56, 0.7, 0.1, velvet, 0, 0.9, 0.25, g); back.rotation.x = -0.08;
    box(0.62, 0.06, 0.12, gold, 0, 1.27, 0.27, g);                     // top rail
    for (const sx of [-0.3, 0.3]) { box(0.06, 0.26, 0.48, velvet, sx, 0.62, 0.02, g); box(0.07, 0.03, 0.5, gold, sx, 0.76, 0.02, g); }
    for (const [lx, lz] of [[-0.24, -0.2], [0.24, -0.2], [-0.24, 0.22], [0.24, 0.22]]) box(0.05, 0.4, 0.05, gold, lx, 0.2, lz, g);
    if (solid) solidCircle(x, z, 0.32);
    const seat = { x, z, ry, y: 0.5, idx: W.seats.length };
    W.seats.push(seat);
    // stand-up spot: in front of the chair
    seat.fx = x - Math.sin(ry) * 0.75; seat.fz = z - Math.cos(ry) * 0.75;
    if (sittable) W.interact.push({ x: seat.fx, z: seat.fz, r: 1.1, kind: 'chair', idx: seat.idx, label });
    return seat;
  }
  // Yaw that faces from (x,z) toward (tx,tz)
  const faceTo = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));

  // ---------------- room
  // Calm casino carpet (2026-12-02): deep wine with a soft tonal lattice + small gold flecks, so the games stand out instead of the floor.
  const carpet = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#5e1522'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,.07)' : 'rgba(255,220,200,.035)'; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.strokeStyle = 'rgba(30,4,10,.45)'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w, h / 2); g.lineTo(w / 2, h); g.lineTo(0, h / 2); g.closePath(); g.stroke();
    g.strokeStyle = 'rgba(232,189,104,.16)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(w / 2, 22); g.lineTo(w - 22, h / 2); g.lineTo(w / 2, h - 22); g.lineTo(22, h / 2); g.closePath(); g.stroke();
    g.fillStyle = 'rgba(232,189,104,.45)'; for (const [x, y] of [[w / 2, h / 2], [0, 0], [w, 0], [0, h], [w, h]]) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
  }, [20, 14.7]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 44), M(0x9a8a8a, { map: carpet.t, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);

  const wallTex = canvasTex(256, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#2c1410'); gr.addColorStop(.5, '#4a2418'); gr.addColorStop(1, '#2c1410');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 4; g.strokeRect(14, 14, w - 28, h - 28);
    g.strokeStyle = 'rgba(212,164,64,.35)'; g.lineWidth = 2; g.strokeRect(22, 22, w - 44, h - 44);
  }, [1, 1]);
  const wallMat = (len) => { const t = wallTex.t.clone(); t.needsUpdate = true; t.repeat.set(len / 3, 7 / 3); return M(0xffffff, { map: t, roughness: 0.6 }); };
  const walls = [[0, ROOM.z0, 60, 0], [0, ROOM.z1, 60, Math.PI], [ROOM.x0, 0, 44, Math.PI / 2], [ROOM.x1, 0, 44, -Math.PI / 2]];
  for (const [x, z, len, ry] of walls) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, ROOM.h), wallMat(len));
    m.position.set(x, ROOM.h / 2, z); m.rotation.y = ry; scene.add(m);
    for (const y of [0.15, 1.1, 6.85]) { const t = box(len, y < 0.2 ? 0.3 : 0.08, 0.08, y < 0.2 ? darkWood : gold, x, y, z); t.rotation.y = ry; t.translateZ(0.04); }
  }
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(60, 44), M(0x3a1c1c, { roughness: 1 }));
  ceiling.rotation.x = Math.PI / 2; ceiling.position.y = ROOM.h; scene.add(ceiling);
  const glow = new THREE.MeshBasicMaterial({ color: 0x9a7444, toneMapped: false });
  for (let x = -24; x <= 24; x += 12) box(0.12, 0.05, 40, glow, x, ROOM.h - 0.03, 0);
  for (let z = -18; z <= 18; z += 9) box(56, 0.05, 0.12, glow, 0, ROOM.h - 0.03, z);

  // ---------------- lights
  scene.add(new THREE.HemisphereLight(0xffe6c4, 0x4a1a14, 1.45));
  scene.add(new THREE.AmbientLight(0xfff0e0, 0.35));
  const chandelier = (x, z, power = 60) => {
    const g = new THREE.Group(); g.position.set(x, 6.1, z); scene.add(g);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.05, 8, 40), gold); ring.rotation.x = Math.PI / 2; g.add(ring);
    const ring2 = ring.clone(); ring2.scale.setScalar(0.55); ring2.position.y = -0.35; g.add(ring2);
    box(0.04, 0.9, 0.04, gold, 0, 0.45, 0, g);
    const bulb = new THREE.MeshBasicMaterial({ color: 0xfff1c8, toneMapped: false });
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; const b = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), bulb); b.position.set(Math.cos(a) * 0.9, 0.05, Math.sin(a) * 0.9); g.add(b); }
    for (let i = 0; i < 18; i++) { const a = Math.random() * 6.28, r = Math.random() * 0.8; const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.05), bulb); cr.position.set(Math.cos(a) * r, -0.2 - Math.random() * 0.5, Math.sin(a) * r); g.add(cr); }
    const l = new THREE.PointLight(0xffd9a0, power, 26, 1.6); l.position.set(x, 5.4, z); scene.add(l);
  };
  chandelier(-9, -4); chandelier(9, -4); chandelier(0, 10, 50); chandelier(0, -15, 45);
  for (const [x, z] of [[-24, -8], [-24, 9], [24, -6], [22, 12]]) { const l = new THREE.PointLight(0xffc890, 35, 20, 1.6); l.position.set(x, 5.5, z); scene.add(l); }

  // ---------------- signs
  const mainSign = neon('GAMBLE ARENA', 1024, 160, '#ff3048', '900 110px "Segoe UI", sans-serif');
  const ms = new THREE.Mesh(new THREE.PlaneGeometry(11, 1.7), basic(mainSign.t)); ms.position.set(0, 6.15, ROOM.z0 + 0.06); scene.add(ms);
  const sign = (text, color, x, z, ry, w = 6) => {
    const n = neon(text, 768, 128, color, '800 86px "Segoe UI", sans-serif');
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 6), basic(n.t)); m.position.set(x, 5.2, z); m.rotation.y = ry; scene.add(m);
  };
  const GC = S.GAME_COLORS;
  sign('SLOTS', GC.slot, ROOM.x0 + 0.06, 0, Math.PI / 2);
  sign('PLINKO', GC.plinko, ROOM.x1 - 0.06, -6, -Math.PI / 2, 5);
  sign('DICE', GC.dice, ROOM.x1 - 0.06, 8.5, -Math.PI / 2, 4);
  sign('BAR', '#ff7ad9', 21, ROOM.z1 - 0.06, Math.PI, 3.5);
  // Hanging two-sided neon signs over the big tables, so new players can spot each game from the door.
  const hangSign = (text, color, x, z, w = 4.2, y = 4.35) => {
    const n = neon(text, 768, 128, color, '800 86px "Segoe UI", sans-serif');
    const g = new THREE.Group(); g.position.set(x, y, z); scene.add(g);
    for (const ry of [0, Math.PI]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 6), basic(n.t)); m.rotation.y = ry; m.position.z = ry ? -0.03 : 0.03; g.add(m); }
    box(w + 0.2, w / 6 + 0.12, 0.04, M(0x14060a, { roughness: 0.6 }), 0, 0, 0, g);
    for (const sx of [-w / 2 + 0.3, w / 2 - 0.3]) box(0.02, ROOM.h - y, 0.02, gold, sx, (ROOM.h - y) / 2, 0, g);
  };
  hangSign('ROULETTE', GC.roulette, -9, -4);
  hangSign('BLACKJACK', GC.bj, 9, -4.6, 4.6);
  // Colored light pools: each game glows in its own color (the light guides you to it).
  const glowPool = (color, x, z, power = 16, dist = 9, y = 3.4) => {
    const l = new THREE.PointLight(new THREE.Color(color), power, dist, 1.8); l.position.set(x, y, z); scene.add(l);
    const t = canvasTex(128, 128, (g, w) => { const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, color + '55'); gr.addColorStop(1, color + '00'); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
    const d = new THREE.Mesh(new THREE.PlaneGeometry(dist * 0.75, dist * 0.75), new THREE.MeshBasicMaterial({ map: t.t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    d.rotation.x = -Math.PI / 2; d.position.set(x, 0.012, z); scene.add(d);
  };
  glowPool(GC.roulette, -9, -4, 18, 10); glowPool(GC.bj, 9, -4.6, 18, 10);
  glowPool(GC.slot, ROOM.x0 + 3, -9, 14, 11); glowPool(GC.slot, ROOM.x0 + 3, 9, 14, 11);
  glowPool(GC.crash, 0, -17.5, 16, 10); glowPool(GC.plinko, ROOM.x1 - 2.5, -6, 14, 9); glowPool(GC.dice, ROOM.x1 - 4.5, 8.7, 14, 9);

  // ---------------- slot machines (west wall)
  const slotZ = [-15, -11, -7, -3, 3, 7, 11, 15];
  const cabColors = [0x4a1458, 0x14385a, 0x5a1420, 0x145a34];
  const topper = canvasTex(512, 160, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#ffdf6b'); gr.addColorStop(1, '#c47a12');
    g.fillStyle = '#1a0612'; g.fillRect(0, 0, w, h);
    g.font = '900 92px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = gr; g.shadowColor = '#ffb030'; g.shadowBlur = 20;
    g.fillText('LUCKY 7s', w / 2, h / 2 + 4);
  });
  slotZ.forEach((z, i) => {
    const g = new THREE.Group(); g.position.set(ROOM.x0 + 1.4, 0, z); g.rotation.y = Math.PI / 2; scene.add(g);
    const cab = M(cabColors[i % 4], { metalness: 0.5, roughness: 0.35 });
    box(1.2, 1.0, 0.9, cab, 0, 0.5, 0, g);
    box(1.2, 1.15, 0.7, cab, 0, 1.57, -0.1, g);
    box(1.26, 0.06, 0.96, gold, 0, 1.02, 0, g);
    const tp = box(1.2, 0.5, 0.75, M(0x1a0612), 0, 2.4, -0.08, g);
    const tf = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.36), basic(topper.t)); tf.position.set(0, 2.4, 0.3); g.add(tf);
    for (const x of [-0.61, 0.61]) box(0.05, 2.7, 0.05, gold, x, 1.35, 0.33, g);
    const scr = canvasTex(384, 192);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.49), basic(scr.t, { transparent: false })); screen.position.set(0, 1.6, 0.255); g.add(screen);
    const panel = box(1.1, 0.06, 0.35, M(0x111111, { metalness: .5 }), 0, 1.06, 0.3, g); panel.rotation.x = 0.35;
    const btn = new THREE.MeshBasicMaterial({ color: 0xff3344, toneMapped: false });
    for (const x of [-0.3, 0, 0.3]) { const b = cyl(0.05, 0.05, 0.04, btn, x, 1.1, 0.33, 12, g); b.rotation.x = 0.35; }
    cyl(0.03, 0.03, 0.7, gold, 0.68, 1.4, 0, 10, g);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), M(0xd4141c, { roughness: 0.25 })); knob.position.set(0.68, 1.78, 0); g.add(knob);
    const machine = { scr, reels: [S.randSym(), S.randSym(), S.randSym()], spinUntil: 0, stopAt: [0, 0, 0], last: 0, knob, win: 0, flash: 0 };
    drawSlotScreen(machine, 0);
    W.slots.push(machine);
    solidBox(ROOM.x0, ROOM.x0 + 1.9, z - 0.65, z + 0.65);
    machine.seat = chair(ROOM.x0 + 2.45, z, Math.PI / 2, { sittable: false });
    W.interact.push({ x: ROOM.x0 + 2.9, z, r: 1.6, kind: 'slot', idx: i, label: 'Play Slots', look: { x: ROOM.x0 + 1.4, z } });
  });
  function drawSlotScreen(m, now) {
    const { g, c } = m.scr;
    g.fillStyle = '#120a08'; g.fillRect(0, 0, c.width, c.height);
    for (let r = 0; r < 3; r++) {
      const x = 10 + r * 125;
      g.fillStyle = '#fff8e8'; g.fillRect(x, 12, 114, 150);
      const spinning = now < m.stopAt[r];
      S.drawSym(g, spinning ? S.randSym() : m.reels[r], x + 57, 87, 92);
      if (spinning) { g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x, 12, 114, 150); }
    }
    g.fillStyle = m.win && now > m.stopAt[2] ? (Math.floor(now / 200) % 2 ? '#41ff8a' : '#f5d27a') : '#c8962e';
    g.fillRect(0, 168, c.width, 24);
    g.fillStyle = '#120a08'; g.font = '800 18px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(m.win && now > m.stopAt[2] ? 'WIN ' + m.win.toLocaleString() : 'LUCKY 7s · 3 IN A ROW', c.width / 2, 181);
    m.scr.t.needsUpdate = true;
  }
  W.slotSpin = (i, reels, win) => {
    const m = W.slots[i]; if (!m) return;
    const now = performance.now();
    m.reels = reels; m.win = win; m.stopAt = [now + 1100, now + 1550, now + 2000]; m.pull = now;
  };
  W.updaters.push((dt, now) => {
    for (const m of W.slots) {
      const p = m.pull ? (now - m.pull) / 500 : 1;
      m.knob.position.y = 1.78 - (p < 1 ? Math.sin(p * Math.PI) * 0.45 : 0);
      if (now < m.stopAt[2] + 4000 && now - m.last > 70) { m.last = now; drawSlotScreen(m, now); }
    }
  });

  // ---------------- roulette table
  const RX = -9, RZ = -4;
  const rlFelt = canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#116b3a'; g.fillRect(0, 0, w, h);
    const x0 = 360, cw = 50, ch = 100, y0 = 70;
    g.font = '700 30px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3; g.strokeStyle = '#f2e6c8';
    g.fillStyle = '#1f8a4c'; g.fillRect(x0 - 50, y0, 50, ch * 3); g.strokeRect(x0 - 50, y0, 50, ch * 3); g.fillStyle = '#fff'; g.fillText('0', x0 - 25, y0 + ch * 1.5);
    for (let col = 0; col < 12; col++) for (let row = 0; row < 3; row++) {
      const n = col * 3 + (3 - row), x = x0 + col * cw, y = y0 + row * ch;
      g.strokeRect(x, y, cw, ch); g.fillStyle = S.numColor(n); g.beginPath(); g.ellipse(x + cw / 2, y + ch / 2, 20, 26, 0, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.fillText(n, x + cw / 2, y + ch / 2);
    }
    const labs = ['1st 12', '2nd 12', '3rd 12'];
    for (let i = 0; i < 3; i++) { g.strokeRect(x0 + i * cw * 4, y0 + ch * 3, cw * 4, 50); g.fillStyle = '#f2e6c8'; g.fillText(labs[i], x0 + i * cw * 4 + cw * 2, y0 + ch * 3 + 25); }
    const outs = ['1-18', 'EVEN', 'RED', 'BLACK', 'ODD', '19-36'];
    outs.forEach((t, i) => { const x = x0 + i * cw * 2, y = y0 + ch * 3 + 50; g.strokeRect(x, y, cw * 2, 50); g.fillStyle = t === 'RED' ? '#d0303a' : t === 'BLACK' ? '#111' : '#f2e6c8'; g.fillText(t === 'RED' || t === 'BLACK' ? '◆' : t, x + cw, y + 25); });
  });
  box(4.8, 0.8, 2.5, darkWood, RX, 0.4, RZ);
  const rtop = box(4.6, 0.04, 2.3, M(0x9fb8a6, { map: rlFelt.t, roughness: 0.95, normalMap: feltN, normalScale: new THREE.Vector2(0.5, 0.5) }), RX, 0.82, RZ);
  box(4.9, 0.08, 0.12, darkWood, RX, 0.86, RZ - 1.2); box(4.9, 0.08, 0.12, darkWood, RX, 0.86, RZ + 1.2);
  box(0.12, 0.08, 2.5, darkWood, RX - 2.4, 0.86, RZ); box(0.12, 0.08, 2.5, darkWood, RX + 2.4, 0.86, RZ);
  const WC = new THREE.Vector3(RX - 1.55, 0.84, RZ);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.72, 0.2, 48, 1, true), darkWood); bowl.material = darkWood.clone(); bowl.material.side = THREE.DoubleSide; bowl.position.set(WC.x, WC.y + 0.1, WC.z); scene.add(bowl);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.04, 8, 48), gold); rim.rotation.x = Math.PI / 2; rim.position.set(WC.x, WC.y + 0.2, WC.z); scene.add(rim);
  const track = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.79, 48), M(0x2a140b, { side: THREE.DoubleSide })); track.rotation.x = -Math.PI / 2; track.position.set(WC.x, WC.y + 0.12, WC.z); scene.add(track);
  const wheelTex = canvasTex(512, 512, (g, w) => {
    const c = w / 2, a = Math.PI * 2 / 37;
    g.fillStyle = '#3a1d10'; g.beginPath(); g.arc(c, c, c, 0, 7); g.fill();
    S.WHEEL.forEach((n, i) => {
      const a0 = i * a - a / 2;
      g.fillStyle = S.numColor(n); g.beginPath(); g.moveTo(c, c); g.arc(c, c, 252, a0, a0 + a); g.closePath(); g.fill();
      g.strokeStyle = '#d4a440'; g.lineWidth = 2; g.stroke();
      g.save(); g.translate(c, c); g.rotate(i * a); g.fillStyle = '#fff'; g.font = '700 22px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.translate(232, 0); g.rotate(Math.PI / 2); g.fillText(n, 0, 0); g.restore();
    });
    g.fillStyle = '#4a2a14'; g.beginPath(); g.arc(c, c, 168, 0, 7); g.fill();
    g.strokeStyle = '#d4a440'; g.lineWidth = 5; g.beginPath(); g.arc(c, c, 168, 0, 7); g.stroke();
    g.beginPath(); g.arc(c, c, 210, 0, 7); g.lineWidth = 2; g.stroke();
  });
  const spinner = new THREE.Group(); spinner.position.set(WC.x, WC.y + 0.1, WC.z); scene.add(spinner);
  const disk = new THREE.Mesh(new THREE.CircleGeometry(0.6, 64), M(0xffffff, { map: wheelTex.t, roughness: 0.4 })); disk.rotation.x = -Math.PI / 2; spinner.add(disk);
  const cone = cyl(0.02, 0.12, 0.14, gold, 0, 0.07, 0, 16, spinner);
  for (let i = 0; i < 4; i++) { const arm = box(0.34, 0.025, 0.025, gold, 0, 0.13, 0, spinner); arm.rotation.y = i * Math.PI / 4; }
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 10), M(0xffffff, { roughness: 0.2 })); scene.add(ball);
  solidBox(RX - 2.5, RX + 2.5, RZ - 1.3, RZ + 1.3);
  W.interact.push({ x: RX, z: RZ, r: 3.4, kind: 'roulette', label: 'Play Roulette' });
  const rl = { phase: 'bet', result: null, last: null, spinAt: 0 };
  W.roulette = rl;
  // chip stacks on the felt for every bet (felt canvas 1024x512 covers 4.6 x 2.3 m)
  const feltPos = (cx, cy) => ({ x: RX - 2.3 + cx / 1024 * 4.6, z: RZ - 1.15 + cy / 512 * 2.3 });
  const OUTS = ['low', 'even', 'red', 'black', 'odd', 'high'];
  function betSpot(k) {
    if (k === 'n0') return feltPos(335, 220);
    if (k[0] === 'n') { const n = +k.slice(1), col = Math.floor((n - 1) / 3), row = 3 - (n - col * 3); return feltPos(360 + col * 50 + 25, 70 + row * 100 + 50); }
    if (k[0] === 'd') return feltPos(360 + (+k[1] - 1) * 200 + 100, 395);
    if (k[0] === 'c') return feltPos(985, 70 + (3 - +k[1]) * 100 + 50);
    const i = OUTS.indexOf(k); return i >= 0 ? feltPos(360 + i * 100 + 50, 445) : null;
  }
  // Casino chips with printed values: 1 white, 5 red, 25 green, 100 black, 500 purple, 1000 gold. A bet is shown as the fewest chips.
  const DENOMS = [[1000, '#d4a440', '1K'], [500, '#7a2bd6', '500'], [100, '#222222', '100'], [25, '#1f8a4c', '25'], [5, '#c4161c', '5'], [1, '#ecebe6', '1']];
  const chipGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.0115, 28), chipMats = {};
  const chipMat = ([, col, label]) => chipMats[label] || (chipMats[label] = (() => {
    const t = canvasTex(128, 128, (g, w) => {
      g.fillStyle = col; g.fillRect(0, 0, w, w);
      g.fillStyle = col === '#ecebe6' ? '#b8b4a8' : '#f4f1e8';
      for (let i = 0; i < 6; i++) { g.save(); g.translate(64, 64); g.rotate(i * Math.PI / 3); g.fillRect(-9, -62, 18, 20); g.restore(); }
      g.beginPath(); g.arc(64, 64, 36, 0, 7); g.fillStyle = col; g.fill(); g.lineWidth = 4; g.strokeStyle = g.fillStyle === col ? (col === '#ecebe6' ? '#888' : '#f4f1e8') : '#fff'; g.stroke();
      g.fillStyle = col === '#ecebe6' ? '#222' : '#fff'; g.font = '800 ' + (label.length > 2 ? 28 : 36) + 'px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 64, 66);
    });
    const side = new THREE.MeshStandardMaterial({ color: col, roughness: 0.45 }), top = new THREE.MeshStandardMaterial({ map: t.t, roughness: 0.4 });
    return [side, top, top];
  })());
  function chipStack(group, x, z, y0, amount, maxChips = 12) {
    const list = []; let rest = Math.floor(amount);
    for (const d of DENOMS) { while (rest >= d[0] && list.length < maxChips) { list.push(d); rest -= d[0]; } }
    list.forEach((d, i) => { const m = new THREE.Mesh(chipGeo, chipMat(d)); m.position.set(x + (Math.sin(i * 2.1) * 0.003), y0 + i * 0.0118, z + Math.cos(i * 1.7) * 0.003); m.rotation.y = i * 0.7; group.add(m); });
  }
  const chipGroup = new THREE.Group(); scene.add(chipGroup);
  W.rlChips = (bets) => {
    chipGroup.clear();
    const byKey = {};
    for (const [, , color, k, amt] of bets || []) (byKey[k] = byKey[k] || []).push([color, amt]);
    for (const k in byKey) {
      const p = betSpot(k); if (!p) continue;
      byKey[k].forEach(([color, amt], j) => chipStack(chipGroup, p.x + (j % 3) * 0.05 - 0.05, p.z + Math.floor(j / 3) * 0.05, 0.847, amt, 8));
    }
  };
  const A = Math.PI * 2 / 37, wheelAngle = t => t * 0.45;
  const pocketA = n => S.WHEEL.indexOf(n) * A;
  W.updaters.push((dt, now) => {
    const t = now / 1000, th = wheelAngle(t);
    spinner.rotation.y = th;
    let psi, r = 0.5, y = WC.y + 0.135;
    if (rl.phase === 'spin' && rl.result != null) {
      const u = Math.min(1, (now - rl.spinAt) / 7600);
      psi = pocketA(rl.result) - th + Math.PI * 2 * 7 * Math.pow(1 - u, 2.4);
      if (u < 0.62) { r = 0.73; y = WC.y + 0.15; }
      else if (u < 0.9) { const k = (u - 0.62) / 0.28; r = 0.73 - 0.23 * k; y = WC.y + 0.135 + Math.abs(Math.sin(k * Math.PI * 3)) * 0.05 * (1 - k); }
    } else if (rl.last != null) psi = pocketA(rl.last) - th;
    else { ball.visible = false; return; }
    ball.visible = true;
    ball.position.set(WC.x + Math.cos(psi) * r, y, WC.z + Math.sin(psi) * r);
  });

  // ---------------- blackjack table
  const BX = 9, BZ = -4.6;
  const bjFelt = canvasTex(1024, 1024, (g, w) => {
    const c = w / 2;
    g.fillStyle = '#116b3a'; g.fillRect(0, 0, w, w);
    g.fillStyle = '#f2e6c8'; g.font = '700 46px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('BLACKJACK PAYS 3 TO 2', c, c + 170);
    g.font = '600 30px Georgia'; g.fillText('DEALER STANDS ON ALL 17s', c, c + 225);
    g.strokeStyle = '#f2e6c8'; g.lineWidth = 4;
    for (const deg of [150, 110, 70, 30]) { const a = deg * Math.PI / 180; g.beginPath(); g.arc(c + Math.cos(a) * 400, c + Math.sin(a) * 400, 50, 0, 7); g.stroke(); }
  });
  const bjBase = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 0.8, 40, 1, false, -Math.PI / 2, Math.PI), darkWood); bjBase.position.set(BX, 0.4, BZ); scene.add(bjBase);
  const bjTop = new THREE.Mesh(new THREE.CircleGeometry(1.92, 48, Math.PI, Math.PI), M(0x9fb8a6, { map: bjFelt.t, roughness: 0.95, normalMap: feltN, normalScale: new THREE.Vector2(0.5, 0.5) })); bjTop.rotation.x = -Math.PI / 2; bjTop.position.set(BX, 0.81, BZ); scene.add(bjTop);
  const pad = new THREE.Mesh(new THREE.TorusGeometry(1.98, 0.08, 10, 40, Math.PI), M(0x2a0c06, { roughness: 0.5 })); pad.rotation.x = Math.PI / 2; pad.position.set(BX, 0.82, BZ); scene.add(pad);
  box(4.1, 0.85, 0.5, darkWood, BX, 0.42, BZ - 0.25);
  box(0.6, 0.12, 0.4, M(0x8c1820), BX + 1.4, 0.9, BZ - 0.2); // card shoe
  const seatsPos = [150, 110, 70, 30].map(d => { const a = d * Math.PI / 180; return { a, x: BX + Math.cos(a) * 2.55, z: BZ + Math.sin(a) * 2.55 }; });
  W.bjSeats = seatsPos.map(s => chair(s.x, s.z, faceTo(s.x, s.z, BX, BZ), { sittable: false }));
  solidCircle(BX, BZ, 2.05); solidBox(BX - 2.1, BX + 2.1, BZ - 1.4, BZ);
  W.interact.push({ x: BX, z: BZ + 0.8, r: 3.6, kind: 'bj', label: 'Play Blackjack', look: { x: BX, z: BZ } });
  W.dealerSpot = { x: BX, z: BZ - 0.9, ry: Math.PI };
  // Cards: dealt one by one from the shoe, flying across the felt; the dealer's hole card flips when revealed.
  const cardTex = {}, sideMat = M(0xdddddd, { roughness: 0.6 });
  const cardMat = code => {
    if (!cardTex[code]) { const ct = canvasTex(128, 180, g => S.drawCard(g, code, 2, 2, 124, 176)); cardTex[code] = new THREE.MeshStandardMaterial({ map: ct.t, roughness: 0.6 }); }
    return cardTex[code];
  };
  const cardGeo = new THREE.BoxGeometry(0.17, 0.004, 0.24);
  const SHOE = new THREE.Vector3(BX + 1.4, 0.98, BZ - 0.2);
  seatsPos.forEach((p, si) => W.addLabel('bs' + si, BX + Math.cos(p.a) * 1.45, 1.25, BZ + Math.sin(p.a) * 1.45, 0.9, 0.34));
  W.addLabel('bd', BX, 1.25, BZ + 0.2, 0.9, 0.32); W.addLabel('bj', BX, 2.9, BZ, 3.2, 0.8); W.addLabel('rl', RX, 2.5, RZ, 3.2, 0.8);
  W.addLabel('slots', ROOM.x0 + 1.2, 3.55, 0, 3.4, 0.85); W.addLabel('dice0', 25.5, 2.3, 6.5, 2.2, 0.6); W.addLabel('dice1', 25.5, 2.3, 11, 2.2, 0.6);
  W.addLabel('pk0', ROOM.x1 - 0.8, 5.55, -9.5, 2.2, 0.6); W.addLabel('pk1', ROOM.x1 - 0.8, 5.55, -3, 2.2, 0.6);
  const cardGroup = new THREE.Group(); scene.add(cardGroup);
  const slots = new Map(); // "d0" / "s2_1" -> { g, mesh, code, t0, to, rot, flip }
  let bjReady = false;
  W.bjShow = (st, mySeat = -1) => {
    const want = new Map(), now = performance.now();
    const place = (key, code, x, z, rot, i) => want.set(key, { code, x, z, rot, y: 0.835 + i * 0.004 });
    const dc = st.dealer || [];
    dc.forEach((c, i) => place('d' + i, c, BX + (i - (dc.length - 1) / 2) * 0.1, BZ + 0.45, 0, i));
    (st.seats || []).forEach((s, si) => {
      if (!s || !s.cards) return;
      const p = seatsPos[si], rot = -(p.a - Math.PI / 2);
      s.cards.forEach((c, i) => { const off = (i - (s.cards.length - 1) / 2) * 0.1; place(`s${si}_${i}`, c, BX + Math.cos(p.a) * 1.45 + Math.cos(rot) * off, BZ + Math.sin(p.a) * 1.45 - Math.sin(rot) * off, rot, i); });
    });
    for (const [k, s] of slots) if (!want.has(k)) { cardGroup.remove(s.g); slots.delete(k); }
    // deal order: round robin, one card per seat then the dealer
    const order = []; for (let r = 0; r < 12; r++) { for (let si = 0; si < 4; si++) order.push(`s${si}_${r}`); order.push('d' + r); }
    let n = 0;
    for (const key of order) {
      const w = want.get(key); if (!w) continue;
      let s = slots.get(key);
      if (!s) {
        const g = new THREE.Group(), mesh = new THREE.Mesh(cardGeo, [sideMat, sideMat, cardMat(w.code), cardMat('??'), sideMat, sideMat]);
        mesh.rotation.x = w.code === '??' ? Math.PI : 0; g.add(mesh); cardGroup.add(g);
        s = { g, mesh, code: w.code, t0: bjReady ? now + 60 + n * 230 : now - 1000, w, from: bjReady ? SHOE : new THREE.Vector3(w.x, w.y, w.z), flip: null };
        slots.set(key, s); if (bjReady) { n++; g.visible = false; }
      } else if (s.code !== w.code) {
        s.code = w.code; s.mesh.material[2] = cardMat(w.code); s.flip = { t0: now + 250, from: s.mesh.rotation.x };
      }
      s.w = w;
    }
    bjReady = true;
    for (let si = 0; si < 4; si++) {
      const s = (st.seats || [])[si];
      if (s && s.cards && s.cards.length && si !== mySeat) {
        const bust = s.total > 21, col = /Win|Blackjack!/.test(s.result) ? '#7dff9b' : s.result ? '#ff8a8a' : st.phase === 'play' && st.turn === si ? '#ffd34a' : '#fbf1df';
        W.setLabel('bs' + si, (st.phase === 'play' && st.turn === si ? '> ' : '') + (bust ? 'BUST ' : '') + s.total, s.result || (s.name + ' - bet ' + s.bet), col);
      } else W.setLabel('bs' + si, null);
    }
    W.setLabel('bd', dc.length ? 'Dealer ' + (st.dtotal != null ? st.dtotal : '?') : null, dc.length && st.dtotal == null ? 'hole card hidden' : '', '#f5d27a');
  };
  W.updaters.push((dt, now) => {
    for (const s of slots.values()) {
      const w = s.w, u = Math.max(0, Math.min(1, (now - s.t0) / 380));
      if (now < s.t0) { s.g.visible = false; continue; }
      s.g.visible = true;
      const e = 1 - Math.pow(1 - u, 3);
      s.g.position.set(s.from.x + (w.x - s.from.x) * e, s.from.y + (w.y - s.from.y) * e + Math.sin(u * Math.PI) * 0.22, s.from.z + (w.z - s.from.z) * e);
      s.g.rotation.y = w.rot + (1 - e) * 2.4;
      if (s.flip) { const f = Math.max(0, Math.min(1, (now - s.flip.t0) / 400)); s.mesh.rotation.x = s.flip.from * (1 - f); s.g.position.y += Math.sin(f * Math.PI) * 0.12; if (f >= 1) s.flip = null; }
    }
  });
  // bet chips in front of each seat
  const betGroup = new THREE.Group(); scene.add(betGroup);
  const bjChipGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.011, 16);
  W.bjBets = (st) => {
    betGroup.clear();
    (st.seats || []).forEach((s, si) => {
      if (!s || !s.bet) return;
      const p = seatsPos[si];
      chipStack(betGroup, BX + Math.cos(p.a) * 1.05, BZ + Math.sin(p.a) * 1.05, 0.84, s.bet, 12);
    });
  };

  // ---------------- crash wall screen + terminals
  const crash = canvasTex(1024, 512);
  const crScreen = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.5), basic(crash.t, { transparent: false })); crScreen.position.set(0, 3.15, ROOM.z0 + 0.08); scene.add(crScreen);
  box(9.3, 4.8, 0.1, gold, 0, 3.15, ROOM.z0 + 0.03);
  W.crashCanvas = crash;
  for (const x of [-3.5, 0, 3.5]) {
    const k = new THREE.Group(); k.position.set(x, 0, -17.6); scene.add(k);
    box(0.9, 1.0, 0.55, M(0x1a1a24, { metalness: 0.6, roughness: 0.3 }), 0, 0.5, 0, k);
    const top = box(0.9, 0.05, 0.6, M(0x41ff8a, { emissive: 0x41ff8a, emissiveIntensity: 0.6 }), 0, 1.05, 0.05, k); top.rotation.x = 0.4;
    box(0.95, 0.04, 0.6, gold, 0, 1.0, 0, k);
    solidBox(x - 0.5, x + 0.5, -17.95, -17.25);
    W.interact.push({ x, z: -16.8, r: 1.4, kind: 'crash', label: 'Play Crash', look: { x, z: -17.6 } });
  }

  // ---------------- plinko boards (east wall)
  const PS = 0.2, PDY = 0.28, PTOP = 4.35;
  [-9.5, -3].forEach((z, b) => {
    const g = new THREE.Group(); g.position.set(ROOM.x1 - 0.35, 0, z); g.rotation.y = -Math.PI / 2; scene.add(g);
    box(3.3, 4.6, 0.12, M(0x0d1a3a, { roughness: 0.4, metalness: 0.3 }), 0, 2.55, -0.06, g);
    for (const x of [-1.68, 1.68]) box(0.08, 4.6, 0.3, gold, x, 2.55, 0.05, g);
    box(3.44, 0.1, 0.3, gold, 0, 4.88, 0.05, g);
    let n = 0; for (let r = 0; r < S.PK_ROWS; r++) n += r + 3;
    const pegs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.022, 0.14, 8), new THREE.MeshBasicMaterial({ color: 0xe8f4ff, toneMapped: false }), n);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)); let idx = 0;
    for (let r = 0; r < S.PK_ROWS; r++) for (let j = 0; j < r + 3; j++) { mtx.compose(new THREE.Vector3((j - (r + 2) / 2) * PS, PTOP - r * PDY, 0.07), q, new THREE.Vector3(1, 1, 1)); pegs.setMatrixAt(idx++, mtx); }
    g.add(pegs);
    const bins = [];
    for (let i = 0; i <= 12; i++) { const m = box(0.17, 0.22, 0.14, new THREE.MeshBasicMaterial({ color: new THREE.Color(S.binColor(i)), toneMapped: false }), (i - 6) * PS, PTOP - 12 * PDY - 0.12, 0.07, g); bins.push(m); }
    W.plinko.push({ g, bins, balls: [] });
    solidBox(ROOM.x1 - 0.6, ROOM.x1, z - 1.8, z + 1.8);
    W.interact.push({ x: ROOM.x1 - 2.2, z, r: 1.8, kind: 'plinko', idx: b, label: 'Play Plinko', look: { x: ROOM.x1, z } });
  });
  const ballGeo = new THREE.SphereGeometry(0.065, 14, 10);
  W.plinkoDrop = (b, path, color) => {
    const p = W.plinko[b]; if (!p) return;
    const m = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color || '#ff4d5a'), toneMapped: false })); p.g.add(m);
    p.balls.push({ m, path, t0: performance.now() + 300 });
  };
  W.updaters.push((dt, now) => {
    for (const p of W.plinko) {
      p.balls = p.balls.filter(b => {
        const pos = S.plinkoPos(b.path, (now - b.t0) / 1000);
        b.m.position.set(pos.x * PS, PTOP - pos.y * PDY + 0.09, 0.16);
        if (pos.done) { p.g.remove(b.m); const bin = p.bins[pos.bin]; if (bin) { bin.scale.y = 1.8; } return false; }
        return true;
      });
      for (const bin of p.bins) bin.scale.y += (1 - bin.scale.y) * Math.min(1, dt * 4);
    }
  });

  // ---------------- dice tables
  // Percentile dice: a "tens" die (00-90) and a "units" die (0-9). The pair shows the roll (00-99) like real percentile dice.
  const faceTex = (txt, col) => canvasTex(64, 64, (g) => { g.fillStyle = '#fbf3df'; g.fillRect(0, 0, 64, 64); g.strokeStyle = '#c8962e'; g.lineWidth = 4; g.strokeRect(2, 2, 60, 60); g.fillStyle = col; g.font = '800 34px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 32, 34); });
  const rnd = n => Math.floor(Math.random() * n);
  [[25.5, 6.5], [25.5, 11]].forEach(([x, z]) => {
    cyl(0.75, 0.75, 0.08, felt, x, 1.05, z, 32); cyl(0.78, 0.78, 0.05, gold, x, 1.0, z, 32); cyl(0.08, 0.3, 1.0, darkWood, x, 0.5, z, 16);
    const dice = [0, 1].map(k => {
      const tens = k === 0, texs = [0, 1, 2, 3, 4, 5].map(() => faceTex(tens ? rnd(10) * 10 + '' : rnd(10) + '', tens ? '#c4161c' : '#1a1a1a'));
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.15), texs.map(t => M(0xffffff, { map: t.t, roughness: 0.3 })));
      d.position.set(x + (k ? 0.13 : -0.13), 1.15, z); d.rotation.y = k ? 0.4 : -0.3; scene.add(d);
      return { d, texs, tens };
    });
    W.dice.push({ x, z, dice, anim: null });
    solidCircle(x, z, 0.8);
    W.interact.push({ x, z, r: 1.8, kind: 'dice', label: 'Play Dice' });
  });
  // Throw both dice from (px, pz) onto the nearest table; they land showing the digits of `roll`.
  W.diceThrow = (px, pz, roll) => {
    let best = W.dice[0], bd = 1e9;
    for (const t of W.dice) { const dd = (t.x - px) ** 2 + (t.z - pz) ** 2; if (dd < bd) { bd = dd; best = t; } }
    const r = Math.floor(roll), digits = [Math.floor(r / 10) * 10, r % 10];
    best.anim = { t0: performance.now(), px, pz, spin: best.dice.map(() => [0, 1, 2].map(() => (Math.random() < 0.5 ? -1 : 1) * (14 + Math.random() * 10))), yaw: best.dice.map(() => Math.random() * 6.28), dur: 1500 };
    best.dice.forEach((o, k) => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      // the face that ends up on top (index 2 = +y) shows the result; the other faces show random digits
      o.texs.forEach((t, i) => { const g = t.c.getContext('2d'); g.fillStyle = '#fbf3df'; g.fillRect(0, 0, 64, 64); g.strokeStyle = '#c8962e'; g.lineWidth = 4; g.strokeRect(2, 2, 60, 60); g.fillStyle = o.tens ? '#c4161c' : '#1a1a1a'; g.font = '800 34px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(i === 2 ? (o.tens ? digits[0] : digits[1]) : (o.tens ? rnd(10) * 10 : rnd(10)), 32, 34); t.t.needsUpdate = true; });
    });
  };
  W.updaters.push((dt, now) => {
    for (const t of W.dice) {
      const a = t.anim; if (!a) continue;
      const u = Math.min(1, (now - a.t0) / a.dur), inv = (1 - u) * (1 - u);
      t.dice.forEach((o, k) => {
        const tx = t.x + (k ? 0.13 : -0.13), tz = t.z, e = 1 - Math.pow(1 - u, 2.2);
        const sx = a.px + (t.x - a.px) * 0.15, sz = a.pz + (t.z - a.pz) * 0.15;
        o.d.position.set(sx + (tx - sx) * e, 1.15 + 0.35 * (1 - u) + Math.abs(Math.sin(u * Math.PI * 2.4)) * 0.45 * (1 - u), sz + (tz - sz) * e);
        o.d.rotation.set(a.spin[k][0] * inv, a.yaw[k] + a.spin[k][1] * inv, a.spin[k][2] * inv);
      });
      if (u >= 1) { t.anim = null; t.dice.forEach((o, k) => { o.d.position.y = 1.15; }); }
    }
  });

  // ---------------- cashier, leaderboard, bar, decor
  const CX = -8, CZ = 19.6;
  box(3.4, 1.15, 0.8, darkWood, CX, 0.575, CZ); box(3.5, 0.06, 0.9, marble, CX, 1.18, CZ);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.3, 0.04), new THREE.MeshStandardMaterial({ color: 0x99ccff, transparent: true, opacity: 0.18, roughness: 0.1 })); glass.position.set(CX, 1.85, CZ - 0.2); scene.add(glass);
  for (const x of [-1.7, -0.57, 0.57, 1.7]) box(0.04, 1.3, 0.04, gold, CX + x, 1.85, CZ - 0.2);
  box(3.6, 0.5, 0.9, darkWood, CX, 2.75, CZ);
  const cs = neon('CASHIER', 512, 96, '#41ff8a', '800 70px "Segoe UI", sans-serif');
  const csm = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.48), basic(cs.t)); csm.position.set(CX, 2.75, CZ - 0.46); csm.rotation.y = Math.PI; scene.add(csm);
  solidBox(CX - 1.8, CX + 1.8, CZ - 0.45, ROOM.z1);
  W.interact.push({ x: CX, z: CZ - 1.2, r: 1.8, kind: 'atm', label: 'Talk to the Cashier', look: { x: CX, z: CZ } });
  W.cashierSpot = { x: CX, z: CZ + 0.8, ry: 0 };

  const lb = canvasTex(512, 600);
  const lbm = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.58), basic(lb.t, { transparent: false })); lbm.position.set(8, 2.2, 19.4); lbm.rotation.y = Math.PI; scene.add(lbm);
  box(2.4, 2.8, 0.1, gold, 8, 2.2, 19.48); cyl(0.06, 0.06, 0.9, gold, 8, 0.45, 19.48, 8); box(1, 0.06, 0.5, gold, 8, 0.03, 19.48);
  solidBox(6.8, 9.2, 19.2, 19.8);
  W.drawLeaderboard = (rows) => {
    const g = lb.g; g.fillStyle = '#140a08'; g.fillRect(0, 0, 512, 600);
    g.fillStyle = '#f5d27a'; g.font = '800 46px Segoe UI'; g.textAlign = 'center'; g.fillText('TOP PLAYERS', 256, 60);
    g.font = '600 30px Segoe UI';
    (rows || []).forEach(([name, coins, on], i) => {
      const y = 130 + i * 58;
      g.fillStyle = i === 0 ? '#ffd34a' : i < 3 ? '#e8e8e8' : '#c9a27a';
      g.textAlign = 'left'; g.fillText((i + 1) + '. ' + name + (on ? ' ●' : ''), 30, y);
      g.textAlign = 'right'; g.fillText(coins.toLocaleString(), 482, y);
    });
    lb.t.needsUpdate = true;
  };
  W.drawLeaderboard([]);

  // bar
  box(10, 1.15, 0.8, darkWood, 21, 0.575, 18.6); box(10.2, 0.06, 0.95, marble, 21, 1.18, 18.6);
  box(10, 2.4, 0.4, darkWood, 21, 1.6, ROOM.z1 - 0.2);
  for (const y of [1.4, 2.1]) box(9.6, 0.04, 0.35, gold, 21, y, ROOM.z1 - 0.45);
  const bottleCols = [0x41ff8a, 0xff4d5a, 0xffcc33, 0x33d6ff, 0xb45cff];
  for (let i = 0; i < 28; i++) { const y = i < 14 ? 1.42 : 2.12, x = 16.6 + (i % 14) * 0.68; const b = cyl(0.06, 0.07, 0.32, new THREE.MeshStandardMaterial({ color: bottleCols[i % 5], emissive: bottleCols[i % 5], emissiveIntensity: 0.35, roughness: 0.1, transparent: true, opacity: 0.85 }), x, y + 0.16, ROOM.z1 - 0.45, 10); }
  for (let x = 17; x <= 25; x += 2) {
    cyl(0.24, 0.24, 0.08, velvet, x, 0.8, 17.6, 18); cyl(0.04, 0.07, 0.78, gold, x, 0.39, 17.6, 8); cyl(0.22, 0.22, 0.03, gold, x, 0.25, 17.6, 18);
    const s = { x, z: 17.6, ry: Math.PI, y: 0.84, idx: W.seats.length, fx: x, fz: 16.9 }; W.seats.push(s);
    W.interact.push({ x, z: 16.9, r: 0.9, kind: 'chair', idx: s.idx, label: 'Sit at the bar', look: { x, z: 18.6 } });
  }
  solidBox(15.9, ROOM.x1, 18.15, ROOM.z1);
  W.bartenderSpot = { x: 21, z: 20.2, ry: 0 };

  // pillars with red spade banners
  const bannerTex = canvasTex(128, 320, (g, w, h) => {
    g.fillStyle = '#8c1020'; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0); g.lineTo(w, h - 40); g.lineTo(w / 2, h); g.lineTo(0, h - 40); g.closePath(); g.fill();
    g.strokeStyle = '#d4a440'; g.lineWidth = 6; g.stroke();
    g.fillStyle = '#e8b84a'; g.font = '110px Segoe UI Symbol, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('♠', w / 2, h * 0.42);
  });
  const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTex.t, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
  for (const [x, z] of [[-17, -12], [17, -12], [-17, 8], [17, 8]]) {
    cyl(0.5, 0.5, ROOM.h, marble, x, ROOM.h / 2, z, 28);
    for (const y of [0.2, 1.2, 6.7]) cyl(0.56, 0.56, 0.12, gold, x, y, z, 28);
    for (const side of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 2.1), bannerMat); b.position.set(x + side * 0.52, 4.6, z); b.rotation.y = side * Math.PI / 2; scene.add(b);
      box(0.95, 0.05, 0.05, gold, x + side * 0.53, 5.67, z).rotation.y = Math.PI / 2;
    }
    solidCircle(x, z, 0.55);
  }
  // potted palms
  const palmLeaf = M(0x2f8a3a, { roughness: 0.7, side: THREE.DoubleSide }), trunkMat = M(0x7a5230, { roughness: 0.9 }), pot = M(0x2a1a10, { roughness: 0.5 });
  const leafGeo = new THREE.PlaneGeometry(0.35, 1.5, 1, 4);
  { const p = leafGeo.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), t = (y + 0.75) / 1.5; p.setX(i, p.getX(i) * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.05))); p.setZ(i, -t * t * 0.55); } leafGeo.computeVertexNormals(); leafGeo.translate(0, 0.75, 0); }
  function palm(x, z, h = 2.6) {
    cyl(0.42, 0.32, 0.7, pot, x, 0.35, z, 16); cyl(0.44, 0.44, 0.06, gold, x, 0.7, z, 16);
    const g = new THREE.Group(); g.position.set(x, 0.7, z); scene.add(g);
    for (let i = 0; i < 6; i++) { const s = cyl(0.11 - i * 0.008, 0.12 - i * 0.008, h / 6, trunkMat, Math.sin(i * 0.5) * 0.06, h / 12 + i * h / 6, 0, 8, g); s.rotation.y = i; }
    for (let i = 0; i < 8; i++) {
      const l = new THREE.Mesh(leafGeo, palmLeaf); l.position.set(0.06, h, 0);
      l.rotation.set(1.1 + (i % 2) * 0.25, i / 8 * Math.PI * 2 + Math.random() * 0.3, 0, 'YXZ'); g.add(l);
    }
    solidCircle(x, z, 0.45);
  }
  for (const [x, z] of [[-28.6, -20.6], [28.6, -20.6], [-28.6, 20.6], [-13, 20.8], [13, 20.8], [-28.6, 0], [3.2, 0.2], [-3.2, 0.2]]) palm(x, z);
  // floor lamps
  function lamp(x, z) {
    cyl(0.2, 0.24, 0.05, gold, x, 0.03, z, 16); cyl(0.03, 0.03, 1.55, gold, x, 0.8, z, 8);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 0.36, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xffe1a0, emissive: 0xffc060, emissiveIntensity: 0.9, side: THREE.DoubleSide, roughness: 0.6 }));
    shade.position.set(x, 1.7, z); scene.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff1c8, toneMapped: false })); bulb.position.set(x, 1.62, z); scene.add(bulb);
    solidCircle(x, z, 0.25);
  }
  for (const [x, z] of [[15.2, 17.6], [26.6, 16.8], [-21.2, 18.6], [-14.8, 18.6], [-6.5, 8.2], [6.5, 8.2]]) lamp(x, z);

  // ---------------- fountain (centre of the floor)
  const FX = 0, FZ = 3.6;
  cyl(2.4, 2.5, 0.55, marble, FX, 0.27, FZ, 40);
  const water = canvasTex(256, 256, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2); gr.addColorStop(0, '#7fe8ff'); gr.addColorStop(1, '#1a6fa8');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2;
    for (let r = 20; r < 128; r += 18) { g.beginPath(); g.arc(w / 2, h / 2, r, 0, 7); g.stroke(); }
  }, [1, 1]);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(2.25, 40), new THREE.MeshStandardMaterial({ map: water.t, emissive: 0x2288bb, emissiveIntensity: 0.35, roughness: 0.1, metalness: 0.2 }));
  pool.rotation.x = -Math.PI / 2; pool.position.set(FX, 0.5, FZ); scene.add(pool);
  const rimF = new THREE.Mesh(new THREE.TorusGeometry(2.45, 0.09, 8, 48), gold); rimF.rotation.x = Math.PI / 2; rimF.position.set(FX, 0.56, FZ); scene.add(rimF);
  cyl(0.28, 0.4, 1.3, marble, FX, 1.1, FZ, 20);
  const fBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.35, 0.3, 28), marble); fBowl.position.set(FX, 1.8, FZ); scene.add(fBowl);
  cyl(0.12, 0.18, 0.7, gold, FX, 2.25, FZ, 12);
  const fTop = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), gold); fTop.position.set(FX, 2.65, FZ); scene.add(fTop);
  const jetMat = new THREE.MeshBasicMaterial({ color: 0xbff4ff, transparent: true, opacity: 0.55, toneMapped: false });
  const jets = [];
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, j = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), jetMat); scene.add(j); jets.push({ j, a, off: i / 8 }); }
  const fall = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.25, 1.25, 28, 1, true), new THREE.MeshBasicMaterial({ color: 0x9fe9ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, toneMapped: false }));
  fall.position.set(FX, 1.1, FZ); scene.add(fall);
  const fLight = new THREE.PointLight(0x5fd0ff, 12, 7, 2); fLight.position.set(FX, 1.2, FZ); scene.add(fLight);
  solidCircle(FX, FZ, 2.6);
  W.updaters.push((dt, now) => {
    const t = now / 1000;
    water.t.offset.set(Math.sin(t * 0.3) * 0.02, Math.cos(t * 0.25) * 0.02);
    for (const p of jets) {
      const u = (t * 0.7 + p.off) % 1, r = 0.3 + u * 0.75;
      p.j.position.set(FX + Math.cos(p.a + t * 0.2) * r, 2.75 + Math.sin(u * Math.PI) * 0.45 - u * 1.0, FZ + Math.sin(p.a + t * 0.2) * r);
    }
  });
  // ---------------- casino directory over the fountain (2026-12-02, ChatGPT review idea): "where do I go?"
  // Two faces; each arrow is worked out from the real game position, as seen by someone looking at that face.
  {
    // Sized after ChatGPT's review: 6.5 x 2.4 m, games only (cashier / prize wheel have their own signs), big lettering.
    const DY = 4.8, DW = 6.5, DH = 2.4, CW = 1248, CH = 460;
    const spots = [ // name, color, game position, where its floor arrows stop
      ['ROULETTE', GC.roulette, -9, -4, 3.4], ['BLACKJACK', GC.bj, 9, -4.6, 3.6], ['SLOTS', GC.slot, ROOM.x0 + 1.4, 0, 4],
      ['CRASH', GC.crash, 0, ROOM.z0, 6.5], ['PLINKO', GC.plinko, ROOM.x1 - 1.5, -6, 3.2], ['DICE', GC.dice, 25.5, 8.7, 2.8],
    ];
    const drawFace = (g, w, h, ahead) => { // ahead = +1: viewer looks toward -z (from the entrance); -1: toward +z
      g.fillStyle = '#140c12'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#c9a45c'; g.lineWidth = 12; g.strokeRect(6, 6, w - 12, h - 12);
      g.strokeStyle = '#e8bd68'; g.lineWidth = 2; g.strokeRect(20, 20, w - 40, h - 40);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#e8bd68'; g.font = '900 48px Cinzel, Georgia, serif'; g.fillText('WHERE TO PLAY', w / 2, 62);
      const rows = spots.map(([name, col, x, z]) => {
        const vx = x - FX, vz = z - FZ, right = ahead * vx, up = -ahead * vz;
        return { name, col, right, up, a: Math.atan2(-up, right) };
      });
      const left = rows.filter(r => r.right < -0.5), rightCol = rows.filter(r => r.right > 0.5), mid = rows.filter(r => Math.abs(r.right) <= 0.5);
      for (const r of mid) (left.length <= rightCol.length ? left : rightCol).push(r);
      const top = 104, rowH = 96, gap = 12, colW = (w - 64 - 32) / 2;
      const arrow = (cx, cy, a, col) => {
        g.save(); g.translate(cx, cy); g.rotate(a); g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 6;
        g.beginPath(); g.moveTo(32, 0); g.lineTo(2, -26); g.lineTo(2, -11); g.lineTo(-30, -11); g.lineTo(-30, 11); g.lineTo(2, 11); g.lineTo(2, 26); g.closePath(); g.fill(); g.restore();
      };
      const drawCol = (list, side) => {
        const x0 = side < 0 ? 32 : 32 + colW + 32;
        list.sort((p, q) => q.up - p.up).forEach((r, i) => {
          const y0 = top + i * (rowH + gap), cy = y0 + rowH / 2;
          g.fillStyle = '#28151f'; g.beginPath(); g.roundRect(x0, y0, colW, rowH, 8); g.fill();
          g.fillStyle = r.col; g.fillRect(side < 0 ? x0 : x0 + colW - 6, y0 + 10, 6, rowH - 20);
          arrow(side < 0 ? x0 + 60 : x0 + colW - 60, cy, r.a, r.col);
          g.save(); g.fillStyle = r.col; g.shadowColor = r.col; g.shadowBlur = 6; g.font = '800 60px Inter, "Segoe UI", sans-serif';
          g.textAlign = side < 0 ? 'left' : 'right'; g.fillText(r.name, side < 0 ? x0 + 112 : x0 + colW - 112, cy + 3); g.restore();
        });
      };
      drawCol(left, -1); drawCol(rightCol, 1);
    };
    const faces = [1, -1].map(ahead => { const t = canvasTex(CW, CH); drawFace(t.g, CW, CH, ahead); return { t, ahead }; });
    const redraw = () => faces.forEach(f => { f.t.g.clearRect(0, 0, CW, CH); drawFace(f.t.g, CW, CH, f.ahead); f.t.t.needsUpdate = true; });
    if (document.fonts) Promise.all([document.fonts.load('900 54px Cinzel'), document.fonts.load('800 50px Inter')]).then(redraw, () => {});
    const dir = new THREE.Group(); dir.position.set(FX, DY, FZ); scene.add(dir);
    faces.forEach(f => { const m = new THREE.Mesh(new THREE.PlaneGeometry(DW, DH), basic(f.t.t, { transparent: false })); if (f.ahead < 0) m.rotation.y = Math.PI; m.position.z = f.ahead * 0.045; dir.add(m); });
    box(DW + 0.16, DH + 0.16, 0.08, gold, 0, 0, 0, dir);                                   // gold frame edge
    box(DW + 0.4, 0.08, 0.14, gold, 0, DH / 2 + 0.12, 0, dir);                             // top bar
    for (const sx of [-DW / 2 + 0.4, DW / 2 - 0.4]) box(0.03, ROOM.h - DY - DH / 2, 0.03, gold, sx, (ROOM.h - DY + DH / 2) / 2, 0, dir); // hanging rods
    const dl = new THREE.PointLight(0xffe1b0, 6, 6, 2); dl.position.set(FX, DY - 1.4, FZ); scene.add(dl);

    // Floor wayfinding: static double-chevron markers every 2.5 m from the fountain to each game, in the game's color.
    const chevTex = {};
    const chevron = col => chevTex[col] || (chevTex[col] = canvasTex(128, 184, (g, w, h) => {
      g.fillStyle = 'rgba(20,10,16,.55)'; g.beginPath(); g.roundRect(6, 6, w - 12, h - 12, 18); g.fill();
      g.strokeStyle = 'rgba(201,164,92,.8)'; g.lineWidth = 4; g.stroke();
      g.strokeStyle = col; g.lineWidth = 20; g.lineCap = 'round'; g.lineJoin = 'round'; g.shadowColor = col; g.shadowBlur = 10;
      for (const y of [56, 112]) { g.beginPath(); g.moveTo(26, y + 30); g.lineTo(w / 2, y - 10); g.lineTo(w - 26, y + 30); g.stroke(); }
    }).t);
    const chevGeo = new THREE.PlaneGeometry(0.85, 1.2); // ChatGPT's 0.45 x 0.65 m was unreadable from eye height
    for (const [, col, x, z, stop] of spots) {
      const dx = x - FX, dz = z - FZ, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
      const mat = new THREE.MeshBasicMaterial({ map: chevron(col), transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 });
      for (let d = 5; d <= L - stop; d += 2.5) {
        const m = new THREE.Mesh(chevGeo, mat);
        m.rotation.order = 'YXZ'; m.rotation.y = Math.atan2(-ux, -uz); m.rotation.x = -Math.PI / 2;
        m.position.set(FX + ux * d, 0.02, FZ + uz * d); scene.add(m);
      }
    }
  }

  // lounge chairs around the fountain
  for (const a of [0.35, 2.79, 3.5, 5.93]) {
    const x = FX + Math.cos(a) * 4.1, z = FZ + Math.sin(a) * 4.1;
    chair(x, z, faceTo(x, z, FX, FZ));
  }

  // ---------------- daily prize wheel (south-west, near the entrance)
  const PWX = -18, PWZ = 20.6, PWY = 2.5, PWR = 1.55;
  const prizes = [100, 250, 500, 150, 1000, 300, 2500, 200, 750, 5000];
  const segCols = ['#c4161c', '#d4a440', '#1f8a4c', '#2b6cd6', '#7a2bd6', '#c4161c', '#d4a440', '#1f8a4c', '#2b6cd6', '#111'];
  const prizeTex = canvasTex(512, 512, (g, w) => {
    const c = w / 2, n = prizes.length, a = Math.PI * 2 / n;
    for (let i = 0; i < n; i++) {
      const a0 = -Math.PI / 2 + i * a - a / 2;
      g.fillStyle = segCols[i]; g.beginPath(); g.moveTo(c, c); g.arc(c, c, 250, a0, a0 + a); g.closePath(); g.fill();
      g.strokeStyle = '#f5d27a'; g.lineWidth = 4; g.stroke();
      g.save(); g.translate(c, c); g.rotate(-Math.PI / 2 + i * a); g.fillStyle = '#fff'; g.font = '800 40px Segoe UI'; g.textAlign = 'right'; g.textBaseline = 'middle';
      g.fillText(prizes[i] >= 1000 ? prizes[i] / 1000 + 'K' : prizes[i], 225, 0); g.restore();
    }
    g.fillStyle = '#d4a440'; g.beginPath(); g.arc(c, c, 46, 0, 7); g.fill();
    g.fillStyle = '#2a1405'; g.font = '800 34px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('★', c, c + 2);
  });
  const pw = new THREE.Group(); pw.position.set(PWX, PWY, PWZ); pw.rotation.y = Math.PI; scene.add(pw); // faces north (-z)
  const disc = new THREE.Mesh(new THREE.CircleGeometry(PWR, 48), new THREE.MeshStandardMaterial({ map: prizeTex.t, roughness: 0.5 }));
  const discG = new THREE.Group(); discG.add(disc); disc.position.z = 0.06; pw.add(discG);
  const ringW = new THREE.Mesh(new THREE.TorusGeometry(PWR + 0.05, 0.08, 10, 60), gold); ringW.position.z = 0.06; pw.add(ringW);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff1c8, toneMapped: false });
  const wheelBulbs = [];
  for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2, b = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), bulbMat.clone()); b.position.set(Math.cos(a) * (PWR + 0.05), Math.sin(a) * (PWR + 0.05), 0.15); pw.add(b); wheelBulbs.push(b); }
  const back = new THREE.Mesh(new THREE.CylinderGeometry(PWR + 0.12, PWR + 0.12, 0.12, 48), darkWood); back.rotation.x = Math.PI / 2; back.position.z = -0.07; pw.add(back);
  const pointer = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.32, 3), M(0xffffff, { roughness: 0.3 })); pointer.rotation.z = Math.PI; pointer.position.set(0, PWR + 0.18, 0.2); pw.add(pointer);
  box(0.25, PWY - 0.1, 0.25, darkWood, 0, -PWY / 2 - 0.05, -0.25, pw);
  box(1.4, 0.12, 0.8, gold, 0, -PWY + 0.06, -0.25, pw);
  const pwSign = neon('DAILY PRIZE WHEEL', 768, 110, '#ffcc33', '800 72px "Segoe UI", sans-serif');
  const pws = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.52), basic(pwSign.t)); pws.position.set(PWX, PWY + PWR + 0.65, PWZ + 0.1); pws.rotation.y = Math.PI; scene.add(pws);
  solidBox(PWX - 1.7, PWX + 1.7, PWZ - 0.4, ROOM.z1);
  W.interact.push({ x: PWX, z: PWZ - 1.6, r: 1.9, kind: 'wheel', label: 'Spin the Prize Wheel', look: { x: PWX, z: PWZ } });
  const segA = Math.PI * 2 / prizes.length;
  const pwState = { from: 0, to: 0, t0: 0, dur: 5.5, spinning: false, lastTick: 0 };
  W.wheelSpin = (idx) => {
    // Segments are drawn clockwise from the top, so segment idx sits under the pointer when rotation.z = idx * segA (+ whole turns).
    const now = performance.now(), cur = discG.rotation.z, TAU = Math.PI * 2;
    pwState.from = cur;
    pwState.to = Math.ceil(cur / TAU) * TAU + TAU * 6 + idx * segA;
    pwState.t0 = now; pwState.spinning = true;
  };
  W.updaters.push((dt, now) => {
    if (pwState.spinning) {
      const u = Math.min(1, (now - pwState.t0) / 1000 / pwState.dur), e = 1 - Math.pow(1 - u, 3);
      const prev = discG.rotation.z;
      discG.rotation.z = pwState.from + (pwState.to - pwState.from) * e;
      if (Math.floor(discG.rotation.z / segA) !== Math.floor(prev / segA) && W.onWheelTick) W.onWheelTick();
      if (u >= 1) pwState.spinning = false;
    }
    const on = Math.floor(now / (pwState.spinning ? 90 : 400));
    wheelBulbs.forEach((b, i) => b.material.color.setHex((i + on) % 2 ? 0xfff1c8 : 0xff4d5a));
  });
  W.wheelPrizes = prizes; W.wheelColors = segCols;

  // ---------------- interaction highlight (glowing ring on the floor under what you can use)
  const hl = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.68, 40), new THREE.MeshBasicMaterial({ color: 0xffd34a, transparent: true, opacity: 0.7, toneMapped: false, side: THREE.DoubleSide, depthWrite: false }));
  hl.rotation.x = -Math.PI / 2; hl.position.y = 0.02; hl.visible = false; scene.add(hl);
  W.highlight = (it, now) => {
    if (!it) { hl.visible = false; return; }
    const p = it.look || it;
    hl.visible = true; hl.position.x = p.x; hl.position.z = p.z;
    const s = 1 + Math.sin(now / 180) * 0.08; hl.scale.set(s * (it.kind === 'roulette' || it.kind === 'bj' ? 3.2 : 1.3), s * (it.kind === 'roulette' || it.kind === 'bj' ? 3.2 : 1.3), 1);
    hl.material.opacity = 0.45 + Math.sin(now / 180) * 0.2;
  };
  // entrance doors
  const door = new THREE.MeshStandardMaterial({ color: 0x223344, emissive: 0x88aacc, emissiveIntensity: 0.25, metalness: 0.4, roughness: 0.15 });
  for (const x of [-1.3, 1.3]) box(2.4, 3.2, 0.06, door, x, 1.6, ROOM.z1 - 0.04);
  box(5.4, 0.15, 0.12, gold, 0, 3.25, ROOM.z1 - 0.08);
  for (const x of [-2.65, 0, 2.65]) box(0.1, 3.3, 0.1, gold, x, 1.65, ROOM.z1 - 0.08);
  // velvet rope posts at the entrance
  const rope = M(0x8c1020, { roughness: 0.6 });
  for (const x of [-4, 4]) for (const z of [15, 18.5]) { cyl(0.05, 0.05, 0.95, gold, x, 0.475, z, 10); cyl(0.18, 0.18, 0.04, gold, x, 0.02, z, 14); const s = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), gold); s.position.set(x, 0.97, z); scene.add(s); }
  for (const x of [-4, 4]) { const r = cyl(0.025, 0.025, 3.5, rope, x, 0.82, 16.75, 8); r.rotation.x = Math.PI / 2; }

  W.update = (dt, now) => { for (const u of W.updaters) u(dt, now); };
  return W;
}
