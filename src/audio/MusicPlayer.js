// Original scores written for Toy Soldier CTF: "First Light" and "Across the Line".
// Pitches, voicings, percussion patterns and synthesized timbres are defined here.
const MENU = {
  bpm: 86,
  chords: [[45, 52, 59, 60], [41, 48, 55, 57], [48, 55, 62, 64], [43, 50, 57, 59],
    [45, 52, 60, 64], [38, 45, 53, 57], [41, 48, 55, 60], [40, 47, 56, 62]],
  lead: [
    [[0.5, 64, 0.75], [1.5, 71, 1.15], [3, 69, 0.65]],
    [[0, 65, 1.6], [2.75, 67, 0.80]],
    [[0.25, 72, 0.82], [1.5, 74, 0.48], [2.25, 67, 1.5]],
    [[0, 69, 1.8], [2.5, 62, 1.1]],
    [[0.5, 64, 0.75], [1.5, 71, 1.15], [3, 76, 0.65]],
    [[0, 74, 1.45], [2, 69, 0.75], [3.25, 65, 0.6]],
    [[0.5, 72, 0.85], [1.75, 67, 0.65], [2.75, 69, 1]],
    [[0, 68, 1.72], [2, 64, 0.7], [3.25, 59, 0.62]],
  ],
};
const COMBAT = {
  bpm: 116,
  chords: [[45, 52, 60, 62], [45, 52, 59, 65], [46, 53, 57, 62], [43, 50, 58, 60],
    [45, 52, 60, 64], [41, 48, 57, 63], [38, 45, 57, 60], [40, 47, 55, 58]],
  lead: [
    [[0, 57, 0.44], [0.75, 63, 0.62], [2.5, 60, 1.1]],
    [[1, 59, 0.6], [2.75, 57, 0.8]],
    [[0, 62, 0.6], [1.5, 65, 0.6], [2.75, 57, 0.9]],
    [[0.5, 58, 0.56], [1.5, 65, 0.46], [2.25, 67, 1.25]],
    [[0, 57, 0.44], [0.75, 63, 0.62], [2.5, 69, 1.15]],
    [[0.5, 65, 0.65], [2, 63, 1.1]],
    [[0, 62, 0.46], [1.25, 69, 0.8], [2.75, 60, 0.75]],
    [[0, 64, 0.8], [1.5, 58, 0.48], [2.5, 55, 1]],
  ],
};

const timbres = {
  string: { harmonics: [1, .36, .21, .13, .08], attack: .24, tail: .38 },
  horn: { harmonics: [1, .43, .26, .09, .035], attack: .06, tail: .27 },
  pulse: { harmonics: [1, .54, .20, .13], attack: .024, tail: .12 },
  mallet: { harmonics: [1, .08, .26, .04, .06], attack: .009, tail: .31 },
};
const hertz = (note) => 440 * 2 ** ((note - 69) / 12);

async function renderScore(score, isCombat) {
  const sampleRate = 24000;
  const bar = 240 / score.bpm;
  const beat = bar / 4;
  const loopFrames = Math.round(score.chords.length * bar * sampleRate);
  const OfflineContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OfflineContext) return null;
  const ctx = new OfflineContext(2, loopFrames + sampleRate, sampleRate);
  const waves = Object.fromEntries(Object.entries(timbres).map(([key, voice]) => [
    key, ctx.createPeriodicWave(new Float32Array(voice.harmonics.length + 1), Float32Array.of(0, ...voice.harmonics)),
  ]));
  const noise = ctx.createBuffer(1, sampleRate, sampleRate);
  const randomSamples = noise.getChannelData(0);
  let seed = 81277;
  for (let i = 0; i < randomSamples.length; i++) {
    seed = Math.imul(1664525, seed) + 1013904223 | 0;
    randomSamples[i] = seed / 2147483648;
  }

  function voice(type, time, note, length, level, pan) {
    const definition = timbres[type];
    const end = time + length + definition.tail;
    const envelope = ctx.createGain();
    const stereo = ctx.createStereoPanner();
    stereo.pan.value = pan;
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(level, time + Math.min(definition.attack, length * .7));
    envelope.gain.exponentialRampToValueAtTime(level * .47, time + length);
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    envelope.connect(stereo).connect(ctx.destination);
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(waves[type]);
    osc.frequency.value = hertz(note);
    osc.connect(envelope);
    osc.start(time);
    osc.stop(end);
  }

  function drum(time, level, head) {
    const osc = ctx.createOscillator();
    const envelope = ctx.createGain();
    const duration = head ? .37 : .13;
    osc.frequency.setValueAtTime(head ? 91 : 222, time);
    osc.frequency.exponentialRampToValueAtTime(head ? 41 : 126, time + duration * .52);
    envelope.gain.setValueAtTime(.0001, time);
    envelope.gain.linearRampToValueAtTime(level, time + .009);
    envelope.gain.exponentialRampToValueAtTime(.0001, time + duration);
    osc.connect(envelope).connect(ctx.destination);
    osc.start(time);
    osc.stop(time + duration);

    const brush = ctx.createBufferSource();
    const band = ctx.createBiquadFilter();
    const brushGain = ctx.createGain();
    brush.buffer = noise;
    band.type = 'bandpass';
    band.frequency.value = head ? 390 : 1850;
    band.Q.value = .8;
    brushGain.gain.setValueAtTime(.0001, time);
    brushGain.gain.linearRampToValueAtTime(level * (head ? .7 : 1.35), time + .006);
    brushGain.gain.exponentialRampToValueAtTime(.0001, time + duration);
    brush.connect(band).connect(brushGain).connect(ctx.destination);
    brush.start(time, .08 + (time * .377 % .55), duration);
  }

  for (const [index, chord] of score.chords.entries()) {
    const start = index * bar;
    chord.forEach((note, part) => {
      voice('string', start + .03 * part, note, bar * .96, isCombat ? .035 : .064, (part - 1.5) * .38);
    });
    for (const [offset, note, duration] of score.lead[index]) {
      const time = start + offset * beat;
      voice('horn', time, note, duration * beat, isCombat ? .10 : .125, -.20);
      voice(isCombat ? 'horn' : 'mallet', time + .031, isCombat ? note - 12 : note,
        duration * beat * .75, isCombat ? .044 : .049, .37);
    }
    if (isCombat) {
      for (const [step, part] of [[0, 0], [.5, 1], [1.25, 0], [1.75, 2], [2.5, 1], [3.25, 0], [3.75, 3]]) {
        voice('pulse', start + step * beat, chord[part] - (part === 0 ? 12 : 0), beat * .28, part === 0 ? .105 : .071, .22);
      }
      for (const step of [0, 1.75, 2.5]) drum(start + step * beat, step === 0 ? .17 : .11, true);
      for (const step of [1, 2.75, 3.5]) drum(start + step * beat, step === 1 ? .078 : .052, false);
      if (index % 2) drum(start + 3.75 * beat, .047, false);
    } else {
      drum(start + beat * (index % 2 ? 2 : 0), .075, true);
      if (index % 2) drum(start + 3.5 * beat, .023, false);
      voice('mallet', start + 2.25 * beat, chord[2] + 12, beat * .36, .049, .43);
    }
  }

  const rendered = await ctx.startRendering();
  const loop = ctx.createBuffer(2, loopFrames, sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const source = rendered.getChannelData(channel);
    const output = loop.getChannelData(channel);
    output.set(source.subarray(0, loopFrames));
    // Fold the still-ringing notes across the loop boundary at sample precision.
    for (let i = 0; i < sampleRate; i++) output[i] += source[loopFrames + i];
  }
  return loop;
}

export class MusicPlayer {
  constructor(soundFX) {
    this.soundFX = soundFX;
    this.volume = .30;
    this.state = 'menu';
    this.tracks = {};
    this.loading = null;
  }

  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.gain) this.gain.gain.setTargetAtTime(this.volume * .82, this.soundFX.ctx.currentTime, .045);
  }

  start() {
    const { ctx, output } = this.soundFX;
    if (!ctx || ctx.state !== 'running' || this.loading) return;
    this.gain = ctx.createGain();
    this.gain.gain.value = this.volume * .82;
    this.gain.connect(output);
    this.loading = Promise.all([this._load('menu', MENU), this._load('combat', COMBAT)]).catch((error) => {
      console.warn('Could not synthesize the game score', error);
    });
  }

  async _load(name, score) {
    const buffer = await renderScore(score, name === 'combat');
    if (!buffer) return;
    const ctx = this.soundFX.ctx;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.value = 0;
    source.connect(gain).connect(this.gain);
    source.start();
    this.tracks[name] = { source, gain };
    this.setState(this.state);
  }

  setState(state) {
    this.state = state;
    const ctx = this.soundFX.ctx;
    if (!ctx || !this.tracks[state]) return;
    for (const [name, { gain }] of Object.entries(this.tracks)) {
      gain.gain.setTargetAtTime(name === state ? 1 : 0, ctx.currentTime, .32);
    }
  }
}
