// Particles, shockwaves, breath beam, flying coins and the "+1" popups.
import * as THREE from 'three';
import { U } from './render.js';

const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler(), COL = new THREE.Color();
const MAX = 900;

export class FX {
  constructor(stage, models, mat) {
    this.st = stage; const sc = stage.scene;
    // billboard particles, premultiplied so smoke and fire share one draw call
    const g = new THREE.InstancedBufferGeometry(); g.index = new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.aP = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); this.aC = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); this.aR = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
    for (const a of [this.aP, this.aC, this.aR]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aP', this.aP); g.setAttribute('aC', this.aC); g.setAttribute('aR', this.aR); g.instanceCount = 0; this.pg = g;
    this.pu = { uSun: { value: new THREE.Color() }, uSh: { value: new THREE.Color() }, fogC: { value: sc.fog.color }, fogD: stage.wu.fogD };
    const m = new THREE.ShaderMaterial({
      uniforms: this.pu, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 aP,aC; attribute vec2 aR; varying vec2 u; varying vec4 c; varying float k,r,ds; void main(){ u = position.xy; c = aC; k = aR.y; r = aR.x;
        vec4 p = viewMatrix*vec4(aP.xyz,1.); float s = sin(r), o = cos(r); p.xy += mat2(o,s,-s,o)*position.xy*aP.w*(k>1.5?vec2(.25,1.):vec2(1.)); ds = -p.z; gl_Position = projectionMatrix*p; }`,
      fragmentShader: `uniform vec3 uSun,uSh,fogC; uniform float fogD; varying vec2 u; varying vec4 c; varying float k,r,ds;
        void main(){ float l = length(u); if (l > 1.) discard; float a = atan(u.y,u.x);
          if (k < .5) { float e = .8+.1*sin(a*5.+r*9.)+.07*sin(a*9.+r*4.); float al = smoothstep(e,e-.28,l)*c.a; float s = sin(-r), o = cos(-r); vec2 w = mat2(o,s,-s,o)*u;
            float li = clamp(.55+.55*w.y+.2*w.x-.25*l,0.,1.); vec3 q = c.rgb*mix(uSh,uSun,li); float f = 1.-exp(-fogD*fogD*ds*ds); q = mix(q,fogC,f*.7); gl_FragColor = vec4(q*al,al); }
          else { float al = pow(1.-l,1.6)*c.a; gl_FragColor = vec4(c.rgb*al,al*.12); } }`,
    });
    this.pm = new THREE.Mesh(g, m); this.pm.frustumCulled = false; this.pm.renderOrder = 5; sc.add(this.pm);
    this.p = [];

    // shockwave rings
    this.rings = []; const rg = new THREE.PlaneGeometry(2, 2); rg.rotateX(-Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const rm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { t: { value: 0 }, c: { value: new THREE.Color() }, k: { value: 0 } },
        vertexShader: 'varying vec2 u; void main(){ u = position.xz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `varying vec2 u; uniform float t,k; uniform vec3 c; void main(){ float l = length(u), a;
          if (k < .5) a = smoothstep(t-.22,t,l)*smoothstep(t+.02,t,l)*(1.-t); else { a = smoothstep(.93,.96,l)*step(l,1.)*1.2 + step(l,t)*.5 + step(l,1.)*.12; } gl_FragColor = vec4(c*a*1.5,a); }` });
      const me = new THREE.Mesh(rg, rm); me.visible = false; me.renderOrder = 4; me.frustumCulled = false; sc.add(me); this.rings.push({ me, t: 1, d: 1, on: false });
    }
    // breath
    const bg = new THREE.CylinderGeometry(1, 0.35, 1, 20, 14, true); bg.translate(0, 0.5, 0); bg.rotateX(Math.PI / 2);
    this.bm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: U.uTime, a: { value: 0 }, c1: { value: new THREE.Color('#ff3a0a') }, c2: { value: new THREE.Color('#ff9a2a') } },
      vertexShader: 'varying vec2 u; varying float f; uniform float uTime; void main(){ u = uv; vec3 p = position; p.xy *= 1.+.12*sin(p.z*40.-uTime*50.); vec4 v = modelViewMatrix*vec4(p,1.); vec3 n = normalize(normalMatrix*vec3(position.xy,0.)); f = abs(dot(n,normalize(-v.xyz))); gl_Position = projectionMatrix*v; }',
      fragmentShader: 'varying vec2 u; varying float f; uniform float uTime,a; uniform vec3 c1,c2; void main(){ float s = .6+.4*sin(u.y*60.-uTime*70.+sin(u.x*18.)*2.); float k = pow(f,1.4); vec3 c = mix(c1,c2,k*s); gl_FragColor = vec4(c*(1.2+2.2*k)*a,a*(k*.9)); }' });
    this.beam = new THREE.Mesh(bg, this.bm); this.core = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.3, 1.1), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.beam.frustumCulled = this.core.frustumCulled = false; this.beam.visible = this.core.visible = false; sc.add(this.beam, this.core);

    // coins
    const cg = models.coin.geometry; cg.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(160 * 4).fill(1).map((v, i) => (i % 4 === 3 ? -0.25 : 1)), 4));
    this.cm = new THREE.InstancedMesh(cg, mat, 160); this.cm.frustumCulled = false; this.cm.count = 0; sc.add(this.cm); this.coins = [];

    this.cv = document.getElementById('pops'); this.cx = this.cv.getContext('2d'); this.pops = []; this.size(); addEventListener('resize', () => this.size());
  }
  size() { const d = Math.min(devicePixelRatio || 1, 2); this.cv.width = innerWidth * d; this.cv.height = innerHeight * d; this.d = d; }
  theme(t) { this.pu.uSun.value.set(t.sun).lerp(COL.set('#fff'), 0.35).multiplyScalar(t.stars ? 0.7 : 1.15); this.pu.uSh.value.set(t.hemiS).lerp(COL.set(t.fog), 0.5).multiplyScalar(0.62); }

  add(x, y, z, vx, vy, vz, s, s2, life, c, a = 1, k = 0, drag = 2, g = 0) {
    if (this.p.length >= MAX) this.p.splice(0, 20);
    COL.set(c); this.p.push({ x, y, z, vx, vy, vz, s, s2, t: 0, life, r: COL.r, g: COL.g, b: COL.b, a, k, rot: k === 2 ? 0 : rnd(6.28), w: rnd(-1, 1), drag, gr: g });
  }
  dust(x, y, z, r, n, c = '#d8c2a8') { for (let i = 0; i < n; i++) { const a = rnd(6.28), v = r * rnd(0.6, 2.2); this.add(x + Math.cos(a) * r * rnd(0.5), y + rnd(r * 0.4), z + Math.sin(a) * r * rnd(0.5), Math.cos(a) * v, r * rnd(0.2, 1.1), Math.sin(a) * v, r * rnd(0.25, 0.5), r * rnd(0.7, 1.3), rnd(0.8, 1.9), c, 0.85); } }
  fire(x, y, z, r, n) {
    for (let i = 0; i < n; i++) { const a = rnd(6.28), v = r * rnd(0.5, 3), u = rnd(-0.2, 1.6); this.add(x, y, z, Math.cos(a) * v, r * u * 1.6, Math.sin(a) * v, r * rnd(0.3, 0.7), r * 0.1, rnd(0.25, 0.7), rnd() < 0.5 ? '#ff7a1f' : '#ffd05a', 2.4, 1, 3); }
    for (let i = 0; i < n * 0.6; i++) { const a = rnd(6.28), v = r * rnd(0.3, 1.6); this.add(x, y, z, Math.cos(a) * v, r * rnd(0.6, 1.8), Math.sin(a) * v, r * 0.4, r * rnd(0.9, 1.5), rnd(1, 2.2), '#5a4a48', 0.8, 0, 1.6); }
  }
  spark(x, y, z, r, n, c = '#ffd98a') { for (let i = 0; i < n; i++) { const a = rnd(6.28), v = r * rnd(2, 6); this.add(x, y, z, Math.cos(a) * v, r * rnd(-1, 5), Math.sin(a) * v, r * rnd(0.08, 0.2), 0, rnd(0.2, 0.55), c, 3, 1, 2, r * 9); } }
  flash(x, y, z, r, c = '#fff0c0') { this.add(x, y, z, 0, 0, 0, r, r * 1.5, 0.14, c, 2.6, 1, 0); }
  ring(x, z, r, d = 0.6, c = '#ffe2a8', k = 0) {
    const o = this.rings.find((q) => !q.on) || this.rings[0]; o.on = true; o.t = 0; o.d = d; o.k = k; o.me.visible = true; o.me.position.set(x, 0.35 + r * 0.012, z); o.me.scale.setScalar(r);
    o.me.material.uniforms.c.value.set(c); o.me.material.uniforms.k.value = k; return o;
  }
  coin(x, y, z, n, s, val) { for (let i = 0; i < n && this.coins.length < 160; i++) { const a = rnd(6.28), v = s * rnd(4, 11); this.coins.push({ x, y, z, vx: Math.cos(a) * v, vy: s * rnd(9, 20), vz: Math.sin(a) * v, t: -rnd(0.1), s, val: val / n, r: rnd(6) }); } }
  pop(x, y, z, txt, size, c = '#fff', big = false) { if (this.pops.length > 46) this.pops.shift(); this.pops.push({ x, y, z, txt, size, c, t: 0, dx: rnd(-26, 26), life: big ? 1.25 : 0.8, big }); }

  update(dt, hero, H, onCoin) {
    const A = this.aP.array, B = this.aC.array, R = this.aR.array; let n = 0;
    for (let i = this.p.length - 1; i >= 0; i--) {
      const p = this.p[i]; p.t += dt; const u = p.t / p.life; if (u >= 1) { this.p.splice(i, 1); continue; }
      const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy = p.vy * d - p.gr * dt; p.vz *= d; p.x += p.vx * dt; p.y = Math.max(0.1, p.y + p.vy * dt); p.z += p.vz * dt; p.rot += p.w * dt;
      const j = n * 4, e = 1 - (1 - u) ** 2; A[j] = p.x; A[j + 1] = p.y; A[j + 2] = p.z; A[j + 3] = p.s + (p.s2 - p.s) * e; B[j] = p.r; B[j + 1] = p.g; B[j + 2] = p.b; B[j + 3] = p.a * (p.k ? 1 - u : Math.min(1, u * 12) * (1 - u) ** 0.8); R[n * 2] = p.rot; R[n * 2 + 1] = p.k; n++;
    }
    this.pg.instanceCount = n; this.pm.visible = n > 0;
    for (const a of [this.aP, this.aC, this.aR]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }

    for (const o of this.rings) if (o.on) { o.t += dt / o.d; o.me.material.uniforms.t.value = o.k ? o.t : 1 - (1 - o.t) ** 2.4; if (o.t >= 1) { o.on = false; o.me.visible = false; } }

    let k = 0;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i]; c.t += dt; c.r += dt * 9;
      if (c.t < 0.55) { c.vy -= 42 * c.s * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; if (c.y < c.s) { c.y = c.s; c.vy *= -0.5; } } else {
        const f = 1 - Math.exp(-dt * (4 + (c.t - 0.55) * 22)); c.x += (hero.x - c.x) * f; c.y += (H * 0.55 - c.y) * f; c.z += (hero.z - c.z) * f;
        if (Math.hypot(hero.x - c.x, hero.z - c.z) < H * 0.22 + 0.5 || c.t > 2.4) { onCoin(c.val); this.coins.splice(i, 1); continue; }
      }
      M4.compose(V.set(c.x, c.y, c.z), Q.setFromEuler(E.set(0, c.r, 0)), S.setScalar(c.s)); this.cm.setMatrixAt(k++, M4);
    }
    this.cm.count = k; this.cm.visible = k > 0; if (k) this.cm.instanceMatrix.needsUpdate = true;

    const x = this.cx, D = this.d, W = innerWidth, Hh = innerHeight; x.setTransform(D, 0, 0, D, 0, 0); x.clearRect(0, 0, W, Hh); x.textAlign = 'center'; x.lineJoin = 'round';
    for (let i = 0; i < this.pops.length; i++) {
      const p = this.pops[i]; p.t += dt; const u = p.t / p.life; if (u >= 1) { this.pops.splice(i--, 1); continue; }
      V.set(p.x, p.y, p.z).project(this.st.cam); if (V.z > 1) continue;
      const sc = u < 0.16 ? 0.4 + u / 0.16 * 0.85 : 1.25 - Math.min(0.25, (u - 0.16) * 1.6), px = (V.x * 0.5 + 0.5) * W + p.dx * u * 2, py = (-V.y * 0.5 + 0.5) * Hh - 74 * (1 - (1 - u) ** 2);
      x.globalAlpha = u > 0.65 ? (1 - u) / 0.35 : 1; x.font = `${p.size * sc}px "Dela Gothic One", Impact, sans-serif`; x.lineWidth = p.size * sc * 0.24; x.strokeStyle = '#0c2f3a'; x.strokeText(p.txt, px, py); x.fillStyle = p.c; x.fillText(p.txt, px, py);
    }
    x.globalAlpha = 1;
  }

  breath(on, from, dir, len, w, dt) {
    const a = this.bm.uniforms.a; a.value += ((on ? 1 : 0) - a.value) * (1 - Math.exp(-dt * 14)); const v = a.value > 0.02; this.beam.visible = this.core.visible = v; this.st.glow.intensity = v ? a.value * w * w * 9 : 0;
    if (!v) return; const f = V.copy(from).add(dir);
    for (const [m, k] of [[this.beam, 1], [this.core, 0.42]]) { m.position.copy(from); m.scale.set(1, 1, 1); m.lookAt(f); m.scale.set(w * k * a.value, w * k * a.value, len); }
    this.core.material.opacity = a.value; this.st.glow.position.copy(from).addScaledVector(dir, len * 0.35); this.st.glow.distance = len * 1.4;
  }
}
