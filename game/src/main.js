'use strict';
/* Lantern Drift GP — an original kart racer, written fresh for the
   make.fun "best kart racer game" bounty. Pseudo-3D road, 7 rival
   karts, item crates, drift boosts, three laps, one finish line.
   No libraries, no network: every pixel and sound is made in code. */
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280, H = 720;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const overlap = (x1, w1, x2, w2) => Math.abs(x1 - x2) < (w1 + w2) / 2;

/* ---------------- track ---------------- */
const SEG = 200;                 // segment length (world units)
const ROAD_W = 2100;             // road half-width
const CAM_H = 1150, CAM_DEPTH = 0.84;
const DRAW = 96;                 // segments drawn ahead
const MAX_SPEED = 11800;
const segments = [];
let trackLength = 0;

function lastY() { return segments.length ? segments[segments.length - 1].p2.y : 0; }
function addSegment(curve, y) {
  const n = segments.length;
  segments.push({
    index: n, curve,
    p1: { y: lastY(), z: n * SEG },
    p2: { y, z: (n + 1) * SEG },
    sprites: [], cars: [], item: null, coins: [],
    alt: Math.floor(n / 3) % 2 === 0,
  });
}
function addRoad(enter, hold, leave, curve, dy) {
  const startY = lastY(), endY = startY + dy * SEG;
  const total = enter + hold + leave;
  for (let n = 0; n < enter; n++) addSegment(curve * (n / enter), lerp(startY, endY, n / total));
  for (let n = 0; n < hold; n++) addSegment(curve, lerp(startY, endY, (enter + n) / total));
  for (let n = 0; n < leave; n++) addSegment(curve * (1 - n / leave), lerp(startY, endY, (enter + hold + n) / total));
}
function buildTrack() {
  addRoad(28, 28, 28, 0, 0);          // start straight
  addRoad(30, 34, 30, 2.2, 12);       // lantern bend, climbing
  addRoad(24, 24, 24, -3.4, -6);     // harbour S
  addRoad(36, 30, 36, 0, 26);         // lighthouse hill
  addRoad(26, 30, 26, -4.6, -18);     // cliff drop, hard left
  addRoad(30, 26, 30, 3.8, 4);        // market sweepers
  addRoad(22, 22, 22, -2.0, 10);
  addRoad(34, 34, 34, 5.2, -14);      // the big lantern hairpin
  addRoad(26, 26, 26, 0, -8);         // home straight approach
  // close the loop smoothly back to y=0
  const dy = -lastY() / SEG;
  addRoad(24, 24, 24, -1.6, dy);
  trackLength = segments.length * SEG;
  // roadside dressing + pickups, deterministic
  const kinds = ['lantern', 'palm', 'sign', 'rock', 'house', 'lantern', 'palm', 'banner'];
  for (let i = 8; i < segments.length; i++) {
    const s = segments[i];
    if (i % 4 === 0) s.sprites.push({ kind: kinds[i % kinds.length], offset: -1.55 - (i % 3) * 0.35 });
    if (i % 4 === 2) s.sprites.push({ kind: kinds[(i + 3) % kinds.length], offset: 1.55 + (i % 3) * 0.35 });
    if (i % 47 === 20) {           // item crate row: three crates across
      s.item = [-0.55, 0, 0.55];
    }
    if (i % 53 === 12) {           // coin arc
      for (let k = 0; k < 5; k++) {
        const seg = segments[(i + k) % segments.length];
        seg.coins.push({ offset: Math.sin(k / 4 * Math.PI) * 0.7 - 0.35, takenLap: -1 });
      }
    }
  }
  segments[0].start = true;
}
buildTrack();
const segAt = z => segments[Math.floor(((z % trackLength) + trackLength) % trackLength / SEG) % segments.length];

/* minimap outline: integrate heading from curve */
const mapPts = (() => {
  let x = 0, y = 0, ang = -Math.PI / 2; const pts = [];
  for (const s of segments) { ang += s.curve * 0.0052; x += Math.cos(ang); y += Math.sin(ang); pts.push([x, y]); }
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  return pts.map(p => [(p[0] - minX) / Math.max(1, maxX - minX) * 92, (p[1] - minY) / Math.max(1, maxY - minY) * 92]);
})();

/* ---------------- racers ---------------- */
const RIVALS = [
  { name: 'MIO',  body: '#ff5d73', helmet: '#ffe3ec', skill: 0.97 },
  { name: 'REN',  body: '#ffb340', helmet: '#fff3d6', skill: 0.95 },
  { name: 'SORA', body: '#4ecdc4', helmet: '#e0fffa', skill: 0.93 },
  { name: 'KAI',  body: '#7c6cff', helmet: '#e6e2ff', skill: 0.91 },
  { name: 'HANA', body: '#ff8fab', helmet: '#fff0f4', skill: 0.89 },
  { name: 'JUN',  body: '#95d469', helmet: '#f0ffe0', skill: 0.87 },
  { name: 'YUKI', body: '#f4f6fb', helmet: '#dbe7ff', skill: 0.85 },
];
const ITEMS = [
  { id: 'boost',  label: 'SPARK BOOST', icon: '⚡', color: '#ffd23f' },
  { id: 'shield', label: 'BUBBLE SHIELD', icon: '◎', color: '#6ee7ff' },
  { id: 'slick',  label: 'OIL SLICK', icon: '●', color: '#b8a6ff' },
  { id: 'magnet', label: 'COIN MAGNET', icon: '◉', color: '#ffb340' },
];
const LAPS = 3;
let state, player, rivals, raceTime, countdown, message, msgT, confetti, slicks, skyOff, hillOff, shake;
let paused = false, muted = false, finishedAt = null;

function resetRace() {
  player = {
    progress: 0, x: 0.28, speed: 0, steer: 0, item: null, itemRoll: 0,
    boostT: 0, shieldT: 0, magnetT: 0, drift: 0, driftCharge: 0, coins: 0,
    lapStart: 0, bestLap: null, lastLap: null, spinT: 0, finished: false, finishTime: null,
  };
  rivals = RIVALS.map((r, i) => ({
    ...r, progress: 520 - i * 150 + (i % 2) * 60, x: (i % 2 ? -0.42 : 0.42) - (i > 4 ? 0.1 : 0),
    speed: 0, lane: 0, laneT: 2 + i, wob: i * 1.7, spinT: 0, finished: false, finishTime: null,
  }));
  raceTime = 0; countdown = 3.999; message = ''; msgT = 0;
  confetti = []; slicks = []; skyOff = 0; hillOff = 0; shake = 0; finishedAt = null;
  for (const s of segments) for (const c of s.coins) c.takenLap = -1;
  state = 'countdown';
}
resetRace();
state = 'menu';

const playerLap = () => clamp(Math.floor(player.progress / trackLength) + 1, 1, LAPS);
function standings() {
  const all = [{ name: 'YOU', progress: player.progress, you: true, finished: player.finished, finishTime: player.finishTime },
    ...rivals.map(r => ({ name: r.name, progress: r.progress, finished: r.finished, finishTime: r.finishTime }))];
  return all.sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1; if (b.finished) return 1;
    return b.progress - a.progress;
  });
}
const playerPos = () => standings().findIndex(s => s.you) + 1;
function say(text, t = 2.2) { message = text; msgT = t; }

/* ---------------- audio (synthesised, optional) ---------------- */
let AC = null, engineOsc = null, engineGain = null;
function audio() {
  if (AC || muted) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineGain = AC.createGain();
    engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 60; engineGain.gain.value = 0;
    const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    engineOsc.connect(f).connect(engineGain).connect(AC.destination); engineOsc.start();
  } catch (e) { AC = null; }
}
function beep(freq, dur = 0.12, type = 'square', vol = 0.05) {
  if (!AC || muted) return;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
  o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
}

/* ---------------- input ---------------- */
const keys = {};
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  audio();
  if (e.code === 'KeyM') { muted = !muted; if (engineGain) engineGain.gain.value = 0; }
  if (e.code === 'KeyP' && (state === 'race' || state === 'countdown')) paused = !paused;
  if (e.code === 'Enter' && state === 'menu') { resetRace(); }
  if (e.code === 'KeyR' && state !== 'menu') { resetRace(); }
  if (e.code === 'Space' && state === 'race') useItem();
});
addEventListener('keyup', e => { keys[e.code] = false; });
const touch = { left: false, right: false, gas: false, item: false };
canvas.addEventListener('pointerdown', e => {
  audio();
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  if (state === 'menu') { resetRace(); return; }
  if (state === 'finished') { resetRace(); return; }
  if (y > 0.72 && x < 0.16) touch.left = true;
  else if (y > 0.72 && x > 0.84) touch.right = true;
  else if (y > 0.72 && x > 0.62 && x < 0.8) { useItem(); }
  else touch.gas = true;
});
addEventListener('pointerup', () => { touch.left = touch.right = touch.gas = false; });

function useItem() {
  if (!player.item || player.itemRoll > 0 || player.finished) return;
  const it = player.item; player.item = null;
  if (it.id === 'boost') { player.boostT = 2.6; say('⚡ SPARK BOOST!'); beep(880, 0.25, 'sawtooth', 0.06); }
  if (it.id === 'shield') { player.shieldT = 8; say('◎ BUBBLE SHIELD UP'); beep(520, 0.2, 'sine', 0.07); }
  if (it.id === 'magnet') { player.magnetT = 6; say('◉ COIN MAGNET ON'); beep(660, 0.2, 'triangle', 0.07); }
  if (it.id === 'slick') {
    slicks.push({ progress: player.progress - 500, x: player.x, life: 14 });
    say('● OIL SLICK DROPPED'); beep(220, 0.2, 'sine', 0.06);
  }
}

/* ---------------- simulation ---------------- */
function update(dt) {
  if (paused) return;
  msgT = Math.max(0, msgT - dt);
  for (const c of confetti) { c.x += c.vx * dt; c.y += c.vy * dt; c.vy += 260 * dt; c.rot += c.vr * dt; }
  confetti = confetti.filter(c => c.y < H + 30);
  if (state === 'menu') { // slow attract roll behind the title
    player.progress += 2600 * dt; player.speed = 2600;
    for (const r of rivals) r.progress = player.progress + 900 + Math.sin(r.wob) * 300;
    return;
  }
  if (state === 'countdown') {
    const before = Math.ceil(countdown);
    countdown -= dt;
    if (Math.ceil(countdown) !== before && countdown > 0) beep(440, 0.15);
    if (countdown <= 0) { state = 'race'; say('GO!', 1.1); beep(880, 0.35); }
    return;
  }
  if (state !== 'race' && state !== 'finished') return;
  raceTime += dt;
  const seg = segAt(player.progress);
  const speedPct = player.speed / MAX_SPEED;
  const steerIn = (keys.ArrowLeft || keys.KeyA || touch.left ? -1 : 0) + (keys.ArrowRight || keys.KeyD || touch.right ? 1 : 0);
  player.steer = lerp(player.steer, steerIn, Math.min(1, dt * 10));

  if (!player.finished) {
    const gas = keys.ArrowUp || keys.KeyW || touch.gas || state === 'finished';
    const brake = keys.ArrowDown || keys.KeyS;
    const boosting = player.boostT > 0;
    const topSpeed = boosting ? MAX_SPEED * 1.32 : MAX_SPEED;
    if (gas) player.speed += (boosting ? 8200 : 5200) * dt;
    else player.speed -= 2600 * dt;
    if (brake) player.speed -= 9000 * dt;
    if (Math.abs(player.x) > 1 && player.speed > 4200) player.speed -= 7000 * dt; // grass drag
    player.speed = clamp(player.speed, 0, topSpeed);
    if (!boosting && player.speed > MAX_SPEED) player.speed = Math.max(MAX_SPEED, player.speed - 6000 * dt);

    // drift: hold Shift while steering hard
    const drifting = (keys.ShiftLeft || keys.ShiftRight) && steerIn !== 0 && player.speed > 6000;
    if (drifting) {
      player.drift = steerIn; player.driftCharge = Math.min(1.6, player.driftCharge + dt);
      player.speed -= 500 * dt;
    } else {
      if (player.drift !== 0 && player.driftCharge > 0.55) {
        player.boostT = Math.max(player.boostT, 0.7 + player.driftCharge * 0.7);
        say('DRIFT BOOST!'); beep(990, 0.2, 'sawtooth', 0.05);
      }
      player.drift = 0; player.driftCharge = 0;
    }
    const dx = dt * 2.1 * clamp(speedPct, 0.25, 1.25) * (player.drift ? 1.55 : 1);
    if (player.spinT > 0) { player.spinT -= dt; player.speed = Math.max(1500, player.speed - 9000 * dt); }
    else player.x += steerIn * dx;
    player.x -= seg.curve * speedPct * dt * 0.32;          // centrifugal push
    player.x = clamp(player.x, -2.3, 2.3);
    shake = Math.abs(player.x) > 1 && player.speed > 3000 ? 3 : 0;
  } else {
    player.speed = Math.max(3200, player.speed - 1500 * dt);
    player.x = lerp(player.x, 0, dt);
  }
  player.boostT = Math.max(0, player.boostT - dt);
  player.shieldT = Math.max(0, player.shieldT - dt);
  player.magnetT = Math.max(0, player.magnetT - dt);
  player.itemRoll = Math.max(0, player.itemRoll - dt);

  const prevLap = Math.floor(player.progress / trackLength);
  player.progress += player.speed * dt;
  const newLap = Math.floor(player.progress / trackLength);
  if (newLap > prevLap && !player.finished) {
    const lapTime = raceTime - player.lapStart;
    player.lastLap = lapTime;
    if (!player.bestLap || lapTime < player.bestLap) player.bestLap = lapTime;
    player.lapStart = raceTime;
    if (newLap >= LAPS) finishPlayer();
    else say(newLap === LAPS - 1 ? '🏁 FINAL LAP!' : `LAP ${newLap + 1} / ${LAPS}`, 2.4), beep(740, 0.2);
  }

  // pickups on the segment we are crossing
  const lapIdx = Math.floor(player.progress / trackLength);
  if (seg.item && !player.item && player.itemRoll <= 0) {
    for (const off of seg.item) {
      if (Math.abs(player.x - off) < 0.42 && seg.itemLap !== lapIdx) {
        seg.itemLap = lapIdx;
        player.item = ITEMS[Math.floor(Math.random() * ITEMS.length)];
        player.itemRoll = 0.9;
        say('ITEM: ' + player.item.label + '  [SPACE]', 1.8); beep(1180, 0.12);
        break;
      }
    }
  }
  for (const c of seg.coins) {
    if (c.takenLap !== lapIdx && Math.abs(player.x - c.offset) < (player.magnetT > 0 ? 1.6 : 0.4)) {
      c.takenLap = lapIdx; player.coins++;
      player.speed = Math.min(MAX_SPEED * 1.1, player.speed + 120);
      beep(1560, 0.07, 'square', 0.03);
    }
  }

  // rivals
  for (const r of rivals) {
    if (r.finished) { r.progress += 3000 * dt; continue; }
    const rseg = segAt(r.progress);
    let target = MAX_SPEED * r.skill * (1 - Math.min(0.22, Math.abs(rseg.curve) * 0.035));
    const gap = r.progress - player.progress;               // gentle rubber-band
    if (gap > 9000) target *= 0.94; else if (gap < -9000) target *= 1.05;
    if (r.spinT > 0) { r.spinT -= dt; target = 1800; }
    r.speed = lerp(r.speed, target, Math.min(1, dt * (r.speed < target ? 0.55 : 1.6)));
    r.laneT -= dt;
    if (r.laneT <= 0) { r.lane = (Math.random() * 1.3 - 0.65); r.laneT = 2.5 + Math.random() * 3; }
    r.x = lerp(r.x, r.lane - rseg.curve * 0.06, Math.min(1, dt * 1.4));
    r.progress += r.speed * dt;
    if (r.progress >= LAPS * trackLength && !r.finished) {
      r.finished = true; r.finishTime = raceTime;
      if (!player.finished) say(r.name + ' FINISHED — P' + standings().findIndex(s => s.name === r.name) + ' TAKEN', 2);
    }
    // oil slicks
    for (const s of slicks) {
      if (Math.abs(r.progress - s.progress) < 260 && Math.abs(r.x - s.x) < 0.5 && r.spinT <= 0) {
        r.spinT = 1.6; s.life = 0; say('💥 ' + r.name + ' HIT YOUR SLICK!', 2); beep(180, 0.25, 'sawtooth', 0.06);
      }
    }
    // bump with the player
    const dz = r.progress - player.progress;
    if (Math.abs(dz) < 340 && overlap(player.x, 0.62, r.x, 0.62) && !player.finished) {
      if (player.shieldT > 0) { r.spinT = Math.max(r.spinT, 1.2); say('◎ SHIELD BUMP! ' + r.name + ' SPINS', 1.8); }
      else if (dz > 0) { player.speed = Math.min(player.speed, r.speed * 0.92); player.x += (player.x < r.x ? -1 : 1) * dt * 1.6; }
      beep(140, 0.1, 'square', 0.04);
    }
  }
  for (const s of slicks) s.life -= dt;
  slicks = slicks.filter(s => s.life > 0);

  skyOff += seg.curve * speedPct * dt * 14;
  hillOff += seg.curve * speedPct * dt * 34;
  if (engineOsc && !muted) {
    engineOsc.frequency.value = 55 + speedPct * 165 + (player.boostT > 0 ? 40 : 0);
    engineGain.gain.value = state === 'race' ? 0.018 + speedPct * 0.02 : 0;
  }
}
function finishPlayer() {
  player.finished = true; player.finishTime = raceTime; finishedAt = raceTime;
  state = 'finished';
  const pos = playerPos();
  say(pos === 1 ? '🏆 YOU WIN!' : '🏁 FINISHED P' + pos, 4);
  beep(880, 0.3); setTimeout(() => beep(1174, 0.4), 180);
  const colors = ['#ffd23f', '#ff5d73', '#4ecdc4', '#7c6cff', '#95d469', '#ffffff'];
  for (let i = 0; i < 160; i++) confetti.push({
    x: Math.random() * W, y: -30 - Math.random() * 260,
    vx: (Math.random() - 0.5) * 130, vy: 90 + Math.random() * 190,
    rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 9,
    color: colors[i % colors.length], size: 6 + Math.random() * 8,
  });
}

/* ---------------- drawing helpers ---------------- */
function poly(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}
function rr(x, y, w, h, r, fill) {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
}
function text(str, x, y, size, color = '#fff', align = 'left', weight = 800) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(20,12,40,.55)'; ctx.fillText(str, x + 2, y + 2);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
const fmtTime = t => t == null ? '--:--.-' :
  `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t % 1) * 10)}`;

function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  g.addColorStop(0, '#2b2a6e'); g.addColorStop(0.45, '#7a4a9e');
  g.addColorStop(0.78, '#ff7e5f'); g.addColorStop(1, '#feb47b');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sun + glow
  const sunX = W * 0.72 - (skyOff % 60), sunY = 300;
  const sg = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 240);
  sg.addColorStop(0, 'rgba(255,236,170,.95)'); sg.addColorStop(0.25, 'rgba(255,190,110,.55)');
  sg.addColorStop(1, 'rgba(255,150,90,0)');
  ctx.fillStyle = sg; ctx.fillRect(sunX - 260, sunY - 260, 520, 520);
  ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(sunX, sunY, 52, 0, 6.29); ctx.fill();
  // stars up top
  ctx.fillStyle = 'rgba(255,255,255,.8)';
  for (let i = 0; i < 70; i++) {
    const x = ((i * 173.3 - skyOff * 0.4) % W + W) % W, y = (i * 47.7) % 190;
    ctx.globalAlpha = 0.25 + (i % 5) * 0.13; ctx.fillRect(x, y, 2.4, 2.4);
  }
  ctx.globalAlpha = 1;
  // clouds
  ctx.fillStyle = 'rgba(255,205,190,.5)';
  for (let i = 0; i < 7; i++) {
    const x = ((i * 331 - skyOff * (1 + i * 0.15)) % (W + 320) + W + 320) % (W + 320) - 160;
    const y = 70 + (i % 3) * 62, s = 0.7 + (i % 4) * 0.22;
    ctx.beginPath();
    ctx.ellipse(x, y, 88 * s, 20 * s, 0, 0, 6.29);
    ctx.ellipse(x + 52 * s, y + 6, 62 * s, 16 * s, 0, 0, 6.29);
    ctx.ellipse(x - 56 * s, y + 8, 56 * s, 14 * s, 0, 0, 6.29);
    ctx.fill();
  }
  // mountain layers
  for (const [off, base, amp, color] of [[skyOff * 0.8, 402, 120, '#4a3577'], [hillOff, 448, 86, '#38265e']]) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, base);
    for (let x = 0; x <= W; x += 16) {
      const y = base - Math.abs(Math.sin((x + off) * 0.0042)) * amp - Math.sin((x + off) * 0.013) * amp * 0.28;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, base + 4); ctx.lineTo(0, base + 4); ctx.closePath(); ctx.fill();
  }
  // sea strip on the horizon
  ctx.fillStyle = '#5b5fa6'; ctx.fillRect(0, 446, W, 26);
  ctx.fillStyle = 'rgba(255,190,130,.65)';
  for (let i = 0; i < 26; i++) ctx.fillRect(((i * 97 - hillOff * 1.6) % W + W) % W, 450 + (i % 4) * 5, 34, 2.4);
}

function project(p, camX, camY, camZ) {
  const dz = Math.max(1, p.z - camZ);
  const scale = CAM_DEPTH / dz;
  return {
    scale,
    x: W / 2 + scale * (p.x - camX) * W / 2,
    y: H / 2 - scale * (p.y - camY) * H / 2,
    w: scale * ROAD_W * W / 2,
  };
}

function drawKart(cx, cy, s, body, helmet, opts = {}) {
  // rear-view kart, s = overall width in px
  const w = s, h = s * 0.62;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(opts.tilt || 0);
  if (opts.spin) ctx.rotate(Math.sin(opts.spin * 18) * 0.5);
  ctx.fillStyle = 'rgba(20,10,35,.38)';
  ctx.beginPath(); ctx.ellipse(0, h * 0.46, w * 0.52, h * 0.14, 0, 0, 6.29); ctx.fill();
  // rear wheels
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#1d1d26';
    rr(side * w * 0.5 - w * 0.11, h * 0.08, w * 0.22, h * 0.4, w * 0.05, '#1d1d26');
    ctx.fillStyle = '#c9ced9';
    ctx.beginPath(); ctx.arc(side * w * 0.5, h * 0.3, w * 0.055, 0, 6.29); ctx.fill();
    // front wheels peeking out
    rr(side * w * 0.42 - w * 0.07, -h * 0.16, w * 0.14, h * 0.26, w * 0.04, '#26262f');
  }
  // chassis + seat
  rr(-w * 0.42, -h * 0.05, w * 0.84, h * 0.42, w * 0.1, body);
  rr(-w * 0.42, h * 0.2, w * 0.84, h * 0.17, w * 0.07, 'rgba(0,0,0,.22)');
  rr(-w * 0.2, -h * 0.34, w * 0.4, h * 0.4, w * 0.09, '#2c2c3a');      // seat back
  // spoiler
  ctx.fillStyle = body; rr(-w * 0.46, -h * 0.52, w * 0.92, h * 0.13, w * 0.04, body);
  ctx.fillStyle = 'rgba(255,255,255,.85)'; rr(-w * 0.46, -h * 0.52, w * 0.92, h * 0.045, w * 0.02, 'rgba(255,255,255,.85)');
  ctx.fillStyle = '#2c2c3a';
  ctx.fillRect(-w * 0.3, -h * 0.42, w * 0.07, h * 0.16);
  ctx.fillRect(w * 0.23, -h * 0.42, w * 0.07, h * 0.16);
  // driver: suit, arms, helmet
  rr(-w * 0.17, -h * 0.52, w * 0.34, h * 0.34, w * 0.1, opts.suit || '#33415e');
  ctx.strokeStyle = opts.suit || '#33415e'; ctx.lineWidth = w * 0.09; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-w * 0.15, -h * 0.42); ctx.lineTo(-w * 0.3, -h * 0.2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(w * 0.15, -h * 0.42); ctx.lineTo(w * 0.3, -h * 0.2); ctx.stroke();
  const hg = ctx.createRadialGradient(-w * 0.05, -h * 0.78, w * 0.03, 0, -h * 0.68, w * 0.24);
  hg.addColorStop(0, '#ffffff'); hg.addColorStop(0.35, helmet); hg.addColorStop(1, body);
  ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(0, -h * 0.62, w * 0.145, 0, 6.29); ctx.fill();
  ctx.fillStyle = body; ctx.fillRect(-w * 0.035, -h * 0.82, w * 0.07, h * 0.24); // helmet stripe
  // exhausts + boost flames
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#8b93a5'; ctx.beginPath(); ctx.arc(side * w * 0.24, h * 0.34, w * 0.045, 0, 6.29); ctx.fill();
    if (opts.flames) {
      const fl = (0.5 + Math.random() * 0.7) * w * 0.34;
      const fg = ctx.createLinearGradient(0, h * 0.36, 0, h * 0.36 + fl);
      fg.addColorStop(0, '#fff6bf'); fg.addColorStop(0.4, '#ffb340'); fg.addColorStop(1, 'rgba(255,80,60,0)');
      ctx.fillStyle = fg; ctx.beginPath();
      ctx.moveTo(side * w * 0.24 - w * 0.05, h * 0.36);
      ctx.lineTo(side * w * 0.24 + w * 0.05, h * 0.36);
      ctx.lineTo(side * w * 0.24, h * 0.36 + fl); ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}

function drawSprite(kind, x, y, scale) {
  const s = scale * 0.62; // scale = road half-width in px here
  if (s < 3) return;
  ctx.save(); ctx.translate(x, y);
  if (kind === 'lantern') {
    ctx.fillStyle = '#3a2b52'; ctx.fillRect(-s * 0.02, -s * 1.15, s * 0.04, s * 1.15);
    ctx.fillRect(-s * 0.02, -s * 1.15, s * 0.3, s * 0.035);
    const g = ctx.createRadialGradient(s * 0.28, -s * 0.98, 1, s * 0.28, -s * 0.98, s * 0.34);
    g.addColorStop(0, 'rgba(255,214,130,.95)'); g.addColorStop(1, 'rgba(255,160,80,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s * 0.28, -s * 0.98, s * 0.34, 0, 6.29); ctx.fill();
    rr(s * 0.28 - s * 0.09, -s * 1.12, s * 0.18, s * 0.27, s * 0.07, '#ffcf7d');
    ctx.fillStyle = '#e4572e'; ctx.fillRect(s * 0.28 - s * 0.09, -s * 1.12, s * 0.18, s * 0.05);
    ctx.fillRect(s * 0.28 - s * 0.09, -s * 0.9, s * 0.18, s * 0.05);
  } else if (kind === 'palm') {
    ctx.strokeStyle = '#5b4636'; ctx.lineWidth = Math.max(1, s * 0.06); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(s * 0.1, -s * 0.6, s * 0.24, -s * 1.05); ctx.stroke();
    ctx.strokeStyle = '#2e8b6e'; ctx.lineWidth = Math.max(1, s * 0.045);
    for (let i = 0; i < 6; i++) {
      const a = -0.4 - i * 0.5;
      ctx.beginPath(); ctx.moveTo(s * 0.24, -s * 1.05);
      ctx.quadraticCurveTo(s * 0.24 + Math.cos(a) * s * 0.4, -s * 1.05 + Math.sin(a) * s * 0.34 - s * 0.14,
        s * 0.24 + Math.cos(a) * s * 0.62, -s * 1.05 + Math.sin(a) * s * 0.4 + s * 0.12);
      ctx.stroke();
    }
  } else if (kind === 'house') {
    rr(-s * 0.42, -s * 0.62, s * 0.84, s * 0.62, s * 0.03, '#f2e3ce');
    ctx.fillStyle = '#c4503f'; ctx.beginPath();
    ctx.moveTo(-s * 0.52, -s * 0.6); ctx.lineTo(0, -s * 0.98); ctx.lineTo(s * 0.52, -s * 0.6); ctx.closePath(); ctx.fill();
    rr(-s * 0.28, -s * 0.46, s * 0.2, s * 0.2, 2, '#ffd98a');
    rr(s * 0.1, -s * 0.46, s * 0.2, s * 0.2, 2, '#ffd98a');
    rr(-s * 0.09, -s * 0.34, s * 0.18, s * 0.34, 2, '#7a4a35');
  } else if (kind === 'banner') {
    ctx.fillStyle = '#3a2b52'; ctx.fillRect(-s * 0.025, -s * 1.3, s * 0.05, s * 1.3);
    const cols = ['#ff5d73', '#ffd23f', '#4ecdc4'];
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = cols[i]; ctx.beginPath();
      ctx.moveTo(0, -s * (1.28 - i * 0.3)); ctx.lineTo(s * 0.52, -s * (1.16 - i * 0.3));
      ctx.lineTo(0, -s * (1.02 - i * 0.3)); ctx.closePath(); ctx.fill();
    }
  } else if (kind === 'sign') {
    ctx.fillStyle = '#4a3b2a'; ctx.fillRect(-s * 0.03, -s * 0.72, s * 0.06, s * 0.72);
    rr(-s * 0.34, -s * 1.02, s * 0.68, s * 0.36, s * 0.05, '#2456a6');
    ctx.fillStyle = '#fff'; ctx.beginPath();
    ctx.moveTo(-s * 0.16, -s * 0.92); ctx.lineTo(s * 0.08, -s * 0.92); ctx.lineTo(s * 0.08, -s * 0.99);
    ctx.lineTo(s * 0.24, -s * 0.84); ctx.lineTo(s * 0.08, -s * 0.69); ctx.lineTo(s * 0.08, -s * 0.76);
    ctx.lineTo(-s * 0.16, -s * 0.76); ctx.closePath(); ctx.fill();
  } else { // rock
    ctx.fillStyle = '#6b6480'; ctx.beginPath();
    ctx.moveTo(-s * 0.4, 0); ctx.lineTo(-s * 0.24, -s * 0.34); ctx.lineTo(s * 0.08, -s * 0.48);
    ctx.lineTo(s * 0.42, -s * 0.2); ctx.lineTo(s * 0.46, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.beginPath();
    ctx.moveTo(-s * 0.24, -s * 0.34); ctx.lineTo(s * 0.08, -s * 0.48); ctx.lineTo(s * 0.2, -s * 0.2);
    ctx.lineTo(-s * 0.05, -s * 0.14); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function render() {
  drawSky();
  const baseSeg = segAt(player.progress);
  const basePct = (player.progress % SEG) / SEG;
  const playerSeg = segAt(player.progress + CAM_H * CAM_DEPTH);
  const playerPct = ((player.progress + CAM_H * CAM_DEPTH) % SEG) / SEG;
  const playerY = lerp(playerSeg.p1.y, playerSeg.p2.y, playerPct);
  const camZ = ((player.progress - CAM_H * CAM_DEPTH) % trackLength + trackLength) % trackLength;
  const camY = playerY + CAM_H;
  let x = 0, dx = -(baseSeg.curve * basePct);
  let maxY = H;
  const drawn = [];
  for (let n = 0; n < DRAW; n++) {
    const seg = segments[(baseSeg.index + n) % segments.length];
    const looped = seg.index < baseSeg.index;
    const fog = Math.pow(n / DRAW, 2) * 0.72;
    const camZs = camZ - (looped ? trackLength : 0);
    let z1 = seg.p1.z + (looped ? trackLength : 0), z2 = seg.p2.z + (looped ? trackLength : 0);
    if (z1 < camZ - SEG) { z1 += trackLength; z2 += trackLength; }
    seg.p1c = project({ x: 0, y: seg.p1.y, z: z1 }, player.x * ROAD_W - x, camY, camZ);
    seg.p2c = project({ x: 0, y: seg.p2.y, z: z2 }, player.x * ROAD_W - (x + dx), camY, camZ);
    seg.fog = fog; seg.clip = maxY;
    x += dx; dx += seg.curve;
    if (seg.p2c.y >= seg.p1c.y || seg.p2c.y >= maxY) { drawn.push(seg); continue; }
    drawn.push(seg);
    const p1 = seg.p1c, p2 = seg.p2c;
    const grass = seg.alt ? '#419e64' : '#3b9760';
    const rumble = seg.alt ? '#f4f1e8' : '#e4572e';
    const road = seg.alt ? '#4b4b58' : '#454552';
    ctx.fillStyle = grass; ctx.fillRect(0, p2.y, W, p1.y - p2.y);
    // sandy shoulder
    poly(p1.x - p1.w * 1.22, p1.y, p1.x + p1.w * 1.22, p1.y, p2.x + p2.w * 1.22, p2.y, p2.x - p2.w * 1.22, p2.y, seg.alt ? '#e8d9ae' : '#e0cd9c');
    poly(p1.x - p1.w * 1.09, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w * 1.09, p2.y, rumble);
    poly(p1.x + p1.w, p1.y, p1.x + p1.w * 1.09, p1.y, p2.x + p2.w * 1.09, p2.y, p2.x + p2.w, p2.y, rumble);
    poly(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, road);
    if (seg.alt) { // lane dashes
      for (const lane of [-0.34, 0.34]) {
        poly(p1.x + p1.w * lane - p1.w * 0.012, p1.y, p1.x + p1.w * lane + p1.w * 0.012, p1.y,
          p2.x + p2.w * lane + p2.w * 0.012, p2.y, p2.x + p2.w * lane - p2.w * 0.012, p2.y, 'rgba(255,255,255,.75)');
      }
    }
    if (seg.start) { // checkered start / finish line
      const cols = 10;
      for (let c = 0; c < cols; c++) {
        const fx1 = -1 + c * 0.2, fx2 = fx1 + 0.2;
        poly(p1.x + p1.w * fx1, p1.y, p1.x + p1.w * fx2, p1.y, p2.x + p2.w * fx2, p2.y, p2.x + p2.w * fx1, p2.y,
          c % 2 ? '#14141c' : '#f7f7f2');
      }
    }
    if (fog > 0.02) { ctx.fillStyle = `rgba(255,150,110,${fog})`; ctx.fillRect(0, p2.y, W, p1.y - p2.y); }
    maxY = p1.y;
  }
  // sprites, pickups, rivals — far to near
  const lapIdx = Math.floor(player.progress / trackLength);
  for (let n = DRAW - 1; n >= 0; n--) {
    const seg = drawn[n]; if (!seg || !seg.p1c) continue;
    const p = seg.p1c, clip = seg.clip;
    if (p.y > clip + 4) continue;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, clip); ctx.clip();
    for (const sp of seg.sprites) {
      drawSprite(sp.kind, p.x + p.w * sp.offset, p.y, p.w);
    }
    if (seg.start && p.w > 30) { // start gantry
      const gx1 = p.x - p.w * 1.18, gx2 = p.x + p.w * 1.18, gh = p.w * 0.78;
      ctx.fillStyle = '#33254f';
      ctx.fillRect(gx1 - p.w * 0.035, p.y - gh, p.w * 0.07, gh);
      ctx.fillRect(gx2 - p.w * 0.035, p.y - gh, p.w * 0.07, gh);
      rr(gx1, p.y - gh, gx2 - gx1, p.w * 0.17, p.w * 0.03, '#241a3e');
      for (let c = 0; c < 14; c++) {
        ctx.fillStyle = c % 2 ? '#f7f7f2' : '#14141c';
        ctx.fillRect(gx1 + (gx2 - gx1) * c / 14, p.y - gh, (gx2 - gx1) / 14, p.w * 0.045);
      }
      if (p.w > 90) text('🏮 LANTERN DRIFT GP 🏁', p.x, p.y - gh + p.w * 0.105, Math.min(44, p.w * 0.085), '#ffd98a', 'center');
    }
    // item crates
    if (seg.item && seg.itemLap !== lapIdx) {
      for (const off of seg.item) {
        const cx = p.x + p.w * off;
        const s = clamp(p.w * 0.36, 0, 130);
        if (s < 5) continue;
        const bob = Math.sin(performance.now() / 280 + seg.index) * s * 0.08;
        const cy = p.y - s * 0.62 + bob;
        const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, s * 0.95);
        g.addColorStop(0, 'rgba(140,240,255,.75)'); g.addColorStop(1, 'rgba(140,240,255,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, s * 0.95, 0, 6.29); ctx.fill();
        rr(cx - s / 2, cy - s / 2, s, s, s * 0.16, 'rgba(64,196,255,.88)');
        rr(cx - s / 2, cy - s / 2, s, s * 0.3, s * 0.16, 'rgba(255,255,255,.55)');
        text('★', cx, cy + s * 0.03, s * 0.62, '#fff8d6', 'center');
      }
    }
    // coins
    for (const c of seg.coins) {
      if (c.takenLap === lapIdx) continue;
      const cx = p.x + p.w * c.offset;
      const s = clamp(p.w * 0.17, 0, 56);
      if (s < 4) continue;
      const squish = Math.abs(Math.cos(performance.now() / 240 + seg.index * 0.7));
      ctx.fillStyle = '#ffd23f'; ctx.strokeStyle = '#d99a16'; ctx.lineWidth = Math.max(1, s * 0.09);
      ctx.beginPath(); ctx.ellipse(cx, p.y - s * 0.75, s * 0.5 * (0.25 + squish * 0.75), s * 0.5, 0, 0, 6.29);
      ctx.fill(); ctx.stroke();
      if (s > 16) text('¢', cx, p.y - s * 0.73, s * 0.62, '#a86e00', 'center');
    }
    // oil slicks
    for (const s of slicks) {
      if (segAt(s.progress) === seg) {
        const cx = p.x + p.w * s.x;
        ctx.fillStyle = 'rgba(24,18,44,.82)';
        ctx.beginPath(); ctx.ellipse(cx, p.y - p.w * 0.02, p.w * 0.3, Math.max(2, p.w * 0.055), 0, 0, 6.29); ctx.fill();
        ctx.fillStyle = 'rgba(150,130,255,.5)';
        ctx.beginPath(); ctx.ellipse(cx - p.w * 0.08, p.y - p.w * 0.035, p.w * 0.12, Math.max(1, p.w * 0.02), 0, 0, 6.29); ctx.fill();
      }
    }
    // rival karts whose progress falls in this segment
    for (const r of rivals) {
      const rel = r.progress - player.progress;
      if (rel < -200 || rel > DRAW * SEG) continue;
      if (segAt(r.progress) !== seg) continue;
      const pct = (r.progress % SEG) / SEG;
      const rx = lerp(seg.p1c.x, seg.p2c.x, pct) + lerp(seg.p1c.w, seg.p2c.w, pct) * r.x;
      const ry = lerp(seg.p1c.y, seg.p2c.y, pct);
      const rs = clamp(lerp(seg.p1c.w, seg.p2c.w, pct) * 0.52, 6, 340);
      drawKart(rx, ry - rs * 0.3, rs, r.body, r.helmet, { spin: r.spinT > 0 ? performance.now() / 1000 : 0 });
      if (rs > 52) {
        rr(rx - 34, ry - rs * 0.3 - rs * 0.78, 68, 22, 11, 'rgba(24,16,48,.72)');
        text(r.name, rx, ry - rs * 0.3 - rs * 0.78 + 11, 14, '#fff', 'center');
      }
    }
    ctx.restore();
  }

  // player kart
  const bounce = Math.sin(performance.now() / 42) * (player.speed / MAX_SPEED) * 2.2;
  const px = W / 2 + player.steer * 26 + (shake ? (Math.random() - 0.5) * shake * 2 : 0);
  const py = H - 118 + bounce + (shake ? (Math.random() - 0.5) * shake : 0);
  if (player.drift !== 0) { // drift sparks
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = player.driftCharge > 0.55 ? '#6ee7ff' : '#ffd23f';
      ctx.beginPath();
      ctx.arc(px - player.drift * (90 + Math.random() * 70), py + 52 + Math.random() * 26, 2 + Math.random() * 4, 0, 6.29);
      ctx.fill();
    }
  }
  drawKart(px, py, 264, '#e63b4e', '#fff1f3', {
    tilt: player.steer * 0.055 + (player.drift ? player.drift * 0.16 : 0),
    flames: player.boostT > 0, suit: '#274b73',
    spin: player.spinT > 0 ? performance.now() / 1000 : 0,
  });
  if (player.shieldT > 0) {
    const g = ctx.createRadialGradient(px, py - 60, 30, px, py - 60, 215);
    g.addColorStop(0, 'rgba(140,235,255,.05)'); g.addColorStop(0.82, 'rgba(140,235,255,.14)');
    g.addColorStop(1, 'rgba(140,235,255,.5)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py - 60, 215, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(190,245,255,.75)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(px, py - 60, 215, 0, 6.29); ctx.stroke();
  }
  if (player.boostT > 0) { // speed lines
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 3;
    for (let i = 0; i < 16; i++) {
      const y = (i * 97 + performance.now() / 3) % H;
      const side = i % 2 ? 1 : -1, x0 = side > 0 ? W - Math.random() * 160 : Math.random() * 160;
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 - side * 90, y + 26); ctx.stroke();
    }
  }
  drawHUD();
  for (const c of confetti) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
    ctx.fillStyle = c.color; ctx.fillRect(-c.size / 2, -c.size / 4, c.size, c.size / 2);
    ctx.restore();
  }
}

function drawHUD() {
  const pos = playerPos();
  // position + lap, top left
  rr(22, 20, 252, 104, 18, 'rgba(24,16,48,.66)');
  text('P' + pos, 44, 66, 58, pos === 1 ? '#ffd23f' : '#fff');
  text('/ 8', 138, 78, 26, 'rgba(255,255,255,.75)');
  text(`LAP ${playerLap()} / ${LAPS}`, 46, 106, 24, '#aee9ff');
  // race progress dots
  rr(22, 134, 252, 30, 15, 'rgba(24,16,48,.55)');
  const total = LAPS * trackLength;
  for (const r of rivals) {
    ctx.fillStyle = r.body;
    ctx.beginPath(); ctx.arc(40 + clamp(r.progress / total, 0, 1) * 216, 149, 6, 0, 6.29); ctx.fill();
  }
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#e63b4e'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(40 + clamp(player.progress / total, 0, 1) * 216, 149, 8, 0, 6.29); ctx.fill(); ctx.stroke();
  text('🏁', 262, 149, 17, '#fff', 'center');

  // time + coins, top right
  rr(W - 274, 20, 252, 104, 18, 'rgba(24,16,48,.66)');
  text(fmtTime(raceTime), W - 44, 52, 38, '#fff', 'right');
  text('BEST ' + fmtTime(player.bestLap), W - 44, 88, 19, 'rgba(255,255,255,.78)', 'right');
  text('¢ ' + player.coins, W - 44, 112, 21, '#ffd23f', 'right');

  // minimap, right middle
  const mx = W - 150, my = 150;
  rr(mx - 14, my - 12, 128, 128, 16, 'rgba(24,16,48,.5)');
  ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
  ctx.beginPath();
  mapPts.forEach((p, i) => i ? ctx.lineTo(mx + p[0], my + p[1]) : ctx.moveTo(mx + p[0], my + p[1]));
  ctx.closePath(); ctx.stroke();
  const dot = (progress, color, r) => {
    const idx = Math.floor((((progress % trackLength) + trackLength) % trackLength) / SEG) % segments.length;
    ctx.fillStyle = color; ctx.beginPath();
    ctx.arc(mx + mapPts[idx][0], my + mapPts[idx][1], r, 0, 6.29); ctx.fill();
  };
  for (const r of rivals) dot(r.progress, r.body, 4.5);
  dot(player.progress, '#ffffff', 6.5);

  // item slot, bottom left
  rr(26, H - 128, 104, 104, 20, 'rgba(24,16,48,.7)');
  ctx.strokeStyle = player.item ? player.item.color : 'rgba(255,255,255,.3)';
  ctx.lineWidth = 4; ctx.beginPath(); ctx.roundRect(26, H - 128, 104, 104, 20); ctx.stroke();
  if (player.itemRoll > 0) {
    const spin = ITEMS[Math.floor(performance.now() / 90) % ITEMS.length];
    text(spin.icon, 78, H - 82, 54, spin.color, 'center');
    text('ROLLING…', 78, H - 40, 15, '#fff', 'center');
  } else if (player.item) {
    text(player.item.icon, 78, H - 86, 56, player.item.color, 'center');
    text(player.item.label.split(' ')[0], 78, H - 52, 16, '#fff', 'center');
    text('[SPACE]', 78, H - 34, 13, 'rgba(255,255,255,.65)', 'center');
  } else {
    text('★', 78, H - 84, 44, 'rgba(255,255,255,.35)', 'center');
    text('NO ITEM', 78, H - 42, 15, 'rgba(255,255,255,.6)', 'center');
  }
  if (player.shieldT > 0) text('◎ ' + player.shieldT.toFixed(0) + 's', 78, H - 146, 20, '#6ee7ff', 'center');
  if (player.magnetT > 0) text('◉ ' + player.magnetT.toFixed(0) + 's', 78, H - 172, 20, '#ffb340', 'center');

  // speed, bottom right
  const kmh = Math.round(player.speed / MAX_SPEED * 148);
  rr(W - 216, H - 128, 190, 104, 20, 'rgba(24,16,48,.7)');
  text(String(kmh), W - 76, H - 84, 56, player.boostT > 0 ? '#ffd23f' : '#fff', 'right');
  text('km/h', W - 44, H - 44, 19, 'rgba(255,255,255,.75)', 'right');
  // drift charge bar
  if (player.driftCharge > 0) {
    rr(W / 2 - 110, H - 44, 220, 14, 7, 'rgba(24,16,48,.6)');
    rr(W / 2 - 106, H - 41, 212 * clamp(player.driftCharge / 1.2, 0, 1), 8, 4,
      player.driftCharge > 0.55 ? '#6ee7ff' : '#ffd23f');
    text('DRIFT', W / 2, H - 62, 16, '#fff', 'center');
  }

  if (msgT > 0 && message) {
    ctx.globalAlpha = clamp(msgT, 0, 1);
    text(message, W / 2, 118, 40, '#fff8d6', 'center');
    ctx.globalAlpha = 1;
  }
  if (state === 'countdown') {
    const n = Math.ceil(countdown);
    const frac = countdown - Math.floor(countdown);
    ctx.save(); ctx.translate(W / 2, 300); ctx.scale(1 + (1 - frac) * 0.25, 1 + (1 - frac) * 0.25);
    text(String(n), 0, 0, 150, '#ffd23f', 'center');
    ctx.restore();
    text('ON THE GRID — 8 KARTS, 3 LAPS', W / 2, 420, 28, '#fff', 'center');
    // start lights
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < 4 - n ? '#ff4757' : 'rgba(255,255,255,.25)';
      ctx.beginPath(); ctx.arc(W / 2 - 52 + i * 52, 196, 19, 0, 6.29); ctx.fill();
    }
  }
  if (paused) {
    ctx.fillStyle = 'rgba(16,10,36,.55)'; ctx.fillRect(0, 0, W, H);
    text('PAUSED', W / 2, H / 2 - 20, 64, '#fff', 'center');
    text('P to resume · R to restart · M mute', W / 2, H / 2 + 36, 24, '#d9d4ff', 'center');
  }
  if (state === 'menu') drawMenu();
  if (state === 'finished') drawResults();
}

function drawMenu() {
  ctx.fillStyle = 'rgba(18,10,42,.42)'; ctx.fillRect(0, 0, W, H);
  text('🏮 LANTERN DRIFT GP 🏁', W / 2, 128, 74, '#ffd98a', 'center');
  text('8 karts · 3 laps · item crates · drift boosts · one sunset harbour circuit', W / 2, 182, 25, '#fff', 'center');
  rr(W / 2 - 330, 216, 660, 196, 22, 'rgba(24,16,48,.78)');
  const lines = [
    ['↑ / W', 'accelerate'], ['← → / A D', 'steer'], ['↓ / S', 'brake'],
    ['SHIFT + steer', 'drift — release for a boost'], ['SPACE', 'use item (⚡ boost · ◎ shield · ● slick · ◉ magnet)'],
    ['P pause · M mute · R restart', 'mouse / touch buttons work too'],
  ];
  lines.forEach((l, i) => {
    text(l[0], W / 2 - 300, 248 + i * 29, 21, '#ffd23f');
    text(l[1], W / 2 - 70, 248 + i * 29, 21, '#f2efff');
  });
  const pulse = 1 + Math.sin(performance.now() / 260) * 0.03;
  ctx.save(); ctx.translate(W / 2, 478); ctx.scale(pulse, pulse);
  rr(-220, -34, 440, 68, 34, '#e63b4e');
  text('PRESS ENTER TO RACE', 0, 2, 30, '#fff', 'center');
  ctx.restore();
  text('Grab ★ crates for items, ¢ coins for speed. Finish first!', W / 2, 548, 23, '#ffe9c9', 'center');
}

function drawResults() {
  const pos = playerPos();
  rr(W / 2 - 300, 92, 600, 470, 26, 'rgba(22,14,46,.88)');
  text(pos === 1 ? '🏆 CHAMPION!' : '🏁 FINISH — P' + pos, W / 2, 142, 52, pos === 1 ? '#ffd23f' : '#fff', 'center');
  text(`Your time ${fmtTime(player.finishTime)} · best lap ${fmtTime(player.bestLap)} · ¢ ${player.coins}`,
    W / 2, 188, 22, '#d9d4ff', 'center');
  standings().forEach((s, i) => {
    const y = 232 + i * 38;
    if (s.you) rr(W / 2 - 262, y - 17, 524, 34, 10, 'rgba(230,59,78,.5)');
    text('P' + (i + 1), W / 2 - 240, y, 24, i === 0 ? '#ffd23f' : '#fff');
    text(s.name, W / 2 - 170, y, 24, s.you ? '#ffe9c9' : '#f2efff');
    text(s.finished ? fmtTime(s.finishTime) : 'racing…', W / 2 + 240, y, 22, 'rgba(255,255,255,.85)', 'right');
  });
  text('Press R or click to race again', W / 2, 578, 24, '#aee9ff', 'center');
}

/* ---------------- main loop + screenshot scenes ---------------- */
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
  update(dt); render();
  requestAnimationFrame(frame);
}

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot) {
  // deterministic scenes rendered by the game's own code for screenshots
  resetRace();
  if (shot === 'grid') {
    state = 'countdown'; countdown = 2.4;
    rivals.forEach((r, i) => { r.progress = 2900 - i * 270; r.x = i % 2 ? -0.44 : 0.44; });
    player.progress = 0; player.x = 0; say('', 0);
  } else if (shot === 'race') {
    state = 'race'; raceTime = 41.6;
    player.progress = trackLength + 26000; player.x = -0.18; player.speed = 10400;
    player.item = ITEMS[0]; player.coins = 9; player.bestLap = 38.4;
    rivals.forEach((r, i) => {
      r.progress = player.progress + [5200, 2600, -900, -2400, -4200, -6500, -9000][i];
      r.x = [-0.4, 0.38, 0.45, -0.5, 0.1, -0.2, 0.55][i];
    });
    say('LAP 2 / 3', 3);
  } else if (shot === 'item') {
    state = 'race'; raceTime = 63.2;
    // park just before an item-crate row so crates fill the road ahead
    const row = segments.find(s => s.item && s.index > 200);
    player.progress = trackLength + row.index * SEG - 5200;
    player.x = 0.05; player.speed = 14200; player.boostT = 2; player.shieldT = 6;
    player.item = ITEMS[2]; player.coins = 17; player.bestLap = 37.9;
    rivals.forEach((r, i) => {
      r.progress = player.progress + [1500, -700, 3400, -2600, 6200, -5200, 8800][i];
      r.x = [0.42, -0.48, -0.3, 0.3, 0.05, -0.1, -0.55][i];
    });
    slicks.push({ progress: player.progress - 1500, x: -0.35, life: 9 });
    say('⚡ SPARK BOOST!', 3);
  } else if (shot === 'finish') {
    state = 'race'; raceTime = 112.4;
    player.progress = LAPS * trackLength - 2600; player.x = 0; player.speed = 11200;
    player.coins = 23; player.bestLap = 36.8;
    rivals.forEach((r, i) => {
      r.progress = player.progress - 2600 - i * 2100;
      r.x = [0.45, -0.42, 0.15, -0.15, 0.55, -0.55, 0][i];
    });
    finishPlayer(); state = 'finished'; say('🏆 YOU WIN!', 4);
    for (const c of confetti) c.y = Math.random() * 420;
  }
  render();
  document.title = 'shot-' + shot;
} else if (params.get('test')) {
  // headless self-test: autopilot a full race, report in the title
  resetRace(); state = 'race';
  let steps = 0;
  while (!player.finished && steps < 60 * 240) {
    keys.ArrowUp = true;
    const seg = segAt(player.progress + 2400);
    keys.ArrowLeft = seg.curve > 1.6 || player.x > 0.55;
    keys.ArrowRight = seg.curve < -1.6 || player.x < -0.55;
    if (player.item && steps % 90 === 0) useItem();
    update(1 / 60); steps++;
  }
  render();
  document.title = `TEST finished=${player.finished} pos=${playerPos()} time=${raceTime.toFixed(1)} coins=${player.coins} laps=${playerLap()}`;
  const div = document.createElement('div'); div.id = 'test-result'; div.textContent = document.title;
  document.body.appendChild(div);
} else {
  requestAnimationFrame(frame);
}
window.__kart = { get state() { return state; }, player, rivals, trackLength, segments: segments.length };
