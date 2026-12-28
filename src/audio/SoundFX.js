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
    this._lastTreadTime = 0;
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
      comp.threshold.value = -10;
      comp.knee.value = 10;
      comp.ratio.value = 5.5;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      this.output = this.ctx.createGain();
      this.output.gain.value = this.muted ? 0 : 1;
      this.masterGain.connect(this.output);
      this.output.connect(comp).connect(this.ctx.destination);

      // Single shared heavy WaveShaper saturation bus for punchy ballistic snap & booming cannons
      const shaper = this.ctx.createWaveShaper();
      shaper.curve = this._makeSaturationCurve(14);
      shaper.connect(this.masterGain);
      this.driveBus = shaper;

      // Wide valley / canyon slapback reverb for terrifying outdoor gunfire & artillery booms
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this._makeOutdoorImpulse(this.ctx, 1.15);
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.24;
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
    this._spatial(point, 95, (falloff, pan) => this.playPropBreak(kind, volume * falloff, pan));
  }

  playWorldTankTread(point, volume = 0.58) {
    this._spatial(point, 95, (falloff, pan) => this.playTankTread(volume * falloff, pan));
  }

  playTankTread(volume = 0.52, pan = null) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastTreadTime < 0.125) return;
    this._lastTreadTime = now;

    const v = Math.min(0.88, volume);
    const jitter = 0.86 + Math.random() * 0.28;
    // Heavy diesel engine / hull vibration throb
    this._punch(ctx, { start: now, dur: 0.16, f0: 66 * jitter, f1: 36, gain: v * 0.52, type: 'sawtooth', distort: true, pan });
    // Loud steel track-shoe clanking & sprocket grind
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.055, gain: v * 0.72, filterType: 'bandpass', f0: 2150 * jitter, f1: 680, q: 2.2, distort: true, reverb: 0.2, pan });
    this._burst(ctx, this.pinkBuf, { start: now + 0.012, dur: 0.085, gain: v * 0.55, filterType: 'bandpass', f0: 620 * jitter, f1: 240, q: 1.5, distort: true, pan });
    this._punch(ctx, { start: now, dur: 0.11, f0: 410 * jitter, f1: 330 * jitter, gain: v * 0.36, type: 'triangle', distort: true, pan });
    this._punch(ctx, { start: now + 0.01, dur: 0.085, f0: 1180 * jitter, f1: 960 * jitter, gain: v * 0.24, type: 'triangle', pan });
  }

  playAmbientCall(frequency, start, pan) {
    const ctx = this.activeContext;
    if (ctx) this._punch(ctx, { start, dur: .12, f0: frequency, f1: frequency * .81, gain: .018, pan });
  }

  playShot(weaponId = 'rifle', volume = 0.45, pan = null, distance = 0) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    const clock = pan === null ? '_lastShotTime' : '_lastRemoteShotTime';
    if (now - this[clock] < 0.036) return;
    this[clock] = now;
    if (pan !== null) {
      const heavy = weaponId === 'tank_cannon' || weaponId === 'rocket' || weaponId === 'grenade_launcher' || weaponId === 'bazooka' || weaponId === 'anti_tank_rifle';
      const clarity = 1 / (1 + distance * 0.013);
      const rv = Math.min(0.95, volume * 1.45);
      // Distant battlefield crack + heavy valley echo
      this._burst(ctx, this.whiteBuf, { start: now, dur: heavy ? 0.11 : 0.055, gain: rv * (heavy ? 1.15 : 0.92), filterType: 'bandpass', f0: (heavy ? 1350 : 2850) * clarity, f1: heavy ? 220 : 520, q: 0.9, distort: true, reverb: 0.48, pan });
      this._burst(ctx, this.pinkBuf, { start: now + 0.008, dur: heavy ? 0.36 : 0.16, gain: rv * (heavy ? 1.1 : 0.85), filterType: 'lowpass', f0: (heavy ? 1150 : 2200) * clarity, f1: heavy ? 135 : 320, reverb: 0.55, pan });
      this._punch(ctx, { start: now, dur: heavy ? 0.38 : 0.1, f0: heavy ? 102 : 165, f1: heavy ? 24 : 46, gain: rv * (heavy ? 0.95 : 0.52), distort: true, pan });
      return;
    }
    const v = Math.min(0.96, volume * 1.18);

    if (weaponId === 'sniper') {
      // Deafening .50-cal anti-materiel crack + thunderous valley echo + heavy bolt clank
      this._punch(ctx, { start: now, dur: 0.32, f0: 170, f1: 24, gain: v * 1.25, distort: true });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.095, gain: v * 1.35, filterType: 'highpass', f0: 1450, f1: 420, distort: true, reverb: 0.95 });
      this._burst(ctx, this.pinkBuf, { start: now + 0.01, dur: 0.52, gain: v * 1.15, filterType: 'lowpass', f0: 2700, f1: 180, distort: true, reverb: 1.0 });
      this._burst(ctx, this.brownBuf, { start: now + 0.02, dur: 0.48, gain: v * 0.85, filterType: 'lowpass', f0: 420, f1: 65, reverb: 0.85 });
      this._burst(ctx, this.whiteBuf, { start: now + 0.34, dur: 0.045, gain: v * 0.36, filterType: 'bandpass', f0: 3400, f1: 1800, q: 2.8, distort: true });
      return;
    }

    if (weaponId === 'shotgun') {
      // Brutal 12-gauge chest-slamming blast + booming tail + steel pump rack
      this._punch(ctx, { start: now, dur: 0.28, f0: 148, f1: 24, gain: v * 1.32, distort: true });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.08, gain: v * 1.25, filterType: 'bandpass', f0: 2100, f1: 520, q: 0.75, distort: true, reverb: 0.75 });
      this._burst(ctx, this.pinkBuf, { start: now + 0.008, dur: 0.34, gain: v * 1.22, filterType: 'lowpass', f0: 2300, f1: 210, distort: true, reverb: 0.8 });
      this._burst(ctx, this.whiteBuf, { start: now + 0.23, dur: 0.055, gain: v * 0.34, filterType: 'bandpass', f0: 2700, f1: 1500, q: 2.5, distort: true });
      return;
    }

    if (weaponId === 'smg') {
      // Snappy, vicious high-ROF submachine gun bark + metallic bolt clatter
      this._punch(ctx, { start: now, dur: 0.068, f0: 215, f1: 54, gain: v * 0.85, distort: true });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.05, gain: v * 1.05, filterType: 'highpass', f0: 1850, f1: 720, distort: true, reverb: 0.38 });
      this._burst(ctx, this.pinkBuf, { start: now + 0.008, dur: 0.11, gain: v * 0.72, filterType: 'bandpass', f0: 1350, f1: 340, q: 0.85, reverb: 0.42 });
      return;
    }

    if (weaponId === 'minigun') {
      // Terrifying rotary M134 BRRRT punch + heavy ballistic snap
      this._punch(ctx, { start: now, dur: 0.062, f0: 145, f1: 42, gain: v * 0.96, type: 'sawtooth', distort: true });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.045, gain: v * 0.95, filterType: 'bandpass', f0: 2400, f1: 620, q: 0.85, distort: true, reverb: 0.4 });
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.085, gain: v * 0.88, filterType: 'lowpass', f0: 1650, f1: 310, distort: true, reverb: 0.45 });
      return;
    }

    if (weaponId === 'grenade_launcher') {
      // Heavy hollow steel-tube THUMP + propellant roar
      this._punch(ctx, { start: now, dur: 0.24, f0: 155, f1: 36, gain: v * 1.25, distort: true });
      this._burst(ctx, this.brownBuf, { start: now, dur: 0.24, gain: v * 1.05, filterType: 'bandpass', f0: 460, f1: 140, q: 2.0, distort: true, reverb: 0.55 });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.045, gain: v * 0.55, filterType: 'bandpass', f0: 1800, f1: 750, q: 1.8 });
      return;
    }

    if (weaponId === 'tank_cannon' || weaponId === 'anti_tank_rifle') {
      const cannon = weaponId === 'tank_cannon';
      // Earth-shaking 75mm Sherman tank cannon roar + steel breech clank + canyon thunder!
      this._punch(ctx, { start: now, dur: cannon ? 0.54 : 0.24, f0: cannon ? 112 : 155, f1: 20, gain: v * (cannon ? 1.38 : 1.15), distort: true });
      this._burst(ctx, this.whiteBuf, { start: now, dur: cannon ? 0.14 : 0.075, gain: v * (cannon ? 1.35 : 1.2), filterType: 'bandpass', f0: cannon ? 1550 : 2500, f1: 280, q: 0.65, distort: true, reverb: 0.95 });
      this._burst(ctx, this.pinkBuf, { start: now + 0.01, dur: cannon ? 0.52 : 0.24, gain: v * (cannon ? 1.28 : 1.0), filterType: 'lowpass', f0: cannon ? 1200 : 2200, f1: 140, distort: true, reverb: 1.0 });
      this._burst(ctx, this.brownBuf, { start: now + 0.02, dur: cannon ? 0.72 : 0.3, gain: v * (cannon ? 1.2 : 0.72), filterType: 'lowpass', f0: 360, f1: 52, reverb: 0.9 });
      if (cannon) {
        // Heavy steel recoil & breech slam clank right after firing!
        this._burst(ctx, this.whiteBuf, { start: now + 0.16, dur: 0.055, gain: v * 0.52, filterType: 'bandpass', f0: 2600, f1: 950, q: 2.5, distort: true });
        this._punch(ctx, { start: now + 0.16, dur: 0.15, f0: 480, f1: 360, gain: v * 0.34, type: 'triangle', distort: true });
      }
      return;
    }

    if (weaponId === 'bazooka') weaponId = 'rocket';
    if (weaponId === 'rocket') {
      // Violent ignition bang + screaming rocket motor whoosh
      this._punch(ctx, { start: now, dur: 0.24, f0: 135, f1: 32, gain: v * 1.15, distort: true });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.14, gain: v * 1.15, filterType: 'bandpass', f0: 2600, f1: 680, q: 0.7, distort: true, reverb: 0.65 });
      this._burst(ctx, this.pinkBuf, { start: now + 0.02, dur: 0.62, gain: v * 1.15, filterType: 'bandpass', f0: 1950, f1: 320, q: 0.65, distort: true, reverb: 0.7 });
      return;
    }

    // Assault Rifle / Heavy Carbine: sharp supersonic crack + chest punch + mechanical bolt snap + valley tail
    this._punch(ctx, { start: now, dur: 0.12, f0: 195, f1: 42, gain: v * 1.02, distort: true });
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.055, gain: v * 1.25, filterType: 'highpass', f0: 2100, f1: 750, distort: true, reverb: 0.55 });
    this._burst(ctx, this.pinkBuf, { start: now + 0.01, dur: 0.19, gain: v * 0.88, filterType: 'lowpass', f0: 1550, f1: 240, distort: true, reverb: 0.62 });
    this._burst(ctx, this.whiteBuf, { start: now + 0.038, dur: 0.032, gain: v * 0.3, filterType: 'bandpass', f0: 3600, f1: 1950, q: 2.8, distort: true });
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

  playExplosion(volume = 0.72, pan = null, distance = 0) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastExplosionTime < 0.048) return;
    this._lastExplosionTime = now;
    const v = Math.min(1.0, volume * 1.25);
    const bright = 1 / (1 + 0.012 * distance);
    // Stage 1: massive sub-bass concussion shockwave
    this._punch(ctx, { start: now, dur: 0.78, f0: 118, f1: 19, gain: v * 1.32, distort: true, pan });
    this._punch(ctx, { start: now + 0.015, dur: 0.42, f0: 72, f1: 22, gain: v * 0.95, type: 'triangle', distort: true, pan });
    // Stage 2: terrifying high-pressure supersonic detonation crack
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.18, gain: v * 1.25, filterType: 'bandpass', f0: 2350 * bright, f1: 240, q: 0.65, distort: true, reverb: 0.85, pan });
    // Stage 3: rolling thunderous fireball & valley rumble
    this._burst(ctx, this.brownBuf, { start: now + 0.02, dur: 1.15, gain: v * 1.32, filterType: 'lowpass', f0: 760 * bright, f1: 52, distort: true, reverb: 0.92, pan });
    // Stage 4: flying metallic shrapnel & debris clatter
    this._burst(ctx, this.pinkBuf, { start: now + 0.08, dur: 0.42, gain: v * 0.58, filterType: 'bandpass', f0: 1900 * bright, f1: 480, q: 1.4, reverb: 0.6, pan });
  }

  playMetalClank(volume = 0.62, pan = null) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastClankTime < 0.055) return;
    this._lastClankTime = now;

    const v = Math.min(0.95, volume * 1.25);
    const pitchJitter = 0.86 + Math.random() * 0.28;
    // Heavy steel-on-steel strike impact + ringing armor harmonics + ricochet whine
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.06, gain: v * 1.15, filterType: 'bandpass', f0: 3400 * pitchJitter, f1: 880, q: 1.9, distort: true, reverb: 0.45, pan });
    this._punch(ctx, { start: now, dur: 0.14, f0: 185 * pitchJitter, f1: 68, gain: v * 0.62, distort: true, pan });
    const partials = [
      { f: 420 * pitchJitter, d: 0.34, g: 0.48 },
      { f: 1080 * pitchJitter, d: 0.26, g: 0.38 },
      { f: 1920 * pitchJitter, d: 0.20, g: 0.28 },
      { f: 3150 * pitchJitter, d: 0.14, g: 0.18 },
    ];
    for (const p of partials) {
      this._punch(ctx, { start: now, dur: p.d, f0: p.f, f1: p.f * 0.94, gain: v * p.g, type: 'triangle', distort: true, pan });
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
    // Crisp tactical gear latch + metallic magazine click (no 8-bit beeps!)
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.045, gain: 0.28, filterType: 'bandpass', f0: 2600, f1: 1400, q: 2.2 });
    this._burst(ctx, this.pinkBuf, { start: now + 0.055, dur: 0.06, gain: 0.24, filterType: 'bandpass', f0: 1200, f1: 600, q: 1.6 });
  }

  playGrenadeThrow() {
    const ctx = this.activeContext;
    if (!ctx) return;
    this._burst(ctx, this.pinkBuf, { dur: 0.14, gain: 0.26, filterType: 'bandpass', f0: 550, f1: 1700, q: 1.5 });
  }

  playGrenadeBounce(volume = 0.22) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.05, gain: volume * 1.2, filterType: 'bandpass', f0: 2200, f1: 820, q: 2.5, distort: true });
    this._punch(ctx, { start: now, dur: 0.06, f0: 460, f1: 190, gain: volume * 0.65, type: 'triangle' });
  }

  playReload() {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    // Heavy metallic mag-out, mag-slap, bolt-rack sequence!
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.045, gain: 0.3, filterType: 'bandpass', f0: 2800, f1: 1300, q: 2.6, distort: true });
    this._burst(ctx, this.pinkBuf, { start: now + 0.32, dur: 0.07, gain: 0.36, filterType: 'bandpass', f0: 920, f1: 380, q: 1.6, distort: true });
    this._burst(ctx, this.whiteBuf, { start: now + 0.62, dur: 0.065, gain: 0.38, filterType: 'bandpass', f0: 3600, f1: 1850, q: 2.5, distort: true });
  }

  playHit(isKill = false, isShield = false) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    // Visceral meaty ballistic thud / steel plate crack (no arcade beeps!)
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.036, gain: 0.3, filterType: 'bandpass', f0: isShield ? 3800 : 2100, f1: isShield ? 1600 : 620, q: 1.8, distort: true });
    this._punch(ctx, { start: now, dur: 0.05, f0: isShield ? 1150 : 260, f1: isShield ? 720 : 82, gain: 0.22, distort: true });
    if (isKill) {
      this._burst(ctx, this.pinkBuf, { start: now + 0.035, dur: 0.09, gain: 0.32, filterType: 'bandpass', f0: 1450, f1: 420, q: 1.3, distort: true });
      this._punch(ctx, { start: now + 0.035, dur: 0.11, f0: 190, f1: 58, gain: 0.28, distort: true });
    }
  }

  playVehicleToggle(high = true) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    // Heavy steel toggle switch clack
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.04, gain: 0.24, filterType: 'bandpass', f0: high ? 2600 : 1650, f1: high ? 1100 : 680, q: 2.4, distort: true });
    this._punch(ctx, { start: now, dur: 0.05, f0: high ? 320 : 210, f1: 95, gain: 0.16, type: 'triangle' });
  }

  playChime(high = true) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    // Heavy brass war-horn / steel latch confirmation
    const notes = high ? [220, 330] : [196, 147];
    notes.forEach((freq, idx) => {
      this._punch(ctx, { start: now + idx * 0.1, dur: 0.26, f0: freq, f1: freq * 0.98, gain: 0.18, type: 'sawtooth', distort: true });
    });
  }
}
