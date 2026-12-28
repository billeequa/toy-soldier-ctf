/**
 * Procedural War-Room Martial March Soundtrack (inspired by Dr. Strangelove's
 * ironic 6/8 snare-drum, tuba, and fife/brass marches — original composition).
 * Zero external audio files; uses the shared AudioContext with an independent
 * Music Volume slider in the settings menu.
 */
export class MusicPlayer {
  constructor(soundFX) {
    this.soundFX = soundFX;
    this.volume = 0.35;
    this.playing = false;
    this._musicGain = null;
    this._timer = null;
    this._step = 0;

    // Original cheeky 6/8 Cold-War military march in D minor (32 eighth-note steps per phrase, 2 phrases = 64 steps)
    // Frequencies in Hz (0 = rest)
    this._melody = [
      // Phrase A: crisp jaunty minor fife/horn call
      587.3, 0, 659.3, 698.5, 0, 587.3,  880.0, 0, 784.0, 698.5, 0, 0,
      659.3, 0, 587.3, 523.3, 0, 587.3,  659.3, 0, 440.0, 440.0, 0, 0,
      587.3, 0, 659.3, 698.5, 784.0, 880.0,  932.3, 0, 880.0, 784.0, 698.5, 0,
      659.3, 698.5, 659.3, 587.3, 523.3, 554.4,  587.3, 0, 0, 587.3, 0, 0,
      // Phrase B: wry war-room bridge with tuba answer
      880.0, 0, 880.0, 932.3, 0, 880.0,  784.0, 0, 698.5, 659.3, 0, 0,
      698.5, 0, 698.5, 784.0, 0, 698.5,  659.3, 0, 587.3, 554.4, 0, 0,
      587.3, 0, 698.5, 880.0, 0, 1046.5, 932.3, 0, 880.0, 784.0, 698.5, 0,
      659.3, 0, 554.4, 440.0, 554.4, 659.3, 587.3, 0, 0, 0, 0, 0,
    ];

    // Marching tuba / low brass oom-pah bass (every 3rd eighth note in 6/8)
    this._bass = [
      146.8, 0, 0, 110.0, 0, 0,  146.8, 0, 0, 174.6, 0, 0,
      130.8, 0, 0, 110.0, 0, 0,  110.0, 0, 0, 138.6, 0, 0,
      146.8, 0, 0, 174.6, 0, 0,  116.5, 0, 0, 155.6, 0, 0,
      110.0, 0, 0, 138.6, 0, 0,  146.8, 0, 0, 110.0, 0, 0,
      174.6, 0, 0, 130.8, 0, 0,  130.8, 0, 0, 164.8, 0, 0,
      116.5, 0, 0, 146.8, 0, 0,  110.0, 0, 0, 138.6, 0, 0,
      146.8, 0, 0, 174.6, 0, 0,  116.5, 0, 0, 146.8, 0, 0,
      110.0, 0, 0, 138.6, 0, 0,  146.8, 0, 0, 146.8, 0, 0,
    ];

    // Iconic crisp military snare cadence (0=rest, 1=tap, 2=accent, 3=buzz roll)
    this._snare = [
      2, 0, 1, 2, 1, 1,  2, 0, 1, 3, 0, 1,
      2, 0, 1, 2, 1, 1,  2, 1, 1, 3, 0, 0,
    ];
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this._musicGain && this.soundFX.ctx) {
      this._musicGain.gain.setTargetAtTime(this.volume * 0.42, this.soundFX.ctx.currentTime, 0.04);
    }
  }

  start() {
    if (this.playing) return;
    const ctx = this.soundFX.ensureContext();
    if (!ctx) return;

    if (!this._musicGain) {
      this._musicGain = ctx.createGain();
      this._musicGain.gain.value = this.volume * 0.42;
      this._musicGain.connect(ctx.destination);
    }

    this.playing = true;
    const stepMs = 175; // brisk ~114 dotted-quarter BPM 6/8 march!
    this._timer = window.setInterval(() => this._tick(), stepMs);
  }

  stop() {
    this.playing = false;
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  _tick() {
    if (!this.playing || this.volume <= 0.005) return;
    const ctx = this.soundFX.ctx;
    if (!ctx || ctx.state !== 'running' || !this._musicGain) return;

    const now = ctx.currentTime + 0.02;
    const idx = this._step % this._melody.length;
    const sIdx = this._step % this._snare.length;
    this._step++;

    // 1. Snare drum march cadence
    const sn = this._snare[sIdx];
    if (sn === 1) this._playSnare(ctx, now, 0.16, 0.045);
    else if (sn === 2) this._playSnare(ctx, now, 0.3, 0.065);
    else if (sn === 3) {
      // Crisp 3-stroke military drag/roll!
      this._playSnare(ctx, now, 0.18, 0.04);
      this._playSnare(ctx, now + 0.045, 0.22, 0.04);
      this._playSnare(ctx, now + 0.09, 0.28, 0.06);
    }

    // 2. Muted Tuba / Timpani bass
    const bassFreq = this._bass[idx];
    if (bassFreq > 0) {
      this._playBrass(ctx, now, bassFreq, 0.28, 0.24, 'triangle', 420);
    }

    // 3. Fife / Muted Trumpet melody
    const melFreq = this._melody[idx];
    if (melFreq > 0) {
      // Alternate subtly between crisp fife/piccolo and warm muted horn across repeats
      const highCycle = Math.floor(this._step / this._melody.length) % 2 === 1;
      const f = highCycle ? melFreq * 1.0 : melFreq * 0.5;
      this._playBrass(ctx, now, f, 0.15, 0.18, highCycle ? 'triangle' : 'sawtooth', highCycle ? 2200 : 1250);
    }
  }

  _playBrass(ctx, start, freq, dur, gain, type, cutoff) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, start);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, start + dur);

    osc.connect(filter).connect(g).connect(this._musicGain);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  _playSnare(ctx, start, gain, dur) {
    if (!this.soundFX.whiteBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.soundFX.whiteBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2300;
    filter.Q.value = 1.4;

    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, start);
    g.gain.exponentialRampToValueAtTime(0.0008, start + dur);

    src.connect(filter).connect(g).connect(this._musicGain);
    src.start(start, Math.random() * 0.4, dur + 0.01);

    // Snare shell body tap
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, start);
    osc.frequency.exponentialRampToValueAtTime(120, start + 0.035);
    const og = ctx.createGain();
    og.gain.setValueAtTime(gain * 0.45, start);
    og.gain.exponentialRampToValueAtTime(0.0008, start + 0.04);
    osc.connect(og).connect(this._musicGain);
    osc.start(start);
    osc.stop(start + 0.045);
  }
}
