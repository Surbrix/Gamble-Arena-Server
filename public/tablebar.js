// A slim bar at the bottom of the screen for tables you play IN the world (blackjack, dice, slots).
// No popup: you stay in first person, watch the cards and dice, and press keys.
const BETS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createTableBar(app) {
  const el = document.getElementById('tbar');
  let kind = null, idx = 0, bet = +localStorage.getItem('ga_bet') || 50, target = +localStorage.getItem('ga_dice') || 50;
  let msg = '', cls = '', busy = false, timers = [], lastR = 0;
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const stepBet = d => { let i = BETS.findIndex(b => b >= bet); if (i < 0) i = BETS.length - 1; bet = BETS[Math.max(0, Math.min(BETS.length - 1, i + d))]; localStorage.setItem('ga_bet', bet); };
  const say = (t, c = '') => { msg = t; cls = c; if (c === 'win' || c === 'lose') app.banner(t.split(':')[0].replace(/^(WIN|Rolled)/, m => m === 'WIN' ? 'YOU WIN' : 'ROLLED'), c, t.includes(':') ? t.slice(t.indexOf(':') + 1).trim() : ''); render(); };
  const k = (code, label) => `<button data-c="${code}"><kbd>${{ ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[code] || code.replace('Key', '')}</kbd>${label}</button>`;
  const betUi = () => `<span class="tb-bet">${k('ArrowDown', '')}<b>${bet.toLocaleString()}</b>${k('ArrowUp', '')}<small>bet</small></span>`;

  function render() {
    document.getElementById('hud').classList.toggle('tb', !!kind);
    if (!kind) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    let title = '', status = msg, acts = '';
    if (kind === 'slot') {
      title = 'Slot Machine ' + (idx + 1); if (!status) status = 'Three in a row wins · two cherries pay 1.5x · 777 pays 300x';
      acts = betUi() + k('KeyE', busy ? 'Spinning...' : 'Pull lever');
    } else if (kind === 'dice') {
      title = 'Dice'; if (!status) status = `Roll under ${target} to win · pays ${(Math.floor(99 / target * 100) / 100).toFixed(2)}x · win chance ${target}%`;
      acts = betUi() + `<span class="tb-bet">${k('ArrowLeft', '')}<b>${target}</b>${k('ArrowRight', '')}<small>target</small></span>` + k('KeyE', busy ? 'Rolling...' : 'Throw dice');
    } else if (kind === 'bj') {
      title = 'Blackjack';
      const st = app.state.bj, me = app.myId(), seat = st ? st.seats.findIndex(s => s && s.id === me) : -1, my = seat >= 0 ? st.seats[seat] : null;
      const left = st ? Math.max(0, Math.ceil((st.endAt - app.now()) / 1000)) : 0;
      if (!my) status = 'Taking a seat...';
      else if ((st.phase === 'idle' || st.phase === 'bet') && !my.bet) { if (!status) status = 'Place your bet to get dealt in'; acts = betUi() + k('KeyE', 'Bet & deal'); }
      else if (st.phase === 'bet') status = `Waiting for the other players... ${left}s`;
      else if (st.phase === 'play' && st.turn === seat) { status = `YOUR TURN: you have ${my.total}` + ` (dealer shows ${st.dealer[0] ? st.dealer[0].slice(0, -1) : '?'})`; acts = k('KeyE', 'Hit') + k('KeyF', 'Stand') + (my.cards.length === 2 ? k('KeyR', 'Double') : ''); cls = 'turn'; }
      else if (st.phase === 'play') status = `${st.seats[st.turn] ? esc(st.seats[st.turn].name) + "'s turn" : 'Dealing...'}  ·  you have ${my.total}`;
      else if (st.phase === 'dealer') status = 'Dealer is drawing...';
      else if (st.phase === 'done' || msg) status = msg || my.result;
      else status = '';
    }
    el.innerHTML = `<div class="tb-title">${title}</div><div class="tb-status ${cls}">${status}</div><div class="tb-acts">${acts}${k('KeyQ', 'Leave')}</div>`;
  }
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (b) api.key({ code: b.dataset.c }); });

  const api = {
    kind: () => kind, active: () => !!kind,
    open(kd, i = 0) { api.close(true); kind = kd; idx = i; msg = ''; cls = ''; busy = false; render(); },
    close(quiet) { timers.forEach(clearTimeout); timers = []; if (kind === 'bj' && !quiet) app.send({ t: 'bj_leave' }); kind = null; render(); },
    // returns true if the key was used
    key(e) {
      if (!kind) return false;
      const c = e.code;
      if (c === 'KeyQ') { const wasSeat = kind !== 'dice'; api.close(); if (wasSeat) app.stand(); return true; }
      if (c === 'ArrowUp' || c === 'ArrowDown') { stepBet(c === 'ArrowUp' ? 1 : -1); app.snd.play('chip'); render(); return true; }
      if (kind === 'dice' && (c === 'ArrowLeft' || c === 'ArrowRight')) { target = Math.max(2, Math.min(98, target + (c === 'ArrowRight' ? 5 : -5))); localStorage.setItem('ga_dice', target); render(); return true; }
      if (kind === 'slot' && c === 'KeyE') { if (!busy) { busy = true; msg = ''; app.send({ t: 'slot', m: idx, bet }); later(() => { if (busy && !msg) { busy = false; render(); } }, 3000); render(); } return true; }
      if (kind === 'dice' && c === 'KeyE') { if (!busy) { busy = true; msg = ''; app.send({ t: 'dice', bet, target }); later(() => { busy = false; render(); }, 3000); render(); } return true; }
      if (kind === 'bj') {
        const st = app.state.bj;
        if (c === 'KeyE') { if (st.phase === 'play') app.send({ t: 'bj_act', a: 'hit' }); else app.send({ t: 'bj_bet', amt: bet }); return true; }
        if (c === 'KeyF') { app.send({ t: 'bj_act', a: 'stand' }); return true; }
        if (c === 'KeyR') { app.send({ t: 'bj_act', a: 'double' }); return true; }
      }
      return false;
    },
    onMsg(m) {
      if (!kind) return;
      if (m.t === 'err') { busy = false; say(m.msg, 'lose'); return; }
      if (kind === 'slot' && m.t === 'slot' && m.m === idx && m.id === app.myId()) later(() => { busy = false; say(m.win ? `WIN ${m.win.toLocaleString()} coins (${m.mult}x)!` : 'No win. Pull again!', m.win ? 'win' : 'lose'); }, 2100);
      if (kind === 'dice' && m.t === 'dice_res') later(() => { busy = false; say(m.won ? `Rolled ${m.roll.toFixed(2)}, under ${m.target}: +${m.win.toLocaleString()} coins!` : `Rolled ${m.roll.toFixed(2)}, over ${m.target}. Lost.`, m.won ? 'win' : 'lose'); }, 1600);
      if (kind === 'bj') { if (m.t === 'bj_res') say(m.win ? `${m.result}: +${m.win.toLocaleString()} coins` : `${m.result}: lost ${m.bet.toLocaleString()}`, m.win > m.bet ? 'win' : m.win ? '' : 'lose'); else if (m.t === 'bj') { if (m.phase === 'idle') msg = ''; render(); } }
    },
    tick(now) {
      if (!kind) return;
      if (kind === 'dice') { const t = app.nearDice(); if (!t) { api.close(); return; } }
      if (now - lastR > 500) { lastR = now; if (kind === 'bj') render(); }
    },
  };
  return api;
}
