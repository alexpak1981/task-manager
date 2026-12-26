// +1 City Smash: game state, input, camera, combat, army, boss and UI.
import * as THREE from 'three';
import { GLTFLoader } from '../lib/jsm/loaders/GLTFLoader.js';
import { Stage, THEMES, U, LAND, PITCH } from './render.js';
import { Actor } from './actor.js';
import { City, TYPES } from './city.js';
import { FX } from './fx.js';
import { audio } from './audio.js';

const $ = (i) => document.getElementById(i), cl = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, V3 = THREE.Vector3;
const rnd = (a, b) => a + Math.random() * (b - a), damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const angle = (a, b) => { let d = (b - a) % 6.28318; if (d > Math.PI) d -= 6.28318; if (d < -Math.PI) d += 6.28318; return d; };
const fmt = (n) => (n < 1e4 ? Math.floor(n).toLocaleString('en-US') : n < 1e6 ? (n / 1e3).toFixed(1) + 'K' : (n / 1e6).toFixed(2) + 'M');
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const KEY = 'plus-one-city-smash';

const FORMS = [[0, 'Hatchling'], [5, 'Street menace'], [12, 'Block breaker'], [25, 'Skyline stalker'], [45, 'Titan'], [75, 'Kaiju king'], [110, 'World ender']];
const UPS = [
  { id: 'might', n: 'Might', d: (l) => `Every hit: +${(l + 2) * (S.city + 1)} size`, c: 15, g: 1.75 },
  { id: 'claws', n: 'Claws', d: () => '+25% damage', c: 25, g: 1.62 },
  { id: 'legs', n: 'Legs', d: () => '+7% speed', c: 30, g: 1.6, max: 15 },
  { id: 'stomp', n: 'Stomp', d: () => 'Wider, sooner', c: 40, g: 1.7, max: 12 },
  { id: 'fire', n: 'Fire', d: () => 'Longer, hotter breath', c: 60, g: 1.65, max: 15 },
];
const BOSS_AT = 0.6;
const fresh = () => ({ v: 1, city: 0, coins: 0, P: 0, up: { might: 0, claws: 0, legs: 0, stomp: 0, fire: 0 }, dead: [], hits: 0, best: 0, time: 0, sound: true, auto: false, shake: !calm });
let S = fresh();
const sizeOf = (P) => { const h = 2 + 0.21 * P ** 0.5 + 0.0011 * P; return h < 100 ? h : 100 + 45 * (1 - Math.exp(-(h - 100) / 90)); };

let stage, city, fx, hero, boss, units, mode = 'load', cam = { yaw: Math.PI, pitch: 0.34, zoom: 1, idle: 9, shake: 0, focus: 0, d: 10 };
const P = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, H: 2, vis: 2, rage: 0, cd: 0, stomp: 0, breath: 0, combo: 0, ct: 0, hp: 100, hurt: 0, ko: 0, n: 0, tier: 0, swing: null, strides: 0 };
const later = [], after = (t, f) => later.push({ t, f }); // runs on game time, so pausing holds it
let slow = 0, stop = 0, T = 0, paused = false, heat = 0, armyT = 0, pops = 0, bossIn = false, hurtT = 0, timber = -9;

const plus = () => (S.up.might + 1) * (S.city + 1);
const mult = () => 1 + Math.min(2, Math.floor(P.combo / 15) * 0.25);
const power = () => P.H ** 1.5 * (1 + 0.25 * S.up.claws) / (1 + 0.55 * S.city);
const cost = (u) => Math.round(u.c * u.g ** S.up[u.id]);

// ------------------------------------------------------------------ boot
async function load() {
  const bar = document.querySelector('#load i'), res = await fetch('assets/models.glb').catch(() => null);
  const total = 4542696, parts = []; let got = 0; const rd = res?.ok ? res.body.getReader() : null;
  while (rd) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; bar.style.width = Math.min(100, got / total * 100) + '%'; }
  let buf = await new Blob(parts).arrayBuffer();
  if (new TextDecoder().decode(buf.slice(0, 4)) !== 'glTF') buf = Uint8Array.from(atob((await import('../assets/models-embedded.js')).default), (c) => c.charCodeAt(0)).buffer; // hosts that refuse .glb files
  const gltf = await new GLTFLoader().parseAsync(buf, ''), md = {}, rigs = {};
  for (const o of [...gltf.scene.children]) {
    if (/Rig$/.test(o.name)) { rigs[o.name] = o; continue; } if (!o.isMesh) continue;
    const [n, p] = o.name.split('__p'); const m = md[n] ??= { parts: [] }; o.geometry.computeBoundingSphere();
    if (p === undefined) m.geometry = o.geometry; else m.parts.push({ geometry: o.geometry, off: o.position.clone(), r: o.geometry.boundingSphere.radius });
  }
  return { md, rigs };
}
const unzip = (d) => { if (d && d.v === 1) S = { ...fresh(), ...d, up: { ...fresh().up, ...d.up } }; };
function save() { if (mode !== 'play') return; S.dead = city.items.filter((o) => !o.alive && !o.drive).map((o) => o.id); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* storage may be blocked */ } }

async function boot(hot) {
  try { unzip(JSON.parse(localStorage.getItem(KEY))); } catch { /* start fresh */ }
  unzip(hot?.save);
  const { md, rigs } = await load();
  stage = new Stage($('view')); city = new City(stage, md); fx = new FX(stage, md, city.solid);
  hero = new Actor(rigs.kaijuRig); stage.scene.add(hero.g); boss = new Actor(rigs.mechRig); boss.g.visible = false; stage.scene.add(boss.g); boss.on = false;
  units = { list: [], shots: [], tank: null };
  Object.assign(city.ev, { building: onBuilding, land: (b) => { if (fx.p.length < 700) fx.dust(b.x, 0.5, b.z, Math.min(9, b.big * 0.8), 2, dustC()); }, prop: null });
  openCity(true);
  P.H = P.vis = 62; P.x = 26; P.z = 118; P.yaw = 0.35; hero.play('roar', 2.6);
  drawShop(); hud(true); mode = 'title'; document.body.dataset.mode = 'title';
  const b = $('play'); b.disabled = false; b.textContent = S.P || S.city ? 'Continue' : 'Hatch'; $('fresh').hidden = !(S.P || S.city);
  b.onclick = () => { audio.start(); audio.mute(!S.sound); start(); };
  $('fresh').onclick = () => { S = { ...fresh(), sound: S.sound }; openCity(); audio.start(); start(); };
  requestAnimationFrame(loop);
}
const dustC = () => ['#e8cba8', '#7fa0ad', '#f2f8fb', '#a5705a'][S.city % 4];
function openCity(first) {
  const t = THEMES[S.city % THEMES.length]; stage.theme(S.city); city.build(S.city, t, S.dead); fx.theme(t); hero.mat.own.uHue.value = t.hue;
  const mk = (n, c, col) => { const m = city.inst(city.md[n].geometry, c, city.solid); for (let i = 0; i < c; i++) city.tint(m, i, ...col, 0); m.count = 0; return m; };
  later.length = units.list.length = units.shots.length = 0; units.tank = mk('tank', 14, [1, 1, 1]); units.heli = mk('heli', 10, [1, 1, 1]); units.rotor = mk('rotor', 10, [1, 1, 1]); units.missile = mk('missile', 40, [1, 1, 1]);
  boss.on = false; boss.g.visible = false; bossIn = false; $('boss').hidden = true; $('cname').textContent = t.name; if (!first) hud(true);
}
function start() {
  mode = 'play'; document.body.dataset.mode = 'play'; Object.assign(P, { x: 0, z: 5 * PITCH, yaw: Math.PI, vx: 0, vz: 0, H: sizeOf(S.P), vis: sizeOf(S.P), rage: 0, cd: 0, stomp: 0, breath: 0, combo: 0, hp: 100, ko: 0 });
  P.tier = tierOf(P.H); Object.assign(cam, { yaw: Math.PI, pitch: 0.3, zoom: 1, idle: 9 }); hero.act = null; hero.play('roar', 1.1); audio.roar(0.1);
  city.near(P.x, P.z, 5, (o) => { if (o.T.prop) city.wreck(o, P.x, P.z, 1); });
  toast(THEMES[S.city % 4].name, S.P ? 'Pick up where you left off.' : 'Start with the trees, hydrants, and cars.', 2.6); hud(true); save();
}
const tierOf = (h) => { let i = 0; while (i < FORMS.length - 1 && h >= FORMS[i + 1][0]) i++; return i; };

// ------------------------------------------------------------------ input
const keys = {}, look = { id: null }, stick = { id: null, x: 0, y: 0 }; let smash = false;
const K = { KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') { if (mode === 'play') pause(); return; } if (mode !== 'play' || paused) return;
  if (K[e.code]) { keys[K[e.code]] = 1; e.preventDefault(); } if (e.repeat) return;
  if (e.code === 'Space') { keys.hit = 1; e.preventDefault(); } if (e.code === 'KeyQ' || e.code === 'ShiftLeft') doStomp(); if (e.code === 'KeyE') doBreath(); if (e.code === 'KeyF') { S.auto = !S.auto; toast(S.auto ? 'Auto smash on' : 'Auto smash off', '', 0.9); }
  const n = +e.key; if (n >= 1 && n <= 5) buy(UPS[n - 1]);
});
addEventListener('keyup', (e) => { if (K[e.code]) keys[K[e.code]] = 0; if (e.code === 'Space') keys.hit = 0; });
addEventListener('blur', () => { for (const k in keys) keys[k] = 0; smash = false; stick.id = look.id = null; stick.x = stick.y = 0; });
addEventListener('contextmenu', (e) => e.preventDefault());
const view = $('view');
const touch = () => { document.body.classList.add('touch'); };
if (matchMedia('(pointer:coarse)').matches) touch();
view.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') { touch(); if (e.clientX < innerWidth * 0.45 && stick.id === null) { stick.id = e.pointerId; moveStick(e); return; } }
  if (look.id === null) { look.id = e.pointerId; look.x = e.clientX; look.y = e.clientY; if (e.pointerType !== 'touch' && e.button === 0) smash = true; }
  try { view.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
});
function moveStick(e) { const r = $('stick').getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / 56, y = (e.clientY - r.top - r.height / 2) / 56; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } stick.x = x; stick.y = y; $('stick').firstChild.style.transform = `translate(${x * 40}px,${y * 40}px)`; }
addEventListener('pointermove', (e) => { if (e.pointerId === stick.id) moveStick(e); else if (e.pointerId === look.id) { cam.yaw -= (e.clientX - look.x) * 0.0052; cam.pitch = cl(cam.pitch + (e.clientY - look.y) * 0.004, 0.02, 1.25); if (Math.hypot(e.clientX - look.x, e.clientY - look.y) > 1) cam.idle = 0; look.x = e.clientX; look.y = e.clientY; } });
const up = (e) => { if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; $('stick').firstChild.style.transform = ''; } if (e.pointerId === look.id) { look.id = null; smash = false; } };
addEventListener('pointerup', up); addEventListener('pointercancel', up);
view.addEventListener('wheel', (e) => { cam.zoom = cl(cam.zoom * (1 + Math.sign(e.deltaY) * 0.08), 0.6, 1.9); e.preventDefault(); }, { passive: false });
$('aSmash').addEventListener('pointerdown', () => { keys.hit = 1; }); for (const n of ['pointerup', 'pointerleave', 'pointercancel']) $('aSmash').addEventListener(n, () => { keys.hit = 0; });
$('aStomp').onclick = () => { doStomp(); $('aStomp').blur(); }; $('aBreath').onclick = () => { doBreath(); $('aBreath').blur(); }; $('pause').onclick = () => pause();
$('shopb').onclick = () => { const o = $('shop').classList.toggle('open'); $('shopb').setAttribute('aria-expanded', o); };

// ------------------------------------------------------------------ UI
function drawShop() { $('shop').innerHTML = UPS.map((u) => `<button id="up-${u.id}"><b></b><small></small><s></s></button>`).join(''); for (const u of UPS) $('up-' + u.id).onclick = (e) => { buy(u); e.currentTarget.blur(); }; }
function shop() { let any = false; for (const u of UPS) { const b = $('up-' + u.id), l = S.up[u.id], m = u.max && l >= u.max, ok = !m && S.coins >= cost(u); any ||= ok; b.className = ok ? 'ok' : ''; b.children[0].textContent = `${u.n} ${l + 1}`; b.children[1].textContent = m ? 'Maxed out' : u.d(l); b.children[2].textContent = m ? 'Max' : fmt(cost(u)); } $('shopb').className = any ? 'has' : ''; }
function buy(u) { if (u.max && S.up[u.id] >= u.max) return; const c = cost(u); if (S.coins < c) { audio.no(); return; } S.coins -= c; S.up[u.id]++; audio.buy(); hero.sqv = 2.2; hero.mat.own.uFlash.value = 0.5; fx.ring(P.x, P.z, P.H * 1.1, 0.5, '#9ff0dc'); hud(true); }
let hudT = 0, shown = -1;
function hud(force) {
  if (S.P !== shown) { shown = S.P; $('pts').textContent = fmt(S.P); }
  if (!force && (hudT -= 1) > 0) return; hudT = 6; const t = tierOf(P.H), nx = FORMS[t + 1];
  $('tall').textContent = P.H.toFixed(1) + ' m'; $('form').textContent = FORMS[t][1]; $('next').style.width = (nx ? (P.H - FORMS[t][0]) / (nx[0] - FORMS[t][0]) * 100 : 100) + '%'; $('nextl').textContent = nx ? `${nx[1]} at ${nx[0]} m` : 'Final form';
  $('coins').textContent = fmt(S.coins); $('pct').textContent = Math.floor(heat * 100) + '% flattened'; $('flat').style.width = heat * 100 + '%';
  $('aStomp').children[0].style.height = (P.stomp > 0 ? (1 - P.stomp / stompCd()) * 100 : 100) + '%'; $('aBreath').children[0].style.height = P.rage + '%'; $('aBreath').className = P.rage >= 100 ? 'full' : '';
  const c = $('combo'); c.className = P.combo > 3 ? 'on' : ''; if (P.combo > 3) { c.children[0].textContent = 'x' + mult(); c.children[1].textContent = `${P.combo} hits`; }
  if (boss?.on) { $('bhp').style.width = Math.max(0, boss.hp / boss.max * 100) + '%'; $('mhp').style.width = P.hp + '%'; } shop(); radar();
}
function radar() {
  const c = $('radar').getContext('2d'), k = 132 / (LAND * 2), m = (v) => (v + LAND) * k; c.clearRect(0, 0, 132, 132);
  for (const o of city.items) if (o.alive && !o.T.prop) { c.fillStyle = o.h > 55 ? '#ffc02e' : o.h > 20 ? '#fff3da' : '#8fc7bd'; const w = Math.max(1.6, o.w * 1.7 * k); c.fillRect(m(o.x) - w / 2, m(o.z) - w / 2, w, w); }
  const dot = (x, z, r, f) => { c.fillStyle = f; c.beginPath(); c.arc(m(x), m(z), r, 0, 7); c.fill(); };
  for (const u of units.list) dot(u.x, u.z, 1.8, '#ff8a5c'); if (boss.on) dot(boss.x, boss.z, 6, '#e2402c');
  c.save(); c.translate(m(P.x), m(P.z)); c.rotate(-P.yaw); c.fillStyle = '#e2402c'; c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 8); c.lineTo(5.5, -5); c.lineTo(-5.5, -5); c.closePath(); c.stroke(); c.fill(); c.restore();
}
let toastT;
function toast(a, b = '', s = 1.8) { const t = $('toast'); t.textContent = a; if (b) { const k = document.createElement('small'); k.textContent = b; t.append(k); } t.className = 'on'; clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, s * 1000); }
function panel(html) { $('panel').hidden = !html; $('panel').firstElementChild.innerHTML = html || ''; }
let won = false;
function pause() {
  if (won) return; paused = !paused; if (!paused) return panel(''); audio.beam(0); for (const k in keys) keys[k] = 0;
  panel(`<h2>Paused</h2><div class="row"><button id="oS" aria-pressed="${S.sound}">Sound</button><button id="oA" aria-pressed="${S.auto}">Auto smash (F)</button><button id="oK" aria-pressed="${S.shake}">Screen shake</button></div>
  <dl><dt>Hits landed</dt><dd>${fmt(S.hits)}</dd><dt>Best combo</dt><dd>${S.best}</dd><dt>Cities beaten</dt><dd>${S.city}</dd></dl><p>Flatten 60% of the city to draw out the Iron Titan. Beat it to reach the next city.</p><button class="main" id="oR">Resume</button>`);
  for (const [i, k] of [['oS', 'sound'], ['oA', 'auto'], ['oK', 'shake']]) $(i).onclick = () => { S[k] = !S[k]; $(i).setAttribute('aria-pressed', S[k]); if (k === 'sound') audio.mute(!S.sound); }; $('oR').onclick = () => pause(); $('oR').focus(); save();
}

// ------------------------------------------------------------------ combat
const shake = (n) => { cam.shake = Math.min(1.2, Math.max(cam.shake, n)); };
function gain(n, x, y, z, big) { S.P += n; S.hits++; if (pops-- > 0) fx.pop(x, y, z, '+' + fmt(n), big ? 40 : 25 + Math.min(12, mult() * 4), big ? '#ffc02e' : mult() > 1.7 ? '#ffd98a' : '#fff'); }
function bump() { P.combo++; P.ct = 2.4; if (P.combo > S.best) S.best = P.combo; if (P.combo % 15 === 0 && P.combo <= 120) { audio.coin(P.combo / 15); } }
function hitItem(o, dmg, y) {
  bump(); const g = Math.round(plus() * mult()), hy = Math.min(o.h * 0.7, y), a = Math.atan2(P.x - o.x, P.z - o.z), ex = o.x + Math.sin(a) * o.w, ez = o.z + Math.cos(a) * o.w; gain(g, ex, hy + P.H * 0.15, ez);
  if (!P.breath) P.rage = Math.min(100, P.rage + 0.9 + S.up.fire * 0.08); const died = city.hurt(o, dmg, P.x, P.z, P.H);
  if (!died) { fx.dust(ex, hy, ez, P.H * 0.12, 2, dustC()); fx.spark(ex, hy, ez, P.H * 0.09, 4); if (Math.random() < 0.6) city.chunks(ex, hy, ez, 2, P.H * 0.035, 4 + P.H * 0.2, o.col); } else if (o.T.prop) { coins(o.x, 1, o.z, o.T.c, 1); fx.dust(o.x, 0.3, o.z, 0.5 + o.h * 0.14, 2, dustC()); if (o.type === 'car' || o.type === 'bus' || o.type === 'truck') { fx.fire(o.x, 1, o.z, 1.1, 5); } }
  return died;
}
function coins(x, y, z, v, n) { fx.coin(x, y, z, n, Math.max(0.35, P.H * 0.035), Math.ceil(v * (1 + 0.35 * S.city) * (0.75 + 0.25 * mult()))); }
function onBuilding(o, dx, dz) {
  const big = cl(o.h / 90, 0, 1), r = o.w; fx.dust(o.x, 1, o.z, r * 0.9, Math.round(7 + big * 16), dustC()); fx.dust(o.x, o.h * 0.4, o.z, r * 0.7, Math.round(3 + big * 10), dustC()); fx.flash(o.x, Math.min(o.h * 0.6, P.H), o.z, r * 1.6, '#ffdca0');
  fx.ring(o.x, o.z, r * 3.2, 0.7 + big * 0.5, '#d9b48a'); stage.stamp(o.x, o.z, r * 2.1, 0, Math.random() * 6, 0.9); coins(o.x, o.h * 0.4 + 1, o.z, o.T.c * o.s, Math.round(3 + big * 12)); audio.fall(big); shake(0.12 + cl(o.h / P.H * 0.3, 0, 0.7));
  if (P.H > 1 && o.h > P.H * 0.8) stop = Math.max(stop, 0.05 + big * 0.05); if (o.h > 60 && T - timber > 2.5) { timber = T; if (P.H < 90) slow = Math.max(slow, 0.45); fx.pop(o.x, o.h * 0.6, o.z, 'Timber!', 44, '#ff9a5c', true); }
  if (!P.breath) P.rage = Math.min(100, P.rage + 2.4);
  if (o.T.boom) { const x = o.x, z = o.z, R = 22; fx.fire(x, 5, z, 8, 34); fx.flash(x, 6, z, 20, '#ffcf7a'); fx.ring(x, z, R, 0.6, '#ffb03a'); audio.boom(); shake(0.6); after(0.13, () => city.near(x, z, R - 8, (q) => { hitItem(q, power() * 2 + 14, 4); })); }
  heat = city.gone / city.total; if (heat >= BOSS_AT && !bossIn) summon();
}
function strike(reach, arc, dm, y, ox = P.x, oz = P.z, yaw = P.yaw) {
  let n = 0; pops = 7; city.near(ox, oz, reach, (o, g) => { if (arc < 3 && Math.hypot(o.x - ox, o.z - oz) > o.w + P.H * 0.1 && Math.abs(angle(yaw, Math.atan2(o.x - ox, o.z - oz))) > arc + Math.atan2(o.w, Math.hypot(o.x - ox, o.z - oz))) return; n++; hitItem(o, power() * dm, y); });
  for (const u of [...units.list]) { const d = Math.hypot(u.x - ox, u.z - oz); if (d < reach + u.s * 2.5 && (arc > 3 || Math.abs(angle(yaw, Math.atan2(u.x - ox, u.z - oz))) < arc + 0.3)) { n++; hitUnit(u, dm); } }
  if (boss.on && !boss.dead) { const d = Math.hypot(boss.x - ox, boss.z - oz); if (d < reach + boss.H * 0.3 && (arc > 3 || Math.abs(angle(yaw, Math.atan2(boss.x - ox, boss.z - oz))) < arc)) { n++; hitBoss(dm, y); } }
  return n;
}
let combo4 = 0;
function attack() {
  if (P.cd > 0 || P.ko > 0 || P.breath > 0 || hero.air > 0.03) return; const k = ['punchR', 'punchL', 'punchR', 'chop', 'punchL', 'tail'][combo4++ % 6], heavy = k === 'chop' || k === 'tail', d = heavy ? 0.46 : 0.31;
  P.cd = d * 0.96; hero.play(k, d); P.swing = { t: d * (k === 'tail' ? 0.38 : 0.46), k, heavy }; audio.hiss(500, 1500, 0.1, 0.1, 'bandpass');
  let best = null; const tgt = (x, z, w) => { const l = Math.hypot(x - P.x, z - P.z) - w; if (l < P.H * 1.15 + 1.5 && (!best || l < best[0])) { const a = Math.atan2(x - P.x, z - P.z); if (Math.abs(angle(P.yaw, a)) < 1.5) best = [l, a]; } }; // gentle aim assist
  if (boss.on) tgt(boss.x, boss.z, boss.H * 0.6); if (!best) city.near(P.x, P.z, P.H * 0.8 + 1, (o) => tgt(o.x, o.z, o.w)); if (best) P.aim = { a: best[1], t: 0.16 };
}
function land(s) {
  const n = strike(P.H * (s.k === 'tail' ? 0.95 : 0.72) + 1.1, s.k === 'tail' ? 9 : 1.15, s.heavy ? 1.6 : 1, P.H * 0.62); if (!n) return;
  const f = P.H * 0.6, x = P.x + Math.sin(P.yaw) * f, z = P.z + Math.cos(P.yaw) * f, y = P.H * 0.55; fx.flash(x, y, z, P.H * (s.heavy ? 0.42 : 0.28)); fx.spark(x, y, z, P.H * 0.12, s.heavy ? 12 : 7); if (s.k === 'chop') fx.ring(x, z, P.H * 1.1, 0.4);
  audio.hit(cl(P.H / 60, 0, 1), P.combo); shake(s.heavy ? 0.3 : 0.17); stop = Math.max(stop, s.heavy ? 0.055 : 0.028); hero.sqv += 1.1;
}
const stompCd = () => Math.max(2, 5.5 - S.up.stomp * 0.28);
function doStomp() { if (mode !== 'play' || paused || P.stomp > 0 || P.ko > 0 || P.breath > 0 || !$('panel').hidden) return; P.stomp = stompCd(); hero.play('stomp', 0.95); P.slam = 0.95 * 0.68; P.swing = null; P.cd = 0.9; audio.jump(); }
function slam() { const R = P.H * (1.0 + S.up.stomp * 0.08) + 4; pops = 10; shake(0.85); stop = 0.07; hero.sqv = 5; audio.boom(); fx.ring(P.x, P.z, R * 1.15, 0.55, '#fff0c8'); fx.ring(P.x, P.z, R * 0.7, 0.4, '#ffb45c'); fx.dust(P.x, 0.4, P.z, P.H * 0.55, 16, dustC()); stage.stamp(P.x, P.z, P.H * 0.75, 0, Math.random() * 6); city.chunks(P.x, 0.5, P.z, 10, P.H * 0.045, 5 + P.H * 0.45); strike(R, 9, 2.6, P.H * 0.3); }
function doBreath() { if (P.breath > 0) return; if (mode !== 'play' || paused || P.rage < 100 || P.ko > 0 || !$('panel').hidden) { if (mode === 'play' && P.rage < 100) audio.no(); return; } P.breath = 2.6 + S.up.fire * 0.16; P.wind = 0.35; P.btick = 0; audio.roar(cl(P.H / 70, 0, 1)); }
const HP = new V3(), HD = new V3();
function breathe(dt) {
  const on = P.breath > 0 && P.wind <= 0; if (P.breath > 0) { P.wind -= dt; if (P.wind <= 0) { P.breath -= dt; P.rage = Math.max(0, P.breath / (2.6 + S.up.fire * 0.16) * 100); } } hero.beam = damp(hero.beam, P.breath > 0 ? 1 : 0, 12, dt); audio.beam(on ? 1 : 0);
  hero.bone('jaw', HP); HD.set(Math.sin(P.yaw), -0.13, Math.cos(P.yaw)).normalize(); HP.addScaledVector(HD, P.vis * 0.27); const len = P.H * 2.7 + 22, w = P.H * 0.15 + 0.4; fx.breath(on, HP, HD, len, w, dt); if (!on) return;
  shake(0.2); const gx = Math.min(len, HP.y / 0.129); for (let i = 0; i < 2; i++) { const k = rnd(0.2, 1) * gx; fx.fire(HP.x + HD.x * k, Math.max(0.6, HP.y + HD.y * k), HP.z + HD.z * k, w * 1.1, 2); } fx.fire(P.x + HD.x * gx, 1, P.z + HD.z * gx, w * 2, 2); if (Math.random() < 0.35) stage.stamp(P.x + HD.x * gx * rnd(0.6, 1), P.z + HD.z * gx * rnd(0.6, 1), w * 4, 0, Math.random() * 6, 0.8);
  if ((P.btick -= dt) > 0) return; P.btick = 0.1; pops = 3; const dm = power() * (0.75 + S.up.fire * 0.09), done = new Set(); let n = 0;
  for (let d = P.H * 0.3; d < len; d += w * 2 + 5) city.near(P.x + HD.x * d, P.z + HD.z * d, w * 1.6, (o) => { if (done.has(o)) return; done.add(o); if (n++ < 26) hitItem(o, dm, HP.y); });
  const inBeam = (x, z, r) => { const dx = x - P.x, dz = z - P.z, a = dx * Math.sin(P.yaw) + dz * Math.cos(P.yaw); return a > 0 && a < len && Math.abs(dx * Math.cos(P.yaw) - dz * Math.sin(P.yaw)) < w * 1.6 + r; };
  for (const u of [...units.list]) if (inBeam(u.x, u.z, u.s * 3)) hitUnit(u, 2); if (boss.on && !boss.dead && inBeam(boss.x, boss.z, boss.H * 0.22)) hitBoss(0.5, HP.y);
}
function wound(n, x, z) {
  if (hurtT > 0 || P.ko > 0 || mode !== 'play') return; hurtT = 0.5; P.combo = 0; hero.mat.own.uFlash.value = 0.3; hero.sqv = 3; stage.grade.uniforms.uHit.value = 1; audio.hurt(); shake(0.45); const a = Math.atan2(P.x - x, P.z - z), k = P.H * (n > 12 ? 2.2 : 0.7); P.vx += Math.sin(a) * k; P.vz += Math.cos(a) * k;
  if (!boss.on || boss.dead) { P.rage = Math.max(0, P.rage - 6); return; } P.hp -= n; P.calm = 3; if (P.hp <= 0) { P.hp = 0; P.ko = 2.6; P.breath = 0; boss.hp = Math.min(boss.max, boss.hp + boss.max * 0.2); toast('Knocked down', 'The Iron Titan repairs itself. Watch for the red circles.', 2.4); audio.roar(0.2); }
}

// ------------------------------------------------------------------ army
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), VA = new V3(), VS = new V3();
const setI = (m, i, x, y, z, ex, ey, ez, s) => { M4.compose(VA.set(x, y, z), Q.setFromEuler(E.set(ex, ey, ez, 'YXZ')), VS.setScalar(s)); m.setMatrixAt(i, M4); };
function army(dt) {
  const us = Math.max(1, P.H / 20), L = units.list, nt = L.filter((u) => u.k === 'tank').length, nh = L.length - nt; armyT -= dt;
  if (armyT <= 0 && mode === 'play' && !boss.on) { armyT = 2.4; const wt = heat < 0.03 ? 0 : Math.min(10, 1 + heat * 14), wh = heat < 0.12 ? 0 : Math.min(8, 1 + heat * 9), a = rnd(0, 6.28), R = P.H * 4.5 + 55, x = cl(P.x + Math.cos(a) * R, -LAND + 12, LAND - 12), z = cl(P.z + Math.sin(a) * R, -LAND + 12, LAND - 12); if (nt < wt) L.push({ k: 'tank', x, z, y: 0, hp: 1.6, cd: rnd(1, 3), yaw: 0, s: us, ph: rnd(0, 6) }); if (nh < wh) L.push({ k: 'heli', x, z, y: P.H + 20, hp: 1, cd: rnd(1, 3), yaw: 0, s: us, ph: rnd(0, 6) }); }
  let ti = 0, hi = 0;
  for (const u of L) {
    u.s = damp(u.s, us, 2, dt); const dx = P.x - u.x, dz = P.z - u.z, d = Math.hypot(dx, dz) || 1, a = Math.atan2(dx, dz); u.ph += dt; const want = u.k === 'tank' ? P.H * 1.9 + 16 : P.H * 1.35 + 14, sp = (u.k === 'tank' ? 5 : 11) * (0.6 + us * 0.6), f = cl((d - want) / 10, -1, 1), sd = u.k === 'heli' ? 0.8 : 0.15;
    u.x += (dx / d * f + dz / d * sd) * sp * dt; u.z += (dz / d * f - dx / d * sd) * sp * dt; u.yaw += angle(u.yaw, a) * Math.min(1, dt * 3); u.cd -= dt;
    if (u.cd <= 0 && d < want * 1.8 && mode === 'play') { u.cd = rnd(2.8, 4.8); shoot(u.x + Math.sin(u.yaw) * 3 * u.s, u.k === 'tank' ? 2 * u.s : u.y, u.z + Math.cos(u.yaw) * 3 * u.s, u.s, u.k === 'tank' ? 0 : 1, 7); }
    if (u.k === 'tank') { if (d < P.H * 0.24 + u.s * 1.5) { hitUnit(u, 9); continue; } setI(units.tank, ti++, u.x, 0, u.z, 0, u.yaw, 0, u.s); } else { u.y = damp(u.y, Math.max(9, P.H * 0.78) + Math.sin(u.ph * 1.7) * u.s, 1.5, dt); setI(units.heli, hi, u.x, u.y, u.z, 0.18 * f, u.yaw, -0.2, u.s); setI(units.rotor, hi++, u.x, u.y + 1.95 * u.s, u.z, 0, T * 34 + u.ph, 0, u.s); }
  }
  units.list = L.filter((u) => u.hp > 0); units.tank.count = ti; units.heli.count = units.rotor.count = hi;
  let mi = 0; for (const s of units.shots) {
    s.t += dt; const tx = P.x - s.x, ty = P.H * 0.55 - s.y, tz = P.z - s.z, l = Math.hypot(tx, ty, tz) || 1; const h = s.home * Math.min(1, dt * 2.6), v = Math.hypot(s.vx, s.vy, s.vz); s.vx += (tx / l * v - s.vx) * h; s.vy += (ty / l * v - s.vy) * h; s.vz += (tz / l * v - s.vz) * h; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    if ((s.puff -= dt) < 0) { s.puff = 0.035; fx.add(s.x, s.y, s.z, 0, 0, 0, s.s * 0.35, s.s * 0.9, 0.6, '#efe6da', 0.6); fx.add(s.x, s.y, s.z, 0, 0, 0, s.s * 0.5, 0, 0.12, '#ffb04a', 2.4, 1); }
    if (l < P.H * 0.3 + s.s) { s.dead = 1; if (hero.air < 0.2) wound(s.dmg, s.x - s.vx, s.z - s.vz); fx.fire(s.x, s.y, s.z, s.s * 1.6, 9); audio.hiss(1500, 90, 0.4, 0.4); } else if (s.y < 0.2 || s.t > 5) { s.dead = 1; fx.fire(s.x, 0.5, s.z, s.s * 1.5, 7); }
    if (!s.dead && mi < 40) setI(units.missile, mi++, s.x, s.y, s.z, Math.PI / 2 - Math.asin(cl(s.vy / v, -1, 1)), Math.atan2(s.vx, s.vz), 0, s.s);
  } units.shots = units.shots.filter((s) => !s.dead); units.missile.count = mi; for (const k of ['tank', 'heli', 'rotor', 'missile']) { units[k].visible = units[k].count > 0; units[k].instanceMatrix.needsUpdate = true; }
}
function shoot(x, y, z, s, home, dmg, up = 0) { const tx = P.x + rnd(-1, 1) * P.H * 0.3 - x, ty = P.H * 0.5 - y, tz = P.z + rnd(-1, 1) * P.H * 0.3 - z, l = Math.hypot(tx, ty, tz) || 1, v = 16 + P.H * 0.9; units.shots.push({ x, y, z, vx: tx / l * v, vy: ty / l * v + up * v, vz: tz / l * v, s, home, dmg, t: 0, puff: 0 }); fx.flash(x, y, z, s * 1.4, '#ffd08a'); audio.zap(); }
function hitUnit(u, dm) { u.hp -= dm; bump(); gain(Math.round(plus() * mult() * 3), u.x, u.y + u.s * 3, u.z); if (u.hp > 0) return; fx.fire(u.x, u.y + u.s, u.z, u.s * 2.4, 16); fx.spark(u.x, u.y + u.s, u.z, u.s, 10); city.chunks(u.x, u.y + 1, u.z, 7, u.s * 0.5, 9 + u.s * 3, [0.4, 0.5, 0.35]); coins(u.x, u.y + 1, u.z, u.k === 'tank' ? 18 : 24, 4); P.rage = Math.min(100, P.rage + 5); audio.fall(0.2); }

// ------------------------------------------------------------------ boss
function summon() {
  bossIn = true; for (const u of units.list) u.hp = 0; units.list.length = 0; after(1.2, () => {
    if (mode !== 'play') return; const a = Math.atan2(-P.x, -P.z), H = Math.max(24, P.H * 1.08), D = H * 1.7; Object.assign(boss, { on: true, dead: 0, H, x: cl(P.x + Math.sin(a) * D, -LAND + 40, LAND - 40), z: cl(P.z + Math.cos(a) * D, -LAND + 40, LAND - 40), y: H * 7, yaw: a + Math.PI, st: 'drop', t: 0, n: 0 }); boss.max = boss.hp = 60 + S.city * 16; boss.g.visible = true; boss.g.scale.setScalar(H); P.hp = 100; cam.focus = 2.8;
    toast('Iron Titan', 'It jumps where the red circle lands. Get clear, then hit back.', 3.4); $('boss').hidden = false; audio.hiss(200, 2400, 1, 0.4, 'bandpass');
  });
}
function hitBoss(dm, y) { if (boss.st === 'drop') return; boss.hp -= dm; bump(); const g = Math.round(plus() * mult() * 5); gain(g, boss.x, boss.H * 0.8, boss.z, true); boss.mat.own.uFlash.value = 0.55; boss.sqv += 1.4; const a = Math.atan2(P.x - boss.x, P.z - boss.z), x = boss.x + Math.sin(a) * boss.H * 0.2, z = boss.z + Math.cos(a) * boss.H * 0.2; fx.spark(x, y, z, boss.H * 0.14, 12, '#aef4ff'); fx.flash(x, y, z, boss.H * 0.24); if (!P.breath) P.rage = Math.min(100, P.rage + 2.6); coins(x, y, z, 6, 1); if (boss.hp <= 0) finish(); }
function finish() { boss.dead = 0.01; boss.st = 'dead'; boss.t = 0; slow = 1.6; stage.grade.uniforms.uFlash.value = calm ? 0.2 : 0.7; audio.boom(); audio.roar(1); units.shots.length = 0; P.breath = 0; cam.focus = 3.4; shake(1); hero.play('roar', 2.4); }
function bossAI(dt) {
  if (!boss.on) return; const b = boss, H = b.H, dx = P.x - b.x, dz = P.z - b.z, d = Math.hypot(dx, dz) || 1, a = Math.atan2(dx, dz); let sp = 0; b.t += dt; const go = (s) => { b.st = s; b.t = 0; };
  if (b.st === 'drop') { b.y = Math.max(0, b.y - H * 9 * dt); if (b.y === 0) { shake(1.1); audio.boom(); fx.ring(b.x, b.z, H * 2, 0.8, '#aef4ff'); fx.dust(b.x, 1, b.z, H * 0.6, 24, dustC()); stage.stamp(b.x, b.z, H, 0, 1); city.near(b.x, b.z, H * 0.7, (o) => city.wreck(o, b.x, b.z, H)); b.sqv = 6; b.play('roar', 1.5); audio.roar(0.9); go('rest'); } } else if (b.st === 'rest') { if (b.t > (b.hp < b.max * 0.4 ? 0.9 : 1.5) && P.ko <= 0) go('walk'); } else if (b.st === 'walk') { b.yaw += angle(b.yaw, a) * Math.min(1, dt * 3); if (d > H * 0.75) { sp = 1; b.x += Math.sin(b.yaw) * H * 0.62 * dt; b.z += Math.cos(b.yaw) * H * 0.62 * dt; } if (b.t > 1 || d < H * 0.75) { b.n++; if (d < H * 0.85 && b.n % 3) { go('chop'); b.play('chop', 1.05); b.done = 0; fx.ring(b.x + Math.sin(b.yaw) * H * 0.5, b.z + Math.cos(b.yaw) * H * 0.5, H * 0.52, 0.56, '#ff2a1a', 1); } else if (b.n % 2) { go('volley'); b.shots = 0; } else { go('leap'); b.play('stomp', 1.45); b.fx = b.x; b.fz = b.z; b.tx = cl(P.x + P.vx * 0.3, -LAND, LAND); b.tz = cl(P.z + P.vz * 0.3, -LAND, LAND); b.done = 0; fx.ring(b.tx, b.tz, H * 0.85, 0.98, '#ff2a1a', 1); audio.jump(); } } } else if (b.st === 'chop') { if (!b.done && b.t > 0.56) { b.done = 1; const x = b.x + Math.sin(b.yaw) * H * 0.5, z = b.z + Math.cos(b.yaw) * H * 0.5; shake(0.6); audio.hit(1, 0); fx.ring(x, z, H * 0.7, 0.4, '#ffb03a'); fx.dust(x, 0.5, z, H * 0.25, 8, dustC()); if (Math.hypot(P.x - x, P.z - z) < H * 0.52 && hero.air < 0.12) wound(18, b.x, b.z); city.near(x, z, H * 0.35, (o) => city.hurt(o, 9e9, b.x, b.z, H)); } if (b.t > 1.1) go('rest'); } else if (b.st === 'leap') {
    const k = cl((b.t - 0.3) / 0.68, 0, 1); b.x = lerp(b.fx, b.tx, k); b.z = lerp(b.fz, b.tz, k); if (!b.done && b.t > 0.98) { b.done = 1; shake(1); audio.boom(); b.sqv = 5; fx.ring(b.x, b.z, H * 1.2, 0.5, '#ffb03a'); fx.dust(b.x, 0.5, b.z, H * 0.5, 16, dustC()); stage.stamp(b.x, b.z, H * 0.9, 0, 2); if (d < H * 0.85 && hero.air < 0.12) wound(26, b.x, b.z); city.near(b.x, b.z, H * 0.6, (o) => city.hurt(o, 9e9, b.x, b.z, H)); } if (b.t > 1.5) go('rest'); } else if (b.st === 'volley') { b.yaw += angle(b.yaw, a) * Math.min(1, dt * 4); const n = 4 + S.city; if (b.shots < n && b.t > 0.4 + b.shots * 0.2) { b.shots++; shoot(b.x + Math.cos(b.yaw) * H * 0.19, H * 0.78, b.z - Math.sin(b.yaw) * H * 0.19, H * 0.055, 1, 8, 0.7); } if (b.t > 1.9 + S.city * 0.2) go('rest'); } else if (b.st === 'dead') { b.down = damp(b.down, 1, 4, dt); if (Math.random() < dt * 14) { const x = b.x + rnd(-1, 1) * H * 0.3, y = rnd(0.2, 0.9) * H, z = b.z + rnd(-1, 1) * H * 0.3; fx.fire(x, y, z, H * 0.12, 8); audio.fall(0.4); shake(0.4); } if (b.t > 2.3) { b.on = false; b.g.visible = false; b.down = 0; fx.flash(b.x, H * 0.5, b.z, H * 1.6, '#fff0c0'); fx.fire(b.x, H * 0.4, b.z, H * 0.5, 50); fx.ring(b.x, b.z, H * 3.4, 1.1, '#ffe0a0'); fx.ring(b.x, b.z, H * 2, 0.8, '#aef4ff'); city.chunks(b.x, H * 0.5, b.z, 60, H * 0.07, H * 0.7, [0.8, 0.2, 0.15]); stage.stamp(b.x, b.z, H * 1.6, 0, 3); audio.boom(); shake(1.2); slow = 1.2; coins(b.x, H * 0.5, b.z, 1500 * (S.city + 1), 40); $('boss').hidden = true; after(2.4, win); } }
  if (b.st === 'walk') city.near(b.x, b.z, H * 0.12, (o) => city.hurt(o, 9e9, b.x, b.z, H * 0.5));
  if (!b.dead && b.st !== 'drop' && hero.air < 0.1 && d < H * 0.4) { const k = (H * 0.4 - d); P.x += dx / d * k; P.z += dz / d * k; }
  b.g.position.set(b.x, b.y || 0, b.z); b.g.rotation.y = b.yaw; b.update(dt, sp); if (b.steps && sp) { b.steps = 0; audio.step(1); shake(0.16); } b.steps = 0; if (b.dead) b.down = Math.max(b.down, 0.3);
}
function win() {
  if (mode !== 'play') return; const n = S.city + 1, t = THEMES[n % 4].name; audio.up(); paused = won = true; audio.beam(0);
  panel(`<h2>${THEMES[S.city % 4].name} is yours</h2><dl><dt>Final height</dt><dd>${P.H.toFixed(1)} m</dd><dt>City flattened</dt><dd>${Math.floor(heat * 100)}%</dd><dt>Best combo</dt><dd>${S.best} hits</dd><dt>Hits landed</dt><dd>${fmt(S.hits)}</dd></dl><p>In ${t} you hatch small again, but upgrades and coins stay, and base growth goes from +${n} to +${n + 1}. Buildings and the Titan are tougher.</p><button class="main" id="go">Swim to ${t}</button>`);
  $('go').onclick = () => { paused = won = false; panel(''); S.city++; S.P = 0; S.dead = []; heat = 0; openCity(); start(); }; $('go').focus();
}

// ------------------------------------------------------------------ frame
function player(dt) {
  let ix = (keys.r ? 1 : 0) - (keys.l ? 1 : 0) + stick.x, iz = (keys.u ? 1 : 0) - (keys.d ? 1 : 0) - stick.y; const l = Math.hypot(ix, iz); if (l > 1) { ix /= l; iz /= l; } if (P.ko > 0) { P.ko -= dt; ix = iz = 0; if (P.ko <= 0) { P.hp = 100; hero.play('roar', 0.9); audio.roar(0.6); } } hero.down = damp(hero.down, P.ko > 0.3 ? 1 : 0, 7, dt);
  const s = Math.sin(cam.yaw), c = Math.cos(cam.yaw), wx = s * iz - c * ix, wz = c * iz + s * ix, sp = (5.5 + P.H * 0.62) * (1 + 0.07 * S.up.legs) * (P.breath > 0 ? 0.4 : 1); P.vx = damp(P.vx, wx * sp, 9, dt); P.vz = damp(P.vz, wz * sp, 9, dt); P.x += P.vx * dt; P.z += P.vz * dt;
  const mv = Math.hypot(wx, wz), py = P.yaw; if (P.aim && (P.aim.t -= dt) > 0) P.yaw += angle(P.yaw, P.aim.a) * Math.min(1, dt * 16); else if (mv > 0.08) P.yaw += angle(P.yaw, Math.atan2(wx, wz)) * Math.min(1, dt * (P.breath > 0 ? 2.6 : 11)); hero.turn = damp(hero.turn, cl(angle(py, P.yaw) / Math.max(dt, 0.001) * 0.35, -1.6, 1.6), 7, dt);
  const lim = LAND - 6 - P.H * 0.1; P.x = cl(P.x, -lim, lim); P.z = cl(P.z, -lim, lim);
  // tread on what is small, slide along what is not
  const R = P.H * 0.19; pops = Math.max(pops, 2); if (hero.air < 0.1) city.near(P.x, P.z, R, (o) => {
    if (o.T.prop ? o.h < P.H * 1.6 || o.h < 1.3 : o.h < P.H * 0.34) { hitItem(o, 9e9, 1); audio.hit(0.1, P.combo); shake(0.08); return; } if (o.T.prop) return;
    const nx = cl(P.x, o.x - o.w, o.x + o.w), nz = cl(P.z, o.z - o.w, o.z + o.w); let dx = P.x - nx, dz = P.z - nz, d = Math.hypot(dx, dz); if (d < 0.001) { dx = P.x - o.x || 0.01; dz = P.z - o.z; d = Math.hypot(dx, dz); P.x = o.x + dx / d * (o.w * 1.42 + R); P.z = o.z + dz / d * (o.w * 1.42 + R); return; } P.x += dx / d * (R - d); P.z += dz / d * (R - d);
  });
  P.cd -= dt; P.stomp -= dt; hurtT -= dt; if ((P.calm = (P.calm || 0) - dt) < 0 && P.ko <= 0) P.hp = Math.min(100, P.hp + dt * 7); if ((P.ct -= dt) < 0) P.combo = 0;
  if (keys.hit || smash) attack(); else if (S.auto || document.body.classList.contains('touch')) { let n = boss.on && Math.hypot(boss.x - P.x, boss.z - P.z) < P.H * 1.1; if (!n && P.cd <= 0) city.near(P.x, P.z, P.H * 0.5 + 0.8, () => { n = true; }); if (n) attack(); }
  if (P.swing && (P.swing.t -= dt) <= 0) { const w = P.swing; P.swing = null; land(w); } if (P.slam > 0 && (P.slam -= dt) <= 0) slam(); breathe(dt);
  P.H = sizeOf(S.P); P.vis = damp(P.vis, P.H, 5, dt); const t = tierOf(P.H); if (t > P.tier) { P.tier = t; evolve(t); }
  if (hero.steps && hero.air < 0.05) { hero.steps = 0; const k = P.n++ % 2 ? 1 : -1, x = P.x + Math.cos(P.yaw) * k * P.H * 0.16, z = P.z - Math.sin(P.yaw) * k * P.H * 0.16; audio.step(cl(P.H / 70, 0, 1)); if (P.H > 5) { stage.stamp(x, z, P.H * 0.15, 1, P.yaw + Math.PI, 0.55); fx.dust(x, 0.2, z, P.H * 0.075, 3, dustC()); } if (P.H > 14) shake(Math.min(0.13, P.H * 0.0016)); } hero.steps = 0;
  hero.g.position.set(P.x, 0, P.z); hero.g.rotation.y = P.yaw; hero.g.scale.setScalar(P.vis); hero.update(dt, cl(mv * 1.1, 0, 1)); U.uRage.value = damp(U.uRage.value, P.breath > 0 ? 5 + Math.sin(T * 30) : 0.35 + P.rage * 0.012 + (P.rage >= 100 ? 0.8 + Math.sin(T * 9) * 0.6 : 0), 8, dt);
}
function evolve(t) { toast(FORMS[t][1], `You passed ${FORMS[t][0]} m.`, 2); audio.up(); audio.roar(t / 6); hero.play('roar', 1.3); P.swing = null; slow = 0.9; hero.mat.own.uFlash.value = 0.9; hero.sqv = -4; P.rage = Math.min(100, P.rage + 35); for (let i = 0; i < 3; i++) fx.ring(P.x, P.z, P.H * (1.2 + i), 0.6 + i * 0.25, ['#fff3da', '#ffc02e', '#1fd3c4'][i]); fx.spark(P.x, P.H * 0.5, P.z, P.H * 0.25, 40, '#ffe08a'); shake(0.6); save(); }
const LK = new V3(), CP = new V3();
function camera(dt, rdt) {
  const C = stage.cam; if (mode !== 'play') { const a = 0.42 + Math.sin(T * 0.13) * 0.16, H = P.vis, r = H * (innerWidth < innerHeight ? 2.7 : 1.95); CP.set(P.x + Math.sin(a) * r, H * 0.2, P.z + Math.cos(a) * r); C.position.copy(CP); const sd = innerWidth < innerHeight ? 0 : H * 0.62; LK.set(P.x - Math.cos(a) * sd, H * (innerWidth < innerHeight ? 0.75 : 0.62), P.z + Math.sin(a) * sd); C.near = 1; C.far = 6000; C.updateProjectionMatrix(); C.lookAt(LK); U.uFadeR.value = 10; U.uHero.value.set(P.x, H * 0.5, P.z); return; }
  cam.idle += rdt; const mv = Math.hypot(P.vx, P.vz) / (P.H + 5); if (cam.idle > 1.2 && mv > 0.2 && look.id === null) { const k = angle(cam.yaw, Math.atan2(P.vx, P.vz)); if (Math.abs(k) < 2.5) cam.yaw += k * Math.min(1, rdt * 1.1 * Math.min(1, mv)); }
  if (cam.focus > 0 && boss.on) { cam.focus -= rdt; cam.yaw += angle(cam.yaw, Math.atan2(boss.x - P.x, boss.z - P.z)) * Math.min(1, rdt * 4); }
  const H = P.vis, want = (H * 2.1 + 5.2) * cam.zoom * (P.breath > 0 ? 1.25 : 1) * (boss.on ? 1.25 : 1) * (innerWidth < innerHeight ? 1.3 : 1); cam.d = damp(cam.d, want, 4, rdt); const p = cam.pitch, ty = H * 0.68 + 0.3; LK.x = damp(LK.x, P.x, 14, rdt); LK.z = damp(LK.z, P.z, 14, rdt); LK.y = ty; if (Math.hypot(LK.x - P.x, LK.z - P.z) > H * 5) LK.set(P.x, ty, P.z);
  C.position.set(LK.x - Math.sin(cam.yaw) * Math.cos(p) * cam.d, Math.max(0.6, ty + Math.sin(p) * cam.d), LK.z - Math.cos(cam.yaw) * Math.cos(p) * cam.d); C.near = Math.max(0.25, H * 0.06); C.updateProjectionMatrix(); C.lookAt(LK.x + Math.sin(cam.yaw) * H * 0.7, ty + H * 0.1, LK.z + Math.cos(cam.yaw) * H * 0.7);
  cam.shake = Math.max(0, cam.shake - rdt * 1.9); if (S.shake && cam.shake > 0) { const k = cam.shake ** 2 * H * 0.16; C.position.x += Math.sin(T * 71) * k; C.position.y += Math.sin(T * 83 + 1) * k; C.rotation.z += Math.sin(T * 67 + 2) * cam.shake ** 2 * 0.028; }
  U.uHero.value.set(P.x, H * 0.55, P.z); U.uFadeR.value = H * 0.75 + 1;
}
let prev = 0, slowN = 0, fpsT = 0, frames = 0, saveT = 0;
function loop(t) { requestAnimationFrame(loop); const raw = Math.min(0.25, (t - prev) / 1000 || 0.016); prev = t; frames++; fpsT += raw; if (fpsT > 2.5) { const f = frames / fpsT; frames = fpsT = 0; if (document.visibilityState === 'visible' && f < 34) { if (++slowN >= 2) { slowN = 0; stage.lower(); } } else slowN = 0; } step(Math.min(raw, 0.05)); }
function step(rdt, draw = true) {
  if (paused) { if (draw) stage.frame(0, P, P.vis); return; } let dt = rdt; if (stop > 0) { stop -= rdt; dt *= 0.06; } else if (slow > 0) { slow -= rdt; dt *= 0.38; } T += rdt; const G = stage.grade.uniforms; G.uHit.value *= Math.exp(-rdt * 5); G.uFlash.value *= Math.exp(-rdt * 4); G.uSpeed.value = damp(G.uSpeed.value, !calm && P.breath > 0 && mode === 'play' ? 0.8 : 0, 8, rdt);
  if (mode === 'play') { for (let i = later.length - 1; i >= 0; i--) if ((later[i].t -= rdt) <= 0) later.splice(i, 1)[0].f(); player(dt); army(dt); bossAI(dt); S.time += rdt; heat = city.gone / city.total; if (heat >= BOSS_AT && !bossIn) summon(); if ((saveT += rdt) > 5) { saveT = 0; save(); } } else { hero.g.position.set(P.x, 0, P.z); hero.g.rotation.y = P.yaw; hero.g.scale.setScalar(P.vis); hero.update(dt, 0); if (!hero.busy() && Math.random() < rdt * 0.16) hero.play('roar', 2.4); army(dt); }
  for (const [k, h] of [['lamp', 22], ['hydrant', 12], ['tree', 60], ['pine', 60], ['palm', 60], ['car', 45]]) if (city.kind[k]) city.kind[k].m.castShadow = P.H < h / (stage.level + 1); city.update(dt, P, P.H); fx.update(dt, P, P.vis, (v) => { S.coins += v; audio.coin(P.combo); }); camera(dt, rdt); audio.mood(S.city, boss.on ? 1 : Math.min(0.9, heat * 1.2 + P.combo / 120)); audio.tick(); if (mode === 'play') hud(); if (draw) stage.frame(dt, P, P.vis);
}
addEventListener('pagehide', save); document.addEventListener('visibilitychange', () => { if (document.hidden) { save(); if (mode === 'play' && !paused) pause(); } });
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ save: S }));
const fail = (e) => { console.error(e); $('play').textContent = 'Could not load'; document.querySelector('#title p').textContent = 'The game needs WebGL 2 and its model file. Reload the page to try again.'; };
if (hot?.ready) hot.ready((d) => { boot(d).catch(fail); }); else boot(hot?.data).catch(fail);
if (location.hash === '#test') window.game = { P, cam, keys, step, get S() { return S; }, get city() { return city; }, get stage() { return stage; }, get boss() { return boss; }, get fx() { return fx; }, get units() { return units; }, get heat() { return heat; }, get mode() { return mode; }, doStomp, doBreath, openCity, start, summon, UPS, buy, cost };
