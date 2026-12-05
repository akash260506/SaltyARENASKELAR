'use strict';
const store = {
  get: (k) => { try { return Number(localStorage.getItem(k)) || 0; } catch { return 0; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};
let current = 'plinko';
$$('[data-game]').forEach((b) => b.onclick = () => {
  current = b.dataset.game;
  $$('[data-game]').forEach((x) => x.classList.toggle('on', x === b));
  $$('.game').forEach((g) => { g.hidden = g.id !== current; });
});

// ---------- Plinko: the server picks the path, the canvas replays it ----------
const MULTS = [10, 4, 2, 1.4, 1.1, 1, 0.4, 1, 1.1, 1.4, 2, 4, 10];
const pc = $('plinkoCanvas').getContext('2d');
const GAP = 40, TOP = 50;
const balls = [];
const pegY = (row) => TOP + row * 32;
function drawPlinko(now) {
  pc.clearRect(0, 0, 520, 500);
  pc.fillStyle = '#9e93c4';
  for (let r = 0; r < 12; r++)
    for (let i = 0; i <= r + 1; i++) { pc.beginPath(); pc.arc(260 + (i - (r + 1) / 2) * GAP, pegY(r), 3.5, 0, 7); pc.fill(); }
  pc.font = '700 13px "Chakra Petch", sans-serif';
  pc.textAlign = 'center';
  MULTS.forEach((m, i) => {
    const x = 260 + (i - 6) * GAP;
    pc.fillStyle = m >= 4 ? '#ff3d6e' : m > 1 ? '#ffd23f' : '#27d3ff';
    pc.fillRect(x - 18, 445, 36, 30);
    pc.fillStyle = '#0b0718';
    pc.fillText(m + 'x', x, 465);
  });
  for (const b of [...balls]) {
    const t = (now - b.start) / 170;
    const step = Math.min(Math.floor(t), 12);
    const f = Math.min(t - step, 1);
    const xAt = (n) => 260 + (b.dirs.slice(0, n).reduce((a, d) => a + d, 0) - n / 2) * GAP;
    const done = t >= 12.6;
    const x = step < 12 ? xAt(step) + (xAt(step + 1) - xAt(step)) * f : xAt(12);
    const y = step < 12 ? pegY(step) - 12 + 32 * f * f : Math.min(pegY(12) - 12 + (t - 12) * 60, 440);
    pc.fillStyle = '#fff4b8';
    pc.shadowColor = '#ffd23f';
    pc.shadowBlur = 18;
    pc.beginPath(); pc.arc(x, y, 8, 0, 7); pc.fill();
    pc.shadowBlur = 0;
    if (done) { balls.splice(balls.indexOf(b), 1); b.done(); }
  }
  requestAnimationFrame(drawPlinko);
}
requestAnimationFrame(drawPlinko);
let falling = 0;
$('drop').onclick = async () => {
  if (needLogin()) return;
  const bet = Number($('plinkoBet').value);
  holdWallet = true;
  falling++;
  const land = (msg) => { if (msg) $('plinkoNote').textContent = msg; if (--falling === 0) { holdWallet = false; refresh(); } };
  try {
    const r = await api('/api/game/plinko', { bet });
    balls.push({ dirs: r.dirs, start: performance.now(), done: () => land(`${r.multiplier}x: you got ${r.win} coins`) });
  } catch (e) { toast(e.message); land(); }
};

// ---------- Mines ----------
const mineCells = Array.from({ length: 25 }, (_, i) => {
  const b = el('button', '', 'cell');
  b.setAttribute('aria-label', 'Tile ' + (i + 1));
  b.onclick = () => act(async () => finishMines(await api('/api/game/mines/pick', { cell: i })));
  $('mineGrid').append(b);
  return b;
});
let revealed = null; // last round's mine layout, shown until the next round
function finishMines(r) {
  if (r.boom || r.done) {
    revealed = { mines: r.mines };
    $('minesNote').textContent = r.boom ? 'Boom! You hit a mine.' : `Cashed out ${r.win} coins`;
  }
}
function renderMines() {
  const g = state.user?.mines;
  mineCells.forEach((b, i) => {
    const open = g?.open.includes(i);
    const bomb = !g && revealed?.mines.includes(i);
    b.textContent = open ? '◆' : bomb ? '✹' : '';
    b.className = 'cell' + (open ? ' gem' : bomb ? ' bomb' : '');
    b.disabled = !g || open;
  });
  $('minesStart').disabled = !!g;
  $('minesCash').disabled = !g?.open.length;
  if (g) $('minesNote').textContent = `${g.count} mines · ${g.multiplier}x · cash out = ${Math.floor(g.bet * g.multiplier)}`;
}
document.addEventListener('state', renderMines);
$('minesStart').onclick = () => {
  if (needLogin()) return;
  act(async () => {
    await api('/api/game/mines/start', { bet: Number($('minesBet').value), mines: Number($('minesCount').value) });
    revealed = null;
  });
};
$('minesCash').onclick = () => act(async () => finishMines(await api('/api/game/mines/cashout', {})));

// ---------- Coin flip ----------
$$('[data-flip]').forEach((b) => b.onclick = async () => {
  if (needLogin()) return;
  $$('[data-flip]').forEach((x) => { x.disabled = true; });
  holdWallet = true;
  try {
    const r = await api('/api/game/flip', { bet: Number($('flipBet').value), pick: b.dataset.flip });
    const coin = $('bigcoin');
    coin.classList.remove('spin'); void coin.offsetWidth; coin.classList.add('spin');
    coin.textContent = '';
    await new Promise((ok) => setTimeout(ok, 900));
    coin.textContent = r.result.toUpperCase();
    $('flipNote').textContent = r.win ? `${r.result}! You got ${r.win} coins` : `${r.result}. No luck this time.`;
  } catch (e) { toast(e.message); }
  holdWallet = false;
  $$('[data-flip]').forEach((x) => { x.disabled = false; });
  refresh();
});

// ---------- keyboard and swipe input ----------
const KEYS = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
function direction(d) { if (current === 'snake') turn(d); else if (current === 'g2048') slide(d); }
addEventListener('keydown', (e) => {
  const d = KEYS[e.key.toLowerCase()];
  if (!d || e.target.tagName === 'INPUT' || location.hash !== '#games' || !['snake', 'g2048'].includes(current)) return;
  e.preventDefault();
  direction(d);
});
for (const id of ['snakeCanvas', 'tiles']) {
  let from;
  $(id).addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY]; });
  $(id).addEventListener('pointerup', (e) => {
    if (!from) return;
    const dx = e.clientX - from[0], dy = e.clientY - from[1];
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 20) direction(Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)]);
  });
}

// ---------- Snake ----------
const sc = $('snakeCanvas').getContext('2d');
let snake = [[10, 10]], dir = [1, 0], next = [1, 0], food = [15, 10], timer;
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
function drawSnake() {
  sc.clearRect(0, 0, 400, 400);
  sc.fillStyle = '#ff3d6e';
  sc.fillRect(food[0] * 20 + 3, food[1] * 20 + 3, 14, 14);
  snake.forEach((p, i) => { sc.fillStyle = i ? '#27d3ff' : '#ffd23f'; sc.fillRect(p[0] * 20 + 1, p[1] * 20 + 1, 18, 18); });
}
function turn(d) { if (d[0] !== -dir[0] || d[1] !== -dir[1]) next = d; }
function tick() {
  if ($('snake').hidden || location.hash !== '#games') return; // pause when not visible
  dir = next;
  const head = [snake[0][0] + dir[0], snake[0][1] + dir[1]];
  const eats = same(head, food);
  const body = eats ? snake : snake.slice(0, -1);
  if (head.some((v) => v < 0 || v > 19) || body.some((p) => same(p, head))) {
    clearInterval(timer);
    $('snakeNote').textContent = `Game over: ${snake.length - 1} · best ${store.get('snakeBest')}`;
    return;
  }
  snake = [head, ...body];
  if (eats) {
    do food = [Math.floor(Math.random() * 20), Math.floor(Math.random() * 20)];
    while (snake.some((p) => same(p, food)) && snake.length < 400);
    store.set('snakeBest', Math.max(store.get('snakeBest'), snake.length - 1));
  }
  $('snakeNote').textContent = `Score ${snake.length - 1} · best ${store.get('snakeBest')}`;
  drawSnake();
}
$('snakeStart').onclick = (e) => {
  e.target.blur();
  clearInterval(timer);
  snake = [[10, 10]]; dir = next = [1, 0]; food = [15, 10];
  drawSnake();
  timer = setInterval(tick, 110);
};
drawSnake();

// ---------- 2048 ----------
let board, score;
const COLORS = { 2: '#33266b', 4: '#443292', 8: '#7b2cff', 16: '#b02ce0', 32: '#e02ca6', 64: '#ff3d6e', 128: '#ff7a3d', 256: '#ffa43d', 512: '#ffd23f', 1024: '#7be04a', 2048: '#27d3ff' };
function spawn() {
  const empty = board.flatMap((v, i) => (v ? [] : [i]));
  if (empty.length) board[empty[Math.floor(Math.random() * empty.length)]] = Math.random() < 0.9 ? 2 : 4;
}
function moveBoard(b, [dx, dy]) {
  const out = [...b];
  let gained = 0;
  for (let line = 0; line < 4; line++) {
    const idx = [0, 1, 2, 3].map((i) => {
      const k = dx > 0 || dy > 0 ? 3 - i : i;
      return dx ? line * 4 + k : k * 4 + line;
    });
    const vals = idx.map((i) => b[i]).filter(Boolean);
    const merged = [];
    for (let i = 0; i < vals.length; i++) {
      if (vals[i] === vals[i + 1]) { merged.push(vals[i] * 2); gained += vals[i] * 2; i++; }
      else merged.push(vals[i]);
    }
    idx.forEach((cell, i) => { out[cell] = merged[i] || 0; });
  }
  return { out, gained, changed: out.some((v, i) => v !== b[i]) };
}
function drawTiles() {
  $('tiles').replaceChildren(...board.map((v) => {
    const d = el('div', v || '', 'cell');
    if (v) d.style.background = COLORS[v] || '#fff';
    if (v >= 128) d.style.color = '#0b0718';
    return d;
  }));
  const over = [[1, 0], [-1, 0], [0, 1], [0, -1]].every((d) => !moveBoard(board, d).changed);
  store.set('tilesBest', Math.max(store.get('tilesBest'), score));
  $('tilesNote').textContent = `${over ? 'Game over · ' : ''}Score ${score} · best ${store.get('tilesBest')}`;
}
function slide(d) {
  const r = moveBoard(board, d);
  if (!r.changed) return;
  board = r.out;
  score += r.gained;
  spawn();
  drawTiles();
}
$('newTiles').onclick = (e) => { e.target.blur(); board = Array(16).fill(0); score = 0; spawn(); spawn(); drawTiles(); };
$('newTiles').onclick({ target: $('newTiles') });

// ---------- Memory ----------
function newMemory() {
  const deck = [...'★♥♦♣♠☀☾⚡'.repeat(1)].flatMap((s) => [s, s]);
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  let open = [], moves = 0, found = 0, busy = false;
  $('cardsNote').textContent = 'Moves 0';
  $('cards').replaceChildren(...deck.map((symbol, i) => {
    const b = el('button', '', 'cell');
    b.setAttribute('aria-label', 'Card ' + (i + 1));
    b.onclick = () => {
      if (busy || b.textContent) return;
      b.textContent = symbol + '︎';
      b.classList.add('face');
      open.push(b);
      if (open.length < 2) return;
      moves++;
      const [x, y] = open;
      open = [];
      if (x.textContent === y.textContent) { x.className = y.className = 'cell gem'; found++; }
      else { busy = true; setTimeout(() => { x.textContent = y.textContent = ''; x.className = y.className = 'cell'; busy = false; }, 700); }
      $('cardsNote').textContent = found === 8 ? `Solved in ${moves} moves!` : `Moves ${moves}`;
    };
    return b;
  }));
}
$('newCards').onclick = newMemory;
newMemory();
