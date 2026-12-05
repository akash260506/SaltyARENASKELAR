'use strict';
// SKeLaR Arena: play-coin betting on the SaltyBet stream plus arcade games. No dependencies.
const http = require('http');
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------- config ----------
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
} catch {}
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const MAX_BET = 100000;

// ---------- storage ----------
fs.mkdirSync(DATA_DIR, { recursive: true });
let db = { users: {}, sessions: {}, match: null, history: [], announcement: '', manual: false, chat: [] };
if (fs.existsSync(DB_FILE)) db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
function save() {
  fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db));
  fs.renameSync(DB_FILE + '.tmp', DB_FILE);
}

const hash = (pw, salt = crypto.randomBytes(16).toString('hex')) =>
  salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
function verify(pw, stored) {
  const [salt] = stored.split(':');
  return crypto.timingSafeEqual(Buffer.from(hash(pw, salt)), Buffer.from(stored));
}
const getUser = (name) => {
  const k = String(name || '').toLowerCase();
  return Object.hasOwn(db.users, k) ? db.users[k] : null;
};
function createUser(name, pw, extra = {}) {
  const u = { name, pass: hash(pw), coins: 100, admin: false, banned: false, spun: false,
    wins: 0, losses: 0, lastRefill: 0, mines: null, created: Date.now(), ...extra };
  db.users[name.toLowerCase()] = u;
  return u;
}
if (process.env.ADMIN_USER && process.env.ADMIN_PASS) {
  const existing = getUser(process.env.ADMIN_USER);
  if (!existing) createUser(process.env.ADMIN_USER, process.env.ADMIN_PASS, { admin: true });
  else if (!existing.admin) console.warn('ADMIN_USER already exists as a normal account; not promoted.');
  save();
}

// ---------- match engine ----------
function refundMatch(reason) {
  const m = db.match;
  if (!m) return;
  for (const [k, b] of Object.entries(m.bets)) if (db.users[k]) db.users[k].coins += b.amount;
  db.history.unshift({ red: m.red, blue: m.blue, winner: null, note: reason, at: Date.now() });
  db.history.length = Math.min(db.history.length, 20);
  db.match = null;
  save();
}
function openMatch(red, blue) {
  refundMatch('refunded: no result');
  db.match = { id: crypto.randomUUID(), red, blue, status: 'open', bets: {}, pots: null, opened: Date.now() };
  save();
}
function lockMatch(pots) {
  if (!db.match || db.match.status !== 'open') return;
  db.match.status = 'locked';
  db.match.pots = pots || null;
  save();
}
// Payout uses SaltyBet's own pot ratio when known, otherwise even money.
function multiplier(m, side) {
  if (!m.pots || !m.pots.red || !m.pots.blue) return 2;
  const other = side === 'red' ? 'blue' : 'red';
  return 1 + m.pots[other] / m.pots[side];
}
function settleMatch(side) {
  const m = db.match;
  if (!m) return;
  if (m.status === 'open') return refundMatch('refunded: lock was missed');
  for (const [k, b] of Object.entries(m.bets)) {
    const u = db.users[k];
    if (!u) continue;
    if (b.side === side) {
      u.coins += Math.ceil(b.amount * multiplier(m, side));
      u.wins++;
    } else u.losses++;
  }
  db.history.unshift({ red: m.red, blue: m.blue, winner: side, odds: +multiplier(m, side).toFixed(2), at: Date.now() });
  db.history.length = Math.min(db.history.length, 20);
  db.match = null;
  save();
}

// ---------- SaltyBet chat listener (read-only, anonymous) ----------
let feedConnected = false;
function parseBot(text) {
  const t = text.replace(/\*/g, '').trim();
  let m;
  if ((m = t.match(/^Bets are OPEN for (.+?) vs (.+?)! \(/i))) return { type: 'open', red: m[1], blue: m[2] };
  if ((m = t.match(/^Bets are locked\. (.+?) \(-?\d+\) - \$([\d,]+), (.+) \(-?\d+\) - \$([\d,]+)/i)))
    return { type: 'lock', pots: { red: +m[2].replace(/,/g, ''), blue: +m[4].replace(/,/g, '') } };
  if (/^Bets are locked/i.test(t)) return { type: 'lock', pots: null };
  if ((m = t.match(/ wins! Payouts to Team (Red|Blue)/i))) return { type: 'win', side: m[1].toLowerCase() };
  return null;
}
function onBot(text) {
  if (db.manual) return;
  const e = parseBot(text);
  if (!e) return;
  if (e.type === 'open') openMatch(e.red, e.blue);
  else if (e.type === 'lock') lockMatch(e.pots);
  else settleMatch(e.side);
}
function connectChat() {
  let buf = '';
  const sock = tls.connect(6697, 'irc.chat.twitch.tv', { servername: 'irc.chat.twitch.tv' }, () => {
    sock.write(`NICK justinfan${crypto.randomInt(10000, 99999)}\r\nJOIN #saltybet\r\n`);
  });
  sock.setEncoding('utf8');
  sock.setTimeout(6 * 60 * 1000, () => sock.destroy());
  sock.on('data', (d) => {
    buf += d;
    const lines = buf.split('\r\n');
    buf = lines.pop();
    for (const line of lines) {
      if (line.startsWith('PING')) { sock.write('PONG :tmi.twitch.tv\r\n'); continue; }
      if (/ JOIN #saltybet/.test(line)) feedConnected = true;
      const m = line.match(/^:([^!\s]+)![^\s]+ PRIVMSG #saltybet :(.*)$/);
      if (m && m[1].toLowerCase() === 'waifu4u') onBot(m[2]); // only the official bot counts
    }
  });
  sock.on('error', () => {});
  sock.on('close', () => { feedConnected = false; setTimeout(connectChat, 5000); });
}

// ---------- games (all randomness and payouts happen on the server) ----------
const PLINKO = [10, 4, 2, 1.4, 1.1, 1, 0.4, 1, 1.1, 1.4, 2, 4, 10];
function takeBet(u, raw) {
  const bet = Number(raw);
  if (!Number.isInteger(bet) || bet < 1 || bet > MAX_BET) fail('Enter a whole number of coins');
  if (bet > u.coins) fail('Not enough coins');
  u.coins -= bet;
  return bet;
}
function minesMultiplier(mines, picks) {
  let p = 1;
  for (let i = 0; i < picks; i++) p *= (25 - mines - i) / (25 - i);
  return picks ? Math.floor((0.97 / p) * 100) / 100 : 1;
}
const minesView = (g) => g && { bet: g.bet, count: g.mines.length, open: g.open,
  multiplier: minesMultiplier(g.mines.length, g.open.length) };

// ---------- http ----------
class Fail extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }
function fail(msg, code) { throw new Fail(msg, code); }
const publicUser = (u) => u && { name: u.name, coins: u.coins, admin: u.admin, spun: u.spun,
  wins: u.wins, losses: u.losses, mines: minesView(u.mines) };

const attempts = new Map();
function rateLimit(key, max, ms) {
  const now = Date.now();
  const a = (attempts.get(key) || []).filter((t) => now - t < ms);
  if (a.length >= max) fail('Too many tries, wait a few minutes', 429);
  a.push(now);
  attempts.set(key, a);
}
const tokenKey = (t) => crypto.createHash('sha256').update(t).digest('hex');
function startSession(req, res, u) {
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions[tokenKey(token)] = { user: u.name.toLowerCase(), exp: Date.now() + 14 * 864e5 };
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${secure}`);
}
function endSessions(key) {
  for (const [t, s] of Object.entries(db.sessions)) if (s.user === key) delete db.sessions[t];
}
function session(req) {
  const token = (req.headers.cookie || '').match(/(?:^|;\s*)sid=([a-f0-9]{64})/)?.[1];
  if (!token) return {};
  const key = tokenKey(token);
  const s = db.sessions[key];
  if (!s || s.exp < Date.now()) return {};
  const u = getUser(s.user);
  return u && !u.banned ? { u, key } : {};
}
function checkNewPassword(p) {
  if (typeof p !== 'string' || p.length < 6 || p.length > 100) fail('Password needs 6 to 100 characters');
}

function matchView(u) {
  const m = db.match;
  if (!m) return null;
  const totals = { red: 0, blue: 0 };
  for (const b of Object.values(m.bets)) totals[b.side] += b.amount;
  return { id: m.id, red: m.red, blue: m.blue, status: m.status, totals, bettors: Object.keys(m.bets).length,
    mine: u ? m.bets[u.name.toLowerCase()] || null : null,
    odds: m.pots ? { red: +multiplier(m, 'red').toFixed(2), blue: +multiplier(m, 'blue').toFixed(2) } : null };
}

const WHEEL = [0, 0.5, 1.5, 0, 2, 0.5, 1.2, 0, 3, 1];
const routes = {
  'POST /api/daily': ({ u }) => {
    need(u);
    if (Date.now() - (u.lastDaily || 0) < 864e5) fail('Daily bonus already claimed. Come back later.');
    u.lastDaily = Date.now();
    u.coins += 50;
  },
  'POST /api/chat': ({ u, body }) => {
    need(u);
    rateLimit('chat:' + u.name, 5, 10e3);
    const text = String(body.text || '').trim().slice(0, 160);
    if (!text) fail('Type a message');
    db.chat.push({ name: u.name, admin: u.admin, text });
    db.chat = db.chat.slice(-40);
  },
  'POST /api/password': ({ req, res, u, body, ip }) => {
    need(u);
    rateLimit('pw:' + ip, 5, 600e3);
    if (typeof body.old !== 'string' || !verify(body.old, u.pass)) fail('Current password is wrong');
    checkNewPassword(body.password);
    u.pass = hash(body.password);
    endSessions(u.name.toLowerCase());
    startSession(req, res, u);
  },
  'POST /api/game/dice': ({ u, body }) => {
    need(u);
    const target = Number(body.target);
    if (!Number.isInteger(target) || target < 5 || target > 95) fail('Pick a target from 5 to 95');
    const bet = takeBet(u, body.bet);
    const roll = crypto.randomInt(100);
    const win = roll < target ? Math.floor(bet * 97 / target) : 0;
    u.coins += win;
    return { roll, win };
  },
  'POST /api/game/wheel': ({ u, body }) => {
    need(u);
    const bet = takeBet(u, body.bet);
    const slot = crypto.randomInt(WHEEL.length);
    const win = Math.floor(bet * WHEEL[slot]);
    u.coins += win;
    return { slot, multiplier: WHEEL[slot], win };
  },
  'GET /api/state': ({ u }) => ({
    user: publicUser(u), match: matchView(u), history: db.history.slice(0, 8),
    feed: db.manual ? 'manual' : feedConnected ? 'live' : 'offline', announcement: db.announcement, chat: db.chat,
    leaders: Object.values(db.users).filter((x) => !x.admin && !x.banned)
      .sort((a, b) => b.coins - a.coins).slice(0, 10).map((x) => ({ name: x.name, coins: x.coins, wins: x.wins })),
  }),
  'POST /api/register': ({ req, res, body, ip }) => {
    rateLimit('reg:' + ip, 5, 3600e3);
    const name = String(body.username || '');
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) fail('Username: 3 to 16 letters, numbers or _');
    if (['__proto__', 'constructor', 'prototype'].includes(name.toLowerCase())) fail('Pick another name');
    checkNewPassword(body.password);
    if (getUser(name)) fail('That username is taken');
    startSession(req, res, createUser(name, body.password));
  },
  'POST /api/login': ({ req, res, body, ip }) => {
    rateLimit('login:' + ip, 10, 600e3);
    const u = getUser(body.username);
    if (!u || typeof body.password !== 'string' || !verify(body.password, u.pass)) fail('Wrong username or password', 401);
    if (u.banned) fail('This account is banned', 403);
    startSession(req, res, u);
  },
  'POST /api/logout': ({ key, res }) => {
    if (key) delete db.sessions[key];
    res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0');
  },
  // One-time lucky spin: tops a new account up from 100 to somewhere between 100 and 400.
  'POST /api/spin': ({ u }) => {
    need(u);
    if (u.spun) fail('You already used your lucky spin');
    const total = crypto.randomInt(100, 401);
    u.spun = true;
    u.coins += total - 100;
    return { total };
  },
  'POST /api/refill': ({ u }) => {
    need(u);
    const staked = db.match?.bets[u.name.toLowerCase()];
    if (u.coins >= 10 || u.mines || staked) fail('Refill is only for broke players (under 10 coins)');
    if (Date.now() - u.lastRefill < 3600e3) fail('Next refill is available within an hour');
    u.lastRefill = Date.now();
    u.coins = 100;
  },
  'POST /api/bet': ({ u, body }) => {
    need(u);
    const m = db.match;
    if (!m || m.status !== 'open' || body.matchId !== m.id) fail('Betting is closed');
    if (!['red', 'blue'].includes(body.side)) fail('Pick a side');
    const k = u.name.toLowerCase();
    if (m.bets[k]) fail('You already bet on this match');
    m.bets[k] = { side: body.side, amount: takeBet(u, body.amount) };
  },
  'POST /api/game/plinko': ({ u, body }) => {
    need(u);
    const bet = takeBet(u, body.bet);
    const dirs = Array.from({ length: 12 }, () => crypto.randomInt(2));
    const slot = dirs.reduce((a, b) => a + b, 0);
    const win = Math.floor(bet * PLINKO[slot]);
    u.coins += win;
    return { dirs, slot, multiplier: PLINKO[slot], win };
  },
  'POST /api/game/flip': ({ u, body }) => {
    need(u);
    if (!['heads', 'tails'].includes(body.pick)) fail('Pick heads or tails');
    const bet = takeBet(u, body.bet);
    const result = crypto.randomInt(2) ? 'heads' : 'tails';
    const win = result === body.pick ? Math.floor(bet * 1.96) : 0;
    u.coins += win;
    return { result, win };
  },
  'POST /api/game/mines/start': ({ u, body }) => {
    need(u);
    if (u.mines) fail('Finish your current round first');
    const count = Number(body.mines);
    if (!Number.isInteger(count) || count < 1 || count > 20) fail('Choose 1 to 20 mines');
    const bet = takeBet(u, body.bet);
    const cells = [...Array(25).keys()];
    const mines = [];
    while (mines.length < count) mines.push(cells.splice(crypto.randomInt(cells.length), 1)[0]);
    u.mines = { bet, mines, open: [] };
  },
  'POST /api/game/mines/pick': ({ u, body }) => {
    need(u);
    const g = u.mines;
    const c = body.cell;
    if (!g || !Number.isInteger(c) || c < 0 || c > 24 || g.open.includes(c)) fail('Invalid pick');
    if (g.mines.includes(c)) { u.mines = null; return { boom: true, cell: c, mines: g.mines }; }
    g.open.push(c);
    if (g.open.length === 25 - g.mines.length) return cashOut(u);
    return { boom: false };
  },
  'POST /api/game/mines/cashout': ({ u }) => {
    need(u);
    if (!u.mines || !u.mines.open.length) fail('Open at least one tile first');
    return cashOut(u);
  },
  'GET /api/admin/users': ({ u }) => {
    needAdmin(u);
    return { users: Object.values(db.users).map((x) => ({ name: x.name, coins: x.coins, admin: x.admin, banned: x.banned })) };
  },
  'POST /api/admin/user': ({ u, body }) => {
    needAdmin(u);
    const t = getUser(body.username);
    if (body.action === 'create') {
      if (t || !/^[A-Za-z0-9_]{3,16}$/.test(body.username || '')) fail('Name is taken or invalid');
      checkNewPassword(body.value);
      createUser(body.username, body.value, { admin: true });
      return;
    }
    if (!t) fail('No such user');
    const k = t.name.toLowerCase();
    const self = t === u;
    if (body.action === 'coins') {
      const n = Number(body.value);
      if (!Number.isInteger(n) || n < 0 || n > 1e9) fail('Coins must be a whole number');
      t.coins = n;
    } else if (body.action === 'password') {
      checkNewPassword(body.value);
      t.pass = hash(body.value);
      endSessions(k);
    } else if (self) fail('You cannot do that to your own account');
    else if (body.action === 'ban') { t.banned = !t.banned; endSessions(k); }
    else if (body.action === 'admin') t.admin = !t.admin;
    else if (body.action === 'delete') { endSessions(k); delete db.match?.bets[k]; delete db.users[k]; }
    else fail('Unknown action');
  },
  'POST /api/admin/match': ({ u, body }) => {
    needAdmin(u);
    const a = body.action;
    if (a === 'mode') { refundMatch('refunded: mode changed'); db.manual = !db.manual; return; }
    if (a === 'announce') { db.announcement = String(body.text || '').slice(0, 200); return; }
    if (a === 'clearchat') { db.chat = []; return; }
    if (a === 'rain') { for (const x of Object.values(db.users)) if (!x.banned) x.coins += 25; return; }
    if (a === 'cancel') return refundMatch('refunded by admin');
    if (a === 'red' || a === 'blue') {
      if (db.match?.status !== 'locked') fail('Lock the match before picking a winner');
      return settleMatch(a);
    }
    if (a === 'lock') return lockMatch(null);
    if (a === 'open') {
      if (!db.manual) fail('Switch to manual mode first');
      const red = String(body.red || '').trim().slice(0, 60);
      const blue = String(body.blue || '').trim().slice(0, 60);
      if (!red || !blue) fail('Enter both fighter names');
      return openMatch(red, blue);
    }
    fail('Unknown action');
  },
};
function need(u) { if (!u) fail('Log in first', 401); }
function needAdmin(u) { need(u); if (!u.admin) fail('Admins only', 403); }
function cashOut(u) {
  const g = u.mines;
  const win = Math.floor(g.bet * minesMultiplier(g.mines.length, g.open.length));
  u.coins += win;
  u.mines = null;
  return { boom: false, done: true, win, mines: g.mines };
}

const FILES = { '/': ['index.html', 'text/html'], '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'], '/games.js': ['games.js', 'text/javascript'],
  '/extras.js': ['extras.js', 'text/javascript'], '/extras.css': ['extras.css', 'text/css'], '/juice.js': ['juice.js', 'text/javascript'] };

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  const file = Object.hasOwn(FILES, url) && FILES[url];
  if (req.method === 'GET' && file) {
    res.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(fs.readFileSync(path.join(__dirname, 'public', file[0])));
  }
  const key = `${req.method} ${url}`;
  const route = Object.hasOwn(routes, key) && routes[key];
  const send = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  if (!route) return send(404, { error: 'Not found' });
  // Requiring JSON blocks cross-site form posts.
  if (req.method === 'POST' && !String(req.headers['content-type']).startsWith('application/json'))
    return send(415, { error: 'JSON only' });
  let raw = '';
  req.on('data', (d) => { raw += d; if (raw.length > 4096) req.destroy(); });
  req.on('end', () => {
    try {
      const body = raw ? JSON.parse(raw) : {};
      // Last X-Forwarded-For entry is the one added by the hosting proxy.
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop().trim();
      const out = route({ req, res, body: body || {}, ip, ...session(req) });
      if (req.method === 'POST') save();
      send(200, out || { ok: true });
    } catch (e) {
      if (e instanceof Fail) return send(e.code, { error: e.message });
      if (e instanceof SyntaxError) return send(400, { error: 'Bad request' });
      console.error(e);
      send(500, { error: 'Server error' });
    }
  });
});

if (require.main === module) {
  refundMatch('refunded: server restarted');
  server.listen(PORT, () => console.log(`SKeLaR Arena running on http://localhost:${PORT}`));
  if (process.env.NO_CHAT !== '1') connectChat();
}
module.exports = { server, parseBot, onBot };
