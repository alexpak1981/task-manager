// Renderer, lighting themes, sky, sea, ground and the shared toy material.
import * as THREE from 'three';
import { EffectComposer } from '../lib/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../lib/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from '../lib/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '../lib/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../lib/jsm/postprocessing/OutputPass.js';

export const PITCH = 44, ROAD = 12, N = 15, HALF = (N * PITCH) / 2, LAND = HALF + 34;
const C = (h) => new THREE.Color(h);

export const THEMES = [
  { name: 'Sunset Bay', zenith: '#2f7fa8', mid: '#f2a07a', horizon: '#ffd9a1', sun: '#ffd2a0', sunI: 4.2, dir: [-0.62, 0.42, -0.5], hemiS: '#9ecbe0', hemiG: '#c98a6a', hemiI: 1.25,
    fog: '#f6bd93', fogD: 0.00105, sea: '#176d86', seaHi: '#ffc793', grass: '#86ad55', pave: '#d9c3a6', road: '#5d5560', sand: '#f0d3a0', line: '#fff0cf', lit: 0.2, win: 0.85, sign: 1.0, stars: 0, snow: 0,
    tints: ['#f7d9b0', '#ef9f78', '#e8c17a', '#7fb8b0', '#d97e62', '#f5e7cd', '#a9c3b4', '#e3a08c'], tree: ['#ffffff', '#f0ffb0', '#ffe28a'], hue: 0 },
  { name: 'Midnight Harbor', zenith: '#071a33', mid: '#1c4a6b', horizon: '#4f8a94', sun: '#a8d2ff', sunI: 2.1, dir: [0.55, 0.62, -0.42], hemiS: '#4a86b0', hemiG: '#24354a', hemiI: 1.15,
    fog: '#2b5c72', fogD: 0.0011, sea: '#0a3450', seaHi: '#8fd6e8', grass: '#3f7560', pave: '#7d8b96', road: '#2d3947', sand: '#8f9a94', line: '#ffe9a8', lit: 0.55, win: 1.7, sign: 2.4, stars: 1, snow: 0,
    tints: ['#8fb2bf', '#c78d78', '#6f9fae', '#d5c3a4', '#7e93b5', '#b7cfd0', '#d49a5f', '#5f8b92'], tree: ['#8fd0c0', '#9fe0b0'], hue: -0.12 },
  { name: 'Frostholm', zenith: '#6fb3d9', mid: '#cfe6ee', horizon: '#ffe9dc', sun: '#fff1dc', sunI: 2.5, dir: [0.5, 0.5, 0.45], hemiS: '#d4ecfa', hemiG: '#a9b6cc', hemiI: 1.05,
    fog: '#cfe3ec', fogD: 0.0010, sea: '#4b9fb8', seaHi: '#ffffff', grass: '#eef6fa', pave: '#dbe6ec', road: '#8291a0', sand: '#f3f8fb', line: '#ffffff', lit: 0.3, win: 0.9, sign: 1.1, stars: 0, snow: 1,
    tints: ['#d9604c', '#f0c36a', '#5c93a8', '#f7f1e4', '#8a5f56', '#74aaa0', '#e88d6a', '#b8cad6'], tree: ['#c8f0e4', '#e6fbff'], hue: 0.42 },
  { name: 'Ember Isle', zenith: '#2b1626', mid: '#9e3324', horizon: '#ff9a3c', sun: '#ffc09a', sunI: 3.0, dir: [-0.35, 0.36, -0.7], hemiS: '#d9a08c', hemiG: '#7a5650', hemiI: 2.1,
    fog: '#b24a2c', fogD: 0.0013, sea: '#7a1d10', seaHi: '#ffb03a', grass: '#6e6048', pave: '#8c7468', road: '#3b3038', sand: '#544048', line: '#ffcf7a', lit: 0.45, win: 1.3, sign: 1.8, stars: 0.4, snow: 0,
    tints: ['#b98a72', '#8c6a68', '#d9a878', '#6f7f86', '#c46a4c', '#a59a8e', '#e0bd92', '#77606a'], tree: ['#d98a4a', '#b5a04a'], hue: -0.4 },
];

export const U = {
  uTime: { value: 0 }, uLit: { value: 0.2 }, uWin: { value: 1.5 }, uSign: { value: 1 }, uRage: { value: 0.6 },
  uHero: { value: new THREE.Vector3() }, uFadeR: { value: 2 }, uSnow: { value: 0 },
};

// One material for every model. See build_assets.py for the UV channel layout.
export function toyMaterial({ instanced = true, fade = false, tint = '#ffffff', hue = 0 } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.55 });
  m.own = { uTint: { value: C(tint) }, uHue: { value: hue }, uFlash: { value: 0 } };
  m.defines = { ...(instanced && { TOY_INST: '' }), ...(fade && { TOY_FADE: '' }) };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, m.own);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec2 vG; varying vec4 vT; varying float vSeed; varying vec3 vW; varying float vUp;
        #ifdef TOY_INST
          attribute vec4 aTint;
        #endif`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vG = vec2(uv.x, 1.0 - uv.y); vec4 wp = vec4(transformed, 1.0); vec3 wn = objectNormal;
        #ifdef TOY_INST
          vT = aTint; wp = instanceMatrix * wp; wn = mat3(instanceMatrix) * wn;
          vSeed = fract(sin(dot(floor(instanceMatrix[3].xz + .5), vec2(12.99, 78.23))) * 437.5);
        #else
          vT = vec4(1.0, 1.0, 1.0, 0.0); vSeed = 0.0;
        #endif
        vW = (modelMatrix * wp).xyz; vUp = normalize(wn).y;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vG; varying vec4 vT; varying float vSeed; varying vec3 vW; varying float vUp;
        uniform float uTime, uLit, uWin, uSign, uRage, uFadeR, uHue, uFlash, uSnow; uniform vec3 uTint, uHero;
        vec3 hueTurn(vec3 c, float a){ const vec3 k = vec3(0.57735); float ca = cos(a); return max(vec3(0.0), c*ca + cross(k,c)*sin(a) + k*dot(k,c)*(1.0-ca)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        #ifdef TOY_FADE
          { vec3 ab = uHero - cameraPosition; float t = clamp(dot(vW - cameraPosition, ab) / dot(ab, ab), 0.0, 1.0);
            float d = length(vW - cameraPosition - ab * t);
            float keep = smoothstep(uFadeR * .55, uFadeR * 1.25, d) + smoothstep(.86, .97, t);
            float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (keep < n * .96 + .02) discard; }
        #endif
        float isWin = step(.001, vG.x) * step(vG.x, .999);
        float mask = step(.5, vG.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, hueTurn(diffuseColor.rgb, uHue) * uTint, mask);
        diffuseColor.rgb *= mix(vec3(1.0), vT.rgb, mask);
        #ifdef TOY_INST
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93, .97, 1.0), uSnow * smoothstep(.55, .8, vUp) * step(vG.x, .001));
        #endif
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.34, .27, .25), clamp(vT.a, 0.0, 1.0));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, .16, isWin);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, .35, isWin);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float lit = isWin * step(fract(vG.x * 7.31 + vSeed), uLit) * (1.0 - clamp(vT.a * 1.6, 0.0, 1.0));
        totalEmissiveRadiance += lit * uWin * mix(vec3(1.0, .47, .13), vec3(1.0, .68, .3), fract(vG.x * 31.7));
        totalEmissiveRadiance += step(1.5, vG.x) * step(vG.x, 2.5) * diffuseColor.rgb * uSign;
        totalEmissiveRadiance += step(2.5, vG.x) * diffuseColor.rgb * uRage;
        totalEmissiveRadiance += uFlash * vec3(1.0, .85, .6) + max(0.0, -vT.a) * vec3(1.0, .8, .5);`);
  };
  m.customProgramCacheKey = () => `toy${+instanced}${+fade}`;
  return m;
}

export class Stage {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.92;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#fff', 0.001);
    this.cam = new THREE.PerspectiveCamera(52, 1, 0.3, 6000);
    this.sun = new THREE.DirectionalLight('#fff', 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.6;
    this.hemi = new THREE.HemisphereLight('#fff', '#888', 1);
    this.glow = new THREE.PointLight('#ff9a3c', 0, 0, 1.6);
    this.scene.add(this.sun, this.sun.target, this.hemi, this.glow);
    this.sunDir = new THREE.Vector3();
    this.level = 0;
    this.sky(); this.sea(); this.ground();

    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.comp = new EffectComposer(r, rt);
    this.comp.addPass(new RenderPass(this.scene, this.cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.32, 0.6, 1.0);
    this.comp.addPass(this.bloom);
    this.comp.addPass(new OutputPass());
    this.grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uHit: { value: 0 }, uSpeed: { value: 0 }, uT: { value: 0 }, uAsp: { value: 1 }, uFlash: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uHit,uSpeed,uT,uAsp,uFlash; varying vec2 vUv;
        float h(float n){ return fract(sin(n)*43758.5); }
        void main(){ vec2 d = vUv-.5; float r2 = dot(d,d); vec2 o = d*r2*(uHit*.022+.002);
          vec3 c = vec3(texture2D(tDiffuse,vUv+o).r, texture2D(tDiffuse,vUv).g, texture2D(tDiffuse,vUv-o).b);
          float l = dot(c,vec3(.3,.59,.11)); c = mix(vec3(l),c,1.14); c = mix(c, c*c*(3.-2.*c), .22);
          c *= 1.-r2*.55;
          float a = atan(d.y,d.x*uAsp)*28., rr = length(d*vec2(uAsp,1.));
          float s = step(.8,h(floor(a)+floor(uT*18.)*7.))*smoothstep(.42,.95,rr); c = mix(c,vec3(1.,.96,.86),s*uSpeed*.6);
          c = mix(c, vec3(1.,.95,.82), uFlash); gl_FragColor = vec4(c,1.); }`,
    });
    this.comp.addPass(this.grade);
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = innerWidth || 800, h = innerHeight || 600;
    const pr = Math.min(devicePixelRatio || 1, [2, 1.25, 0.85][this.level]);
    this.r.setPixelRatio(pr); this.r.setSize(w, h, false);
    this.comp.setPixelRatio(pr); this.comp.setSize(w, h);
    this.bloom.resolution.set(w / 2, h / 2);
    this.cam.aspect = w / h; this.cam.fov = w < h ? 66 : 50; this.cam.updateProjectionMatrix();
    this.grade.uniforms.uAsp.value = w / h;
  }

  lower() { // step quality down when the frame rate can't keep up
    if (this.level >= 2) return;
    this.level++;
    this.bloom.enabled = this.level < 2;
    this.sun.shadow.mapSize.setScalar(this.level > 1 ? 1024 : 1536);
    this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
    this.resize();
  }

  sky() {
    this.su = { zen: { value: C('#fff') }, mid: { value: C('#fff') }, hor: { value: C('#fff') }, sunC: { value: C('#fff') }, sd: { value: this.sunDir }, stars: { value: 0 }, uTime: U.uTime };
    const m = new THREE.ShaderMaterial({
      uniforms: this.su, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position,1.); gl_Position = p.xyww; }',
      fragmentShader: `uniform vec3 zen,mid,hor,sunC,sd; uniform float stars,uTime; varying vec3 d;
        float h(vec3 p){ return fract(sin(dot(p,vec3(17.1,113.5,41.7)))*43758.5); }
        void main(){ vec3 n = normalize(d); float y = max(n.y,0.);
          vec3 c = mix(hor,mid,smoothstep(0.,.17,y)); c = mix(c,zen,smoothstep(.09,.62,y));
          float s = max(dot(n,normalize(sd)),0.);
          c += sunC*(pow(s,7.)*.22+pow(s,60.)*.45); c = mix(c,sunC*sunC*vec3(1.9,1.5,1.05),smoothstep(.9945,.9954,s));
          vec3 g = floor(n*170.); float st = step(.9965,h(g))*smoothstep(.08,.4,y); c += st*stars*(.5+.5*sin(uTime*2.+h(g+3.)*40.));
          gl_FragColor = vec4(c,1.); }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), m);
    this.dome.frustumCulled = false; this.dome.renderOrder = -10;
    this.scene.add(this.dome);
  }

  sea() {
    this.wu = { deep: { value: C('#fff') }, hi: { value: C('#fff') }, hor: this.su.mid, sunC: this.su.sunC, sd: { value: this.sunDir }, uTime: U.uTime, fogC: { value: this.scene.fog.color }, fogD: { value: 0.001 }, L: { value: LAND } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.wu,
      vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix*vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }',
      fragmentShader: `uniform vec3 deep,hi,hor,sunC,sd,fogC; uniform float uTime,fogD,L; varying vec3 w;
        float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5); }
        float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float wv(vec2 p){ return n2(p*.045+uTime*.12)*1.2+n2(p*.13-uTime*.25)*.5+n2(p*.4+uTime*.6)*.16; }
        void main(){ float dist = length(cameraPosition-w); vec2 p = w.xz; float e = 1.+dist*.004;
          float a = wv(p); vec3 N = normalize(vec3(a-wv(p+vec2(e,0)),1.6*e,a-wv(p+vec2(0,e)))); N = normalize(mix(N,vec3(0,1,0),smoothstep(300.,2500.,dist)*.8));
          vec3 V = normalize(cameraPosition-w); float fr = pow(1.-max(dot(N,V),0.),4.);
          vec3 c = mix(deep*(.55+.4*a),mix(hor,hi,.35),fr*.75);
          vec3 R = reflect(-V,N); c += sunC*pow(max(dot(R,normalize(sd)),0.),130.)*1.6;
          vec2 q = abs(p)-L+60.; float co = length(max(q,0.))-60.;
          float foam = smoothstep(9.,0.,co+sin(uTime*.9+a*9.)*2.5); c = mix(c,vec3(1.,.97,.9)*.9,foam*.8);
          c = mix(c,deep*1.8+hi*.12,smoothstep(60.,4.,co)*.35);
          float f = 1.-exp(-fogD*fogD*dist*dist); gl_FragColor = vec4(mix(c,fogC,f),1.); }`,
    });
    const g = new THREE.PlaneGeometry(9000, 9000); g.rotateX(-Math.PI / 2);
    this.ocean = new THREE.Mesh(g, m); this.ocean.position.y = -2.6;
    this.scene.add(this.ocean);
  }

  ground() {
    const L = LAND, R = 60, s = new THREE.Shape();
    s.moveTo(-L + R, -L); s.lineTo(L - R, -L); s.absarc(L - R, -L + R, R, -Math.PI / 2, 0); s.lineTo(L, L - R); s.absarc(L - R, L - R, R, 0, Math.PI / 2);
    s.lineTo(-L + R, L); s.absarc(-L + R, L - R, R, Math.PI / 2, Math.PI); s.lineTo(-L, -L + R); s.absarc(-L + R, -L + R, R, Math.PI, Math.PI * 1.5);
    const g = new THREE.ExtrudeGeometry(s, { depth: 4, bevelEnabled: true, bevelSize: 3, bevelThickness: 2.4, bevelSegments: 2, curveSegments: 10 });
    g.rotateX(Math.PI / 2); g.translate(0, -2.4, 0); g.deleteAttribute('uv');
    this.blockTex = new THREE.DataTexture(new Uint8Array(N * N * 4), N, N);
    this.scar = new THREE.WebGLRenderTarget(2048, 2048, { depthBuffer: false, generateMipmaps: false });
    this.gu = { tB: { value: this.blockTex }, tS: { value: this.scar.texture }, cG: { value: C('#fff') }, cP: { value: C('#fff') }, cR: { value: C('#fff') }, cS: { value: C('#fff') }, cL: { value: C('#fff') } };
    const m = new THREE.MeshStandardMaterial({ roughness: 0.92, envMapIntensity: 0.4 });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.gu);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvW = (modelMatrix*vec4(transformed,1.)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vW; uniform sampler2D tB,tS; uniform vec3 cG,cP,cR,cS,cL;
        float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5); }
        float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float aa(float d,float w){ return 1.-smoothstep(-w,w,d); }`)
        .replace('#include <color_fragment>', `
        vec2 p = vW.xz; float w = max(fwidth(p.x),fwidth(p.y))*.8+.01;
        const float P=${PITCH.toFixed(1)}, HF=${HALF.toFixed(1)}, B=${((PITCH - ROAD) / 2).toFixed(1)};
        vec2 cell = floor((p+HF)/P), q = mod(p+HF,P)-P*.5; vec4 bt = texture2D(tB,(cell+.5)/${N}.);
        float city = max(abs(p.x),abs(p.y))-HF-6.; vec2 a = abs(q);
        float bd = length(max(a-B+2.5,0.))+min(max(a.x-B+2.5,a.y-B+2.5),0.)-2.5;
        vec3 road = cR*(.93+.14*n2(p*.8)*n2(p*.05));
        vec2 e = P*.5-a; float lod = 1.-smoothstep(.25,1.2,w);
        float dash = step(.5,fract(p.y/5.)), dash2 = step(.5,fract(p.x/5.));
        float inter = step(e.x,6.)*step(e.y,6.);
        float ln = aa(e.x-.16,w)*dash*(1.-step(e.y,9.5)) + aa(e.y-.16,w)*dash2*(1.-step(e.x,9.5));
        float zx = step(6.6,e.y)*step(e.y,9.)*step(e.x,5.4)*step(.5,fract(e.x/1.35)); float zy = step(6.6,e.x)*step(e.x,9.)*step(e.y,5.4)*step(.5,fract(e.y/1.35));
        road = mix(road,cL,clamp(ln+zx+zy,0.,1.)*.8*lod);
        vec2 tl = abs(fract(p/2.)-.5); vec3 walk = cP*(1.04-.12*smoothstep(.46,.5,max(tl.x,tl.y))*lod); walk *= mix(.72,1.,smoothstep(-.1,-.7,bd));
        vec3 lawn = cG*(.8+.42*n2(p*.22)+.1*n2(p*1.7)); vec3 plaza = cP*mix(.86,1.,step(.5,fract((floor(p.x/4.)+floor(p.y/4.))*.5)));
        vec3 inside = mix(plaza,lawn,bt.r); inside = mix(inside,cS,bt.g);
        vec3 col = mix(road,mix(inside,walk,smoothstep(-3.2-w,-3.2+w,bd)),aa(bd,w));
        vec3 beach = mix(cS*(.92+.16*n2(p*.3)),walk,aa(city-5.,w));
        col = mix(col,beach,smoothstep(-w,w,city)); if (vW.y < -.25) col = cS*.72;
        vec4 sc = texture2D(tS,vec2(p.x,-p.y)/${(LAND * 2).toFixed(1)}+.5);
        col = mix(col,vec3(.15,.12,.115)*(.7+.6*n2(p*.6)),clamp(sc.r,0.,1.)*.82);
        diffuseColor.rgb = col;`);
    };
    this.land = new THREE.Mesh(g, m); this.land.receiveShadow = true;
    this.scene.add(this.land);
    this.fence = null;

    // Footprints and scorch marks are stamped into a texture once, then stay forever
    this.stamps = [];
    this.sc = new THREE.Scene(); this.oc = new THREE.OrthographicCamera(-L, L, L, -L, -1, 1);
    this.sm = new THREE.ShaderMaterial({
      uniforms: { k: { value: 0 }, sd: { value: 0 }, a: { value: 1 } }, transparent: true, depthTest: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: 'varying vec2 u; void main(){ u = uv*2.-1.; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 u; uniform float k,sd,a; void main(){ float r = length(u), t = atan(u.y,u.x), v;
        if (k < .5) { v = smoothstep(1.,.35,r+.16*sin(t*5.+sd)+.1*sin(t*11.+sd*3.)); float c = abs(sin(t*3.5+sd+r*2.)); v = max(v,smoothstep(.1,.0,c)*smoothstep(1.,.6,r)); }
        else { v = smoothstep(.62,.5,length(u*vec2(1.25,.95)+vec2(0,.18))); for (float i=-1.;i<2.;i++) v = max(v,smoothstep(.2,.13,length((u-vec2(i*.36,.62-abs(i)*.1))*vec2(1.1,.7)))); }
        gl_FragColor = vec4(v*a,0.,0.,1.); }`,
    });
    this.sq = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.sm); this.sc.add(this.sq);
  }

  stamp(x, z, r, kind = 0, rot = 0, a = 1) { if (this.stamps.length < 60) this.stamps.push([x, z, r, kind, rot, a]); }
  clearScars() { this.r.setRenderTarget(this.scar); this.r.setClearColor(0, 1); this.r.clear(); this.r.setRenderTarget(null); this.stamps.length = 0; }
  flushStamps() {
    if (!this.stamps.length) return;
    const ac = this.r.autoClear; this.r.autoClear = false; this.r.setRenderTarget(this.scar);
    for (const [x, z, r, k, rot, a] of this.stamps.splice(0, 5)) {
      this.sq.position.set(x, -z, 0); this.sq.scale.setScalar(r); this.sq.rotation.z = rot;
      this.sm.uniforms.k.value = k; this.sm.uniforms.a.value = a; this.sm.uniforms.sd.value = (x * 3.7 + z) % 6; this.sm.uniformsNeedUpdate = true;
      this.r.render(this.sc, this.oc);
    }
    this.r.setRenderTarget(null); this.r.autoClear = ac;
  }

  theme(i) {
    const t = this.t = THEMES[i % THEMES.length], s = this.scene;
    this.sunDir.set(...t.dir).normalize();
    this.su.zen.value.set(t.zenith); this.su.mid.value.set(t.mid); this.su.hor.value.set(t.horizon); this.su.sunC.value.set(t.sun); this.su.stars.value = t.stars;
    this.wu.deep.value.set(t.sea); this.wu.hi.value.set(t.seaHi);
    s.fog.color.set(t.fog); this.fogBase = t.fogD;
    this.sun.color.set(t.sun); this.sun.intensity = t.sunI; this.hemi.color.set(t.hemiS); this.hemi.groundColor.set(t.hemiG); this.hemi.intensity = t.hemiI;
    this.gu.cG.value.set(t.grass); this.gu.cP.value.set(t.pave); this.gu.cR.value.set(t.road); this.gu.cS.value.set(t.sand); this.gu.cL.value.set(t.line);
    U.uLit.value = t.lit; U.uWin.value = t.win; U.uSign.value = t.sign; U.uSnow.value = t.snow;
    const p = new THREE.PMREMGenerator(this.r), es = new THREE.Scene(), d = new THREE.Mesh(this.dome.geometry, this.dome.material);
    d.scale.setScalar(50); d.frustumCulled = false; es.add(d);
    this.env?.dispose(); this.env = p.fromScene(es, 0.02, 0.1, 100); s.environment = this.env.texture; p.dispose();
  }

  frame(dt, hero, H) {
    U.uTime.value += dt; this.grade.uniforms.uT.value = U.uTime.value;
    const R = H * 5.5 + 34, sh = this.sun.shadow.camera;
    if (Math.abs(sh.right - R) > R * 0.02) { sh.left = sh.bottom = -R; sh.right = sh.top = R; sh.near = 1; sh.far = R * 5 + 400; sh.updateProjectionMatrix(); this.sun.shadow.normalBias = 0.02 + R * 0.0011; }
    const step = (R * 2) / 128; // snap so shadow edges don't crawl
    const fx = hero.x + (hero.x - this.cam.position.x) * 0.6, fz = hero.z + (hero.z - this.cam.position.z) * 0.6;
    this.sun.target.position.set(Math.round(fx / step) * step, 0, Math.round(fz / step) * step);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, R * 2.2 + 180);
    this.scene.fog.density = this.wu.fogD.value = this.fogBase / (1 + H * 0.013);
    this.flushStamps();
    this.comp.render(dt);
  }
}
