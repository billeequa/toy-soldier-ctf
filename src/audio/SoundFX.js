import { Ambience } from './Ambience.js';

const SAMPLE_FILES = {
  rifle: './assets/sfx/rifle.ogg',
  rifle_snap: './assets/sfx/rifle_snap.ogg',
  sniper: './assets/sfx/sniper.wav',
  shotgun: './assets/sfx/shotgun.wav',
  smg: './assets/sfx/smg.wav',
  minigun: './assets/sfx/minigun_shot.wav',
  cannon: './assets/sfx/cannon.ogg',
  cannon_alt: './assets/sfx/cannon_alt.ogg',
  explosion_close: './assets/sfx/explosion_close.mp3',
  explosion_far: './assets/sfx/explosion_far.ogg',
  grenade_blast: './assets/sfx/grenade_blast.ogg',
  flak_blast: './assets/sfx/flak_blast.ogg',
  clank1: './assets/sfx/clank1.wav',
  clank2: './assets/sfx/clank2.wav',
  clank3: './assets/sfx/clank3.wav',
  tread_clank: './assets/sfx/tread_clank.wav',
  tread_metal: './assets/sfx/tread_metal.wav',
  grunt1: './assets/sfx/grunt1.wav',
  grunt2: './assets/sfx/grunt2.wav',
  grunt3: './assets/sfx/grunt3.wav',
  death_yell1: './assets/sfx/death_yell1.wav',
  death_yell2: './assets/sfx/death_yell2.wav',
  reload: './assets/sfx/reload.mp3',
  pump: './assets/sfx/pump.mp3',
};

/**
 * Real CC0 Sample-Backed Military Sound Engine:
 * - Plays real recorded CC0 gunshots, artillery cannons, heavy steel clangs,
 *   explosions, reloads, and male combat grunts & death yells from ./assets/sfx/
 * - Layered with outdoor valley reverb, subtle pitch/rate jitter, stereo spatialization,
 *   and heavy sub-bass concussion punch — zero 8-bit/Mickey-Mouse oscillator beeps!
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
    this.twoStrokeBuf = null;
    this.tankEngineBuf = null;
    this.tankTrackBuf = null;
    this.tankClankBuf = null;
    this.heliRotorBuf = null;
    this.samples = {};
    this._samplesLoading = false;
    this.volume = 0.75;
    this.output = null;
    this._resume = null;
    this.muted = false;
    this.inCockpit = false;
    this.ambience = new Ambience(this);
    this.listener = null;
    this._lastExplosionTime = -Infinity;
    this._lastShotTime = -Infinity;
    this._lastRemoteShotTime = -Infinity;
    this._lastImpactTime = -Infinity;
    this._lastClankTime = 0;
    this._lastTreadTime = 0;
    this._lastRwrTime = 0;
    this._lastDroneBuzzTime = 0;
    this._droneVoices = new Map();
    this._tankVoices = new Map();
    this._heliVoices = new Map();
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
      this.masterGain.connect(this.output);
      this.output.connect(comp).connect(this.ctx.destination);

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
      'rifle', 'rifle_snap', 'sniper', 'shotgun', 'smg', 'minigun',
      'cannon', 'cannon_alt', 'explosion_close', 'grenade_blast', 'flak_blast',
      'clank1', 'clank2', 'clank3', 'tread_clank', 'tread_metal',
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
    steepLowpass = false,
    highpass = null,
    distort = false,
    reverb = 0.22,
    offset = 0,
    dur = null,
    delay = 0,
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
      if (steepLowpass) {
        const lp2 = ctx.createBiquadFilter();
        lp2.type = 'lowpass';
        lp2.frequency.value = lowpass;
        chain.connect(lp2);
        chain = lp2;
      }
    }

    const g = ctx.createGain();
    g.gain.value = Math.min(1.6, gain);
    chain.connect(g);

    const dest = distort && this.driveBus ? this.driveBus : this.masterGain;
    if (pan !== null && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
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

    const startTime = ctx.currentTime + delay;
    if (dur !== null) {
      // Fade short samples before the cutoff, including pitched automatic fire.
      const end = startTime + Math.min(dur, buffer.duration - offset) / src.playbackRate.value;
      g.gain.setValueAtTime(g.gain.value, Math.max(startTime, end - 0.032));
      g.gain.linearRampToValueAtTime(0, end);
      src.start(startTime, offset, dur);
    }
    else src.start(startTime, offset);
    return true;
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

    // Crossfade loop ends of pink/brown noise so looping buffers never pop/click!
    const xf = Math.floor(ctx.sampleRate * 0.08);
    for (const arr of [p, b]) {
      for (let i = 0; i < xf; i++) {
        const a = i / xf;
        arr[len - xf + i] = arr[len - xf + i] * (1 - a) + arr[i] * a;
      }
    }

    this.twoStrokeBuf = this._buildTwoStrokeBuffer(ctx);
    this.tankEngineBuf = this._buildTankEngineBuffer(ctx);
    this.tankTrackBuf = this._buildTankTrackBuffer(ctx);
    this.tankClankBuf = this._buildTankClankBuffer(ctx);
    this.heliRotorBuf = this._buildHeliRotorBuffer(ctx);
  }

  /**
   * Seamless 2.0s AH-1 Cobra / Huey 2-blade main rotor "WHOP-WHOP-WHOP" loop:
   * 22 discrete blade-vortex-interaction (BVI) pressure waves (11 Hz blade-pass @ ~330 RPM)
   * with deep aerodynamic bass slap + tail-rotor air wash, zero synthetic synth buzz!
   */
  _buildHeliRotorBuffer(ctx) {
    const sr = ctx.sampleRate;
    const duration = 2.0;
    const len = Math.floor(sr * duration);
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);

    const chops = 22; // 11 Hz = iconic 2-blade Cobra/Huey WHOP-WHOP cadence!
    const period = len / chops;
    const chopLen = Math.floor(sr * 0.088);

    // Subtle continuous air-wash & tail-rotor chop bed (~55 Hz)
    let lpTail = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const white = Math.random() * 2 - 1;
      lpTail = lpTail * 0.78 + white * 0.22;
      const tailMod = 0.65 + 0.35 * Math.sin(2 * Math.PI * 55 * t);
      out[i] = lpTail * 0.22 * tailMod;
    }

    for (let k = 0; k < chops; k++) {
      const jitter = (Math.random() - 0.5) * sr * 0.0012;
      const start = Math.floor(k * period + jitter);
      // Slight alternating blade-1 / blade-2 asymmetry gives unmistakable real rotor character
      const bladeBias = (k % 2 === 0) ? 1.08 : 0.94;
      const amp = (0.88 + Math.random() * 0.20) * bladeBias;
      let airLp = 0;

      for (let j = 0; j < chopLen; j++) {
        const t = j / sr;
        const att = 1 - Math.exp(-t / 0.0045);
        const envBass = att * Math.exp(-t / 0.028);
        const envSlap = att * Math.exp(-t / 0.013);

        const white = Math.random() * 2 - 1;
        airLp = airLp * 0.82 + white * 0.18;

        // Deep rotor blade pressure wave (42 Hz & 86 Hz) + aerodynamic BVI slap whoosh
        const womp = Math.sin(2 * Math.PI * 42 * t) * 1.05 + Math.sin(2 * Math.PI * 86 * t + 0.6) * 0.42;
        const slap = (airLp * 0.95 + Math.sin(2 * Math.PI * 165 * t) * 0.24) * envSlap;
        const idx = ((start + j) % len + len) % len;
        out[idx] += (womp * envBass + slap) * amp;
      }
    }

    // Warm lowpass shaping + soft saturation + DC block + normalize
    let lp = 0, mean = 0;
    for (let i = 0; i < len; i++) {
      lp = lp * 0.70 + out[i] * 0.30;
      out[i] = Math.tanh(lp * 1.55);
      mean += out[i];
    }
    mean /= len;
    let peak = 0.001;
    for (let i = 0; i < len; i++) {
      out[i] -= mean;
      const a = Math.abs(out[i]);
      if (a > peak) peak = a;
    }
    const norm = 0.92 / peak;
    for (let i = 0; i < len; i++) out[i] *= norm;
    return buf;
  }

  /**
   * Seamless 2.0s deep 29L V12 diesel tank engine loop:
   * Built from 72 heavy low-end compression-ignition strokes (36 Hz deep diesel thunder + 18 Hz crank throb)
   * with rich 32/64 Hz sub-bass chest rumble and zero high-pitched buzz.
   */
  _buildTankEngineBuffer(ctx) {
    const sr = ctx.sampleRate;
    const duration = 2.0;
    const len = Math.floor(sr * duration);
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);

    const strokes = 72; // 36 Hz deep heavy V12 diesel exhaust thunder!
    const period = len / strokes;
    const pulseLen = Math.floor(sr * 0.058);

    for (let k = 0; k < strokes; k++) {
      // Heavy 18 Hz crankshaft bank throb every 2nd/6th stroke
      const crankAccent = (k % 6 === 0) ? 1.32 : (k % 2 === 0 ? 1.12 : 0.88);
      const jitter = (Math.random() - 0.5) * sr * 0.0007;
      const start = Math.floor(k * period + jitter);
      const amp = (0.88 + Math.random() * 0.24) * crankAccent;
      let lpNoise = 0;

      for (let j = 0; j < pulseLen; j++) {
        const t = j / sr;
        const att = 1 - Math.exp(-t / 0.0025);
        const envSub = att * Math.exp(-t / 0.028);
        const envKnock = att * Math.exp(-t / 0.009);

        const white = Math.random() * 2 - 1;
        lpNoise = lpNoise * 0.86 + white * 0.14;

        // Massive deep sub-bass V12 exhaust thump (32 Hz & 64 Hz) + warm low diesel compression growl (115 Hz)
        const sub = Math.sin(2 * Math.PI * 32 * t) * 1.15 + Math.sin(2 * Math.PI * 64 * t + 0.4) * 0.62;
        const growl = (Math.sin(2 * Math.PI * 115 * t) * 0.34 + lpNoise * 0.72) * envKnock;
        const idx = ((start + j) % len + len) % len;
        out[idx] += (sub * envSub + growl) * amp;
      }
    }

    // Heavy warm two-pass lowpass smoothing so it stays deep, throaty & chest-shaking, then soft-clip & normalize
    let lp1 = 0, lp2 = 0, mean = 0;
    for (let i = 0; i < len; i++) {
      lp1 = lp1 * 0.88 + out[i] * 0.12;
      lp2 = lp2 * 0.82 + lp1 * 0.18;
      out[i] = Math.tanh(lp2 * 2.1);
      mean += out[i];
    }
    mean /= len;
    let peak = 0.001;
    for (let i = 0; i < len; i++) {
      out[i] -= mean;
      const a = Math.abs(out[i]);
      if (a > peak) peak = a;
    }
    const norm = 0.92 / peak;
    for (let i = 0; i < len; i++) out[i] *= norm;
    return buf;
  }

  /**
   * Seamless 2.0s FRESH dual-track forged-steel rolling cadence (50-ton armored tank):
   * Staggered left & right steel track shoes slapping hard ground + drive-sprocket tooth
   * engagement + dry cast-iron track-pin chatter in 320–3200 Hz (zero muddy lowpass, zero ringing bells!).
   */
  _buildTankTrackBuffer(ctx) {
    const sr = ctx.sampleRate;
    const duration = 2.0;
    const len = Math.floor(sr * duration);
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);

    // Continuous low earth-crushing roadwheel rumble underneath the steel shoes
    let brown = 0;
    for (let i = 0; i < len; i++) {
      brown = (brown + 0.04 * (Math.random() * 2 - 1)) / 1.04;
      out[i] = brown * 0.55;
    }

    // Two slightly out-of-phase heavy steel tracks (left 28 shoes + right 29 shoes over 2.0s)
    // so the rolling cadence sounds organically dual-tracked instead of a robotic metronome!
    const tracks = [
      { count: 28, phase: 0.0, gain: 0.92, pitchBase: 1.0 },
      { count: 29, phase: 0.37, gain: 0.84, pitchBase: 1.07 },
    ];
    const shoeLen = Math.floor(sr * 0.052);

    for (const tr of tracks) {
      const period = len / tr.count;
      for (let k = 0; k < tr.count; k++) {
        const jitter = (Math.random() - 0.5) * sr * 0.0045;
        const start = Math.floor((k + tr.phase) * period + jitter);
        const accent = (k % 4 === 0) ? 1.28 : 1.0; // roadwheel bogie accent
        const amp = (0.72 + Math.random() * 0.42) * tr.gain * accent;
        const p = tr.pitchBase * (0.90 + Math.random() * 0.22);

        let hpPrev = 0, lpNoise = 0;
        for (let j = 0; j < shoeLen; j++) {
          const t = j / sr;
          const att = 1 - Math.exp(-t / 0.00055);
          const envPlate = att * Math.exp(-t / 0.015);
          const envSteel = att * Math.exp(-t / 0.0082);
          const envPin = att * Math.exp(-t / 0.0036);

          const white = Math.random() * 2 - 1;
          lpNoise = lpNoise * 0.35 + white * 0.65;
          const crisp = lpNoise - hpPrev * 0.65;
          hpPrev = lpNoise;

          // Heavy cast-steel pad slap (108 Hz) + inharmonic forged-steel clack modes (360, 745, 1290, 2140 Hz)
          const padThud = Math.sin(2 * Math.PI * 108 * p * t) * 0.62 * envPlate;
          const steelClack = (
            Math.sin(2 * Math.PI * 360 * p * t) * 0.58 +
            Math.sin(2 * Math.PI * 745 * p * t + 0.5) * 0.46 +
            Math.sin(2 * Math.PI * 1290 * p * t + 1.1) * 0.34 +
            Math.sin(2 * Math.PI * 2140 * p * t + 0.2) * 0.22
          ) * envSteel;
          // Sharp sprocket-tooth / track-pin metallic grit click
          const pinSnap = crisp * 0.68 * envPin;

          const idx = ((start + j) % len + len) % len;
          out[idx] += (padThud + steelClack + pinSnap) * amp;
        }
      }
    }

    // Gentle steel bite saturation + DC block + peak normalize (preserve crisp 1–3.2 kHz clank!)
    let mean = 0;
    for (let i = 0; i < len; i++) {
      out[i] = Math.tanh(out[i] * 1.35);
      mean += out[i];
    }
    mean /= len;
    let peak = 0.001;
    for (let i = 0; i < len; i++) {
      out[i] -= mean;
      const a = Math.abs(out[i]);
      if (a > peak) peak = a;
    }
    const norm = 0.92 / peak;
    for (let i = 0; i < len; i++) out[i] *= norm;
    return buf;
  }

  /**
   * Seamless 2.0s FRESH heavy steel track-link clank & tension-creak layer:
   * Pronounced irregular heavy iron link slaps, slack-track bounces, and dry steel-on-steel
   * guide-horn clanks that surge hard when accelerating, braking, or neutral-steering/pivoting!
   */
  _buildTankClankBuffer(ctx) {
    const sr = ctx.sampleRate;
    const duration = 2.0;
    const len = Math.floor(sr * duration);
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);

    const events = 16; // bold, distinct heavy iron clanks (~8/s at cruise, slower at crawl)
    const period = len / events;
    const evLen = Math.floor(sr * 0.078);

    for (let k = 0; k < events; k++) {
      const jitter = (Math.random() - 0.5) * period * 0.42;
      const start = Math.floor((k + 0.5) * period + jitter);
      const amp = 0.72 + Math.random() * 0.45;
      const p = 0.84 + Math.random() * 0.34;
      // Occasional double-bounce clank (slack track link slapping return roller!)
      const bounces = Math.random() < 0.45 ? [0, Math.floor(sr * (0.018 + Math.random() * 0.014))] : [0];

      for (let b = 0; b < bounces.length; b++) {
        const bAmp = b === 0 ? amp : amp * 0.56;
        const bStart = start + bounces[b];
        let prev = 0;
        for (let j = 0; j < evLen; j++) {
          const t = j / sr;
          const att = 1 - Math.exp(-t / 0.0004);
          const envBody = att * Math.exp(-t / 0.019);
          const envRing = att * Math.exp(-t / 0.012);
          const envImpact = att * Math.exp(-t / 0.0038);

          const w = Math.random() * 2 - 1;
          const hp = w - prev * 0.72;
          prev = w;

          // Heavy damped forged-iron clank (inharmonic bar modes, fast decay — zero church-bell sustain!)
          const ironBody = (
            Math.sin(2 * Math.PI * 265 * p * t) * 0.65 +
            Math.sin(2 * Math.PI * 588 * p * t + 0.4) * 0.54
          ) * envBody;
          const ironClank = (
            Math.sin(2 * Math.PI * 1045 * p * t + 0.9) * 0.48 +
            Math.sin(2 * Math.PI * 1680 * p * t + 0.3) * 0.36 +
            Math.sin(2 * Math.PI * 2520 * p * t + 1.4) * 0.24
          ) * envRing;
          const impact = hp * 0.72 * envImpact;

          const idx = ((bStart + j) % len + len) % len;
          out[idx] += (ironBody + ironClank + impact) * bAmp;
        }
      }
    }

    let mean = 0;
    for (let i = 0; i < len; i++) {
      out[i] = Math.tanh(out[i] * 1.45);
      mean += out[i];
    }
    mean /= len;
    let peak = 0.001;
    for (let i = 0; i < len; i++) {
      out[i] -= mean;
      const a = Math.abs(out[i]);
      if (a > peak) peak = a;
    }
    const norm = 0.94 / peak;
    for (let i = 0; i < len; i++) out[i] *= norm;
    return buf;
  }

  /**
   * Procedurally synthesizes a seamless 1.5s looping 2-stroke boxer/moped exhaust sample
   * (84 individual combustion strokes @ 56 Hz / 3,360 RPM) with natural per-stroke firing
   * jitter, tinny expansion-chamber resonance, crankcase thump, and gritty exhaust puff!
   */
  _buildTwoStrokeBuffer(ctx) {
    const sr = ctx.sampleRate;
    const duration = 1.5;
    const len = Math.floor(sr * duration);
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);

    const strokes = 84; // 56 Hz firing rate = authentic Shahed / moped 2-stroke cruise!
    const period = len / strokes;
    const pulseSamples = Math.floor(sr * 0.026);

    for (let k = 0; k < strokes; k++) {
      // Natural cycle-to-cycle 2-stroke firing irregularity (prevents robotic synth buzz!)
      const jitter = (Math.random() - 0.5) * sr * 0.00085;
      const start = Math.floor(k * period + jitter);
      const richPop = Math.random() < 0.14 ? 1.24 : 1.0;
      const amp = (0.80 + Math.random() * 0.36) * richPop;
      const cavityShift = 0.94 + Math.random() * 0.12;
      let prevNoise = 0;

      for (let j = 0; j < pulseSamples; j++) {
        const t = j / sr;
        const attack = 1 - Math.exp(-t / 0.00075);
        const envMain = attack * Math.exp(-t / 0.0044);
        const envLow = attack * Math.exp(-t / 0.0078);
        const envBlast = attack * Math.exp(-t / 0.0034);

        const white = Math.random() * 2 - 1;
        prevNoise = prevNoise * 0.42 + white * 0.58;

        // Tinny 2-stroke expansion-chamber muffler harmonics + crankcase thump + exhaust gas bark
        const muffler =
          Math.sin(2 * Math.PI * 245 * cavityShift * t) * 0.85 +
          Math.sin(2 * Math.PI * 498 * cavityShift * t + 0.4) * 0.56 +
          Math.sin(2 * Math.PI * 845 * cavityShift * t + 1.1) * 0.34;
        const crankcase = Math.sin(2 * Math.PI * 112 * t) * 0.72;
        const sample = (muffler * envMain + crankcase * envLow + prevNoise * 0.62 * envBlast) * amp;

        const idx = ((start + j) % len + len) % len;
        out[idx] += sample;
      }
    }

    // Asymmetric exhaust pipe saturation + DC removal + peak normalization
    let mean = 0;
    for (let i = 0; i < len; i++) {
      const x = out[i];
      out[i] = Math.tanh(x * 1.95 + 0.12 * x * x);
      mean += out[i];
    }
    mean /= len;
    let peak = 0.001;
    for (let i = 0; i < len; i++) {
      out[i] -= mean;
      const a = Math.abs(out[i]);
      if (a > peak) peak = a;
    }
    const norm = 0.92 / peak;
    for (let i = 0; i < len; i++) out[i] *= norm;
    return buf;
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

  /** Supersonic artillery shells arrive silently until impact (kept as a no-op for wire compatibility). */
  playWorldShellWhistle() {}

  playWorldImpact(surface, point, volume, range = 52) {
    this._spatial(point, range, (falloff, pan) => this.playSurfaceImpact(surface, volume * falloff, pan));
  }

  playWorldDrone(point, volume, kind = 'quad_fpv') {
    const range = kind === 'delta_kamikaze' ? 195 : kind === 'hex_fpv' ? 120 : kind === 'spotter' ? 88 : 108;
    this._spatial(point, range, (falloff, pan) => this.playDroneBuzz(volume * falloff, pan, kind));
  }

  playWorldBreak(kind, point, volume) {
    this._spatial(point, 95, (falloff, pan) => this.playPropBreak(kind, volume * falloff, pan));
  }

  playWorldTankTread(point, volume = 0.42) {
    this._spatial(point, 115, (falloff, pan) => this.playTankTread(volume * falloff, pan));
  }

  playWorldHeavyReload(stage = 'ram', point, volume = 0.72, range = 95) {
    this._spatial(point, range, (falloff, pan) => this.playHeavyReloadClank(stage, volume * falloff, pan));
  }

  /**
   * Realistic 3-stage heavy steel gun-breech reload sequence (tank 105mm & 155mm howitzer):
   * - 'open': heavy sliding-wedge breech drops open (dry mechanical KRR-CHAK) + spent brass case drops
   * - 'ram': fresh heavy shell slides smoothly down the chamber (brass-on-steel slide) & seats with a solid THUNK
   * - 'lock': spring-loaded steel breech block slams shut & latches home (authoritative KA-CHUNKK!)
   * Uses tight mechanical gun-action samples & damped steel thuds (zero ringing anvil clanks!).
   */
  playHeavyReloadClank(stage = 'ram', volume = 0.65, pan = null) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = Math.min(0.95, volume);

    if (stage === 'open') {
      // 1. Heavy steel breech block slides open: dry mechanical bolt/breech action + damped stop thud
      const ok = this._playSample('reload', {
        gain: v * 0.78, rate: 0.60, rateJitter: 0.05, highpass: 140, lowpass: 2100,
        dur: 0.24, reverb: 0.14, pan,
      });
      this._burst(ctx, this.pinkBuf, {
        start: now, dur: 0.11, gain: v * 0.36, filterType: 'bandpass', f0: 980, f1: 420, q: 2.4, reverb: 0.10, pan,
      });
      this._punch(ctx, { start: now + 0.03, dur: 0.065, f0: 155, f1: 54, gain: v * 0.42, pan });
      // 2. Spent brass shell casing tumbles onto turret floor (tight damped brass bounce, not a ringing bell)
      this._playSample('tread_clank', {
        gain: v * 0.24, rate: 1.46, rateJitter: 0.08, highpass: 680, lowpass: 2300,
        dur: 0.095, delay: 0.15, reverb: 0.12, pan,
      });
      if (!ok) {
        this._burst(ctx, this.whiteBuf, { start: now, dur: 0.09, gain: v * 0.42, filterType: 'bandpass', f0: 1450, f1: 580, q: 2.6, pan });
      }
    } else if (stage === 'ram') {
      // 1. Heavy brass-on-steel friction slide as loader shoves the shell down the chamber
      this._burst(ctx, this.pinkBuf, {
        start: now, dur: 0.21, gain: v * 0.44, filterType: 'bandpass', f0: 460, f1: 960, q: 2.6, reverb: 0.08, pan,
      });
      // 2. Solid, heavy steel seating THUNK-CLACK when shell rim hits the breech ring!
      const ok = this._playSample('pump', {
        gain: v * 0.82, rate: 0.64, rateJitter: 0.05, highpass: 110, lowpass: 1850,
        dur: 0.19, delay: 0.15, reverb: 0.14, pan,
      });
      this._punch(ctx, { start: now + 0.16, dur: 0.085, f0: 138, f1: 40, gain: v * 0.56, pan });
      if (!ok) {
        this._burst(ctx, this.pinkBuf, { start: now + 0.15, dur: 0.08, gain: v * 0.5, filterType: 'bandpass', f0: 820, f1: 280, q: 2.0, pan });
      }
    } else {
      // 'lock': Heavy vertical steel breech block slams UP & locks shut (KA-CHUNKK! — ready to fire!)
      this._burst(ctx, this.pinkBuf, {
        start: now, dur: 0.075, gain: v * 0.34, filterType: 'bandpass', f0: 420, f1: 1180, q: 2.4, pan,
      });
      const ok1 = this._playSample('reload', {
        gain: v * 0.92, rate: 0.50, rateJitter: 0.04, highpass: 95, lowpass: 2100,
        dur: 0.21, delay: 0.025, reverb: 0.16, pan,
      });
      const ok2 = this._playSample('pump', {
        gain: v * 0.72, rate: 0.56, rateJitter: 0.04, highpass: 100, lowpass: 1500,
        dur: 0.16, delay: 0.06, reverb: 0.14, pan,
      });
      this._punch(ctx, { start: now + 0.04, dur: 0.095, f0: 185, f1: 42, gain: v * 0.64, pan });
      // Crisp mechanical firing-pin / locking-lever latch click right after the slam
      this._burst(ctx, this.whiteBuf, {
        start: now + 0.11, dur: 0.032, gain: v * 0.28, filterType: 'bandpass', f0: 2150, f1: 1100, q: 3.2, pan,
      });
      if (!ok1 && !ok2) {
        this._burst(ctx, this.whiteBuf, { start: now + 0.03, dur: 0.08, gain: v * 0.55, filterType: 'bandpass', f0: 1350, f1: 420, q: 2.2, pan });
      }
    }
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

  playTankTread(volume = 0.45, pan = null) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastTreadTime < 0.14) return;
    this._lastTreadTime = now;

    // Fresh short forged-steel track link impact (for one-off impacts; continuous rolling treads run in updateTanks)
    const v = Math.min(0.65, volume * 0.7);
    this._burst(ctx, this.pinkBuf, { start: now, dur: 0.048, gain: v * 0.55, filterType: 'bandpass', f0: 1450, f1: 680, q: 2.2, pan });
    this._punch(ctx, { start: now, dur: 0.042, f0: 145, f1: 48, gain: v * 0.32, pan });
  }

  _createTankVoice(ctx) {
    const outGain = ctx.createGain();
    outGain.gain.value = 0.0001;

    const distLp = ctx.createBiquadFilter();
    distLp.type = 'lowpass';
    distLp.frequency.value = 3800;

    let panner = null;
    if (ctx.createStereoPanner) {
      panner = ctx.createStereoPanner();
      panner.pan.value = 0;
      distLp.connect(outGain).connect(panner).connect(this.masterGain);
    } else {
      distLp.connect(outGain).connect(this.masterGain);
    }

    // 1. Ultra-deep 29L V12 Diesel Engine Buffer (chest-shaking 32–240 Hz bass!)
    let engineSrc = null, engFilter = null, engGain = null;
    if (this.tankEngineBuf) {
      engineSrc = ctx.createBufferSource();
      engineSrc.buffer = this.tankEngineBuf;
      engineSrc.loop = true;
      engineSrc.playbackRate.value = 0.68;
      engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 180;
      engFilter.Q.value = 1.0;
      engGain = ctx.createGain();
      engGain.gain.value = 0.68;
      engineSrc.connect(engFilter).connect(engGain).connect(distLp);
      engineSrc.start(0, Math.random() * 1.5);
    }

    // 2. Fresh Dual-Track Steel Shoe & Sprocket Rolling Layer (320–3200 Hz, SILENT at 0 speed!)
    let trackSrc = null, trackHp = null, trackFilter = null, trackGain = null;
    if (this.tankTrackBuf) {
      trackSrc = ctx.createBufferSource();
      trackSrc.buffer = this.tankTrackBuf;
      trackSrc.loop = true;
      trackSrc.playbackRate.value = 0.5;
      trackHp = ctx.createBiquadFilter();
      trackHp.type = 'highpass';
      trackHp.frequency.value = 180;
      trackFilter = ctx.createBiquadFilter();
      trackFilter.type = 'lowpass';
      trackFilter.frequency.value = 2600;
      trackFilter.Q.value = 0.9;
      trackGain = ctx.createGain();
      trackGain.gain.value = 0.0001;
      trackSrc.connect(trackHp).connect(trackFilter).connect(trackGain).connect(distLp);
      trackSrc.start(0, Math.random() * 1.5);
    }

    // 3. Fresh Heavy Cast-Iron Track Clank & Pivot-Bite Layer (surges strongly on movement & turns!)
    let clankSrc = null, clankFilter = null, clankGain = null;
    if (this.tankClankBuf) {
      clankSrc = ctx.createBufferSource();
      clankSrc.buffer = this.tankClankBuf;
      clankSrc.loop = true;
      clankSrc.playbackRate.value = 0.5;
      clankFilter = ctx.createBiquadFilter();
      clankFilter.type = 'bandpass';
      clankFilter.frequency.value = 1150;
      clankFilter.Q.value = 0.85;
      clankGain = ctx.createGain();
      clankGain.gain.value = 0.0001;
      clankSrc.connect(clankFilter).connect(clankGain).connect(distLp);
      clankSrc.start(0, Math.random() * 1.5);
    }

    // 4. Subtle hydraulic turret traverse hiss (filtered pink noise only, zero synthetic tone!)
    let turretSrc = null, turretGain = null;
    if (this.pinkBuf) {
      turretSrc = ctx.createBufferSource();
      turretSrc.buffer = this.pinkBuf;
      turretSrc.loop = true;
      const turretFilter = ctx.createBiquadFilter();
      turretFilter.type = 'bandpass';
      turretFilter.frequency.value = 380;
      turretFilter.Q.value = 3.2;
      turretGain = ctx.createGain();
      turretGain.gain.value = 0.0001;
      turretSrc.connect(turretFilter).connect(turretGain).connect(distLp);
      turretSrc.start(0, Math.random() * 0.8);
    }

    return {
      engineSrc, engFilter, engGain,
      trackSrc, trackFilter, trackGain,
      clankSrc, clankFilter, clankGain,
      turretSrc, turretGain,
      distLp, outGain, panner,
    };
  }

  _disposeTankVoice(voice) {
    if (!voice) return;
    try {
      voice.engineSrc?.stop();
      voice.trackSrc?.stop();
      voice.clankSrc?.stop();
      voice.turretSrc?.stop();
      voice.outGain.disconnect();
      voice.panner?.disconnect();
    } catch {}
  }

  silenceTanks() {
    for (const voice of this._tankVoices.values()) {
      this._disposeTankVoice(voice);
    }
    this._tankVoices.clear();
  }

  /**
   * Drives continuous, realistic V12 diesel engine idle/roar, heavy rolling steel track cadence,
   * and subtle hydraulic turret slew for nearby crewed/moving tanks!
   */
  updateTanks(vehicles = [], player = null) {
    const ctx = this.activeContext;
    if (!ctx || !this.listener || !vehicles || !vehicles.length) {
      if (this._tankVoices.size) this.silenceTanks();
      return;
    }

    const now = ctx.currentTime;
    const { position: lPos, matrixWorld } = this.listener;
    const basis = matrixWorld.elements;
    const maxRange = 135;

    const scored = [];
    for (const v of vehicles) {
      if (!v?.alive || v.type !== 'tank') continue;
      const crewed = Boolean(v.occupants?.[0]);
      const speedAbs = Math.abs(v.speed || 0);
      const turnAbs = Math.abs(v.turnRate || 0);
      if (!crewed && speedAbs < 0.25 && turnAbs < 0.02) continue;

      const playerInside = Boolean(player && v.occupants?.includes(player));
      const dx = v.position.x - lPos.x;
      const dy = v.position.y - lPos.y;
      const dz = v.position.z - lPos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (!playerInside && dist >= maxRange) continue;

      const falloff = playerInside
        ? 1.0
        : (1 - (dist / maxRange) ** 2) / (1 + (dist / (maxRange * 0.34)) ** 2);
      const moveRatio = Math.min(1, speedAbs / 13.5 + turnAbs * 0.50);
      const gain = Math.min(0.55, falloff * (playerInside ? 0.44 : 0.36) * (0.55 + moveRatio * 0.45));
      if (gain <= 0.003) continue;

      scored.push({ v, dx, dy, dz, dist, gain, playerInside, speedAbs, turnAbs, moveRatio });
    }

    scored.sort((a, b) => b.gain - a.gain);
    const activeList = scored.slice(0, 4);
    const keep = new Set(activeList.map(item => item.v));

    for (const [tank, voice] of this._tankVoices) {
      if (!keep.has(tank)) {
        this._disposeTankVoice(voice);
        this._tankVoices.delete(tank);
      }
    }

    for (const item of activeList) {
      const { v, dx, dy, dz, dist, gain, playerInside, speedAbs, turnAbs, moveRatio } = item;
      let voice = this._tankVoices.get(v);
      if (!voice) {
        voice = this._createTankVoice(ctx);
        this._tankVoices.set(v, voice);
      }

      // Live engine load uses preserved activeThrottle so pressing W revs the diesel immediately!
      const throttleAbs = Math.abs(v.activeThrottle || 0);
      const load = Math.min(1.25, throttleAbs * 0.65 + moveRatio * 0.65);

      if (voice.engineSrc) {
        const rpmRate = 0.64 + load * 0.48; // ultra-deep chest-shaking V12 idle -> massive diesel roar!
        voice.engineSrc.playbackRate.setTargetAtTime(rpmRate, now, 0.09);
        voice.engFilter.frequency.setTargetAtTime(140 + load * 195, now, 0.10);
        voice.engGain.gain.setTargetAtTime(0.66 + load * 0.34, now, 0.09);
      }

      // Fresh dual-track steel rolling cadence & heavy iron link clanks (STRICTLY silent at 0 speed!)
      const rolling = moveRatio > 0.025;
      const trackRate = Math.max(0.36, Math.min(1.48, 0.38 + speedAbs * 0.075 + turnAbs * 0.34));
      if (voice.trackSrc) {
        const trackLevel = rolling ? Math.min(0.76, 0.18 + moveRatio * 0.58) : 0.0001;
        voice.trackGain.gain.setTargetAtTime(trackLevel, now, 0.06);
        voice.trackSrc.playbackRate.setTargetAtTime(trackRate, now, 0.06);
        voice.trackFilter.frequency.setTargetAtTime(1550 + moveRatio * 1850, now, 0.07);
      }
      if (voice.clankSrc) {
        // Turning / pivoting & accelerating torque bites the iron links harder!
        const bite = Math.min(1.25, moveRatio * 0.72 + turnAbs * 0.65 + throttleAbs * 0.25);
        const clankLevel = rolling ? Math.min(0.84, 0.24 + bite * 0.54) : 0.0001;
        voice.clankGain.gain.setTargetAtTime(clankLevel, now, 0.055);
        voice.clankSrc.playbackRate.setTargetAtTime(Math.max(0.40, Math.min(1.52, trackRate * 0.96)), now, 0.06);
        voice.clankFilter.frequency.setTargetAtTime(980 + bite * 620, now, 0.07);
      }

      // Subtle hydraulic turret slew hiss (only inside tank while actively rotating!)
      if (voice.turretGain) {
        let yawErr = (v.targetTurretYaw ?? 0) - (v.turretYaw ?? 0);
        yawErr = Math.atan2(Math.sin(yawErr), Math.cos(yawErr));
        const slewing = playerInside && Math.abs(yawErr) > 0.04;
        voice.turretGain.gain.setTargetAtTime(slewing ? 0.055 : 0.0001, now, 0.06);
      }

      // Distance air absorption lowpass (open up close so forged-steel tread clanks cut through cleanly!)
      const lp = playerInside ? 3600 : Math.max(280, 3600 / (1 + dist * 0.025));
      voice.distLp.frequency.setTargetAtTime(lp, now, 0.08);

      if (voice.panner) {
        const pan = playerInside || dist < 1.5
          ? 0
          : Math.max(-0.88, Math.min(0.88, (basis[0] * dx + basis[1] * dy + basis[2] * dz) / dist));
        voice.panner.pan.setTargetAtTime(pan, now, 0.05);
      }

      voice.outGain.gain.setTargetAtTime(gain, now, 0.07);
    }
  }

  _createHeliVoice(ctx) {
    const outGain = ctx.createGain();
    outGain.gain.value = 0.0001;

    const distLp = ctx.createBiquadFilter();
    distLp.type = 'lowpass';
    distLp.frequency.value = 2600;

    let panner = null;
    if (ctx.createStereoPanner) {
      panner = ctx.createStereoPanner();
      panner.pan.value = 0;
      distLp.connect(outGain).connect(panner).connect(this.masterGain);
    } else {
      distLp.connect(outGain).connect(this.masterGain);
    }

    // 1. AH-1 Cobra 2-blade main rotor "WHOP-WHOP-WHOP" loop
    let rotorSrc = null, rotorFilter = null, rotorGain = null;
    if (this.heliRotorBuf) {
      rotorSrc = ctx.createBufferSource();
      rotorSrc.buffer = this.heliRotorBuf;
      rotorSrc.loop = true;
      rotorSrc.playbackRate.value = 0.9;
      rotorFilter = ctx.createBiquadFilter();
      rotorFilter.type = 'lowpass';
      rotorFilter.frequency.value = 680;
      rotorFilter.Q.value = 1.0;
      rotorGain = ctx.createGain();
      rotorGain.gain.value = 0.85;
      rotorSrc.connect(rotorFilter).connect(rotorGain).connect(distLp);
      rotorSrc.start(0, Math.random() * 1.5);
    }

    // 2. Turboshaft jet turbine whine (airy bandpass pink noise, heavily muted inside cockpit!)
    let turbineSrc = null, turbineFilter = null, turbineGain = null;
    if (this.pinkBuf) {
      turbineSrc = ctx.createBufferSource();
      turbineSrc.buffer = this.pinkBuf;
      turbineSrc.loop = true;
      turbineFilter = ctx.createBiquadFilter();
      turbineFilter.type = 'bandpass';
      turbineFilter.frequency.value = 1480;
      turbineFilter.Q.value = 3.6;
      turbineGain = ctx.createGain();
      turbineGain.gain.value = 0.08;
      turbineSrc.connect(turbineFilter).connect(turbineGain).connect(distLp);
      turbineSrc.start(0, Math.random() * 0.8);
    }

    return {
      rotorSrc, rotorFilter, rotorGain,
      turbineSrc, turbineFilter, turbineGain,
      distLp, outGain, panner,
    };
  }

  _disposeHeliVoice(voice) {
    if (!voice) return;
    try {
      voice.rotorSrc?.stop();
      voice.turbineSrc?.stop();
      voice.outGain.disconnect();
      voice.panner?.disconnect();
    } catch {}
  }

  silenceHelicopters() {
    for (const voice of this._heliVoices.values()) {
      this._disposeHeliVoice(voice);
    }
    this._heliVoices.clear();
  }

  /**
   * Drives continuous, realistic 2-blade Cobra chopper WHOP-WHOP + turbine audio
   * with 3D Doppler externally and heavily muted headset/canopy acoustics inside the cockpit!
   */
  updateHelicopters(vehicles = [], player = null) {
    const ctx = this.activeContext;
    if (!ctx || !this.listener || !vehicles || !vehicles.length) {
      if (this._heliVoices.size) this.silenceHelicopters();
      return;
    }

    const now = ctx.currentTime;
    const { position: lPos, matrixWorld } = this.listener;
    const basis = matrixWorld.elements;
    const maxRange = 245;

    const scored = [];
    for (const v of vehicles) {
      if (!v || v.type !== 'helicopter' || (!v.alive && !v.falling)) continue;
      const rotorSpd = v.rotorSpeed || 0;
      const piloted = Boolean(v.occupants?.[0]);
      if (!piloted && !v.falling && rotorSpd < 2.2) continue;

      const playerInside = Boolean(player && !player.activeDrone && v.occupants?.includes(player));
      const dx = v.position.x - lPos.x;
      const dy = v.position.y - lPos.y;
      const dz = v.position.z - lPos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (!playerInside && dist >= maxRange) continue;

      const spool = Math.max(0, Math.min(1, (rotorSpd - 1.5) / 23.5));
      const falloff = playerInside
        ? 1.0
        : (1 - (dist / maxRange) ** 2) / (1 + (dist / (maxRange * 0.36)) ** 2);
      // Muted inside armored cockpit + pilot helmet; big unmistakable chopper thump externally!
      const baseVol = playerInside ? 0.16 : 0.44;
      const gain = Math.min(0.48, falloff * baseVol * (0.18 + spool * 0.82));
      if (gain <= 0.002) continue;

      scored.push({ v, dx, dy, dz, dist, gain, playerInside, spool });
    }

    scored.sort((a, b) => b.gain - a.gain);
    const activeList = scored.slice(0, 4);
    const keep = new Set(activeList.map(item => item.v));

    for (const [heli, voice] of this._heliVoices) {
      if (!keep.has(heli)) {
        this._disposeHeliVoice(voice);
        this._heliVoices.delete(heli);
      }
    }

    for (const item of activeList) {
      const { v, dx, dy, dz, dist, gain, playerInside, spool } = item;
      let voice = this._heliVoices.get(v);
      if (!voice) {
        voice = this._createHeliVoice(ctx);
        this._heliVoices.set(v, voice);
      }

      const speed = v.velocity ? Math.hypot(v.velocity.x, v.velocity.y, v.velocity.z) : 0;
      const bankLoad = Math.abs(v.visualRoll || 0) * 0.18 + Math.abs(v.visualPitch || 0) * 0.12;

      let doppler = 1.0;
      if (!playerInside && dist > 2.0 && v.velocity) {
        const radialVel = -(dx * v.velocity.x + dy * v.velocity.y + dz * v.velocity.z) / dist;
        doppler = Math.max(0.80, Math.min(1.26, 343 / Math.max(220, 343 - radialVel)));
      }

      // Main 2-blade rotor rate scales from lazy idle spool-up to full 330 RPM + dive/bank blade slap!
      if (voice.rotorSrc) {
        const rotorRate = Math.max(0.28, Math.min(1.42, (0.30 + spool * 0.72 + Math.min(0.14, speed * 0.0045)) * doppler));
        voice.rotorSrc.playbackRate.setTargetAtTime(rotorRate, now, 0.08);
        const rLp = playerInside
          ? 240 + bankLoad * 90
          : Math.min(1250, 420 + spool * 460 + bankLoad * 380 + speed * 8);
        voice.rotorFilter.frequency.setTargetAtTime(rLp, now, 0.08);
        voice.rotorGain.gain.setTargetAtTime(playerInside ? 0.92 : 0.85 + bankLoad * 0.3, now, 0.08);
      }

      // Turboshaft jet whine (very quiet & muffled inside cockpit; audible externally up close!)
      if (voice.turbineGain) {
        const tGain = playerInside ? 0.025 + spool * 0.02 : 0.03 + spool * 0.11;
        voice.turbineGain.gain.setTargetAtTime(tGain, now, 0.09);
        voice.turbineFilter.frequency.setTargetAtTime((1150 + spool * 720 + speed * 12) * doppler, now, 0.08);
      }

      // Inside cockpit: deep muffled pilot-headset canopy lowpass (~340 Hz)!
      // Outside: crisp close-up blade slap muffling smoothly into distant rolling WHOP-WHOP!
      const lp = playerInside
        ? 340
        : Math.max(220, 2600 / (1 + dist * 0.022));
      voice.distLp.frequency.setTargetAtTime(lp, now, 0.08);

      if (voice.panner) {
        const pan = playerInside || dist < 2.0
          ? 0
          : Math.max(-0.88, Math.min(0.88, (basis[0] * dx + basis[1] * dy + basis[2] * dz) / dist));
        voice.panner.pan.setTargetAtTime(pan, now, 0.05);
      }

      voice.outGain.gain.setTargetAtTime(gain, now, 0.07);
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
    const ok = this._playSample('explosion_far', {
      gain: v * 0.92,
      rate: 0.44 + Math.random() * 0.14,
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

  playShot(weaponId = 'rifle', volume = 0.52, pan = null, distance = 0) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    const clock = pan === null ? '_lastShotTime' : '_lastRemoteShotTime';
    if (now - this[clock] < 0.038) return;
    this[clock] = now;

    const isRemote = pan !== null;
    const lpRemote = isRemote ? Math.max(850, 7500 / (1 + distance * 0.028)) : null;
    const v = isRemote ? Math.min(1.0, volume * 1.45) : Math.min(1.05, volume * 1.3);

    if (weaponId === 'tank_cannon') {
      // Massive, crisp 105mm tank gun boom (breech/shell clanks happen cleanly during the 3-stage reload!)
      const key = Math.random() < 0.65 ? 'cannon' : 'cannon_alt';
      const ok = this._playSample(key, { gain: v * 1.25, rate: 0.86, rateJitter: 0.06, lowpass: lpRemote, distort: !isRemote || distance < 90, reverb: 0.68, pan });
      this._punch(ctx, { start: now, dur: 0.46, f0: 108, f1: 20, gain: v * 0.96, distort: !isRemote || distance < 90, pan });
      if (!isRemote) {
        // Immediate sharp muzzle blast crack + heavy hull recoil thump
        this._burst(ctx, this.pinkBuf, { start: now, dur: 0.16, gain: v * 0.55, filterType: 'bandpass', f0: 920, f1: 210, q: 0.9, distort: true, reverb: 0.35 });
      }
      if (!ok) {
        this._burst(ctx, this.pinkBuf, { start: now, dur: 0.32, gain: v * 0.95, filterType: 'lowpass', f0: 1150, f1: 180, distort: true, reverb: 0.65, pan });
      }
      return;
    }

    if (weaponId === 'sniper' || weaponId === 'anti_tank_rifle') {
      const rate = weaponId === 'anti_tank_rifle' ? 0.76 : 0.96;
      const ok = this._playSample('sniper', { gain: v * 1.18, rate, rateJitter: 0.05, lowpass: lpRemote, distort: true, reverb: 0.65, pan });
      this._punch(ctx, { start: now, dur: 0.22, f0: 145, f1: 26, gain: v * 0.72, distort: true, pan });
      if (!ok) {
        this._burst(ctx, this.whiteBuf, { start: now, dur: 0.12, gain: v * 1.1, filterType: 'highpass', f0: 1400, f1: 420, distort: true, reverb: 0.7, pan });
      }
      return;
    }

    if (weaponId === 'shotgun') {
      const ok = this._playSample('shotgun', { gain: v * 1.2, rate: 0.94, rateJitter: 0.06, lowpass: lpRemote, distort: true, reverb: 0.55, pan });
      this._punch(ctx, { start: now, dur: 0.22, f0: 138, f1: 26, gain: v * 0.78, distort: true, pan });
      if (!isRemote) this._playSample('pump', { gain: v * 0.58, rate: 1.0, rateJitter: 0.04, delay: 0.22 });
      if (!ok) {
        this._burst(ctx, this.pinkBuf, { start: now, dur: 0.22, gain: v * 1.0, filterType: 'lowpass', f0: 2100, f1: 220, distort: true, pan });
      }
      return;
    }

    if (weaponId === 'smg') {
      const ok = this._playSample('smg', { gain: v * 0.95, rate: 1.06, rateJitter: 0.08, lowpass: lpRemote, distort: true, reverb: 0.3, dur: 0.28, pan });
      if (!ok) {
        this._burst(ctx, this.whiteBuf, { start: now, dur: 0.06, gain: v * 0.85, filterType: 'bandpass', f0: 2100, f1: 680, distort: true, pan });
      }
      return;
    }

    if (weaponId === 'minigun' || weaponId === 'heavy_mg') {
      const ok = this._playSample('minigun', { gain: v * 0.92, rate: 1.14, rateJitter: 0.1, lowpass: lpRemote, distort: true, reverb: 0.28, dur: 0.16, pan });
      this._punch(ctx, { start: now, dur: 0.05, f0: 130, f1: 42, gain: v * 0.42, type: 'sawtooth', distort: true, pan });
      if (!ok) {
        this._burst(ctx, this.pinkBuf, { start: now, dur: 0.06, gain: v * 0.8, filterType: 'bandpass', f0: 1600, f1: 400, distort: true, pan });
      }
      return;
    }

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

    // Default Assault Rifle: ONE single crisp, punchy military rifle report per shot!
    // (Trim rifle.ogg strictly to 0.085s so only the first single crack plays, never the burst tail.)
    const okSnap = this._playSample('rifle_snap', {
      gain: v * 0.78, rate: 0.94, rateJitter: 0.055, lowpass: lpRemote,
      distort: true, reverb: isRemote ? 0.44 : 0.24, dur: 0.28, pan,
    });
    const okBody = this._playSample('sniper', {
      gain: v * 0.54, rate: 1.44, rateJitter: 0.05, highpass: 140, lowpass: lpRemote || 5200,
      distort: true, reverb: isRemote ? 0.48 : 0.26, dur: 0.21, pan,
    });
    const okCrack = this._playSample('rifle', {
      gain: v * 0.52, rate: 1.02, rateJitter: 0.05, lowpass: lpRemote,
      reverb: 0.14, dur: 0.085, pan,
    });
    this._punch(ctx, { start: now, dur: 0.075, f0: 168, f1: 44, gain: v * 0.44, distort: true, pan });
    if (!okSnap && !okBody && !okCrack) {
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.055, gain: v * 1.05, filterType: 'highpass', f0: 2100, f1: 750, distort: true, reverb: 0.45, pan });
    }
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

  playExplosion(volume = 0.78, pan = null, distance = 0) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastExplosionTime < 0.05) return;
    this._lastExplosionTime = now;

    // Distant artillery/drone/rocket impacts (>95m) OR any ground impact heard from inside a muted
    // helicopter cockpit: real recorded distant explosion_far.ogg through a steep 24 dB/oct lowpass
    // for an authentic dull bass thump (ZERO synthetic sine-sweep pitch drops or harsh distortion!).
    const muffledImpact = distance > 95 || (this.inCockpit && distance > 18);
    if (muffledImpact) {
      const thumpGain = this.inCockpit
        ? Math.min(0.75, volume * 1.05)
        : Math.min(0.72, volume * 1.02);
      if (thumpGain <= 0.008) return;
      const lp = this.inCockpit
        ? Math.max(135, 250 / (1 + distance * 0.004))
        : Math.max(125, 265 - Math.max(0, distance - 95) * 0.28);
      const ok = this._playSample('explosion_far', {
        gain: thumpGain,
        rate: 0.90,
        rateJitter: 0.07,
        lowpass: lp,
        steepLowpass: true,
        distort: false,
        reverb: 0.45,
        dur: 2.3,
        pan,
      });
      if (!ok) {
        this._burst(ctx, this.brownBuf, { start: now, dur: 0.55, gain: thumpGain * 0.65, filterType: 'lowpass', f0: lp, f1: 55, distort: false, reverb: 0.42, pan });
      }
      return;
    }

    const v = Math.min(1.45, volume * 1.35);
    const farMid = distance > 55;
    const huge = volume >= 0.95 && !farMid;
    const key = farMid ? 'explosion_far' : (Math.random() < 0.65 ? 'explosion_close' : 'grenade_blast');
    const lp = distance > 30 ? Math.max(240, 3800 / (1 + distance * 0.05)) : null;
    // Never overdrive distant explosions through driveBus (that re-generates harsh crisp highs after lowpass!)
    const distort = !farMid;
    const ok = this._playSample(key, {
      gain: v * (farMid ? 0.92 : huge ? 1.38 : 1.22),
      rate: farMid ? 0.88 : huge ? 0.82 : 0.95,
      rateJitter: 0.09,
      lowpass: lp,
      steepLowpass: farMid,
      distort,
      reverb: farMid ? 0.56 : huge ? 0.92 : 0.75,
      pan,
    });
    if (huge) {
      // Secondary deep thunderous shockwave layer for artillery, tank/heli crashes & shot-down drones
      this._playSample('explosion_far', {
        gain: v * 0.95,
        rate: 0.72,
        rateJitter: 0.06,
        lowpass: 920,
        distort: false,
        reverb: 0.95,
        delay: 0.035,
        pan,
      });
    }
    // Deep sub-bass concussion only on close-up blasts (keep mid/far blasts 100% real recorded thump!)
    if (!farMid) {
      this._punch(ctx, { start: now, dur: huge ? 0.72 : 0.52, f0: huge ? 102 : 95, f1: 20, gain: v * (huge ? 0.88 : 0.72), distort, pan });
    }
    if (!ok) {
      if (!farMid) this._burst(ctx, this.whiteBuf, { start: now, dur: huge ? 0.22 : 0.16, gain: v * 1.1, filterType: 'bandpass', f0: 1850, f1: 240, distort: true, reverb: 0.7, pan });
      this._burst(ctx, this.brownBuf, { start: now + 0.02, dur: huge ? 1.25 : 0.95, gain: v * (farMid ? 0.65 : 1.2), filterType: 'lowpass', f0: lp || 640, f1: 54, distort, reverb: 0.7, pan });
    }
  }

  playMetalClank(volume = 0.45, pan = null) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastClankTime < 0.075) return;
    this._lastClankTime = now;

    const v = Math.min(0.68, volume * 0.68);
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

  _createDroneVoice(ctx, kind) {
    const isDelta = kind === 'delta_kamikaze';
    const isHex = kind === 'hex_fpv';
    const isSpotter = kind === 'spotter';

    const outGain = ctx.createGain();
    outGain.gain.value = 0.0001;

    const filter = ctx.createBiquadFilter();
    filter.type = isDelta ? 'lowpass' : 'bandpass';
    filter.frequency.value = isDelta ? 620 : isHex ? 760 : isSpotter ? 920 : 1280;
    filter.Q.value = isDelta ? 2.1 : 1.35;

    const distLp = ctx.createBiquadFilter();
    distLp.type = 'lowpass';
    distLp.frequency.value = 5200;

    let panner = null;
    if (ctx.createStereoPanner) {
      panner = ctx.createStereoPanner();
      panner.pan.value = 0;
      filter.connect(distLp).connect(outGain).connect(panner).connect(this.masterGain);
    } else {
      filter.connect(distLp).connect(outGain).connect(this.masterGain);
    }

    const oscs = [];
    let engineSrc = null;
    let noiseSrc = null;
    let noiseFilter = null;

    if (isDelta && this.twoStrokeBuf) {
      // Authentic 2-stroke boxer / moped / Shahed engine loop played at dynamic RPM & Doppler!
      engineSrc = ctx.createBufferSource();
      engineSrc.buffer = this.twoStrokeBuf;
      engineSrc.loop = true;
      engineSrc.playbackRate.value = 1.0;

      // Nasal 2-stroke muffler body resonance + raspy exhaust presence
      const mufflerPeak = ctx.createBiquadFilter();
      mufflerPeak.type = 'peaking';
      mufflerPeak.frequency.value = 265;
      mufflerPeak.Q.value = 1.6;
      mufflerPeak.gain.value = 5.5;

      const raspPeak = ctx.createBiquadFilter();
      raspPeak.type = 'peaking';
      raspPeak.frequency.value = 760;
      raspPeak.Q.value = 1.4;
      raspPeak.gain.value = 3.2;

      filter.type = 'lowpass';
      filter.frequency.value = 1450;
      filter.Q.value = 1.1;

      engineSrc.connect(mufflerPeak).connect(raspPeak).connect(filter);
      engineSrc.start(0, Math.random() * 1.2);
    } else {
      // Realistic electric multirotor: slightly detuned multi-prop harmonics beating together!
      const base = isHex ? 235 : isSpotter ? 295 : 355;
      const ratios = [
        { type: 'sawtooth', mult: 1.0, gain: 0.36 },
        { type: 'sawtooth', mult: 1.024, gain: 0.34 }, // propeller phase beat / chorus!
        { type: 'triangle', mult: 1.985, gain: 0.24 },
        { type: 'sawtooth', mult: 3.01, gain: 0.14 },
      ];
      for (const r of ratios) {
        const osc = ctx.createOscillator();
        osc.type = r.type;
        osc.frequency.value = base * r.mult;
        const g = ctx.createGain();
        g.gain.value = r.gain;
        osc.connect(g).connect(filter);
        osc.start();
        oscs.push({ osc, mult: r.mult });
      }
    }

    // Continuous propeller air-wash / blade chop noise layer
    if (this.whiteBuf && this.pinkBuf) {
      noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = isDelta ? this.pinkBuf : this.whiteBuf;
      noiseSrc.loop = true;
      noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.value = isDelta ? 480 : isHex ? 1150 : 1850;
      noiseFilter.Q.value = isDelta ? 1.5 : 2.6;
      const noiseGain = ctx.createGain();
      noiseGain.gain.value = isDelta ? 0.16 : 0.22;
      noiseSrc.connect(noiseFilter).connect(noiseGain).connect(distLp);
      noiseSrc.start();
    }

    return { kind, oscs, engineSrc, noiseSrc, noiseFilter, filter, distLp, outGain, panner };
  }

  _disposeDroneVoice(voice) {
    if (!voice) return;
    try {
      for (const { osc } of voice.oscs) osc.stop();
      voice.engineSrc?.stop();
      voice.noiseSrc?.stop();
      voice.outGain.disconnect();
      voice.panner?.disconnect();
    } catch {}
  }

  silenceDrones() {
    for (const voice of this._droneVoices.values()) {
      this._disposeDroneVoice(voice);
    }
    this._droneVoices.clear();
  }

  /**
   * Drives continuous, Doppler-shifted 3D spatial voices for all live drones.
   * World spatialization uses the active listener (operator's ears while piloting),
   * plus a subtle muffled cockpit-telemetry hum for the player's own piloted drone!
   */
  updateDrones(drones = [], player = null) {
    const ctx = this.activeContext;
    if (!ctx || !this.listener || !drones || !drones.length) {
      if (this._droneVoices.size) this.silenceDrones();
      return;
    }

    const now = ctx.currentTime;
    const { position: lPos, matrixWorld } = this.listener;
    const basis = matrixWorld.elements;

    // Pick up to 6 loudest/closest live drones to synthesize simultaneously (zero audio clutter!)
    const scored = [];
    for (const d of drones) {
      if (!d?.alive) continue;
      const isOwned = Boolean(player && d.operator === player);
      const isDelta = d.kind === 'delta_kamikaze';
      const isHex = d.kind === 'hex_fpv';
      const isSpotter = d.kind === 'spotter';
      const range = isDelta ? 195 : isHex ? 120 : isSpotter ? 88 : 108;

      const dx = d.position.x - lPos.x;
      const dy = d.position.y - lPos.y;
      const dz = d.position.z - lPos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist >= range) continue;

      const worldFalloff = (1 - (dist / range) ** 2) / (1 + (dist / (range * 0.36)) ** 2);
      const baseVol = isDelta ? 0.36 : isHex ? 0.26 : isSpotter ? 0.18 : 0.28;
      // Pure operator-ear spatialization: your drone roars on launch and fades naturally as it flies away!
      const gain = Math.min(0.42, worldFalloff * baseVol);
      if (gain <= 0.002) continue;

      scored.push({ d, dx, dy, dz, dist, gain, isDelta, isHex, isSpotter });
    }

    scored.sort((a, b) => b.gain - a.gain);
    const activeList = scored.slice(0, 6);
    const keep = new Set(activeList.map(item => item.d));

    for (const [drone, voice] of this._droneVoices) {
      if (!keep.has(drone)) {
        this._disposeDroneVoice(voice);
        this._droneVoices.delete(drone);
      }
    }

    for (const item of activeList) {
      const { d, dx, dy, dz, dist, gain, isDelta, isHex, isSpotter } = item;
      let voice = this._droneVoices.get(d);
      if (!voice || voice.kind !== d.kind) {
        if (voice) this._disposeDroneVoice(voice);
        voice = this._createDroneVoice(ctx, d.kind);
        this._droneVoices.set(d, voice);
      }

      const speed = d.velocity ? Math.hypot(d.velocity.x, d.velocity.y, d.velocity.z) : 12;
      const boost = d.boostRemaining > 0 ? 1.24 : 1.0;
      const diveFactor = d.velocity ? Math.max(0, -d.velocity.y) * 0.012 : 0;

      // Physical 3D Doppler shift (approaching drone pitches higher, receding drops in pitch!)
      let doppler = 1.0;
      if (dist > 1.0 && d.velocity) {
        const radialVel = -(dx * d.velocity.x + dy * d.velocity.y + dz * d.velocity.z) / dist;
        doppler = Math.max(0.78, Math.min(1.32, 343 / Math.max(220, 343 - radialVel)));
      }

      if (voice.engineSrc) {
        // Real 2-stroke engine RPM tracks airspeed, dive, boost & Doppler shift!
        const rpmRate = Math.max(0.65, Math.min(1.65, (0.76 + Math.min(0.42, speed * 0.0125) + diveFactor * 0.28) * boost * doppler));
        voice.engineSrc.playbackRate.setTargetAtTime(rpmRate, now, 0.05);
        if (voice.filter) {
          voice.filter.frequency.setTargetAtTime(Math.min(2400, 920 + speed * 26 + diveFactor * 380), now, 0.05);
        }
        if (voice.noiseFilter) {
          voice.noiseFilter.frequency.setTargetAtTime(420 + speed * 11, now, 0.05);
        }
      } else {
        const targetBaseHz = isHex
          ? (215 + Math.min(200, speed * 7.2) + diveFactor * 35) * boost * doppler
          : isSpotter
            ? (280 + Math.min(165, speed * 6.0)) * boost * doppler
            : (325 + Math.min(320, speed * 9.5) + diveFactor * 55) * boost * doppler;

        for (const { osc, mult } of voice.oscs) {
          osc.frequency.setTargetAtTime(Math.max(30, targetBaseHz * mult), now, 0.045);
        }
        if (voice.filter) {
          voice.filter.frequency.setTargetAtTime(Math.min(3200, targetBaseHz * 2.4), now, 0.05);
        }
        if (voice.noiseFilter) {
          voice.noiseFilter.frequency.setTargetAtTime(Math.min(4800, targetBaseHz * 3.6), now, 0.05);
        }
      }

      // Distance air-absorption lowpass (muffles far 2-stroke drones into an ominous distant moped hum!)
      const airLp = Math.max(260, (isDelta ? 2400 : 5400) / (1 + dist * 0.025));
      voice.distLp.frequency.setTargetAtTime(airLp, now, 0.06);

      if (voice.panner) {
        const side = dist > 1.5
          ? (basis[0] * dx + basis[1] * dy + basis[2] * dz) / dist
          : 0;
        const pan = Math.max(-0.88, Math.min(0.88, side));
        voice.panner.pan.setTargetAtTime(pan, now, 0.04);
      }

      voice.outGain.gain.setTargetAtTime(gain, now, 0.05);
    }
  }

  playDroneBuzz(volume = 0.12, pan = null, kind = 'quad_fpv') {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastDroneBuzzTime < 0.11) return;
    this._lastDroneBuzzTime = now;
    const v = Math.min(0.24, volume);
    const isDelta = kind === 'delta_kamikaze';
    const f0 = isDelta ? 92 : 365;
    this._punch(ctx, { start: now, dur: 0.13, f0, f1: f0 * 1.03, gain: v * 0.55, type: 'sawtooth', pan });
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.12, gain: v * 0.42, filterType: 'bandpass', f0: isDelta ? 540 : 1650, q: 2.4, pan });
  }

  playPropBreak(kind = 'wood', volume = 0.42, pan = null) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (kind === 'rock' || kind === 'wall') {
      this._playSample('explosion_far', { gain: volume * 0.75, rate: 1.35, lowpass: 1200, dur: 0.5, pan });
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

  playReload() {
    if (!this._playSample('reload', { gain: 0.82, rate: 1.0, rateJitter: 0.04 })) {
      const ctx = this.activeContext;
      if (!ctx) return;
      const now = ctx.currentTime;
      this._burst(ctx, this.whiteBuf, { start: now, dur: 0.045, gain: 0.3, filterType: 'bandpass', f0: 2800, f1: 1300, q: 2.6 });
    }
  }

  playHit(isKill = false, isShield = false, isHeadshot = false) {
    const ctx = this.activeContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    // Gritty tactical ballistic thud / steel plate crack (zero 8-bit tones!)
    this._burst(ctx, this.whiteBuf, { start: now, dur: 0.032, gain: 0.28, filterType: 'bandpass', f0: isShield ? 3600 : isHeadshot ? 5100 : 1800, f1: 520, q: 1.8, distort: true });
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

  playChime(high = true) {
    this._playSample(high ? 'pump' : 'clank1', { gain: 0.55, rate: high ? 1.05 : 0.72, dur: 0.35 });
  }
}
