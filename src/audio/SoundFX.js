/**
 * Realistic procedural WebAudio engine using:
 * - Soft-clipping WaveShaper saturation (punchy acoustic snap, zero harsh beepiness)
 * - Outdoor slapback Convolver reverb (makes shots & explosions breathe in open hills)
 * - Layered white + pink + brown noise buffers
 * - Metallic modal clanks for helicopter hull impacts, wood/stone prop shatters,
 *   shield crackles, dry footsteps, mechanical reloads, and rocket propellant roar.
 */
export class SoundFX {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.reverbNode = null;
    this.reverbSend = null;
    this.driveCurve = null;
    this.whiteBuf = null;
    this.pinkBuf = null;
    this.brownBuf = null;
    this.volume = 0.85;
    this.muted = false;
    this._lastShotTime = 0;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      // Subtle master compressor so 20v20 firefights stay punchy without clipping
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;

      this.masterGain.connect(comp).connect(this.ctx.destination);

      // Outdoor open-valley convolution tail
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this._makeOutdoorImpulse(this.ctx, 0.95);
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.24;
      this.reverbSend.connect(this.reverbNode).connect(this.masterGain);

      this.driveCurve = this._makeSaturationCurve(18);
      this._buildNoiseBuffers(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _makeSaturationCurve(amount) {
    const n = 256;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(x * amount * 0.18);
    }
    return curve;
  }

  _makeOutdoorImpulse(ctx, seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, 3.2) * (i < 900 ? 0.35 : 1.0);
        const w = (Math.random() * 2 - 1) * env;
        lp = lp * 0.72 + w * 0.28;
        data[i] = lp;
      }
    }
    return buf;
  }

  _buildNoiseBuffers(ctx) {
    const len = ctx.sampleRate * 1.5;
    this.whiteBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    this.pinkBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    this.brownBuf = ctx.createBuffer(1, len, ctx.sampleRate);

    const w = this.whiteBuf.getChannelData(0);
    const p = this.pinkBuf.getChannelData(0);
    const b = this.brownBuf.getChannelData(0);

    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let lastBrown = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      w[i] = white;

      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      p[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;

      lastBrown = (lastBrown + 0.04 * white) / 1.04;
      b[i] = Math.max(-1, Math.min(1, lastBrown * 3.5));
    }
  }

  _burst(ctx, buffer, {
    start = ctx.currentTime,
    dur = 0.12,
    gain = 0.3,
    filterType = 'bandpass',
    f0 = 1200,
    f1 = null,
    q = 1.0,
    distort = false,
    reverb = 0.0,
  }) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const offset = Math.random() * 0.4;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f0, start);
    if (f1 !== null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(25, f1), start + dur);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + Math.min(0.004, dur * 0.1));
    g.gain.exponentialRampToValueAtTime(0.0005, start + dur);

    let chain = src.connect(filter);
    if (distort) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.driveCurve;
      chain = chain.connect(shaper);
    }
    chain.connect(g);
    g.connect(this.masterGain);
    if (reverb > 0 && this.reverbSend) {
      const r = ctx.createGain();
      r.gain.value = reverb;
      g.connect(r).connect(this.reverbSend);
    }

    src.start(start, offset, dur + 0.02);
  }

  _punch(ctx, { start = ctx.currentTime, dur = 0.12, f0 = 180, f1 = 42, gain = 0.35, type = 'sine', distort = false }) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(18, f1), start + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, start);
    g.gain.exponentialRampToValueAtTime(0.0006, start + dur);

    let chain = osc;
    if (distort) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.driveCurve;
      chain = osc.connect(shaper);
    }
    chain.connect(g).connect(this.masterGain);
    osc.start(start);
    osc.stop(start + dur + 0.01);
  }

  playShot(weaponId = 'rifle', volume = 0.35) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Prevent audio node overload during intense 20v20 + 6000 RPM minigun battles!
    if (now - this._lastShotTime < 0.032) return;
    this._lastShotTime = now;
    const v = Math.min(0.85, volume);

    if (weaponId === 'sniper') {
      // Heavy .50-cal style supersonic crack + massive low punch + canyon tail + bolt cycle
      this._punch(ctx, { start: now, dur: 0.24, f0: 155, f1: 30, gain: v * 1.1, distort: true });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.07, gain: v * 1.2, filterType: 'highpass', f0: 1600, f1: 600, distort: true, reverb: 0.85 });
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.42, gain: v * 0.95, filterType: 'lowpass', f0: 2600, f1: 220, reverb: 0.9 });
      // Crisp bolt action clack after shot
      this._burst(ctx, this.whiteBuf, { start: now + 0.36, dur: 0.035, gain: v * 0.28, filterType: 'bandpass', f0: 3600, q: 3.0 });
      this._burst(ctx, this.whiteBuf, { start: now + 0.48, dur: 0.04, gain: v * 0.32, filterType: 'bandpass', f0: 2900, q: 2.5 });
      return;
    }

    if (weaponId === 'shotgun') {
      // Deep concussive boom + gritty wide crack + two-stroke pump rack
      this._punch(ctx, { start: now, dur: 0.22, f0: 135, f1: 28, gain: v * 1.25, distort: true });
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.28, gain: v * 1.15, filterType: 'lowpass', f0: 2200, f1: 260, distort: true, reverb: 0.7 });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.06, gain: v * 0.85, filterType: 'bandpass', f0: 2800, f1: 900, q: 0.9 });
      // Pump chk-chk
      this._burst(ctx, this.whiteBuf, { start: now + 0.24, dur: 0.045, gain: v * 0.26, filterType: 'bandpass', f0: 2400, f1: 1600, q: 2.2 });
      this._burst(ctx, this.whiteBuf, { start: now + 0.34, dur: 0.045, gain: v * 0.3, filterType: 'bandpass', f0: 3100, f1: 1900, q: 2.2 });
      return;
    }

    if (weaponId === 'smg') {
      // Tight crisp submachine crack + mechanical bolt tick
      this._punch(ctx, { start: now, dur: 0.055, f0: 220, f1: 68, gain: v * 0.65, distort: true });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.075, gain: v * 0.78, filterType: 'bandpass', f0: 2200, f1: 720, q: 0.9, distort: true, reverb: 0.3 });
      this._burst(ctx, this.whiteBuf, { start: now + 0.015, dur: 0.025, gain: v * 0.24, filterType: 'highpass', f0: 4200 });
      return;
    }

    if (weaponId === 'minigun') {
      // Heavy rotary autocannon BRRRT thump + crisp gunship bark
      this._punch(ctx, { start: now, dur: 0.06, f0: 150, f1: 48, gain: v * 0.85, type: 'sawtooth', distort: true });
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.08, gain: v * 0.82, filterType: 'bandpass', f0: 1500, f1: 420, q: 0.9, distort: true, reverb: 0.4 });
      return;
    }

    if (weaponId === 'grenade_launcher') {
      // Authentic M79 hollow metallic "THOOMP"
      this._punch(ctx, { start: now, dur: 0.19, f0: 165, f1: 46, gain: v * 1.15 });
      this._burst(ctx, this.brownBuf, { start: now, dur: 0.18, gain: v * 0.95, filterType: 'bandpass', f0: 440, f1: 180, q: 2.4, reverb: 0.45 });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.035, gain: v * 0.32, filterType: 'bandpass', f0: 2600, q: 3.5 });
      return;
    }

    if (weaponId === 'rocket') {
      // Pressurized missile motor ignition + trailing whoosh
      this._punch(ctx, { start: now, dur: 0.18, f0: 120, f1: 40, gain: v * 0.85 });
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.55, gain: v * 1.05, filterType: 'bandpass', f0: 1800, f1: 380, q: 0.75, distort: true, reverb: 0.6 });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.42, gain: v * 0.6, filterType: 'highpass', f0: 1600, f1: 700 });
      return;
    }

    // Default Rifle: crisp assault carbine snap + chest punch + metallic cycle
    this._punch(ctx, { start: now, dur: 0.095, f0: 185, f1: 48, gain: v * 0.9, distort: true });
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.11, gain: v * 0.92, filterType: 'bandpass', f0: 2100, f1: 520, q: 0.85, distort: true, reverb: 0.48 });
    this._burst(ctx, this.pinkBuf, { start: now, dur: 0.18, gain: v * 0.55, filterType: 'lowpass', f0: 1200, f1: 240, reverb: 0.55 });
  }

  playExplosion(volume = 0.52) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = Math.min(0.9, volume);

    // 1. Sub-bass pressure shockwave
    this._punch(ctx, { start: now, dur: 0.62, f0: 105, f1: 20, gain: v * 1.35, distort: true });
    // 2. Initial sharp blast transient
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.14, gain: v * 1.05, filterType: 'bandpass', f0: 1900, f1: 280, distort: true, reverb: 0.9 });
    // 3. Rolling brown-noise thunder & debris
    this._burst(ctx, this.brownBuf, { start: now + 0.02, dur: 0.95, gain: v * 1.15, filterType: 'lowpass', f0: 640, f1: 65, reverb: 0.95 });
    this._burst(ctx, this.pinkBuf, { start: now + 0.06, dur: 0.55, gain: v * 0.5, filterType: 'bandpass', f0: 1100, f1: 240, q: 0.7 });
  }

  /**
   * Unmistakable metallic hull clang / armor ricochet when the helicopter (or armored vehicle) takes damage!
   */
  playMetalClank(volume = 0.42) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = Math.min(0.75, volume);
    const pitchJitter = 0.9 + Math.random() * 0.22;

    // Sharp steel impact transient
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.045, gain: v * 0.9, filterType: 'bandpass', f0: 3200 * pitchJitter, f1: 1100, q: 2.0, distort: true });

    // Inharmonic metallic modal partials (authentic hollow aircraft aluminum/steel CLANG!)
    const partials = [
      { f: 465 * pitchJitter, d: 0.28, g: 0.34 },
      { f: 1120 * pitchJitter, d: 0.22, g: 0.28 },
      { f: 1840 * pitchJitter, d: 0.16, g: 0.22 },
      { f: 2890 * pitchJitter, d: 0.11, g: 0.16 },
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(p.f, now);
      osc.frequency.exponentialRampToValueAtTime(p.f * 0.96, now + p.d);
      const g = ctx.createGain();
      g.gain.setValueAtTime(v * p.g, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + p.d);
      osc.connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + p.d + 0.01);
    }
  }

  playPropBreak(kind = 'wood', volume = 0.35) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (kind === 'rock' || kind === 'wall') {
      this._punch(ctx, { start: now, dur: 0.22, f0: 95, f1: 28, gain: volume * 1.1 });
      this._burst(ctx, this.brownBuf, { start: now, dur: 0.45, gain: volume * 1.0, filterType: 'lowpass', f0: 720, f1: 120, reverb: 0.5 });
      this._burst(ctx, this.whiteBuf, { start: now + 0.05, dur: 0.22, gain: volume * 0.45, filterType: 'bandpass', f0: 1400, f1: 420 });
    } else {
      // Wood crate / tree splinter crunch
      this._punch(ctx, { start: now, dur: 0.12, f0: 160, f1: 52, gain: volume * 0.75 });
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.24, gain: volume * 0.9, filterType: 'bandpass', f0: 1350, f1: 360, q: 1.1, distort: true });
      this._burst(ctx, this.whiteBuf, { start: now + 0.04, dur: 0.14, gain: volume * 0.5, filterType: 'bandpass', f0: 2600, f1: 800 });
    }
  }

  playShieldHit(broken = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (broken) {
      // Crisp energy/glass shield shatter!
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.26, gain: 0.36, filterType: 'highpass', f0: 2600, f1: 900, reverb: 0.4 });
      this._punch(ctx, { start: now, dur: 0.2, f0: 980, f1: 190, gain: 0.22, type: 'sawtooth' });
    } else {
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.06, gain: 0.2, filterType: 'bandpass', f0: 3600, q: 3.0 });
      this._punch(ctx, { start: now, dur: 0.08, f0: 1100, f1: 620, gain: 0.12, type: 'sine' });
    }
  }

  playLootPickup() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.04, gain: 0.14, filterType: 'bandpass', f0: 2800, q: 2.5 });
    this._punch(ctx, { start: now, dur: 0.1, f0: 540, f1: 810, gain: 0.15, type: 'triangle' });
    this._punch(ctx, { start: now + 0.07, dur: 0.14, f0: 810, f1: 1080, gain: 0.14, type: 'triangle' });
  }

  playGrenadeThrow() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._burst(ctx, this.pinkBuf, { start: now, dur: 0.14, gain: 0.22, filterType: 'bandpass', f0: 550, f1: 1700, q: 1.5 });
  }

  playGrenadeBounce(volume = 0.18) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.045, gain: volume, filterType: 'bandpass', f0: 1900, f1: 750, q: 2.5 });
    this._punch(ctx, { start: now, dur: 0.05, f0: 420, f1: 180, gain: volume * 0.55, type: 'triangle' });
  }

  playReload() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Mag release click -> mag seat thud -> slide rack!
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.04, gain: 0.2, filterType: 'bandpass', f0: 2600, q: 3.0 });
    this._burst(ctx, this.pinkBuf, { start: now + 0.35, dur: 0.06, gain: 0.24, filterType: 'bandpass', f0: 950, q: 1.8 });
    this._burst(ctx, this.whiteBuf, { start: now + 0.65, dur: 0.055, gain: 0.24, filterType: 'bandpass', f0: 3400, f1: 1900, q: 2.6 });
  }

  playHit(isKill = false, isShield = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Dry tactical hit tick (no cheap arcade beep)
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.03, gain: 0.24, filterType: 'bandpass', f0: isShield ? 4200 : 2800, q: 2.2 });
    this._punch(ctx, { start: now, dur: 0.04, f0: isShield ? 1600 : 900, f1: isShield ? 1200 : 520, gain: 0.14, type: 'triangle' });
    if (isKill) {
      this._punch(ctx, { start: now + 0.045, dur: 0.11, f0: 740, f1: 1110, gain: 0.18, type: 'triangle' });
      this._burst(ctx, this.whiteBuf, { start: now + 0.045, dur: 0.04, gain: 0.16, filterType: 'highpass', f0: 3200 });
    }
  }

  playHop(pitchMul = 1.0, isBigJump = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (isBigJump) {
      // Natural boot push-off + cloth whoosh (zero synth beep!)
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.11, gain: 0.15, filterType: 'bandpass', f0: 420 * pitchMul, f1: 980 * pitchMul, q: 1.0 });
      this._punch(ctx, { start: now, dur: 0.065, f0: 115 * pitchMul, f1: 58 * pitchMul, gain: 0.11 });
    } else {
      // Soft natural grass/earth footstep crunch
      this._burst(ctx, this.brownBuf, { start: now, dur: 0.055, gain: 0.13, filterType: 'lowpass', f0: 620 * pitchMul, f1: 220 });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.032, gain: 0.045, filterType: 'bandpass', f0: 1500, q: 1.2 });
    }
  }

  playVehicleToggle(high = true) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.035, gain: 0.18, filterType: 'bandpass', f0: 2400, q: 3.0 });
    this._punch(ctx, { start: now, dur: 0.08, f0: high ? 480 : 620, f1: high ? 760 : 380, gain: 0.13, type: 'triangle' });
  }

  playChime(high = true) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = high ? [523, 659, 784] : [392, 311];
    notes.forEach((freq, idx) => {
      this._punch(ctx, { start: now + idx * 0.08, dur: 0.22, f0: freq, f1: freq, gain: 0.14, type: 'triangle' });
    });
  }
}
