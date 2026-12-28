/**
 * Layered procedural WebAudio synthesizer for punchy, satisfying SFX:
 * Distinct guns (rifle, SMG, shotgun, sniper, minigun, grenade launcher, rockets),
 * deep sub-bass explosions, grenade bounces, reloads, footsteps/hops, vehicle locks, and kill confirms.
 */
export class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this._noiseBuffer = null;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this._noiseBuffer && this.ctx) {
      const len = this.ctx.sampleRate * 1.0;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuffer = buf;
    }
    return this.ctx;
  }

  _noise(ctx, duration, filterType, freqStart, freqEnd, gainStart, startTime = ctx.currentTime, q = 1.0) {
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freqStart, startTime);
    if (freqEnd && freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + duration);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainStart, startTime);
    g.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  _tone(ctx, type, freqStart, freqEnd, duration, gainStart, startTime = ctx.currentTime) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, startTime);
    if (freqEnd && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + duration);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainStart, startTime);
    g.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);
    osc.connect(g).connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  playShot(weaponId = 'rifle', volume = 0.26) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = Math.min(0.6, volume);

    if (weaponId === 'sniper') {
      // Thunderous rifle crack + supersonic whip + deep punch
      this._tone(ctx, 'sawtooth', 260, 42, 0.22, v * 0.9, now);
      this._noise(ctx, 0.34, 'bandpass', 2400, 380, v * 1.15, now, 0.8);
      this._noise(ctx, 0.06, 'highpass', 3200, 1400, v * 0.9, now, 1.0);
      this._tone(ctx, 'triangle', 920, 220, 0.07, v * 0.3, now + 0.015);
      return;
    }

    if (weaponId === 'shotgun') {
      // Heavy booming blast + gritty spray + quick pump rack
      this._tone(ctx, 'sine', 165, 34, 0.22, v * 1.15, now);
      this._noise(ctx, 0.26, 'lowpass', 1800, 240, v * 1.1, now, 0.7);
      this._noise(ctx, 0.09, 'bandpass', 3200, 900, v * 0.65, now, 1.2);
      // Subtle pump click
      this._noise(ctx, 0.04, 'bandpass', 2400, 1800, v * 0.22, now + 0.24, 3.0);
      return;
    }

    if (weaponId === 'smg') {
      // Tight rapid tactical pop
      this._tone(ctx, 'triangle', 320, 95, 0.065, v * 0.55, now);
      this._noise(ctx, 0.075, 'bandpass', 2800, 900, v * 0.72, now, 1.2);
      return;
    }

    if (weaponId === 'minigun') {
      // Rotary brrrt punch + metallic whir transient
      this._tone(ctx, 'sawtooth', 180, 68, 0.055, v * 0.65, now);
      this._noise(ctx, 0.06, 'bandpass', 2100, 700, v * 0.68, now, 1.4);
      return;
    }

    if (weaponId === 'grenade_launcher') {
      // Classic hollow metallic "THOOMP!"
      this._tone(ctx, 'sine', 195, 52, 0.22, v * 1.15, now);
      this._tone(ctx, 'triangle', 310, 110, 0.14, v * 0.55, now);
      this._noise(ctx, 0.12, 'bandpass', 950, 320, v * 0.5, now, 2.2);
      return;
    }

    if (weaponId === 'rocket') {
      // Dramatic rocket ignition whoosh!
      this._tone(ctx, 'sawtooth', 140, 58, 0.35, v * 0.6, now);
      this._noise(ctx, 0.42, 'bandpass', 1400, 320, v * 0.95, now, 0.9);
      return;
    }

    // Default Rifle: crisp punchy carbine snap
    this._tone(ctx, 'triangle', 240, 62, 0.1, v * 0.75, now);
    this._noise(ctx, 0.12, 'bandpass', 1950, 460, v * 0.85, now, 0.95);
    this._noise(ctx, 0.04, 'highpass', 3600, 2200, v * 0.4, now, 1.0);
  }

  playExplosion(volume = 0.42) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = Math.min(0.7, volume);

    // Sub-bass shockwave punch
    this._tone(ctx, 'sine', 115, 24, 0.52, v * 1.15, now);
    // Mid-low rumble tail
    this._noise(ctx, 0.68, 'lowpass', 620, 65, v * 1.05, now, 0.8);
    // Sharp initial blast crack
    this._noise(ctx, 0.14, 'bandpass', 1800, 320, v * 0.85, now, 0.7);
  }

  playGrenadeThrow() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._noise(ctx, 0.14, 'bandpass', 650, 1900, 0.12, now, 1.8);
    this._tone(ctx, 'sine', 280, 520, 0.09, 0.06, now);
  }

  playGrenadeBounce(volume = 0.14) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._tone(ctx, 'triangle', 680, 260, 0.055, volume, now);
    this._noise(ctx, 0.04, 'bandpass', 1600, 800, volume * 0.6, now, 2.0);
  }

  playReload() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Mag click-clack
    this._noise(ctx, 0.045, 'bandpass', 2400, 1400, 0.14, now, 3.0);
    this._tone(ctx, 'square', 420, 260, 0.04, 0.06, now);
    this._noise(ctx, 0.05, 'bandpass', 3000, 1800, 0.16, now + 0.18, 3.0);
    this._tone(ctx, 'triangle', 580, 820, 0.05, 0.08, now + 0.18);
  }

  playHit(isKill = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crisp tactical tick
    this._tone(ctx, 'triangle', 1250, 1850, 0.045, 0.16, now);
    this._noise(ctx, 0.03, 'highpass', 3400, 2400, 0.1, now, 1.0);
    if (isKill) {
      // Extra satisfying kill confirm double chime
      this._tone(ctx, 'sine', 880, 1320, 0.12, 0.14, now + 0.04);
      this._tone(ctx, 'triangle', 1320, 1760, 0.14, 0.11, now + 0.09);
    }
  }

  playHop(pitchMul = 1.0, isBigJump = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (isBigJump) {
      // Springy energetic jump whoosh + soft thump
      this._tone(ctx, 'sine', 150 * pitchMul, 310 * pitchMul, 0.11, 0.09, now);
      this._noise(ctx, 0.09, 'bandpass', 750, 1400, 0.06, now, 1.5);
    } else {
      // Soft natural grass/boot hop pad
      this._tone(ctx, 'sine', 120 * pitchMul, 72 * pitchMul, 0.055, 0.055, now);
      this._noise(ctx, 0.04, 'lowpass', 750, 280, 0.04, now, 1.0);
    }
  }

  playVehicleToggle(high = true) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._tone(ctx, 'sine', high ? 520 : 620, high ? 840 : 420, 0.09, 0.12, now);
    this._tone(ctx, 'triangle', high ? 780 : 480, high ? 1040 : 340, 0.08, 0.08, now + 0.05);
  }

  playChime(high = true) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = high ? [523, 659, 784, 1046] : [392, 330, 262];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.075;
      this._tone(ctx, 'triangle', freq, freq * 1.01, 0.2, 0.13, t);
    });
  }
}
