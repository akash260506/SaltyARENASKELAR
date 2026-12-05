'use strict';
const pref = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};

// ---------- themes ----------
const SKINS = ['neon', 'toxic', 'ice'];
let skin = Math.max(0, SKINS.indexOf(pref.get('skin')));
document.documentElement.dataset.skin = SKINS[skin];
$('themeBtn').onclick = () => {
  skin = (skin + 1) % SKINS.length;
  document.documentElement.dataset.skin = SKINS[skin];
  pref.set('skin', SKINS[skin]);
};

// ---------- synth sound effects (no audio files) ----------
let muted = pref.get('muted') === '1', audio;
const label = () => { $('soundBtn').textContent = muted ? 'Sound off' : 'Sound on'; };
label();
$('soundBtn').onclick = () => { muted = !muted; pref.set('muted', muted ? '1' : '0'); label(); };
function beep(notes, type = 'square') {
  if (muted || !audio) return;
  notes.forEach((f, i) => {
    const o = audio.createOscillator(), v = audio.createGain(), t = audio.currentTime + i * 0.07;
    o.type = type;
    o.frequency.value = f;
    v.gain.setValueAtTime(0.05, t);
    v.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(v).connect(audio.destination);
    o.start(t);
    o.stop(t + 0.13);
  });
}
addEventListener('pointerdown', (e) => {
  audio ||= new AudioContext(); // browsers only allow sound after a tap
  if (e.target.closest('button')) beep([320]);
});

// ---------- confetti and banners ----------
const fx = el('canvas');
fx.id = 'fx';
document.body.append(fx);
const fg = fx.getContext('2d');
let bits = [], running = false;
function confetti(n) {
  if (calm) return;
  fx.width = innerWidth;
  fx.height = innerHeight;
  for (let i = 0; i < n; i++) bits.push({ x: innerWidth / 2, y: innerHeight * 0.45, vx: (Math.random() - 0.5) * 22,
    vy: -Math.random() * 17 - 3, a: Math.random() * 6, c: ['#ff3d6e', '#27d3ff', '#ffd23f', '#7bff6b'][i % 4] });
  if (!running) { running = true; requestAnimationFrame(rain); }
}
function rain() {
  fg.clearRect(0, 0, fx.width, fx.height);
  bits = bits.filter((b) => b.y < fx.height + 20);
  for (const b of bits) {
    b.x += b.vx; b.y += b.vy; b.vy += 0.45; b.vx *= 0.98; b.a += 0.2;
    fg.fillStyle = b.c;
    fg.fillRect(b.x, b.y, 9, 14 * Math.abs(Math.cos(b.a)) + 2); // flipping paper look
  }
  running = bits.length > 0;
  if (running) requestAnimationFrame(rain);
}
function banner(text) {
  const d = el('div', text, 'banner');
  document.body.append(d);
  setTimeout(() => d.remove(), 1800);
}

// ---------- react to wins and new fights ----------
let balance = null, player = null, matchId = null;
new MutationObserver(() => {
  const now = Number($('coins').textContent.replace(/\D/g, ''));
  const name = state.user?.name;
  if (name && name === player && now > balance) {
    const gain = now - balance;
    beep([523, 659, 784, 1047], 'triangle');
    confetti(Math.min(40 + gain, 220));
    banner(gain >= 100 ? `HUGE +${gain}` : `+${gain}`);
  }
  balance = now;
  player = name;
}).observe($('coins'), { childList: true });
document.addEventListener('state', () => {
  const id = state.match?.id;
  if (id && id !== matchId) {
    const v = document.querySelector('.versus');
    v.classList.remove('clash'); void v.offsetWidth; v.classList.add('clash');
    beep([196, 196, 392], 'sawtooth');
  }
  matchId = id;
});
