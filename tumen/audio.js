/* Tümen — sound, synthesised with the Web Audio API (no audio files): a war horn at the start, the din of melee
   rising with the fighting on screen, arrow volleys, hooves at a charge, and a short call at the end.
   Browsers only allow sound after the first click or key press, so the context starts then. */
(function (root) {
  'use strict';
  const TM = root.TM;
  const Sfx = { on: true, vol: 0.6 };
  TM.Sfx = Sfx;
  let ctx = null, out = null, noise = null;
  function init() {
    if (ctx) return ctx;
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch (e) { return null; }
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4;
    out = ctx.createGain(); out.gain.value = Sfx.vol;
    out.connect(comp); comp.connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }
  function unlock() { const c = init(); if (c && c.state === 'suspended') c.resume(); }
  ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => root.addEventListener(ev, unlock, { capture: true, passive: true }));
  const ready = () => Sfx.on && ctx && ctx.state === 'running';
  Sfx.setVolume = (v) => { Sfx.vol = v; if (out) out.gain.value = v; };

  function env(t, a, peak, dur) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
    g.connect(out);
    return g;
  }
  function burst(t, dur, type, freq, q, peak, a) {
    const src = ctx.createBufferSource();
    src.buffer = noise; src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    src.connect(f); f.connect(env(t, a || 0.004, peak, dur));
    src.start(t, Math.random() * 1.5, dur + 0.1);
    return f;
  }
  function tone(t, freq, dur, type, peak, a) {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = freq;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq * 4;
    o.connect(f); f.connect(env(t, a || 0.02, peak, dur));
    o.start(t); o.stop(t + (a || 0.02) + dur + 0.05);
    return o;
  }
  // a long horn call
  Sfx.horn = function () {
    if (!ready()) return;
    const t = ctx.currentTime + 0.05;
    [[146.8, 0], [220, 0.02]].forEach(([fq, dt]) => {
      const o = tone(t + dt, fq, 1.7, 'sawtooth', 0.12, 0.35);
      o.frequency.setValueAtTime(fq * 0.94, t); o.frequency.linearRampToValueAtTime(fq, t + 0.3);
    });
  };
  // steel on steel: a handful of short metallic ticks and thuds, more as the fighting grows (0..1)
  Sfx.clash = function (k) {
    if (!ready() || k <= 0.01) return;
    const t = ctx.currentTime, n = Math.min(7, 1 + Math.round(k * 7));
    for (let i = 0; i < n; i++) {
      const at = t + Math.random() * 0.22;
      burst(at, 0.05 + Math.random() * 0.05, 'bandpass', 2400 + Math.random() * 3200, 9, 0.05 * Math.min(1, 0.4 + k), 0.002);
      if (Math.random() < 0.5) burst(at, 0.09, 'lowpass', 260, 1, 0.07 * Math.min(1, 0.4 + k));
    }
    if (k > 0.25 && Math.random() < 0.3) burst(t, 0.6, 'bandpass', 700, 0.8, 0.025 * k, 0.15); // the roar of the crowd
  };
  Sfx.volley = function (k) {
    if (!ready() || k <= 0) return;
    const t = ctx.currentTime;
    const f = burst(t, 0.55, 'bandpass', 3000, 2.2, 0.035 + 0.05 * Math.min(1, k), 0.12);
    f.frequency.setValueAtTime(4200, t); f.frequency.exponentialRampToValueAtTime(1200, t + 0.6);
  };
  Sfx.hooves = function (k) {
    if (!ready() || k <= 0) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 10; i++) burst(t + i * 0.09 + Math.random() * 0.04, 0.07, 'lowpass', 180, 1.2, 0.08 * Math.min(1, 0.4 + k));
  };
  Sfx.end = function (won) {
    if (!ready()) return;
    const t = ctx.currentTime + 0.05;
    const notes = won ? [196, 246.9, 293.7, 392] : [220, 196, 174.6, 146.8];
    notes.forEach((f, i) => tone(t + i * 0.28, f, 0.9, 'triangle', 0.1, 0.03));
  };
  Sfx.tick = function () {
    if (!ready()) return;
    tone(ctx.currentTime, 880, 0.05, 'triangle', 0.03, 0.003);
  };
})(typeof window !== 'undefined' ? window : this);
