const profiles = {
  loam: { wind: 620, water: 530, rate: 0.30, level: 0.15, calls: [1110, 1430, 1230] },
  // A lark or two, and the guns never quite stopping somewhere beyond the horizon.
  mud: { wind: 470, water: 470, rate: 0.27, level: 0.19, calls: [2210, 2480], guns: true },
  snow: { wind: 410, water: 310, rate: 0.39, level: 0.21, calls: [] },
  sand: { wind: 1250, water: 420, rate: 0.47, level: 0.17, calls: [1880, 1940] },
  coral: { wind: 770, water: 860, rate: 0.68, level: 0.15, calls: [740, 880, 711] },
};

export class Ambience {
  constructor(sound) {
    this.sound = sound;
    this.style = 'loam';
    this.active = null;
    this.nextUpdate = 0;
  }

  select(style) {
    this.style = profiles[style] ? style : 'loam';
    const { ctx, masterGain, pinkBuf } = this.sound;
    if (!ctx || ctx.state !== 'running' || this.active?.style === this.style) return;
    const now = ctx.currentTime;
    if (this.active) {
      this.active.output.gain.setTargetAtTime(0, now, .17);
      this.active.source.stop(now + .85);
    }
    if (!this.buffer) {
      const input = pinkBuf.getChannelData(0);
      const overlap = Math.round(ctx.sampleRate * .09);
      this.buffer = ctx.createBuffer(1, input.length - overlap, ctx.sampleRate);
      const output = this.buffer.getChannelData(0);
      output.set(input.subarray(0, output.length));
      for (let i = 0; i < overlap; i++) {
        const t = i / overlap;
        output[i] = input[output.length + i] * (1 - t) + input[i] * t;
      }
    }

    const profile = profiles[this.style];
    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    source.loop = true;
    source.playbackRate.value = this.style === 'snow' ? .76 : this.style === 'coral' ? 1.03 : .93;
    const output = ctx.createGain();
    output.gain.value = 0;
    const wind = ctx.createBiquadFilter(), wash = ctx.createBiquadFilter();
    const washGain = ctx.createGain();
    wind.type = 'lowpass';
    wind.frequency.value = profile.wind;
    wash.type = 'bandpass';
    wash.frequency.value = profile.water;
    wash.Q.value = .58;
    washGain.gain.value = 0;
    source.connect(wind).connect(output);
    source.connect(wash).connect(washGain).connect(output);
    output.connect(masterGain);
    source.start();
    this.nextCall = now + 4.5;
    this.active = { style: this.style, source, output, wind, washGain, profile };
    this.nextUpdate = 0;
  }

  update(terrain, position, inMatch) {
    const ctx = this.sound.ctx;
    const active = this.active;
    if (!active || ctx.state !== 'running' || ctx.currentTime < this.nextUpdate) return;
    const now = ctx.currentTime;
    this.nextUpdate = now + .14;
    const { x, y, z } = position;
    const indoor = inMatch && (terrain.mapDef.underground || terrain.isSheltered(position));
    const profile = active.profile;
    const swell = .58 + Math.sin(now * profile.rate) * .29 + Math.sin(now * 1.24) * .10;
    const water = terrain.getWaterLevel() ?? -1000;
    const ground = terrain.getHeight(x, z);
    const proximity = Math.max(0, 1 - Math.max(0, ground - water) / 10) *
      Math.max(0, 1 - Math.max(0, y - water - 3) / 34);
    active.wind.frequency.setTargetAtTime(indoor ? 275 : profile.wind * (.78 + swell * .40), now, .16);
    active.washGain.gain.setTargetAtTime((indoor ? .11 : .46) * proximity * swell, now, .25);
    active.output.gain.setTargetAtTime(profile.level * (indoor ? .42 : inMatch ? 1 : .12), now, .22);

    if (profile.guns && inMatch && !indoor && now > (this.nextGun ?? 0) && this.sound.activeContext) {
      this.nextGun = now + (Math.random() < .55 ? .25 + Math.random() * .7 : 4 + Math.random() * 9);
      this.sound._playSample(this.sound._pick('blast_far', 3), { gain: .07 + Math.random() * .08, rate: .62 + Math.random() * .2, pan: (Math.random() - .5) * 1.6, reverb: 0 });
    }

    if (now < this.nextCall || indoor || !inMatch || !profile.calls.length || !this.sound.activeContext) return;
    this.nextCall = now + 7 + Math.random() * 8;
    const pan = (Math.random() - .5) * 1.4;
    profile.calls.forEach((frequency, index) => {
      this.sound.playAmbientCall(frequency, now + index * .125, pan);
    });
  }
}
