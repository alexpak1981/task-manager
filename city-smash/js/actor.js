// Drives the Blender armature from code: walk, punches, tail spin, stomp, breath, roar.
import * as THREE from 'three';
import { toyMaterial } from './render.js';

const q = new THREE.Quaternion(), e = new THREE.Euler(), lerp = THREE.MathUtils.lerp, cl = THREE.MathUtils.clamp;
const ease = (t) => t * t * (3 - 2 * t);
const key = (t, ...k) => { // key(t, t0, v0, t1, v1, ...)
  if (t <= k[0]) return k[1];
  for (let i = 2; i < k.length; i += 2) if (t <= k[i]) return lerp(k[i - 1], k[i + 1], ease((t - k[i - 2]) / (k[i] - k[i - 2])));
  return k[k.length - 1];
};

export class Actor {
  constructor(rig, opts = {}) {
    this.g = new THREE.Group(); this.in = new THREE.Group(); this.g.add(this.in); this.in.add(rig);
    rig.position.set(0, 0, 0); rig.scale.setScalar(0.1);
    this.b = {}; this.mat = toyMaterial({ instanced: false, ...opts });
    this.g.updateMatrixWorld(true);
    rig.traverse((o) => {
      if (o.isSkinnedMesh) { o.material = this.mat; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; }
      if (o.isBone) {
        const n = o.name.replace(/_\d+$/, '');
        this.b[n] = { o, rest: o.quaternion.clone(), pw: o.parent.getWorldQuaternion(new THREE.Quaternion()), pos: o.position.clone(), c: new THREE.Vector3(), t: new THREE.Vector3() };
        this.b[n].pwi = this.b[n].pw.clone().invert();
      }
    });
    this.heavy = !this.b.tail1;
    this.ph = 0; this.walk = 0; this.act = null; this.t = 0; this.turn = 0; this.air = 0; this.spin = 0; this.sq = 0; this.sqv = 0; this.beam = 0; this.down = 0; this.steps = 0;
  }
  play(name, dur) { this.act = { name, dur, t: 0 }; }
  busy() { return !!this.act; }
  bone(n, v) { return this.b[n].o.getWorldPosition(v); }
  add(n, x, y = 0, z = 0) { const b = this.b[n]; if (b) { b.t.x += x; b.t.y += y; b.t.z += z; } }

  update(dt, speed) { // speed: 0..1 of full stride
    this.t += dt; const T = this.t;
    this.walk = lerp(this.walk, speed, 1 - Math.exp(-dt * 10));
    const w = this.walk, last = Math.floor(this.ph / Math.PI);
    this.ph += dt * (5.2 + w * 4.6) * (w > 0.05 ? 1 : 0);
    if (Math.floor(this.ph / Math.PI) !== last) this.steps++;
    for (const n in this.b) this.b[n].t.set(0, 0, 0);
    const s = Math.sin(this.ph), c = Math.cos(this.ph), br = Math.sin(T * 2.1);
    let y = 0, lean = 0;

    // idle + walk
    this.add('spine', 0.02 + br * 0.02 + w * 0.12, s * w * 0.12, c * w * 0.07);
    this.add('chest', br * 0.03, -s * w * 0.22, -c * w * 0.05);
    this.add('head', -w * 0.12 - br * 0.03, s * w * 0.12 + Math.sin(T * 0.7) * 0.12 * (1 - w), 0);
    this.add('jaw', 0.05 + 0.05 * br);
    for (const [k, d] of [['L', 1], ['R', -1]]) {
      const ss = s * d, cc = c * d;
      this.add('legU_' + k, -ss * w * 0.72 - Math.max(0, cc) * w * 0.35);
      this.add('legL_' + k, Math.max(0, cc) * w * 0.95);
      this.add('foot_' + k, ss * w * 0.3 - Math.max(0, cc) * w * 0.25);
      this.add('armU_' + k, ss * w * 0.55 + br * 0.04, 0, d * (0.05 + 0.04 * br));
      this.add('armL_' + k, -0.15 - w * 0.2 + ss * w * 0.2);
    }
    y += Math.abs(c) * w * 0.035 - w * 0.012;
    for (let i = 1; i < 6; i++) this.add('tail' + i, Math.sin(T * 1.6 - i * 0.7) * 0.03, Math.sin((w > 0.2 ? this.ph : T * 1.5) - i * 0.75) * (0.07 + w * 0.13) - this.turn * 0.13, 0);

    // one-shot actions
    this.spin = 0; this.air = 0;
    if (this.act) {
      const a = this.act; a.t += dt / a.dur; const t = a.t;
      if (a.name === 'punchL' || a.name === 'punchR') {
        const k = a.name.slice(-1), d = k === 'L' ? 1 : -1, p = key(t, 0, 0, 0.3, 1, 0.5, -1, 0.7, -0.8, 1, 0);
        this.add('chest', key(t, 0, 0, 0.3, -0.15, 0.5, 0.35, 1, 0), d * p * 0.75); this.add('spine', 0, d * p * 0.35);
        this.add('armU_' + k, key(t, 0, 0, 0.3, -0.9, 0.5, -1.05, 0.7, -0.7, 1, 0), 0, d * key(t, 0, 0, 0.3, 0.9, 0.5, 0.1, 1, 0));
        this.add('armL_' + k, key(t, 0, 0, 0.3, -0.7, 0.5, 0.35, 1, 0)); this.add('jaw', key(t, 0, 0, 0.45, 0.4, 1, 0));
        lean = key(t, 0, 0, 0.5, 0.05, 1, 0);
      } else if (a.name === 'chop') {
        const u = key(t, 0, 0, 0.38, -2.5, 0.55, -0.6, 0.7, -0.5, 1, 0);
        for (const k of ['L', 'R']) { this.add('armU_' + k, u); this.add('armL_' + k, key(t, 0, 0, 0.38, -0.4, 0.55, 0.3, 1, 0)); }
        this.add('spine', key(t, 0, 0, 0.38, -0.3, 0.55, 0.6, 0.7, 0.55, 1, 0)); this.add('jaw', key(t, 0, 0, 0.4, 0.6, 1, 0));
      } else if (a.name === 'tail') {
        this.spin = key(t, 0, 0, 0.15, -0.35, 0.85, Math.PI * 2 + 0.2, 1, Math.PI * 2);
        this.add('spine', key(t, 0, 0, 0.3, 0.35, 1, 0)); for (let i = 1; i < 6; i++) this.add('tail' + i, 0, key(t, 0, 0, 0.25, 0.22, 0.7, -0.2, 1, 0));
      } else if (a.name === 'stomp') {
        this.air = key(t, 0, 0, 0.22, 0, 0.5, 0.62, 0.68, 0, 1, 0); const cr = key(t, 0, 0, 0.2, 1, 0.35, -0.2, 0.62, -0.4, 0.72, 1.2, 1, 0);
        for (const k of ['L', 'R']) { const d = k === 'L' ? 1 : -1; this.add('legU_' + k, -cr * 0.6); this.add('legL_' + k, cr * 1.0); this.add('foot_' + k, -cr * 0.4); this.add('armU_' + k, -Math.max(0, -cr) * 2.5 - cr * 0.3, 0, d * 0.7); }
        this.add('spine', cr * 0.3); y -= Math.max(0, cr) * 0.075; this.add('jaw', 0.35);
      } else if (a.name === 'roar') {
        const r = key(t, 0, 0, 0.2, -0.25, 0.4, 1, 0.8, 1, 1, 0), v = Math.sin(T * 60) * 0.03 * r;
        this.add('head', -0.55 * r + v, v * 2); this.add('jaw', Math.max(0, r) * 0.75); this.add('chest', -0.25 * r); this.add('spine', -0.15 * r);
        for (const [k, d] of [['L', 1], ['R', -1]]) { this.add('armU_' + k, -0.35 * r, 0, d * 0.95 * r); this.add('armL_' + k, -0.5 * r); }
      }
      if (t >= 1) this.act = null;
    }
    // breath
    if (this.beam > 0.01) {
      const k = this.beam; this.add('jaw', 0.72 * k); this.add('head', 0.08 * k + Math.sin(T * 47) * 0.02); this.add('chest', 0.12 * k); this.add('spine', 0.12 * k);
      for (const [n, d] of [['L', 1], ['R', -1]]) { this.add('armU_' + n, 0.5 * k, 0, d * 0.6 * k); }
    }
    if (this.down > 0.01) { this.add('spine', 0.55 * this.down); this.add('head', 0.5 * this.down); y -= 0.1 * this.down; for (const n of ['L', 'R']) { this.add('legU_' + n, -0.95 * this.down); this.add('legL_' + n, 1.5 * this.down); this.add('foot_' + n, -0.5 * this.down); } }

    const f = 1 - Math.exp(-dt * (this.act ? 38 : 16));
    for (const n in this.b) {
      const b = this.b[n]; b.c.lerp(b.t, f);
      q.setFromEuler(e.set(b.c.x, b.c.y, b.c.z, 'YXZ'));
      b.o.quaternion.copy(b.pwi).multiply(q).multiply(b.pw).multiply(b.rest);
    }
    // springy squash and stretch
    this.sqv += (-this.sq * 190 - this.sqv * 13) * dt; this.sq = cl(this.sq + this.sqv * dt, -0.3, 0.3);
    this.in.scale.set(1 + this.sq * 0.55, 1 - this.sq, 1 + this.sq * 0.55);
    this.in.position.y = y + this.air; this.in.rotation.set(lean, this.spin, 0);
    const u = this.mat.own.uFlash; u.value *= Math.exp(-dt * 9);
  }
}
