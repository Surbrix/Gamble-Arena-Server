// First-person hands (low-poly, suit sleeves), drawn in their own pass so they never clip into walls.
// play(name): 'interact' | 'chip' | 'Wave' | 'ThumbsUp' | 'Laugh' | 'Cheer' | 'Dance' | 'Heart' | 'Clap'
import * as THREE from 'three';

const SKIN = 0xf1c27d;
const POSES = {           // finger curl [index, middle, ring, pinky], thumb [yaw, pitch]
  relaxed: { f: [0.35, 0.45, 0.5, 0.55], th: [0.55, 0] },
  open: { f: [0, 0, 0, 0], th: [0.85, 0] },
  fist: { f: [1.5, 1.5, 1.5, 1.5], th: [1.25, -0.2] },
  point: { f: [0, 1.5, 1.5, 1.5], th: [1.2, -0.2] },
  thumb: { f: [1.5, 1.5, 1.5, 1.5], th: [0, 1.3] },
  grab: { f: [0.95, 1.0, 1.05, 1.1], th: [0.9, -0.1] },
};

function buildHand(right) {
  const mat = new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.7, side: THREE.DoubleSide });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x3a2450, roughness: 0.8, side: THREE.DoubleSide });
  const cuffMat = new THREE.MeshStandardMaterial({ color: 0xf5f0e6, roughness: 0.8, side: THREE.DoubleSide });
  const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  const hand = new THREE.Group();
  const sleeve = box(0.095, 0.085, 0.2, sleeveMat); sleeve.position.set(0, 0.004, 0.13); hand.add(sleeve);
  const cuff = box(0.1, 0.09, 0.025, cuffMat); cuff.position.z = 0.03; hand.add(cuff);
  const palm = box(0.1, 0.038, 0.105, mat); palm.position.z = -0.052; hand.add(palm);
  const fingers = [];
  [-0.035, -0.012, 0.012, 0.035].forEach((x, i) => {
    const p1 = new THREE.Group(); p1.position.set(x, 0, -0.103); hand.add(p1);
    const len = i === 3 ? 0.035 : 0.045;
    const s1 = box(0.021, 0.026, len, mat); s1.position.z = -len / 2; p1.add(s1);
    const p2 = new THREE.Group(); p2.position.z = -len; p1.add(p2);
    const s2 = box(0.02, 0.024, 0.032, mat); s2.position.z = -0.016; p2.add(s2);
    fingers.push([p1, p2]);
  });
  const th = new THREE.Group(); th.position.set(-0.05, -0.004, -0.02); hand.add(th);
  const t1 = box(0.026, 0.028, 0.055, mat); t1.position.z = -0.027; th.add(t1);
  // chip stack held between the fingers
  const chips = new THREE.Group();
  [0xc4161c, 0x2b6cd6, 0x1f8a4c, 0xc4161c].forEach((c, i) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.011, 18), new THREE.MeshStandardMaterial({ color: c, roughness: 0.4 }));
    m.position.y = -0.03 - i * 0.012; chips.add(m);
    const edge = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.003, 4, 18), new THREE.MeshBasicMaterial({ color: 0xffffff })); edge.rotation.x = Math.PI / 2; edge.position.y = m.position.y; chips.add(edge);
  });
  chips.position.set(0, 0, -0.1); chips.visible = false; hand.add(chips);
  if (!right) hand.scale.x = -1; // left hand = mirrored right hand
  return { g: hand, fingers, th, chips, cur: JSON.parse(JSON.stringify(POSES.relaxed)) };
}

export function createHands(camera) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffe2b8, 0x502020, 2.2));
  const key = new THREE.DirectionalLight(0xffe0b0, 1.6); key.position.set(0.5, 1, 0.6); scene.add(key);
  const cam = new THREE.PerspectiveCamera(camera.fov, camera.aspect, 0.01, 5);
  const R = buildHand(true), L = buildHand(false);
  scene.add(R.g, L.g);
  const H = { scene, cam, visible: true, anim: null, animT: 0, animDur: 0, t: 0, step: 0 };
  const BASE = { R: new THREE.Vector3(0.25, -0.24, -0.55), L: new THREE.Vector3(-0.25, -0.24, -0.55) };
  const tmp = { pos: new THREE.Vector3(), rot: new THREE.Euler() };

  H.play = (name) => {
    H.anim = name; H.animT = 0;
    H.animDur = { interact: 0.4, chip: 0.75, Wave: 1.4, ThumbsUp: 1.3, Laugh: 1.3, Cheer: 1.5, Dance: 2.4, Heart: 1.6, Clap: 1.5 }[name] || 1;
  };
  // what each hand should be doing right now -> {x,y,z, rx,ry,rz, pose}
  function target(side, s, t, moving) {
    const right = side === 'R', b = BASE[side], sx = right ? 1 : -1;
    const bob = moving ? Math.sin(H.step) * 0.012 : Math.sin(t * 1.6) * 0.004;
    const sway = moving ? Math.cos(H.step * 0.5) * 0.01 * sx : 0;
    let o = { x: b.x + sway, y: b.y + bob, z: b.z, rx: 0.32, ry: 0.28 * sx, rz: 0.3 * sx, pose: 'relaxed', chips: false };
    if (!H.anim) return o;
    const e = H.animT, d = H.animDur, k = Math.min(1, e / 0.18, (d - e) / 0.2), u = e / d;
    switch (H.anim) {
      case 'interact': if (right) { o.z -= 0.16 * Math.sin(u * Math.PI); o.y += 0.05 * Math.sin(u * Math.PI); o.x -= 0.06 * Math.sin(u * Math.PI); o.pose = 'point'; } break;
      case 'chip':
        if (right) {
          o.chips = u < 0.62; o.pose = u < 0.62 ? 'grab' : 'open';
          const reach = Math.sin(Math.min(1, u * 1.4) * Math.PI);
          o.z -= 0.2 * reach; o.y -= 0.05 * reach; o.x -= 0.08 * reach; o.rx = 0.12 + 0.3 * reach;
        } break;
      case 'Wave': if (right) { o.x = 0.2; o.y = -0.08 * k + b.y * (1 - k); o.z = -0.5; o.rx = Math.PI / 2 * k; o.rz = Math.sin(e * 12) * 0.45 * k; o.ry = 0; o.pose = 'open'; } break;
      case 'ThumbsUp': if (right) { o.x = 0.16; o.y = b.y + 0.12 * k; o.z = -0.45; o.rz = -1.35 * k; o.rx = 0.2; o.ry = 0; o.pose = 'thumb'; } break;
      case 'Cheer': { const p = Math.abs(Math.sin(e * 9)) * k; o.x = 0.22 * sx; o.y = b.y + (0.2 + 0.08 * p) * k; o.rx = Math.PI / 2 * k; o.ry = 0; o.rz = 0; o.pose = 'fist'; break; }
      case 'Laugh': { o.y += Math.sin(e * 25) * 0.012 * k; o.x -= 0.05 * sx * k; o.pose = 'open'; break; }
      case 'Dance': { const s = Math.sin(e * 7 + (right ? 0 : Math.PI)); o.y = b.y + (0.1 + 0.1 * s) * k; o.rx = (0.6 + 0.6 * s) * k; o.pose = 'point'; break; }
      case 'Heart': { o.x = 0.055 * sx * k + b.x * (1 - k); o.y = b.y + 0.15 * k; o.z = -0.42; o.rx = Math.PI / 2 * k; o.ry = -0.5 * sx * k; o.rz = 0.6 * sx * k; o.pose = 'grab'; break; }
      case 'Clap': { const c = Math.abs(Math.sin(e * 12)); o.x = (0.035 + 0.1 * c) * sx * k + b.x * (1 - k); o.y = b.y + 0.1 * k; o.z = -0.42; o.rz = -1.4 * sx * k; o.ry = 0; o.pose = 'open'; break; }
    }
    return o;
  }
  function apply(h, o, k) {
    h.g.position.lerp(tmp.pos.set(o.x, o.y, o.z), k);
    h.g.rotation.x += (o.rx - h.g.rotation.x) * k; h.g.rotation.y += (o.ry - h.g.rotation.y) * k; h.g.rotation.z += (o.rz - h.g.rotation.z) * k;
    const p = POSES[o.pose];
    for (let i = 0; i < 4; i++) {
      h.cur.f[i] += (p.f[i] - h.cur.f[i]) * k;
      h.fingers[i][0].rotation.x = -h.cur.f[i]; h.fingers[i][1].rotation.x = -h.cur.f[i] * 0.9;
    }
    h.cur.th[0] += (p.th[0] - h.cur.th[0]) * k; h.cur.th[1] += (p.th[1] - h.cur.th[1]) * k;
    h.th.rotation.set(h.cur.th[1], h.cur.th[0], 0);
    h.chips.visible = o.chips;
  }
  H.update = (dt, moving, speed) => {
    H.t += dt;
    if (moving) H.step += dt * (speed > 4.5 ? 11 : 7.5);
    if (H.anim) { H.animT += dt; if (H.animT >= H.animDur) H.anim = null; }
    const k = 1 - Math.exp(-dt * 16);
    apply(R, target('R', H, H.t, moving), k);
    apply(L, target('L', H, H.t, moving), k);
  };
  H.setFov = (fov, aspect) => { cam.fov = fov; cam.aspect = aspect; cam.updateProjectionMatrix(); };
  H.setSleeve = (color) => { for (const h of [R, L]) h.g.children[0].material.color.set(color); };
  return H;
}
