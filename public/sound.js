// All Gamble Arena sounds, made in code with the Web Audio API (no audio files to download or license).
// Sounds with a position ({x, z}) get quieter with distance and pan left/right from where you look.
export function createSound() {
  let ac = null, master, sfxG, musicG, ambG, noiseBuf, brownBuf;
  const ls = (k, d) => { const v = localStorage.getItem(k); return v === null ? d : +v; };
  const vol = { master: ls('ga_vol_master', 0.8), music: ls('ga_vol_music', 0.35), sfx: ls('ga_vol_sfx', 0.8) };
  let muted = localStorage.getItem('ga_muted') === '1';
  const L = { x: 0, z: 0, yaw: 0 };

  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain(); master.connect(ac.destination);
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    comp.connect(master);
    sfxG = ac.createGain(); sfxG.connect(comp);
    musicG = ac.createGain(); musicG.connect(comp);
    ambG = ac.createGain(); ambG.connect(comp);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    brownBuf = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate);
    const b = brownBuf.getChannelData(0); let last = 0;
    for (let i = 0; i < b.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }
    applyVol();
    startMusic(); startAmbience();
  }
  function applyVol() {
    if (!ac) return;
    const t = ac.currentTime;
    master.gain.setTargetAtTime(muted ? 0 : vol.master, t, 0.05);
    sfxG.gain.setTargetAtTime(vol.sfx, t, 0.05);
    musicG.gain.setTargetAtTime(vol.music, t, 0.05);
    ambG.gain.setTargetAtTime(vol.music * 0.9 + 0.1, t, 0.05);
  }
  function setVol(k, v) { vol[k] = v; localStorage.setItem('ga_vol_' + k, v); applyVol(); }
  function toggleMute() { muted = !muted; localStorage.setItem('ga_muted', muted ? '1' : '0'); applyVol(); return muted; }

  // ---------------------------------------------------------------- building blocks
  function out(pan, dest) {
    let node = dest || sfxG;
    if (pan) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(node); node = p; }
    return node;
  }
  function env(g, t, vol, a, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  function tone({ f = 440, f2, dur = 0.2, type = 'sine', vol = 0.3, at = 0, a = 0.005, pan = 0, dest, lp, k = 1 } = {}) {
    if (!ac || vol * k < 0.002) return;
    const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    env(g, t, vol * k, a, dur);
    let n = o;
    if (lp) { const fl = ac.createBiquadFilter(); fl.frequency.value = lp; o.connect(fl); n = fl; }
    n.connect(g); g.connect(out(pan, dest));
    o.start(t); o.stop(t + dur + 0.05);
  }
  function noise({ dur = 0.1, vol = 0.3, at = 0, type = 'bandpass', f = 2000, f2, q = 1, pan = 0, dest, a = 0.002, k = 1, buf } = {}) {
    if (!ac || vol * k < 0.002) return;
    const t = ac.currentTime + at, s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = buf || noiseBuf; s.loop = true;
    fl.type = type; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur); fl.Q.value = q;
    env(g, t, vol * k, a, dur);
    s.connect(fl); fl.connect(g); g.connect(out(pan, dest));
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

  // where a sound is relative to the listener -> { k: loudness 0..1, pan }
  function where(pos) {
    if (!pos) return { k: 1, pan: 0 };
    const dx = pos.x - L.x, dz = pos.z - L.z, d = Math.hypot(dx, dz);
    if (d > 32) return { k: 0, pan: 0 };
    const k = Math.min(1, 2.5 / (1 + d * 0.6)) * Math.max(0, 1 - d / 32) + (d < 2.5 ? 0.15 : 0);
    const rx = Math.cos(L.yaw), rz = -Math.sin(L.yaw); // listener's right
    const pan = d > 0.3 ? (dx * rx + dz * rz) / d * 0.75 : 0;
    return { k: Math.min(1, k), pan };
  }

  // ---------------------------------------------------------------- effects
  const FX = {
    click: () => tone({ f: 1900, dur: 0.035, type: 'square', vol: 0.03 }),
    chip: (w) => { noise({ ...w, f: 3600, q: 3, dur: 0.035, vol: 0.3 }); noise({ ...w, at: 0.05, f: 3000, q: 3, dur: 0.03, vol: 0.2 }); tone({ ...w, f: 2700, dur: 0.05, vol: 0.04 }); },
    lever: (w) => { for (let i = 0; i < 7; i++) noise({ ...w, at: i * 0.028, f: 1400 + i * 120, q: 4, dur: 0.02, vol: 0.14 }); tone({ ...w, at: 0.22, f: 140, f2: 70, dur: 0.18, type: 'triangle', vol: 0.3 }); },
    reelTick: (w) => noise({ ...w, f: 2600, q: 4, dur: 0.015, vol: 0.07 }),
    reelStop: (w) => { tone({ ...w, f: 190, f2: 85, dur: 0.13, type: 'triangle', vol: 0.3 }); noise({ ...w, f: 900, dur: 0.05, vol: 0.18 }); },
    card: (w) => { noise({ ...w, f: 3200, f2: 1300, q: 1.5, dur: 0.09, vol: 0.22 }); noise({ ...w, at: 0.08, type: 'lowpass', f: 900, dur: 0.035, vol: 0.2 }); },
    peg: (w, i = 0) => tone({ ...w, f: 1100 + Math.random() * 500 - i * 25, dur: 0.07, vol: 0.07 }),
    pegLand: (w) => { tone({ ...w, f: 520, dur: 0.12, type: 'triangle', vol: 0.15 }); noise({ ...w, type: 'lowpass', f: 600, dur: 0.06, vol: 0.15 }); },
    dice: (w) => { for (let i = 0; i < 7; i++) { const at = i * 0.07 + Math.random() * 0.05; noise({ ...w, at, f: 2800 + Math.random() * 1500, q: 5, dur: 0.02, vol: 0.25 * (1 - i / 9) }); tone({ ...w, at, f: 700 + Math.random() * 400, dur: 0.03, vol: 0.05 }); } },
    ballRoll: (w, dur = 7.6) => {
      noise({ ...w, f: 2800, f2: 700, q: 6, dur, a: 0.4, vol: 0.12 });
      for (let i = 0; i < 9; i++) noise({ ...w, at: dur * 0.68 + i * (0.06 + i * 0.035), f: 4200, q: 6, dur: 0.018, vol: 0.28 * (1 - i / 10) });
    },
    win: (w, level = 1) => {
      const notes = level >= 3 ? [72, 76, 79, 84, 79, 84, 88, 91] : level === 2 ? [72, 76, 79, 84, 88] : [76, 79, 84];
      notes.forEach((n, i) => { tone({ ...w, at: i * 0.09, f: mtof(n), dur: 0.35, type: 'triangle', vol: 0.16 }); tone({ ...w, at: i * 0.09, f: mtof(n + 12), dur: 0.2, type: 'sine', vol: 0.05 }); });
      const coins = level >= 3 ? 26 : level === 2 ? 12 : 5;
      for (let i = 0; i < coins; i++) tone({ ...w, at: 0.15 + i * 0.06 + Math.random() * 0.04, f: 2200 + Math.random() * 1600, dur: 0.12, vol: 0.05 });
    },
    lose: (w) => { tone({ ...w, f: 330, f2: 300, dur: 0.2, type: 'triangle', vol: 0.12 }); tone({ ...w, at: 0.17, f: 247, f2: 220, dur: 0.35, type: 'triangle', vol: 0.12 }); },
    boom: (w) => { noise({ ...w, type: 'lowpass', f: 1200, f2: 60, dur: 0.9, vol: 0.5, q: 0.7 }); tone({ ...w, f: 160, f2: 38, dur: 0.7, type: 'square', vol: 0.25, lp: 500 }); },
    cashout: (w) => { tone({ ...w, f: 1319, dur: 0.3, vol: 0.14 }); tone({ ...w, at: 0.07, f: 1760, dur: 0.4, vol: 0.12 }); for (let i = 0; i < 6; i++) tone({ ...w, at: 0.1 + i * 0.05, f: 2400 + Math.random() * 1200, dur: 0.1, vol: 0.05 }); },
    step: (w) => noise({ ...w, type: 'lowpass', f: 260 + Math.random() * 120, q: 0.8, dur: 0.07, vol: 0.12 }),
    land: (w) => noise({ ...w, type: 'lowpass', f: 220, q: 0.8, dur: 0.12, vol: 0.25 }),
    pop: () => tone({ f: 880, f2: 1320, dur: 0.08, vol: 0.07 }),
    chime: () => { tone({ f: 659, dur: 0.35, vol: 0.08 }); tone({ at: 0.11, f: 988, dur: 0.45, vol: 0.08 }); },
    ding: () => tone({ f: 1047, dur: 0.5, vol: 0.07, type: 'triangle' }),
    fanfare: () => [60, 64, 67, 72].forEach((n, i) => { tone({ at: i * 0.12, f: mtof(n), dur: i === 3 ? 0.8 : 0.25, type: 'sawtooth', vol: 0.07, lp: 1800 }); tone({ at: i * 0.12, f: mtof(n + 7), dur: i === 3 ? 0.8 : 0.25, type: 'sawtooth', vol: 0.04, lp: 1800 }); }),
    creak: (w) => { noise({ ...w, type: 'lowpass', f: 300, dur: 0.12, vol: 0.18 }); tone({ ...w, at: 0.05, f: 210, f2: 160, dur: 0.18, type: 'sawtooth', vol: 0.03, lp: 700 }); },
    open: () => { noise({ f: 1500, f2: 3500, q: 1, dur: 0.12, vol: 0.06 }); },
    err: () => { tone({ f: 220, dur: 0.12, type: 'square', vol: 0.04, lp: 900 }); tone({ at: 0.12, f: 196, dur: 0.16, type: 'square', vol: 0.04, lp: 900 }); },
  };
  function play(name, pos, ...args) {
    if (!ac || !FX[name]) return;
    const w = where(pos);
    if (w.k <= 0.01) return;
    FX[name](w, ...args);
  }

  // crash: a rising hum while the multiplier climbs
  let hum = null;
  function crashHum(on, mult = 1, pos) {
    if (!ac) return;
    if (!on) { if (hum) { const t = ac.currentTime; hum.g.gain.setTargetAtTime(0.0001, t, 0.05); const h = hum; setTimeout(() => { h.o1.stop(); h.o2.stop(); }, 300); hum = null; } return; }
    if (!hum) {
      const o1 = ac.createOscillator(), o2 = ac.createOscillator(), fl = ac.createBiquadFilter(), g = ac.createGain(), p = ac.createStereoPanner();
      o1.type = 'sawtooth'; o2.type = 'sine'; fl.frequency.value = 900; g.gain.value = 0.0001;
      o1.connect(fl); o2.connect(fl); fl.connect(g); g.connect(p); p.connect(sfxG); o1.start(); o2.start();
      hum = { o1, o2, g, p };
    }
    const w = where(pos), t = ac.currentTime, f = Math.min(900, 90 * Math.pow(mult, 0.75));
    hum.o1.frequency.setTargetAtTime(f, t, 0.05); hum.o2.frequency.setTargetAtTime(f * 2.005, t, 0.05);
    hum.g.gain.setTargetAtTime(0.05 * w.k, t, 0.1); hum.p.pan.setTargetAtTime(w.pan, t, 0.1);
  }

  // ---------------------------------------------------------------- music: a soft lounge-jazz loop (ii-V-I-VI in C)
  function startMusic() {
    const bpm = 84, beat = 60 / bpm, swing = 0.62;
    const chords = [
      { v: [53, 57, 60, 64], bass: [38, 41, 45, 42] },   // Dm9
      { v: [53, 59, 62, 64], bass: [43, 47, 50, 47] },   // G13
      { v: [52, 55, 59, 62], bass: [36, 40, 43, 44] },   // Cmaj9
      { v: [55, 58, 61, 64], bass: [45, 49, 52, 39] },   // A7b9
    ];
    const scale = [62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79];
    let bar = 0, next = ac.currentTime + 0.3;
    const ep = (m, t, len, v) => { // electric-piano-ish note
      const f = mtof(m);
      tone({ f, dur: len, vol: v, at: t - ac.currentTime, a: 0.01, dest: musicG, lp: 2200 });
      tone({ f: f * 2, dur: len * 0.5, vol: v * 0.3, at: t - ac.currentTime, a: 0.005, dest: musicG });
    };
    const sched = () => {
      if (!ac) return;
      while (next < ac.currentTime + 0.5) {
        const ch = chords[bar % 4], t0 = next;
        // walking bass
        ch.bass.forEach((m, i) => tone({ f: mtof(m), dur: beat * 0.95, vol: 0.16, at: t0 + i * beat - ac.currentTime, a: 0.01, type: 'triangle', dest: musicG, lp: 700 }));
        // piano comping: beat 1 and the "and" of 2 (swung)
        for (const m of ch.v) { ep(m, t0, beat * 1.4, 0.035); ep(m, t0 + beat * (1 + swing), beat * 0.9, 0.028); }
        // ride cymbal: spang, spang-a-lang
        for (let i = 0; i < 4; i++) {
          noise({ type: 'highpass', f: 7000, dur: 0.12, vol: 0.022, at: t0 + i * beat - ac.currentTime, dest: musicG });
          if (i % 2 === 1) noise({ type: 'highpass', f: 7500, dur: 0.06, vol: 0.014, at: t0 + (i + swing) * beat - ac.currentTime, dest: musicG });
        }
        // vibraphone noodle now and then
        if (Math.random() < 0.55) {
          const n = 2 + Math.floor(Math.random() * 4); let idx = Math.floor(Math.random() * scale.length);
          for (let i = 0; i < n; i++) {
            idx = Math.max(0, Math.min(scale.length - 1, idx + (Math.floor(Math.random() * 5) - 2)));
            const at = t0 + (1 + i * (i % 2 ? 1 - swing : swing)) * beat - ac.currentTime;
            tone({ f: mtof(scale[idx]), dur: 0.9, vol: 0.03, at, a: 0.004, dest: musicG });
            tone({ f: mtof(scale[idx]) * 4, dur: 0.25, vol: 0.006, at, a: 0.002, dest: musicG });
          }
        }
        next += beat * 4; bar++;
      }
    };
    setInterval(sched, 120); sched();
  }
  // background crowd murmur + far-away slot machines
  function startAmbience() {
    const s = ac.createBufferSource(); s.buffer = brownBuf; s.loop = true;
    const fl = ac.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 420; fl.Q.value = 0.6;
    const g = ac.createGain(); g.gain.value = 0.05;
    const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 0.17; lg.gain.value = 0.02; lfo.connect(lg); lg.connect(g.gain); lfo.start();
    s.connect(fl); fl.connect(g); g.connect(ambG); s.start();
    const far = () => {
      if (ac) {
        const base = 72 + Math.floor(Math.random() * 5);
        [0, 4, 7, 12].forEach((n, i) => tone({ at: i * 0.08, f: mtof(base + n), dur: 0.25, vol: 0.012, type: 'square', dest: ambG, lp: 1500 }));
      }
      setTimeout(far, 7000 + Math.random() * 12000);
    };
    setTimeout(far, 4000);
  }

  return {
    init, play, crashHum, setVol, toggleMute, vol, get muted() { return muted; },
    get ctx() { return ac; }, names: Object.keys(FX), // for testing
    listener(x, z, yaw) { L.x = x; L.z = z; L.yaw = yaw; },
  };
}
