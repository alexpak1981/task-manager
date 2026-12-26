// City layout, instanced rendering, damage, collapse physics and the spatial grid.
import * as THREE from 'three';
import { toyMaterial, PITCH, ROAD, N, HALF, LAND } from './render.js';

const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler(), COL = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const CELL = 22, OFF = LAND + 60, GW = Math.ceil((OFF * 2) / CELL);
// h: height, w: collision half-width, coins, cap: simultaneous collapses
export const TYPES = {
  houseA: { h: 6.2, w: 3.8, c: 6, cap: 16 }, houseB: { h: 8.4, w: 4.2, c: 8, cap: 16 }, shop: { h: 7, w: 5.8, c: 10, cap: 10 }, brownstone: { h: 17, w: 5.6, c: 24, cap: 10 }, apartment: { h: 24, w: 6.6, c: 40, cap: 10 },
  office: { h: 38, w: 7, c: 75, cap: 8 }, deco: { h: 94, w: 12, c: 260, cap: 5 }, glass: { h: 74, w: 10.4, c: 210, cap: 5 }, round: { h: 66, w: 10.5, c: 180, cap: 5 }, needle: { h: 126, w: 10.5, c: 420, cap: 3 },
  clock: { h: 44, w: 5, c: 120, cap: 2 }, water: { h: 18, w: 3.6, c: 26, cap: 4 }, fuel: { h: 8, w: 4.6, c: 20, cap: 6, boom: 1 }, ferris: { h: 38, w: 9, c: 150, cap: 2 }, crane: { h: 42, w: 7, c: 70, cap: 5 },
  tree: { h: 4.6, w: 0.5, c: 1, prop: 1 }, pine: { h: 5.4, w: 0.5, c: 1, prop: 1 }, palm: { h: 6.6, w: 0.5, c: 1, prop: 1 }, car: { h: 1.8, w: 1.6, c: 3, prop: 1 }, bus: { h: 3.3, w: 3, c: 7, prop: 1 }, truck: { h: 3.5, w: 2.8, c: 6, prop: 1 },
  lamp: { h: 5.6, w: 0.3, c: 1, prop: 1 }, hydrant: { h: 1.2, w: 0.4, c: 1, prop: 1 }, billboard: { h: 7.6, w: 3, c: 8, prop: 1 }, boat: { h: 7, w: 3, c: 8, prop: 1 },
};
const mul = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export class City {
  constructor(stage, models) {
    this.st = stage; this.md = models; this.mat = toyMaterial({ fade: true }); this.solid = toyMaterial({});
    this.root = new THREE.Group(); stage.scene.add(this.root); this.bodies = []; this.ev = {};
  }
  inst(geo, n, mat = this.mat, cast = true) {
    const g = new THREE.BufferGeometry(); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
    const m = new THREE.InstancedMesh(g, mat, n); g.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
    m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < n; i++) m.setMatrixAt(i, ZERO); this.root.add(m); return m;
  }
  tint(m, i, r, g, b, a) { const t = m.geometry.attributes.aTint; t.setXYZW(i, r, g, b, a); t.needsUpdate = true; }

  build(seed, theme, dead) {
    this.root.traverse((o) => { if (o.isInstancedMesh) { o.geometry.deleteAttribute('aTint'); o.dispose(); } }); this.root.clear(); this.bodies.length = 0;
    const r = this.r = mul(seed * 977 + 13), pick = (a) => a[Math.floor(r() * a.length)], t = theme; this.theme = t;
    const items = this.items = [], bt = this.st.blockTex.image.data; this.traffic = [];
    const put = (type, x, z, rot = 0, s = 1, extra) => { const T = TYPES[type]; const o = { id: items.length, type, T, x, z, rot, s, h: T.h * s, w: T.w * s, alive: true, dmg: 0, shake: 0, ...extra }; o.max = o.hp = T.prop ? Math.max(0.6, 0.32 * o.h ** 1.5) : 0.85 * o.h ** 1.5; items.push(o); return o; };
    const q = () => Math.floor(r() * 4) * Math.PI / 2, tr = t.snow ? ['pine', 'pine', 'pine', 'tree'] : ['tree', 'tree', 'tree', 'pine'];
    const mid = (N - 1) / 2; let grand = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const cx = (i - mid) * PITCH, cz = (j - mid) * PITCH, bi = i - mid, bj = j - mid, d = Math.hypot(bi, (bj + 2) * 1.05) + (r() - 0.5) * 0.9; let lawn = 0;
      const start = bi === 0 && bj === 5, special = `${bi},${bj}`;
      if (start) { lawn = 1; for (let k = 0; k < 15; k++) { const a = r() * 6.28, R = 7 + r() * 8; put(pick(tr), cx + Math.cos(a) * R, cz + Math.sin(a) * R, r() * 6, 0.7 + r() * 0.4); } }
      else if (special === '0,2') { put('clock', cx, cz, 0, 1); for (const a of [-1, 1]) for (const b of [-1, 1]) { put(pick(tr), cx + a * 11, cz + b * 11, r() * 6, 1.1); put('hydrant', cx + a * 7, cz + b * 12); } }
      else if (special === '-6,6' || special === '6,-1') { put('ferris', cx, cz, bi > 0 ? Math.PI / 2 : 0, 1); put('shop', cx - 8, cz + 11, 0, 0.7); put('shop', cx + 8, cz + 11, 0, 0.7); }
      else if (['-5,2', '4,3', '-6,-5', '5,-6'].includes(special)) { for (const [a, b] of [[-8, -8], [8, -8], [-8, 8]]) put('fuel', cx + a, cz + b, 0, 1); put('water', cx + 8, cz + 8, 0, 1); }
      else if (r() < 0.05 && d > 2) { lawn = 1; for (let k = 0; k < 16; k++) put(pick(tr), cx + (r() - 0.5) * 26, cz + (r() - 0.5) * 26, r() * 6, 0.8 + r() * 0.7); }
      else if (d < 2) { const ty = bi === 0 && bj === -2 ? 'needle' : ['deco', 'glass', 'round', 'deco'][grand++ % 4]; put(ty, cx, cz, q(), ty === 'needle' ? 1 : 0.85 + r() * 0.3); }
      else if (d < 3.3) { if (r() < 0.38) put(pick(['deco', 'glass', 'round']), cx, cz, q(), 0.62 + r() * 0.25); else for (const a of [-8, 8]) for (const b of [-8, 8]) { if (r() < 0.07) put('crane', cx + a, cz + b, q(), 0.9); else put(pick(['office', 'office', 'apartment']), cx + a, cz + b, q(), 0.85 + r() * 0.22); } }
      else if (d < 5) { for (const a of [-8, 8]) for (const b of [-8, 8]) { const u = r(); put(u < 0.35 ? 'brownstone' : u < 0.65 ? 'apartment' : u < 0.88 ? 'shop' : 'office', cx + a, cz + b, b > 0 ? 0 : Math.PI, 0.86 + r() * 0.16); } }
      else { lawn = 1; if (r() < 0.2) for (const a of [-8, 8]) for (const b of [-8, 8]) put('shop', cx + a, cz + b, b > 0 ? 0 : Math.PI, 0.95);
        else for (const a of [-10.4, 0, 10.4]) for (const b of [-7.4, 7.4]) { if (r() < 0.12) { put(pick(tr), cx + a, cz + b, 0, 1.3); continue; } put(r() < 0.5 ? 'houseA' : 'houseB', cx + a, cz + b, b > 0 ? 0 : Math.PI, 0.95 + r() * 0.12); if (r() < 0.75) put(pick(tr), cx + a + 5, cz + b * 0.2, r() * 6, 0.6 + r() * 0.5); } }
      const k = (j * N + i) * 4; bt[k] = lawn * 255; bt[k + 1] = 0; bt[k + 3] = 255;
      // street furniture
      const e = (PITCH - ROAD) / 2 - 1.2;
      for (const s of [-1, 1]) { put('lamp', cx + s * e, cz - s * 7, s > 0 ? Math.PI / 2 : -Math.PI / 2); put('lamp', cx + s * 7, cz + s * e, s > 0 ? 0 : Math.PI); if (r() < 0.5) put('hydrant', cx + s * e, cz + 11 * s); if (r() < 0.45) put(pick(tr), cx - s * e, cz + s * 12, r() * 6, 0.8); }
      if (r() < 0.1 && d > 2) put('billboard', cx + (r() < 0.5 ? -1 : 1) * 9, cz + e, 0);
      for (const s of [-1, 1]) if (r() < 0.55) put(r() < 0.85 ? 'car' : 'truck', cx + s * (e + 2.6), cz + (r() - 0.5) * 20, r() < 0.5 ? 0 : Math.PI);
    }
    for (let k = 0; k < 90; k++) { const v = r() < 0.5, l = (Math.floor(r() * (N + 1)) - N / 2) * PITCH, dir = r() < 0.5 ? 1 : -1, p = (r() - 0.5) * HALF * 2, lane = l + (v ? -1 : 1) * dir * 2.9; const u = r(); const o = put(u < 0.8 ? 'car' : u < 0.9 ? 'bus' : 'truck', v ? lane : p, v ? p : lane, v ? (dir > 0 ? 0 : Math.PI) : dir * Math.PI / 2); o.drive = { v, dir, sp: 7 + r() * 6 }; this.traffic.push(o); }
    const beach = t.snow ? 'pine' : 'palm';
    for (let k = 0; k < 150; k++) { const a = Math.floor(r() * 4), p = (r() - 0.5) * (HALF * 2 - 60), o = HALF + 14 + r() * 13; put(beach, a < 2 ? (a ? o : -o) : p, a < 2 ? p : (a === 2 ? o : -o), r() * 6, 0.9 + r() * 0.6); }
    this.boats = [];
    // group into instanced meshes
    this.kind = {}; const cnt = {}; for (const o of items) { o.slot = cnt[o.type] = (cnt[o.type] ?? -1) + 1; }
    for (const ty in cnt) { const parts = this.md[ty].parts.map((p) => ({ off: p.off, m: this.inst(p.geometry, TYPES[ty].cap), r: p.r })); parts.forEach((p) => { p.m.visible = false; }); this.kind[ty] = { m: this.inst(this.md[ty].geometry, cnt[ty] + 1), parts, next: 0, live: 0 }; }
    this.rub = this.inst(this.md.rubble.geometry, 700); this.rubN = 0; this.chunk = this.inst(this.md.chunk.geometry, 260, this.solid); this.chN = 0; this.chunk.visible = false;
    this.grid = Array.from({ length: GW * GW }, () => []);
    const TC = t.tints.map((c) => new THREE.Color(c)), TT = t.tree.map((c) => new THREE.Color(c));
    for (const o of items) { const veg = o.type === 'tree' || o.type === 'pine' || o.type === 'palm'; COL.copy(veg ? pick(TT) : o.type === 'hydrant' ? COL.set('#fff') : pick(TC)); o.col = [COL.r, COL.g, COL.b]; this.place(o); this.tint(this.kind[o.type].m, o.slot, ...o.col, 0); this.toGrid(o); }
    this.total = items.filter((o) => !o.T.prop).length; this.gone = 0; this.st.blockTex.needsUpdate = true; this.st.clearScars(); this.scenery(r, t);
    if (dead) for (const id of dead) { const o = items[id]; if (o?.alive) { o.alive = false; this.unGrid(o); this.kind[o.type].m.setMatrixAt(o.slot, ZERO); if (!o.T.prop) { this.gone++; this.pile(o); this.st.stamps.push([o.x, o.z, o.w * 2.1, 0, r() * 6, 0.9]); } } }
    this.moving = new Set();
  }
  scenery(r, t) {
    this.mount?.removeFromParent(); this.clouds?.forEach((c) => c.removeFromParent());
    const mt = this.mount = this.inst(this.md.mountain.geometry, 26, this.solid, false); mt.receiveShadow = false;
    for (let i = 0; i < 26; i++) { const a = i / 26 * 6.283 + r() * 0.15, R = 1500 + r() * 900, s = 2.6 + r() * 3.4; M4.compose(V.set(Math.cos(a) * R, -14, Math.sin(a) * R), Q.setFromEuler(E.set(0, -a + Math.PI / 2 + r() - 0.5, 0)), S.set(s, s * (0.7 + r() * 0.7), s)); mt.setMatrixAt(i, M4); COL.set(t.tree[0]).lerp(new THREE.Color(t.fog), 0.45); this.tint(mt, i, COL.r, COL.g, COL.b, 0); }
    this.clouds = [0, 1, 2].map((k) => { const m = this.inst(this.md['cloud' + k].geometry, 9, this.solid, false); m.receiveShadow = false; m.own = []; for (let i = 0; i < 9; i++) { m.own.push([(r() - 0.5) * 3200, 150 + r() * 190, (r() - 0.5) * 3200, 4 + r() * 8, r() * 6]); this.tint(m, i, 1, 1, 1, -0.22); } return m; });
    this.sail = []; const bm = this.inst(this.md.boat.geometry, 22, this.solid); this.boatM = bm;
    for (let i = 0; i < 22; i++) { const a = r() * 6.28, R = LAND * 1.18 + r() * 330; this.sail.push([a, R, 0.004 + r() * 0.01, 1.3 + r() * 1.6]); COL.set(t.tints[i % 8]); this.tint(bm, i, COL.r, COL.g, COL.b, 0); }
  }
  gi(x, z) { return Math.max(0, Math.min(GW - 1, Math.floor((z + OFF) / CELL))) * GW + Math.max(0, Math.min(GW - 1, Math.floor((x + OFF) / CELL))); }
  toGrid(o) { o.g = this.gi(o.x, o.z); this.grid[o.g].push(o); }
  unGrid(o) { const a = this.grid[o.g], i = a.indexOf(o); if (i >= 0) a.splice(i, 1); }
  near(x, z, R, f) { // calls f(item, gap) for live items whose edge lies within R
    const e = R + 13, a = Math.max(0, Math.floor((x - e + OFF) / CELL)), b = Math.min(GW - 1, Math.floor((x + e + OFF) / CELL)), c = Math.max(0, Math.floor((z - e + OFF) / CELL)), d = Math.min(GW - 1, Math.floor((z + e + OFF) / CELL)), hit = [];
    for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) for (const o of this.grid[j * GW + i]) { const g = Math.hypot(Math.max(0, Math.abs(o.x - x) - o.w), Math.max(0, Math.abs(o.z - z) - o.w)); if (g < R) hit.push([o, g]); }
    for (const [o, g] of hit) if (o.alive) f(o, g);
  }
  place(o, dx = 0, dz = 0, tilt = 0, ax = 0) {
    Q.setFromAxisAngle(UP, o.rot); if (tilt) { Q2.setFromAxisAngle(V.set(Math.cos(ax), 0, -Math.sin(ax)), tilt); Q.premultiply(Q2); }
    M4.compose(V.set(o.x + dx, 0, o.z + dz), Q, S.setScalar(o.s)); const m = this.kind[o.type].m; m.setMatrixAt(o.slot, M4); m.instanceMatrix.needsUpdate = true;
  }

  // Returns true when the hit destroys the item
  hurt(o, dmg, fx, fz, pow) {
    if (!o.alive) return false;
    o.hp -= dmg; o.dmg = 1 - Math.max(0, o.hp) / o.max;
    if (o.hp <= 0) { this.wreck(o, fx, fz, pow); return true; }
    o.shake = 1; o.ax = Math.atan2(o.x - fx, o.z - fz); this.moving.add(o); this.tint(this.kind[o.type].m, o.slot, ...o.col, o.dmg * 0.6); return false;
  }
  wreck(o, fx, fz, pow) {
    o.alive = false; this.unGrid(o); this.moving.delete(o); const K = this.kind[o.type]; let dx = o.x - fx, dz = o.z - fz; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    if (o.T.prop) { // props go flying whole
      const v = 7 + pow * 1.1, b = { m: K.m, i: o.slot, x: o.x, y: 0.2, z: o.z, vx: dx * v + (Math.random() - 0.5) * 4, vy: 6 + pow * (0.4 + Math.random() * 0.6), vz: dz * v + (Math.random() - 0.5) * 4, q: new THREE.Quaternion().setFromAxisAngle(UP, o.rot), w: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 9), s: o.s, r: Math.min(o.w, 1) * 0.6, t: 0, wait: 0, life: 2.6 };
      this.bodies.push(b); this.ev.prop?.(o); return;
    }
    K.m.setMatrixAt(o.slot, ZERO); K.m.instanceMatrix.needsUpdate = true; const slot = K.next++ % o.T.cap, hitY = Math.min(o.h * 0.75, pow * 0.7 + 2), cs = Math.cos(o.rot), sn = Math.sin(o.rot);
    if (K.live && this.bodies.some((b) => b.k === K && b.i === slot)) this.bodies = this.bodies.filter((b) => { if (b.k === K && b.i === slot) { K.live--; return false; } return true; });
    for (const p of K.parts) {
      const ox = (p.off.x * cs + p.off.z * sn) * o.s, oz = (-p.off.x * sn + p.off.z * cs) * o.s, y = p.off.y * o.s, low = Math.max(0, 1 - Math.abs(y - hitY) / (o.h * 0.45)), kick = (4 + pow * 0.5) * (0.25 + low) * (0.6 + Math.random() * 0.8), rl = Math.hypot(ox, oz) || 1;
      p.m.visible = true; K.live++; this.tint(p.m, slot, ...o.col, 0.22);
      this.bodies.push({ k: K, m: p.m, i: slot, x: o.x + ox, y, z: o.z + oz, vx: dx * kick + ox / rl * (2 + o.w * 0.5) * Math.random(), vy: low * kick * 0.7, vz: dz * kick + oz / rl * (2 + o.w * 0.5) * Math.random(), q: new THREE.Quaternion().setFromAxisAngle(UP, o.rot), w: new THREE.Vector3(dz + (Math.random() - 0.5), (Math.random() - 0.5) * 0.7, -dx + (Math.random() - 0.5)).multiplyScalar((0.6 + low * 2.2) * 12 / (8 + o.w)), s: o.s, r: p.r * o.s * 0.42, t: 0, wait: Math.max(0, y - hitY) / o.h * 0.28, life: 2.4 + Math.random() * 1.6, big: p.r * o.s });
    }
    this.gone++; this.pile(o); this.ev.building?.(o, dx, dz);
  }
  pile(o) { const i = this.rubN++ % 700, s = o.w / 5; M4.compose(V.set(o.x, 0, o.z), Q.setFromAxisAngle(UP, o.id * 2.4), S.set(s, s * (0.8 + Math.min(1.4, o.h / 60)), s)); this.rub.setMatrixAt(i, M4); this.rub.instanceMatrix.needsUpdate = true; this.tint(this.rub, i, ...o.col, 0.12); }
  chunks(x, y, z, n, s, v, col = [0.8, 0.72, 0.63]) { this.chunk.visible = true; for (let k = 0; k < n; k++) { const i = this.chN++ % 260, a = Math.random() * 6.28, u = v * (0.4 + Math.random()); const old = this.bodies.findIndex((b) => b.m === this.chunk && b.i === i); if (old >= 0) this.bodies.splice(old, 1); this.tint(this.chunk, i, ...col, 0); this.bodies.push({ m: this.chunk, i, x, y, z, vx: Math.cos(a) * u, vy: v * (0.4 + Math.random()), vz: Math.sin(a) * u, q: new THREE.Quaternion(), w: new THREE.Vector3(Math.random() * 8, Math.random() * 8, 0), s: s * (0.4 + Math.random()), r: s * 0.4, t: 0, wait: 0, life: 1.4 }); } }

  update(dt, hero, H) {
    for (const o of this.traffic) if (o.alive) {
      const d = o.drive, near = Math.hypot(o.x - hero.x, o.z - hero.z) < H * 3 + 18, sp = d.sp * (near ? 2 : 1) * dt * d.dir; if (d.v) o.z += sp; else o.x += sp;
      const L = HALF + 4; if (d.v) { if (Math.abs(o.z) > L) o.z = -Math.sign(o.z) * L; } else if (Math.abs(o.x) > L) o.x = -Math.sign(o.x) * L;
      const g = this.gi(o.x, o.z); if (g !== o.g) { this.unGrid(o); this.toGrid(o); } this.place(o);
    }
    for (const o of this.moving) { o.shake -= dt * 3; if (o.shake <= 0) { this.moving.delete(o); this.place(o, 0, 0, o.dmg * 0.035, o.ax); } else { const k = o.shake * o.shake, a = Math.sin(o.shake * 38) * k; this.place(o, Math.sin(o.ax) * a * o.w * 0.05, Math.cos(o.ax) * a * o.w * 0.05, o.dmg * 0.035 + a * 0.035, o.ax); } }
    const G = 26, up = new Set(), keep = [];
    for (const b of this.bodies) {
      up.add(b.m); b.t += dt; if (b.wait > 0) b.wait -= dt; else {
        b.vy -= G * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; const wl = b.w.length(); if (wl > 0.01) { Q.setFromAxisAngle(V.copy(b.w).divideScalar(wl), wl * dt); b.q.premultiply(Q); }
        if (b.y < b.r) { b.y = b.r; if (b.vy < -5 && b.big > 1.6 && !b.hit) { b.hit = 1; this.ev.land?.(b); } b.vy *= -0.24; const f = Math.exp(-dt * 7); b.vx *= f; b.vz *= f; b.w.multiplyScalar(f); }
      }
      const u = b.t - b.life; if (u > 0.7) { b.m.setMatrixAt(b.i, ZERO); if (b.k && --b.k.live <= 0) b.k.parts.forEach((p) => { p.m.visible = false; }); continue; }
      M4.compose(V.set(b.x, b.y - Math.max(0, u) * b.r * 2.4, b.z), b.q, S.setScalar(b.s * (u > 0 ? 1 - u / 0.72 : 1))); b.m.setMatrixAt(b.i, M4); keep.push(b);
    }
    this.bodies = keep; for (const m of up) m.instanceMatrix.needsUpdate = true;
    this.ct = (this.ct || 0) + dt;
    this.clouds?.forEach((m) => { m.own.forEach((c, i) => { let x = c[0] + this.ct * 5; x = ((x + 1600) % 3200) - 1600; M4.compose(V.set(x, c[1], c[2]), Q.setFromAxisAngle(UP, c[4]), S.set(c[3], c[3] * 0.62, c[3])); m.setMatrixAt(i, M4); }); m.instanceMatrix.needsUpdate = true; });
    this.sail?.forEach((b, i) => { b[0] += b[2] * dt; const [a, R, , s] = b; Q.setFromEuler(E.set(Math.sin(this.ct + i) * 0.05, -a, Math.sin(this.ct * 1.3 + i) * 0.06)); Q.multiply(Q2.setFromAxisAngle(UP, 0)); M4.compose(V.set(Math.cos(a) * R, -2.9 + Math.sin(this.ct * 1.1 + i) * 0.25, Math.sin(a) * R), Q, S.setScalar(s)); this.boatM.setMatrixAt(i, M4); }); if (this.boatM) this.boatM.instanceMatrix.needsUpdate = true;
  }
}
