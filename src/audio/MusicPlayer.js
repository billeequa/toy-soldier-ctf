// Original aggressive hard-rock / metal scores written for Toy Soldier CTF:
// "Iron Throttle" (Menu, 128 BPM, 12 bars = 22.5s) and "Full Metal Breach" (Combat, 168 BPM, 12 bars = 17.14s).
// Synthesized offline with double-tracked overdriven power-chord guitars, screaming lead guitar,
// growling rock bass, and punchy rock/metal drums.

// Menu: heavy stomping E-minor hard rock riff (128 BPM, 12 bars = 22.50s)
const MENU = {
  bpm: 128,
  bars: [
    { root: 40, riff: [[0, 40, 0.75, true], [1, 40, 0.35, false], [1.5, 43, 0.5, true], [2, 45, 0.75, true], [3, 43, 0.4, false], [3.5, 42, 0.45, true]] },
    { root: 40, riff: [[0, 40, 0.75, true], [1, 40, 0.35, false], [1.5, 43, 0.5, true], [2, 47, 0.85, true], [3, 45, 0.85, true]] },
    { root: 36, riff: [[0, 36, 0.8, true], [1, 36, 0.35, false], [1.5, 36, 0.35, false], [2, 38, 0.8, true], [3, 38, 0.4, false], [3.5, 43, 0.45, true]] },
    { root: 40, riff: [[0, 40, 0.85, true], [1, 40, 0.35, false], [1.5, 40, 0.35, false], [2, 38, 0.5, true], [2.75, 43, 0.5, true], [3.5, 38, 0.45, true]] },

    { root: 40, riff: [[0, 40, 0.75, true], [1, 40, 0.35, false], [1.5, 43, 0.5, true], [2, 45, 0.75, true], [3, 46, 0.45, true], [3.5, 45, 0.45, true]] },
    { root: 40, riff: [[0, 40, 0.75, true], [1, 40, 0.35, false], [1.5, 43, 0.5, true], [2, 47, 0.9, true], [3, 45, 0.4, false], [3.5, 43, 0.45, true]] },
    { root: 36, riff: [[0, 36, 0.85, true], [1, 36, 0.35, false], [1.5, 36, 0.4, false], [2, 38, 0.85, true], [3, 38, 0.45, true], [3.5, 38, 0.45, true]] },
    { root: 35, riff: [[0, 35, 0.85, true], [1, 35, 0.35, false], [1.5, 38, 0.5, true], [2, 40, 0.6, true], [2.75, 43, 0.5, true], [3.5, 42, 0.45, true]] },

    { root: 43, riff: [[0, 43, 0.85, true], [1, 43, 0.35, false], [1.5, 43, 0.35, false], [2, 45, 0.85, true], [3, 45, 0.35, false], [3.5, 43, 0.45, true]] },
    { root: 40, riff: [[0, 40, 0.85, true], [1, 40, 0.35, false], [1.5, 40, 0.35, false], [2, 38, 0.85, true], [3, 38, 0.4, false], [3.5, 36, 0.45, true]] },
    { root: 36, riff: [[0, 36, 0.85, true], [1, 36, 0.35, false], [1.5, 38, 0.5, true], [2, 38, 0.85, true], [3, 40, 0.45, true], [3.5, 43, 0.45, true]] },
    { root: 35, riff: [[0, 35, 0.9, true], [1, 35, 0.4, true], [1.75, 35, 0.45, true], [2.5, 38, 0.6, true], [3.25, 42, 0.65, true]] },
  ],
  lead: [
    [],
    [[2, 67, 0.8], [3, 64, 0.9]],
    [[0, 72, 0.7], [1, 71, 0.5], [2, 69, 0.9], [3.25, 67, 0.6]],
    [[0, 64, 1.3], [2, 62, 0.6], [2.75, 67, 0.6], [3.5, 64, 0.45]],
    [[0.5, 64, 0.5], [1.5, 67, 0.5], [2, 69, 0.8], [3, 70, 0.45], [3.5, 69, 0.45]],
    [[0, 67, 0.7], [1, 64, 0.5], [2, 71, 0.9], [3, 69, 0.5], [3.5, 67, 0.45]],
    [[0, 72, 0.9], [1.5, 71, 0.5], [2, 74, 1.2], [3.5, 71, 0.45]],
    [[0, 71, 1.2], [2, 76, 0.75], [3, 74, 0.8]],
    [[0, 79, 0.85], [1, 76, 0.5], [2, 74, 0.85], [3, 76, 0.75]],
    [[0, 76, 1.1], [1.5, 74, 0.5], [2, 71, 0.85], [3, 67, 0.8]],
    [[0, 72, 0.75], [1, 74, 0.75], [2, 76, 0.9], [3.25, 74, 0.65]],
    [[0, 71, 0.8], [1, 74, 0.5], [1.75, 71, 0.5], [2.5, 69, 0.65], [3.25, 66, 0.65]],
  ],
};

// Combat: relentless thrash / punk-metal assault in D minor (168 BPM, 12 bars = 17.14s)
const COMBAT = {
  bpm: 168,
  bars: [
    { root: 38, riff: [[0, 38, 0.45, true], [0.5, 38, 0.35, false], [1, 38, 0.35, false], [1.5, 41, 0.45, true], [2, 38, 0.35, false], [2.5, 43, 0.45, true], [3, 38, 0.35, false], [3.5, 45, 0.45, true]] },
    { root: 38, riff: [[0, 38, 0.45, true], [0.5, 38, 0.35, false], [1, 38, 0.35, false], [1.5, 41, 0.45, true], [2, 43, 0.6, true], [2.75, 44, 0.45, true], [3.25, 43, 0.6, true]] },
    { root: 34, riff: [[0, 34, 0.6, true], [0.75, 34, 0.35, false], [1.25, 34, 0.35, false], [1.75, 34, 0.35, false], [2, 36, 0.6, true], [2.75, 36, 0.35, false], [3.25, 41, 0.65, true]] },
    { root: 38, riff: [[0, 38, 0.45, true], [0.5, 38, 0.35, false], [1, 38, 0.35, false], [1.5, 41, 0.45, true], [2, 40, 0.5, true], [2.5, 38, 0.45, true], [3, 36, 0.45, true], [3.5, 37, 0.45, true]] },

    { root: 38, riff: [[0, 38, 0.45, true], [0.5, 38, 0.35, false], [1, 38, 0.35, false], [1.5, 45, 0.45, true], [2, 38, 0.35, false], [2.5, 44, 0.45, true], [3, 38, 0.35, false], [3.5, 43, 0.45, true]] },
    { root: 38, riff: [[0, 38, 0.45, true], [0.5, 38, 0.35, false], [1, 38, 0.35, false], [1.5, 41, 0.45, true], [2, 43, 0.45, true], [2.5, 45, 0.6, true], [3.25, 41, 0.65, true]] },
    { root: 34, riff: [[0, 34, 0.75, true], [1, 34, 0.35, false], [1.5, 34, 0.35, false], [2, 36, 0.75, true], [3, 36, 0.45, true], [3.5, 36, 0.45, true]] },
    { root: 33, riff: [[0, 33, 0.65, true], [0.75, 33, 0.35, false], [1.25, 33, 0.35, false], [1.75, 36, 0.45, true], [2.25, 37, 0.6, true], [3, 40, 0.45, true], [3.5, 37, 0.45, true]] },

    { root: 41, riff: [[0, 41, 0.75, true], [1, 41, 0.35, false], [1.5, 41, 0.35, false], [2, 43, 0.75, true], [3, 43, 0.35, false], [3.5, 45, 0.45, true]] },
    { root: 38, riff: [[0, 38, 0.45, true], [0.5, 38, 0.35, false], [1, 38, 0.35, false], [1.5, 38, 0.35, false], [2, 36, 0.75, true], [3, 36, 0.35, false], [3.5, 34, 0.45, true]] },
    { root: 34, riff: [[0, 34, 0.75, true], [1, 34, 0.45, true], [1.75, 36, 0.5, true], [2.5, 38, 0.65, true], [3.25, 41, 0.65, true]] },
    { root: 33, riff: [[0, 33, 0.5, true], [0.5, 33, 0.35, false], [1, 33, 0.5, true], [1.5, 33, 0.35, false], [2, 36, 0.5, true], [2.5, 37, 0.5, true], [3, 40, 0.45, true], [3.5, 41, 0.45, true]] },
  ],
  lead: [
    [[0, 62, 0.5], [1, 65, 0.5], [2, 67, 0.6], [3, 69, 0.85]],
    [[0, 69, 0.5], [0.75, 70, 0.45], [1.5, 69, 0.5], [2.25, 67, 0.6], [3, 65, 0.8]],
    [[0, 70, 0.85], [1.25, 69, 0.5], [2, 72, 0.9], [3.25, 70, 0.65]],
    [[0, 69, 0.65], [1, 65, 0.5], [2, 64, 0.6], [2.75, 62, 0.55], [3.5, 61, 0.45]],
    [[0, 74, 0.5], [0.5, 72, 0.45], [1, 74, 0.5], [1.5, 77, 0.6], [2.25, 76, 0.6], [3, 74, 0.85]],
    [[0, 74, 0.5], [0.75, 76, 0.45], [1.5, 77, 0.55], [2.25, 79, 0.7], [3.25, 77, 0.65]],
    [[0, 70, 0.8], [1, 74, 0.6], [2, 72, 0.85], [3, 76, 0.85]],
    [[0, 76, 0.6], [1, 73, 0.6], [2, 76, 0.6], [2.75, 79, 0.55], [3.5, 76, 0.45]],
    [[0, 77, 0.75], [1, 76, 0.45], [1.5, 77, 0.45], [2, 79, 0.85], [3.25, 81, 0.65]],
    [[0, 74, 0.85], [1.25, 72, 0.5], [2, 72, 0.75], [3, 70, 0.8]],
    [[0, 70, 0.65], [0.75, 72, 0.55], [1.5, 74, 0.65], [2.5, 77, 0.7], [3.25, 76, 0.65]],
    [[0, 73, 0.5], [0.5, 76, 0.45], [1, 73, 0.5], [1.5, 76, 0.45], [2, 79, 0.5], [2.5, 76, 0.5], [3, 73, 0.45], [3.5, 74, 0.45]],
  ],
};

const hertz = (note) => 440 * 2 ** ((note - 69) / 12);

function makeDistortionCurve(drive, asym = 0.14) {
  const n = 512;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    // Asymmetric tube-amp clipping for crunchy even+odd rock guitar harmonics
    curve[i] = Math.tanh((x + asym * x * x) * drive) / Math.tanh(drive);
  }
  return curve;
}

async function renderScore(score, isCombat) {
  const sampleRate = 24000;
  const bar = 240 / score.bpm;
  const beat = bar / 4;
  const loopFrames = Math.round(score.bars.length * bar * sampleRate);
  const tailFrames = sampleRate; // 1.0s tail folded back over the loop seam
  const OfflineContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OfflineContext) return null;
  const ctx = new OfflineContext(2, loopFrames + tailFrames, sampleRate);

  // Deterministic noise buffer for snare wires, hi-hats, crash cymbals, and kick beater attack
  const noise = ctx.createBuffer(1, sampleRate * 2, sampleRate);
  const randomSamples = noise.getChannelData(0);
  let seed = isCombat ? 91823 : 44719;
  for (let i = 0; i < randomSamples.length; i++) {
    seed = Math.imul(1664525, seed) + 1013904223 | 0;
    randomSamples[i] = seed / 2147483648;
  }

  // Master rock bus compressor for punchy, glued energy
  const master = ctx.createDynamicsCompressor();
  master.threshold.value = -10;
  master.knee.value = 6;
  master.ratio.value = 5;
  master.attack.value = 0.003;
  master.release.value = 0.11;
  master.connect(ctx.destination);

  // Dual high-gain guitar amp buses (hard-panned L & R for wide heavy wall of guitars)
  function createGuitarBus(pan, drive, lpFreq) {
    const input = ctx.createGain();
    const midPush = ctx.createBiquadFilter();
    midPush.type = 'peaking';
    midPush.frequency.value = 1150;
    midPush.Q.value = 1.1;
    midPush.gain.value = 6.5;

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDistortionCurve(drive, 0.16);

    const cabLow = ctx.createBiquadFilter();
    cabLow.type = 'peaking';
    cabLow.frequency.value = 155;
    cabLow.Q.value = 0.9;
    cabLow.gain.value = 4.2;

    const cab = ctx.createBiquadFilter();
    cab.type = 'lowpass';
    cab.frequency.value = lpFreq;
    cab.Q.value = 1.05;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 88;

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;

    const level = ctx.createGain();
    level.gain.value = isCombat ? 0.34 : 0.32;

    input.connect(midPush).connect(shaper).connect(cabLow).connect(cab).connect(hp).connect(panner).connect(level).connect(master);
    return input;
  }

  const rhythmL = createGuitarBus(-0.72, isCombat ? 16 : 12, 3400);
  const rhythmR = createGuitarBus(0.72, isCombat ? 17 : 13, 3250);
  const leadBus = createGuitarBus(0.12, isCombat ? 21 : 16, 4100);
  const leadEcho = ctx.createDelay(0.4);
  leadEcho.delayTime.value = beat * 0.5;
  const leadEchoGain = ctx.createGain();
  leadEchoGain.gain.value = 0.24;
  const leadEchoPan = ctx.createStereoPanner();
  leadEchoPan.pan.value = -0.35;
  leadBus.connect(leadEcho).connect(leadEchoGain).connect(leadEchoPan).connect(master);

  // Growling rock bass bus
  const bassBus = ctx.createGain();
  const bassDrive = ctx.createWaveShaper();
  bassDrive.curve = makeDistortionCurve(4.2, 0.08);
  const bassLP = ctx.createBiquadFilter();
  bassLP.type = 'lowpass';
  bassLP.frequency.value = 760;
  bassLP.Q.value = 0.9;
  const bassOut = ctx.createGain();
  bassOut.gain.value = 0.48;
  bassBus.connect(bassDrive).connect(bassLP).connect(bassOut).connect(master);

  // Heavy rhythm power chord (root + 5th + octave, palm-muted chug or open crunch)
  function powerChord(time, root, length, open) {
    const dur = open ? Math.max(0.12, length) : Math.min(0.13, length * 0.65);
    const tail = open ? 0.09 : 0.03;
    const end = time + dur + tail;
    const tones = open ? [root, root + 7, root + 12] : [root, root + 7];

    for (const [bus, detuneCents, offset] of [[rhythmL, -5, 0], [rhythmR, 6, 0.008]]) {
      const start = time + offset;
      const env = ctx.createGain();
      const muteFilter = ctx.createBiquadFilter();
      muteFilter.type = 'lowpass';
      muteFilter.frequency.value = open ? 5200 : 1450;

      const peak = open ? 0.24 : 0.22;
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(peak, start + 0.005);
      env.gain.exponentialRampToValueAtTime(peak * (open ? 0.68 : 0.22), start + dur);
      env.gain.exponentialRampToValueAtTime(0.0001, end + offset);

      env.connect(muteFilter).connect(bus);
      for (const [i, midi] of tones.entries()) {
        const osc = ctx.createOscillator();
        osc.type = i === 0 ? 'sawtooth' : 'square';
        osc.frequency.setValueAtTime(hertz(midi), start);
        osc.detune.value = detuneCents + i * 2.5;
        osc.connect(env);
        osc.start(start);
        osc.stop(end + offset + 0.01);
      }
    }
  }

  // Screaming overdriven rock lead note with subtle pitch slide & vibrato
  function leadGuitar(time, midi, length) {
    const dur = Math.max(0.1, length);
    const end = time + dur + 0.14;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(0.28, time + 0.012);
    env.gain.exponentialRampToValueAtTime(0.19, time + dur);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    env.connect(leadBus);

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const targetHz = hertz(midi);
    osc.frequency.setValueAtTime(targetHz * 0.965, time);
    osc.frequency.exponentialRampToValueAtTime(targetHz, time + 0.028);

    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vib.frequency.value = isCombat ? 6.4 : 5.5;
    vibGain.gain.setValueAtTime(0, time);
    vibGain.gain.linearRampToValueAtTime(16, time + Math.min(0.18, dur));
    vib.connect(vibGain).connect(osc.detune);

    osc.connect(env);
    osc.start(time);
    vib.start(time);
    osc.stop(end + 0.01);
    vib.stop(end + 0.01);
  }

  // Punchy picked rock bass
  function bassNote(time, midi, length) {
    const dur = Math.max(0.09, length);
    const end = time + dur + 0.05;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(0.42, time + 0.006);
    env.gain.exponentialRampToValueAtTime(0.22, time + dur);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    env.connect(bassBus);

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = hertz(midi - 12);
    osc.connect(env);
    osc.start(time);
    osc.stop(end + 0.01);
  }

  // Hard-hitting rock/metal kick drum (thump + beater click)
  function kick(time, accent = 1) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.frequency.setValueAtTime(162, time);
    osc.frequency.exponentialRampToValueAtTime(44, time + 0.095);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(0.75 * accent, time + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.21);
    osc.connect(env).connect(master);
    osc.start(time);
    osc.stop(time + 0.22);

    const click = ctx.createBufferSource();
    click.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3400;
    bp.Q.value = 1.4;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.28 * accent, time);
    cg.gain.exponentialRampToValueAtTime(0.0001, time + 0.022);
    click.connect(bp).connect(cg).connect(master);
    click.start(time, (time * 0.41) % 0.9, 0.025);
  }

  // Cracking rock snare (shell thump + loud snare wires)
  function snare(time, accent = 1) {
    const body = ctx.createOscillator();
    const bg = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(245, time);
    body.frequency.exponentialRampToValueAtTime(132, time + 0.085);
    bg.gain.setValueAtTime(0.45 * accent, time);
    bg.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
    body.connect(bg).connect(master);
    body.start(time);
    body.stop(time + 0.15);

    const wires = ctx.createBufferSource();
    wires.buffer = noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1550;
    const wg = ctx.createGain();
    wg.gain.setValueAtTime(0.0001, time);
    wg.gain.linearRampToValueAtTime(0.56 * accent, time + 0.003);
    wg.gain.exponentialRampToValueAtTime(0.0001, time + 0.19);
    wires.connect(hp).connect(wg).connect(master);
    wires.start(time, (time * 0.73) % 0.9, 0.2);
  }

  // Sizzling hi-hat or explosive crash cymbal
  function cymbal(time, isCrash, pan = 0.22) {
    const dur = isCrash ? 0.85 : 0.075;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = isCrash ? 4600 : 7200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(isCrash ? 0.26 : 0.12, time + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(hp).connect(g).connect(p).connect(master);
    src.start(time, (time * 0.57) % 0.9, dur + 0.02);
  }

  // Arrange all 12 bars
  for (const [index, barDef] of score.bars.entries()) {
    const start = index * bar;

    // Rhythm guitars + bass locked to the riff
    for (const [offset, note, duration, open] of barDef.riff) {
      powerChord(start + offset * beat, note, duration * beat, open);
      bassNote(start + offset * beat, note, duration * beat);
    }

    // Screaming lead guitar phrases
    for (const [offset, note, duration] of score.lead[index]) {
      leadGuitar(start + offset * beat, note, duration * beat);
    }

    // Driving rock / thrash metal drum patterns
    const isPhraseStart = index % 4 === 0;
    const isFillBar = index % 4 === 3;
    if (isPhraseStart) cymbal(start, true, -0.35);
    if (isCombat && index % 2 === 1) cymbal(start, true, 0.35);

    if (isCombat) {
      // Relentless double-kick & driving 8th hats/cymbals
      for (const step of [0, 0.5, 1.5, 2, 2.5, 3.5]) kick(start + step * beat, step === 0 ? 1.05 : 0.88);
      if (isFillBar) {
        // Thrash snare/kick turnaround fill into the next phrase!
        snare(start + 1 * beat, 1.0);
        for (const step of [2.5, 3, 3.25, 3.5, 3.75]) snare(start + step * beat, step >= 3.5 ? 1.05 : 0.78);
      } else {
        snare(start + 1 * beat, 1.0);
        snare(start + 3 * beat, 1.05);
      }
      for (let s = 0; s < 8; s++) {
        if (s === 0 && isPhraseStart) continue;
        cymbal(start + s * 0.5 * beat, false, s % 2 === 0 ? 0.24 : 0.3);
      }
    } else {
      // Heavy stomping arena-rock groove
      for (const step of [0, 1.5, 2, 2.5]) kick(start + step * beat, step === 0 ? 1.05 : 0.85);
      snare(start + 1 * beat, 0.96);
      snare(start + 3 * beat, 1.02);
      if (isFillBar) {
        snare(start + 3.5 * beat, 0.82);
        kick(start + 3.75 * beat, 0.9);
      }
      for (let s = 0; s < 8; s++) {
        if (s === 0 && isPhraseStart) continue;
        cymbal(start + s * 0.5 * beat, false, 0.25);
      }
    }
  }

  const rendered = await ctx.startRendering();
  const loop = ctx.createBuffer(2, loopFrames, sampleRate);
  let maxAbs = 0;
  let sqSum = 0;
  for (let channel = 0; channel < 2; channel++) {
    const source = rendered.getChannelData(channel);
    const output = loop.getChannelData(channel);
    output.set(source.subarray(0, loopFrames));
    // Fold the still-ringing tail across the loop boundary at sample precision.
    for (let i = 0; i < tailFrames; i++) output[i] += source[loopFrames + i];
    // Smooth 48-sample seam bridge across the exact loop wrap (zero click, exact continuity)
    const fade = 48;
    const mid = 0.5 * (output[0] + output[loopFrames - 1]);
    const dStart = mid - output[0];
    const dEnd = mid - output[loopFrames - 1];
    for (let i = 0; i < fade; i++) {
      const w = 1 - i / fade;
      output[i] += dStart * w;
      output[loopFrames - 1 - i] += dEnd * w;
    }
    for (let i = 0; i < loopFrames; i++) {
      const a = Math.abs(output[i]);
      if (a > maxAbs) maxAbs = a;
      sqSum += output[i] * output[i];
    }
  }

  // Master level trim: aggressive, punchy rock headroom (RMS ~0.18-0.24, peak < 0.85)
  const rawRms = Math.sqrt(sqSum / (loopFrames * 2));
  const targetRms = isCombat ? 0.22 : 0.18;
  const trim = Math.min(0.84 / Math.max(0.001, maxAbs), targetRms / Math.max(0.001, rawRms));
  if (Math.abs(trim - 1) > 0.01) {
    for (let channel = 0; channel < 2; channel++) {
      const output = loop.getChannelData(channel);
      for (let i = 0; i < loopFrames; i++) output[i] *= trim;
    }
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
    const menuReady = this._load('menu', MENU);
    const combatRender = renderScore(COMBAT, true);
    this.loading = Promise.all([menuReady, combatRender])
      .then(([, combatBuffer]) => {
        if (combatBuffer) this._attach('combat', combatBuffer);
      })
      .catch((error) => {
        console.warn('Could not synthesize the game score', error);
      });
  }

  async _load(name, score) {
    const buffer = await renderScore(score, name === 'combat');
    if (buffer) this._attach(name, buffer);
  }

  _attach(name, buffer) {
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
    const now = ctx.currentTime;
    for (const [name, { gain }] of Object.entries(this.tracks)) {
      if (typeof gain.gain.cancelAndHoldAtTime === 'function') {
        gain.gain.cancelAndHoldAtTime(now);
      } else {
        gain.gain.cancelScheduledValues(now);
      }
      gain.gain.setTargetAtTime(name === state ? 1 : 0, now, .32);
    }
  }
}
