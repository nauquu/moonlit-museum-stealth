'use strict';
/* Moonlit Museum — a tiny stealth heist.
   Slip through three moonlit museum halls, lift the Star Sapphire,
   and reach the garden door unseen. Guards patrol with sweeping
   flashlight cones; crates and statues break their line of sight.
   Walk softly (Shift) to stay quiet, or toss a pebble (mouse click)
   to pull a guard's gaze away. Get fully spotted and the alarm ends
   the night. Original code, art and sound; no libraries, no network. */

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 960, H = 640;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // start | play | end — deterministic poses for screenshots

// ---------- tiny synth ----------
let AC = null;
function beep(freq, dur, type, gain, slideTo) {
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(gain || 0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur);
  } catch (e) { /* sound is optional */ }
}
const sfx = {
  step: () => beep(90 + Math.random() * 30, 0.05, 'triangle', 0.012),
  pebble: () => beep(1400, 0.09, 'sine', 0.04, 700),
  gem: () => { beep(880, 0.12, 'sine', 0.05); setTimeout(() => beep(1320, 0.18, 'sine', 0.05), 90); },
  alarm: () => { beep(660, 0.35, 'square', 0.05, 440); setTimeout(() => beep(660, 0.35, 'square', 0.05, 440), 380); },
  win: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.25, 'sine', 0.05), i * 140)),
  door: () => beep(196, 0.3, 'triangle', 0.05, 147),
};

// ---------- level data ----------
// walls/crates: [x,y,w,h]; guards: patrol waypoints; decor: paintings & statues
const LEVELS = [
  {
    name: 'Hall of Portraits', sub: 'Lift the Star Sapphire. Leave no shadow behind.',
    player: [70, 560], gem: [855, 105], exit: [888, 548],
    walls: [[0,0,960,26],[0,614,960,26],[0,0,26,640],[934,0,26,640],
            [250,150,26,300],[250,150,330,26],[580,150,26,240],[580,390,300,26]],
    crates: [[140,300,64,64],[420,300,64,64],[700,240,64,64],[380,500,64,64],[720,480,64,64]],
    guards: [
      { path: [[150,110],[500,110],[500,80],[150,80]], speed: 52 },
      { path: [[820,470],[640,470],[640,540],[820,540]], speed: 46 },
    ],
    paintings: [[90,34],[300,34],[520,34],[740,34],[40,220],[40,420]],
    lasers: [[790,176,922,176]], fuse: [700,548],
  },
  {
    name: 'The Sculpture Wing', sub: 'Three flashlights. One sapphire. Soft shoes.',
    player: [70, 90], gem: [480, 320], exit: [888, 560],
    walls: [[0,0,960,26],[0,614,960,26],[0,0,26,640],[934,0,26,640],
            [180,180,420,26],[180,180,26,260],[760,180,26,300],[360,440,420,26]],
    crates: [[300,300,64,64],[590,300,64,64],[120,470,64,64],[830,90,64,64],[470,520,64,64]],
    guards: [
      { path: [[120,300],[120,540],[300,540]], speed: 55 },
      { path: [[850,300],[850,120],[640,120]], speed: 58 },
      { path: [[420,250],[560,250],[560,400],[420,400]], speed: 48 },
    ],
    paintings: [[200,34],[460,34],[720,34],[40,300],[890,300]],
    lasers: [[392,252,568,252],[392,392,568,392]], fuse: [112,150],
  },
  {
    name: 'The Vault Gallery', sub: 'The last hall. Every cone is a question.',
    player: [480, 575], gem: [480, 92], exit: [70, 560],
    walls: [[0,0,960,26],[0,614,960,26],[0,0,26,640],[934,0,26,640],
            [150,140,260,26],[550,140,260,26],[150,140,26,220],[784,140,26,220],
            [330,330,300,26],[330,330,26,180],[604,330,26,180]],
    crates: [[230,450,64,64],[660,450,64,64],[440,220,80,64],[90,300,64,64],[806,300,64,64]],
    guards: [
      { path: [[110,90],[850,90]], speed: 62 },
      { path: [[250,270],[710,270]], speed: 56 },
      { path: [[480,540],[200,540],[200,430]], speed: 52 },
      { path: [[760,540],[760,430],[860,430]], speed: 50 },
    ],
    paintings: [[120,34],[380,34],[640,34],[850,34],[40,180],[890,180]],
    lasers: [[384,186,576,186]], fuse: [858,548],
  },
];

// ---------- state ----------
let mode = 'title'; // title | play | caught | levelclear | win
let levelIdx = 0, L = null;
let player, guards, pebbles, particles, ripples, detection, hasGem, timeLeft, elapsed, msg, msgT;
let lasersOn = true, playerHidden = true, nearFuse = false;
let stats = { pebbles: 0, peakSeen: 0, totalTime: 0, disarmed: 0 };
const lightCv = document.createElement('canvas'); lightCv.width = W; lightCv.height = H;
const lctx = lightCv.getContext('2d');
let keys = {}, mouse = { x: W / 2, y: H / 2 };
let stepT = 0, shake = 0;

function loadLevel(i) {
  levelIdx = i; L = LEVELS[i];
  player = { x: L.player[0], y: L.player[1], r: 13, angle: -Math.PI / 2, sneak: false, moving: false };
  guards = L.guards.map(g => ({
    x: g.path[0][0], y: g.path[0][1], r: 14, path: g.path, wp: 1, speed: g.speed,
    angle: 0, state: 'patrol', tx: 0, ty: 0, wait: 0, alert: 0,
    lastKnownX: null, lastKnownY: null, lastKnownT: 0,
  }));
  pebbles = []; particles = []; ripples = []; detection = 0; hasGem = false;
  lasersOn = true; playerHidden = true; nearFuse = false;
  timeLeft = 150; elapsed = 0; msg = L.sub; msgT = 5;
}
loadLevel(0);
if (SHOT === 'start') { loadLevel(1); mode = 'title'; poseForShot(); }
if (SHOT === 'play' || SHOT === 'setup') { loadLevel(1); mode = 'play'; poseForShot('setup'); }
if (SHOT === 'climax') { loadLevel(1); mode = 'play'; poseForShot('climax'); }
if (SHOT === 'fuse') { loadLevel(1); mode = 'play'; poseForShot('fuse'); }
if (SHOT === 'end') { loadLevel(2); mode = 'win'; hasGem = true; poseForShot('end'); }

function poseForShot(kind) {
  // Staged compositions telling one story: Setup (hidden, lasers armed,
  // pebble clatter pulling a guard) -> Climax (sapphire lifted, lasers
  // disarmed, guards alerted, exit arrow) -> Fuse (at the fuse box) ->
  // Payoff (perfect heist panel with run stats).
  player.x = 446; player.y = 398; player.angle = -0.85; player.sneak = true;
  const poses = [[292, 266, 0.55, 0.68], [668, 168, 2.55, 0.34], [486, 478, -1.57, 0.12], [760, 430, 3.0, 0]];
  guards.forEach((g, i) => { const q = poses[i % poses.length];
    g.x = q[0]; g.y = q[1]; g.angle = q[2]; g.alert = q[3]; });
  detection = 0.70; timeLeft = 47; msg = 'Three flashlights. One sapphire. Soft shoes.'; msgT = 9;
  stats = { pebbles: 4, peakSeen: 0.70, totalTime: 214, disarmed: 2 };
  if (kind === 'setup') {
    player.x = 352; player.y = 372; player.angle = -0.5; player.sneak = true;
    playerHidden = true; detection = 0.08; timeLeft = 96; lasersOn = true; hasGem = false;
    guards[0].x = 252; guards[0].y = 392; guards[0].angle = 2.35; guards[0].alert = 0.42;
    guards[0].state = 'investigate';
    guards[0].lastKnownX = 238; guards[0].lastKnownY = 512; guards[0].lastKnownT = 3;
    guards[1].alert = 0.1; guards[2].alert = 0.25;
    msg = 'Hidden. The pebble clatter pulls the guard away.'; msgT = 9;
  }
  if (kind === 'climax') {
    hasGem = true; lasersOn = false; playerHidden = false;
    player.x = 618; player.y = 472; player.angle = 0.45; player.sneak = false;
    detection = 0.62; timeLeft = 38;
    guards[0].alert = 0.95; guards[1].alert = 0.8; guards[2].alert = 0.66;
    guards[2].x = 500; guards[2].y = 478; guards[2].angle = -0.9;
    guards[2].lastKnownX = 512; guards[2].lastKnownY = 404; guards[2].lastKnownT = 2.4;
    msg = 'Sapphire lifted — lasers disarmed. Run for the garden door!'; msgT = 9;
  }
  if (kind === 'fuse') {
    player.x = 152; player.y = 172; player.angle = -2.35; player.sneak = true;
    playerHidden = true; detection = 0.05; timeLeft = 112; lasersOn = false; hasGem = false;
    nearFuse = true;
    guards[0].x = 120; guards[0].y = 360; guards[0].angle = 1.35; guards[0].alert = 0.3;
    guards[0].lastKnownX = 150; guards[0].lastKnownY = 470; guards[0].lastKnownT = 2;
    msg = 'Fuse box cut — the laser tripwires go dark.'; msgT = 9;
  }
  pebbles = [{ x0: 446, y0: 398, x1: 640, y1: 520, x: 548, y: 462, t: 0.52, flying: true, ring: 0 },
             { x: 238, y: 512, flying: false, ring: 0.35 }];
  ripples = [{ x: 238, y: 512, r: 26, a: 0.75 }, { x: 446, y: 398, r: 18, a: 0.4 }];
  // dust motes suspended inside each flashlight beam
  guards.forEach((g, gi) => { for (let i = 0; i < 26; i++) {
    const d = 34 + ((i * 53 + gi * 29) % 185), a = g.angle + (((i * 37) % 90) / 90 - 0.5) * 0.92;
    particles.push({ x: g.x + Math.cos(a) * d, y: g.y + Math.sin(a) * d,
      vx: 2 - (i % 5), vy: -3 - (i % 4), life: 2.4, r: 1.5, color: 'rgba(255,232,180,0.85)' }); } });
  // sapphire sparkles
  for (let i = 0; i < 22; i++) { const a = i * 2.399, d = 14 + (i * 17) % 52;
    particles.push({ x: L.gem[0] + Math.cos(a) * d, y: L.gem[1] - 16 + Math.sin(a) * d * 0.7,
      vx: Math.cos(a) * 7, vy: -8 - (i % 6), life: 2.2, r: 1.9, color: '#aee6ff' }); }
  if (mode === 'win') for (let i = 0; i < 70; i++) { const a = i * 2.399, d = 30 + (i * 41) % 300;
    particles.push({ x: W / 2 + Math.cos(a) * d, y: 300 + Math.sin(a) * d * 0.55,
      vx: Math.cos(a) * 16, vy: -14 - (i % 9), life: 2.6, r: 2.1,
      color: ['#7fd4ff', '#f5d97a', '#bfe9ff'][i % 3] }); }
}

// ---------- geometry ----------
function segHitsRect(x1, y1, x2, y2, r) {
  // sample-free segment vs AABB (slab test)
  const dx = x2 - x1, dy = y2 - y1;
  let tmin = 0, tmax = 1;
  const slabs = [[x1, dx, r[0], r[0] + r[2]], [y1, dy, r[1], r[1] + r[3]]];
  for (const [p, d, lo, hi] of slabs) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; }
    else {
      let t1 = (lo - p) / d, t2 = (hi - p) / d;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
  }
  return tmax > 0.02 && tmin < 0.98;
}
function losBlocked(x1, y1, x2, y2) {
  for (const r of L.walls) if (segHitsRect(x1, y1, x2, y2, r)) return true;
  for (const r of L.crates) if (segHitsRect(x1, y1, x2, y2, r)) return true;
  return false;
}
function collide(e) {
  for (const r of [...L.walls, ...L.crates]) {
    const cx = Math.max(r[0], Math.min(e.x, r[0] + r[2]));
    const cy = Math.max(r[1], Math.min(e.y, r[1] + r[3]));
    const dx = e.x - cx, dy = e.y - cy, d2 = dx * dx + dy * dy;
    if (d2 < e.r * e.r && d2 > 0.0001) {
      const d = Math.sqrt(d2);
      e.x = cx + dx / d * e.r; e.y = cy + dy / d * e.r;
    } else if (d2 <= 0.0001) { e.y = r[1] - e.r; }
  }
}
function segmentsCross(ax, ay, bx, by, cx, cy, dx, dy) {
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(d) < 1e-9) return false;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return t > 0 && t < 1 && u > 0 && u < 1;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

// ---------- update ----------
function update(dt) {
  if (mode !== 'play') { updateParticles(dt); return; }
  elapsed += dt; stats.totalTime += dt; timeLeft -= dt; msgT -= dt;
  const prevX = player.x, prevY = player.y;
  if (timeLeft <= 0) { mode = 'caught'; sfx.alarm(); msg = 'Dawn broke over the museum.'; return; }

  // player movement (WASD / arrows, Shift = sneak)
  let mx = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
  let my = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
  player.sneak = !!(keys.shift);
  player.moving = !!(mx || my);
  if (player.moving) {
    const len = Math.hypot(mx, my), sp = player.sneak ? 92 : 178;
    player.x += mx / len * sp * dt; player.y += my / len * sp * dt;
    player.angle = Math.atan2(my, mx);
    collide(player);
    stepT -= dt;
    if (stepT <= 0) { stepT = player.sneak ? 0.42 : 0.26;
      if (!player.sneak) { sfx.step(); ripples.push({ x: player.x, y: player.y, r: 6, a: 0.55 }); } }
  }

  // laser tripwires: crossing an armed beam spikes detection and turns heads
  if (lasersOn && (player.x !== prevX || player.y !== prevY)) {
    for (const b of L.lasers) {
      if (segmentsCross(prevX, prevY, player.x, player.y, b[0], b[1], b[2], b[3])) {
        detection = Math.min(1, detection + 0.34); sfx.alarm();
        msg = 'Laser tripwire! Every head turns.'; msgT = 3;
        for (const g of guards) { g.state = 'investigate'; g.tx = player.x; g.ty = player.y; g.wait = 0;
          g.lastKnownX = player.x; g.lastKnownY = player.y; g.lastKnownT = 4; }
      }
    }
  }
  // fuse box: press E beside it to cut power to the tripwires
  nearFuse = Math.hypot(player.x - L.fuse[0], player.y - L.fuse[1]) < 46;
  if (nearFuse && lasersOn && keys.e) {
    lasersOn = false; stats.disarmed++; sfx.door(); burst(L.fuse[0], L.fuse[1], '#f5d97a');
    msg = 'Fuse cut — laser tripwires disarmed.'; msgT = 4;
  }

  // guards
  let seen = 0;
  for (const g of guards) {
    if (g.wait > 0) { g.wait -= dt; }
    else {
      const target = g.state === 'investigate' ? [g.tx, g.ty] : g.path[g.wp];
      const dx = target[0] - g.x, dy = target[1] - g.y, d = Math.hypot(dx, dy);
      const want = Math.atan2(dy, dx);
      g.angle += Math.max(-2.4 * dt, Math.min(2.4 * dt, angDiff(want, g.angle)));
      if (d < 8) {
        if (g.state === 'investigate') { g.state = 'patrol'; g.wait = 1.6; }
        else { g.wp = (g.wp + 1) % g.path.length; g.wait = 0.7; }
      } else {
        const sp = g.state === 'investigate' ? g.speed * 1.5 : g.speed;
        g.x += Math.cos(g.angle) * sp * dt; g.y += Math.sin(g.angle) * sp * dt;
        collide(g);
      }
    }
    // vision: cone + line of sight; sneaking shrinks the effective range
    const d = dist(g, player);
    const range = player.sneak ? 165 : 235;
    const inCone = Math.abs(angDiff(Math.atan2(player.y - g.y, player.x - g.x), g.angle)) < 0.52;
    const visible = d < range && (inCone || d < 34) && !losBlocked(g.x, g.y, player.x, player.y);
    // hearing: loud footsteps nearby turn a guard's head
    if (!visible && player.moving && !player.sneak && d < 95 && !losBlocked(g.x, g.y, player.x, player.y)) {
      g.angle += Math.max(-3 * dt, Math.min(3 * dt, angDiff(Math.atan2(player.y - g.y, player.x - g.x), g.angle)));
    }
    g.alert = Math.max(0, Math.min(1, g.alert + (visible ? dt * (1.6 - d / range) : -dt * 0.55)));
    if (visible) { seen = Math.max(seen, g.alert);
      g.lastKnownX = player.x; g.lastKnownY = player.y; g.lastKnownT = 4; }
    else if (g.lastKnownT > 0) g.lastKnownT -= dt;
    if (d < 30) { detection = 1; }
  }
  playerHidden = seen === 0;
  detection = Math.max(0, Math.min(1, detection + (seen > 0 ? dt * 0.85 * seen + dt * 0.25 : -dt * 0.5)));
  stats.peakSeen = Math.max(stats.peakSeen, detection);
  if (detection > 0.68) shake = Math.max(shake, (detection - 0.68) * 14);
  if (detection >= 1) { mode = 'caught'; shake = 12; sfx.alarm(); return; }

  // pebbles
  for (const p of pebbles) {
    if (p.flying) {
      p.t += dt * 2.6;
      p.x = p.x0 + (p.x1 - p.x0) * p.t; p.y = p.y0 + (p.y1 - p.y0) * p.t;
      particles.push({ x: p.x, y: p.y - Math.sin(p.t * Math.PI) * 26, vx: 0, vy: 6, life: 0.45, r: 1.7, color: 'rgba(207,214,242,0.8)' });
      if (p.t >= 1) {
        p.flying = false; p.ring = 0; sfx.pebble(); ripples.push({ x: p.x, y: p.y, r: 8, a: 0.9 });
        for (const g of guards) {
          if (Math.hypot(g.x - p.x, g.y - p.y) < 300) {
            g.state = 'investigate'; g.tx = p.x; g.ty = p.y; g.wait = 0;
          }
        }
      }
    } else p.ring += dt;
  }
  pebbles = pebbles.filter(p => p.flying || p.ring < 1.2);

  // gem & exit
  if (!hasGem && Math.hypot(player.x - L.gem[0], player.y - L.gem[1]) < 30) {
    hasGem = true; sfx.gem(); msg = 'The Star Sapphire is yours. Now — the garden door.'; msgT = 4;
    burst(L.gem[0], L.gem[1], '#7fd4ff');
  }
  if (Math.hypot(player.x - L.exit[0], player.y - L.exit[1]) < 34) {
    if (hasGem) {
      sfx.door();
      if (levelIdx === LEVELS.length - 1) { mode = 'win'; sfx.win(); }
      else { mode = 'levelclear'; }
    } else if (msgT <= 0) { msg = 'Not without the sapphire.'; msgT = 2.5; }
  }
  updateParticles(dt);
  if (Math.random() < dt * 6) particles.push({
    x: 60 + Math.random() * 840, y: 60 + Math.random() * 520,
    vx: 0, vy: -5 - Math.random() * 8, life: 3, r: 1.4,
  });
  for (const g of guards) if (Math.random() < dt * 22) { // dust drifting in the beam
    const d = 30 + Math.random() * 195, a = g.angle + (Math.random() - 0.5) * 0.95;
    particles.push({ x: g.x + Math.cos(a) * d, y: g.y + Math.sin(a) * d,
      vx: (Math.random() - 0.5) * 7, vy: -3 - Math.random() * 5, life: 1.6, r: 1.4,
      color: 'rgba(255,232,180,0.8)' });
  }
  if (!hasGem && Math.random() < dt * 14) { const a = Math.random() * 6.283, d = 12 + Math.random() * 46;
    particles.push({ x: L.gem[0] + Math.cos(a) * d, y: L.gem[1] - 16 + Math.sin(a) * d * 0.7,
      vx: Math.cos(a) * 8, vy: -9 - Math.random() * 8, life: 1.1, r: 1.8, color: '#aee6ff' }); }
  for (const r of ripples) { r.r += dt * 58; r.a -= dt * 0.85; }
  ripples = ripples.filter(r => r.a > 0);
}
function burst(x, y, color) {
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2, s = 30 + Math.random() * 90;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.9, r: 2.2, color });
  }
}
function updateParticles(dt) {
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  particles = particles.filter(p => p.life > 0);
}

// ---------- drawing ----------
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function drawFloor() {
  const g = ctx.createRadialGradient(W / 2, H / 2, 120, W / 2, H / 2, 720);
  g.addColorStop(0, '#232c4e'); g.addColorStop(1, '#121830');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // checker marble
  for (let y = 0; y < H / 64; y++) for (let x = 0; x < W / 64; x++) {
    if ((x + y) % 2) { ctx.fillStyle = 'rgba(255,255,255,0.035)'; ctx.fillRect(x * 64, y * 64, 64, 64); }
  }
  // moonlight pools from skylights
  for (const [x, y, r] of [[240, 180, 190], [700, 420, 220], [520, 120, 150]]) {
    const mg = ctx.createRadialGradient(x, y, 10, x, y, r);
    mg.addColorStop(0, 'rgba(170,200,255,0.14)'); mg.addColorStop(1, 'rgba(170,200,255,0)');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  // red carpet
  ctx.fillStyle = 'rgba(122,30,48,0.55)';
  ctx.fillRect(430, 26, 100, 588);
  ctx.strokeStyle = 'rgba(230,190,110,0.5)'; ctx.lineWidth = 2;
  ctx.strokeRect(438, 34, 84, 572);
}
function drawPaintings() {
  for (const [x, y] of L.paintings) {
    ctx.fillStyle = '#8a6a2f'; ctx.fillRect(x, y, 54, 40);
    ctx.fillStyle = '#c9a44e'; ctx.fillRect(x + 3, y + 3, 48, 34);
    const hues = ['#31456e', '#5e2f4e', '#2f5e50', '#6e4a31'];
    ctx.fillStyle = hues[(x + y) % hues.length]; ctx.fillRect(x + 7, y + 7, 40, 26);
    ctx.fillStyle = 'rgba(240,230,200,0.8)';
    ctx.beginPath(); ctx.arc(x + 27, y + 17, 6, 0, 7); ctx.fill(); // moon in every painting
    ctx.fillStyle = 'rgba(20,24,48,0.85)';
    ctx.beginPath(); ctx.moveTo(x + 7, y + 33); ctx.lineTo(x + 22, y + 20);
    ctx.lineTo(x + 34, y + 33); ctx.closePath(); ctx.fill();
  }
}
function drawWallsAndCrates() {
  for (const r of L.walls) {
    ctx.fillStyle = '#39406e'; ctx.fillRect(r[0], r[1], r[2], r[3]);
    ctx.fillStyle = '#4a5390'; ctx.fillRect(r[0], r[1], r[2], 5);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(r[0], r[1] + r[3] - 5, r[2], 5);
  }
  for (const r of L.crates) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(r[0] + r[2] / 2, r[1] + r[3] + 6, r[2] / 2, 9, 0, 0, 7); ctx.fill();
    const g = ctx.createLinearGradient(r[0], r[1], r[0], r[1] + r[3]);
    g.addColorStop(0, '#7d5a33'); g.addColorStop(1, '#5d4122');
    ctx.fillStyle = g; roundRect(r[0], r[1], r[2], r[3], 5); ctx.fill();
    ctx.strokeStyle = '#3f2c14'; ctx.lineWidth = 3; ctx.stroke();
    ctx.strokeStyle = 'rgba(63,44,20,0.7)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(r[0] + 4, r[1] + 4); ctx.lineTo(r[0] + r[2] - 4, r[1] + r[3] - 4);
    ctx.moveTo(r[0] + r[2] - 4, r[1] + 4); ctx.lineTo(r[0] + 4, r[1] + r[3] - 4);
    ctx.stroke();
  }
}
function conePath(g, range, c) {
  c = c || ctx;
  // flashlight cone clipped by walls/crates via ray fan
  c.beginPath(); c.moveTo(g.x, g.y);
  const rays = 36, half = 0.52;
  for (let i = 0; i <= rays; i++) {
    const a = g.angle - half + (2 * half * i) / rays;
    let d = range;
    for (let s = 12; s < range; s += 10) {
      const px = g.x + Math.cos(a) * s, py = g.y + Math.sin(a) * s;
      let hit = false;
      for (const r of [...L.walls, ...L.crates]) {
        if (px > r[0] && px < r[0] + r[2] && py > r[1] && py < r[1] + r[3]) { hit = true; break; }
      }
      if (hit) { d = s; break; }
    }
    c.lineTo(g.x + Math.cos(a) * d, g.y + Math.sin(a) * d);
  }
  c.closePath();
}
function drawLasersAndFuse(t) {
  const [fx, fy] = L.fuse;
  // power wire from the fuse box to every laser emitter: the causal link
  ctx.strokeStyle = lasersOn ? 'rgba(245,180,80,0.75)' : 'rgba(120,130,160,0.4)';
  ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
  for (const b of L.lasers) {
    ctx.beginPath(); ctx.moveTo(fx, fy);
    ctx.lineTo(b[0], fy); ctx.lineTo(b[0], b[1]); ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const b of L.lasers) {
    for (const [ex, ey] of [[b[0], b[1]], [b[2], b[3]]]) {
      ctx.fillStyle = '#39406e'; roundRect(ex - 7, ey - 7, 14, 14, 3); ctx.fill();
      ctx.fillStyle = lasersOn ? '#ff5a46' : '#5a6488';
      ctx.beginPath(); ctx.arc(ex, ey, 3.6, 0, 7); ctx.fill();
    }
    if (lasersOn) {
      const pulse = 0.65 + Math.sin(t * 9) * 0.35;
      ctx.strokeStyle = `rgba(255,60,45,${0.35 * pulse})`; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(b[2], b[3]); ctx.stroke();
      ctx.strokeStyle = `rgba(255,120,100,${0.95 * pulse})`; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(b[2], b[3]); ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(150,160,190,0.28)'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 7]);
      ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(b[2], b[3]); ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  // fuse box with a lightning badge
  ctx.fillStyle = '#2c3a6e'; roundRect(fx - 17, fy - 21, 34, 42, 5); ctx.fill();
  ctx.strokeStyle = lasersOn ? '#f5b450' : '#7fd4a8'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = lasersOn ? '#ffd97a' : '#7fd4a8';
  ctx.beginPath();
  ctx.moveTo(fx + 3, fy - 14); ctx.lineTo(fx - 6, fy + 2); ctx.lineTo(fx - 1, fy + 2);
  ctx.lineTo(fx - 3, fy + 14); ctx.lineTo(fx + 7, fy - 3); ctx.lineTo(fx + 1, fy - 3);
  ctx.closePath(); ctx.fill();
  ctx.font = 'bold 11px Georgia'; ctx.textAlign = 'center';
  ctx.fillStyle = lasersOn ? '#ffd97a' : '#7fd4a8';
  ctx.fillText(lasersOn ? 'FUSE · LASERS ARMED' : 'FUSE CUT · DISARMED', fx, fy + 36);
  if (nearFuse && lasersOn && mode === 'play') {
    ctx.fillStyle = 'rgba(10,14,34,0.85)'; roundRect(fx - 78, fy - 58, 156, 26, 8); ctx.fill();
    ctx.fillStyle = '#f5d97a'; ctx.font = 'bold 13px Georgia';
    ctx.fillText('Press E — cut the fuse', fx, fy - 41);
  }
}
function drawLastKnownMarkers() {
  for (const g of guards) {
    if (g.lastKnownX == null || g.lastKnownT <= 0 || g.alert < 0.15) continue;
    const a = Math.min(0.85, g.lastKnownT / 3);
    ctx.strokeStyle = `rgba(255,180,80,${a})`; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(g.lastKnownX, g.lastKnownY); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(g.lastKnownX, g.lastKnownY, 13, 0, 7); ctx.stroke();
    ctx.fillStyle = `rgba(255,180,80,${a})`; ctx.font = 'bold 12px Georgia'; ctx.textAlign = 'center';
    ctx.fillText('last seen?', g.lastKnownX, g.lastKnownY - 18);
  }
}
function drawObjectiveArrow(t) {
  if (mode !== 'play') return;
  const target = hasGem ? L.exit : L.gem;
  const a = Math.atan2(target[1] - player.y, target[0] - player.x);
  const bob = Math.sin(t * 4) * 3;
  const x = player.x + Math.cos(a) * (34 + bob), y = player.y + Math.sin(a) * (34 + bob);
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  ctx.fillStyle = hasGem ? 'rgba(127,255,170,0.95)' : 'rgba(127,212,255,0.95)';
  ctx.beginPath(); ctx.moveTo(11, 0); ctx.lineTo(-7, -7); ctx.lineTo(-3, 0); ctx.lineTo(-7, 7);
  ctx.closePath(); ctx.fill(); ctx.restore();
  ctx.font = 'bold 11px Georgia'; ctx.textAlign = 'center';
  ctx.fillStyle = hasGem ? '#7fffb0' : '#7fd4ff';
  ctx.fillText(hasGem ? 'EXIT' : 'SAPPHIRE', x, y - 14);
}
function drawGuard(g) {
  const range = 235;
  const alert = g.alert;
  conePath(g, range);
  const cg = ctx.createRadialGradient(g.x, g.y, 10, g.x, g.y, range);
  const warm = alert > 0.55 ? '255,90,70' : alert > 0.15 ? '255,180,80' : '255,224,150';
  cg.addColorStop(0, `rgba(${warm},0.42)`);
  cg.addColorStop(1, `rgba(${warm},0.02)`);
  ctx.fillStyle = cg; ctx.fill();
  // body: navy uniform, cap, flashlight
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(g.x, g.y + 13, 14, 6, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#2c3a6e';
  ctx.beginPath(); ctx.arc(g.x, g.y, 14, 0, 7); ctx.fill();
  ctx.strokeStyle = '#d8b25e'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = '#e8c39a';
  ctx.beginPath(); ctx.arc(g.x + Math.cos(g.angle) * 4, g.y + Math.sin(g.angle) * 4, 7.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#1d2750';
  ctx.beginPath(); ctx.arc(g.x + Math.cos(g.angle) * 2, g.y + Math.sin(g.angle) * 2, 8, g.angle + 2.2, g.angle + 4.1); ctx.fill();
  const fx = g.x + Math.cos(g.angle) * 17, fy = g.y + Math.sin(g.angle) * 17;
  ctx.fillStyle = '#f5d97a'; ctx.beginPath(); ctx.arc(fx, fy, 4, 0, 7); ctx.fill();
  if (alert > 0.12) {
    const hot = alert > 0.55, bob = Math.sin(performance.now() / 160) * 2;
    ctx.fillStyle = hot ? 'rgba(255,70,50,0.92)' : 'rgba(255,180,80,0.92)';
    ctx.beginPath(); ctx.arc(g.x, g.y - 30 + bob, 11, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(g.x - 4, g.y - 21 + bob); ctx.lineTo(g.x + 4, g.y - 21 + bob);
    ctx.lineTo(g.x, g.y - 14 + bob); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#1a1026'; ctx.font = 'bold 17px Georgia'; ctx.textAlign = 'center';
    ctx.fillText(hot ? '!' : '?', g.x, g.y - 24 + bob);
  }
}
function drawPlayer() {
  const p = player;
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 12, 13, 6, 0, 0, 7); ctx.fill();
  // cloak
  const g = ctx.createRadialGradient(p.x - 4, p.y - 5, 3, p.x, p.y, 16);
  g.addColorStop(0, '#3d4a7a'); g.addColorStop(1, '#141b38');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(p.x, p.y, p.sneak ? 12 : 13.5, 0, 7); ctx.fill();
  ctx.strokeStyle = '#8fa3e8'; ctx.lineWidth = 2; ctx.stroke();
  // hood + mask stripe
  ctx.fillStyle = '#0e1330';
  ctx.beginPath(); ctx.arc(p.x + Math.cos(p.angle) * 3, p.y + Math.sin(p.angle) * 3, 8, 0, 7); ctx.fill();
  ctx.fillStyle = '#e8c39a';
  ctx.beginPath(); ctx.arc(p.x + Math.cos(p.angle) * 6, p.y + Math.sin(p.angle) * 6, 4.6, 0, 7); ctx.fill();
  ctx.fillStyle = '#10142e';
  ctx.save();
  ctx.translate(p.x + Math.cos(p.angle) * 6, p.y + Math.sin(p.angle) * 6);
  ctx.rotate(p.angle); ctx.fillRect(-1, -4.6, 4, 9.2); ctx.restore();
  if (hasGem) {
    ctx.fillStyle = '#7fd4ff';
    ctx.save(); ctx.translate(p.x - Math.cos(p.angle) * 13, p.y - Math.sin(p.angle) * 13);
    ctx.rotate(0.78); ctx.fillRect(-4, -4, 8, 8); ctx.restore();
  }
  if (p.sneak) {
    ctx.fillStyle = 'rgba(180,205,255,0.85)'; ctx.font = 'italic 12px Georgia'; ctx.textAlign = 'center';
    ctx.fillText('softly…', p.x, p.y - 22);
  }
}
function drawGemAndExit(t) {
  const [gx, gy] = L.gem;
  if (!hasGem) {
    // pedestal + glass case + sapphire
    ctx.fillStyle = '#4a5390'; roundRect(gx - 24, gy - 6, 48, 34, 4); ctx.fill();
    ctx.fillStyle = '#39406e'; ctx.fillRect(gx - 28, gy + 24, 56, 8);
    const pulse = 0.75 + Math.sin(t * 3) * 0.25;
    const gg = ctx.createRadialGradient(gx, gy - 16, 2, gx, gy - 16, 46 * pulse);
    gg.addColorStop(0, 'rgba(127,212,255,0.55)'); gg.addColorStop(1, 'rgba(127,212,255,0)');
    ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(gx, gy - 16, 46 * pulse, 0, 7); ctx.fill();
    ctx.save(); ctx.translate(gx, gy - 16 + Math.sin(t * 2) * 2.5); ctx.rotate(0.78);
    ctx.fillStyle = '#4db8ff'; ctx.fillRect(-10, -10, 20, 20);
    ctx.fillStyle = '#bfe9ff'; ctx.fillRect(-10, -10, 10, 10);
    ctx.restore();
    ctx.strokeStyle = 'rgba(200,225,255,0.5)'; ctx.lineWidth = 1.5;
    ctx.strokeRect(gx - 20, gy - 42, 40, 42);
    ctx.fillStyle = '#cfe4ff'; ctx.font = 'italic 13px Georgia'; ctx.textAlign = 'center';
    ctx.fillText('Star Sapphire', gx, gy + 48);
  }
  const [ex, ey] = L.exit;
  const eg = ctx.createRadialGradient(ex, ey, 4, ex, ey, 60);
  eg.addColorStop(0, hasGem ? 'rgba(140,255,180,0.5)' : 'rgba(160,180,220,0.25)');
  eg.addColorStop(1, 'rgba(140,255,180,0)');
  ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(ex, ey, 60, 0, 7); ctx.fill();
  ctx.fillStyle = '#2e5e46'; roundRect(ex - 20, ey - 34, 40, 68, 6); ctx.fill();
  ctx.strokeStyle = '#d8b25e'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = '#f5d97a'; ctx.beginPath(); ctx.arc(ex + 11, ey, 3.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#dff5e6'; ctx.font = 'italic 13px Georgia'; ctx.textAlign = 'center';
  ctx.fillText('garden door', ex, ey + 52);
}
function drawMinimap() {
  const mx = 14, my = H - 126, mw = 168, mh = 112, sx = mw / W, sy = mh / H;
  ctx.fillStyle = 'rgba(10,14,34,0.78)'; roundRect(mx, my, mw, mh, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(143,163,232,0.5)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = 'rgba(90,104,168,0.8)';
  for (const r of L.walls) ctx.fillRect(mx + r[0] * sx, my + r[1] * sy, Math.max(2, r[2] * sx), Math.max(2, r[3] * sy));
  ctx.strokeStyle = lasersOn ? 'rgba(255,90,70,0.95)' : 'rgba(127,212,168,0.7)'; ctx.lineWidth = 1.6;
  for (const b of L.lasers) { ctx.beginPath();
    ctx.moveTo(mx + b[0] * sx, my + b[1] * sy); ctx.lineTo(mx + b[2] * sx, my + b[3] * sy); ctx.stroke(); }
  const dot = (x, y, c, r) => { ctx.fillStyle = c; ctx.beginPath();
    ctx.arc(mx + x * sx, my + y * sy, r, 0, 7); ctx.fill(); };
  if (!hasGem) dot(L.gem[0], L.gem[1], '#4db8ff', 4);
  dot(L.exit[0], L.exit[1], '#7fffb0', 4);
  dot(L.fuse[0], L.fuse[1], '#ffd97a', 3.5);
  for (const g of guards) dot(g.x, g.y, g.alert > 0.55 ? '#ff5a46' : '#ffb450', 3.5);
  dot(player.x, player.y, '#ffffff', 4);
  ctx.strokeStyle = '#8fa3e8'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(mx + player.x * sx, my + player.y * sy, 6.5, 0, 7); ctx.stroke();
  ctx.fillStyle = '#aebadd'; ctx.font = 'bold 10px Georgia'; ctx.textAlign = 'left';
  ctx.fillText('MAP', mx + 8, my + 14);
}
function drawStatusPills() {
  const pills = [];
  pills.push(playerHidden ? ['HIDDEN', '#7fd4a8'] : ['SEEN!', '#ff5a46']);
  if (player.sneak) pills.push(['SNEAK', '#aee6ff']);
  if (hasGem) pills.push(['LOOTED', '#4db8ff']);
  pills.push(lasersOn ? ['LASERS ARMED', '#ffb450'] : ['LASERS DISARMED', '#7fd4a8']);
  let x = 14; const y = 74;
  ctx.font = 'bold 12px Georgia'; ctx.textAlign = 'center';
  for (const [label, color] of pills) {
    const w = ctx.measureText(label).width + 22;
    ctx.fillStyle = 'rgba(10,14,34,0.82)'; roundRect(x, y, w, 24, 12); ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = color; ctx.fillText(label, x + w / 2, y + 16);
    x += w + 8;
  }
}
function drawHUD() {
  ctx.fillStyle = 'rgba(10,14,34,0.72)'; roundRect(14, 12, 430, 54, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(143,163,232,0.45)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.textAlign = 'left'; ctx.fillStyle = '#e9e2c8';
  ctx.font = 'bold 19px Georgia';
  ctx.fillText(`🌙 ${L.name}`, 28, 36);
  ctx.font = '13px Georgia'; ctx.fillStyle = '#aebadd';
  ctx.fillText(hasGem ? 'Sapphire lifted — reach the garden door'
    : 'Lift the Star Sapphire, unseen', 28, 56);
  // detection eye
  const dx = W - 216, dy = 12;
  ctx.fillStyle = 'rgba(10,14,34,0.72)'; roundRect(dx, dy, 202, 54, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(143,163,232,0.45)'; ctx.stroke();
  ctx.fillStyle = '#aebadd'; ctx.font = '12px Georgia';
  ctx.fillText('👁  BEING SEEN', dx + 14, dy + 20);
  ctx.fillStyle = '#232c4e'; roundRect(dx + 14, dy + 28, 174, 12, 6); ctx.fill();
  if (detection > 0.01) {
    ctx.fillStyle = detection > 0.65 ? '#ff5a46' : detection > 0.3 ? '#ffb450' : '#f5d97a';
    roundRect(dx + 14, dy + 28, 174 * detection, 12, 6); ctx.fill();
  }
  // clock + controls
  ctx.textAlign = 'center'; ctx.fillStyle = timeLeft < 30 ? '#ff8a76' : '#e9e2c8';
  ctx.font = 'bold 20px Georgia';
  const mm = Math.max(0, Math.floor(timeLeft / 60)), ss = Math.max(0, Math.floor(timeLeft % 60));
  ctx.fillText(`⏳ ${mm}:${String(ss).padStart(2, '0')}`, W / 2, 36);
  ctx.fillStyle = 'rgba(10,14,34,0.6)'; roundRect(W / 2 - 320, H - 34, 640, 24, 8); ctx.fill();
  ctx.fillStyle = '#aebadd'; ctx.font = '13px Georgia';
  drawStatusPills(); drawMinimap();
  ctx.textAlign = 'center';
  ctx.fillText('WASD move  ·  SHIFT sneak  ·  CLICK pebble  ·  E cut fuse  ·  R restart', W / 2, H - 18);
  if (msgT > 0 && msg) {
    ctx.fillStyle = 'rgba(10,14,34,0.78)';
    const wdt = ctx.measureText(msg).width + 90;
    roundRect(W / 2 - wdt / 2, 106, wdt, 34, 9); ctx.fill();
    ctx.fillStyle = '#f0e6c4'; ctx.font = 'italic 16px Georgia';
    ctx.fillText(msg, W / 2, 128);
  }
}
function drawLighting(t) {
  // Dynamic darkness: a navy overlay punched through by radial light
  // sources — flashlight cones, sapphire glow, moonlight pools, exit door.
  lctx.globalCompositeOperation = 'source-over';
  lctx.clearRect(0, 0, W, H);
  lctx.fillStyle = 'rgba(3,5,18,0.66)'; lctx.fillRect(0, 0, W, H);
  lctx.globalCompositeOperation = 'destination-out';
  const punch = (x, y, r, a) => { const g = lctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    lctx.fillStyle = g; lctx.beginPath(); lctx.arc(x, y, r, 0, 7); lctx.fill(); };
  for (const [x, y, r] of [[240, 180, 210], [700, 420, 240], [520, 120, 170]]) punch(x, y, r, 0.5);
  if (!hasGem) punch(L.gem[0], L.gem[1] - 16, 105 + Math.sin(t * 3) * 12, 0.95);
  punch(L.exit[0], L.exit[1], 95, hasGem ? 0.9 : 0.55);
  punch(player.x, player.y, 74, 0.55);
  for (const g of guards) {
    conePath(g, 235, lctx);
    const cg = lctx.createRadialGradient(g.x, g.y, 8, g.x, g.y, 235);
    cg.addColorStop(0, 'rgba(0,0,0,0.96)'); cg.addColorStop(0.75, 'rgba(0,0,0,0.72)');
    cg.addColorStop(1, 'rgba(0,0,0,0)');
    lctx.fillStyle = cg; lctx.fill();
    punch(g.x, g.y, 46, 0.8);
  }
  ctx.drawImage(lightCv, 0, 0);
}
function drawRipples() {
  for (const r of ripples) for (let i = 0; i < 3; i++) {
    const rr = r.r - i * 13; if (rr <= 2) continue;
    ctx.strokeStyle = `rgba(190,210,255,${Math.max(0, r.a - i * 0.22)})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, rr, rr * 0.62, 0, 0, 7); ctx.stroke();
  }
}
function vignette() {
  const g = ctx.createRadialGradient(W / 2, H / 2, 300, W / 2, H / 2, 720);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(2,4,14,0.72)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (detection > 0.55 && mode === 'play') {
    ctx.strokeStyle = `rgba(255,70,50,${(detection - 0.55) * 1.4})`;
    ctx.lineWidth = 10; ctx.strokeRect(5, 5, W - 10, H - 10);
  }
}
function drawScene(t) {
  ctx.save();
  if (shake > 0) { ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= 0.88; }
  drawFloor(); drawPaintings(); drawLasersAndFuse(t); drawGemAndExit(t);
  drawLastKnownMarkers();
  for (const p of pebbles) {
    if (p.flying) {
      ctx.fillStyle = '#cfd6f2';
      ctx.beginPath(); ctx.arc(p.x, p.y - Math.sin(p.t * Math.PI) * 26, 4, 0, 7); ctx.fill();
    } else {
      ctx.strokeStyle = `rgba(207,214,242,${0.8 - p.ring * 0.6})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 8 + p.ring * 46, 0, 7); ctx.stroke();
      ctx.fillStyle = '#cfd6f2'; ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, 7); ctx.fill();
    }
  }
  for (const g of guards) drawGuard(g);
  drawWallsAndCrates();
  drawPlayer(); drawObjectiveArrow(t);
  drawLighting(t);
  drawRipples();
  for (const p of particles) {
    ctx.fillStyle = p.color || 'rgba(190,210,255,0.5)';
    ctx.globalAlpha = Math.min(1, p.life);
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  vignette();
}
function panel(title, lines, hint) {
  ctx.fillStyle = 'rgba(6,9,26,0.44)'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(16,21,46,0.94)'; roundRect(W / 2 - 330, 128, 660, 384, 16); ctx.fill();
  ctx.strokeStyle = '#d8b25e'; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f0e6c4'; ctx.font = 'bold 46px Georgia';
  ctx.fillText(title, W / 2, 208);
  ctx.fillStyle = '#aebadd'; ctx.font = '17px Georgia';
  lines.forEach((s, i) => ctx.fillText(s, W / 2, 256 + i * 30));
  ctx.fillStyle = '#f5d97a'; ctx.font = 'bold 19px Georgia';
  ctx.fillText(hint, W / 2, 470);
}
function draw(t) {
  drawScene(t);
  if (mode === 'play' || mode === 'caught') drawHUD();
  if (mode === 'title') {
    // guards still patrol behind the title for a living backdrop
    panel('🌙 Moonlit Museum', [
      'A tiny stealth heist in three moonlit halls.',
      'Lift the Star Sapphire and slip out the garden door — unseen.',
      '',
      '👮  Flashlight cones see you. Crates and walls hide you.',
      '🤫  Hold SHIFT to sneak: quieter, and harder to spot.',
      '🪨  CLICK to toss a pebble and pull a guard away.',
      '⚡  Red laser tripwires guard the sapphire — cut the fuse box (E).',
      '👁  If the eye fills, the alarm ends the night.',
    ], 'Press ENTER or click to begin the heist');
  } else if (mode === 'caught') {
    panel('🚨 Caught!', [
      msg || 'A flashlight found you in the dark.',
      `You survived ${Math.floor(elapsed)} seconds in ${L.name}.`,
      'The sapphire stays behind glass… this time.',
    ], 'Press R to try the hall again');
  } else if (mode === 'levelclear') {
    panel('✨ Clean getaway', [
      `${L.name} — robbed without a whisper.`,
      `Next: ${LEVELS[levelIdx + 1].name}.`,
    ], 'Press ENTER to slip into the next hall');
  } else if (mode === 'win') {
    const rank = stats.peakSeen < 0.35 ? 'S — GHOST' : stats.peakSeen < 0.7 ? 'A — SHADOW' : 'B — CAT BURGLAR';
    panel('💎 The Perfect Heist', [
      'Three halls, one sapphire, zero alarms.',
      'By dawn the museum will swear the gem simply… vanished.',
      '',
      `🏆  RANK ${rank}   ·   time ${Math.floor(stats.totalTime / 60)}:${String(Math.floor(stats.totalTime % 60)).padStart(2, '0')}`,
      `🪨  pebbles tossed ${stats.pebbles}   ·   ⚡ fuse boxes cut ${stats.disarmed}`,
      `👁  peak suspicion ${Math.round(stats.peakSeen * 100)}% — so close, yet unseen`,
    ], '▶  PLAY AGAIN — press ENTER');
  }
}

// ---------- input ----------
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (k === 'enter' || k === ' ') advance();
  if (k === 'r' && (mode === 'play' || mode === 'caught')) { loadLevel(levelIdx); mode = 'play'; }
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
cv.addEventListener('mousemove', e => {
  const r = cv.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) * W / r.width;
  mouse.y = (e.clientY - r.top) * H / r.height;
});
cv.addEventListener('click', () => {
  if (mode !== 'play') { advance(); return; }
  const d = Math.hypot(mouse.x - player.x, mouse.y - player.y);
  if (d > 320) { // pebbles only fly so far
    const s = 320 / d;
    mouse.x = player.x + (mouse.x - player.x) * s;
    mouse.y = player.y + (mouse.y - player.y) * s;
  }
  stats.pebbles++;
  pebbles.push({ x0: player.x, y0: player.y, x1: mouse.x, y1: mouse.y, x: player.x, y: player.y, t: 0, flying: true, ring: 0 });
});
function advance() {
  if (mode === 'title') { stats = { pebbles: 0, peakSeen: 0, totalTime: 0, disarmed: 0 }; loadLevel(0); mode = 'play'; }
  else if (mode === 'levelclear') { loadLevel(levelIdx + 1); mode = 'play'; }
  else if (mode === 'win') { loadLevel(0); mode = 'title'; }
  else if (mode === 'caught') { loadLevel(levelIdx); mode = 'play'; }
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (mode === 'title') { // ambient patrol behind title
    for (const g of guards) {
      const target = g.path[g.wp];
      const dx = target[0] - g.x, dy = target[1] - g.y, d = Math.hypot(dx, dy);
      g.angle = Math.atan2(dy, dx);
      if (d < 8) g.wp = (g.wp + 1) % g.path.length;
      else { g.x += Math.cos(g.angle) * g.speed * dt; g.y += Math.sin(g.angle) * g.speed * dt; }
    }
    updateParticles(dt);
  } else if (SHOT) updateParticles(dt); // frozen staged pose for screenshots
  else update(dt);
  draw(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
