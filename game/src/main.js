// Ember Coast Rescue — an original offline flight game.
// Sunset on the Ember Coast: six fishing boats are stranded with empty
// larders. Pilot the little orange rescue seaplane, drop a supply crate
// into each boat's glowing circle (lead your drop — crates drift!), thread
// the golden rings for bonus points, dodge the storm cells, then splash
// down gently on the buoy-marked harbour strip before the fuel runs dry.
// Pure canvas 2D with a software-projected heightfield. No libraries,
// no assets, no network: every pixel and sound is generated here.

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
let W = 1280, H = 720, DPR = 1;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener("resize", resize);
resize();

// ---------- deterministic noise ----------
function hash2(x, z) {
  let n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function smooth(t) { return t * t * (3 - 2 * t); }
function noise2(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const a = hash2(xi, zi), b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  const u = smooth(xf), v = smooth(zf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, oct) {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += amp * noise2(x * f, z * f); f *= 2.03; amp *= 0.5; }
  return s;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
function angDiff(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }

// ---------- terrain: sea to the west, ember hills to the east ----------
// World units are metres. x east, z north, y up. Sea level y = 0.
function terrainH(x, z) {
  // coastline wanders with latitude
  const coast = 900 * Math.sin(z * 0.00035) + 500 * Math.sin(z * 0.0011 + 2.0);
  const inland = (x - coast) / 2600;               // <0 sea, >0 land
  let h = -26 + inland * 150;
  if (inland > -0.4) {
    const hills = fbm(x * 0.00045 + 7, z * 0.00045 + 3, 4);
    h += Math.max(0, inland) * hills * 840;
    // a carved canyon running north-east
    const canyonLine = Math.abs(z - (x * 0.55 + 2600));
    if (inland > 0.25) h -= Math.max(0, 1 - canyonLine / 520) * 150;
    // volcanic cone far inland
    const dv = Math.hypot(x - 5200, z - 4200);
    h += Math.max(0, 1 - dv / 2100) ** 2 * 780;
  }
  // offshore islands
  const isles = [[-2600, -1800, 900, 120], [-3400, 1500, 1100, 170],
                 [-1800, 4200, 750, 95], [-4200, -4200, 1300, 200],
                 [-1500, -5200, 800, 80]];
  for (const [ix, iz, r, peak] of isles) {
    const d = Math.hypot(x - ix, z - iz);
    if (d < r) h = Math.max(h, -18 + (1 - d / r) ** 1.6 * peak + fbm(x * 0.002, z * 0.002, 3) * 26);
  }
  // harbour basin stays calm and flat for the water landing strip
  const dh = Math.hypot(x + 900, z + 600);
  if (dh < 1500) h = lerp(-14, h, smooth(clamp((dh - 700) / 800, 0, 1)));
  return h;
}

// ---------- world dressing (fixed, seeded by hand) ----------
const boats = [
  { x: -2100, z: -900, name: "Mackerel Maid" },
  { x: -3050, z: 650, name: "Little Comet" },
  { x: -1650, z: 2350, name: "Sardine Queen" },
  { x: -3900, z: 3300, name: "Briny Hope" },
  { x: -2400, z: -3300, name: "Copper Gull" },
  { x: -1150, z: 5200, name: "Last Lantern" },
].map((b, i) => ({ ...b, id: i, fed: false, bob: i * 1.7, heading: hash2(i, 9) * TAU }));

const rings = [
  { x: -1500, z: -150, y: 210 }, { x: -2550, z: 1150, y: 300 },
  { x: -2050, z: 2900, y: 240 }, { x: -3300, z: 3950, y: 340 },
  { x: -2850, z: -2450, y: 280 }, { x: -700, z: 4300, y: 200 },
].map((r, i) => ({ ...r, id: i, taken: false, spin: i }));

const turbines = [];
for (let i = 0; i < 9; i++) {
  const x = 1500 + i * 420 + hash2(i, 31) * 200;
  const z = -2600 + i * 640;
  turbines.push({ x, z, y: Math.max(terrainH(x, z), 4), phase: i * 1.3 });
}
const lighthouse = { x: -1350, z: -2050 };
lighthouse.y = Math.max(terrainH(lighthouse.x, lighthouse.z), 6);

const storms = [
  { x: -2700, z: 1900, r: 620, y: 330 }, { x: -1900, z: -2100, r: 540, y: 300 },
  { x: -3500, z: -600, r: 700, y: 380 },
];
const clouds = [];
for (let i = 0; i < 46; i++) {
  clouds.push({
    x: -7000 + hash2(i, 41) * 13000, z: -7000 + hash2(i, 43) * 14000,
    y: 520 + hash2(i, 47) * 420, s: 260 + hash2(i, 53) * 520, drift: 2 + hash2(i, 59) * 4,
  });
}
const villages = [];
for (let i = 0; i < 26; i++) {
  const x = 500 + hash2(i, 61) * 2600, z = -4200 + hash2(i, 67) * 9000;
  const y = terrainH(x, z);
  if (y > 6 && y < 190) villages.push({ x, z, y, s: 26 + hash2(i, 71) * 30, hue: hash2(i, 73) });
}
const strip = { x: -900, z: -600, heading: 0.5, len: 1150, wid: 95 }; // harbour water strip

// ---------- game state ----------
const S = {
  mode: "title",           // title | fly | paused | won | lost
  cam: "chase",            // chase | cockpit
  t: 0, msg: "", msgT: 0, shake: 0, flash: 0,
  score: 0, crates: 9, dropped: 0, fedCount: 0, ringsHit: 0,
  fuel: 100, hull: 100, time: 0,
  plane: null, falling: [], particles: [], birds: [],
  best: Number(localStorage.getItem("ember-coast-best") || 0),
};
function freshPlane() {
  return {
    x: -700, z: -2600, y: 320, heading: 0.35, pitch: 0, bank: 0,
    speed: 62, throttle: 0.72, vy: 0, prop: 0, stall: false,
  };
}
function reset() {
  S.plane = freshPlane();
  S.score = 0; S.crates = 9; S.dropped = 0; S.fedCount = 0; S.ringsHit = 0;
  S.fuel = 100; S.hull = 100; S.time = 0; S.falling = []; S.particles = [];
  S.msg = ""; S.msgT = 0; S.shake = 0; S.flash = 0;
  for (const b of boats) b.fed = false;
  for (const r of rings) r.taken = false;
  S.birds = [];
  for (let i = 0; i < 14; i++) {
    S.birds.push({ x: -3000 + hash2(i, 83) * 5000, z: -3000 + hash2(i, 89) * 7000,
                   y: 180 + hash2(i, 97) * 220, ph: i * 0.9, dir: hash2(i, 101) * TAU });
  }
}
reset();

function say(text, secs = 3.2) { S.msg = text; S.msgT = secs; statusEl.textContent = text; }
function objective() {
  const next = boats.find((b) => !b.fed);
  if (next) return { kind: "boat", x: next.x, z: next.z, y: 30, label: `Feed ${next.name}` };
  return { kind: "strip", x: strip.x, z: strip.z, y: 10, label: "Land on the harbour strip" };
}

// ---------- input ----------
const keys = new Set();
let mouseSteer = false, mouseX = 0, mouseY = 0;
window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  if (S.mode === "title" && (k === "enter" || k === " ")) startFlight();
  else if ((S.mode === "won" || S.mode === "lost") && (k === "r" || k === "enter")) { reset(); startFlight(); }
  else if (k === "r" && S.mode === "fly") { reset(); startFlight(); }
  else if (k === "p" || k === "escape") {
    if (S.mode === "fly") S.mode = "paused";
    else if (S.mode === "paused") S.mode = "fly";
  }
  else if (k === "c" && S.mode === "fly") { S.cam = S.cam === "chase" ? "cockpit" : "chase"; say(S.cam === "cockpit" ? "Cockpit view" : "Chase view", 1.4); }
  else if (k === "m") { muted = !muted; say(muted ? "Sound off" : "Sound on", 1.2); }
  else if (k === " " && S.mode === "fly") dropCrate();
});
window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener("mousedown", (e) => {
  if (S.mode === "title") { startFlight(); return; }
  if ((S.mode === "won" || S.mode === "lost")) { reset(); startFlight(); return; }
  mouseSteer = true; mouseX = e.clientX; mouseY = e.clientY;
});
window.addEventListener("mousemove", (e) => { mouseX = e.clientX; mouseY = e.clientY; });
window.addEventListener("mouseup", () => { mouseSteer = false; });
canvas.addEventListener("dblclick", () => { if (S.mode === "fly") dropCrate(); });

function startFlight() {
  S.mode = "fly";
  say("Feed all six boats — SPACE drops a crate. Lead the target!", 4.5);
  initAudio();
}

// ---------- synth audio (no files) ----------
let audio = null, engineOsc = null, engineGain = null, windGain = null, muted = false;
function initAudio() {
  if (audio || muted) return;
  try {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = audio.createOscillator(); engineOsc.type = "sawtooth";
    const lp = audio.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 420;
    engineGain = audio.createGain(); engineGain.gain.value = 0.0;
    engineOsc.connect(lp).connect(engineGain).connect(audio.destination);
    engineOsc.start();
    const buf = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = audio.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = audio.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 700;
    windGain = audio.createGain(); windGain.gain.value = 0.0;
    src.connect(bp).connect(windGain).connect(audio.destination);
    src.start();
  } catch { audio = null; }
}
function beep(freq, dur, type = "sine", vol = 0.12, slide = 0) {
  if (!audio || muted) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.value = freq;
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), audio.currentTime + dur);
  g.gain.setValueAtTime(vol, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
  o.connect(g).connect(audio.destination);
  o.start(); o.stop(audio.currentTime + dur + 0.02);
}
function chime(good) {
  if (good) { beep(880, 0.16); setTimeout(() => beep(1318, 0.24), 110); }
  else beep(196, 0.35, "triangle", 0.14, -70);
}

// ---------- gameplay ----------
function dropCrate() {
  const p = S.plane;
  if (S.crates <= 0) { say("No crates left in the hold!", 2); chime(false); return; }
  S.crates--; S.dropped++;
  S.falling.push({
    x: p.x, z: p.z, y: p.y - 4,
    vx: Math.sin(p.heading) * p.speed * 0.92, vz: Math.cos(p.heading) * p.speed * 0.92,
    vy: p.vy * 0.4, chute: 0, spin: 0,
  });
  beep(520, 0.12, "triangle", 0.08, -240);
  say(`Crate away — ${S.crates} left in the hold`, 1.6);
}
function burst(x, y, z, colour, n = 22, spread = 26) {
  for (let i = 0; i < n; i++) {
    S.particles.push({
      x, y, z, life: 0.9 + Math.random() * 0.7, colour,
      vx: (Math.random() - 0.5) * spread, vy: Math.random() * spread * 0.7,
      vz: (Math.random() - 0.5) * spread,
    });
  }
}
function damage(amount, why) {
  S.hull -= amount; S.shake = Math.min(1, S.shake + 0.55); S.flash = 0.55;
  beep(90, 0.4, "sawtooth", 0.16, -40);
  if (S.hull <= 0) endFlight(false, `The seaplane broke up — ${why}.`);
  else say(`${why} Hull ${Math.max(0, Math.round(S.hull))}%`, 2.4);
}
function endFlight(won, text) {
  if (S.mode !== "fly") return;
  S.mode = won ? "won" : "lost";
  if (won) {
    const fuelBonus = Math.round(S.fuel * 9);
    const hullBonus = Math.round(S.hull * 6);
    const timeBonus = Math.max(0, 900 - Math.round(S.time * 2));
    S.score += fuelBonus + hullBonus + timeBonus;
    S.bonusLine = `Fuel +${fuelBonus} · Hull +${hullBonus} · Time +${timeBonus}`;
    chime(true); setTimeout(() => chime(true), 260);
  } else { S.bonusLine = ""; chime(false); }
  S.endText = text;
  if (S.score > S.best) { S.best = S.score; localStorage.setItem("ember-coast-best", String(S.best)); }
  statusEl.textContent = text;
}

function step(dt) {
  const p = S.plane;
  S.t += dt;
  if (S.msgT > 0) S.msgT -= dt;
  S.shake = Math.max(0, S.shake - dt * 1.6);
  S.flash = Math.max(0, S.flash - dt * 1.8);
  for (const c of clouds) { c.x += c.drift * dt; if (c.x > 8000) c.x = -8000; }
  for (const b of S.birds) {
    b.dir += Math.sin(S.t * 0.4 + b.ph) * dt * 0.35;
    b.x += Math.sin(b.dir) * 13 * dt; b.z += Math.cos(b.dir) * 13 * dt;
    b.y += Math.sin(S.t * 1.7 + b.ph) * dt * 3;
  }
  // falling crates always settle, even on the end screens
  for (const f of S.falling) {
    f.chute = Math.min(1, f.chute + dt * 1.4); f.spin += dt * 2;
    const drag = 1 - f.chute * 0.86;
    f.vx *= Math.pow(0.35, dt * f.chute); f.vz *= Math.pow(0.35, dt * f.chute);
    f.vx += 5.5 * dt * f.chute;                       // evening breeze pushes east
    f.vy = Math.max(f.vy - 26 * dt * (1 - f.chute * 0.82), -9.5);
    f.x += f.vx * dt; f.z += f.vz * dt; f.y += f.vy * dt;
    const ground = Math.max(terrainH(f.x, f.z), 0);
    if (f.y <= ground + 2 && !f.done) {
      f.done = true; f.y = ground + 2;
      landCrate(f);
    }
  }
  S.falling = S.falling.filter((f) => !f.done || f.y > 1);
  for (const pt of S.particles) {
    pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt;
    pt.vy -= 18 * dt;
  }
  S.particles = S.particles.filter((pt) => pt.life > 0);
  if (S.mode !== "fly") return;
  S.time += dt;

  // --- controls ---
  let pitchIn = 0, bankIn = 0;
  if (keys.has("w") || keys.has("arrowup")) pitchIn += 1;
  if (keys.has("s") || keys.has("arrowdown")) pitchIn -= 1;
  if (keys.has("a") || keys.has("arrowleft")) bankIn -= 1;
  if (keys.has("d") || keys.has("arrowright")) bankIn += 1;
  if (mouseSteer) {
    bankIn += clamp((mouseX - W / 2) / (W * 0.32), -1, 1);
    pitchIn += clamp((H / 2 - mouseY) / (H * 0.32), -1, 1);
  }
  if (keys.has("shift")) p.throttle = clamp(p.throttle + dt * 0.55, 0, 1);
  if (keys.has("control")) p.throttle = clamp(p.throttle - dt * 0.55, 0, 1);
  if (keys.has("=") || keys.has("+")) p.throttle = clamp(p.throttle + dt * 0.55, 0, 1);
  if (keys.has("-") || keys.has("_")) p.throttle = clamp(p.throttle - dt * 0.55, 0, 1);
  const braking = keys.has("b");

  // --- flight model (arcade, but honest about energy) ---
  const targetBank = clamp(bankIn, -1, 1) * 1.05;
  p.bank += (targetBank - p.bank) * Math.min(1, dt * 3.4);
  p.heading += Math.sin(p.bank) * dt * (26 / Math.max(24, p.speed)) * 1.55;
  p.pitch = clamp(p.pitch + pitchIn * dt * 0.85 - p.pitch * dt * 0.55, -0.62, 0.62);
  const thrust = S.fuel > 0 ? p.throttle * 30 : 0;
  const drag = 0.0038 * p.speed * p.speed + (braking ? 14 : 0);
  p.speed = clamp(p.speed + (thrust - drag - Math.sin(p.pitch) * 26) * dt, 12, 118);
  p.stall = p.speed < 30;
  const lift = clamp((p.speed - 26) / 34, 0, 1);
  p.vy = Math.sin(p.pitch) * p.speed * lift - (1 - lift) * 17;
  p.x += Math.sin(p.heading) * p.speed * dt;
  p.z += Math.cos(p.heading) * p.speed * dt;
  p.y += p.vy * dt;
  p.y = Math.min(p.y, 1250);
  p.prop += dt * (6 + p.throttle * 46);
  S.fuel = Math.max(0, S.fuel - dt * (0.32 + p.throttle * 0.85));
  if (S.fuel <= 0 && !S.fuelWarned) { S.fuelWarned = true; say("Tanks dry! Glide for the harbour strip!", 4); chime(false); }

  // storm cells: turbulence + hull stress
  for (const st of storms) {
    const d = Math.hypot(p.x - st.x, p.z - st.z);
    if (d < st.r && Math.abs(p.y - st.y) < 260) {
      p.bank += Math.sin(S.t * 13) * dt * 1.5;
      p.y += Math.sin(S.t * 9.1) * dt * 22;
      S.hull -= dt * 2.4; S.shake = Math.max(S.shake, 0.35);
      if (Math.random() < dt * 0.8) { beep(70, 0.5, "sawtooth", 0.1, -30); S.flash = Math.max(S.flash, 0.35); }
      if (S.hull <= 0) endFlight(false, "The storm tore the little seaplane apart.");
    }
  }
  // turbines are solid
  for (const tb of turbines) {
    if (Math.hypot(p.x - tb.x, p.z - tb.z) < 34 && p.y < tb.y + 128 && p.y > tb.y - 6) {
      p.x += Math.sin(p.heading) * -60 * dt * 8; p.y = tb.y + 132;
      damage(16, "Clipped a wind turbine!");
    }
  }
  // rings
  for (const r of rings) {
    if (!r.taken && Math.hypot(p.x - r.x, p.z - r.z) < 58 && Math.abs(p.y - r.y) < 58) {
      r.taken = true; S.ringsHit++;
      const centre = 1 - Math.hypot(p.x - r.x, p.z - r.z, (p.y - r.y) * 1.4) / 82;
      const pts = 250 + Math.round(clamp(centre, 0, 1) * 250);
      S.score += pts; burst(r.x, r.y, r.z, "#ffd166", 30, 40);
      say(`Golden ring threaded! +${pts}`, 2.2); chime(true);
    }
  }
  // terrain / water contact
  const ground = terrainH(p.x, p.z);
  const overStrip = stripDistance(p.x, p.z);
  if (p.y <= Math.max(ground, 0) + 3) {
    if (ground <= 0 && S.fedCount >= boats.length && overStrip < 1) {
      if (p.speed < 58 && p.vy > -9 && Math.abs(p.bank) < 0.45) {
        p.y = 3;
        endFlight(true, "Splashdown on the harbour strip — every boat fed, home for supper.");
      } else endFlight(false, "Too fast and steep — the floats dug in and she nosed over.");
    } else if (ground <= 0 && overStrip < 1) {
      endFlight(false, "You landed early — the boats are still hungry out there.");
    } else if (ground <= 0) {
      endFlight(false, "Ditched in open water, far from the harbour buoys.");
    } else {
      burst(p.x, p.y + 6, p.z, "#ff8c42", 40, 55);
      endFlight(false, "Into the ember hills. The coast keeps its secrets.");
    }
  }
  if (audio && !muted) {
    engineOsc.frequency.value = 52 + p.throttle * 88 + p.speed * 0.22;
    engineGain.gain.value = S.mode === "fly" ? 0.028 + p.throttle * 0.05 : 0;
    windGain.gain.value = clamp((p.speed - 30) / 900, 0, 0.09);
  }
}
function stripDistance(x, z) {
  // 0 at strip centre line, 1 at the buoy edge, >1 outside
  const dx = x - strip.x, dz = z - strip.z;
  const along = dx * Math.sin(strip.heading) + dz * Math.cos(strip.heading);
  const across = dx * Math.cos(strip.heading) - dz * Math.sin(strip.heading);
  return Math.max(Math.abs(along) / (strip.len / 2), Math.abs(across) / (strip.wid / 2));
}
function landCrate(f) {
  let best = null, bestD = 1e9;
  for (const b of boats) {
    if (b.fed) continue;
    const d = Math.hypot(f.x - b.x, f.z - b.z);
    if (d < bestD) { bestD = d; best = b; }
  }
  if (best && bestD < 150) {
    best.fed = true; S.fedCount++;
    const pts = 400 + Math.round((1 - bestD / 150) * 600);
    S.score += pts;
    burst(best.x, 26, best.z, "#7bf1a8", 34, 42);
    chime(true);
    if (S.fedCount >= boats.length) say(`All six boats fed! +${pts} — now land on the harbour strip.`, 4.5);
    else say(`${best.name} fed! +${pts} (${S.fedCount}/6)`, 3);
  } else {
    burst(f.x, Math.max(f.y, 4) + 4, f.z, "#9ad1ff", 18, 30);
    chime(false);
    if (S.crates + S.fedCount < boats.length && S.falling.every((c) => c.done)) {
      // still flying, but the maths says the run cannot be completed
      say("Not enough crates left to feed every boat — press R to retry.", 4);
    } else say(best ? `Splash! ${Math.round(bestD)} m from ${best.name} — lead the drop.` : "Splash!", 2.6);
  }
}

// ---------- camera + projection ----------
let cam = { x: 0, y: 300, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, focal: 700 };
function setupCamera() {
  const p = S.plane;
  const back = S.cam === "chase" ? 54 : 0;
  const lift = S.cam === "chase" ? 11 : 3.2;
  const shX = (Math.random() - 0.5) * S.shake * 7, shY = (Math.random() - 0.5) * S.shake * 7;
  cam.x = p.x - Math.sin(p.heading) * back + shX;
  cam.z = p.z - Math.cos(p.heading) * back;
  cam.y = p.y + lift + shY;
  const cp = Math.cos(p.pitch * 0.72), sp = Math.sin(p.pitch * 0.72);
  cam.fx = Math.sin(p.heading) * cp; cam.fz = Math.cos(p.heading) * cp; cam.fy = sp - (S.cam === "chase" ? 0.055 : 0);
  const fl = Math.hypot(cam.fx, cam.fy, cam.fz);
  cam.fx /= fl; cam.fy /= fl; cam.fz /= fl;
  // right = forward x world-up, then roll both axes by a share of the bank
  cam.rx = cam.fz; cam.ry = 0; cam.rz = -cam.fx;
  const rl = Math.hypot(cam.rx, cam.rz) || 1; cam.rx /= rl; cam.rz /= rl;
  cam.ux = cam.fy * cam.rz - cam.fz * cam.ry;
  cam.uy = cam.fz * cam.rx - cam.fx * cam.rz;
  cam.uz = cam.fx * cam.ry - cam.fy * cam.rx;
  const roll = -p.bank * 0.42, cr = Math.cos(roll), sr = Math.sin(roll);
  const [rx, ry, rz, ux, uy, uz] = [cam.rx, cam.ry, cam.rz, cam.ux, cam.uy, cam.uz];
  cam.rx = rx * cr + ux * sr; cam.ry = ry * cr + uy * sr; cam.rz = rz * cr + uz * sr;
  cam.ux = ux * cr - rx * sr; cam.uy = uy * cr - ry * sr; cam.uz = uz * cr - rz * sr;
  cam.focal = H * 1.02;
}
function project(x, y, z) {
  const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const cz = dx * cam.fx + dy * cam.fy + dz * cam.fz;
  if (cz < 6) return null;
  const cx = dx * cam.rx + dy * cam.ry + dz * cam.rz;
  const cy = dx * cam.ux + dy * cam.uy + dz * cam.uz;
  return { x: W / 2 + (cx / cz) * cam.focal, y: H / 2 - (cy / cz) * cam.focal, z: cz, s: cam.focal / cz };
}

// ---------- sky, sea and land ----------
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#2b1b4d"); g.addColorStop(0.34, "#6d2a5e");
  g.addColorStop(0.55, "#c94f4f"); g.addColorStop(0.72, "#f28c4b");
  g.addColorStop(0.82, "#ffc46b"); g.addColorStop(1, "#7a3b4f");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // early stars up top
  ctx.fillStyle = "rgba(255,244,214,0.8)";
  for (let i = 0; i < 70; i++) {
    const sx = hash2(i, 201) * W, sy = hash2(i, 203) * H * 0.3;
    const tw = 0.4 + 0.6 * Math.abs(Math.sin(S.t * 1.4 + i));
    ctx.globalAlpha = tw * (1 - sy / (H * 0.32));
    ctx.fillRect(sx, sy, 2, 2);
  }
  ctx.globalAlpha = 1;
  // the sun, low in the west
  const sun = project(cam.x - 9000, 620, cam.z + 2600);
  if (sun) {
    const r = Math.max(30, H * 0.085);
    const glow = ctx.createRadialGradient(sun.x, sun.y, r * 0.2, sun.x, sun.y, r * 4.6);
    glow.addColorStop(0, "rgba(255,214,140,0.85)");
    glow.addColorStop(0.35, "rgba(255,150,80,0.35)");
    glow.addColorStop(1, "rgba(255,120,80,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(sun.x - r * 4.6, sun.y - r * 4.6, r * 9.2, r * 9.2);
    ctx.fillStyle = "#ffe3a3";
    ctx.beginPath(); ctx.arc(sun.x, sun.y, r, 0, TAU); ctx.fill();
    ctx.fillStyle = "rgba(255,160,90,0.55)";
    ctx.beginPath(); ctx.arc(sun.x, sun.y + r * 0.35, r * 0.92, 0, Math.PI); ctx.fill();
  }
}
function landColour(h, slope, x, z) {
  const n = noise2(x * 0.004, z * 0.004);
  if (h < 2.5) return `rgb(${226 + n * 20 | 0},${178 + n * 18 | 0},${118 + n * 14 | 0})`;      // wet sand
  if (h < 70) return `rgb(${92 + n * 46 | 0},${122 + n * 40 | 0},${58 + n * 26 | 0})`;          // dusk grass
  if (h < 220) return `rgb(${110 + n * 42 | 0},${96 + n * 30 | 0},${56 + n * 20 | 0})`;         // dry scrub
  if (h < 460) return `rgb(${128 + n * 36 | 0},${82 + n * 24 | 0},${62 + n * 18 | 0})`;         // ember rock
  return `rgb(${196 + n * 30 | 0},${150 + n * 26 | 0},${138 + n * 22 | 0})`;                    // ash + last light
}
function drawTerrain() {
  const step = 230, rad = 4830;
  const gx = Math.round(cam.x / step) * step, gz = Math.round(cam.z / step) * step;
  const quads = [];
  for (let ix = -rad; ix < rad; ix += step) {
    for (let iz = -rad; iz < rad; iz += step) {
      const x = gx + ix, z = gz + iz;
      const cxm = x + step / 2, czm = z + step / 2;
      const dist = Math.hypot(cxm - cam.x, czm - cam.z);
      if (dist > rad + step) continue;
      // skip quads wholly behind the camera
      const rel = (cxm - cam.x) * cam.fx + (czm - cam.z) * cam.fz;
      if (rel < -step * 1.6) continue;
      quads.push({ x, z, dist });
    }
  }
  quads.sort((a, b) => b.dist - a.dist);
  for (const q of quads) {
    const { x, z } = q;
    const h00 = terrainH(x, z), h10 = terrainH(x + step, z);
    const h01 = terrainH(x, z + step), h11 = terrainH(x + step, z + step);
    const hMid = (h00 + h10 + h01 + h11) / 4;
    const pts = [
      project(x, Math.max(h00, 0), z), project(x + step, Math.max(h10, 0), z),
      project(x + step, Math.max(h11, 0), z + step), project(x, Math.max(h01, 0), z + step),
    ];
    if (pts.some((pt) => !pt)) continue;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    if (hMid <= 0.5) {
      // sea: deep teal with a sunset glitter lane toward the west
      const glit = noise2(x * 0.0011 + S.t * 0.07, z * 0.0011 - S.t * 0.04);
      const spark = Math.pow(noise2(x * 0.007 + S.t * 0.35, z * 0.007), 3);
      const lane = clamp(1 - Math.abs(z + 600 - cam.z * 0.12) / 2600, 0, 1);
      const r = 30 + glit * 12 + lane * spark * 105;
      const gcol = 72 + glit * 14 + lane * spark * 58;
      const b = 108 + glit * 20;
      ctx.fillStyle = `rgb(${r | 0},${gcol | 0},${b | 0})`;
    } else {
      const slope = clamp((Math.max(h00, h10, h01, h11) - Math.min(h00, h10, h01, h11)) / step, 0, 1);
      ctx.fillStyle = landColour(hMid, slope, x, z);
      if (slope > 0.32) { ctx.fill(); ctx.fillStyle = `rgba(70,38,44,${(slope - 0.3) * 0.55})`; }
    }
    ctx.fill();
    // distance haze
    const haze = clamp((q.dist - 2400) / 2800, 0, 0.72);
    if (haze > 0.02) { ctx.fillStyle = `rgba(238,150,110,${haze})`; ctx.fill(); }
  }
}
function drawClouds() {
  const list = clouds.map((c) => ({ c, p: project(c.x, c.y, c.z) })).filter((o) => o.p)
    .sort((a, b) => b.p.z - a.p.z);
  for (const { c, p } of list) {
    const w = c.s * p.s;
    if (w < 6) continue;
    for (let i = 0; i < 5; i++) {
      const ox = (hash2(i, c.x) - 0.5) * w * 1.15;
      const oy = (hash2(i, c.z) - 0.5) * w * 0.2;
      const r = w * (0.24 + hash2(i, c.y) * 0.2);
      const g = ctx.createRadialGradient(p.x + ox, p.y + oy - r * 0.35, r * 0.1, p.x + ox, p.y + oy, r);
      g.addColorStop(0, "rgba(255,205,170,0.55)");
      g.addColorStop(0.6, "rgba(214,120,130,0.34)");
      g.addColorStop(1, "rgba(140,80,120,0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(p.x + ox, p.y + oy, r * 1.5, r * 0.62, 0, 0, TAU); ctx.fill();
    }
  }
}
function drawStorms() {
  for (const st of storms) {
    const p = project(st.x, st.y, st.z);
    if (!p) continue;
    const w = st.r * p.s;
    for (let i = 0; i < 7; i++) {
      const ox = (hash2(i, st.x) - 0.5) * w * 1.5, oy = (hash2(i, st.z) - 0.5) * w * 0.34;
      const r = w * (0.3 + hash2(i, 7) * 0.26);
      const g = ctx.createRadialGradient(p.x + ox, p.y + oy, r * 0.1, p.x + ox, p.y + oy, r);
      g.addColorStop(0, "rgba(52,44,74,0.88)");
      g.addColorStop(0.7, "rgba(64,50,88,0.55)");
      g.addColorStop(1, "rgba(64,50,88,0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(p.x + ox, p.y + oy, r * 1.45, r * 0.66, 0, 0, TAU); ctx.fill();
    }
    // rain veil + occasional lightning
    ctx.fillStyle = "rgba(90,110,160,0.16)";
    ctx.beginPath();
    ctx.moveTo(p.x - w * 0.62, p.y + w * 0.1); ctx.lineTo(p.x + w * 0.62, p.y + w * 0.1);
    const base = project(st.x, 0, st.z);
    if (base) { ctx.lineTo(base.x + w * 0.4, base.y); ctx.lineTo(base.x - w * 0.4, base.y); }
    ctx.closePath(); ctx.fill();
    if (hash2(Math.floor(S.t * 2.2), st.x) > 0.86) {
      ctx.strokeStyle = "rgba(255,246,190,0.95)"; ctx.lineWidth = Math.max(1.4, w * 0.012);
      ctx.beginPath();
      let lx = p.x + (hash2(Math.floor(S.t * 2.2), 5) - 0.5) * w, ly = p.y + w * 0.12;
      ctx.moveTo(lx, ly);
      for (let sgm = 0; sgm < 5; sgm++) { lx += (hash2(sgm, Math.floor(S.t * 2.2)) - 0.5) * w * 0.16; ly += w * 0.14; ctx.lineTo(lx, ly); }
      ctx.stroke();
    }
  }
}

// ---------- world objects ----------
function poly(pts, fill) {
  if (pts.some((p) => !p)) return;
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}
function drawStrip() {
  const ready = S.fedCount >= boats.length;
  const fx = Math.sin(strip.heading), fz = Math.cos(strip.heading);
  const rx = fz, rz = -fx;
  const corners = [];
  for (const [a, b] of [[-0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0.5, -0.5]]) {
    corners.push(project(strip.x + fx * strip.len * a + rx * strip.wid * b, 1.2,
                         strip.z + fz * strip.len * a + rz * strip.wid * b));
  }
  poly(corners, ready ? "rgba(90,255,190,0.20)" : "rgba(160,220,255,0.13)");
  // centreline dashes + edge buoys with blinking lamps
  for (let i = -5; i <= 5; i++) {
    const a = i / 5 * strip.len * 0.46;
    const p1 = project(strip.x + fx * a, 1.6, strip.z + fz * a);
    const p2 = project(strip.x + fx * (a + 46), 1.6, strip.z + fz * (a + 46));
    if (p1 && p2) {
      ctx.strokeStyle = ready ? "rgba(190,255,225,0.9)" : "rgba(220,240,255,0.55)";
      ctx.lineWidth = Math.max(1, 3.4 * p1.s);
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    }
    for (const side of [-1, 1]) {
      const bp = project(strip.x + fx * a + rx * strip.wid * 0.5 * side, 3,
                         strip.z + fz * a + rz * strip.wid * 0.5 * side);
      if (!bp) continue;
      const r = Math.max(1.6, 5.5 * bp.s);
      ctx.fillStyle = "#ff7847";
      ctx.beginPath(); ctx.arc(bp.x, bp.y, r, 0, TAU); ctx.fill();
      if (Math.sin(S.t * 3.4 + i + side) > 0.25) {
        ctx.fillStyle = ready ? "#a7ffd2" : "#ffe9a8";
        ctx.beginPath(); ctx.arc(bp.x, bp.y - r * 1.5, r * 0.55, 0, TAU); ctx.fill();
      }
    }
  }
}
function drawBoat(b) {
  const bobY = Math.sin(S.t * 1.3 + b.bob) * 1.6;
  const p = project(b.x, 4 + bobY, b.z);
  if (!p) return;
  const s = p.s;
  // target circle on the water
  const ringPts = [];
  for (let i = 0; i <= 28; i++) {
    const a = i / 28 * TAU;
    ringPts.push(project(b.x + Math.cos(a) * 150, 1.5, b.z + Math.sin(a) * 150));
  }
  if (ringPts.every(Boolean)) {
    ctx.beginPath(); ctx.moveTo(ringPts[0].x, ringPts[0].y);
    for (const pt of ringPts) ctx.lineTo(pt.x, pt.y);
    ctx.strokeStyle = b.fed ? "rgba(123,241,168,0.5)" : `rgba(255,209,102,${0.65 + Math.sin(S.t * 4) * 0.3})`;
    ctx.lineWidth = Math.max(1.2, 4 * s); ctx.stroke();
  }
  if (s < 0.012) { // far away: just a beacon of light
    ctx.fillStyle = b.fed ? "#7bf1a8" : "#ffd166";
    ctx.beginPath(); ctx.arc(p.x, p.y - 14 * s * 10, 3.4, 0, TAU); ctx.fill();
    return;
  }
  const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
  const rx = fz, rz = -fx;
  const at = (a, side, up) => project(b.x + fx * a + rx * side, 4 + bobY + up, b.z + fz * a + rz * side);
  // hull
  poly([at(46, 0, 7), at(18, 13, 2), at(-34, 13, 2), at(-44, 0, 6), at(-34, -13, 2), at(18, -13, 2)], "#8a4b3a");
  poly([at(40, 0, 9), at(14, 10, 8), at(-30, 10, 8), at(-38, 0, 9), at(-30, -10, 8), at(14, -10, 8)], "#e8dcc4");
  // cabin + mast + lantern
  poly([at(-4, 8, 8), at(-4, 8, 24), at(-22, 8, 24), at(-22, 8, 8)], "#f4ead2");
  poly([at(-4, -8, 8), at(-4, -8, 24), at(-22, -8, 24), at(-22, -8, 8)], "#cbb894");
  const mastTop = at(16, 0, 52), mastBase = at(16, 0, 8);
  if (mastTop && mastBase) {
    ctx.strokeStyle = "#5a3a2a"; ctx.lineWidth = Math.max(1, 2.6 * s);
    ctx.beginPath(); ctx.moveTo(mastBase.x, mastBase.y); ctx.lineTo(mastTop.x, mastTop.y); ctx.stroke();
    const lampGlow = ctx.createRadialGradient(mastTop.x, mastTop.y, 1, mastTop.x, mastTop.y, 60 * s + 6);
    lampGlow.addColorStop(0, b.fed ? "rgba(150,255,190,0.9)" : "rgba(255,214,120,0.95)");
    lampGlow.addColorStop(1, "rgba(255,180,90,0)");
    ctx.fillStyle = lampGlow;
    ctx.beginPath(); ctx.arc(mastTop.x, mastTop.y, 60 * s + 6, 0, TAU); ctx.fill();
    // little flag: red while hungry, green when fed
    ctx.fillStyle = b.fed ? "#37d67a" : "#ff5964";
    ctx.beginPath(); ctx.moveTo(mastTop.x, mastTop.y);
    ctx.lineTo(mastTop.x + 26 * s, mastTop.y + 6 * s); ctx.lineTo(mastTop.x, mastTop.y + 12 * s);
    ctx.closePath(); ctx.fill();
  }
  // name tag when close
  if (p.z < 2600) {
    ctx.font = `600 ${clamp(15 * s * 2.2, 11, 17)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(20,12,30,0.55)";
    const label = b.fed ? `${b.name} ✓ fed` : b.name;
    const wdt = ctx.measureText(label).width + 16;
    roundRect(p.x - wdt / 2, p.y - 118 * s - 26, wdt, 22, 8); ctx.fill();
    ctx.fillStyle = b.fed ? "#a7ffd2" : "#ffe9c4";
    ctx.fillText(label, p.x, p.y - 118 * s - 11);
  }
}
function drawRing(r) {
  if (r.taken) return;
  const p = project(r.x, r.y + Math.sin(S.t * 1.6 + r.spin) * 7, r.z);
  if (!p) return;
  const rad = 56 * p.s;
  if (rad < 2) return;
  const glow = ctx.createRadialGradient(p.x, p.y, rad * 0.6, p.x, p.y, rad * 1.7);
  glow.addColorStop(0, "rgba(255,209,102,0)");
  glow.addColorStop(0.75, "rgba(255,190,80,0.30)");
  glow.addColorStop(1, "rgba(255,190,80,0)");
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(p.x, p.y, rad * 1.7, 0, TAU); ctx.fill();
  ctx.strokeStyle = "#ffd166"; ctx.lineWidth = Math.max(2, rad * 0.13);
  ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, TAU); ctx.stroke();
  ctx.strokeStyle = "rgba(255,243,205,0.9)"; ctx.lineWidth = Math.max(1, rad * 0.045);
  ctx.beginPath(); ctx.arc(p.x, p.y, rad * 0.9, S.t * 1.8 + r.spin, S.t * 1.8 + r.spin + 4.2); ctx.stroke();
  // sparkles
  ctx.fillStyle = "#fff3cd";
  for (let i = 0; i < 4; i++) {
    const a = S.t * 2.4 + i * TAU / 4 + r.spin;
    ctx.beginPath();
    ctx.arc(p.x + Math.cos(a) * rad, p.y + Math.sin(a) * rad, Math.max(1.4, rad * 0.06), 0, TAU);
    ctx.fill();
  }
}
function drawTurbine(tb) {
  const base = project(tb.x, tb.y, tb.z), hub = project(tb.x, tb.y + 92, tb.z);
  if (!base || !hub) return;
  ctx.strokeStyle = "#e9e4da"; ctx.lineWidth = Math.max(1, 5 * hub.s);
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(hub.x, hub.y); ctx.stroke();
  ctx.lineWidth = Math.max(1, 3.4 * hub.s); ctx.strokeStyle = "#f7f2e8";
  for (let i = 0; i < 3; i++) {
    const a = S.t * 1.9 + tb.phase + i * TAU / 3;
    ctx.beginPath(); ctx.moveTo(hub.x, hub.y);
    ctx.lineTo(hub.x + Math.cos(a) * 44 * hub.s, hub.y + Math.sin(a) * 44 * hub.s);
    ctx.stroke();
  }
  if (Math.sin(S.t * 2.6 + tb.phase) > 0.4) {
    ctx.fillStyle = "#ff5964";
    ctx.beginPath(); ctx.arc(hub.x, hub.y - 6 * hub.s, Math.max(1.6, 3.4 * hub.s), 0, TAU); ctx.fill();
  }
}
function drawLighthouse() {
  const base = project(lighthouse.x, lighthouse.y, lighthouse.z);
  const top = project(lighthouse.x, lighthouse.y + 88, lighthouse.z);
  if (!base || !top) return;
  const wBase = Math.max(2, 17 * base.s), wTop = Math.max(1.4, 10 * top.s);
  for (let i = 0; i < 4; i++) {
    const t0 = i / 4, t1 = (i + 1) / 4;
    ctx.fillStyle = i % 2 ? "#e8e0d0" : "#d84f4f";
    ctx.beginPath();
    ctx.moveTo(lerp(base.x - wBase, top.x - wTop, t0), lerp(base.y, top.y, t0));
    ctx.lineTo(lerp(base.x + wBase, top.x + wTop, t0), lerp(base.y, top.y, t0));
    ctx.lineTo(lerp(base.x + wBase, top.x + wTop, t1), lerp(base.y, top.y, t1));
    ctx.lineTo(lerp(base.x - wBase, top.x - wTop, t1), lerp(base.y, top.y, t1));
    ctx.closePath(); ctx.fill();
  }
  // rotating beam
  const beamA = S.t * 0.55;
  const end = project(lighthouse.x + Math.sin(beamA) * 2400, lighthouse.y + 60, lighthouse.z + Math.cos(beamA) * 2400);
  if (end) {
    const g = ctx.createLinearGradient(top.x, top.y, end.x, end.y);
    g.addColorStop(0, "rgba(255,240,190,0.5)"); g.addColorStop(1, "rgba(255,240,190,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(top.x, top.y);
    ctx.lineTo(end.x, end.y - 46 * end.s * 4); ctx.lineTo(end.x, end.y + 46 * end.s * 4);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = "#fff3cd";
  ctx.beginPath(); ctx.arc(top.x, top.y, Math.max(2, 7 * top.s), 0, TAU); ctx.fill();
}
function drawVillages() {
  for (const v of villages) {
    const p = project(v.x, v.y, v.z);
    if (!p || p.z > 5200) continue;
    const w = v.s * p.s, hgt = v.s * 0.72 * p.s;
    if (w < 2) continue;
    ctx.fillStyle = v.hue > 0.5 ? "#e6d7bd" : "#d9c2a8";
    ctx.fillRect(p.x - w / 2, p.y - hgt, w, hgt);
    ctx.fillStyle = "#9c4a3c";
    ctx.beginPath();
    ctx.moveTo(p.x - w * 0.62, p.y - hgt); ctx.lineTo(p.x, p.y - hgt * 1.55);
    ctx.lineTo(p.x + w * 0.62, p.y - hgt); ctx.closePath(); ctx.fill();
    if (Math.sin(S.t * 0.8 + v.x) > -0.2) {  // lit windows at dusk
      ctx.fillStyle = "rgba(255,205,110,0.95)";
      ctx.fillRect(p.x - w * 0.28, p.y - hgt * 0.62, Math.max(1.4, w * 0.16), Math.max(1.4, hgt * 0.22));
      ctx.fillRect(p.x + w * 0.12, p.y - hgt * 0.62, Math.max(1.4, w * 0.16), Math.max(1.4, hgt * 0.22));
    }
  }
}
function drawCratesAndParticles() {
  for (const f of S.falling) {
    const p = project(f.x, f.y, f.z);
    if (!p) continue;
    const s = Math.max(0.02, p.s);
    // predicted splash marker while it falls
    if (!f.done) {
      const m = project(f.x + f.vx * 2.2 + 14, 2, f.z + f.vz * 2.2);
      if (m) {
        ctx.strokeStyle = "rgba(255,255,255,0.65)"; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(m.x, m.y, Math.max(4, 26 * m.s), 0, TAU); ctx.stroke();
      }
    }
    const cw = 15 * s, ch = 13 * s;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.sin(f.spin) * 0.16);
    ctx.fillStyle = "#b07a45"; ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
    ctx.strokeStyle = "#7c5327"; ctx.lineWidth = Math.max(1, 2 * s);
    ctx.strokeRect(-cw / 2, -ch / 2, cw, ch);
    ctx.beginPath(); ctx.moveTo(-cw / 2, 0); ctx.lineTo(cw / 2, 0); ctx.stroke();
    ctx.restore();
    if (f.chute > 0.15 && !f.done) {  // parachute canopy
      const r = 30 * s * f.chute;
      ctx.fillStyle = "#ff8c42";
      ctx.beginPath(); ctx.arc(p.x, p.y - ch - r * 0.55, r, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#ffd166";
      ctx.beginPath(); ctx.arc(p.x, p.y - ch - r * 0.55, r * 0.55, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(255,240,220,0.8)"; ctx.lineWidth = 1;
      for (const side of [-1, 0, 1]) {
        ctx.beginPath(); ctx.moveTo(p.x + side * r, p.y - ch - r * 0.55);
        ctx.lineTo(p.x, p.y - ch / 2); ctx.stroke();
      }
    }
  }
  for (const pt of S.particles) {
    const p = project(pt.x, pt.y, pt.z);
    if (!p) continue;
    ctx.globalAlpha = clamp(pt.life, 0, 1);
    ctx.fillStyle = pt.colour;
    ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.4, 4.4 * p.s), 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // gulls
  ctx.strokeStyle = "rgba(255,246,230,0.9)"; ctx.lineWidth = 1.8;
  for (const b of S.birds) {
    const p = project(b.x, b.y, b.z);
    if (!p || p.z > 2400) continue;
    const flap = Math.sin(S.t * 9 + b.ph * 4) * 7 * p.s * 2;
    const wdt = 15 * p.s * 2;
    ctx.beginPath();
    ctx.moveTo(p.x - wdt, p.y - flap); ctx.quadraticCurveTo(p.x, p.y + 3, p.x + wdt, p.y - flap);
    ctx.stroke();
  }
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// ---------- the seaplane ----------
function drawPlaneChase() {
  const p = S.plane;
  // soft shadow on water / land
  const ground = Math.max(terrainH(p.x, p.z), 0);
  const sh = project(p.x + 26, ground + 1.5, p.z - 14);
  if (sh && p.y - ground < 520) {
    ctx.fillStyle = `rgba(20,16,40,${clamp(0.34 - (p.y - ground) / 1600, 0.05, 0.34)})`;
    ctx.beginPath(); ctx.ellipse(sh.x, sh.y, 150 * sh.s, 34 * sh.s, -p.bank * 0.4, 0, TAU); ctx.fill();
  }
  const c = project(p.x, p.y, p.z);
  if (!c) return;
  const u = Math.min(W, H) / 720;               // plane scale unit
  ctx.save();
  ctx.translate(c.x, c.y + 8 * u);
  ctx.rotate(-p.bank * 0.82);
  const wingSpan = 330 * u, wingY = 6 * u;
  // tailplane + fin
  ctx.fillStyle = "#e85d3d";
  ctx.beginPath();
  ctx.moveTo(-86 * u, 34 * u); ctx.lineTo(86 * u, 34 * u);
  ctx.lineTo(64 * u, 48 * u); ctx.lineTo(-64 * u, 48 * u); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#f2762e";
  ctx.beginPath();
  ctx.moveTo(-7 * u, 44 * u); ctx.lineTo(0, -34 * u); ctx.lineTo(9 * u, 44 * u); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#ffd166";
  ctx.beginPath(); ctx.arc(0, -22 * u, 6.5 * u, 0, TAU); ctx.fill();
  // main wing (high wing, sunset-orange with cream tips)
  const wingGrad = ctx.createLinearGradient(-wingSpan / 2, 0, wingSpan / 2, 0);
  wingGrad.addColorStop(0, "#c94f4f"); wingGrad.addColorStop(0.18, "#f2762e");
  wingGrad.addColorStop(0.5, "#ffb35c"); wingGrad.addColorStop(0.82, "#f2762e");
  wingGrad.addColorStop(1, "#c94f4f");
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.moveTo(-wingSpan / 2, wingY - 4 * u);
  ctx.quadraticCurveTo(-wingSpan * 0.22, wingY - 17 * u, 0, wingY - 15 * u);
  ctx.quadraticCurveTo(wingSpan * 0.22, wingY - 17 * u, wingSpan / 2, wingY - 4 * u);
  ctx.lineTo(wingSpan / 2 - 12 * u, wingY + 13 * u);
  ctx.quadraticCurveTo(0, wingY + 4 * u, -wingSpan / 2 + 12 * u, wingY + 13 * u);
  ctx.closePath(); ctx.fill();
  // ailerons deflect with bank input
  ctx.fillStyle = "rgba(120,40,40,0.55)";
  const ail = clamp(p.bank, -1, 1) * 9 * u;
  ctx.fillRect(-wingSpan / 2 + 14 * u, wingY + 8 * u + ail, 74 * u, 6 * u);
  ctx.fillRect(wingSpan / 2 - 88 * u, wingY + 8 * u - ail, 74 * u, 6 * u);
  // nav lights
  const blink = Math.sin(S.t * 5) > 0;
  ctx.fillStyle = blink ? "#ff5964" : "#8c2f39";
  ctx.beginPath(); ctx.arc(-wingSpan / 2 + 4 * u, wingY + 2 * u, 5.5 * u, 0, TAU); ctx.fill();
  ctx.fillStyle = blink ? "#37d67a" : "#1f7a4d";
  ctx.beginPath(); ctx.arc(wingSpan / 2 - 4 * u, wingY + 2 * u, 5.5 * u, 0, TAU); ctx.fill();
  // fuselage
  const bodyGrad = ctx.createLinearGradient(0, -52 * u, 0, 58 * u);
  bodyGrad.addColorStop(0, "#fff1d6"); bodyGrad.addColorStop(0.55, "#f7c873");
  bodyGrad.addColorStop(1, "#e85d3d");
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(0, 2 * u, 34 * u, 56 * u, 0, 0, TAU); ctx.fill();
  // cheatline + cabin windows
  ctx.fillStyle = "#2a9d8f";
  ctx.beginPath(); ctx.ellipse(0, 16 * u, 33 * u, 13 * u, 0, 0, Math.PI); ctx.fill();
  ctx.fillStyle = "#173f5f";
  ctx.beginPath(); ctx.ellipse(0, -26 * u, 24 * u, 19 * u, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = "rgba(170,225,255,0.75)";
  ctx.beginPath(); ctx.ellipse(-8 * u, -33 * u, 11 * u, 7 * u, -0.5, 0, TAU); ctx.fill();
  // pilot silhouette
  ctx.fillStyle = "#5a3a2a";
  ctx.beginPath(); ctx.arc(0, -24 * u, 8.5 * u, 0, TAU); ctx.fill();
  ctx.fillStyle = "#f2762e";
  ctx.fillRect(-9 * u, -35 * u, 18 * u, 6 * u);
  // floats on struts
  ctx.strokeStyle = "#7c5327"; ctx.lineWidth = 4.5 * u;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 18 * u, 34 * u); ctx.lineTo(side * 56 * u, 74 * u); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(side * 30 * u, 18 * u); ctx.lineTo(side * 56 * u, 74 * u); ctx.stroke();
    ctx.fillStyle = "#2a9d8f";
    ctx.beginPath(); ctx.ellipse(side * 58 * u, 82 * u, 15 * u, 30 * u, side * 0.1, 0, TAU); ctx.fill();
    ctx.fillStyle = "#ffd166";
    ctx.beginPath(); ctx.ellipse(side * 58 * u, 58 * u, 13 * u, 9 * u, 0, 0, TAU); ctx.fill();
  }
  // spinning prop disc at the nose (seen edge-on from behind, a shimmer)
  ctx.fillStyle = "rgba(40,26,30,0.30)";
  ctx.beginPath(); ctx.ellipse(0, -52 * u, 52 * u, 9 * u, Math.sin(p.prop) * 0.12, 0, TAU); ctx.fill();
  ctx.restore();
}
function gauge(x, y, r, frac, label, value, colour) {
  ctx.fillStyle = "#141824";
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.strokeStyle = "#3d4a63"; ctx.lineWidth = 2.4; ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
    ctx.strokeStyle = i % 5 === 0 ? "#ffe9c4" : "#7d8aa5"; ctx.lineWidth = i % 5 === 0 ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78);
    ctx.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92);
    ctx.stroke();
  }
  const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = colour; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x, y);
  ctx.lineTo(x + Math.cos(na) * r * 0.74, y + Math.sin(na) * r * 0.74); ctx.stroke();
  ctx.fillStyle = "#ffe9c4"; ctx.beginPath(); ctx.arc(x, y, 3.4, 0, TAU); ctx.fill();
  ctx.font = "600 10px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "#9fb2cc";
  ctx.fillText(label, x, y + r * 0.52);
  ctx.font = "700 13px system-ui, sans-serif"; ctx.fillStyle = "#fff3cd";
  ctx.fillText(value, x, y + r * 0.52 + 15);
}
function drawCockpit() {
  const p = S.plane;
  const u = Math.min(W, H) / 720;
  // window pillars + glareshield
  ctx.fillStyle = "#241a2e";
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(W * 0.16, 0); ctx.lineTo(W * 0.30, H * 0.62); ctx.lineTo(0, H * 0.78);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W, 0); ctx.lineTo(W * 0.84, 0); ctx.lineTo(W * 0.70, H * 0.62); ctx.lineTo(W, H * 0.78);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(0, 0, W, H * 0.055);
  // nose + prop blur
  ctx.fillStyle = "#e85d3d";
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.70, 120 * u, 44 * u, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = "rgba(30,20,26,0.35)";
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.665, 150 * u, 15 * u, Math.sin(p.prop) * 0.1, 0, TAU); ctx.fill();
  // instrument panel
  const panelY = H * 0.70;
  const pg = ctx.createLinearGradient(0, panelY, 0, H);
  pg.addColorStop(0, "#2c3247"); pg.addColorStop(1, "#161b29");
  ctx.fillStyle = pg;
  ctx.beginPath();
  ctx.moveTo(W * 0.06, H); ctx.lineTo(W * 0.13, panelY);
  ctx.quadraticCurveTo(W / 2, panelY - 34 * u, W * 0.87, panelY);
  ctx.lineTo(W * 0.94, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#f2762e"; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(W * 0.13, panelY);
  ctx.quadraticCurveTo(W / 2, panelY - 34 * u, W * 0.87, panelY); ctx.stroke();
  const gy = panelY + 78 * u, gr = 47 * u;
  // attitude indicator
  const ax = W / 2, ay = gy;
  ctx.save();
  ctx.beginPath(); ctx.arc(ax, ay, gr, 0, TAU); ctx.clip();
  ctx.translate(ax, ay); ctx.rotate(p.bank * 0.9);
  const horizon = clamp(p.pitch, -0.6, 0.6) * gr * 1.15;
  ctx.fillStyle = "#f28c4b"; ctx.fillRect(-gr, -gr, gr * 2, gr + horizon);
  ctx.fillStyle = "#31556e"; ctx.fillRect(-gr, horizon, gr * 2, gr * 2);
  ctx.strokeStyle = "#fff3cd"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-gr, horizon); ctx.lineTo(gr, horizon); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = "#3d4a63"; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(ax, ay, gr, 0, TAU); ctx.stroke();
  ctx.strokeStyle = "#ffd166"; ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(ax - 30 * u, ay); ctx.lineTo(ax - 9 * u, ay); ctx.lineTo(ax, ay + 8 * u);
  ctx.lineTo(ax + 9 * u, ay); ctx.lineTo(ax + 30 * u, ay); ctx.stroke();
  ctx.font = "600 10px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "#9fb2cc";
  ctx.fillText("ATTITUDE", ax, ay + gr * 0.62);
  const knots = Math.round(p.speed * 1.944);
  const feet = Math.max(0, Math.round(p.y * 3.281));
  gauge(ax - 128 * u, gy, gr, knots / 230, "SPEED kt", String(knots), "#7bf1a8");
  gauge(ax + 128 * u, gy, gr, (feet % 1000) / 1000, "ALT ft", String(feet), "#ffd166");
  gauge(ax - 248 * u, gy, gr * 0.86, p.throttle, "THROTTLE", `${Math.round(p.throttle * 100)}%`, "#ff9e6b");
  gauge(ax + 248 * u, gy, gr * 0.86, S.fuel / 100, "FUEL", `${Math.round(S.fuel)}%`, S.fuel < 22 ? "#ff5964" : "#9ad1ff");
  // yoke that moves with bank/pitch
  ctx.save();
  ctx.translate(W / 2 + p.bank * 46 * u, H * 0.965 - p.pitch * 40 * u);
  ctx.rotate(p.bank * 0.75);
  ctx.strokeStyle = "#0f121c"; ctx.lineWidth = 13 * u; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(-86 * u, 0); ctx.quadraticCurveTo(0, 34 * u, 86 * u, 0); ctx.stroke();
  ctx.strokeStyle = "#39435c"; ctx.lineWidth = 5 * u;
  ctx.beginPath(); ctx.moveTo(-86 * u, -3 * u); ctx.quadraticCurveTo(0, 30 * u, 86 * u, -3 * u); ctx.stroke();
  ctx.fillStyle = "#f2762e";
  ctx.beginPath(); ctx.arc(0, 16 * u, 13 * u, 0, TAU); ctx.fill();
  ctx.restore();
  // warning lamps
  const lamps = [
    ["STALL", p.stall, "#ff5964"], ["FUEL", S.fuel < 22, "#ffb35c"],
    ["HULL", S.hull < 45, "#ff5964"], ["DROP", S.crates > 0, "#7bf1a8"],
  ];
  lamps.forEach(([label, on, colour], i) => {
    const lx = W / 2 + (i - 1.5) * 92 * u, ly = panelY + 16 * u;
    ctx.fillStyle = on ? colour : "#232a3d";
    roundRect(lx - 34 * u, ly, 68 * u, 20 * u, 6 * u); ctx.fill();
    ctx.font = `700 ${11 * u}px system-ui, sans-serif`; ctx.textAlign = "center";
    ctx.fillStyle = on ? "#1b1026" : "#5c6a86";
    ctx.fillText(label, lx, ly + 14.5 * u);
  });
}

// ---------- HUD ----------
function panel(x, y, w, h) {
  ctx.fillStyle = "rgba(18,16,38,0.62)";
  roundRect(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = "rgba(255,209,102,0.35)"; ctx.lineWidth = 1.2; ctx.stroke();
}
function drawHUD() {
  const p = S.plane;
  const knots = Math.round(p.speed * 1.944);
  const feet = Math.max(0, Math.round(p.y * 3.281));
  const headingDeg = ((Math.atan2(Math.sin(p.heading), Math.cos(p.heading)) * 180 / Math.PI) + 360) % 360;
  // score block
  panel(18, 16, 252, 96);
  ctx.textAlign = "left"; ctx.fillStyle = "#ffe9c4";
  ctx.font = "800 27px Georgia, serif";
  ctx.fillText(`SCORE ${S.score}`, 34, 50);
  ctx.font = "600 14.5px system-ui, sans-serif"; ctx.fillStyle = "#cfe3ff";
  const mm = Math.floor(S.time / 60), ss = String(Math.floor(S.time % 60)).padStart(2, "0");
  ctx.fillText(`TIME ${mm}:${ss}   BOATS ${S.fedCount}/6   RINGS ${S.ringsHit}/6`, 34, 76);
  for (let i = 0; i < 6; i++) {
    ctx.beginPath(); ctx.arc(42 + i * 30, 96, 9, 0, TAU);
    if (boats[i].fed) { ctx.fillStyle = "#7bf1a8"; ctx.fill(); }
    ctx.strokeStyle = "#ffd166"; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.fillStyle = "#cfe3ff"; ctx.font = "600 12.5px system-ui, sans-serif";
  ctx.fillText(`crates ${S.crates}`, 210, 100);
  // compass tape
  const cw = Math.min(560, W * 0.44), cx0 = W / 2 - cw / 2;
  panel(cx0, 16, cw, 52);
  ctx.save(); roundRect(cx0, 16, cw, 52, 14); ctx.clip();
  ctx.textAlign = "center";
  for (let d = -70; d <= 70; d += 5) {
    const deg = ((Math.round(headingDeg / 5) * 5 + d) % 360 + 360) % 360;
    const x = W / 2 + (d - (headingDeg - Math.round(headingDeg / 5) * 5)) * (cw / 130);
    ctx.strokeStyle = "rgba(255,233,196,0.75)"; ctx.lineWidth = deg % 30 === 0 ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(x, 24); ctx.lineTo(x, deg % 30 === 0 ? 38 : 32); ctx.stroke();
    if (deg % 30 === 0) {
      const names = { 0: "N", 90: "E", 180: "S", 270: "W" };
      ctx.font = "700 15px system-ui, sans-serif";
      ctx.fillStyle = names[deg] ? "#ffd166" : "#e8eefc";
      ctx.fillText(names[deg] || String(deg / 10), x, 58);
    }
  }
  ctx.restore();
  ctx.fillStyle = "#ffd166";
  ctx.beginPath(); ctx.moveTo(W / 2 - 9, 70); ctx.lineTo(W / 2 + 9, 70); ctx.lineTo(W / 2, 82); ctx.closePath(); ctx.fill();
  ctx.font = "800 16px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "#fff3cd";
  ctx.fillText(`HDG ${String(Math.round(headingDeg)).padStart(3, "0")}°`, W / 2, 100);
  // objective banner + marker
  const obj = objective();
  const dist = Math.hypot(p.x - obj.x, p.z - obj.z);
  panel(W / 2 - 205, 108, 410, 38);
  ctx.font = "700 17px Georgia, serif"; ctx.fillStyle = "#ffe9c4";
  ctx.fillText(`${obj.label}  ·  ${(dist / 1000).toFixed(1)} km`, W / 2, 133);
  const op = project(obj.x, obj.y + 60 + Math.sin(S.t * 3) * 8, obj.z);
  const bearing = Math.atan2(obj.x - p.x, obj.z - p.z);
  const rel = angDiff(bearing, p.heading);
  if (op && Math.abs(rel) < 1.25 && op.x > 30 && op.x < W - 30 && op.y > 60 && op.y < H - 60) {
    ctx.strokeStyle = "#7bf1a8"; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(op.x, op.y, 17, 0, TAU); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(op.x - 26, op.y); ctx.lineTo(op.x - 10, op.y);
    ctx.moveTo(op.x + 10, op.y); ctx.lineTo(op.x + 26, op.y);
    ctx.moveTo(op.x, op.y - 26); ctx.lineTo(op.x, op.y - 10);
    ctx.stroke();
  } else {
    // off-screen arrow at the edge
    const ax = clamp(W / 2 + Math.sin(rel) * W * 0.42, 44, W - 44);
    const ay = clamp(H / 2 - Math.cos(rel) * H * 0.3, 170, H - 130);
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(rel);
    ctx.fillStyle = "#7bf1a8";
    ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(13, 12); ctx.lineTo(0, 5); ctx.lineTo(-13, 12);
    ctx.closePath(); ctx.fill(); ctx.restore();
  }
  // speed + altitude tapes
  tape(26, H * 0.30, H * 0.42, knots, 20, "SPEED kt", "#7bf1a8");
  tape(W - 118, H * 0.30, H * 0.42, feet, 200, "ALT ft", "#ffd166");
  // throttle / fuel / hull bars
  panel(18, H - 128, 268, 110);
  bar(34, H - 104, 170, p.throttle, "#7bf1a8", "THROTTLE");
  bar(34, H - 74, 170, S.fuel / 100, S.fuel < 22 ? "#ff5964" : "#ffb35c", "FUEL");
  bar(34, H - 44, 170, Math.max(0, S.hull) / 100, S.hull < 45 ? "#ff5964" : "#9ad1ff", "HULL");
  drawMinimap();
  // centre message
  if (S.msgT > 0 && S.msg) {
    ctx.globalAlpha = clamp(S.msgT, 0, 1);
    panel(W / 2 - 330, H - 86, 660, 46);
    ctx.font = "700 19px Georgia, serif"; ctx.textAlign = "center"; ctx.fillStyle = "#fff3cd";
    ctx.fillText(S.msg, W / 2, H - 56);
    ctx.globalAlpha = 1;
  }
  // warnings
  const ground = terrainH(p.x, p.z);
  let warn = "";
  if (p.stall) warn = "STALL — nose down, add throttle!";
  else if (p.y - Math.max(ground, 0) < 55 && p.vy < -6) warn = "SINK RATE — pull up!";
  else if (S.fuel < 14) warn = "LOW FUEL";
  if (warn && Math.sin(S.t * 7) > -0.35) {
    ctx.font = "800 22px system-ui, sans-serif"; ctx.textAlign = "center";
    ctx.fillStyle = "#ff5964";
    ctx.fillText(warn, W / 2, H * 0.24);
  }
  if (S.flash > 0) { ctx.fillStyle = `rgba(255,70,60,${S.flash * 0.32})`; ctx.fillRect(0, 0, W, H); }
}
function tape(x, y, h, value, stepVal, label, colour) {
  panel(x, y, 92, h);
  ctx.save(); roundRect(x, y, 92, h, 14); ctx.clip();
  ctx.textAlign = "center";
  const pxPer = h / (stepVal * 6);
  const base = Math.round(value / stepVal) * stepVal;
  for (let v = base - stepVal * 4; v <= base + stepVal * 4; v += stepVal) {
    if (v < 0) continue;
    const yy = y + h / 2 - (v - value) * pxPer;
    ctx.strokeStyle = "rgba(255,233,196,0.7)"; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x + 8, yy); ctx.lineTo(x + 24, yy);
    ctx.moveTo(x + 68, yy); ctx.lineTo(x + 84, yy); ctx.stroke();
    ctx.font = "600 14px system-ui, sans-serif"; ctx.fillStyle = "#dbe7ff";
    ctx.fillText(String(v), x + 46, yy + 5);
  }
  ctx.restore();
  ctx.fillStyle = colour;
  roundRect(x + 4, y + h / 2 - 19, 84, 38, 9); ctx.fill();
  ctx.font = "800 21px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "#1b1026";
  ctx.fillText(String(value), x + 46, y + h / 2 + 8);
  ctx.font = "700 11.5px system-ui, sans-serif"; ctx.fillStyle = "rgba(255,233,196,0.85)";
  ctx.fillText(label, x + 46, y - 8);
}
function bar(x, y, w, frac, colour, label) {
  ctx.font = "700 12px system-ui, sans-serif"; ctx.textAlign = "left"; ctx.fillStyle = "#cfe3ff";
  ctx.fillText(label, x, y + 4);
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  roundRect(x + 74, y - 8, w - 40, 15, 7); ctx.fill();
  ctx.fillStyle = colour;
  if (frac > 0.01) { roundRect(x + 74, y - 8, (w - 40) * clamp(frac, 0, 1), 15, 7); ctx.fill(); }
}
function drawMinimap() {
  const mw = 196, mh = 196, mx = W - mw - 18, my = 16;
  panel(mx, my, mw, mh + 24);
  ctx.save(); roundRect(mx, my, mw, mh + 24, 14); ctx.clip();
  const toMap = (x, z) => [mx + mw / 2 + x / 62, my + mh / 2 - z / 62];
  // coast hint: sample the heightfield coarsely
  for (let gx = -34; gx < 34; gx += 3) {
    for (let gz = -34; gz < 34; gz += 3) {
      const wx = gx * 165, wz = gz * 165;
      const [px, py] = toMap(wx, wz);
      ctx.fillStyle = terrainH(wx, wz) > 0 ? "rgba(150,160,90,0.85)" : "rgba(38,84,120,0.9)";
      ctx.fillRect(px - 4, py - 4, 8, 8);
    }
  }
  const [sx, sy] = toMap(strip.x, strip.z);
  ctx.fillStyle = S.fedCount >= boats.length ? "#7bf1a8" : "#cfe3ff";
  ctx.fillRect(sx - 3, sy - 9, 6, 18);
  for (const b of boats) {
    const [bx, by] = toMap(b.x, b.z);
    ctx.fillStyle = b.fed ? "#7bf1a8" : "#ffd166";
    ctx.beginPath(); ctx.arc(bx, by, 4.6, 0, TAU); ctx.fill();
  }
  for (const r of rings) {
    if (r.taken) continue;
    const [rx2, ry2] = toMap(r.x, r.z);
    ctx.strokeStyle = "rgba(255,209,102,0.8)"; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(rx2, ry2, 4, 0, TAU); ctx.stroke();
  }
  for (const st of storms) {
    const [stx, sty] = toMap(st.x, st.z);
    ctx.fillStyle = "rgba(70,58,105,0.75)";
    ctx.beginPath(); ctx.arc(stx, sty, st.r / 62, 0, TAU); ctx.fill();
  }
  const [px, py] = toMap(S.plane.x, S.plane.z);
  ctx.save(); ctx.translate(px, py); ctx.rotate(S.plane.heading);
  ctx.fillStyle = "#fff3cd";
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7);
  ctx.closePath(); ctx.fill(); ctx.restore();
  ctx.restore();
  ctx.font = "700 11.5px system-ui, sans-serif"; ctx.textAlign = "left"; ctx.fillStyle = "#ffe9c4";
  ctx.fillText("EMBER COAST", mx + 12, my + mh + 17);
}

// ---------- screens ----------
function drawTitle() {
  const g = ctx.createLinearGradient(0, H * 0.42, 0, H);
  g.addColorStop(0, "rgba(27,16,38,0)"); g.addColorStop(1, "rgba(27,16,38,0.78)");
  ctx.fillStyle = g; ctx.fillRect(0, H * 0.42, W, H * 0.58);
  ctx.textAlign = "center";
  ctx.font = `800 ${clamp(W * 0.055, 40, 76)}px Georgia, serif`;
  ctx.fillStyle = "rgba(27,16,38,0.55)";
  ctx.fillText("EMBER COAST RESCUE", W / 2 + 3, H * 0.20 + 3);
  const tg = ctx.createLinearGradient(0, H * 0.12, 0, H * 0.22);
  tg.addColorStop(0, "#fff3cd"); tg.addColorStop(1, "#ffb35c");
  ctx.fillStyle = tg;
  ctx.fillText("EMBER COAST RESCUE", W / 2, H * 0.20);
  ctx.font = "italic 600 20px Georgia, serif"; ctx.fillStyle = "#ffe9c4";
  ctx.fillText("Six hungry boats. Nine crates. One sunset to feed them all.", W / 2, H * 0.20 + 42);
  const bw = Math.min(760, W * 0.86);
  panel(W / 2 - bw / 2, H * 0.56, bw, 218);
  ctx.font = "600 16.5px system-ui, sans-serif"; ctx.fillStyle = "#e8eefc";
  const lines = [
    "W / S or ↑ / ↓ — pitch        A / D or ← / → — bank & turn",
    "Shift / Ctrl — throttle        hold mouse — steer",
    "SPACE (or double-click) — drop a supply crate",
    "C — chase ⇄ cockpit        B — air brake        P — pause        M — mute        R — restart",
    "",
    "Lead each boat: crates drift east on the evening breeze.",
    "Thread golden rings for bonus points. Mind the storm cells.",
    "Feed all six, then splash down gently on the harbour strip.",
  ];
  lines.forEach((line, i) => ctx.fillText(line, W / 2, H * 0.56 + 40 + i * 23));
  const pulse = 0.75 + Math.sin(S.t * 3.4) * 0.25;
  ctx.globalAlpha = pulse;
  ctx.font = "800 24px Georgia, serif"; ctx.fillStyle = "#7bf1a8";
  ctx.fillText("Press ENTER or click to take off", W / 2, H * 0.56 + 262);
  ctx.globalAlpha = 1;
  if (S.best > 0) {
    ctx.font = "600 15px system-ui, sans-serif"; ctx.fillStyle = "#cfe3ff";
    ctx.fillText(`Best score ${S.best}`, W / 2, H * 0.56 + 292);
  }
}
function drawEnd() {
  ctx.fillStyle = "rgba(20,12,34,0.55)"; ctx.fillRect(0, 0, W, H);
  const bw = Math.min(680, W * 0.88), bh = 330;
  panel(W / 2 - bw / 2, H / 2 - bh / 2, bw, bh);
  ctx.textAlign = "center";
  ctx.font = "800 44px Georgia, serif";
  ctx.fillStyle = S.mode === "won" ? "#7bf1a8" : "#ff8c7a";
  ctx.fillText(S.mode === "won" ? "ALL BOATS FED!" : "FLIGHT OVER", W / 2, H / 2 - bh / 2 + 66);
  ctx.font = "600 18px Georgia, serif"; ctx.fillStyle = "#ffe9c4";
  wrapText(S.endText || "", W / 2, H / 2 - bh / 2 + 108, bw - 90, 26);
  const grade = S.score >= 5200 ? "S" : S.score >= 4200 ? "A" : S.score >= 3200 ? "B" : S.score >= 2000 ? "C" : "D";
  ctx.font = "800 54px Georgia, serif"; ctx.fillStyle = "#ffd166";
  ctx.fillText(`SCORE ${S.score}`, W / 2, H / 2 + 42);
  ctx.font = "700 19px system-ui, sans-serif"; ctx.fillStyle = "#cfe3ff";
  ctx.fillText(`Boats ${S.fedCount}/6 · Rings ${S.ringsHit}/6 · Grade ${grade} · Best ${S.best}`, W / 2, H / 2 + 80);
  if (S.bonusLine) { ctx.font = "600 15.5px system-ui, sans-serif"; ctx.fillText(S.bonusLine, W / 2, H / 2 + 108); }
  ctx.font = "800 21px Georgia, serif"; ctx.fillStyle = "#7bf1a8";
  ctx.fillText("Press R or click to fly again", W / 2, H / 2 + bh / 2 - 30);
}
function wrapText(text, x, y, maxW, lh) {
  const words = text.split(" ");
  let line = "", yy = y;
  for (const word of words) {
    if (ctx.measureText(line + word).width > maxW && line) {
      ctx.fillText(line.trim(), x, yy); yy += lh; line = "";
    }
    line += word + " ";
  }
  if (line.trim()) ctx.fillText(line.trim(), x, yy);
}
function drawPaused() {
  ctx.fillStyle = "rgba(20,12,34,0.5)"; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.font = "800 46px Georgia, serif"; ctx.fillStyle = "#fff3cd";
  ctx.fillText("PAUSED", W / 2, H / 2 - 10);
  ctx.font = "600 18px system-ui, sans-serif"; ctx.fillStyle = "#cfe3ff";
  ctx.fillText("P or Esc to resume · R to restart", W / 2, H / 2 + 30);
}

// ---------- frame ----------
function draw() {
  setupCamera();
  drawSky();
  drawTerrain();
  drawStrip();
  // far-to-near for the billboard-ish objects
  const items = [];
  for (const b of boats) items.push({ d: Math.hypot(b.x - cam.x, b.z - cam.z), fn: () => drawBoat(b) });
  for (const r of rings) items.push({ d: Math.hypot(r.x - cam.x, r.z - cam.z), fn: () => drawRing(r) });
  for (const tb of turbines) items.push({ d: Math.hypot(tb.x - cam.x, tb.z - cam.z), fn: () => drawTurbine(tb) });
  items.push({ d: Math.hypot(lighthouse.x - cam.x, lighthouse.z - cam.z), fn: drawLighthouse });
  items.sort((a, b) => b.d - a.d);
  drawVillages();
  for (const it of items) it.fn();
  drawCratesAndParticles();
  drawClouds();
  drawStorms();
  if (S.cam === "chase") drawPlaneChase(); else drawCockpit();
  if (S.mode === "title") drawTitle();
  else {
    drawHUD();
    if (S.mode === "paused") drawPaused();
    if (S.mode === "won" || S.mode === "lost") drawEnd();
  }
}

// exposed for automated play-testing in a headless browser
window.emberCoast = { S, boats, rings, strip, reset, startFlight, dropCrate, step, terrainH };

// ---------- screenshot staging (?shot=…) — real renders of this code ----------
const shot = new URLSearchParams(location.search).get("shot");
if (shot) {
  const p = S.plane;
  if (shot === "chase") {
    S.mode = "fly"; S.cam = "chase"; S.score = 2480; S.fedCount = 2; boats[0].fed = boats[1].fed = true;
    p.x = -2650; p.z = -520; p.y = 300; p.heading = 0.55; p.bank = -0.34; p.pitch = 0.05; p.speed = 74;
    S.msg = "Little Comet fed! +812 (2/6)"; S.msgT = 99; S.time = 96; S.fuel = 78;
  } else if (shot === "cockpit") {
    S.mode = "fly"; S.cam = "cockpit"; S.score = 3610; S.fedCount = 4;
    boats.forEach((b, i) => { b.fed = [0, 1, 2, 4].includes(i); });
    p.x = -2350; p.z = 2150; p.y = 262; p.heading = 0.42; p.bank = 0.28; p.pitch = 0.03; p.speed = 71;
    S.msg = "Golden ring threaded! +438"; S.msgT = 99; S.time = 174; S.fuel = 61;
  } else if (shot === "drop") {
    S.mode = "fly"; S.cam = "chase"; S.score = 1240; S.fedCount = 1; boats[0].fed = true;
    p.x = -1820; p.z = 2050; p.y = 300; p.heading = -0.62; p.bank = 0.18; p.pitch = -0.04; p.speed = 68;
    S.falling.push({ x: -1935, z: 2210, y: 165, vx: -18, vz: 22, vy: -9, chute: 1, spin: 1.2 });
    S.msg = "Crate away — lead the Sardine Queen!"; S.msgT = 99; S.time = 58; S.fuel = 86; S.crates = 7;
  } else if (shot === "landing") {
    S.mode = "fly"; S.cam = "chase"; S.score = 4720; S.fedCount = 6;
    boats.forEach((b) => { b.fed = true; });
    p.x = strip.x - Math.sin(strip.heading) * 760; p.z = strip.z - Math.cos(strip.heading) * 760;
    p.y = 118; p.heading = strip.heading; p.bank = 0.06; p.pitch = -0.07; p.speed = 52; p.throttle = 0.34;
    S.msg = "All six boats fed! Land on the harbour strip."; S.msgT = 99; S.time = 286; S.fuel = 34;
  } else if (shot === "title") {
    S.mode = "title";
    p.x = -1500; p.z = -1900; p.y = 330; p.heading = 0.55; p.bank = -0.22; p.speed = 70;
  }
  S.t = 12.4;
}

// title-screen attract mode: gentle autopilot circle
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (S.mode === "title" && !shot) {
    const p = S.plane;
    p.heading += dt * 0.055;
    p.bank += (-0.24 - p.bank) * dt;
    p.x += Math.sin(p.heading) * p.speed * dt;
    p.z += Math.cos(p.heading) * p.speed * dt;
    p.y += (330 - p.y) * dt * 0.4;
    p.prop += dt * 30;
    S.t += dt;
    for (const c of clouds) { c.x += c.drift * dt; if (c.x > 8000) c.x = -8000; }
  } else if (!shot) {
    step(dt);
  } else {
    S.t += dt * 0.25;   // staged shots stay composed, water still glitters
  }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
