// The game panels that open when you walk up to a machine or table and press E.
import * as S from './shared.js';

const $ = id => document.getElementById(id);
export const ICONS = { partyhat: '🥳', tophat: '🎩', crown: '👑', shades: '🕶️', dicepack: '🎲', drink: '🍹' };
const SLOT_NAMES = { head: 'Head', face: 'Face', back: 'Back', hand: 'Hand' };
const h = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };

export function createUI(app) {
  // app: { send(msg), myId(), coins(), state: { rl, bj, cr }, onClose(), localNow() }
  const panel = $('panel'), body = $('pbody'), title = $('ptitle');
  let cur = null; // { kind, idx, onMsg(m), tick(now), close() }
  let lastBet = +localStorage.getItem('ga_bet') || 50;

  function betBox(label = 'Bet') {
    const el = h(`<div class="betbox"><span>${label}</span><button data-k="half">½</button><input type="number" min="1" step="1" value="${lastBet}"><button data-k="dbl">2x</button><button data-k="max">Max</button></div>`);
    const inp = el.querySelector('input');
    el.addEventListener('click', e => {
      const k = e.target.dataset.k; if (!k) return;
      let v = Math.floor(+inp.value || 1);
      v = k === 'half' ? Math.max(1, Math.floor(v / 2)) : k === 'dbl' ? v * 2 : Math.max(1, Math.min(100000, app.coins()));
      inp.value = Math.min(100000, v);
    });
    return { el, get: () => { const v = Math.max(1, Math.min(100000, Math.floor(+inp.value || 1))); inp.value = v; lastBet = v; localStorage.setItem('ga_bet', v); return v; } };
  }
  const say = (el, text, cls = '') => { el.textContent = text; el.className = 'msg ' + cls; };

  function open(kind, idx) {
    close(true);
    body.innerHTML = '';
    const make = PANELS[kind];
    if (!make) return;
    cur = make(idx) || {};
    cur.kind = kind; cur.idx = idx;
    panel.classList.remove('hidden');
  }
  function close(silent) {
    if (!cur) return;
    if (cur.close) cur.close();
    cur = null;
    panel.classList.add('hidden');
    if (!silent) app.onClose();
  }
  $('pclose').onclick = () => close();
  panel.addEventListener('click', e => { if (e.target.closest('button')) app.snd.play('click'); });

  const PANELS = {
    // ------------------------------------------------ SLOTS
    slot(idx) {
      title.textContent = 'Slot Machine ' + (idx + 1);
      const reels = h(`<div class="reels"><div class="reel"><span></span></div><div class="reel"><span></span></div><div class="reel"><span></span></div></div>`);
      const reelEls = [...reels.querySelectorAll('.reel')];
      const show = (r, s) => { const sp = reelEls[r].firstChild; sp.textContent = S.SYMS[s]; sp.style.fontFamily = s === 'seven' ? 'Georgia' : ''; };
      ['seven', 'seven', 'seven'].forEach((s, i) => show(i, s));
      const msg = h(`<div class="msg">Three in a row wins. Two cherries pay 1.5x.</div>`);
      const bet = betBox();
      const btn = h(`<button class="big">SPIN</button>`);
      const pay = h(`<div class="paytable">${Object.entries(S.TRIPLE).reverse().map(([k, v]) => `<span>${S.SYMS[k] === '7' ? '<b style="color:#e33">7</b>' : S.SYMS[k]} x3</span><span>${v}x</span>`).join('')}<span>🍒🍒 any</span><span>1.5x</span></div>`);
      body.append(reels, msg, h('<div class="row"></div>'), pay);
      body.children[2].append(bet.el, btn);
      let spinning = false, timers = [];
      btn.onclick = () => { if (spinning) return; spinning = true; btn.disabled = true; say(msg, 'Spinning...'); app.send({ t: 'slot', m: idx, bet: bet.get() }); setTimeout(() => { if (spinning && !timers.length) { spinning = false; btn.disabled = false; } }, 1500); };
      return {
        onMsg(m) {
          if (m.t === 'err' && spinning && !timers.length) { spinning = false; btn.disabled = false; say(msg, m.msg, 'lose'); }
          if (m.t !== 'slot' || m.m !== idx) return;
          if (m.id !== app.myId()) { say(msg, 'Someone else is using this machine.'); return; }
          reelEls.forEach(r => r.classList.add('spin'));
          const iv = setInterval(() => reelEls.forEach((r, i) => { if (r.classList.contains('spin')) show(i, S.randSym()); }), 70);
          [1100, 1550, 2000].forEach((t, i) => timers.push(setTimeout(() => { reelEls[i].classList.remove('spin'); show(i, m.reels[i]); }, t)));
          timers.push(setTimeout(() => {
            clearInterval(iv); timers = []; spinning = false; btn.disabled = false;
            if (m.win) say(msg, `WIN ${m.win.toLocaleString()} coins (${m.mult}x)!`, 'win'); else say(msg, 'No win. Try again!', 'lose');
          }, 2100));
        },
        close() { timers.forEach(clearTimeout); },
      };
    },

    // ------------------------------------------------ ROULETTE
    roulette() {
      title.innerHTML = 'Roulette<small>Shared table · everyone bets on the same spin · play coins only</small>';
      // Two columns: animated wheel + last result on the left, chips / board / total on the right.
      const wrap = h(`<div class="rl"><div class="rl-left"><canvas class="rl-wheel" width="720" height="720"></canvas>
        <div class="rl-last"><small>LAST RESULT</small><b>-</b></div><div class="hist"></div></div>
        <div class="rl-right"><div class="rl-status"><span></span><div class="rl-time"><i></i></div></div></div></div>`);
      const cv = wrap.querySelector('canvas'), wg = cv.getContext('2d');
      const lastEl = wrap.querySelector('.rl-last b'), hist = wrap.querySelector('.hist');
      const phase = wrap.querySelector('.rl-status span'), timeBar = wrap.querySelector('.rl-time i');
      const right = wrap.querySelector('.rl-right');
      const chips = h(`<div class="row chips"></div>`);
      let chip = Math.min(lastBet, 1000);
      const chipVals = [1, 10, 50, 100, 500, 1000, 5000];
      if (!chipVals.includes(chip)) chip = 50;
      const chipCols = ['#8d8d96', '#315cb3', '#b23c4d', '#25835e', '#7347c3', '#aa823c', '#1b1b1f'];
      chipVals.forEach((v, i) => { const b = h(`<button style="background:${chipCols[i]}">${v >= 1000 ? v / 1000 + 'k' : v}</button>`); if (v === chip) b.classList.add('on'); b.onclick = () => { chip = v; chips.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); }; chips.append(b); });
      const board = h(`<div class="rlboard"></div>`);
      const cell = (k, text, cls, col, row, span = 1, rspan = 1) => { const d = h(`<div class="${cls}" data-k="${k}" style="grid-column:${col} / span ${span};grid-row:${row} / span ${rspan}">${text}</div>`); board.append(d); };
      cell('n0', '0', 'g', 1, 1, 1, 3);
      for (let c = 0; c < 12; c++) for (let r = 0; r < 3; r++) { const n = c * 3 + (3 - r); cell('n' + n, n, S.RED.has(n) ? 'r' : 'b', c + 2, r + 1); }
      ['c3', 'c2', 'c1'].forEach((k, r) => cell(k, '2:1', 'o', 14, r + 1));
      ['d1', 'd2', 'd3'].forEach((k, i) => cell(k, ['1st 12', '2nd 12', '3rd 12'][i], 'o', 2 + i * 4, 4, 4));
      [['low', '1-18'], ['even', 'EVEN'], ['red', 'RED'], ['black', 'BLACK'], ['odd', 'ODD'], ['high', '19-36']].forEach(([k, t], i) => cell(k, t, k === 'red' ? 'r' : k === 'black' ? 'b' : 'o', 2 + i * 2, 5, 2));
      board.onclick = e => { const k = e.target.dataset && e.target.dataset.k; if (k) { app.snd.play('chip'); app.send({ t: 'rl_bet', k, amt: chip }); } };
      const foot = h(`<div class="rl-foot"><div><small>TOTAL BET</small><b id="rlmine">0</b></div><button id="rlclear">Clear my bets</button></div>`);
      const res = h(`<div class="msg"></div>`), others = h(`<div class="muted"></div>`);
      const help = h(`<details class="rl-help"><summary>How it pays</summary>Numbers pay 35:1 · dozens and columns 2:1 · red/black, odd/even, 1-18/19-36 pay 1:1. Zero loses outside bets.</details>`);
      right.append(h('<div class="rl-lab">1 · Pick a chip</div>'), chips, h('<div class="rl-lab">2 · Click the table to bet</div>'), board, foot, res, others, help);
      body.append(wrap);
      foot.querySelector('#rlclear').onclick = () => app.send({ t: 'rl_clear' });
      const colorName = n => n === 0 ? 'GREEN' : S.RED.has(n) ? 'RED' : 'BLACK';
      function render() {
        const st = app.state.rl; if (!st) return;
        hist.innerHTML = (st.history || []).slice(0, 10).map(n => `<span style="background:${S.numColor(n)}">${n}</span>`).join('');
        const mine = {}; let total = 0; const byOthers = {};
        for (const [id, name, color, k, amt] of st.bets || []) { if (id === app.myId()) { mine[k] = (mine[k] || 0) + amt; total += amt; } else byOthers[name] = (byOthers[name] || 0) + amt; }
        board.querySelectorAll('[data-k]').forEach(d => { const v = mine[d.dataset.k]; d.classList.toggle('bet', !!v); if (v) d.dataset.bet = v >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : v; });
        foot.querySelector('#rlmine').textContent = total.toLocaleString();
        others.textContent = Object.keys(byOthers).length ? 'Also betting: ' + Object.entries(byOthers).map(([n, a]) => `${n} (${a.toLocaleString()})`).join(', ') : '';
        const last = st.phase === 'show' ? st.result : (st.history || [])[0];
        if (last != null) { lastEl.textContent = `${last} ${colorName(last)}`; lastEl.style.color = last === 0 ? '#2dd49a' : S.RED.has(last) ? '#ff6b78' : '#f5f2ea'; }
      }
      render();
      // ---- animated wheel (same European order and timing as the 3D table: 8 s spin, ball settles at 7.6 s)
      const A = Math.PI * 2 / 37, R = 360;
      const wheelFace = document.createElement('canvas'); wheelFace.width = wheelFace.height = 720;
      (g => {
        const c = R;
        g.fillStyle = '#37271e'; g.beginPath(); g.arc(c, c, 352, 0, 7); g.fill();
        g.strokeStyle = '#e8bd68'; g.lineWidth = 8; g.beginPath(); g.arc(c, c, 346, 0, 7); g.stroke();
        g.fillStyle = '#17191d'; g.beginPath(); g.arc(c, c, 300, 0, 7); g.fill();
        S.WHEEL.forEach((n, i) => {
          const a0 = i * A - A / 2 - Math.PI / 2;
          g.fillStyle = n === 0 ? '#168453' : S.RED.has(n) ? '#a62e3c' : '#24262c';
          g.beginPath(); g.moveTo(c, c); g.arc(c, c, 292, a0, a0 + A); g.closePath(); g.fill();
          g.strokeStyle = '#b99a60'; g.lineWidth = 2; g.stroke();
          g.save(); g.translate(c, c); g.rotate(i * A); g.fillStyle = '#fff'; g.font = '700 26px Inter, Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, 0, -262); g.restore();
        });
        g.strokeStyle = '#9d793f'; g.lineWidth = 4; g.beginPath(); g.arc(c, c, 232, 0, 7); g.stroke();
        const cg = g.createRadialGradient(c - 40, c - 40, 10, c, c, 200); cg.addColorStop(0, '#7a5232'); cg.addColorStop(1, '#32251e');
        g.fillStyle = cg; g.beginPath(); g.arc(c, c, 196, 0, 7); g.fill();
        g.strokeStyle = '#d0a55e'; g.lineWidth = 6; g.stroke();
        g.strokeStyle = '#e8bd68'; g.lineWidth = 10; g.lineCap = 'round';
        for (let i = 0; i < 4; i++) { g.save(); g.translate(c, c); g.rotate(i * Math.PI / 4); g.beginPath(); g.moveTo(-120, 0); g.lineTo(120, 0); g.stroke(); g.restore(); }
        const sp = g.createRadialGradient(c - 8, c - 8, 2, c, c, 34); sp.addColorStop(0, '#fff1c8'); sp.addColorStop(1, '#b8862c');
        g.fillStyle = sp; g.beginPath(); g.arc(c, c, 32, 0, 7); g.fill();
      })(wheelFace.getContext('2d'));
      function drawWheel(now) {
        const st = app.state.rl; if (!st) return;
        const th = now / 1000 * 0.45;
        wg.clearRect(0, 0, 720, 720);
        wg.save(); wg.translate(R, R); wg.rotate(th); wg.drawImage(wheelFace, -R, -R); wg.restore();
        // ball: world angle measured like the pockets (0 = top). During the spin it runs the other way and spirals in.
        let n = null, ang = 0, rad = 248;
        if (st.phase === 'spin' && st.result != null) {
          const u = Math.min(1, (now - (st.endAt - 8000)) / 7600);
          n = st.result; ang = S.WHEEL.indexOf(n) * A + th - Math.PI * 2 * 7 * Math.pow(1 - u, 2.4);
          rad = u < 0.62 ? 318 : u < 0.9 ? 318 - 70 * (u - 0.62) / 0.28 + Math.abs(Math.sin((u - 0.62) * 34)) * 8 * (1 - u) : 248;
        } else {
          n = st.phase === 'show' ? st.result : (st.history || [])[0];
          if (n == null) return;
          ang = S.WHEEL.indexOf(n) * A + th;
        }
        const bx = R + Math.sin(ang) * rad, by = R - Math.cos(ang) * rad;
        const bg = wg.createRadialGradient(bx - 5, by - 5, 1, bx, by, 15); bg.addColorStop(0, '#fff'); bg.addColorStop(1, '#bdb6a8');
        wg.fillStyle = 'rgba(0,0,0,.35)'; wg.beginPath(); wg.arc(bx + 3, by + 4, 14, 0, 7); wg.fill();
        wg.fillStyle = bg; wg.beginPath(); wg.arc(bx, by, 14, 0, 7); wg.fill();
      }
      let lastPhase = null;
      return {
        onMsg(m) {
          if (m.t === 'rl') { render(); if (m.phase === 'bet') say(res, ''); }
          if (m.t === 'rl_res') say(res, m.win ? `${m.n} ${colorName(m.n)}! You won ${m.win.toLocaleString()} coins` : `${m.n} ${colorName(m.n)}. You lost ${m.bet.toLocaleString()}`, m.win ? 'win' : 'lose');
          if (m.t === 'err') say(res, m.msg, 'lose');
        },
        tick(now) {
          const st = app.state.rl; if (!st) return;
          const left = Math.max(0, (st.endAt - now) / 1000), total = { bet: 20, spin: 8, show: 5 }[st.phase] || 1;
          phase.textContent = st.phase === 'bet' ? `Bets open · ${left.toFixed(0)}s left` : st.phase === 'spin' ? 'No more bets · the ball is rolling...' : `${st.result} ${colorName(st.result)} wins · next round in ${left.toFixed(0)}s`;
          phase.parentNode.dataset.phase = st.phase;
          timeBar.style.width = Math.min(100, left / total * 100) + '%';
          board.classList.toggle('closed', st.phase !== 'bet');
          if (st.phase !== lastPhase) { lastPhase = st.phase; render(); }
          drawWheel(now);
        },
      };
    },

    // ------------------------------------------------ BLACKJACK
    bj() {
      title.textContent = 'Blackjack';
      const wrap = h(`<div></div>`);
      body.append(wrap, h(`<div class="muted">Beat the dealer without going over 21. Blackjack pays 3:2. Dealer stands on all 17s. Double = double your bet, take one card.</div>`));
      const bet = betBox();
      const cardsHtml = (cards) => `<div class="cards">${(cards || []).map(c => { if (c === '??') return '<div class="pc back"></div>'; const p = S.cardParts(c); return `<div class="pc ${p.red ? 'red' : ''}"><span>${p.r}${p.s}</span><span class="s2">${p.r}${p.s}</span></div>`; }).join('')}</div>`;
      let msgText = '', msgCls = '';
      function render() {
        const st = app.state.bj; if (!st) return;
        const me = app.myId(), mySeat = st.seats.findIndex(s => s && s.id === me), my = st.seats[mySeat];
        const left = Math.max(0, Math.ceil((st.endAt - app.localNow()) / 1000));
        let status = { idle: 'Sit down and place a bet to start', bet: `Betting closes in ${left}s`, play: 'Players are playing', dealer: 'Dealer is playing', done: 'Hand over' }[st.phase];
        if (st.phase === 'play' && st.seats[st.turn]) status = (st.turn === mySeat ? 'YOUR TURN' : st.seats[st.turn].name + "'s turn") + ` (${left}s)`;
        wrap.innerHTML = `<div class="muted">DEALER ${st.dtotal != null && st.dealer.length ? '· ' + st.dtotal : ''}</div>${cardsHtml(st.dealer)}
          <div class="msg">${S.esc(status)}</div>
          <div class="seats">${st.seats.map((s, i) => s ? `<div class="seat ${st.phase === 'play' && st.turn === i ? 'turn' : ''}">
              <b style="color:${s.color}">${S.esc(s.name)}</b><div class="muted">${s.bet ? 'Bet ' + s.bet.toLocaleString() : 'No bet'}</div>
              ${cardsHtml(s.cards)}<div>${s.cards.length ? s.total : ''}</div><div class="${/Win|Blackjack!/.test(s.result) ? 'msg win' : s.result ? 'msg lose' : ''}" style="font-size:15px">${S.esc(s.result || '')}</div></div>`
            : `<div class="seat"><div class="muted">Seat ${i + 1}</div>${mySeat < 0 ? `<button class="gold" data-sit="${i}">Sit here</button>` : ''}</div>`).join('')}</div>
          <div class="row" id="bjctl"></div><div class="msg ${msgCls}">${S.esc(msgText)}</div>`;
        wrap.querySelectorAll('[data-sit]').forEach(b => b.onclick = () => app.send({ t: 'bj_sit', seat: +b.dataset.sit }));
        const ctl = wrap.querySelector('#bjctl');
        if (my) {
          if ((st.phase === 'idle' || st.phase === 'bet') && !my.bet) { const b = h(`<button class="gold">Place bet</button>`); b.onclick = () => app.send({ t: 'bj_bet', amt: bet.get() }); ctl.append(bet.el, b); }
          if (st.phase === 'play' && st.turn === mySeat) {
            for (const [a, label, cls] of [['hit', 'Hit', 'green'], ['stand', 'Stand', 'red'], ['double', 'Double', 'gold']]) {
              if (a === 'double' && my.cards.length !== 2) continue;
              const b = h(`<button class="${cls}" style="font-size:18px;padding:10px 22px">${label}</button>`); b.onclick = () => app.send({ t: 'bj_act', a }); ctl.append(b);
            }
          }
          const lv = h(`<button>Leave seat</button>`); lv.onclick = () => app.send({ t: 'bj_leave' }); ctl.append(lv);
        }
      }
      render();
      let lastLeft = -1;
      return {
        onMsg(m) {
          if (m.t === 'bj') { if (m.phase === 'idle') { msgText = ''; } render(); }
          if (m.t === 'bj_res') { msgText = m.win ? `${m.result}: +${m.win.toLocaleString()} coins` : `${m.result}: lost ${m.bet.toLocaleString()}`; msgCls = m.win > m.bet ? 'win' : m.win ? '' : 'lose'; render(); }
          if (m.t === 'err') { msgText = m.msg; msgCls = 'lose'; render(); }
        },
        tick(now) { const st = app.state.bj; if (!st) return; const l = Math.ceil((st.endAt - now) / 1000); if (l !== lastLeft && (st.phase === 'bet' || st.phase === 'play')) { lastLeft = l; const inp = wrap.querySelector('input'); if (!inp || document.activeElement !== inp) render(); } },
      };
    },

    // ------------------------------------------------ CRASH
    crash() {
      title.textContent = 'Crash';
      const cv = h(`<canvas id="crcanvas" width="800" height="400"></canvas>`), g = cv.getContext('2d');
      const bet = betBox();
      const auto = h(`<span class="betbox">Auto cash out at <input type="number" min="1.01" step="0.1" placeholder="off" style="width:80px">x</span>`);
      const btn = h(`<button class="big">Bet</button>`), msg = h(`<div class="msg"></div>`);
      body.append(cv, h('<div class="row"></div>'), msg, h(`<div class="muted">The multiplier climbs until it crashes. Cash out before it does to win bet x multiplier.</div>`));
      body.children[1].append(bet.el, auto, btn);
      btn.onclick = () => {
        const st = app.state.cr;
        if (st.phase === 'wait') app.send({ t: 'cr_bet', amt: bet.get(), auto: +auto.querySelector('input').value || 0 });
        else if (st.phase === 'run') app.send({ t: 'cr_cash' });
      };
      return {
        onMsg(m) {
          if (m.t === 'cr_res') say(msg, m.win ? `Cashed out at ${m.mult.toFixed(2)}x: +${m.win.toLocaleString()} coins` : `Crashed at ${m.mult.toFixed(2)}x. Lost.`, m.win ? 'win' : 'lose');
          if (m.t === 'cr' && m.phase === 'wait') say(msg, '');
          if (m.t === 'err') say(msg, m.msg, 'lose');
        },
        tick(now) {
          const st = app.state.cr; if (!st) return;
          S.drawCrash(g, cv.width, cv.height, st, now);
          const mine = (st.bets || []).find(b => b[0] === app.myId());
          if (st.phase === 'wait') { btn.disabled = !!mine; btn.textContent = mine ? `Bet placed: ${mine[3].toLocaleString()}` : 'Bet'; btn.className = 'big'; }
          else if (st.phase === 'run' && mine && !mine[4]) { btn.disabled = false; btn.className = 'big green'; btn.textContent = `CASH OUT ${Math.floor(mine[3] * S.crMult(now - st.runAt)).toLocaleString()}`; }
          else { btn.disabled = true; btn.className = 'big'; btn.textContent = st.phase === 'run' ? 'Round running...' : 'Next round soon'; }
        },
      };
    },

    // ------------------------------------------------ PLINKO
    plinko(idx) {
      title.textContent = 'Plinko';
      const cv = h(`<canvas id="pkcanvas" width="560" height="470"></canvas>`), g = cv.getContext('2d');
      const bet = betBox();
      const risk = h(`<select><option value="low">Low risk</option><option value="mid">Medium risk</option><option value="high">High risk</option></select>`);
      risk.value = localStorage.getItem('ga_risk') || 'low'; risk.onchange = () => localStorage.setItem('ga_risk', risk.value);
      const btn = h(`<button class="big">DROP</button>`), msg = h(`<div class="msg"></div>`);
      body.append(cv, h('<div class="row"></div>'), msg);
      body.children[1].append(bet.el, risk, btn);
      btn.onclick = () => app.send({ t: 'pk_drop', b: idx, bet: bet.get(), risk: risk.value });
      const balls = [];
      const sp = 36, dy = 32, top = 40, cx = 280;
      return {
        onMsg(m) {
          if (m.t === 'pk' && m.b === idx) balls.push({ path: m.path, t0: app.localNow() + 300, mine: m.id === app.myId(), m, done: false });
          if (m.t === 'err') say(msg, m.msg, 'lose');
        },
        tick(now) {
          g.fillStyle = '#0d1a3a'; g.fillRect(0, 0, cv.width, cv.height);
          g.fillStyle = '#e8f4ff';
          for (let r = 0; r < S.PK_ROWS; r++) for (let j = 0; j < r + 3; j++) { g.beginPath(); g.arc(cx + (j - (r + 2) / 2) * sp, top + r * dy, 4, 0, 7); g.fill(); }
          const mult = S.PK[risk.value];
          g.font = '700 11px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle';
          for (let i = 0; i <= 12; i++) { const x = cx + (i - 6) * sp, y = top + 12 * dy + 6; g.fillStyle = S.binColor(i); g.fillRect(x - sp / 2 + 2, y, sp - 4, 26); g.fillStyle = '#1a0a05'; g.fillText(mult[i] + 'x', x, y + 13); }
          for (let i = balls.length - 1; i >= 0; i--) {
            const b = balls[i], p = S.plinkoPos(b.path, (now - b.t0) / 1000);
            g.fillStyle = b.mine ? '#ff4d5a' : 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(cx + p.x * sp, top + p.y * dy - 9, 8, 0, 7); g.fill();
            if (p.done) { balls.splice(i, 1); if (b.mine) say(msg, b.m.win ? `${b.m.mult}x: +${b.m.win.toLocaleString()} coins` : `${b.m.mult}x: no coins`, b.m.mult >= 1 ? 'win' : 'lose'); }
          }
        },
      };
    },

    // ------------------------------------------------ DICE
    dice() {
      title.textContent = 'Dice';
      const big = h(`<div class="dicebig">50.00</div>`);
      const slider = h(`<input type="range" min="2" max="98" value="${+localStorage.getItem('ga_dice') || 50}">`);
      const info = h(`<div class="row"></div>`), msg = h(`<div class="msg"></div>`);
      const bet = betBox(), btn = h(`<button class="big">ROLL</button>`);
      body.append(big, h(`<div class="muted">Roll under the target to win. Lower target = bigger payout.</div>`), slider, info, h('<div class="row"></div>'), msg);
      body.children[4].append(bet.el, btn);
      const upd = () => { const t = +slider.value; localStorage.setItem('ga_dice', t); info.innerHTML = `<b>Roll under ${t}</b> · Win chance ${t}% · Pays ${(Math.floor(99 / t * 100) / 100).toFixed(2)}x`; };
      slider.oninput = upd; upd();
      let rolling = 0, result = null;
      btn.onclick = () => { if (rolling) return; btn.disabled = true; rolling = app.localNow(); result = null; say(msg, ''); app.send({ t: 'dice', bet: bet.get(), target: +slider.value }); };
      return {
        onMsg(m) {
          if (m.t === 'dice_res') result = m;
          if (m.t === 'err' && rolling) { rolling = 0; btn.disabled = false; say(msg, m.msg, 'lose'); }
        },
        tick(now) {
          if (!rolling) return;
          if (now - rolling < 800 || !result) { big.textContent = (Math.random() * 100).toFixed(2); big.style.color = '#f5d27a'; return; }
          rolling = 0; btn.disabled = false;
          big.textContent = result.roll.toFixed(2); big.style.color = result.won ? '#7dff9b' : '#ff8a8a';
          say(msg, result.won ? `Under ${result.target}! +${result.win.toLocaleString()} coins` : `Over ${result.target}. Lost.`, result.won ? 'win' : 'lose');
        },
      };
    },

    // ------------------------------------------------ SHOP (cosmetics, virtual coins only)
    shop() {
      title.textContent = 'Shop';
      const grid = h(`<div class="grid"></div>`), msg = h(`<div class="msg"></div>`);
      body.append(h(`<div class="muted">Cosmetics for your character. Paid with virtual coins you win in the casino. No real money.</div>`), grid, msg);
      const render = () => {
        const p = app.profile(), shop = app.shop();
        grid.innerHTML = '';
        for (const [id, it] of Object.entries(shop)) {
          const owned = p.inv.includes(id), worn = p.eq[it.slot] === id;
          const card = h(`<div class="item ${worn ? 'on' : ''}"><div class="ico">${ICONS[id] || '🎁'}</div><b>${S.esc(it.name)}</b><div class="muted">${SLOT_NAMES[it.slot]}</div><div class="price">${owned ? 'Owned' : '<span class="chip sm"></span> ' + it.price.toLocaleString()}</div></div>`);
          const b = h(`<button class="${owned ? '' : 'gold'}">${owned ? (worn ? 'Take off' : 'Wear') : 'Buy'}</button>`);
          b.onclick = () => owned ? app.send({ t: 'equip', slot: it.slot, item: worn ? null : id }) : app.send({ t: 'shop_buy', item: id });
          if (!owned && app.coins() < it.price) b.disabled = true;
          card.append(b); grid.append(card);
        }
      };
      render();
      return { onMsg(m) { if (m.t === 'profile' || m.t === 'coins') render(); if (m.t === 'bought') say(msg, `You bought the ${m.name}! You're wearing it now.`, 'win'); if (m.t === 'err') say(msg, m.msg, 'lose'); } };
    },

    // ------------------------------------------------ INVENTORY
    inventory() {
      title.textContent = 'Inventory';
      const wrap = h(`<div></div>`);
      body.append(wrap);
      const render = () => {
        const p = app.profile(), shop = app.shop();
        if (!p.inv.length) { wrap.innerHTML = `<div class="msg">No items yet.</div><div class="row"><button class="gold" id="goShop">Open the Shop</button></div>`; wrap.querySelector('#goShop').onclick = () => open('shop'); return; }
        wrap.innerHTML = `<div class="muted">Click an item to wear it or take it off. One item per slot (head, face, back, hand).</div>`;
        const grid = h(`<div class="grid"></div>`); wrap.append(grid);
        for (const id of p.inv) {
          const it = shop[id]; if (!it) continue;
          const worn = p.eq[it.slot] === id;
          const card = h(`<div class="item ${worn ? 'on' : ''}" style="cursor:pointer"><div class="ico">${ICONS[id] || '🎁'}</div><b>${S.esc(it.name)}</b><div class="muted">${SLOT_NAMES[it.slot]}${worn ? ' · wearing' : ''}</div></div>`);
          card.onclick = () => { app.snd.play('click'); app.send({ t: 'equip', slot: it.slot, item: worn ? null : id }); };
          grid.append(card);
        }
      };
      render();
      return { onMsg(m) { if (m.t === 'profile') render(); } };
    },

    // ------------------------------------------------ CHALLENGES (daily)
    challenges() {
      title.textContent = 'Daily Challenges';
      const wrap = h(`<div></div>`);
      body.append(h(`<div class="muted">New challenges every day (midnight UTC). Finish them, then claim the coins.</div>`), wrap);
      const render = () => {
        const p = app.profile();
        wrap.innerHTML = '';
        for (const c of p.ch) {
          const row = h(`<div class="chal"><div><b>${S.esc(c.text)}</b><div class="muted" style="text-align:left">Reward: <span class="chip sm"></span> ${c.reward.toLocaleString()} + 50 XP</div></div>
            <div><div class="bar"><i style="width:${Math.round(c.prog / c.goal * 100)}%"></i></div><div class="muted">${c.prog.toLocaleString()} / ${c.goal.toLocaleString()}</div></div></div>`);
          const b = h(`<button class="${c.done && !c.claimed ? 'green' : ''}">${c.claimed ? 'Claimed ✓' : c.done ? 'Claim' : 'In progress'}</button>`);
          b.disabled = !c.done || c.claimed;
          b.onclick = () => app.send({ t: 'ch_claim', id: c.id });
          row.append(b); wrap.append(row);
        }
      };
      render();
      return { onMsg(m) { if (m.t === 'profile') render(); } };
    },

    // ------------------------------------------------ DAILY PRIZE WHEEL
    rewards() {
      title.textContent = 'Daily Prize Wheel';
      const cv = h(`<canvas width="340" height="340" style="display:block;margin:0 auto"></canvas>`), g = cv.getContext('2d');
      const msg = h(`<div class="msg"></div>`), btn = h(`<button class="big">SPIN</button>`), info = h(`<div class="muted"></div>`);
      body.append(cv, h('<div class="row"></div>'), msg, info);
      body.children[1].append(btn);
      const prizes = app.wheel(), cols = ['#c4161c', '#d4a440', '#1f8a4c', '#2b6cd6', '#7a2bd6', '#c4161c', '#d4a440', '#1f8a4c', '#2b6cd6', '#111'];
      const A = Math.PI * 2 / prizes.length;
      let rot = 0, spin = null;
      const draw = () => {
        const c = 170;
        g.clearRect(0, 0, 340, 340);
        g.save(); g.translate(c, c); g.rotate(-rot);
        prizes.forEach((p, i) => {
          const a0 = -Math.PI / 2 + i * A - A / 2;
          g.fillStyle = cols[i]; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 150, a0, a0 + A); g.closePath(); g.fill();
          g.strokeStyle = '#f5d27a'; g.lineWidth = 3; g.stroke();
          g.save(); g.rotate(-Math.PI / 2 + i * A); g.fillStyle = '#fff'; g.font = '800 20px Segoe UI'; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillText(p >= 1000 ? p / 1000 + 'K' : p, 138, 0); g.restore();
        });
        g.restore();
        g.strokeStyle = '#d4a440'; g.lineWidth = 8; g.beginPath(); g.arc(c, c, 152, 0, 7); g.stroke();
        g.fillStyle = '#d4a440'; g.beginPath(); g.arc(c, c, 24, 0, 7); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.moveTo(c - 14, 6); g.lineTo(c + 14, 6); g.lineTo(c, 34); g.closePath(); g.fill();
      };
      const upd = () => {
        const d = app.profile().daily;
        btn.disabled = !d.ready || !!spin;
        btn.textContent = d.ready ? 'SPIN (free today)' : 'Come back tomorrow';
        info.textContent = `Daily streak: ${d.streak} day${d.streak === 1 ? '' : 's'} · each day in a row adds +10% (up to +60%)`;
      };
      btn.onclick = () => { btn.disabled = true; app.send({ t: 'daily_spin' }); };
      draw(); upd();
      return {
        onMsg(m) {
          if (m.t === 'wheel_res') { spin = { from: rot, to: Math.ceil(rot / (Math.PI * 2)) * Math.PI * 2 + Math.PI * 12 + m.idx * A, t0: app.localNow(), m }; upd(); say(msg, 'Spinning...'); }
          if (m.t === 'profile') upd();
          if (m.t === 'err') say(msg, m.msg, 'lose');
        },
        tick(now) {
          if (!spin) return;
          const u = Math.min(1, (now - spin.t0) / 5500), e = 1 - Math.pow(1 - u, 3), prev = rot;
          rot = spin.from + (spin.to - spin.from) * e;
          if (Math.floor(rot / A) !== Math.floor(prev / A)) app.snd.play('reelTick');
          draw();
          if (u >= 1) { say(msg, `You won ${spin.m.prize.toLocaleString()} coins!` + (spin.m.streak > 1 ? ` (${spin.m.streak}-day streak bonus)` : ''), 'win'); spin = null; upd(); }
        },
      };
    },

    // ------------------------------------------------ PLAYERS (list + mute)
    players() {
      title.textContent = 'Players';
      const list = h(`<div class="plist"></div>`);
      body.append(h(`<div class="muted">Mute a player to hide their chat messages (only for you).</div>`), list);
      const render = () => {
        list.innerHTML = '';
        for (const p of app.players()) {
          const row = h(`<div><span style="color:${p.color}">●</span><span class="lv">Lv ${p.lvl || 1}</span><b>${S.esc(p.name)}${p.me ? ' (you)' : ''}</b></div>`);
          if (!p.me) {
            const muted = app.isMuted(p.name), isF = fr.some(f => f[0].toLowerCase() === p.name.toLowerCase());
            const b = h(`<button>${muted ? 'Unmute' : 'Mute'}</button>`); b.onclick = () => { app.setMuted(p.name, !muted); render(); };
            const f = h(`<button class="${isF ? '' : 'gold'}">${isF ? 'Unfriend' : '+ Friend'}</button>`); f.onclick = () => app.send({ t: isF ? 'friend_remove' : 'friend_add', name: p.name });
            const t = h(`<button class="green">Tip 100</button>`); t.onclick = () => app.send({ t: 'tip', name: p.name, amt: 100 });
            row.append(f, t, b);
          }
          list.append(row);
        }
        flist.innerHTML = '<h3 style="margin:12px 0 4px">Friends (ranked by coins)</h3>' + (fr.length ? '' : '<div class="muted">No friends yet. Press + Friend next to a player.</div>');
        fr.forEach(([n, on, coins], i) => flist.append(h(`<div class="frow"><span style="color:${on ? '#41ff8a' : '#888'}">●</span><b>${i + 1}. ${S.esc(n)}</b><span>${coins.toLocaleString()} coins</span></div>`)));
      };
      const inv = h(`<div class="row"><button class="gold">Invite friends to play</button></div>`);
      inv.firstChild.onclick = () => app.send({ t: 'invite', what: app.where() });
      body.append(inv); const flist = h(`<div class="plist"></div>`); body.append(flist);
      let fr = app.friends(); app.send({ t: 'friends' });
      render();
      return { onMsg(m) { if (m.t === 'friends') { fr = m.list; render(); } if (m.t === 'join' || m.t === 'leave' || m.t === 'lvl') render(); } };
    },

    // ------------------------------------------------ SETTINGS (sound, view, account)
    settings() {
      title.textContent = 'Settings';
      const s = app.snd;
      const opt = app.options();
      const toggle = (label, key) => { const r = h(`<div class="toggle"><span>${label}</span><button>${opt[key] ? 'On' : 'Off'}</button></div>`); const b = r.querySelector('button'); b.onclick = () => { opt[key] = !opt[key]; b.textContent = opt[key] ? 'On' : 'Off'; app.saveOptions(); }; return r; };
      const fov = h(`<div class="vol"><span>Field of view</span><input type="range" min="60" max="100" step="1" value="${opt.fov}"><span>${opt.fov}°</span></div>`);
      const fi = fov.querySelector('input'); fi.oninput = () => { opt.fov = +fi.value; fov.lastChild.textContent = fi.value + '°'; app.saveOptions(); };
      body.append(h('<h3 style="text-align:center;margin:4px">View</h3>'), fov, toggle('Show player names', 'names'), toggle('Show controls panel (H)', 'controls'), toggle('Show first-person hands', 'hands'), toggle('Hide all chat (M)', 'chatOff'));
      const row = (k, label) => {
        const r = h(`<div class="vol"><span>${label}</span><input type="range" min="0" max="1" step="0.05" value="${s.vol[k]}"><span>${Math.round(s.vol[k] * 100)}%</span></div>`);
        const inp = r.querySelector('input');
        inp.oninput = () => { s.setVol(k, +inp.value); r.lastChild.textContent = Math.round(inp.value * 100) + '%'; };
        inp.onchange = () => s.play('chip');
        return r;
      };
      const mute = h(`<button>${s.muted ? 'Sound is OFF - turn on' : 'Mute all (M)'}</button>`);
      mute.onclick = () => { s.toggleMute(); mute.textContent = s.muted ? 'Sound is OFF - turn on' : 'Mute all (M)'; };
      const out = h(`<button class="red">Log out</button>`);
      out.onclick = () => app.logout();
      const muteRow = h('<div class="row"></div>'), outRow = h('<div class="row"></div>');
      body.append(h('<h3 style="text-align:center;margin:14px 4px 4px">Sound</h3>'), row('master', 'Volume'), row('music', 'Music'), row('sfx', 'Effects'),
        muteRow, h(`<h3 style="text-align:center;margin:14px 4px 4px">Account</h3>`),
        h(`<div class="muted">Logged in as <b>${S.esc(localStorage.getItem('ga_name') || '')}</b>. You stay logged in on this browser for 30 days.</div>`), outRow);
      muteRow.append(mute);
      outRow.append(out);
    },

    // ------------------------------------------------ CASHIER
    atm() {
      title.textContent = 'Cashier';
      const msg = h(`<div class="msg"></div>`), btn = h(`<button class="big">Get 1,000 free coins</button>`);
      const upd = () => { const c = app.coins(); btn.disabled = c >= 100; msg.textContent = c >= 100 ? `You have ${c.toLocaleString()} coins. Come back if you drop under 100.` : 'Running low? Take some free coins.'; };
      btn.onclick = () => app.send({ t: 'atm' });
      body.append(h(`<div class="muted" style="font-size:16px">Everything here uses pretend coins. They have no real value and cannot be bought or cashed out.</div>`), msg, h('<div class="row"></div>'));
      body.children[2].append(btn);
      upd();
      return { onMsg(m) { if (m.t === 'coins') upd(); if (m.t === 'err') say(msg, m.msg, 'lose'); } };
    },
  };

  return {
    open, close,
    isOpen: () => !!cur,
    kind: () => cur && cur.kind,
    onMsg(m) { if (cur && cur.onMsg) cur.onMsg(m); },
    tick(now) { if (cur && cur.tick) cur.tick(now); },
  };
}
