// Blocky low-poly casino character (suit, bow tie, shirt in the player's colour), animated in code.
// States: 0 idle, 1 walk, 2 run, 3 jump, 4 sit.  Emotes: Wave, ThumbsUp, Laugh, Cheer, Dance, Heart, Clap.
// Cosmetics: head (partyhat, tophat, crown), face (shades), back (dicepack), hand (drink).
import * as THREE from 'three';

const SKIN = 0xf1c27d, JACKET = 0x2b1d35, PANTS = 0x1d1626, SHOE = 0x111111;
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o });
const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
const gold = std(0xd4a440, { metalness: 0.8, roughness: 0.3 });

function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter;
  return t;
}
const faceTex = {};
export function faceTexture(kind = 'happy') {
  if (faceTex[kind]) return faceTex[kind];
  return faceTex[kind] = canvas(64, 64, (g) => {
    g.fillStyle = '#f1c27d'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#5a3a22'; g.fillRect(0, 0, 64, 12); // fringe
    g.fillStyle = '#1b1b1b';
    if (kind === 'laugh') {
      g.fillRect(14, 24, 10, 3); g.fillRect(40, 24, 10, 3);          // squint
      g.beginPath(); g.moveTo(18, 38); g.lineTo(46, 38); g.lineTo(32, 54); g.closePath(); g.fill();
      g.fillStyle = '#d33'; g.fillRect(28, 46, 8, 4);
    } else if (kind === 'love') {
      g.fillStyle = '#e33'; for (const x of [19, 45]) { g.beginPath(); g.arc(x - 3, 25, 4, 0, 7); g.arc(x + 3, 25, 4, 0, 7); g.moveTo(x - 7, 26); g.lineTo(x, 34); g.lineTo(x + 7, 26); g.fill(); }
      g.fillStyle = '#1b1b1b'; g.fillRect(24, 42, 16, 3);
    } else {
      g.fillRect(16, 22, 7, 9); g.fillRect(41, 22, 7, 9);            // eyes
      g.fillStyle = '#fff'; g.fillRect(18, 23, 2, 2); g.fillRect(43, 23, 2, 2);
      g.fillStyle = '#1b1b1b'; g.fillRect(22, 42, 20, 3); g.fillRect(19, 39, 4, 4); g.fillRect(41, 39, 4, 4); // smile
    }
    g.fillStyle = 'rgba(230,120,120,.35)'; g.fillRect(9, 34, 8, 5); g.fillRect(47, 34, 8, 5);
  });
}
function torsoFront(color) {
  return canvas(64, 64, (g) => {
    g.fillStyle = '#2b1d35'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = color; g.beginPath(); g.moveTo(18, 0); g.lineTo(46, 0); g.lineTo(32, 40); g.closePath(); g.fill(); // shirt V
    g.fillStyle = '#c4161c'; g.beginPath(); g.moveTo(24, 4); g.lineTo(32, 9); g.lineTo(40, 4); g.lineTo(40, 15); g.lineTo(32, 10); g.lineTo(24, 15); g.closePath(); g.fill(); // bow tie
    g.fillStyle = '#d4a440'; g.fillRect(30, 44, 4, 4); g.fillRect(30, 54, 4, 4); // buttons
    g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(0, 0, 6, 64); g.fillRect(58, 0, 6, 64);
  });
}

// ------------------------------------------------------------------ cosmetics
const COS = {
  partyhat: () => {
    const t = canvas(64, 64, g => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#ff4d8a' : '#ffd34a'; g.fillRect(0, i * 8, 64, 8); } });
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.42, 16), std(0xffffff, { map: t })); m.position.y = 0.43;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), std(0x41d6ff)); pom.position.y = 0.65;
    const g = new THREE.Group(); g.add(m, pom); return g;
  },
  tophat: () => {
    const g = new THREE.Group(), black = std(0x141414, { roughness: 0.4 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 20), black); brim.position.y = 0.235;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.2, 0.36, 20), black); top.position.y = 0.42;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.07, 20), std(0xc4161c)); band.position.y = 0.29;
    g.add(brim, top, band); return g;
  },
  crown: () => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 8, 1, true), gold); ring.material = gold.clone(); ring.material.side = THREE.DoubleSide; ring.position.y = 0.3;
    g.add(ring);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2, s = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.13, 4), gold);
      s.position.set(Math.cos(a) * 0.19, 0.42, Math.sin(a) * 0.19); g.add(s);
      if (i % 2 === 0) { const j = new THREE.Mesh(new THREE.OctahedronGeometry(0.03), std(i % 4 ? 0x2b6cd6 : 0xc4161c, { roughness: 0.2 })); j.position.set(Math.cos(a) * 0.205, 0.3, Math.sin(a) * 0.205); g.add(j); }
    }
    return g;
  },
  shades: () => {
    const g = new THREE.Group(), m = std(0x0a0a0a, { roughness: 0.15, metalness: 0.4 });
    for (const x of [-0.1, 0.1]) { const l = box(0.15, 0.08, 0.02, m); l.position.set(x, 0.03, 0.235); g.add(l); }
    const bridge = box(0.06, 0.02, 0.02, m); bridge.position.set(0, 0.055, 0.235); g.add(bridge);
    const glow = box(0.42, 0.015, 0.02, std(0xb45cff, { emissive: 0xb45cff, emissiveIntensity: 0.8 })); glow.position.set(0, 0.075, 0.236); g.add(glow);
    return g;
  },
  dicepack: () => {
    const t = canvas(64, 64, g => { g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#c4161c'; for (const [x, y] of [[16, 16], [48, 48], [32, 32], [48, 16], [16, 48]]) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); } });
    const d = box(0.38, 0.38, 0.22, std(0xffffff, { map: t })); d.position.set(0, -0.02, -0.3); d.rotation.z = 0.15;
    const g = new THREE.Group(); g.add(d); return g;
  },
  drink: () => {
    const g = new THREE.Group();
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.045, 0.16, 12), new THREE.MeshStandardMaterial({ color: 0xff8a3d, transparent: true, opacity: 0.8, roughness: 0.1, emissive: 0x552200 }));
    const straw = box(0.015, 0.16, 0.015, std(0xffffff)); straw.position.set(0.02, 0.1, 0); straw.rotation.z = -0.25;
    g.add(glass, straw); g.position.set(0, -0.06, 0.08); return g;
  },
};
export const COSMETIC_SLOTS = { partyhat: 'head', tophat: 'head', crown: 'head', shades: 'face', dicepack: 'back', drink: 'hand' };
export function makeCosmetic(id) { return COS[id] ? COS[id]() : null; }

// ------------------------------------------------------------------ the character
export function createAvatar(color = '#e5484d') {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const jacket = std(JACKET), skin = std(SKIN), pants = std(PANTS);
  // legs (pivot at hip)
  const legs = [];
  for (const side of [1, -1]) {
    const pivot = new THREE.Group(); pivot.position.set(0.15 * side, 0.78, 0);
    const leg = box(0.27, 0.7, 0.3, pants); leg.position.y = -0.35; pivot.add(leg);
    const shoe = box(0.28, 0.1, 0.36, std(SHOE, { roughness: 0.3 })); shoe.position.set(0, -0.73, 0.03); pivot.add(shoe);
    body.add(pivot); legs.push(pivot);
  }
  // torso
  const torsoMats = [jacket, jacket, jacket, jacket, std(0xffffff, { map: torsoFront(color) }), jacket];
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.66, 0.36), torsoMats); torso.position.y = 1.1; body.add(torso);
  // arms (pivot at shoulder). arms[0] = left (+x), arms[1] = right (-x)
  const arms = [], hands = [];
  for (const side of [1, -1]) {
    const pivot = new THREE.Group(); pivot.position.set(0.43 * side, 1.38, 0);
    const sleeve = box(0.21, 0.5, 0.24, jacket); sleeve.position.y = -0.25; pivot.add(sleeve);
    const cuff = box(0.22, 0.05, 0.25, std(0xf5f0e6)); cuff.position.y = -0.5; pivot.add(cuff);
    const hand = box(0.19, 0.16, 0.2, skin); hand.position.y = -0.6; pivot.add(hand);
    body.add(pivot); arms.push(pivot); hands.push(hand);
  }
  // head (pivot at neck)
  const head = new THREE.Group(); head.position.y = 1.43; body.add(head);
  const hair = std(0x5a3a22);
  const faceMat = std(0xffffff, { map: faceTexture('happy') });
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.44), [skin, skin, hair, skin, faceMat, hair]); skull.position.y = 0.23; head.add(skull);
  const hairTop = box(0.48, 0.08, 0.46, hair); hairTop.position.y = 0.45; head.add(hairTop);
  const slots = { head: new THREE.Group(), face: new THREE.Group(), back: new THREE.Group(), hand: new THREE.Group() };
  head.add(slots.head); head.add(slots.face); slots.head.position.y = 0.22; slots.face.position.y = 0.24;
  slots.back.position.y = 1.15; body.add(slots.back);
  slots.hand.position.y = -0.62; arms[0].add(slots.hand);

  const av = {
    root, body, legs, arms, head, faceMat, color, eq: {},
    state: 0, t: Math.random() * 10, emote: null, emoteT: 0, emoteDur: 0, speed: 0,
    setLook(eq = {}) {
      for (const s of Object.keys(slots)) {
        if (av.eq[s] === eq[s]) continue;
        slots[s].clear();
        const m = eq[s] && makeCosmetic(eq[s]); if (m) slots[s].add(m);
      }
      av.eq = { ...eq };
      hairTop.visible = !eq.head;
    },
    playEmote(name) {
      av.emote = name; av.emoteT = 0;
      av.emoteDur = { Wave: 1.6, ThumbsUp: 1.4, Laugh: 1.6, Cheer: 1.6, Dance: 3.5, Heart: 1.8, Clap: 1.6 }[name] || 1.5;
    },
    update(dt) {
      av.t += dt;
      const t = av.t, st = av.state;
      // reset pose
      for (const a of arms) a.rotation.set(0, 0, 0);
      for (const l of legs) l.rotation.set(0, 0, 0);
      head.rotation.set(0, 0, 0); body.position.set(0, 0, 0); body.rotation.set(0, 0, 0);
      let face = 'happy';
      if (st === 1 || st === 2) {
        const f = st === 2 ? 11 : 7.5, a = st === 2 ? 0.95 : 0.6, s = Math.sin(t * f);
        legs[0].rotation.x = s * a; legs[1].rotation.x = -s * a;
        arms[0].rotation.x = -s * a * 0.9; arms[1].rotation.x = s * a * 0.9;
        body.position.y = Math.abs(Math.cos(t * f)) * (st === 2 ? 0.07 : 0.04);
        if (st === 2) body.rotation.x = 0.12;
      } else if (st === 3) {
        legs[0].rotation.x = -0.6; legs[1].rotation.x = 0.3; arms[0].rotation.z = 0.9; arms[1].rotation.z = -0.9;
      } else if (st === 4) {
        legs[0].rotation.x = legs[1].rotation.x = -Math.PI / 2;
        body.position.y = -0.3; arms[0].rotation.x = arms[1].rotation.x = -0.75;
      } else {
        body.position.y = Math.sin(t * 2) * 0.008; arms[0].rotation.z = 0.05 + Math.sin(t * 2) * 0.02; arms[1].rotation.z = -0.05 - Math.sin(t * 2) * 0.02;
      }
      if (av.emote) {
        av.emoteT += dt;
        const e = av.emoteT, k = Math.min(1, e * 6, (av.emoteDur - e) * 6);
        const R = arms[1], L = arms[0];
        switch (av.emote) {
          case 'Wave': R.rotation.z = -2.95 * k; R.rotation.x = 0; R.rotation.y = 0; R.rotation.z += Math.sin(e * 14) * 0.35 * k; break;
          case 'ThumbsUp': R.rotation.x = -1.6 * k; R.rotation.z = -0.3 * k; head.rotation.z = 0.15 * k; break;
          case 'Laugh': face = 'laugh'; head.rotation.x = -0.35 * k; body.rotation.x = Math.sin(e * 22) * 0.05 * k; L.rotation.x = R.rotation.x = -0.6 * k; L.rotation.z = 0.4 * k; R.rotation.z = -0.4 * k; break;
          case 'Cheer': { const p = Math.abs(Math.sin(e * 9)); L.rotation.z = (2.75 + p * 0.3) * k; R.rotation.z = -(2.75 + p * 0.3) * k; body.position.y += p * 0.12 * k; face = 'laugh'; break; }
          case 'Dance': { const s = Math.sin(e * 8); L.rotation.z = (1.4 + s * 1.1) * k; R.rotation.z = -(1.4 - s * 1.1) * k; body.rotation.y = Math.sin(e * 4) * 0.6 * k; body.position.y += Math.abs(s) * 0.08; legs[0].rotation.x = s * 0.4 * k; legs[1].rotation.x = -s * 0.4 * k; face = 'laugh'; break; }
          case 'Heart': face = 'love'; L.rotation.z = 2.85 * k; R.rotation.z = -2.85 * k; L.rotation.x = R.rotation.x = -0.35 * k; break;
          case 'Clap': { const c = Math.abs(Math.sin(e * 14)); L.rotation.x = R.rotation.x = -1.3 * k; L.rotation.y = -(0.3 + c * 0.4) * k; R.rotation.y = (0.3 + c * 0.4) * k; break; }
        }
        if (e >= av.emoteDur) av.emote = null;
      }
      const ft = faceTexture(face);
      if (faceMat.map !== ft) { faceMat.map = ft; faceMat.needsUpdate = true; }
    },
  };
  return av;
}

// ------------------------------------------------------------------ labels above heads
export function nameTag(name, color, lvl) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 112;
  const g = c.getContext('2d');
  g.font = '700 50px Segoe UI'; const tw = g.measureText(name).width;
  const badge = lvl ? 92 : 0, w = Math.min(500, tw + 44 + badge);
  g.fillStyle = 'rgba(20,8,10,.72)'; g.beginPath(); g.roundRect(256 - w / 2, 18, w, 70, 35); g.fill();
  g.strokeStyle = 'rgba(212,164,64,.8)'; g.lineWidth = 3; g.stroke();
  if (lvl) { g.fillStyle = '#d4a440'; g.beginPath(); g.roundRect(256 - w / 2 + 10, 28, 82, 50, 25); g.fill(); g.fillStyle = '#2a1405'; g.font = '800 30px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Lv' + lvl, 256 - w / 2 + 51, 54); }
  g.font = '700 50px Segoe UI'; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 256 + badge / 2, 54);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false })); s.scale.set(1.7, 0.37, 1); s.position.y = 2.25;
  return s;
}
const EMOJI = { Wave: '👋', ThumbsUp: '👍', Laugh: '😆', Cheer: '🎉', Dance: '💃', Heart: '❤️', Clap: '👏' };
const bubbleTex = {};
export function emoteBubble(name) {
  if (!bubbleTex[name]) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 128;
    const g = c.getContext('2d'); g.fillStyle = 'rgba(255,255,255,.92)'; g.beginPath(); g.arc(64, 60, 52, 0, 7); g.fill();
    g.beginPath(); g.moveTo(50, 105); g.lineTo(64, 124); g.lineTo(76, 105); g.fill();
    g.font = '64px "Segoe UI Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(EMOJI[name] || '🙂', 64, 64);
    bubbleTex[name] = new THREE.CanvasTexture(c); bubbleTex[name].colorSpace = THREE.SRGBColorSpace;
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: bubbleTex[name], depthWrite: false })); s.scale.set(0.5, 0.5, 1); s.position.y = 2.75;
  return s;
}
export { EMOJI };
