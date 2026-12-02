// Gamble Arena - game server.
// Serves the game files, handles accounts, and runs every casino game (play coins only, no real money).
// Start:  node server.js            -> http://localhost:8780  (this PC only)
//         node server.js --lan      -> friends on the same Wi-Fi can join via http://<your-PC-IP>:8780
//         node online.js            -> public https link through a free Cloudflare tunnel (see ONLINE.md)
// Settings (environment variables): PORT, DATA_DIR (where saves go), TRUST_PROXY=1 (behind a cloud host's proxy).
// No npm packages needed.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');

const PORT = +(process.env.PORT || process.argv.find(a => /^\d+$/.test(a)) || 8780);
const LAN = process.argv.includes('--lan') || !!process.env.PORT;
const TRUST_PROXY = !!process.env.TRUST_PROXY;
const PUB = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA = path.join(DATA_DIR, 'players.json'), SESS = path.join(DATA_DIR, 'sessions.json');
const START_COINS = +process.env.START_COINS || 1000, MAX_BET = 100000, MAX_PLAYERS = 24, MAX_CONN_PER_IP = 6;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };

// ---------------------------------------------------------------- static files
const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (p === '/') p = '/index.html';
  if (p === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok ' + online().length + ' players\n'); }
  const f = path.normalize(path.join(PUB, p));
  if (!f.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

// ---------------------------------------------------------------- tiny WebSocket server (RFC 6455, text frames only)
// The real address of a visitor. Behind the Cloudflare tunnel (or a cloud host) everyone arrives from the proxy, so use its header.
function ipOf(req) {
  const ra = req.socket.remoteAddress || '';
  if (TRUST_PROXY || /^(::1$|127\.|::ffff:127\.)/.test(ra)) {
    const h = req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (h) return h;
  }
  return ra;
}
// Only pages served by this game may open a connection (stops other websites from using a visitor's login).
function originOk(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try {
    const host = new URL(o).host;
    return host === req.headers.host || host === req.headers['x-forwarded-host'] ||
      /(\.trycloudflare\.com|\.pages\.dev|\.onrender\.com|\.netlify\.app)$/.test(host) || /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ||
      (process.env.PUBLIC_HOST || '').split(',').map(s => s.trim()).includes(host);
  } catch { return false; }
}
server.on('upgrade', (req, sock) => {
  const key = req.headers['sec-websocket-key'];
  const ip = ipOf(req);
  if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket' || clients.size >= MAX_PLAYERS * 2 || !originOk(req) ||
    [...clients.values()].filter(c => c.ip === ip).length >= MAX_CONN_PER_IP) return sock.destroy();
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  sock.setNoDelay(true);
  const c = newClient(sock);
  c.ip = ip;
  setTimeout(() => { if (!c.joined) sock.destroy(); }, 120000); // must log in within 2 minutes
  let buf = Buffer.alloc(0);
  sock.on('data', d => {
    buf = Buffer.concat([buf, d]);
    if (buf.length > 1 << 20) return sock.destroy();
    for (;;) {
      if (buf.length < 2) break;
      const op = buf[0] & 15, masked = buf[1] & 128;
      let len = buf[1] & 127, off = 2;
      if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (len > 65536) return sock.destroy();
      const maskOff = off;
      if (masked) off += 4;
      if (buf.length < off + len) break;
      let payload = Buffer.from(buf.subarray(off, off + len));
      if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= buf[maskOff + (i & 3)];
      buf = buf.subarray(off + len);
      if (op === 8) { sock.end(); return; }
      if (op === 9) { sendFrame(sock, payload, 10); continue; }
      if (op === 1) { try { onMessage(c, payload.toString('utf8')); } catch (e) { console.error('message error', e); } }
    }
  });
  sock.on('close', () => drop(c));
  sock.on('error', () => drop(c));
});
function sendFrame(sock, data, op = 1) {
  if (sock.destroyed) return;
  const p = Buffer.isBuffer(data) ? data : Buffer.from(data);
  let h;
  if (p.length < 126) h = Buffer.from([0x80 | op, p.length]);
  else if (p.length < 65536) { h = Buffer.alloc(4); h[0] = 0x80 | op; h[1] = 126; h.writeUInt16BE(p.length, 2); }
  else { h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(p.length), 2); }
  sock.write(Buffer.concat([h, p]));
}

// ---------------------------------------------------------------- players and coins
// bank: account key (lower-case name) -> { name, coins, best, salt, hash, color }
// sessions: sha256(login token) -> { key, exp }   (the token itself is only kept in the player's browser)
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
let bank = readJson(DATA), sessions = readJson(SESS);
let dirty = false;
function writeJson(file, obj) { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(obj, null, 1)); fs.renameSync(tmp, file); }
function save() {
  if (!dirty) return;
  dirty = false;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const now = Date.now();
    for (const k in sessions) if (sessions[k].exp < now) delete sessions[k];
    writeJson(DATA, bank); writeJson(SESS, sessions);
  } catch (e) { console.error('Saving failed:', e.message); dirty = true; }
}
setInterval(save, 4000);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { save(); process.exit(0); });

let nextId = 1;
const clients = new Map();
function newClient(sock) {
  const c = { id: nextId++, sock, joined: false, name: '', key: '', color: '#e5484d', x: 0, y: 0, z: 17, ry: 0, an: 0, msgT: 0, msgN: 0 };
  clients.set(c.id, c);
  return c;
}
const online = () => [...clients.values()].filter(c => c.joined);
function send(c, m) { if (c && c.joined) sendFrame(c.sock, JSON.stringify(m)); }
function broadcast(m, except) { const s = JSON.stringify(m); for (const c of clients.values()) if (c.joined && c !== except) sendFrame(c.sock, s); }
function acct(key) { return bank[key] || (bank[key] = { coins: START_COINS, best: 0 }); }
function sendCoins(key) { for (const c of online()) if (c.key === key) send(c, { t: 'coins', coins: bank[key].coins }); }
// add / take coins by account key, so a payout still lands if the player disconnected mid-game
function give(key, n) { n = Math.floor(n); if (n <= 0) return; const a = acct(key); a.coins += n; if (a.coins > a.best) a.best = a.coins; dirty = true; sendCoins(key); }
function validBet(n) { return Number.isInteger(n) && n >= 1 && n <= MAX_BET; }
function take(c, n) {
  if (!validBet(n)) { send(c, { t: 'err', msg: 'Bets are 1 to ' + MAX_BET + ' coins.' }); return false; }
  const a = acct(c.key);
  if (a.coins < n) { send(c, { t: 'err', msg: 'Not enough coins. Visit the Cashier by the entrance.' }); return false; }
  a.coins -= n; dirty = true; sendCoins(c.key);
  addXp(c.key, Math.min(250, Math.ceil(n / 10)));
  track(c.key, 'wager', n);
  return true;
}
function bigWin(c, game, win, bet) {
  if (win >= bet * 10 && bet > 0) track(c.key, 'bigwin', 1);
  if (win >= 500 && win >= bet * 5) {
    broadcast({ t: 'toast', text: `${c.name} won ${win.toLocaleString()} coins on ${game}!`, big: win >= 5000 });
    broadcast({ t: 'emote', id: c.id, a: win >= bet * 20 ? 'Dance' : 'Cheer' });
  }
}

// ---------------------------------------------------------------- progression: level, daily challenges, daily prize wheel, shop
const today = () => new Date().toISOString().slice(0, 10); // UTC day
const yesterday = () => new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const levelOf = xp => Math.floor(Math.sqrt(xp / 40)) + 1;
const xpAt = lvl => 40 * (lvl - 1) * (lvl - 1);
function prog(a) {
  if (typeof a.xp !== 'number') a.xp = 0;
  if (!Array.isArray(a.inv)) a.inv = [];
  if (!a.eq || typeof a.eq !== 'object') a.eq = {};
  if (!a.daily) a.daily = { last: '', streak: 0 };
  if (!a.ch || a.ch.day !== today()) {
    const pool = [...CH_POOL].sort(() => Math.random() - 0.5).slice(0, 3);
    a.ch = { day: today(), list: pool.map(p => ({ id: p.id, prog: 0, done: false, claimed: false })) };
    dirty = true;
  }
  return a;
}
const CH_POOL = [
  { id: 'slots', ev: 'slot', goal: 10, reward: 300, text: 'Spin the slots 10 times' },
  { id: 'bjwin', ev: 'bjwin', goal: 2, reward: 400, text: 'Win 2 blackjack hands' },
  { id: 'crash2', ev: 'crash2x', goal: 1, reward: 500, text: 'Cash out at 2x or more in Crash' },
  { id: 'plinko', ev: 'plinko', goal: 15, reward: 300, text: 'Drop 15 plinko balls' },
  { id: 'roul', ev: 'rlround', goal: 3, reward: 300, text: 'Bet on 3 roulette spins' },
  { id: 'dice', ev: 'dicewin', goal: 5, reward: 400, text: 'Win 5 dice rolls' },
  { id: 'wager', ev: 'wager', goal: 5000, reward: 600, text: 'Bet 5,000 coins in total' },
  { id: 'bigwin', ev: 'bigwin', goal: 1, reward: 500, text: 'Win 10x your bet on any game' },
];
const SHOP = {
  partyhat: { slot: 'head', price: 2500, name: 'Party Hat' },
  tophat: { slot: 'head', price: 10000, name: 'Top Hat' },
  crown: { slot: 'head', price: 25000, name: 'Crown' },
  shades: { slot: 'face', price: 5000, name: 'Shades' },
  dicepack: { slot: 'back', price: 15000, name: 'Dice Backpack' },
  drink: { slot: 'hand', price: 1500, name: 'Drink' },
};
const WHEEL = [100, 250, 500, 150, 1000, 300, 2500, 200, 750, 5000];       // prize per segment
const WHEEL_W = [20, 14, 8, 16, 4, 12, 2, 14, 6, 1];                        // how likely each segment is
function profile(key) {
  const a = prog(acct(key)), lvl = levelOf(a.xp);
  return {
    t: 'profile', lvl, xp: a.xp, xpPrev: xpAt(lvl), xpNext: xpAt(lvl + 1), inv: a.inv, eq: a.eq,
    daily: { ready: a.daily.last !== today(), streak: a.daily.last === today() || a.daily.last === yesterday() ? a.daily.streak : 0 },
    ch: a.ch.list.map(x => { const d = CH_POOL.find(p => p.id === x.id) || {}; return { ...x, goal: d.goal, reward: d.reward, text: d.text }; }),
  };
}
function sendProfile(key) { const p = profile(key); for (const c of online()) if (c.key === key) send(c, p); }
function addXp(key, n) {
  const a = prog(acct(key)), before = levelOf(a.xp);
  a.xp += n; dirty = true;
  const after = levelOf(a.xp);
  if (after > before) {
    const c = online().find(o => o.key === key);
    if (c) { c.lvl = after; broadcast({ t: 'lvl', id: c.id, lvl: after }); send(c, { t: 'levelup', lvl: after }); give(key, after * 100); }
  }
  sendProfile(key);
}
function track(key, ev, n = 1) {
  const a = prog(acct(key));
  let changed = false;
  for (const x of a.ch.list) {
    const d = CH_POOL.find(p => p.id === x.id);
    if (!d || d.ev !== ev || x.done) continue;
    x.prog = Math.min(d.goal, x.prog + n); changed = true;
    if (x.prog >= d.goal) { x.done = true; const c = online().find(o => o.key === key); if (c) send(c, { t: 'toast', text: 'Challenge complete: ' + d.text + '! Claim it in Challenges (J).' }); }
  }
  if (changed) { dirty = true; sendProfile(key); }
}
const CTRL = /[\x00-\x1f\x7f<>]/g;

// ---------------------------------------------------------------- accounts / login
const NAME_OK = /^[A-Za-z0-9_\- ]{3,16}$/;
const SESSION_DAYS = 30;
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const loginFails = new Map(); // ip -> times of wrong passwords
function failCount(ip) { const now = Date.now(), l = (loginFails.get(ip) || []).filter(t => now - t < 5 * 60000); loginFails.set(ip, l); return l.length; }
function addFail(ip) { failCount(ip); loginFails.get(ip).push(Date.now()); }
const hashPass = (pass, salt) => new Promise((res, rej) => crypto.scrypt(pass, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 << 20 }, (e, k) => e ? rej(e) : res(k.toString('hex'))));
function newToken(key) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions[sha(token)] = { key, exp: Date.now() + SESSION_DAYS * 864e5 }; dirty = true;
  return token;
}
const sendRaw = (c, m) => sendFrame(c.sock, JSON.stringify(m));
const PRE = {}; // messages allowed before logging in
PRE.login = async (c, m) => {
  if (c.busy) return;
  const fail = msg => sendRaw(c, { t: 'auth_fail', msg });
  const name = String(m.name || '').trim().replace(/\s+/g, ' '), pass = String(m.pass || '');
  if (failCount(c.ip) >= 8) return fail('Too many wrong passwords. Wait 5 minutes.');
  if (!NAME_OK.test(name)) return fail('Name must be 3-16 letters, numbers, spaces, _ or -.');
  if (pass.length < 4 || pass.length > 64) return fail('Password must be 4-64 characters.');
  const key = name.toLowerCase();
  c.busy = true;
  try {
    if (m.create) {
      if (bank[key] && bank[key].hash) return fail('That name is taken. Pick another one, or log in if it is yours.');
      const salt = crypto.randomBytes(16).toString('hex'), hash = await hashPass(pass, salt);
      if (bank[key] && bank[key].hash) return fail('That name was just taken.');
      bank[key] = Object.assign(bank[key] || { coins: START_COINS, best: START_COINS }, { name, salt, hash, created: Date.now() });
      dirty = true;
      console.log('new account', name);
    } else {
      const a = bank[key];
      if (!a || !a.hash) return fail('No account with that name. Check the spelling or press Create account.');
      const h = await hashPass(pass, a.salt);
      if (!crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(a.hash, 'hex'))) { addFail(c.ip); return fail('Wrong password.'); }
    }
    if (!clients.has(c.id) || c.joined) return;
    sendRaw(c, { t: 'auth', token: newToken(key), name: bank[key].name });
    join(c, key, m.color);
  } catch (e) { console.error('login error', e); fail('Login failed, try again.'); }
  finally { c.busy = false; }
};
PRE.resume = (c, m) => {
  const s = sessions[sha(m.token)];
  if (!s || s.exp < Date.now() || !bank[s.key] || !bank[s.key].hash) return sendRaw(c, { t: 'auth_fail', msg: 'Please log in again.', expired: true });
  s.exp = Date.now() + SESSION_DAYS * 864e5; dirty = true;
  sendRaw(c, { t: 'auth', name: bank[s.key].name });
  join(c, s.key, m.color);
};

function join(c, key, color) {
  for (const o of online()) if (o.key === key) { sendRaw(o, { t: 'kicked', msg: 'You logged in somewhere else.' }); o.sock.destroy(); drop(o); }
  const a = acct(key);
  c.key = key; c.name = a.name || key;
  if (/^#[0-9a-f]{6}$/i.test(color)) a.color = color;
  c.color = a.color || '#e5484d';
  c.lvl = levelOf(prog(a).xp);
  c.joined = true;
  dirty = true;
  send(c, {
    t: 'welcome', id: c.id, name: c.name, color: c.color, coins: bank[c.key].coins,
    players: online().filter(o => o !== c).map(pinfo),
    rl: rlState(), bj: bjState(), cr: crState(), lb: leaderboard(), shop: SHOP, wheel: WHEEL,
  });
  send(c, profile(key));
  broadcast({ t: 'join', p: pinfo(c) }, c);
  broadcast({ t: 'toast', text: c.name + ' entered the casino' }, c);
  console.log('join', c.name);
}
const pinfo = c => ({ id: c.id, name: c.name, color: c.color, x: c.x, y: c.y, z: c.z, ry: c.ry, lvl: c.lvl || 1, eq: (bank[c.key] && bank[c.key].eq) || {} });
function drop(c) {
  if (!clients.has(c.id)) return;
  clients.delete(c.id);
  if (!c.joined) return;
  bjLeave(c, true);
  broadcast({ t: 'leave', id: c.id });
  broadcast({ t: 'toast', text: c.name + ' left' });
  console.log('leave', c.name);
}
function leaderboard() {
  return Object.entries(bank).filter(([, a]) => a.hash).sort((a, b) => b[1].coins - a[1].coins).slice(0, 8)
    .map(([k, a]) => [a.name || k, a.coins, online().some(c => c.key === k)]);
}
let lastLb = '';
setInterval(() => { const lb = leaderboard(), s = JSON.stringify(lb); if (s !== lastLb) { lastLb = s; broadcast({ t: 'lb', lb }); } }, 2000);

// positions: 15 times a second
setInterval(() => {
  const list = online();
  if (list.length < 2) return;
  broadcast({ t: 'pp', p: list.map(c => [c.id, c.x, c.y, c.z, c.ry, c.an]) });
}, 66);

const num = (v, lo, hi, d = 0) => (typeof v === 'number' && isFinite(v)) ? Math.min(hi, Math.max(lo, v)) : d;
const round2 = v => Math.round(v * 100) / 100;

// ---------------------------------------------------------------- messages
const H = {};
function onMessage(c, raw) {
  let m;
  try { m = JSON.parse(raw); } catch { return; }
  if (!m || typeof m !== 'object') return;
  const now = Date.now();
  if (now - c.msgT > 1000) { c.msgT = now; c.msgN = 0; }
  if (++c.msgN > 80) return;
  if (!c.joined) { if (PRE.hasOwnProperty(m.t)) PRE[m.t](c, m); return; }
  if (!H.hasOwnProperty(m.t)) return;
  H[m.t](c, m);
}
H.logout = (c, m) => { delete sessions[sha(m.token)]; dirty = true; c.sock.end(); };
H.pos = (c, m) => { c.x = round2(num(m.x, -40, 40)); c.y = round2(num(m.y, -2, 10)); c.z = round2(num(m.z, -40, 40)); c.ry = round2(num(m.ry, -100, 100)); c.an = num(m.an, 0, 9) | 0; };
H.chat = (c, m) => { const text = String(m.text || '').replace(CTRL, '').trim().slice(0, 140); if (text) broadcast({ t: 'chat', id: c.id, name: c.name, color: c.color, text }); };
const EMOTES = ['Wave', 'ThumbsUp', 'Laugh', 'Cheer', 'Dance', 'Heart', 'Clap'];
H.emote = (c, m) => { if (EMOTES.includes(m.a)) broadcast({ t: 'emote', id: c.id, a: m.a }); };
H.shop_buy = (c, m) => {
  const item = SHOP[m.item], a = prog(acct(c.key));
  if (!item) return;
  if (a.inv.includes(m.item)) return send(c, { t: 'err', msg: 'You already own that.' });
  if (a.coins < item.price) return send(c, { t: 'err', msg: `You need ${item.price.toLocaleString()} coins for the ${item.name}.` });
  a.coins -= item.price; a.inv.push(m.item); a.eq[item.slot] = m.item; dirty = true;
  sendCoins(c.key);
  send(c, { t: 'bought', item: m.item, name: item.name });
  broadcast({ t: 'look', id: c.id, eq: a.eq });
  sendProfile(c.key);
};
H.equip = (c, m) => {
  const a = prog(acct(c.key));
  if (!['head', 'face', 'back', 'hand'].includes(m.slot)) return;
  if (m.item == null) delete a.eq[m.slot];
  else if (a.inv.includes(m.item) && SHOP[m.item] && SHOP[m.item].slot === m.slot) a.eq[m.slot] = m.item;
  else return;
  dirty = true;
  broadcast({ t: 'look', id: c.id, eq: a.eq });
  sendProfile(c.key);
};
H.daily_spin = (c) => {
  const a = prog(acct(c.key));
  if (a.daily.last === today()) return send(c, { t: 'err', msg: 'You already spun today. Come back tomorrow!' });
  a.daily.streak = a.daily.last === yesterday() ? a.daily.streak + 1 : 1;
  a.daily.last = today(); dirty = true;
  let r = Math.random() * WHEEL_W.reduce((s, w) => s + w, 0), idx = 0;
  for (; idx < WHEEL.length - 1; idx++) if ((r -= WHEEL_W[idx]) < 0) break;
  const bonus = Math.min(a.daily.streak - 1, 6) * 0.1, prize = Math.floor(WHEEL[idx] * (1 + bonus));
  send(c, { t: 'wheel_res', idx, prize, streak: a.daily.streak });
  broadcast({ t: 'wheel_spin', id: c.id, idx });
  setTimeout(() => { give(c.key, prize); addXp(c.key, 30); if (prize >= 2500) broadcast({ t: 'toast', text: `${c.name} won ${prize.toLocaleString()} coins on the Prize Wheel!`, big: true }); }, 5600);
  sendProfile(c.key);
};
// ---- friends, tips, invites
const keyOf = n => String(n || '').trim().toLowerCase();
function friendsMsg(key) {
  const a = acct(key);
  return { t: 'friends', list: (a.friends || []).filter(k => bank[k]).map(k => [bank[k].name || k, online().some(o => o.key === k), bank[k].coins]).sort((x, y) => y[2] - x[2]) };
}
function sendFriends(key) { for (const o of online()) if (o.key === key) send(o, friendsMsg(key)); }
H.friends = c => send(c, friendsMsg(c.key));
H.friend_add = (c, m) => {
  const k = keyOf(m.name), t = bank[k];
  if (!t || !t.hash || k === c.key) return send(c, { t: 'err', msg: 'No player with that name.' });
  const a = acct(c.key); a.friends = a.friends || [];
  if (a.friends.includes(k)) return send(c, { t: 'err', msg: 'Already friends.' });
  if (a.friends.length >= 50) return send(c, { t: 'err', msg: 'Friend list is full.' });
  a.friends.push(k); (t.friends = t.friends || []).includes(c.key) || t.friends.push(c.key); dirty = true;
  send(c, { t: 'toast', text: `${t.name} is now your friend` }); sendFriends(c.key); sendFriends(k);
  const o = online().find(x => x.key === k); if (o) send(o, { t: 'toast', text: `${c.name} added you as a friend` });
};
H.friend_remove = (c, m) => {
  const k = keyOf(m.name), a = acct(c.key);
  a.friends = (a.friends || []).filter(x => x !== k); if (bank[k]) bank[k].friends = (bank[k].friends || []).filter(x => x !== c.key);
  dirty = true; sendFriends(c.key); sendFriends(k);
};
H.tip = (c, m) => {
  const k = keyOf(m.name), amt = m.amt | 0, now = Date.now();
  if (!bank[k] || !bank[k].hash || k === c.key) return send(c, { t: 'err', msg: 'No player with that name.' });
  if (amt < 1 || amt > 5000) return send(c, { t: 'err', msg: 'Tips are 1 to 5,000 coins.' });
  if (now - (c.tipT || 0) < 3000) return send(c, { t: 'err', msg: 'Slow down a little.' });
  const a = acct(c.key); if (a.coins < amt) return send(c, { t: 'err', msg: 'Not enough coins.' });
  c.tipT = now; a.coins -= amt; dirty = true; sendCoins(c.key); give(k, amt);
  send(c, { t: 'toast', text: `You tipped ${bank[k].name} ${amt.toLocaleString()} coins` });
  const o = online().find(x => x.key === k); if (o) send(o, { t: 'toast', text: `${c.name} tipped you ${amt.toLocaleString()} coins!`, big: amt >= 1000 });
};
H.invite = (c, m) => {
  const now = Date.now(); if (now - (c.invT || 0) < 5000) return; c.invT = now;
  const what = String(m.what || 'the casino').replace(CTRL, '').slice(0, 24), fr = acct(c.key).friends || [];
  for (const o of online()) if (fr.includes(o.key)) send(o, { t: 'toast', text: `${c.name} invites you to play ${what}!`, big: true });
  send(c, { t: 'toast', text: 'Invite sent to your online friends' });
};
H.ch_claim = (c, m) => {
  const a = prog(acct(c.key)), x = a.ch.list.find(q => q.id === m.id), d = CH_POOL.find(p => p.id === m.id);
  if (!x || !d || !x.done || x.claimed) return;
  x.claimed = true; dirty = true;
  give(c.key, d.reward); addXp(c.key, 50);
  send(c, { t: 'claimed', id: m.id, reward: d.reward });
};
H.atm = (c) => {
  const a = acct(c.key);
  if (a.coins >= 100) return send(c, { t: 'err', msg: 'The Cashier only helps when you have under 100 coins.' });
  give(c.key, START_COINS);
  send(c, { t: 'toast', text: 'The Cashier gave you ' + START_COINS + ' coins. Good luck!' });
};

// ---------------------------------------------------------------- SLOTS (each machine is per player; others see the reels spin)
const SYM = [['cherry', 30], ['lemon', 25], ['bell', 18], ['star', 12], ['diamond', 8], ['seven', 5]];
const SYM_TOTAL = SYM.reduce((s, x) => s + x[1], 0);
const TRIPLE = { cherry: 5, lemon: 10, bell: 25, star: 50, diamond: 100, seven: 300 };
function reel() { let r = Math.random() * SYM_TOTAL; for (const [s, w] of SYM) if ((r -= w) < 0) return s; return 'cherry'; }
function slotMult(r) {
  if (r[0] === r[1] && r[1] === r[2]) return TRIPLE[r[0]];
  return r.filter(s => s === 'cherry').length === 2 ? 1.5 : 0;
}
const SLOT_COUNT = 8;
const slotBusy = new Map(); // machine -> until time
H.slot = (c, m) => {
  const mi = m.m | 0;
  if (mi < 0 || mi >= SLOT_COUNT) return;
  if ((slotBusy.get(mi) || 0) > Date.now()) return;
  if (!take(c, m.bet)) return;
  const reels = [reel(), reel(), reel()], mult = slotMult(reels), win = Math.floor(m.bet * mult);
  slotBusy.set(mi, Date.now() + 2100);
  broadcast({ t: 'slot', m: mi, id: c.id, reels, win, mult });
  track(c.key, 'slot');
  setTimeout(() => { give(c.key, win); bigWin(c, 'Slots', win, m.bet); }, 2200);
};

// ---------------------------------------------------------------- ROULETTE (one shared wheel, European single zero)
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const RL_BET = 20000, RL_SPIN = 8000, RL_SHOW = 5000;
const rl = { phase: 'bet', end: Date.now() + RL_BET, result: null, history: [], bets: [] }; // bets: {id,key,name,color,k,amt}
const RL_OUT = ['red', 'black', 'odd', 'even', 'low', 'high', 'd1', 'd2', 'd3', 'c1', 'c2', 'c3'];
function rlValidKey(k) { return typeof k === 'string' && (RL_OUT.includes(k) || /^n([0-9]|[12][0-9]|3[0-6])$/.test(k)); }
function rlPays(k, n) {
  if (k[0] === 'n') return +k.slice(1) === n ? 36 : 0;
  if (n === 0) return 0;
  switch (k) {
    case 'red': return RED.has(n) ? 2 : 0; case 'black': return RED.has(n) ? 0 : 2;
    case 'odd': return n % 2 ? 2 : 0; case 'even': return n % 2 ? 0 : 2;
    case 'low': return n <= 18 ? 2 : 0; case 'high': return n >= 19 ? 2 : 0;
    case 'd1': return n <= 12 ? 3 : 0; case 'd2': return n > 12 && n <= 24 ? 3 : 0; case 'd3': return n > 24 ? 3 : 0;
    case 'c1': return n % 3 === 1 ? 3 : 0; case 'c2': return n % 3 === 2 ? 3 : 0; case 'c3': return n % 3 === 0 ? 3 : 0;
  }
  return 0;
}
function rlState() {
  return { t: 'rl', phase: rl.phase, left: Math.max(0, rl.end - Date.now()), result: rl.phase === 'bet' ? null : rl.result, history: rl.history,
    bets: rl.bets.map(b => [b.id, b.name, b.color, b.k, b.amt]) };
}
H.rl_bet = (c, m) => {
  if (rl.phase !== 'bet' || rl.end - Date.now() < 300) return send(c, { t: 'err', msg: 'Bets are closed. Wait for the next spin.' });
  if (!rlValidKey(m.k)) return;
  const mine = rl.bets.filter(b => b.key === c.key).reduce((s, b) => s + b.amt, 0);
  if (mine + m.amt > MAX_BET) return send(c, { t: 'err', msg: 'Table limit is ' + MAX_BET + ' per spin.' });
  if (!take(c, m.amt)) return;
  const ex = rl.bets.find(b => b.key === c.key && b.k === m.k);
  if (ex) ex.amt += m.amt; else rl.bets.push({ id: c.id, key: c.key, name: c.name, color: c.color, k: m.k, amt: m.amt });
  broadcast(rlState());
};
H.rl_clear = (c) => {
  if (rl.phase !== 'bet') return;
  const mine = rl.bets.filter(b => b.key === c.key);
  if (!mine.length) return;
  rl.bets = rl.bets.filter(b => b.key !== c.key);
  give(c.key, mine.reduce((s, b) => s + b.amt, 0));
  broadcast(rlState());
};
function rlTick(now) {
  if (now < rl.end) return;
  if (rl.phase === 'bet') {
    rl.phase = 'spin'; rl.result = Math.floor(Math.random() * 37); rl.end = now + RL_SPIN;
  } else if (rl.phase === 'spin') {
    rl.phase = 'show'; rl.end = now + RL_SHOW;
    rl.history = [rl.result, ...rl.history].slice(0, 12);
    const per = new Map();
    for (const b of rl.bets) {
      const w = b.amt * rlPays(b.k, rl.result);
      const p = per.get(b.key) || { win: 0, bet: 0, id: b.id }; p.win += w; p.bet += b.amt; per.set(b.key, p);
    }
    for (const [key, p] of per) {
      give(key, p.win);
      track(key, 'rlround');
      const c = online().find(o => o.key === key);
      if (c) { send(c, { t: 'rl_res', win: p.win, bet: p.bet, n: rl.result }); bigWin(c, 'Roulette', p.win, p.bet); }
    }
  } else {
    rl.phase = 'bet'; rl.end = now + RL_BET; rl.bets = [];
  }
  broadcast(rlState());
}

// ---------------------------------------------------------------- CRASH (shared rounds; multiplier = e^(0.09 t))
const CR_WAIT = 9000, CR_AFTER = 4000, CR_RATE = 0.00009;
const cr = { phase: 'wait', end: Date.now() + CR_WAIT, start: 0, point: 1, bets: [], history: [] }; // bets: {id,key,name,color,amt,auto,out}
const crMult = ms => Math.floor(Math.exp(CR_RATE * ms) * 100) / 100;
function crState() {
  const now = Date.now();
  return { t: 'cr', phase: cr.phase, left: Math.max(0, cr.end - now), el: cr.phase === 'run' ? now - cr.start : 0,
    point: cr.phase === 'crashed' ? cr.point : null, history: cr.history,
    bets: cr.bets.map(b => [b.id, b.name, b.color, b.amt, b.out]) };
}
H.cr_bet = (c, m) => {
  if (cr.phase !== 'wait' || cr.end - Date.now() < 200) return send(c, { t: 'err', msg: 'Wait for the next round to bet.' });
  if (cr.bets.some(b => b.key === c.key)) return send(c, { t: 'err', msg: 'You already have a bet this round.' });
  const auto = num(m.auto, 0, 1000);
  if (!take(c, m.amt)) return;
  cr.bets.push({ id: c.id, key: c.key, name: c.name, color: c.color, amt: m.amt, auto: auto >= 1.01 ? round2(auto) : 0, out: 0 });
  broadcast(crState());
};
function crCashOut(b, mult) {
  b.out = mult;
  const win = Math.floor(b.amt * mult);
  give(b.key, win);
  if (mult >= 2) track(b.key, 'crash2x');
  const c = online().find(o => o.key === b.key);
  if (c) { send(c, { t: 'cr_res', win, mult }); bigWin(c, 'Crash', win, b.amt); }
}
H.cr_cash = (c) => {
  if (cr.phase !== 'run') return;
  const b = cr.bets.find(x => x.key === c.key);
  if (!b || b.out) return;
  const m = crMult(Date.now() - cr.start);
  if (m >= cr.point) return; // too late, it crashed
  crCashOut(b, m);
  broadcast(crState());
};
function crTick(now) {
  if (cr.phase === 'run') {
    const m = crMult(now - cr.start);
    let changed = false;
    for (const b of cr.bets) if (!b.out && b.auto && b.auto < cr.point && m >= b.auto) { crCashOut(b, b.auto); changed = true; }
    if (m >= cr.point) {
      cr.phase = 'crashed'; cr.end = now + CR_AFTER; cr.history = [cr.point, ...cr.history].slice(0, 12);
      for (const b of cr.bets) if (!b.out) { const c = online().find(o => o.key === b.key); if (c) send(c, { t: 'cr_res', win: 0, mult: cr.point }); }
      changed = true;
    }
    if (changed) broadcast(crState());
    return;
  }
  if (now < cr.end) return;
  if (cr.phase === 'wait') {
    const r = Math.random();
    cr.point = Math.min(1000, Math.max(1, Math.floor(99 / (1 - r)) / 100)); // 1% instant crash, ~99% return
    cr.phase = 'run'; cr.start = now;
    if (cr.point <= 1) { cr.phase = 'crashed'; cr.end = now + CR_AFTER; cr.history = [cr.point, ...cr.history].slice(0, 12); for (const b of cr.bets) { const c = online().find(o => o.key === b.key); if (c) send(c, { t: 'cr_res', win: 0, mult: 1 }); } }
  } else if (cr.phase === 'crashed') {
    cr.phase = 'wait'; cr.end = now + CR_WAIT; cr.bets = [];
  }
  broadcast(crState());
}

// ---------------------------------------------------------------- BLACKJACK (one table, 4 seats, dealer stands on all 17s, blackjack pays 3:2)
const BJ_BET = 12000, BJ_TURN = 20000, BJ_DONE = 6000;
const bj = { phase: 'idle', seats: [null, null, null, null], dealer: [], turn: -1, end: 0, shoe: [], busy: false };
function newShoe() {
  const s = [];
  for (let d = 0; d < 6; d++) for (const su of 'SHDC') for (const r of ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']) s.push(r + su);
  for (let i = s.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [s[i], s[j]] = [s[j], s[i]]; }
  return s;
}
function draw() { if (bj.shoe.length < 60) bj.shoe = newShoe(); return bj.shoe.pop(); }
function handVal(cards) {
  let t = 0, a = 0;
  for (const c of cards) { const r = c.slice(0, -1); if (r === 'A') { a++; t += 11; } else if (r === 'J' || r === 'Q' || r === 'K') t += 10; else t += +r; }
  while (t > 21 && a) { t -= 10; a--; }
  return t;
}
const natural = cards => cards.length === 2 && handVal(cards) === 21;
function bjState() {
  const hide = bj.phase === 'play';
  return { t: 'bj', phase: bj.phase, left: Math.max(0, bj.end - Date.now()), turn: bj.turn,
    seats: bj.seats.map(s => s && { id: s.id, name: s.name, color: s.color, bet: s.bet, cards: s.cards, total: s.cards.length ? handVal(s.cards) : 0, result: s.result, left: s.gone }),
    dealer: hide ? [bj.dealer[0], '??'] : bj.dealer, dtotal: hide ? null : (bj.dealer.length ? handVal(bj.dealer) : 0) };
}
const bjPush = () => broadcast(bjState());
H.bj_sit = (c, m) => {
  const i = m.seat | 0;
  if (i < 0 || i > 3 || bj.seats[i] || bj.seats.some(s => s && s.key === c.key)) return;
  bj.seats[i] = { id: c.id, key: c.key, name: c.name, color: c.color, bet: 0, cards: [], result: '', done: false, gone: false };
  bjPush();
};
function bjLeave(c, disconnected) {
  const i = bj.seats.findIndex(s => s && s.key === c.key && s.id === c.id);
  if (i < 0) return;
  const s = bj.seats[i];
  if (bj.phase === 'play' || bj.phase === 'dealer') {
    if (s.bet) { s.gone = true; if (!s.done) { s.done = true; if (bj.turn === i) bjNextTurn(); } bjPush(); return; }
  }
  if (s.bet && (bj.phase === 'bet' || bj.phase === 'idle')) give(s.key, s.bet);
  bj.seats[i] = null;
  if (bj.phase === 'bet' && !bj.seats.some(x => x && x.bet)) bj.phase = 'idle';
  bjPush();
}
H.bj_leave = (c) => bjLeave(c, false);
H.bj_bet = (c, m) => {
  if (bj.phase !== 'idle' && bj.phase !== 'bet') return send(c, { t: 'err', msg: 'Wait for this hand to finish.' });
  const s = bj.seats.find(x => x && x.key === c.key);
  if (!s || s.bet) return;
  if (!take(c, m.amt)) return;
  s.bet = m.amt;
  if (bj.phase === 'idle') { bj.phase = 'bet'; bj.end = Date.now() + BJ_BET; }
  const seated = bj.seats.filter(Boolean);
  if (seated.every(x => x.bet)) bjDeal(); else bjPush();
};
function bjDeal() {
  bj.dealer = [draw(), draw()];
  for (const s of bj.seats) if (s && s.bet) { s.cards = [draw(), draw()]; s.done = natural(s.cards); s.result = ''; }
  bj.phase = 'play'; bj.turn = -1;
  if (natural(bj.dealer)) { for (const s of bj.seats) if (s && s.bet) s.done = true; bjDealer(); return; }
  bjNextTurn();
}
function bjNextTurn() {
  for (let i = bj.turn + 1; i < 4; i++) {
    const s = bj.seats[i];
    if (s && s.bet && !s.done) { bj.turn = i; bj.end = Date.now() + BJ_TURN; bjPush(); return; }
  }
  bjDealer();
}
H.bj_act = (c, m) => {
  if (bj.phase !== 'play') return;
  const s = bj.seats[bj.turn];
  if (!s || s.key !== c.key || s.done) return;
  if (m.a === 'hit') { s.cards.push(draw()); if (handVal(s.cards) >= 21) s.done = true; }
  else if (m.a === 'stand') s.done = true;
  else if (m.a === 'double') {
    if (s.cards.length !== 2 || !take(c, s.bet)) return;
    s.bet *= 2; s.cards.push(draw()); s.done = true;
  } else return;
  if (s.done) bjNextTurn(); else { bj.end = Date.now() + BJ_TURN; bjPush(); }
};
function bjDealer() {
  bj.phase = 'dealer'; bj.turn = -1; bj.busy = true;
  const anyLive = bj.seats.some(s => s && s.bet && handVal(s.cards) <= 21 && !natural(s.cards));
  bjPush();
  const step = () => {
    if (anyLive && handVal(bj.dealer) < 17) { bj.dealer.push(draw()); bjPush(); setTimeout(step, 900); return; }
    bjSettle();
  };
  setTimeout(step, 900);
}
function bjSettle() {
  bj.busy = false;
  const d = handVal(bj.dealer), dn = natural(bj.dealer);
  for (const s of bj.seats) {
    if (!s || !s.bet) continue;
    const p = handVal(s.cards), pn = natural(s.cards);
    let win = 0;
    if (p > 21) s.result = 'Bust';
    else if (pn && !dn) { win = Math.floor(s.bet * 2.5); s.result = 'Blackjack!'; }
    else if (dn && !pn) s.result = 'Dealer blackjack';
    else if (pn && dn) { win = s.bet; s.result = 'Push'; }
    else if (d > 21) { win = s.bet * 2; s.result = 'Dealer bust - win'; }
    else if (p > d) { win = s.bet * 2; s.result = 'Win'; }
    else if (p === d) { win = s.bet; s.result = 'Push'; }
    else s.result = 'Lose';
    give(s.key, win);
    if (win > s.bet) track(s.key, 'bjwin');
    const c = online().find(o => o.key === s.key);
    if (c) { send(c, { t: 'bj_res', win, bet: s.bet, result: s.result }); bigWin(c, 'Blackjack', win, s.bet); }
  }
  bj.phase = 'done'; bj.end = Date.now() + BJ_DONE;
  bjPush();
}
function bjTick(now) {
  if (bj.busy || now < bj.end) return;
  if (bj.phase === 'bet') { if (bj.seats.some(s => s && s.bet)) bjDeal(); else { bj.phase = 'idle'; bjPush(); } }
  else if (bj.phase === 'play') { const s = bj.seats[bj.turn]; if (s) { s.done = true; bjNextTurn(); } }
  else if (bj.phase === 'done') {
    bj.dealer = []; bj.phase = 'idle'; bj.turn = -1;
    bj.seats = bj.seats.map(s => {
      if (!s || s.gone || !online().some(o => o.id === s.id)) return null;
      s.bet = 0; s.cards = []; s.result = ''; s.done = false; return s;
    });
    bjPush();
  }
}

// ---------------------------------------------------------------- PLINKO (12 rows, 3 risk levels) and DICE
const PK = {
  low: [10, 3, 1.6, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 1.6, 3, 10],
  mid: [33, 11, 4, 2, 1.1, 0.6, 0.3, 0.6, 1.1, 2, 4, 11, 33],
  high: [170, 24, 8.1, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8.1, 24, 170],
};
H.pk_drop = (c, m) => {
  const risk = PK[m.risk] ? m.risk : 'low';
  const b = (m.b | 0) === 1 ? 1 : 0;
  if (!take(c, m.bet)) return;
  const pathBits = Array.from({ length: 12 }, () => Math.random() < 0.5 ? 0 : 1);
  const bin = pathBits.reduce((s, x) => s + x, 0), mult = PK[risk][bin], win = Math.floor(m.bet * mult);
  broadcast({ t: 'pk', id: c.id, b, path: pathBits, mult, risk, win });
  track(c.key, 'plinko');
  setTimeout(() => { give(c.key, win); bigWin(c, 'Plinko', win, m.bet); }, 3000);
};
H.dice = (c, m) => {
  const target = num(m.target, 2, 98, 50) | 0;
  if (!take(c, m.bet)) return;
  const roll = Math.floor(Math.random() * 10000) / 100; // 0.00 - 99.99
  const won = roll < target, mult = Math.floor(99 / target * 100) / 100, win = won ? Math.floor(m.bet * mult) : 0;
  send(c, { t: 'dice_res', roll, target, won, win, mult });
  if (won) track(c.key, 'dicewin');
  broadcast({ t: 'dice', id: c.id, roll, won }, c);
  setTimeout(() => { give(c.key, win); bigWin(c, 'Dice', win, m.bet); }, 1650);
};

// ---------------------------------------------------------------- main loop
if (require.main === module) {
setInterval(() => { const now = Date.now(); rlTick(now); crTick(now); bjTick(now); }, 50);

server.listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`Gamble Arena running: http://localhost:${PORT}`);
  if (LAN) {
    for (const list of Object.values(os.networkInterfaces())) for (const a of list || [])
      if (a.family === 'IPv4' && !a.internal) console.log(`Friends on your Wi-Fi: http://${a.address}:${PORT}`);
  } else console.log('Only this PC can join. Use "node server.js --lan" to let friends on your Wi-Fi join.');
});
}

module.exports = { slotMult, SYM, PK, rlPays, handVal }; // used by tests/rtp.js
