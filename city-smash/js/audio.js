// All sound is synthesized: no audio files.
let ac, out, mus, noise, on = true, next = 0, beat = 0, mood = 0, hot = 0, breath;
const last = {};
export const audio = {
  start() {
    if (ac) { ac.resume(); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    const lim = ac.createDynamicsCompressor(); lim.threshold.value = -14; lim.ratio.value = 6; lim.connect(ac.destination);
    out = ac.createGain(); out.gain.value = on ? 0.8 : 0; out.connect(lim);
    mus = ac.createGain(); mus.gain.value = 0.34; mus.connect(out);
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    next = ac.currentTime + 0.1;
  },
  mute(m) { on = !m; if (out) out.gain.value = on ? 0.8 : 0; },
  mood(i, h) { mood = i; hot = h; },
  tone(f, f2, t, g, type = 'sine', at = 0, dst = out) {
    if (!ac) return; const T = ac.currentTime + at, o = ac.createOscillator(), v = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, T); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), T + t);
    v.gain.setValueAtTime(g, T); v.gain.exponentialRampToValueAtTime(0.0008, T + t); o.connect(v).connect(dst); o.start(T); o.stop(T + t + 0.02);
  },
  hiss(f, f2, t, g, type = 'lowpass', at = 0, dst = out, Q = 0.8) {
    if (!ac) return; const T = ac.currentTime + at, s = ac.createBufferSource(), b = ac.createBiquadFilter(), v = ac.createGain(); s.buffer = noise; b.type = type; b.Q.value = Q; b.frequency.setValueAtTime(f, T); b.frequency.exponentialRampToValueAtTime(Math.max(30, f2), T + t);
    v.gain.setValueAtTime(g, T); v.gain.exponentialRampToValueAtTime(0.0008, T + t); s.connect(b).connect(v).connect(dst); s.start(T, Math.random()); s.stop(T + t + 0.02);
  },
  gate(k, ms) { const n = performance.now(); if (n - (last[k] || 0) < ms) return false; last[k] = n; return !!ac; },
  hit(big, combo) { if (!this.gate('hit', 55)) return; this.tone(190 - big * 100, 42, 0.16 + big * 0.12, 0.7, 'triangle'); this.hiss(2400 - big * 1300, 180, 0.13 + big * 0.1, 0.45); this.tone(420 * 2 ** (Math.min(combo, 36) / 24), 640 * 2 ** (Math.min(combo, 36) / 24), 0.07, 0.07, 'square'); },
  fall(big) { if (!this.gate('fall', 90)) return; this.hiss(900 - big * 500, 70, 0.5 + big * 1.5, 0.55 + big * 0.35); this.tone(80, 28, 0.5 + big, 0.6); for (let i = 0; i < 4; i++) this.hiss(3000, 500, 0.05, 0.16, 'bandpass', 0.08 + Math.random() * 0.5); },
  step(big) { if (!this.gate('step', 120)) return; this.tone(88 - big * 45, 30, 0.12 + big * 0.2, 0.16 + big * 0.5); if (big > 0.3) this.hiss(300, 60, 0.2, 0.2 * big); },
  coin(n = 0) { if (!this.gate('coin', 45)) return; const f = 980 * 2 ** ((n % 8) / 12); this.tone(f, f, 0.06, 0.07, 'square'); this.tone(f * 1.5, f * 1.5, 0.16, 0.07, 'square', 0.05); },
  buy() { [0, 4, 7, 12].forEach((n, i) => this.tone(520 * 2 ** (n / 12), 520 * 2 ** (n / 12), 0.14, 0.12, 'triangle', i * 0.05)); },
  no() { this.tone(170, 120, 0.15, 0.16, 'square'); },
  roar(big = 0.5) { if (!ac) return; const k = 1.5 - big * 0.8; for (const d of [1, 1.013, 0.5]) { this.tone(240 * k * d, 62 * k * d, 1.25, 0.24, 'sawtooth'); } this.hiss(1500 * k, 240 * k, 1.2, 0.5, 'bandpass', 0, out, 2.5); },
  boom() { this.tone(120, 24, 1.1, 1, 'sine'); this.hiss(1800, 50, 1.3, 0.9); },
  jump() { this.hiss(300, 1600, 0.25, 0.25, 'bandpass'); },
  zap() { if (this.gate('zap', 90)) this.tone(900, 200, 0.12, 0.12, 'sawtooth'); },
  hurt() { this.tone(300, 70, 0.3, 0.35, 'sawtooth'); this.hiss(1200, 200, 0.2, 0.4); },
  up() { [0, 5, 9, 12, 17].forEach((n, i) => { this.tone(392 * 2 ** (n / 12), 392 * 2 ** (n / 12), 0.35, 0.16, 'sawtooth', i * 0.07); }); },
  beam(v) {
    if (!ac) return;
    if (!breath) { const s = ac.createBufferSource(), o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain(), g2 = ac.createGain(); s.buffer = noise; s.loop = true; o.type = 'sawtooth'; o.frequency.value = 74; f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.7; g2.gain.value = 0.35; s.connect(f); o.connect(g2).connect(f); f.connect(g).connect(out); g.gain.value = 0; s.start(); o.start(); breath = { g, f, o }; }
    breath.g.gain.setTargetAtTime(v * 0.9, ac.currentTime, 0.05); breath.f.frequency.setTargetAtTime(600 + v * 1100, ac.currentTime, 0.2);
  },
  // Taiko-and-brass loop that thickens as the fight heats up
  tick() {
    if (!ac || !on) { if (ac) next = Math.max(next, ac.currentTime); return; }
    if (next < ac.currentTime - 0.5) next = ac.currentTime;
    const sp = 60 / (112 + hot * 22) / 4;
    while (next < ac.currentTime + 0.15) {
      const s = beat % 16, bar = Math.floor(beat / 16) % 4, at = Math.max(0, next - ac.currentTime), root = [55, 49, 58.27, 41.2][mood % 4] * [1, 1, 1.189, 0.891][bar];
      if ([0, 3, 6, 10].includes(s) || (hot > 0.4 && s === 13)) { this.tone(130, 44, 0.22, 0.9, 'sine', at, mus); this.hiss(700, 120, 0.09, 0.35, 'lowpass', at, mus); }
      if (s === 4 || s === 12) this.hiss(2600, 1200, 0.13, 0.32, 'bandpass', at, mus);
      if (s % 2 === 0 || hot > 0.5) this.hiss(8000, 7000, 0.035, 0.11, 'highpass', at, mus);
      if ([0, 2, 3, 6, 8, 10, 11, 14].includes(s)) this.tone(root * (s === 14 ? 1.5 : 1), root * (s === 14 ? 1.5 : 1) * 0.99, 0.2, 0.42, 'sawtooth', at, mus);
      const mel = [[12, , , 15, , , 19, , 17, , 15, , 12, , 10], [12, , , 15, , , 22, , 19, , , , 17], [15, , , 19, , , 24, , 22, , 19, , 17, , 15], [10, , , 12, , , 15, , 12]][bar][s];
      if (mel !== undefined && (hot > 0.15 || Math.floor(beat / 64) % 2)) { const f = root * 4 * 2 ** ((mel - 12) / 12); this.tone(f, f, 0.24, 0.13, 'square', at, mus); this.tone(f * 1.005, f, 0.24, 0.1, 'sawtooth', at, mus); }
      beat++; next += sp;
    }
  },
};
