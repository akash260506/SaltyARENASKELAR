'use strict';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- 3D space: cubes fly toward you and follow the pointer ----------
const sp = $('space'), g = sp.getContext('2d');
let mx = 0, my = 0, W, H;
const size = () => { W = sp.width = innerWidth; H = sp.height = innerHeight; };
addEventListener('resize', size); size();
const cubes = Array.from({ length: 36 }, (_, i) => ({ x: (Math.random() - 0.5) * 2400, y: (Math.random() - 0.5) * 1600,
  z: Math.random() * 1500 + 100, a: Math.random() * 6, c: ['#ff3d6e', '#27d3ff', '#ffd23f'][i % 3] }));
const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]);
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
function drawSpace() {
  g.clearRect(0, 0, W, H);
  for (const q of cubes) {
    if (!calm) { q.z -= 1.2; q.a += 0.006; if (q.z < 100) q.z = 1600; }
    const pts = CORNERS.map(([x, y, z]) => {
      const rx = x * Math.cos(q.a) - z * Math.sin(q.a), rz = x * Math.sin(q.a) + z * Math.cos(q.a);
      const d = 500 / (q.z + rz * 25);
      return [W / 2 + (q.x + rx * 25 - mx * 200) * d, H / 2 + (q.y + y * 25 - my * 200) * d];
    });
    g.strokeStyle = q.c;
    g.globalAlpha = Math.max(0, 0.5 * (1 - q.z / 1600));
    g.beginPath();
    for (const [a, b] of EDGES) { g.moveTo(...pts[a]); g.lineTo(...pts[b]); }
    g.stroke();
  }
  if (!calm) requestAnimationFrame(drawSpace);
}
drawSpace();

// ---------- 3D tilt on panels ----------
addEventListener('pointermove', (e) => { mx = e.clientX / W - 0.5; my = e.clientY / H - 0.5; });
if (!calm && matchMedia('(pointer: fine)').matches) {
  $$('.panel,.controls,.bonus,.fighter,#plinkoCanvas,.stats,#mineGrid').forEach((n) => {
    n.classList.add('tilt');
    const max = n.matches('.fighter') ? 14 : 4;
    n.addEventListener('pointermove', (e) => {
      const r = n.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      n.style.transform = `perspective(900px) rotateX(${-y * max}deg) rotateY(${x * max}deg)`;
    });
    n.addEventListener('pointerleave', () => { n.style.transform = ''; });
  });
}

// ---------- chat, profile, badges ----------
let chatSeen = '';
function renderExtras() {
  const key = JSON.stringify(state.chat);
  if (key !== chatSeen) {
    chatSeen = key;
    $('chat').replaceChildren(...state.chat.map((m) => {
      const li = el('li', undefined, m.admin ? 'boss' : '');
      li.append(el('b', m.name), m.text);
      return li;
    }));
    $('chat').scrollTop = $('chat').scrollHeight;
  }
  const u = state.user;
  const fights = u ? u.wins + u.losses : 0;
  const rank = !u ? 'Guest' : u.coins >= 5000 ? 'Legend' : u.coins >= 1000 ? 'Champion' : u.coins >= 400 ? 'Fighter' : 'Rookie';
  $('stats').replaceChildren(...[['Rank', rank], ['Coins', u?.coins ?? 0], ['Fights won', u?.wins ?? 0],
    ['Win rate', fights ? Math.round(100 * u.wins / fights) + '%' : '-']].map(([k, v]) => {
    const d = el('div', k); d.append(el('b', v)); return d;
  }));
  $('badges').replaceChildren(...[['First win', u?.wins >= 1], ['10 wins', u?.wins >= 10], ['50 fights', fights >= 50],
    ['500 coins', u?.coins >= 500], ['5000 coins', u?.coins >= 5000]].map(([n, got]) => el('span', n, 'badge' + (got ? ' got' : ''))));
}
document.addEventListener('state', renderExtras);
$('chatForm').onsubmit = (e) => {
  e.preventDefault();
  if (needLogin()) return;
  act(async () => { await api('/api/chat', { text: $('chatText').value }); $('chatText').value = ''; });
};
$('daily').onclick = () => { if (!needLogin()) act(async () => { await api('/api/daily', {}); toast('+50 coins'); }); };
$('pwForm').onsubmit = (e) => {
  e.preventDefault();
  if (needLogin()) return;
  act(async () => { await api('/api/password', { old: $('pwOld').value, password: $('pwNew').value }); e.target.reset(); toast('Password changed'); });
};

// ---------- 3D dice and wheel ----------
async function playRound(button, ms, run) {
  if (needLogin()) return;
  button.disabled = true;
  holdWallet = true;
  try {
    const show = await run();
    await new Promise((ok) => setTimeout(ok, ms));
    show();
  } catch (e) { toast(e.message); }
  holdWallet = false;
  button.disabled = false;
  refresh();
}
let turns = 0;
$('diceTarget').oninput = (e) => {
  $('diceT').textContent = e.target.value;
  $('diceNote').textContent = `Pays ${(97 / e.target.value).toFixed(2)}x`;
};
$('roll').onclick = (e) => playRound(e.target, 1000, async () => {
  const r = await api('/api/game/dice', { bet: Number($('diceBet').value), target: Number($('diceTarget').value) });
  $$('#cube i').forEach((f) => { f.textContent = '?'; });
  turns++;
  $('cube').style.transform = `rotateX(${turns * 720 - 25}deg) rotateY(${turns * 720 + 35}deg)`;
  return () => {
    $$('#cube i').forEach((f) => { f.textContent = r.roll; });
    $('diceNote').textContent = r.win ? `Rolled ${r.roll}: you got ${r.win}` : `Rolled ${r.roll}: no luck`;
  };
});
const WHEEL = [0, 0.5, 1.5, 0, 2, 0.5, 1.2, 0, 3, 1];
$('disc').style.background = `conic-gradient(${WHEEL.map((m, i) =>
  `${m >= 2 ? '#ff3d6e' : m > 1 ? '#ffd23f' : m ? '#27d3ff' : '#8d84ad'} ${i * 36}deg ${(i + 1) * 36}deg`).join(',')})`;
WHEEL.forEach((m, i) => { const s = el('span', m + 'x'); s.style.transform = `rotate(${i * 36 + 18}deg)`; $('disc').append(s); });
let spins = 0;
$('spinWheel').onclick = (e) => playRound(e.target, 3100, async () => {
  const r = await api('/api/game/wheel', { bet: Number($('wheelBet').value) });
  spins++;
  $('disc').style.transform = `rotate(${spins * 1800 - (r.slot * 36 + 18)}deg)`;
  return () => { $('wheelNote').textContent = `${r.multiplier}x: you got ${r.win}`; };
});
