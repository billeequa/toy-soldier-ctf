// Real CC0 recorded hard-rock & heavy-metal soundtrack player.
// Streams real electric guitar, bass, and drum tracks from ./assets/music/
// with seamless equal-power loop splicing and independent volume/crossfade control.

const TRACK_SPECS = {
  // Starts right where the heavy electric guitar riffs & drums kick in (zero synth intro)
  menu: { url: './assets/music/menu_rock.mp3', startSec: 11.4, durationSec: 22.2, targetRms: 0.24 },
  // Starts right at the thrash-metal guitar drop for combat
  combat: { url: './assets/music/combat_rock.mp3', startSec: 28.0, durationSec: 17.2, targetRms: 0.27 },
};

/**
 * Slices a stereo seamless loop out of a decoded rock/metal AudioBuffer,
 * normalizes RMS/peak safely, and applies an equal-power crossfade across the loop seam.
 */
function buildSeamlessLoop(ctx, decoded, { startSec, durationSec, targetRms }) {
  const sr = decoded.sampleRate;
  const maxStart = Math.max(0, decoded.duration - durationSec - 0.5);
  const startFrame = Math.floor(Math.min(startSec, maxStart) * sr);
  const loopFrames = Math.max(sr, Math.min(Math.round(durationSec * sr), decoded.length - startFrame));
  const fadeFrames = Math.min(Math.round(0.38 * sr), Math.floor(loopFrames * 0.12));

  const out = ctx.createBuffer(2, loopFrames, sr);
  const srcL = decoded.getChannelData(0);
  const srcR = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : srcL;
  const dstL = out.getChannelData(0);
  const dstR = out.getChannelData(1);

  const hasTail = startFrame + loopFrames + fadeFrames <= decoded.length;
  for (let i = 0; i < loopFrames; i++) {
    let l = srcL[startFrame + i];
    let r = srcR[startFrame + i];
    // Fold post-loop tail back into start with equal-power crossfade for an invisible seam
    if (i < fadeFrames) {
      const t = i / fadeFrames;
      const fadeIn = Math.sin(t * Math.PI * 0.5);
      const fadeOut = Math.cos(t * Math.PI * 0.5);
      if (hasTail) {
        const tailIdx = startFrame + loopFrames + i;
        l = l * fadeIn + srcL[tailIdx] * fadeOut;
        r = r * fadeIn + srcR[tailIdx] * fadeOut;
      } else {
        l *= fadeIn;
        r *= fadeIn;
      }
    } else if (!hasTail && i >= loopFrames - fadeFrames) {
      const t = (loopFrames - 1 - i) / fadeFrames;
      const fadeOut = Math.sin(t * Math.PI * 0.5);
      l *= fadeOut;
      r *= fadeOut;
    }
    dstL[i] = l;
    dstR[i] = r;
  }

  // Smoothly match first & last sample to guarantee click-free wraparound
  const edgeSmooth = Math.min(96, Math.floor(loopFrames * 0.01));
  const endL = dstL[loopFrames - 1];
  const endR = dstR[loopFrames - 1];
  for (let i = 0; i < edgeSmooth; i++) {
    const w = i / edgeSmooth;
    dstL[i] = endL * (1 - w) + dstL[i] * w;
    dstR[i] = endR * (1 - w) + dstR[i] * w;
  }

  // Normalize to clean target RMS while keeping peak well below 1.0
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < loopFrames; i++) {
    const aL = Math.abs(dstL[i]);
    const aR = Math.abs(dstR[i]);
    if (aL > peak) peak = aL;
    if (aR > peak) peak = aR;
    sumSq += dstL[i] * dstL[i] + dstR[i] * dstR[i];
  }
  const rms = Math.sqrt(sumSq / (loopFrames * 2));
  if (rms > 1e-5) {
    const scale = Math.min(targetRms / rms, 0.9 / Math.max(peak, 1e-5));
    for (let i = 0; i < loopFrames; i++) {
      dstL[i] *= scale;
      dstR[i] *= scale;
    }
  }
  return out;
}

export class MusicPlayer {
  constructor(sound) {
    this.sound = sound;
    this.volume = 0.30;
    this.state = 'menu';
    this.bus = null;
    this.tracks = {};
    this._starting = null;
  }

  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, volume));
    this._applyGains(0.06);
  }

  setState(state) {
    this.state = state;
    this._applyGains(0.8);
    if (this.sound.ctx?.state === 'running') this.start();
  }

  async start() {
    if (this._starting) return this._starting;
    this._starting = (async () => {
      const ctx = await this.sound.unlock();
      if (!ctx || this.tracks.combat) return;
      this.bus = ctx.createGain();
      this.bus.gain.value = this.volume;
      this.bus.connect(this.sound.output);

      const entries = Object.entries(TRACK_SPECS);
      const decodedList = await Promise.all(
        entries.map(async ([name, spec]) => {
          const res = await fetch(spec.url);
          if (!res.ok) throw new Error(`Failed to load music track ${spec.url}: HTTP ${res.status}`);
          const arr = await res.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arr);
          return [name, buildSeamlessLoop(ctx, decoded, spec)];
        })
      );

      for (const [name, buffer] of decodedList) {
        if (!buffer) continue;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        gain.connect(this.bus);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.connect(gain);
        source.start(0);
        this.tracks[name] = { source, gain };
      }
      this._applyGains(0.6);
    })()
      .catch((err) => {
        console.warn('MusicPlayer failed to load tracks:', err);
      })
      .finally(() => {
        this._starting = null;
      });
    return this._starting;
  }

  _applyGains(fade) {
    const ctx = this.sound.ctx;
    if (!ctx || !this.bus) return;
    const now = ctx.currentTime;
    const timeConstant = Math.max(0.02, fade / 3);
    this.bus.gain.setTargetAtTime(this.volume, now, 0.025);
    for (const [name, track] of Object.entries(this.tracks)) {
      track.gain.gain.setTargetAtTime(name === this.state ? 1 : 0, now, timeConstant);
    }
  }
}
