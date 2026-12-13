const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const el = id => document.getElementById(id);

const foodBar = el('foodBar');
const foodPct = el('foodPct');
const balBox = el('balBox');
const balPin = el('balPin');
const balTxt = el('balTxt');

const LEVELS = [
  { num: 1, name: 'Bukit Santai', dist: 180, amp: 52, freq: 0.0040, torque: 1.00, drain: 0.048, hoopMove: 0 },
  { num: 2, name: 'Tanjakan Es', dist: 280, amp: 72, freq: 0.0046, torque: 1.15, drain: 0.056, hoopMove: 18 },
  { num: 3, name: 'Lembah Terjal', dist: 400, amp: 92, freq: 0.0052, torque: 1.28, drain: 0.064, hoopMove: 30 },
  { num: 4, name: 'Badai Salju', dist: 550, amp: 110, freq: 0.0058, torque: 1.40, drain: 0.072, hoopMove: 40 },
  { num: 5, name: 'Puncak Kutub', dist: 750, amp: 125, freq: 0.0064, torque: 1.52, drain: 0.080, hoopMove: 52 }
];

const GRAVITY = 0.42;
const BALL_R = 13.5;

let lvlIdx = 0;
let state = 'menu';
let prevState = 'menu';

let input = {
  gas: false,
  brake: false,
  balance: false,
  angUp: false,
  angDown: false,
  charging: false
};

let p = {};
let ball = {
  active: false,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  rot: 0,
  scored: false,
  hitRim: 0
};
let hoop = { x: 0, y: 0, baseY: 0, t: 0 };

let aimAngle = 52;
let aimPower = 0.55;
let chargeDir = 1;

let fallen = [];
let chips = [];
let confetti = [];
let foods = [];
let nextFoodX = 440;

const cfg = () => LEVELS[lvlIdx];
const finishX = () => 180 + cfg().dist * 14;

let actx = null;
let muted = false;
let bgm = null;

function initAudio() {
  if (!actx) {
    actx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (actx.state === 'suspended') {
    actx.resume();
  }
}

function tone(freq, type, dur, vol, slide = null, delay = 0) {
  if (muted || !actx) return;
  const t = actx.currentTime + delay;
  const osc = actx.createOscillator();
  const gain = actx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
  }

  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(vol, t + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  osc.connect(gain);
  gain.connect(actx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function sfxSlip() {
  tone(320, 'sine', 0.42, 0.13, 840, 0);
  tone(720, 'triangle', 0.42, 0.11, 170, 0.28);
  [330, 311, 293].forEach((f, i) => {
    tone(f, 'triangle', 0.24, 0.10, f - 18, 0.65 + i * 0.23);
  });
}

function sfxMockFail() {
  const notes = [311.1, 293.7, 277.2, 261.6];
  notes.forEach((f, i) => {
    const dur = i === 3 ? 0.65 : 0.22;
    const slide = i === 3 ? 195 : f - 8;
    tone(f, 'sawtooth', dur, 0.13, slide, i * 0.23);
  });
}

function sfxWin() {
  [523.3, 659.3, 784.0, 1046.5].forEach((f, i) => {
    tone(f, 'triangle', 0.32, 0.12, null, i * 0.12);
  });
}

function startMusic() {
  if (bgm) clearInterval(bgm);
  const notes = [
    261.6, 329.6, 392.0, 329.6,
    293.7, 349.2, 440.0, 349.2,
    261.6, 329.6, 392.0, 523.3,
    392.0, 329.6, 293.7, 246.9
  ];
  let step = 0;

  bgm = setInterval(() => {
    if (!muted && (state === 'play' || state === 'aim' || state === 'shooting')) {
      const f = notes[step % notes.length];
      tone(f, 'triangle', 0.2, 0.045);
      if (step % 2 === 0) {
        tone(f * 0.5, 'sine', 0.22, 0.055);
      }
      step++;
    }
  }, 215);
}

function hillY(x) {
  const c = cfg();
  const fx = finishX();
  const flatStart = Math.min(1, Math.max(0, (x - 240) / 220));
  const flatEnd = Math.min(1, Math.max(0, (fx - x) / 320));
  const wave =
    Math.sin(x * c.freq) * c.amp +
    Math.cos(x * c.freq * 2.2) * (c.amp * 0.45) +
    Math.sin(x * 0.0016) * 50;

  return 410 + wave * flatStart * flatEnd;
}

const hillSlope = x => Math.atan2(hillY(x + 12) - hillY(x - 12), 24);

function addChips(x, y, n = 4, spd = 1) {
  for (let i = 0; i < n; i++) {
    chips.push({
      x: x + (Math.random() - 0.5) * 16,
      y: y - Math.random() * 6,
      vx: (Math.random() - 0.5) * 5 * spd,
      vy: -(1.2 + Math.random() * 3) * spd,
      size: 3 + Math.random() * 3.5,
      life: 1
    });
  }
}

function showModal(id) {
  ['startModal', 'levelModal', 'winModal', 'overModal'].forEach(m => {
    el(m).classList.toggle('hidden', m !== id);
  });
}

function loadLevel(idx) {
  lvlIdx = idx;
  initAudio();
  const fx = finishX();

  p = {
    x: 180,
    y: hillY(180),
    vx: 0,
    vy: 0,
    ang: 0,
    lean: 0,
    gasHold: 0,
    brakeHold: 0,
    food: 100,
    wheelRot: 0,
    ballSpin: 0,
    squash: 1,
    ground: true
  };

  hoop = {
    x: fx + 340,
    baseY: hillY(fx + 340) - 195,
    y: hillY(fx + 340) - 195,
    t: 0
  };

  ball = {
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    rot: 0,
    scored: false,
    hitRim: 0
  };

  aimAngle = 52;
  aimPower = 0.55;
  chargeDir = 1;

  fallen = [];
  chips = [];
  confetti = [];
  foods = [];
  nextFoodX = 440;
  spawnFoods();

  el('lvlVal').textContent = cfg().num;
  el('targetDistVal').textContent = cfg().dist;
  el('distVal').textContent = 0;
  el('driveControls').classList.remove('hidden');
  el('shootBox').classList.add('hidden');
  updateAimUI();

  state = 'play';
  showModal(null);
  updateHUD();
  startMusic();
}

function openSelect() {
  if (state !== 'select') prevState = state;
  state = 'select';
  input = { gas: false, brake: false, balance: false, angUp: false, angDown: false, charging: false };

  const grid = el('levelGrid');
  grid.innerHTML = '';

  LEVELS.forEach((l, i) => {
    const btn = document.createElement('button');
    btn.className = 'lvl-item' + (i === lvlIdx ? ' active' : '');
    btn.innerHTML = `LEVEL ${l.num}<small>${l.name} (${l.dist}m)</small>`;
    btn.onclick = () => loadLevel(i);
    grid.appendChild(btn);
  });

  showModal('levelModal');
}

function spawnFoods() {
  const types = ['icecream', 'burger', 'donut'];
  const fx = finishX();

  while (nextFoodX < Math.min(p.x + 1400, fx - 120)) {
    const kind = types[Math.floor(Math.random() * types.length)];
    foods.push({
      x: nextFoodX,
      y: hillY(nextFoodX) - 34,
      kind,
      got: false
    });
    nextFoodX += 360;
  }
}

function updateAimUI() {
  el('angVal').textContent = Math.round(aimAngle) + '°';
  el('shootFill').style.width = (aimPower * 100) + '%';
}

function getLaunchVector() {
  const rad = (aimAngle * Math.PI) / 180;
  const speed = 9.5 + aimPower * 14.5;
  return {
    startX: p.x + 44,
    startY: p.y - 175,
    vx: Math.cos(rad) * speed,
    vy: -Math.sin(rad) * speed
  };
}

function enterAimMode() {
  if (state !== 'play') return;
  state = 'aim';
  input = { gas: false, brake: false, balance: false, angUp: false, angDown: false, charging: false };

  p.vx = 0;
  p.vy = 0;
  p.lean = 0;
  p.ang = 0;
  p.y = hillY(p.x);
  aimPower = 0.55;

  el('driveControls').classList.add('hidden');
  el('shootBox').classList.remove('hidden');
  updateAimUI();
  tone(440, 'triangle', 0.16, 0.1);
}

function releaseBasketball() {
  if (state !== 'aim') return;
  state = 'shooting';
  input.charging = false;
  el('shootBox').classList.add('hidden');

  const v = getLaunchVector();
  ball.active = true;
  ball.scored = false;
  ball.hitRim = 0;
  ball.x = v.startX;
  ball.y = v.startY;
  ball.vx = v.vx;
  ball.vy = v.vy;
  ball.rot = 0;

  tone(260, 'sine', 0.28, 0.14, 620, 0);
  tone(420, 'triangle', 0.22, 0.08, 780, 0.06);
}

function triggerWin() {
  if (state === 'win') return;
  state = 'win';
  sfxWin();

  const cols = ['#ef4444', '#22c55e', '#3b82f6', '#f59e0b', '#eab308'];
  for (let i = 0; i < 60; i++) {
    confetti.push({
      x: hoop.x,
      y: hoop.y - 15,
      vx: (Math.random() - 0.5) * 14,
      vy: -(4 + Math.random() * 9),
      color: cols[i % cols.length],
      size: 7,
      life: 1
    });
  }

  setTimeout(() => {
    const isLast = lvlIdx >= LEVELS.length - 1;
    el('prevWinBtn').classList.toggle('hidden', lvlIdx === 0);
    el('winTitle').textContent = isLast ? 'JUARA SIRKUS BASKET!' : `SWISH! LEVEL ${cfg().num} SELESAI!`;
    el('winMsg').textContent = isLast ? 'Beruang menaklukkan semua 5 bukit es!' : `Tembakan akurat di ${cfg().name}!`;
    el('nextBtn').textContent = isLast ? 'MAIN DARI AWAL ↻' : `LEVEL ${cfg().num + 1} ➔`;
    showModal('winModal');
  }, 1300);
}

function triggerMiss() {
  if (state === 'over') return;
  state = 'over';
  sfxMockFail();

  setTimeout(() => {
    el('overTitle').textContent = 'BOLA MELESET!';
    el('overMsg').textContent = 'Bola tidak masuk ring! Atur sudut dan kekuatan tembakanmu lagi.';
    el('finalDist').textContent = cfg().dist;
    el('finalTarget').textContent = cfg().dist;
    el('prevOverBtn').classList.toggle('hidden', lvlIdx === 0);
    showModal('overModal');
  }, 1450);
}

function triggerFall(title, msg, dir) {
  if (state !== 'play') return;
  state = 'falling';
  sfxSlip();
  el('driveControls').classList.add('hidden');

  const ang = p.ang + p.lean * 0.95;
  fallen = [
    {
      x: p.x,
      y: p.y - 95,
      vx: p.vx * 0.45 + dir * 3.8,
      vy: -4.2,
      ang,
      targetAng: dir * (Math.PI * 0.48),
      r: 34,
      onIce: false,
      type: 'fullbear'
    },
    {
      x: p.x + 42,
      y: p.y - 165,
      vx: p.vx * 0.5 + dir * 6,
      vy: -6.5,
      ang: 0,
      spin: dir * 0.2,
      r: BALL_R,
      onIce: false,
      type: 'ball'
    }
  ];

  setTimeout(() => {
    state = 'over';
    el('overTitle').textContent = title;
    el('overMsg').textContent = msg;
    el('finalDist').textContent = Math.max(0, Math.floor((p.x - 180) / 14));
    el('finalTarget').textContent = cfg().dist;
    el('prevOverBtn').classList.toggle('hidden', lvlIdx === 0);
    showModal('overModal');
  }, 2000);
}

function updateHUD() {
  const absLean = Math.abs(p.lean || 0);
  balPin.style.left = Math.max(2, Math.min(98, 50 + (p.lean || 0) * 50)) + '%';

if (input.balance) {
balTxt.textContent = 'MENYEIMBANGKAN';
balTxt.style.color = '#38bdf8';
balBox.classList.remove('danger');
} else if (absLean > 0.65) {
balTxt.textContent = 'AWAS JATUH!';
balTxt.style.color = '#ef4444';
balBox.classList.add('danger');
} else if (absLean > 0.3) {
balTxt.textContent = 'MIRING!';
balTxt.style.color = '#eab308';
balBox.classList.remove('danger');
} else {
balTxt.textContent = 'AMAN';
balTxt.style.color = '#22c55e';
balBox.classList.remove('danger');
}
el('distVal').textContent = Math.min(cfg().dist, Math.max(0, Math.floor((p.x - 180) / 14)));
foodBar.style.width = p.food + '%';
foodPct.textContent = Math.ceil(p.food) + '%';
foodBar.style.background = p.food < 25 ? '#ef4444' : '#22c55e';
}
function step() {
chips.forEach((c, i) => {
c.x += c.vx;
c.y += c.vy;
c.vy += 0.22;
c.life -= 0.03;
if (c.life <= 0) chips.splice(i, 1);
});
confetti.forEach((c, i) => {
c.x += c.vx;
c.y += c.vy;
c.vy += 0.25;
c.life -= 0.015;
if (c.life <= 0) confetti.splice(i, 1);
});
p.ballSpin = (p.ballSpin || 0) + 0.35;
if (state === 'play' || state === 'aim' || state === 'shooting') {
hoop.t += 0.035;
hoop.y = hoop.baseY + Math.sin(hoop.t) * cfg().hoopMove;
}
if (state === 'aim') {
if (input.angUp) {
aimAngle = Math.min(80, aimAngle + 1.1);
updateAimUI();
}
if (input.angDown) {
aimAngle = Math.max(20, aimAngle - 1.1);
updateAimUI();
}
if (input.charging) {
aimPower += chargeDir * 0.02;
if (aimPower >= 1) {
aimPower = 1;
chargeDir = -1;
}
if (aimPower <= 0.15) {
aimPower = 0.15;
chargeDir = 1;
}
updateAimUI();
}
return;
}
if (state === 'shooting' || state === 'win') {
if (ball.active) {
const prevY = ball.y;
ball.x += ball.vx;
ball.y += ball.vy;
ball.vy += GRAVITY;
ball.rot += 0.16;
if (
ball.x + BALL_R > hoop.x + 28 &&
ball.x - BALL_R < hoop.x + 40 &&
ball.y > hoop.y - 60 &&
ball.y < hoop.y + 18
) {
ball.x = hoop.x + 28 - BALL_R;
ball.vx = -Math.abs(ball.vx) * 0.55;
tone(180, 'triangle', 0.1, 0.08);
}
const rims = [hoop.x - 28, hoop.x + 26];
rims.forEach(rx => {
const dist = Math.hypot(ball.x - rx, ball.y - hoop.y);
if (dist < BALL_R + 2 && ball.hitRim <= 0) {
const nx = (ball.x - rx) / dist;
const ny = (ball.y - hoop.y) / dist;
const dot = ball.vx * nx + ball.vy * ny;
ball.vx = (ball.vx - 2 * dot * nx) * 0.6;
ball.vy = (ball.vy - 2 * dot * ny) * 0.6;
ball.hitRim = 6;
tone(260, 'triangle', 0.1, 0.08);
}
});
if (ball.hitRim > 0) ball.hitRim--;
if (
!ball.scored &&
prevY <= hoop.y &&
ball.y > hoop.y &&
ball.x > hoop.x - 25 &&
ball.x < hoop.x + 23
) {
ball.scored = true;
ball.vx *= 0.25;
ball.vy *= 0.5;
triggerWin();
}
const gy = hillY(ball.x) - BALL_R;
if (ball.y >= gy) {
ball.y = gy;
ball.vy = -ball.vy * 0.52;
ball.vx *= 0.72;
if (!ball.scored && state === 'shooting') {
triggerMiss();
}
}
}
return;
}
if (state === 'falling') {
fallen.forEach(b => {
if (b.type === 'fullbear') {
const slp = hillSlope(b.x);
const gy = hillY(b.x) - b.r;
if (!b.onIce) {
b.vy += 0.36;
b.x += b.vx;
b.y += b.vy;
b.ang += (b.targetAng - b.ang) * 0.08;
if (b.y >= gy) {
b.y = gy;
b.vy = 0;
b.onIce = true;
addChips(b.x, hillY(b.x), 8, 1);
}
} else {
b.vx = (b.vx + Math.sin(slp) * 0.32) * 0.985;
b.x += b.vx;
b.y = hillY(b.x) - b.r;
b.ang += (slp + b.targetAng - b.ang) * 0.15;
if (Math.random() < 0.45) {
addChips(b.x, hillY(b.x), 1, 0.8);
}
}
} else {
b.vy += 0.38;
b.x += b.vx;
b.y += b.vy;
b.ang += b.spin;
const gy = hillY(b.x) - b.r;
if (b.y >= gy) {
b.y = gy;
b.vy = -b.vy * 0.45;
b.vx *= 0.88;
}
}
});
return;
}
if (state !== 'play') return;
const c = cfg();
p.food -= 0.022;
if (input.gas && p.food > 0) {
if (p.ground) {
p.vx += 0.36;
if (Math.random() < 0.35) addChips(p.x - 14, p.y, 1, 0.6);
}
p.food -= c.drain;
p.gasHold++;
p.brakeHold = Math.max(0, p.brakeHold - 2.5);
p.lean -= (0.0068 + Math.min(p.gasHold * 0.00024, 0.018)) * c.torque;
} else {
p.gasHold = Math.max(0, p.gasHold - 1.5);
}
if (input.brake && p.food > 0) {
if (p.ground) {
p.vx -= 0.28;
if (Math.random() < 0.35) addChips(p.x + 14, p.y, 1, 0.6);
}
p.food -= c.drain * 0.7;
p.brakeHold++;
p.gasHold = Math.max(0, p.gasHold - 2.5);
p.lean += (0.0068 + Math.min(p.brakeHold * 0.00024, 0.018)) * c.torque;
} else {
p.brakeHold = Math.max(0, p.brakeHold - 1.5);
}
if (input.balance && p.food > 0) {
p.lean *= 0.84;
p.gasHold = Math.max(0, p.gasHold - 3);
p.brakeHold = Math.max(0, p.brakeHold - 3);
p.food -= 0.015;
} else if (!input.gas && !input.brake) {
p.lean *= 0.985;
}
p.vx = Math.max(-8.5, Math.min(14.5, p.vx * 0.978));
p.x = Math.max(90, p.x + p.vx);
if (p.x === 90) p.vx = 0;
p.vy += 0.44;
p.y += p.vy;
const gy = hillY(p.x);
const slp = hillSlope(p.x);
if (p.y >= gy) {
if (!p.ground && p.vy > 4) {
p.squash = 0.85;
tone(110, 'sine', 0.12, 0.07);
addChips(p.x, gy, 8, 1);
}
p.y = gy;
p.vy = 0;
p.ground = true;
p.vx -= Math.sin(slp) * 0.19;
p.ang += (slp - p.ang) * 0.2;
} else {
p.ground = false;
}
p.squash += (1 - p.squash) * 0.18;
if (p.ground) p.wheelRot += p.vx * 0.09;
updateHUD();
if (p.x >= finishX()) return enterAimMode();
if (p.lean <= -1) return triggerFall('TERGELINCIR KE BELAKANG!', 'Sepeda roda satu mendongak ke belakang!', -1);
if (p.lean >= 1) return triggerFall('TERGELINCIR KE DEPAN!', 'Sepeda roda satu terjungkal ke depan!', 1);
if (p.food <= 0) {
p.food = 0;
return triggerFall('KEHABISAN ENERGI!', 'Ambil makanan di jalan agar Beruang kuat mengayuh.', 1);
}
foods.forEach(f => {
if (f.got) return;
if (Math.hypot(f.x - p.x, f.y - (p.y - 75)) < 68) {
f.got = true;
p.food = Math.min(100, p.food + 45);
tone(520, 'triangle', 0.14, 0.09, null, 0);
tone(780, 'triangle', 0.2, 0.09, null, 0.07);
}
});
spawnFoods();
}
function drawSpinningBasketball(x, y, r, spinAngle, isSpinningOnFinger = false) {
ctx.save();
ctx.translate(x, y);
if (isSpinningOnFinger) {
ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
ctx.lineWidth = 2;
ctx.beginPath();
ctx.ellipse(0, 0, r + 6, 4, 0, 0.2, Math.PI - 0.2);
ctx.stroke();
}
ctx.fillStyle = '#f97316';
ctx.strokeStyle = '#111';
ctx.lineWidth = 2.4;
ctx.beginPath();
ctx.arc(0, 0, r, 0, Math.PI * 2);
ctx.fill();
ctx.stroke();
ctx.save();
ctx.beginPath();
ctx.arc(0, 0, r, 0, Math.PI * 2);
ctx.clip();
ctx.strokeStyle = '#111';
ctx.lineWidth = 2;
ctx.beginPath();
ctx.moveTo(-r, 0);
ctx.lineTo(r, 0);
ctx.stroke();
const offset = Math.sin(spinAngle) * r * 0.85;
ctx.beginPath();
ctx.ellipse(0, 0, Math.abs(offset), r, 0, 0, Math.PI * 2);
ctx.stroke();
ctx.restore();
ctx.restore();
}
function drawUnicycleWheel(x, y, r, rot) {
ctx.save();
ctx.translate(x, y);
ctx.rotate(rot);
ctx.strokeStyle = '#1e293b';
ctx.lineWidth = 7;
ctx.beginPath();
ctx.arc(0, 0, r, 0, Math.PI * 2);
ctx.stroke();
ctx.strokeStyle = '#cbd5e1';
ctx.lineWidth = 2.5;
ctx.beginPath();
ctx.arc(0, 0, r - 5, 0, Math.PI * 2);
ctx.stroke();
ctx.strokeStyle = '#64748b';
ctx.lineWidth = 1.5;
for (let i = 0; i < 8; i++) {
const a = (i * Math.PI) / 4;
ctx.beginPath();
ctx.moveTo(Math.cos(a) * (r - 5), Math.sin(a) * (r - 5));
ctx.lineTo(-Math.cos(a) * (r - 5), -Math.sin(a) * (r - 5));
ctx.stroke();
}
ctx.fillStyle = '#ef4444';
ctx.beginPath();
ctx.arc(0, 0, 5, 0, Math.PI * 2);
ctx.fill();
ctx.restore();
}
function drawMashaBearFace(x, y, scale = 1) {
ctx.save();
ctx.translate(x, y);
ctx.scale(scale, scale);
[[-19, -23], [17, -23]].forEach(([ex, ey]) => {
ctx.fillStyle = '#47210d';
ctx.strokeStyle = '#1f0e05';
ctx.lineWidth = 2.5;
ctx.beginPath();
ctx.arc(ex, ey, 11.5, 0, Math.PI * 2);
ctx.fill();
ctx.stroke();
ctx.fillStyle = '#8c4b27';
ctx.beginPath();
ctx.arc(ex, ey + 1, 6.5, 0, Math.PI * 2);
ctx.fill();
});
ctx.fillStyle = '#5c2c12';
ctx.strokeStyle = '#1f0e05';
ctx.lineWidth = 2.8;
ctx.beginPath();
ctx.moveTo(-18, -20);
ctx.quadraticCurveTo(0, -33, 18, -20);
ctx.quadraticCurveTo(28, -6, 31, 6);
ctx.lineTo(25, 9);
ctx.quadraticCurveTo(28, 17, 18, 22);
ctx.quadraticCurveTo(0, 27, -18, 22);
ctx.quadraticCurveTo(-28, 17, -25, 9);
ctx.lineTo(-31, 6);
ctx.quadraticCurveTo(-28, -6, -18, -20);
ctx.closePath();
ctx.fill();
ctx.stroke();
ctx.fillStyle = '#f3cf8e';
ctx.strokeStyle = '#8c5828';
ctx.lineWidth = 1.6;
ctx.beginPath();
ctx.moveTo(-13, -15);
ctx.quadraticCurveTo(0, -21, 14, -15);
ctx.quadraticCurveTo(18, -6, 16, 1);
ctx.quadraticCurveTo(25, 8, 21, 18);
ctx.quadraticCurveTo(6, 25, -12, 18);
ctx.quadraticCurveTo(-18, 9, -11, 1);
ctx.quadraticCurveTo(-15, -7, -13, -15);
ctx.closePath();
ctx.fill();
ctx.stroke();
ctx.fillStyle = '#591c1c';
ctx.beginPath();
ctx.moveTo(-6, 12);
ctx.quadraticCurveTo(6, 14, 15, 11);
ctx.quadraticCurveTo(12, 20, 4, 20);
ctx.quadraticCurveTo(-4, 20, -6, 12);
ctx.closePath();
ctx.fill();
ctx.fillStyle = '#fff';
ctx.beginPath();
ctx.moveTo(-4, 12.5);
ctx.quadraticCurveTo(5, 14, 13, 11.5);
ctx.lineTo(11, 15);
ctx.quadraticCurveTo(4, 16.5, -2, 15);
ctx.closePath();
ctx.fill();
ctx.strokeStyle = '#3b1d0e';
ctx.lineWidth = 2;
ctx.beginPath();
ctx.moveTo(-7, 11.5);
ctx.quadraticCurveTo(5, 14.5, 16, 10.5);
ctx.stroke();
ctx.fillStyle = '#111';
ctx.beginPath();
ctx.ellipse(6, 2.5, 9.5, 6.2, -0.05, 0, Math.PI * 2);
ctx.fill();
ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
ctx.beginPath();
ctx.ellipse(4, 0.2, 4.5, 1.8, -0.1, 0, Math.PI * 2);
ctx.fill();
[[-4.5, -8.5], [7.5, -8.5]].forEach(([mx, my]) => {
ctx.fillStyle = '#fff';
ctx.strokeStyle = '#3b1d0e';
ctx.lineWidth = 1.6;
ctx.beginPath();
ctx.ellipse(mx, my, 4.6, 5.8, 0, 0, Math.PI * 2);
ctx.fill();
ctx.stroke();
ctx.fillStyle = '#29170b';
ctx.beginPath();
ctx.arc(mx + 0.8, my - 0.3, 2.4, 0, Math.PI * 2);
ctx.fill();
ctx.fillStyle = '#fff';
ctx.beginPath();
ctx.arc(mx + 1.5, my - 1.2, 0.9, 0, Math.PI * 2);
ctx.fill();
});
ctx.fillStyle = '#3b1908';
ctx.beginPath();
ctx.ellipse(-5.5, -17, 6.5, 2.6, -0.18, 0, Math.PI * 2);
ctx.fill();
ctx.beginPath();
ctx.ellipse(8.5, -17, 6.5, 2.6, 0.18, 0, Math.PI * 2);
ctx.fill();
ctx.restore();
}
function drawBearBody(x, y, ang, squashX, squashY, showBallOnFinger, pivotOffsetY = 0) {
ctx.save();
ctx.translate(x, y);
ctx.rotate(ang);
ctx.translate(0, pivotOffsetY);
ctx.scale(squashX, squashY);
drawUnicycleWheel(0, -25, 25, p.wheelRot);
ctx.strokeStyle = '#dc2626';
ctx.lineWidth = 5.5;
ctx.beginPath();
ctx.moveTo(0, -25);
ctx.lineTo(0, -62);
ctx.stroke();
ctx.fillStyle = '#111';
ctx.beginPath();
ctx.roundRect(-16, -66, 32, 9, 4);
ctx.fill();
const pedX = Math.cos(p.wheelRot) * 12;
const pedY = -25 + Math.sin(p.wheelRot) * 12;
ctx.strokeStyle = '#3d1c0a';
ctx.lineWidth = 11;
ctx.lineCap = 'round';
ctx.beginPath();
ctx.moveTo(-6, -68);
ctx.lineTo(-pedX, -52 - (pedY + 25));
ctx.stroke();
ctx.fillStyle = '#5c2c12';
ctx.strokeStyle = '#1f0e05';
ctx.lineWidth = 3.2;
ctx.beginPath();
ctx.ellipse(-3, -104, 34, 44, -0.04, 0, Math.PI * 2);
ctx.fill();
ctx.stroke();
ctx.fillStyle = '#e5b873';
ctx.beginPath();
ctx.ellipse(8, -101, 24, 36, -0.03, 0, Math.PI * 2);
ctx.fill();
ctx.strokeStyle = '#5c2c12';
ctx.lineWidth = 12;
ctx.beginPath();
ctx.moveTo(6, -68);
ctx.lineTo(pedX, pedY);
ctx.stroke();
ctx.fillStyle = '#3d1c0a';
ctx.beginPath();
ctx.ellipse(pedX + 4, pedY, 10, 6, 0, 0, Math.PI * 2);
ctx.fill();
const armWave = Math.sin(p.wheelRot * 0.5) * 5;
ctx.strokeStyle = '#5c2c12';
ctx.lineWidth = 12;
ctx.beginPath();
ctx.moveTo(-24, -124);
ctx.quadraticCurveTo(-46, -110 + armWave, -34, -88 + armWave);
ctx.stroke();
ctx.strokeStyle = '#5c2c12';
ctx.lineWidth = 12;
ctx.beginPath();
ctx.moveTo(22, -124);
ctx.quadraticCurveTo(42, -128, 44, -152);
ctx.stroke();
ctx.strokeStyle = '#3d1c0a';
ctx.lineWidth = 4.5;
ctx.beginPath();
ctx.moveTo(44, -152);
ctx.lineTo(44, -160);
ctx.stroke();
if (showBallOnFinger) {
drawSpinningBasketball(44, -175, BALL_R, p.ballSpin, true);
}
drawMashaBearFace(-2, -162, 1.15);
ctx.restore();
}
function drawPlayer() {
if (fallen.length) {
fallen.forEach(b => {
if (b.type === 'ball') {
drawSpinningBasketball(b.x, b.y, b.r, b.ang, false);
} else {
drawBearBody(b.x, b.y, b.ang, 1, 1, false, 95);
}
});
return;
}
const ang = p.ang + (p.lean || 0) * 0.95;
const shake = (state === 'play' && Math.abs(p.lean || 0) > 0.65) ? (Math.random() - 0.5) * 4 : 0;
drawBearBody(p.x + shake, p.y, ang, 2 - p.squash, p.squash, !ball.active, 0);
}
function drawAimTrajectory() {
if (state !== 'aim') return;
const v = getLaunchVector();
ctx.save();
let sx = v.startX;
let sy = v.startY;
let svx = v.vx;
let svy = v.vy;
for (let stepIdx = 1; stepIdx <= 85; stepIdx++) {
sx += svx;
sy += svy;
svy += GRAVITY;
if (sy > hillY(sx) - BALL_R) break;
if (stepIdx % 3 === 0) {
ctx.fillStyle = stepIdx % 6 === 0 ? '#f97316' : '#fff';
ctx.strokeStyle = '#111';
ctx.lineWidth = 1.5;
ctx.beginPath();
ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
ctx.fill();
ctx.stroke();
}
}
ctx.restore();
}
function drawHoop() {
const groundY = hillY(hoop.x);
ctx.save();
ctx.fillStyle = '#334155';
ctx.strokeStyle = '#111';
ctx.lineWidth = 3;
ctx.fillRect(hoop.x + 34, hoop.y - 45, 14, groundY - (hoop.y - 45));
ctx.strokeRect(hoop.x + 34, hoop.y - 45, 14, groundY - (hoop.y - 45));
ctx.fillStyle = '#fff';
ctx.fillRect(hoop.x + 26, hoop.y - 60, 10, 76);
ctx.strokeRect(hoop.x + 26, hoop.y - 60, 10, 76);
ctx.strokeStyle = '#ef4444';
ctx.lineWidth = 2;
ctx.strokeRect(hoop.x + 26, hoop.y - 32, 4, 24);
ctx.strokeStyle = '#f8fafc';
ctx.lineWidth = 2.2;
ctx.beginPath();
ctx.moveTo(hoop.x - 26, hoop.y);
ctx.lineTo(hoop.x - 16, hoop.y + 38);
ctx.lineTo(hoop.x + 16, hoop.y + 38);
ctx.lineTo(hoop.x + 25, hoop.y);
ctx.moveTo(hoop.x - 12, hoop.y);
ctx.lineTo(hoop.x + 10, hoop.y + 38);
ctx.moveTo(hoop.x + 12, hoop.y);
ctx.lineTo(hoop.x - 10, hoop.y + 38);
ctx.stroke();
ctx.strokeStyle = '#ea580c';
ctx.lineWidth = 5.5;
ctx.beginPath();
ctx.moveTo(hoop.x - 28, hoop.y);
ctx.lineTo(hoop.x + 26, hoop.y);
ctx.stroke();
ctx.restore();
}
function drawFood(f) {
ctx.save();
ctx.translate(f.x, f.y + Math.sin(Date.now() * 0.006 + f.x) * 4);
ctx.lineWidth = 2.5;
ctx.strokeStyle = '#111';
if (f.kind === 'icecream') {
ctx.fillStyle = '#d97706';
ctx.beginPath();
ctx.moveTo(-11, 0);
ctx.lineTo(11, 0);
ctx.lineTo(0, 22);
ctx.closePath();
ctx.fill();
ctx.stroke();
ctx.fillStyle = '#fb7185';
ctx.beginPath();
ctx.arc(0, -4, 13, 0, Math.PI * 2);
ctx.fill();
ctx.stroke();
} else if (f.kind === 'burger') {
ctx.fillStyle = '#f59e0b';
ctx.beginPath();
ctx.roundRect(-15, 4, 30, 9, 4);
ctx.fill();
ctx.stroke();
ctx.fillStyle = '#22c55e';
ctx.fillRect(-16, 0, 32, 5);
ctx.fillStyle = '#78350f';
ctx.fillRect(-15, -5, 30, 6);
ctx.fillStyle = '#f59e0b';
ctx.beginPath();
ctx.arc(0, -5, 15, Math.PI, 0);
ctx.fill();
ctx.stroke();
} else {
ctx.fillStyle = '#f59e0b';
ctx.beginPath();
ctx.arc(0, 0, 16, 0, Math.PI * 2);
ctx.fill();
ctx.stroke();
ctx.fillStyle = '#f472b6';
ctx.beginPath();
ctx.arc(0, 0, 13, 0, Math.PI * 2);
ctx.fill();
ctx.fillStyle = '#bae6fd';
ctx.beginPath();
ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
ctx.fill();
ctx.stroke();
}
ctx.restore();
}
function drawFinish() {
const fx = finishX();
ctx.save();
ctx.translate(fx, hillY(fx));
ctx.fillStyle = '#334155';
ctx.strokeStyle = '#111';
ctx.lineWidth = 3;
ctx.fillRect(-5, -140, 10, 140);
ctx.strokeRect(-5, -140, 10, 140);
ctx.fillStyle = '#dc2626';
ctx.fillRect(-38, -172, 86, 28);
ctx.strokeRect(-38, -172, 86, 28);
ctx.fillStyle = '#fff';
ctx.font = 'bold 15px Arial';
ctx.fillText('FINISH', -24, -152);
ctx.restore();
}
function render() {
step();
ctx.clearRect(0, 0, cv.width, cv.height);
const skies = ['#bae6fd', '#a5f3fc', '#93c5fd', '#cbd5e1', '#818cf8'];
ctx.fillStyle = skies[lvlIdx % skies.length];
ctx.fillRect(0, 0, cv.width, cv.height);
for (let i = -1; i < 6; i++) {
const bx = i * 280 - ((p.x * 0.22) % 280);
ctx.fillStyle = '#7dd3fc';
ctx.beginPath();
ctx.moveTo(bx, 540);
ctx.lineTo(bx + 140, 190);
ctx.lineTo(bx + 280, 540);
ctx.fill();
ctx.fillStyle = '#f0f9ff';
ctx.beginPath();
ctx.moveTo(bx + 140, 190);
ctx.lineTo(bx + 102, 285);
ctx.lineTo(bx + 145, 290);
ctx.lineTo(bx + 178, 285);
ctx.closePath();
ctx.fill();
}
let focusX = p.x;
if (state === 'aim' || state === 'shooting' || state === 'win') {
focusX = p.x + 160;
} else if (fallen.length) {
focusX = fallen[0].x;
}
const camX = focusX - 300;
ctx.save();
ctx.translate(-camX, 0);
ctx.beginPath();
ctx.moveTo(camX - 20, 560);
for (let x = camX - 20; x <= camX + cv.width + 40; x += 16) {
ctx.lineTo(x, hillY(x));
}
ctx.lineTo(camX + cv.width + 40, 560);
ctx.closePath();
ctx.fillStyle = '#0284c7';
ctx.fill();
ctx.beginPath();
for (let x = camX - 20; x <= camX + cv.width + 40; x += 16) {
const y = hillY(x);
x === camX - 20 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
}
ctx.lineWidth = 18;
ctx.strokeStyle = '#e0f2fe';
ctx.stroke();
ctx.lineWidth = 3.5;
ctx.strokeStyle = '#111';
ctx.stroke();
drawFinish();
drawHoop();
foods.forEach(f => {
if (!f.got && f.x > camX - 40 && f.x < camX + cv.width + 40) {
drawFood(f);
}
});
drawPlayer();
drawAimTrajectory();
if (ball.active) {
drawSpinningBasketball(ball.x, ball.y, BALL_R, ball.rot, false);
}
chips.forEach(c => {
ctx.fillStyle = '#fff';
ctx.globalAlpha = Math.max(0, c.life);
ctx.fillRect(c.x, c.y, c.size, c.size);
});
confetti.forEach(c => {
ctx.fillStyle = c.color;
ctx.globalAlpha = Math.max(0, c.life);
ctx.fillRect(c.x, c.y, c.size, c.size);
});
ctx.globalAlpha = 1;
ctx.restore();
requestAnimationFrame(render);
}
function bindHold(elBtn, key) {
elBtn.onpointerdown = e => {
e.preventDefault();
if (state === 'play' || state === 'aim') {
input[key] = true;
}
};
elBtn.onpointerup = elBtn.onpointerleave = () => {
input[key] = false;
};
}
bindHold(el('btnGas'), 'gas');
bindHold(el('btnBrake'), 'brake');
bindHold(balBox, 'balance');
bindHold(el('btnAngUp'), 'angUp');
bindHold(el('btnAngDown'), 'angDown');
cv.addEventListener('pointermove', e => {
if (state !== 'aim') return;
const rect = cv.getBoundingClientRect();
const scaleX = cv.width / rect.width;
const scaleY = cv.height / rect.height;
const camX = p.x + 160 - 300;
const mouseWorldX = (e.clientX - rect.left) * scaleX + camX;
const mouseWorldY = (e.clientY - rect.top) * scaleY;
const v = getLaunchVector();
const dx = Math.max(10, mouseWorldX - v.startX);
const dy = v.startY - mouseWorldY;
const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
aimAngle = Math.max(20, Math.min(80, deg));
updateAimUI();
});
el('btnShoot').onpointerdown = e => {
e.preventDefault();
if (state === 'aim') {
input.charging = true;
aimPower = 0.25;
chargeDir = 1;
}
};
el('btnShoot').onpointerup = () => {
if (state === 'aim' && input.charging) {
releaseBasketball();
}
};
window.addEventListener('keydown', e => {
const k = e.key.toLowerCase();
if (state === 'play') {
if (e.key === 'ArrowRight' || k === 'd') {
input.gas = true;
el('btnGas').classList.add('active');
}
if (e.key === 'ArrowLeft' || k === 'a') {
input.brake = true;
el('btnBrake').classList.add('active');
}
if (e.key === 'ArrowDown' || k === 's' || e.code === 'Space') {
e.preventDefault();
input.balance = true;
balBox.classList.add('active');
}
} else if (state === 'aim') {
if (e.key === 'ArrowUp' || k === 'w') input.angUp = true;
if (e.key === 'ArrowDown' || k === 's') input.angDown = true;
if ((e.code === 'Space' || e.key === 'Enter') && !e.repeat) {
e.preventDefault();
input.charging = true;
aimPower = 0.25;
chargeDir = 1;
}
} else if (e.key === 'Enter') {
if (state === 'over') loadLevel(lvlIdx);
else if (state === 'win') loadLevel(lvlIdx < LEVELS.length - 1 ? lvlIdx + 1 : 0);
}
});
window.addEventListener('keyup', e => {
const k = e.key.toLowerCase();
if (e.key === 'ArrowRight' || k === 'd') {
input.gas = false;
el('btnGas').classList.remove('active');
}
if (e.key === 'ArrowLeft' || k === 'a') {
input.brake = false;
el('btnBrake').classList.remove('active');
}
if (e.key === 'ArrowDown' || k === 's') {
input.balance = false;
input.angDown = false;
balBox.classList.remove('active');
}
if (e.key === 'ArrowUp' || k === 'w') {
input.angUp = false;
}
if (e.code === 'Space') {
input.balance = false;
balBox.classList.remove('active');
if (state === 'aim' && input.charging) {
releaseBasketball();
}
}
if (e.key === 'Enter' && state === 'aim' && input.charging) {
releaseBasketball();
}
});
el('soundBtn').onclick = () => {
muted = !muted;
el('soundBtn').textContent = muted ? 'MUSIK: OFF' : 'MUSIK: ON';
};
el('lvlBtn').onclick = openSelect;
el('openSelectBtn').onclick = openSelect;
el('closeLvlBtn').onclick = () => {
state = prevState;
showModal(
state === 'menu'
? 'startModal'
: state === 'win'
? 'winModal'
: state === 'over'
? 'overModal'
: null
);
};
el('startBtn').onclick = () => loadLevel(0);
el('retryBtn').onclick = () => loadLevel(lvlIdx);
el('prevWinBtn').onclick = () => {
if (lvlIdx > 0) loadLevel(lvlIdx - 1);
};
el('prevOverBtn').onclick = () => {
if (lvlIdx > 0) loadLevel(lvlIdx - 1);
};
el('nextBtn').onclick = () => loadLevel(lvlIdx < LEVELS.length - 1 ? lvlIdx + 1 : 0);
p = {
x: 180,
y: hillY(180),
vx: 0,
vy: 0,
ang: hillSlope(180),
lean: 0,
wheelRot: 0,
ballSpin: 0,
squash: 1
};
hoop = {
x: finishX() + 340,
baseY: hillY(finishX() + 340) - 195,
y: hillY(finishX() + 340) - 195,
t: 0
};
render();
