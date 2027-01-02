import { Ambience } from './Ambience.js';
import { VehicleAudio } from './VehicleAudio.js';

const SAMPLE_FILES = {
  rifle: './assets/sfx/rifle_report.ogg',
  sniper: './assets/sfx/sniper_shared.ogg',
  heavy_mg: './assets/sfx/heavy_mg.ogg',
  heli_minigun: './assets/sfx/heli_minigun.ogg',
  bolt: './assets/sfx/bolt.ogg',
  hit_plastic: './assets/sfx/hit_plastic.ogg',
  hit_metal: './assets/sfx/hit_metal.ogg',
  hit_dirt: './assets/sfx/hit_dirt.ogg',
  hit_wood: './assets/sfx/hit_wood.ogg',
  handle_magazine: './assets/sfx/handle_magazine.ogg',
  handle_switch: './assets/sfx/handle_switch.ogg',
  handle_charge: './assets/sfx/handle_charge.ogg',
  rifle_distant: './assets/sfx/rifle_distant.ogg',
  shotgun_distant: './assets/sfx/shotgun_distant.ogg',
  smg_distant: './assets/sfx/smg_distant.ogg',
  sniper_distant: './assets/sfx/sniper_distant.ogg',
  heavy_mg_distant: './assets/sfx/heavy_mg_distant.ogg',
  heli_minigun_distant: './assets/sfx/heli_minigun_distant.ogg',
  shotgun: './assets/sfx/shotgun_report.ogg',
  smg: './assets/sfx/smg_report.ogg',
  minigun: './assets/sfx/minigun_report.ogg',
  cannon_alt: './assets/sfx/cannon_alt.ogg',
  // Built by scripts/make-sfx.py
  blast_close: './assets/sfx/blast_close.ogg',
  blast_far: './assets/sfx/blast_far.ogg',
  howitzer_gun_1: './assets/sfx/howitzer_gun_1.ogg',
  howitzer_gun_2: './assets/sfx/howitzer_gun_2.ogg',
  tank_reload: './assets/sfx/tank_reload.ogg',
  howitzer_reload: './assets/sfx/howitzer_reload.ogg',
  hull_hit: './assets/sfx/hull_hit.ogg',
  tank_idle: './assets/sfx/tank_idle.ogg',
  tank_drive: './assets/sfx/tank_drive.ogg',
  tank_tracks: './assets/sfx/tank_tracks.ogg',
  turret_drive: './assets/sfx/turret_drive.ogg',
  heli_rotor: './assets/sfx/heli_rotor.ogg',
  heli_turbine: './assets/sfx/heli_turbine.ogg',
  engine_light: './assets/sfx/engine_light.ogg',
  hull_wash: './assets/sfx/hull_wash.ogg',
  quad_motors: './assets/sfx/quad_motors.ogg',
  delta_motor: './assets/sfx/delta_motor.ogg',
  clank1: './assets/sfx/clank1.wav',
  clank2: './assets/sfx/clank2.wav',
  clank3: './assets/sfx/clank3.wav',
  tread_clank: './assets/sfx/tread_clank.wav',
  grunt1: './assets/sfx/grunt1.wav',
  grunt2: './assets/sfx/grunt2.wav',
  grunt3: './assets/sfx/grunt3.wav',
  death_yell1: './assets/sfx/death_yell1.wav',
  death_yell2: './assets/sfx/death_yell2.wav',
  pump: './assets/sfx/pump.mp3',
};

// Blast radius in metres sets how far the shared explosion carries.
const BLASTS = [
  { upTo: 7.5, name: 'small', gain: .74, near: 16, range: 330 },
  { upTo: 14, name: 'medium', gain: 1.04, near: 24, range: 560 },
  { upTo: Infinity, name: 'large', gain: 1.35, near: 42, range: 3000 },
];
const SOUND_SPEED = 343;
const CLEAR_HEARING = 20000;

/**
 * Weapon sounds and the mix. Engine loops live in VehicleAudio.
 * Every distant sound arrives late, duller and quieter by the same rules.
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
    this.samples = {};
    this._samplesLoading = false;
    this.volume = 0.75;
    this.output = null;
    this._resume = null;
    this.muted = false;
    this.inCockpit = false;
    this.inSpotter = false;
    this.ambience = new Ambience(this);
    this.vehicles = new VehicleAudio(this);
    this.waterLevel = -Infinity;
    this._lag = 0;
    this._blasts = [];
    this._deaf = null;
    this._recent = {};
    this.listener = null;
    this._rotaryVoices = new Map();
    this._lastShotTime = -Infinity;
    this._lastRemoteShotTime = -Infinity;
    this._lastImpactTime = -Infinity;
    this._lastClankTime = 0;
    this._lastRwrTime = 0;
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
      comp.threshold.value = -9;
      comp.knee.value = 8;
      comp.ratio.value = 5.5;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      this.output = this.ctx.createGain();
      this.output.gain.value = this.muted ? 0 : 1;
      // A close blast dulls everything heard through this filter for a few seconds.
      this.hearing = this.ctx.createBiquadFilter();
      this.hearing.type = 'lowpass';
      this.hearing.frequency.value = CLEAR_HEARING;
      this.hearingGain = this.ctx.createGain();
      this.masterGain.connect(this.hearing).connect(this.hearingGain).connect(this.output);
      this.output.connect(comp).connect(this.ctx.destination);

      // Engines sit on their own bus so that a close blast can push them down.
      this.loopBus = this.ctx.createGain();
      this.loopBus.connect(this.masterGain);

      const shaper = this.ctx.createWaveShaper();
      shaper.curve = this._makeSaturationCurve(12);
      shaper.connect(this.masterGain);
      this.driveBus = shaper;

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this._makeOutdoorImpulse(this.ctx, 1.15);
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.24;
      this.reverbSend.connect(this.reverbNode).connect(this.masterGain);

      this._buildNoiseBuffers(this.ctx);
      this._preloadSamples();
    }
    if (this.ctx.state !== 'running') {
      this._resume ??= this.ctx.resume().catch(() => {}).finally(() => { this._resume = null; });
      await this._resume;
    }
    if (this.ctx.state !== 'running') return null;
    this.ambience.select(this.ambience.style);
    return this.ctx;
  }

  _trimAttack(ctx, decoded, threshold = 0.16) {
    const ch0 = decoded.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < ch0.length; i++) {
      const a = Math.abs(ch0[i]);
      if (a > peak) peak = a;
    }
    if (peak < 1e-4) return decoded;
    const cut = peak * threshold;
    let first = 0;
    while (first < ch0.length && Math.abs(ch0[first]) < cut) first++;
    const pre = Math.floor(decoded.sampleRate * 0.002);
    const start = Math.max(0, first - pre);
    if (start < Math.floor(decoded.sampleRate * 0.004)) return decoded;
    const newLen = decoded.length - start;
    if (newLen < 128) return decoded;
    const out = ctx.createBuffer(decoded.numberOfChannels, newLen, decoded.sampleRate);
    const fade = Math.min(Math.floor(decoded.sampleRate * 0.001), newLen);
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      const src = decoded.getChannelData(c);
      const dst = out.getChannelData(c);
      for (let i = 0; i < newLen; i++) {
        dst[i] = src[start + i] * (i < fade ? i / fade : 1);
      }
    }
    return out;
  }

  _preloadSamples() {
    if (this._samplesLoading || typeof fetch !== 'function' || !this.ctx) return;
    this._samplesLoading = true;
    const ctx = this.ctx;
    const INSTANT_KEYS = new Set([
      'rifle', 'sniper', 'shotgun', 'smg', 'minigun',
      'cannon_alt', 'clank1', 'clank2', 'clank3', 'tread_clank',
    ]);
    for (const [key, url] of Object.entries(SAMPLE_FILES)) {
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((buf) => (buf ? ctx.decodeAudioData(buf) : null))
        .then((decoded) => {
          if (decoded) {
            this.samples[key] = INSTANT_KEYS.has(key) ? this._trimAttack(ctx, decoded) : decoded;
          }
        })
        .catch(() => {});
    }
  }

  _playSample(key, {
    gain = 0.8,
    rate = 1.0,
    rateJitter = 0.06,
    pan = null,
    lowpass = null,
    highpass = null,
    distort = false,
    reverb = 0.22,
    offset = 0,
    dur = null,
    delay = 0,
    rotary = null,
  } = {}) {
    const ctx = this.activeContext;
    const buffer = this.samples[key];
    if (!ctx || !buffer) return false;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = Math.max(0.45, rate * (1 + (Math.random() - 0.5) * 2 * rateJitter));

    let chain = src;
    if (highpass) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = highpass;
      chain.connect(hp);
      chain = hp;
    }
    if (lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = lowpass;
      chain.connect(lp);
      chain = lp;
    }

    const g = ctx.createGain();
    g.gain.value = Math.min(1.6, gain);
    chain.connect(g);

    const dest = distort && this.driveBus ? this.driveBus : this.masterGain;
    if (pan !== null && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      if (rotary) rotary.pan = panner.pan;
      panner.pan.value = Math.max(-0.9, Math.min(0.9, pan));
      g.connect(panner).connect(dest);
    } else {
      g.connect(dest);
    }

    if (reverb > 0 && this.reverbSend) {
      const r = ctx.createGain();
      r.gain.value = reverb;
      g.connect(r).connect(this.reverbSend);
    }

    const startTime = ctx.currentTime + delay + this._lag;
    if (rotary) {
      src.loop = true;
      src.loopStart = .35;
      src.loopEnd = 2.85;
      rotary.level = g.gain;
    }
    if (dur !== null) {
      // Fade short samples before the cutoff, including pitched automatic fire.
      const end = startTime + Math.min(dur, buffer.duration - offset) / src.playbackRate.value;
      g.gain.setValueAtTime(g.gain.value, Math.max(startTime, end - 0.032));
      g.gain.linearRampToValueAtTime(0, end);
      src.start(startTime, offset, dur);
    }
    else src.start(startTime, offset);
    return src;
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
        const env = Math.pow(1 - t, 3.0) * (i < 800 ? 0.35 : 1.0);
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

    // Blend the ends so that these loop without a click.
    const xf = Math.floor(ctx.sampleRate * .08);
    for (const data of [p, b]) for (let i = 0; i < xf; i++) {
      const a = i / xf;
      data[data.length - xf + i] = data[data.length - xf + i] * (1 - a) + data[i] * a;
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

  _punch(ctx, { start = ctx.currentTime, dur = 0.12, f0 = 180, f1 = 42, gain = 0.35, type = 'sine', distort = false, pan = null, out = null }) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(18, f1), start + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, start);
    g.gain.exponentialRampToValueAtTime(0.0006, start + dur);

    osc.connect(g);
    const output = out ?? (distort && this.driveBus ? this.driveBus : this.masterGain);
    if (pan !== null && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      g.connect(panner).connect(output);
    } else {
      g.connect(output);
    }
    osc.start(start);
    osc.stop(start + dur + 0.01);
    return g;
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
    return emit(falloff, Math.max(-.88, Math.min(.88, side)), distance);
  }

  playWorldShot(weapon, volume, point, range, sourceId) {
    this._spatial(point, range, (falloff, pan, distance) => {
      this._lag = distance > 30 ? distance / SOUND_SPEED : 0;
      try { this.playShot(weapon, volume * falloff, pan, distance, sourceId); } finally { this._lag = 0; }
    });
  }

  /** `size` is the blast radius. It sets loudness and reach. */
  playWorldExplosion(point, size) {
    const kind = BLASTS.find(b => size < b.upTo);
    const ears = this.playerEars;
    if (this.activeContext && ears) {
      const distance = Math.hypot(point.x - ears.x, point.y - ears.y, point.z - ears.z);
      this._deafen((1 - distance / (kind.near * 1.5)) * (this.earsCovered ? .45 : 1), distance);
    }
    this._spatial(point, kind.range, (_, pan, distance) => this.playExplosion(kind, pan, distance, point.y < this.waterLevel + .3));
  }

  /** Strength 0 to 1: the world goes dull and quiet, the ears ring, then hearing returns. */
  _deafen(strength, distance) {
    if (strength <= 0) return;
    const { ctx } = this, now = ctx.currentTime, last = this._deaf;
    // In a barrage, only a blast worse than what is left of the last one counts.
    if (last && now < last.until && strength <= last.strength * (last.until - now) / last.duration) return;
    const start = now + distance / SOUND_SPEED + .09;
    const hold = .35 + 1.5 * strength, recovery = .45 + 1.05 * strength, duration = 2.6 + 4 * strength;
    const ease = (param, low, clear) => {
      param.cancelScheduledValues(now);
      param.setTargetAtTime(low, start, .025);
      param.setTargetAtTime(clear, start + hold, recovery);
    };
    ease(this.hearing.frequency, CLEAR_HEARING * (320 / CLEAR_HEARING) ** strength, CLEAR_HEARING);
    ease(this.hearingGain.gain, 1 - .62 * strength, 1);
    last?.ring.gain.cancelScheduledValues(start);
    last?.ring.gain.setTargetAtTime(0, start, .03);
    // The ringing is inside the head, so it skips the dulled path.
    const ring = this._punch(ctx, { start, dur: duration, f0: 2380, f1: 2250, gain: (.012 + .1 * strength) * this.volume, out: this.output });
    this._deaf = { strength, duration, until: start + duration, ring };
  }

  playWorldImpact(surface, point, volume, range = 52, bullet = false) {
    this._spatial(point, range, (falloff, pan) => {
      if (surface === 'metal' && !bullet) this.playMetalClank(volume * falloff, pan);
      else this.playSurfaceImpact(surface, volume * falloff, pan);
    });
  }

  playWorldBreak(kind, point, volume) {
    this._spatial(point, 95, (falloff, pan) => this.playPropBreak(kind, volume * falloff, pan));
  }

  playWorldPainGrunt(point, isDeath = false, volume = isDeath ? 0.82 : 0.56) {
    this._spatial(point, 42, (falloff, pan) => this.playPainGrunt(isDeath, volume * falloff, pan));
  }

  playPainGrunt(isDeath = false, volume = 0.85, pan = null) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    const clock = pan === null ? '_localPain' : '_remotePain';
    if (!isDeath && now - (this[clock] ?? -Infinity) < 0.25) return;
    this[clock] = now;
    this._punch(ctx, { start: now, dur: 0.085, f0: 144, f1: 48, gain: volume * 0.48, pan });
    this._burst(ctx, this.brownBuf, { start: now, dur: 0.079, gain: volume * 0.46,
      filterType: 'bandpass', f0: 970, f1: 230, q: 0.7, pan });

    const pool = isDeath ? ['death_yell1', 'death_yell2'] : ['grunt1', 'grunt2', 'grunt3'];
    const key = pool[Math.floor(Math.random() * pool.length)];
    const played = this._playSample(key, {
      gain: Math.min(1.15, volume * (isDeath ? 1.05 : 0.9)),
      rate: isDeath ? 0.92 : 0.98,
      rateJitter: 0.08,
      pan,
      reverb: pan === null ? 0.14 : 0.32,
    });
    if (!played) {
      this._burst(ctx, this.brownBuf, { start: now, dur: isDeath ? 0.35 : 0.14, gain: volume * 0.45, filterType: 'bandpass', f0: 420, f1: 180, q: 2.2, pan });
    }
  }

  /**
   * Authentic Fighter/Helicopter Cockpit RWR Lock & Missile-Launch Warning Tone
   * (Distinct urgent pulsing radar warning — NOT a playful game beep!)
   */
  playRWRWarning(urgent = false) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    const minGap = urgent ? 0.24 : 0.72;
    if (now - this._lastRwrTime < minGap) return;
    this._lastRwrTime = now;

    if (urgent) {
      // Rapid alternating dual-tone military cockpit MISSILE LAUNCH klaxon
      this._punch(ctx, { start: now, dur: 0.09, f0: 1480, f1: 1480, gain: 0.24, type: 'sawtooth' });
      this._punch(ctx, { start: now + 0.1, dur: 0.09, f0: 1080, f1: 1080, gain: 0.24, type: 'sawtooth' });
    } else {
      // Single crisp radar tracking lock ping
      this._punch(ctx, { start: now, dur: 0.08, f0: 960, f1: 960, gain: 0.14, type: 'square' });
    }
  }

  playAmbientCall(frequency, start, pan) {
    const ctx = this.activeContext;
    if (ctx) this._punch(ctx, { start, dur: .12, f0: frequency, f1: frequency * .81, gain: .014, pan });
  }

  playThunder(intensity = 0.72) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = Math.min(1.0, Math.max(0.25, intensity));
    const pan = (Math.random() - 0.5) * 1.1;
    // Deep, rolling thunder rumble pitched from real outdoor distant blast sample + sub-bass boom
    const ok = this._playSample('blast_far', {
      gain: v * 0.92,
      rate: 0.5 + Math.random() * 0.14,
      rateJitter: 0.05,
      lowpass: 420,
      reverb: 0.95,
      pan,
    });
    this._punch(ctx, { start: now, dur: 0.95, f0: 66, f1: 20, gain: v * 0.45, pan });
    if (!ok) {
      this._burst(ctx, this.brownBuf, { start: now, dur: 1.4, gain: v * 0.65, filterType: 'lowpass', f0: 260, f1: 55, reverb: 0.9, pan });
    }
  }

  // A helicopter sends firing pulses about every 60 ms. Extend a single
  // voice until the pulses stop, including when the pilot releases the trigger.
  _rotaryShot(id, volume, pan, distance) {
    const now = this.activeContext.currentTime + this._lag;
    let voice = this._rotaryVoices.get(id);
    const key = distance >= 55 && this.samples.heli_minigun_distant ? 'heli_minigun_distant' : 'heli_minigun';
    const gain = Math.min(.9, volume * 1.15);
    if (!voice || voice.end <= now || voice.key !== key) {
      voice = { key };
      voice.src = this._playSample(key, { gain, pan, rateJitter: 0, reverb: .06, rotary: voice });
      if (!voice.src) return;
      this._rotaryVoices.set(id, voice);
      voice.src.onended = () => {
        if (this._rotaryVoices.get(id) === voice) this._rotaryVoices.delete(id);
      };
    }
    voice.pan?.setTargetAtTime(pan, now, .02);
    voice.level.cancelScheduledValues(now);
    voice.level.setValueAtTime(gain, now);
    voice.level.setValueAtTime(gain, now + .09);
    voice.end = now + .135;
    voice.level.linearRampToValueAtTime(0, voice.end);
    voice.src.stop(voice.end);
  }

  playShot(weaponId = 'rifle', volume = 0.52, pan = null, distance = 0, sourceId) {
    const ctx = this.activeContext;
    if (!ctx) return;
    if (weaponId === 'tank_cannon' || weaponId === 'howitzer') {
      this._heavyGun(volume, pan, distance);
      return;
    }
    if (weaponId === 'heli_minigun') {
      this._rotaryShot(sourceId ?? (pan === null ? 'pilot' : 'remote'), volume, pan, distance);
      return;
    }
    // One trimmed report per actual heavy MG round, including interleaved shooters.
    if (weaponId !== 'heavy_mg') {
      const clock = pan === null ? '_lastShotTime' : '_lastRemoteShotTime';
      if (ctx.currentTime - this[clock] < .038) return;
      this[clock] = ctx.currentTime;
    }
    const now = ctx.currentTime + this._lag;

    const isRemote = pan !== null;
    const lpRemote = isRemote ? Math.max(850, 7500 / (1 + distance * 0.028)) : null;
    const v = isRemote ? Math.min(1.0, volume * 1.45) : Math.min(1.05, volume * 1.3);

    if (weaponId === 'grenade_launcher') {
      const ok = this._playSample('cannon_alt', { gain: v * 0.88, rate: 1.32, rateJitter: 0.06, lowpass: lpRemote || 1600, distort: true, reverb: 0.45, dur: 0.45, pan });
      this._punch(ctx, { start: now, dur: 0.2, f0: 155, f1: 38, gain: v * 0.82, distort: true, pan });
      if (!ok) {
        this._burst(ctx, this.brownBuf, { start: now, dur: 0.2, gain: v * 0.9, filterType: 'bandpass', f0: 440, f1: 160, q: 2.0, pan });
      }
      return;
    }

    if (weaponId === 'bazooka' || weaponId === 'rocket') {
      this._playSample('cannon_alt', { gain: v * 0.72, rate: 1.05, lowpass: lpRemote || 2200, distort: true, reverb: 0.5, dur: 0.4, pan });
      this._punch(ctx, { start: now, dur: 0.22, f0: 128, f1: 34, gain: v * 0.82, distort: true, pan });
      this._burst(ctx, this.pinkBuf, { start: now + 0.02, dur: 0.55, gain: v * 0.95, filterType: 'bandpass', f0: 1950, f1: 320, q: 0.65, distort: true, reverb: 0.6, pan });
      return;
    }

    const sample = weaponId === 'anti_tank_rifle' ? 'sniper'
      : ['smg', 'shotgun', 'sniper', 'minigun', 'heavy_mg'].includes(weaponId) ? weaponId : 'rifle';
    const distant = sample + '_distant';
    const far = this.samples[distant] ? Math.max(0, Math.min(1, (distance - 30) / 30)) : 0;
    const level = v * 1.16;
    const playedFar = far > 0 && this._playSample(distant, { gain: level * far,
      pan, rateJitter: 0, reverb: 0 });
    const played = far < 1 && this._playSample(sample, { gain: level * (1 - far),
      rateJitter: far || sample === 'heavy_mg' || sample === 'sniper' ? 0 : .045,
      lowpass: lpRemote, reverb: isRemote ? .18 : .09, pan });
    if (!isRemote && sample === 'sniper') {
      this._playSample('bolt', { gain: .26, delay: .28, reverb: 0, rateJitter: 0 });
    }
    if (!played && !playedFar) {
      this._burst(ctx, this.pinkBuf, { start: now, dur: .09, gain: v, filterType: 'lowpass', f0: 4900, f1: 580, pan });
      this._punch(ctx, { start: now, dur: .12, f0: 155, f1: 46, gain: v * .45, pan });
    }
    if (!isRemote && sample === 'shotgun') this._playSample('pump', { gain: v * .23, delay: .32 });
  }

  playFootstep(surface, volume) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const profiles = {
      concrete: [1150, 420, 0.07], snow: [1750, 760, 0.12], sand: [820, 300, 0.10],
      water: [2150, 390, 0.13], dirt: [680, 240, 0.09],
    };
    const [high, low, dur] = profiles[surface] ?? profiles.dirt;
    this._burst(ctx, this.pinkBuf, { dur, gain: volume * 0.28, f0: high, f1: low, q: 0.85 });
  }

  playSurfaceImpact(surface, volume, pan = null) {
    const ctx = this.activeContext;
    if (!ctx || ctx.currentTime - this._lastImpactTime < 0.085) return;
    this._lastImpactTime = ctx.currentTime;
    const material = surface === 'sand' || surface === 'snow' ? 'dirt' : surface;
    if (this._playSample('hit_' + material, { gain: volume, pan, rateJitter: .025, reverb: 0 })) return;
    const profiles = {
      concrete: [2280, 750, 0.07], wood: [1460, 510, 0.085], water: [2650, 610, 0.10],
      snow: [1600, 680, 0.09], sand: [940, 300, 0.08], dirt: [680, 225, 0.065],
    };
    const [high, low, dur] = profiles[surface] ?? profiles.dirt;
    this._burst(ctx, this.pinkBuf, { dur, gain: volume * 0.72, f0: high, f1: low, pan });
  }

  _pick(name, count) {
    // Never the same take twice running.
    let i = Math.floor(Math.random() * count);
    if (this._recent[name] === i) i = (i + 1) % count;
    this._recent[name] = i;
    return `${name}_${i + 1}`;
  }

  /** The gun is a sharp report up close and mostly echo from across the map. */
  _heavyGun(volume, pan, distance) {
    const far = pan === null ? 0 : Math.min(1, distance / 240);
    const gain = Math.min(1.15, volume * 1.25);
    this._playSample(this._pick('howitzer_gun', 2), { gain: gain * (1 - far * .55), rateJitter: .035, pan, reverb: .1,
      lowpass: pan === null ? null : Math.max(700, 14000 / (1 + distance * .05)) });
    if (far > .12) this._playSample('blast_far', { gain: gain * far * 1.1, rate: .95, rateJitter: .05, pan, reverb: 0 });
    if (pan === null) this._duck(.5, .5);
  }

  /** Breech work for one round. A distant howitzer crew is heard over the radio link. */
  playReloadCycle(kind, volume = 1, pan = null, distance = 0) {
    const radio = kind === 'howitzer' && pan === null;
    return this._playSample(kind + '_reload', { gain: volume * (radio ? .5 : .95), rateJitter: 0, pan, reverb: pan === null ? 0 : .12,
      highpass: radio ? 420 : null, lowpass: radio ? 3000 : pan === null ? null : Math.max(900, 9000 / (1 + distance * .06)) });
  }

  _duck(depth, seconds) {
    const { currentTime } = this.ctx, { gain } = this.loopBus;
    gain.cancelScheduledValues(currentTime);
    gain.setTargetAtTime(depth, currentTime + this._lag, .012);
    gain.setTargetAtTime(1, currentTime + this._lag + .16, seconds);
  }

  playExplosion(kind, pan = null, distance = 0, underwater = false) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime, reach = distance / kind.range;
    const large = kind.name === 'large';
    const refDist = large ? 190 : 100;
    const level = kind.gain / (1 + (distance / refDist) ** 1.12) * Math.min(1, (1 - reach) / .3);
    // Barrages overlap. Keep the loud ones and let the crowd of quiet ones go,
    // but never drop large artillery blasts or impacts heard while spotting artillery.
    this._blasts = this._blasts.filter(b => b.until > now);
    if (!large && !this.inSpotter && this._blasts.length >= 7 && this._blasts.every(b => b.level >= level)) return;
    // Canopy, headset and rotor swallow everything but the thump.
    const cabin = this.inCockpit && distance > 18 ? 420 : 17000;
    const spotterFar = this.inSpotter && distance > 58;
    const travelLag = spotterFar ? Math.min(.28, distance / SOUND_SPEED) : distance / SOUND_SPEED;
    this._blasts.push({ level, until: now + travelLag + (large ? 1.5 : .8) });
    this._lag = travelLag;
    try {
      const far = spotterFar ? 1 : Math.min(1, Math.max(0, (distance - 42) / 16));
      const cutoff = underwater ? 850 : cabin;
      if (far < 1) this._playSample('blast_close', { gain: level * (1 - far), pan,
        rateJitter: 0, reverb: .06, lowpass: Math.min(cutoff, 16000 / (1 + distance * .016)) });
      if (far > 0) {
        // From the artillery spotter view, guarantee an unmistakable long-distance explosion thump.
        const farGain = spotterFar && large ? Math.min(.85, Math.max(.46, level * 1.35)) : level * far;
        const farLp = spotterFar
          ? Math.min(cutoff, Math.max(190, 420 / (1 + distance * .0014)))
          : Math.min(cutoff, Math.max(170, 600 / (1 + distance * .002)));
        const pureFar = far >= 1;
        this._playSample('blast_far', {
          gain: farGain,
          pan,
          rate: pureFar && large ? .84 : 1,
          rateJitter: pureFar ? .04 : 0,
          reverb: pureFar && (large || spotterFar) ? .16 : 0,
          lowpass: farLp,
        });
      }
      if (distance < kind.near * 1.8) this._duck(kind.name === 'small' ? .6 : .3, .35);
    } finally { this._lag = 0; }
  }

  playMetalClank(volume = 0.45, pan = null) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastClankTime < 0.075) return;
    this._lastClankTime = now;

    const v = Math.min(0.68, volume * 0.68);
    if (volume > .5) this._playSample('hull_hit', { gain: v * 1.1, rateJitter: .1, reverb: .1, pan });
    const pool = ['clank1', 'clank2', 'clank3'];
    const key = pool[Math.floor(Math.random() * pool.length)];
    const ok = this._playSample(key, {
      gain: v * 0.72,
      rate: 0.92,
      rateJitter: 0.16,
      distort: false,
      reverb: 0.32,
      pan,
    });
    // Subtle metallic ricochet ping on armor hits
    this._playSample('tread_clank', { gain: v * 0.32, rate: 1.35, rateJitter: 0.18, highpass: 900, dur: 0.12, pan });
    if (!ok) {
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.06, gain: v * 0.55, filterType: 'bandpass', f0: 2900, f1: 880, q: 2.0, pan });
      this._punch(ctx, { start: now, dur: 0.16, f0: 460, f1: 380, gain: v * 0.24, type: 'triangle', pan });
    }
  }

  /** Sharp hardened-steel armor deflection clank + metallic ring (frontal glacis ricochet). */
  playArmorRicochet(pos, heavy = false, direct = false) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - (this._lastRicochetTime || 0) < 0.055) return;
    this._lastRicochetTime = now;

    const trigger = (gain, pan) => {
      const g = Math.min(1.0, gain * (heavy ? 1.15 : 0.85));
      if (g < 0.02) return;
      this._playSample('hull_hit', { gain: g * (heavy ? 0.92 : 0.58), rate: heavy ? 1.08 : 1.24, rateJitter: 0.1, reverb: 0.15, pan });
      const clankKey = ['clank1', 'clank2', 'clank3'][Math.floor(Math.random() * 3)];
      this._playSample(clankKey, { gain: g * 0.88, rate: heavy ? 1.18 : 1.38, rateJitter: 0.14, highpass: 650, reverb: 0.25, pan });
      this._playSample('tread_clank', { gain: g * 0.52, rate: 1.52, rateJitter: 0.16, highpass: 1100, dur: 0.12, pan });
      // Short steel-plate deflection ping (upward-glancing metallic ring, never a falling whistle).
      const baseFreq = (heavy ? 1040 : 1380) + Math.random() * 340;
      const dur = heavy ? 0.21 : 0.15;
      this._punch(ctx, { start: now, dur, f0: baseFreq, f1: baseFreq * 1.18, gain: g * 0.18, type: 'triangle', pan });
      this._punch(ctx, { start: now, dur: dur * 0.72, f0: baseFreq * 1.92, f1: baseFreq * 2.15, gain: g * 0.09, type: 'sine', pan });
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.055, gain: g * 0.36, filterType: 'bandpass', f0: 3600, f1: 1850, q: 2.8, pan });
    };

    if (direct || !pos) {
      trigger(0.88, null);
    } else {
      this._spatial(pos, heavy ? 190 : 145, (gain, pan) => trigger(gain * 0.95, pan));
    }
  }

  /** Mechanical engine cough / cylinder misfire / turbine stumble when vehicle HP < 35%. */
  playEngineSputter(pos, severity = 0.5, own = false, isHeli = false) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    const trigger = (gain, pan) => {
      const g = Math.min(0.65, gain * (0.28 + severity * 0.36));
      if (g < 0.015) return;
      if (isHeli) {
        this._burst(ctx, this.pinkBuf, { start: now, dur: 0.13, gain: g * 0.8, filterType: 'bandpass', f0: 640, f1: 230, q: 1.8, pan });
        this._punch(ctx, { start: now, dur: 0.11, f0: 145, f1: 72, gain: g * 0.42, type: 'sawtooth', pan });
      } else {
        this._burst(ctx, this.brownBuf, { start: now, dur: 0.14, gain: g * 0.95, filterType: 'bandpass', f0: 340, f1: 110, q: 1.4, distort: true, pan });
        this._punch(ctx, { start: now, dur: 0.09, f0: 92, f1: 42, gain: g * 0.55, type: 'triangle', pan });
      }
    };
    if (own || !pos) trigger(0.68, null);
    else this._spatial(pos, isHeli ? 180 : 110, (gain, pan) => trigger(gain * 0.78, pan));
  }

  playPropBreak(kind = 'wood', volume = 0.42, pan = null) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (kind === 'rock' || kind === 'wall') {
      this._playSample('blast_far', { gain: volume * 0.75, rate: 1.35, lowpass: 1200, dur: 0.5, pan });
      this._punch(ctx, { start: now, dur: 0.22, f0: 95, f1: 28, gain: volume * 0.95, pan });
    } else {
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.22, gain: volume * 0.85, filterType: 'bandpass', f0: 1350, f1: 360, q: 1.1, distort: true, pan });
    }
  }

  playShieldHit(broken = false) {
    const ctx = this.activeContext;
    if (!ctx) return;
    if (broken) {
      this._playSample('clank3', { gain: 0.65, rate: 1.35, distort: true, dur: 0.35 });
    } else {
      this._playSample('tread_clank', { gain: 0.42, rate: 1.45, dur: 0.1 });
    }
  }

  playLootPickup() {
    this._playSample('pump', { gain: 0.45, rate: 1.18, dur: 0.22 });
  }

  playGrenadeThrow() {
    const ctx = this.activeContext;
    if (!ctx) return;
    this._burst(ctx, this.pinkBuf, { dur: 0.14, gain: 0.26, filterType: 'bandpass', f0: 550, f1: 1700, q: 1.5 });
  }

  playGrenadeBounce(volume = 0.28) {
    if (!this._playSample('tread_clank', { gain: volume * 1.1, rate: 1.35, rateJitter: 0.15, dur: 0.14 })) {
      const ctx = this.activeContext;
      if (ctx) this._burst(ctx, this.whiteBuf, { dur: 0.05, gain: volume, filterType: 'bandpass', f0: 2100, f1: 820, q: 2.5 });
    }
  }

  playReload(stage = 'magazine') {
    this._playSample('handle_' + stage, { gain: .82, rateJitter: 0, reverb: 0 });
  }

  // TODO: Critical/headshot hit audio is intentionally removed for now;
  // revisit later to design and wire a proper critical shot sound.
  playHit(isKill = false, isShield = false, _isHeadshot = false) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    // Gritty tactical ballistic thud / steel plate crack (zero 8-bit tones!)
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.032, gain: 0.28, filterType: 'bandpass', f0: isShield ? 3600 : 1800, f1: 520, q: 1.8, distort: true });
    this._punch(ctx, { start: now, dur: 0.045, f0: isShield ? 900 : 220, f1: 72, gain: 0.22, distort: true });
    if (isKill) {
      this._playSample('tread_clank', { gain: 0.42, rate: 1.2, dur: 0.1 });
    }
  }

  playVehicleToggle(high = true) {
    if (!this._playSample('tread_clank', { gain: 0.35, rate: high ? 1.35 : 0.95, dur: 0.1 })) {
      const ctx = this.activeContext;
      if (ctx) this._burst(ctx, this.whiteBuf, { dur: 0.035, gain: 0.22, filterType: 'bandpass', f0: high ? 2400 : 1500, q: 2.4 });
    }
  }

  /** Supersonic ballistic bullet whizz & air snap for close near-misses (small arms/MG only). */
  playBulletWhizz(pos, missDist = 2.0, direction = null) {
    const ctx = this.activeContext;
    if (!ctx || !pos) return;
    const now = ctx.currentTime;
    if (now - (this._lastWhizzTime || 0) < 0.09) return;
    this._lastWhizzTime = now;
    const prox = Math.max(0.22, Math.min(1, 1 - missDist / 4.8));
    this._spatial(pos, 18, (gain, pan) => {
      const g = Math.min(0.75, gain * (0.35 + prox * 0.55));
      if (g < 0.02) return;
      // A short pressure doublet, then turbulent air moving past the listener.
      const right = this.listener.matrixWorld.elements;
      const sweep = direction ? .72*(direction.x*right[0]+direction.y*right[1]+direction.z*right[2]) : 0;
      const side = t => Math.max(-1,Math.min(1,pan+t*sweep));
      const tone = .84+Math.random()*.32;
      const crack = g*prox;
      this._burst(ctx,this.whiteBuf,{start:now,dur:.013,gain:crack*.9,filterType:'highpass',f0:3200*tone,q:.8,pan:side(-.6)});
      this._burst(ctx,this.pinkBuf,{start:now+.004,dur:.029,gain:crack*.75,f0:1550*tone,q:1.1,pan});
      this._burst(ctx,this.whiteBuf,{start:now+.009,dur:.046,gain:g*.54,f0:3800*tone,f1:2100*tone,q:3.4,pan:side(.25)});
      this._burst(ctx,this.pinkBuf,{start:now+.026,dur:.08+.045*(1-prox),gain:g*.66,f0:2100*tone,f1:650*tone,q:2.2,pan:side(1),reverb:.08});
    });
  }

  /** Crisp steel-and-air lunge swoosh for rifle bayonet thrust ([V]). */
  playBayonetThrust(pos, direct = false) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    const play = (gain, pan) => {
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.12, gain: gain * 0.52, filterType: 'bandpass', f0: 1450, f1: 520, q: 1.4, pan });
      this._burst(ctx, this.whiteBuf, { start: now + 0.02, dur: 0.07, gain: gain * 0.25, filterType: 'highpass', f0: 2200, q: 1.2, pan });
    };
    if (direct || !pos) play(0.85, null);
    else this._spatial(pos, 26, (gain, pan) => play(gain * 0.8, pan));
  }

  /** Heavy melee impact crunch when a bayonet lands. */
  playBayonetHit(pos, direct = false) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    const play = (gain, pan) => {
      this._punch(ctx, { start: now, dur: 0.09, f0: 165, f1: 48, gain: gain * 0.65, distort: true, pan });
      this._burst(ctx, this.pinkBuf, { start: now, dur: 0.08, gain: gain * 0.55, filterType: 'bandpass', f0: 1950, f1: 460, q: 1.6, distort: true, pan });
    };
    if (direct || !pos) play(0.95, null);
    else this._spatial(pos, 32, (gain, pan) => play(gain * 0.85, pan));
  }

  playChime(high = true) {
    this._playSample(high ? 'pump' : 'clank1', { gain: 0.55, rate: high ? 1.05 : 0.72, dur: 0.35 });
  }
}
