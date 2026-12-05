'use strict';
const $ = (id) => document.getElementById(id);
const $$ = (sel) => [...document.querySelectorAll(sel)];
let state = { user: null, match: null };
let holdWallet = false; // keeps the coin counter from spoiling a game animation

function toast(msg) {
  $('toast').textContent = msg;
  $('toast').classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $('toast').classList.remove('show'), 2600);
}
async function api(path, body) {
  const res = await fetch(path, body === undefined ? undefined
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
// Runs an action, shows any error, then refreshes.
async function act(fn) {
  try { await fn(); } catch (e) { toast(e.message); }
  await refresh();
}
function needLogin() {
  if (state.user) return false;
  $('authBox').showModal();
  return true;
}
// All user-supplied text goes through textContent, never innerHTML.
function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}

function render() {
  const { user: u, match: m } = state;
  $('wallet').hidden = !u;
  $('loginBtn').hidden = !!u;
  $('logoutBtn').hidden = !u;
  $('adminLink').hidden = !u?.admin;
  if (u && !holdWallet) { $('coins').textContent = u.coins.toLocaleString(); $('who').textContent = u.name; }
  $('announce').hidden = !state.announcement;
  $('announce').textContent = state.announcement;

  const canSpin = u && !u.spun;
  const broke = u && u.spun && u.coins < 10 && !u.mines && !m?.mine;
  $('bonus').hidden = !(canSpin || broke);
  $('bonusTitle').textContent = canSpin ? 'Lucky spin ready' : 'Out of coins?';
  $('bonusText').textContent = canSpin ? 'One spin. Your stack goes from 100 to somewhere up to 400.' : 'Free refill to 100, once an hour.';
  $('bonusBtn').textContent = canSpin ? 'Spin' : 'Refill';

  $('phase').textContent = m ? (m.status === 'open' ? 'BETS OPEN' : 'FIGHT IN PROGRESS') : 'WAITING';
  $('phase').className = 'pill ' + (m?.status || '');
  $('feed').textContent = { live: 'Auto feed connected', offline: 'Auto feed offline', manual: 'Run by admin' }[state.feed] || '';
  for (const side of ['red', 'blue']) {
    $(side + 'Name').textContent = m ? m[side] : '?';
    $(side + 'Total').textContent = m ? `${m.totals[side].toLocaleString()} coins` + (m.odds ? ` · pays ${m.odds[side]}x` : '') : '';
  }
  $$('[data-side]').forEach((b) => { b.disabled = !m || m.status !== 'open' || !!m.mine; });
  $('betNote').textContent = m?.mine ? `Your bet: ${m.mine.amount} on ${m.mine.side.toUpperCase()}`
    : !m ? 'Betting opens with the next fight.' : m.status === 'open' ? 'Place your bet before it locks.' : 'Bets are locked.';

  $('history').replaceChildren(...(state.history.length ? state.history : [null]).map((h) => {
    if (!h) return el('li', 'No fights settled yet.');
    const li = el('li');
    if (h.winner) li.append(el('b', h[h.winner], h.winner), ` beat ${h[h.winner === 'red' ? 'blue' : 'red']} (${h.odds}x)`);
    else li.append(`${h.red} vs ${h.blue}: ${h.note}`);
    return li;
  }));
  $('ranks').replaceChildren(...state.leaders.map((p, i) => {
    const tr = el('tr');
    tr.append(el('td', i + 1), el('td', p.name), el('td', p.coins.toLocaleString()), el('td', p.wins));
    return tr;
  }));
  $('modeText').textContent = 'Current mode: ' + (state.feed === 'manual' ? 'MANUAL' : 'AUTO');
}

let lastBet = null;
async function refresh() {
  try {
    const next = await api('/api/state');
    // Tell the player how their last bet ended.
    if (lastBet && next.match?.id !== lastBet.id && next.user) {
      const h = next.history[0];
      if (h) toast(!h.winner ? 'Bet refunded' : h.winner === lastBet.side ? 'Your fighter won!' : 'Your fighter lost');
    }
    lastBet = next.match?.mine ? { id: next.match.id, side: next.match.mine.side } : null;
    state = next;
    render();
    document.dispatchEvent(new Event('state'));
  } catch { $('feed').textContent = 'Server unreachable'; }
}

async function loadUsers() {
  const { users } = await api('/api/admin/users');
  $('users').replaceChildren(...users.map((p) => {
    const tr = el('tr');
    const cell = el('td');
    const send = (action, value) => act(async () => { await api('/api/admin/user', { username: p.name, action, value }); await loadUsers(); });
    const add = (label, fn) => { const b = el('button', label); b.onclick = fn; cell.append(b); };
    add('Set coins', () => { const v = prompt(`Coins for ${p.name}`, p.coins); if (v !== null) send('coins', Number(v)); });
    add('Reset password', () => { const v = prompt(`New password for ${p.name}`); if (v) send('password', v); });
    add(p.banned ? 'Unban' : 'Ban', () => send('ban'));
    add(p.admin ? 'Remove admin' : 'Make admin', () => send('admin'));
    add('Delete', () => { if (confirm(`Delete ${p.name}?`)) send('delete'); });
    tr.append(el('td', p.name + (p.admin ? ' (admin)' : '') + (p.banned ? ' (banned)' : '')), el('td', p.coins), cell);
    return tr;
  }));
}

function route() {
  let page = location.hash.slice(1) || 'arena';
  if (!document.querySelector(`[data-page="${page}"]`) || (page === 'admin' && !state.user?.admin)) page = 'arena';
  $$('[data-page]').forEach((s) => { s.hidden = s.dataset.page !== page; });
  $$('nav a').forEach((a) => a.classList.toggle('on', a.hash === '#' + page));
  if (page === 'admin') loadUsers().catch((e) => toast(e.message));
}

$('stream').src = `https://player.twitch.tv/?channel=saltybet&parent=${location.hostname}&muted=true`;
$('loginBtn').onclick = () => $('authBox').showModal();
$('logoutBtn').onclick = () => act(async () => { await api('/api/logout', {}); location.hash = 'arena'; });
$('authForm').onsubmit = async (e) => {
  const mode = e.submitter?.value || 'login';
  if (mode === 'close') return;
  e.preventDefault();
  const form = e.target;
  try {
    await api('/api/' + mode, { username: form.username.value.trim(), password: form.password.value });
    form.reset();
    $('authNote').textContent = '';
    $('authBox').close();
    await refresh();
  } catch (err) { $('authNote').textContent = err.message; }
};
$('bonusBtn').onclick = () => act(async () => {
  if (!state.user.spun) { const r = await api('/api/spin', {}); toast(`Lucky spin: you now start with ${r.total} coins`); }
  else { await api('/api/refill', {}); toast('Refilled to 100'); }
});
$$('[data-chip]').forEach((b) => b.onclick = () => {
  const c = state.user?.coins || 0;
  const v = b.dataset.chip;
  $('betAmount').value = v === 'all' ? c : v === 'half' ? Math.floor(c / 2) : v;
});
$$('[data-side]').forEach((b) => b.onclick = () => {
  if (needLogin()) return;
  act(async () => {
    await api('/api/bet', { matchId: state.match.id, side: b.dataset.side, amount: Number($('betAmount').value) });
    toast('Bet placed');
  });
});
$$('[data-match]').forEach((b) => b.onclick = () => act(async () => {
  await api('/api/admin/match', { action: b.dataset.match, red: $('mRed').value, blue: $('mBlue').value, text: $('mText').value });
  toast('Done');
}));
$('addAdmin').onclick = () => act(async () => {
  await api('/api/admin/user', { action: 'create', username: $('newAdmin').value.trim(), value: $('newAdminPass').value });
  $('newAdmin').value = $('newAdminPass').value = '';
  toast('Admin created');
  await loadUsers();
});
window.addEventListener('hashchange', route);
refresh().then(route);
setInterval(refresh, 2000);
