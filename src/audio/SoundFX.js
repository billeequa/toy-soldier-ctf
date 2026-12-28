import { Ambience } from './Ambience.js';

/**
 * Crash-proof realistic procedural WebAudio synthesizer:
 * - Reuses a SINGLE shared WaveShaperNode (prevents WebAudio node leaks/freezes!)
 * - Strict voice rate limiting so 20v20 + SAM + Minigun never overloads audio thread
 * - Outdoor slapback Convolver reverb + white/pink/brown noise buffers
 * - Metallic hull clanks, FPV drone buzz, gun cracks, missile roar, explosions, shield & loot SFX
 */
export class SoundFX {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.driveBus = null;
    this.reverbNode = null;
    this.reverbSend = null;
    this.whiteBuf = null;
    this.pinkBuf = null;
    this.brownBuf = null;
    this.volume = 0.75;
    this.output = null;
    this._resume = null;
    this.muted = false;
    this.ambience = new Ambience(this);
    this.listener = null;
    this._lastExplosionTime = -Infinity;
    this._lastShotTime = -Infinity;
    this._lastRemoteShotTime = -Infinity;
    this._lastImpactTime = -Infinity;
    this._lastClankTime = 0;
    this._lastDroneBuzzTime = 0;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.output) this.output.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.025);
  }

  get activeContext() {
    return this.ctx?.state === 'running' && !this.muted && this.volume > 0 ? this.ctx : null;
  }

  async unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -13;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;
      this.output = this.ctx.createGain();
      this.output.gain.value = this.muted ? 0 : 1;
      this.masterGain.connect(this.output);
      this.output.connect(comp).connect(this.ctx.destination);

      // Single shared WaveShaper saturation bus (zero per-shot WaveShaper allocation!)
      const shaper = this.ctx.createWaveShaper();
      shaper.curve = this._makeSaturationCurve(9);
      shaper.connect(this.masterGain);
      this.driveBus = shaper;

      // Outdoor open-valley convolution tail
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this._makeOutdoorImpulse(this.ctx, 0.85);
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.14;
      this.reverbSend.connect(this.reverbNode).connect(this.masterGain);

      this._buildNoiseBuffers(this.ctx);
    }
    if (this.ctx.state !== 'running') {
      this._resume ??= this.ctx.resume().catch(() => {}).finally(() => { this._resume = null; });
      await this._resume;
    }
    if (this.ctx.state !== 'running') return null;
    this.ambience.select(this.ambience.style);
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
        const env = Math.pow(1 - t, 3.2) * (i < 800 ? 0.35 : 1.0);
        const w = (Math.random() * 2 - 1) * env;
        lp = lp * 0.72 + w * 0.28;
        data[i] = lp;
      }
    }
    return buf;
  }

  _buildNoiseBuffers(ctx) {
    const len = ctx.sampleRate * 1.2;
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
    pan = null,
  }) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const offset = Math.random() * 0.3;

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

    src.connect(filter).connect(g);
    const output = distort && this.driveBus ? this.driveBus : this.masterGain;
    if (pan !== null && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      g.connect(panner).connect(output);
    } else {
      g.connect(output);
    }
    if (reverb > 0 && this.reverbSend) {
      const r = ctx.createGain();
      r.gain.value = reverb;
      g.connect(r).connect(this.reverbSend);
    }

    src.start(start, offset, dur + 0.02);
  }

  _punch(ctx, { start = ctx.currentTime, dur = 0.12, f0 = 180, f1 = 42, gain = 0.35, type = 'sine', distort = false, pan = null }) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(18, f1), start + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, start);
    g.gain.exponentialRampToValueAtTime(0.0006, start + dur);

    osc.connect(g);
    const output = distort && this.driveBus ? this.driveBus : this.masterGain;
    if (pan !== null && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      g.connect(panner).connect(output);
    } else {
      g.connect(output);
    }
    osc.start(start);
    osc.stop(start + dur + 0.01);
  }

  _spatial(point, range, emit) {
    if (!this.activeContext || !this.listener) return;
    const { position, matrixWorld } = this.listener;
    const x = point.x - position.x, y = point.y - position.y, z = point.z - position.z;
    const distance = Math.hypot(x, y, z);
    if (distance >= range) return;
    const basis = matrixWorld.elements;
    const side = (basis[0] * x + basis[1] * y + basis[2] * z) / Math.max(2, distance);
    const falloff = (1 - (distance / range) ** 2) / (1 + (distance / (range * .33)) ** 2);
    emit(falloff, Math.max(-.88, Math.min(.88, side)), distance);
  }

  playWorldShot(weapon, volume, point, range) {
    this._spatial(point, range, (falloff, pan, distance) => this.playShot(weapon, volume * falloff, pan, distance));
  }

  playWorldExplosion(point, volume, range) {
    this._spatial(point, range, (falloff, pan, distance) => this.playExplosion(volume * falloff, pan, distance));
  }

  playWorldImpact(surface, point, volume, range = 52) {
    this._spatial(point, range, (falloff, pan) => this.playSurfaceImpact(surface, volume * falloff, pan));
  }

  playWorldDrone(point, volume) {
    this._spatial(point, 48, (falloff, pan) => this.playDroneBuzz(volume * falloff, pan));
  }

  playWorldBreak(kind, point, volume) {
    this._spatial(point, 85, (falloff, pan) => this.playPropBreak(kind, volume * falloff, pan));
  }

  playAmbientCall(frequency, start, pan) {
    const ctx = this.activeContext;
    if (ctx) this._punch(ctx, { start, dur: .12, f0: frequency, f1: frequency * .81, gain: .018, pan });
  }

  playShot(weaponId = 'rifle', volume = 0.35, pan = null, distance = 0) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    const clock = pan === null ? '_lastShotTime' : '_lastRemoteShotTime';
    if (now - this[clock] < 0.042) return;
    this[clock] = now;
    if (pan !== null) {
      const heavy = weaponId === 'tank_cannon' || weaponId === 'rocket' || weaponId === 'grenade_launcher';
      const clarity = 1 / (1 + distance * .018);
      this._burst(ctx, this.pinkBuf, { dur: heavy ? .20 : .115, gain: volume * 1.25,
        f0: (heavy ? 1150 : 2800) * clarity, f1: heavy ? 205 : 460, pan, reverb: .29 });
      if (heavy) this._punch(ctx, { dur: .23, f0: 92, f1: 33, gain: volume * .61, pan });
      return;
    }
    const v = Math.min(0.85, volume);

    if (weaponId === 'sniper') {
      this._punch(ctx, { start: now, dur: 0.24, f0: 155, f1: 30, gain: v * 1.1, distort: true });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.07, gain: v * 1.15, filterType: 'highpass', f0: 1600, f1: 600, distort: true, reverb: 0.8 });
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.4, gain: v * 0.9, filterType: 'lowpass', f0: 2500, f1: 220, reverb: 0.85 });
      this._burst(ctx, this.whiteBuf, { start: now + 0.36, dur: 0.035, gain: v * 0.26, filterType: 'bandpass', f0: 3600, q: 3.0 });
      return;
    }

    if (weaponId === 'shotgun') {
      this._punch(ctx, { start: now, dur: 0.22, f0: 135, f1: 28, gain: v * 1.2, distort: true });
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.26, gain: v * 1.1, filterType: 'lowpass', f0: 2100, f1: 260, distort: true, reverb: 0.65 });
      this._burst(ctx, this.whiteBuf, { start: now + 0.24, dur: 0.045, gain: v * 0.24, filterType: 'bandpass', f0: 2500, f1: 1600, q: 2.2 });
      return;
    }

    if (weaponId === 'smg') {
      this._punch(ctx, { start: now, dur: 0.055, f0: 220, f1: 68, gain: v * 0.62, distort: true });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.07, gain: v * 0.74, filterType: 'bandpass', f0: 2200, f1: 720, q: 0.9, distort: true, reverb: 0.25 });
      return;
    }

    if (weaponId === 'minigun') {
      // Crisp 1000 RPM rotary autocannon pulse
      this._punch(ctx, { start: now, dur: 0.055, f0: 155, f1: 48, gain: v * 0.78, type: 'sawtooth', distort: true });
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.068, gain: v * 0.76, filterType: 'bandpass', f0: 1500, f1: 420, q: 0.9, distort: true, reverb: 0.3 });
      return;
    }

    if (weaponId === 'grenade_launcher') {
      this._punch(ctx, { start: now, dur: 0.19, f0: 165, f1: 46, gain: v * 1.1 });
      this._burst(ctx, this.brownBuf, { start: now, dur: 0.18, gain: v * 0.9, filterType: 'bandpass', f0: 440, f1: 180, q: 2.4, reverb: 0.4 });
      return;
    }

    if (weaponId === 'tank_cannon' || weaponId === 'anti_tank_rifle') {
      const cannon = weaponId === 'tank_cannon';
      this._punch(ctx, { dur: cannon ? 0.34 : 0.16, f0: cannon ? 92 : 142, f1: 28, gain: v * 0.91, distort: true });
      this._burst(ctx, this.pinkBuf, { dur: cannon ? 0.24 : 0.12, gain: v * 0.88,
        f0: cannon ? 960 : 2150, f1: 340, distort: true, reverb: 0.47 });
      return;
    }

    if (weaponId === 'bazooka') weaponId = 'rocket';
    if (weaponId === 'rocket') {
      this._punch(ctx, { start: now, dur: 0.18, f0: 120, f1: 40, gain: v * 0.85 });
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.5, gain: v * 1.0, filterType: 'bandpass', f0: 1800, f1: 380, q: 0.75, distort: true, reverb: 0.55 });
      return;
    }

    this._punch(ctx, { start: now, dur: 0.095, f0: 170, f1: 50, gain: v * 0.72, distort: true });
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.042, gain: v * 0.98, filterType: 'highpass', f0: 2450, f1: 1000, distort: true, reverb: 0.34 });
    this._burst(ctx, this.pinkBuf, { start: now + 0.013, dur: 0.135, gain: v * 0.58, f0: 1030, f1: 310, reverb: 0.42 });
    this._burst(ctx, this.whiteBuf, { start: now + 0.036, dur: 0.025, gain: v * 0.19, f0: 3700, f1: 2100, q: 2.6 });
  }

  playFootstep(surface, volume) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const profiles = {
      concrete: [1250, 500, 0.075], snow: [1850, 820, 0.13], sand: [880, 330, 0.11],
      water: [2240, 410, 0.14], dirt: [750, 280, 0.10],
    };
    const [high, low, dur] = profiles[surface] ?? profiles.dirt;
    this._burst(ctx, this.pinkBuf, { dur, gain: volume * 0.31, f0: high, f1: low, q: 0.82 });
  }

  playSurfaceImpact(surface, volume, pan = null) {
    if (surface === 'metal') {
      this.playMetalClank(volume, pan);
      return;
    }
    const ctx = this.activeContext;
    if (!ctx || ctx.currentTime - this._lastImpactTime < 0.085) return;
    this._lastImpactTime = ctx.currentTime;
    const profiles = {
      concrete: [2280, 750, 0.07], wood: [1460, 510, 0.085], water: [2650, 610, 0.10],
      snow: [1600, 680, 0.09], sand: [940, 300, 0.08], dirt: [680, 225, 0.065],
    };
    const [high, low, dur] = profiles[surface] ?? profiles.dirt;
    this._burst(ctx, this.pinkBuf, { dur, gain: volume * 0.72, f0: high, f1: low, pan });
  }

  playExplosion(volume = 0.52, pan = null, distance = 0) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastExplosionTime < .055) return;
    this._lastExplosionTime = now;
    const v = Math.min(0.88, volume);
    this._punch(ctx, { start: now, dur: 0.58, f0: 105, f1: 22, gain: v * 1.05, distort: true, pan });
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.14, gain: v * 0.98, filterType: 'bandpass', f0: 1850 / (1 + .018 * distance), f1: 280, reverb: 0.57, pan });
    this._burst(ctx, this.brownBuf, { start: now + 0.02, dur: 0.88, gain: v * 1.08, filterType: 'lowpass', f0: 620, f1: 65, reverb: 0.62, pan });
  }

  playMetalClank(volume = 0.42, pan = null) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastClankTime < 0.07) return;
    this._lastClankTime = now;

    const v = Math.min(0.75, volume);
    const pitchJitter = 0.9 + Math.random() * 0.22;
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.04, gain: v * 0.85, filterType: 'bandpass', f0: 3200 * pitchJitter, f1: 1100, q: 2.0, distort: true, pan });
    const partials = [
      { f: 465 * pitchJitter, d: 0.24, g: 0.34 },
      { f: 1120 * pitchJitter, d: 0.19, g: 0.26 },
      { f: 1840 * pitchJitter, d: 0.14, g: 0.2 },
    ];
    for (const p of partials) {
      this._punch(ctx, { start: now, dur: p.d, f0: p.f, f1: p.f * 0.96, gain: v * p.g, type: 'triangle', pan });
    }
  }

  playDroneBuzz(volume = 0.12, pan = null) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastDroneBuzzTime < 0.11) return;
    this._lastDroneBuzzTime = now;
    const v = Math.min(0.22, volume);
    this._punch(ctx, { start: now, dur: 0.12, f0: 420 + Math.random() * 60, f1: 450 + Math.random() * 60, gain: v * 0.65, type: 'sawtooth', pan });
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.11, gain: v * 0.5, filterType: 'bandpass', f0: 1900, q: 3.5, pan });
  }

  playPropBreak(kind = 'wood', volume = 0.35, pan = null) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (kind === 'rock' || kind === 'wall') {
      this._punch(ctx, { start: now, dur: 0.22, f0: 95, f1: 28, gain: volume * 1.05, pan });
      this._burst(ctx, this.brownBuf, { start: now, dur: 0.42, gain: volume * 0.95, filterType: 'lowpass', f0: 700, f1: 120, reverb: 0.45, pan });
    } else {
      this._punch(ctx, { start: now, dur: 0.12, f0: 160, f1: 52, gain: volume * 0.72, pan });
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.22, gain: volume * 0.85, filterType: 'bandpass', f0: 1350, f1: 360, q: 1.1, distort: true, pan });
    }
  }

  playShieldHit(broken = false) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (broken) {
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.24, gain: 0.34, filterType: 'highpass', f0: 2600, f1: 900, reverb: 0.35 });
      this._punch(ctx, { start: now, dur: 0.18, f0: 960, f1: 190, gain: 0.2, type: 'sawtooth' });
    } else {
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.055, gain: 0.18, filterType: 'bandpass', f0: 3600, q: 3.0 });
    }
  }

  playLootPickup() {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    this._punch(ctx, { start: now, dur: 0.09, f0: 540, f1: 810, gain: 0.14, type: 'triangle' });
    this._punch(ctx, { start: now + 0.07, dur: 0.12, f0: 810, f1: 1080, gain: 0.13, type: 'triangle' });
  }

  playGrenadeThrow() {
    const ctx = this.activeContext;
    if (!ctx) return;
    this._burst(ctx, this.pinkBuf, { dur: 0.14, gain: 0.2, filterType: 'bandpass', f0: 550, f1: 1700, q: 1.5 });
  }

  playGrenadeBounce(volume = 0.16) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.045, gain: volume, filterType: 'bandpass', f0: 1900, f1: 750, q: 2.5 });
    this._punch(ctx, { start: now, dur: 0.05, f0: 420, f1: 180, gain: volume * 0.5, type: 'triangle' });
  }

  playReload() {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.04, gain: 0.18, filterType: 'bandpass', f0: 2600, q: 3.0 });
    this._burst(ctx, this.pinkBuf, { start: now + 0.35, dur: 0.06, gain: 0.22, filterType: 'bandpass', f0: 950, q: 1.8 });
    this._burst(ctx, this.whiteBuf, { start: now + 0.65, dur: 0.055, gain: 0.22, filterType: 'bandpass', f0: 3400, f1: 1900, q: 2.6 });
  }

  playHit(isKill = false, isShield = false) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.028, gain: 0.22, filterType: 'bandpass', f0: isShield ? 4200 : 2800, q: 2.2 });
    this._punch(ctx, { start: now, dur: 0.038, f0: isShield ? 1600 : 900, f1: isShield ? 1200 : 520, gain: 0.12, type: 'triangle' });
    if (isKill) {
      this._punch(ctx, { start: now + 0.045, dur: 0.11, f0: 740, f1: 1110, gain: 0.16, type: 'triangle' });
    }
  }

  playVehicleToggle(high = true) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    this._punch(ctx, { start: now, dur: 0.075, f0: high ? 520 : 620, f1: high ? 820 : 380, gain: 0.12, type: 'triangle' });
  }

  playChime(high = true) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = high ? [523, 659, 784] : [392, 311];
    notes.forEach((freq, idx) => {
      this._punch(ctx, { start: now + idx * 0.08, dur: 0.2, f0: freq, f1: freq, gain: 0.13, type: 'triangle' });
    });
  }
}
