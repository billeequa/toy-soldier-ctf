// Real CC0 studio-recorded 7-track hard-rock & heavy-metal soundtrack player.
// Zero 8-bit oscillators: streams real high-gain electric guitars, bass, and live/metal drums
// from ./assets/music/ with seamless looping, automatic playlist rotation, and track skipping.

export const ROCK_PLAYLIST = [
  { id: 'menu_rock', title: 'Heavy Dungeon (Hard Rock)', url: './assets/music/menu_rock.mp3', startSec: 11.4, targetRms: 0.24 },
  { id: 'megasong', title: 'Megasong (Drop-Tuned Metal)', url: './assets/music/megasong.mp3', startSec: 0.2, targetRms: 0.27 },
  { id: 'combat_rock', title: 'Iron Thrash (Thrash Metal)', url: './assets/music/combat_rock.mp3', startSec: 28.0, targetRms: 0.27 },
  { id: 'heavy_battle_2', title: 'Heavy Battle II (185 BPM Metal)', url: './assets/music/heavy_battle_2.mp3', startSec: 0.2, targetRms: 0.26 },
  { id: 'shadows', title: 'Shadows Awaken (Heavy Metal)', url: './assets/music/shadows.mp3', startSec: 0.2, targetRms: 0.25 },
  { id: 'jrpg_rock', title: 'Epic Rock Assault (Power Rock)', url: './assets/music/jrpg_rock.mp3', startSec: 0.1, targetRms: 0.26 },
  { id: 'punk_metal', title: 'W4CK Garage Punk (Punk Metal)', url: './assets/music/punk_metal.mp3', startSec: 0.2, targetRms: 0.25 },
];

const CORE_SPECS = {
  menu: { url: './assets/music/menu_rock.mp3', startSec: 11.4, durationSec: 22.2, targetRms: 0.24 },
  combat: { url: './assets/music/combat_rock.mp3', startSec: 28.0, durationSec: 17.2, targetRms: 0.27 },
};

/**
 * Slices a stereo seamless loop out of a decoded rock/metal AudioBuffer,
 * normalizes RMS/peak cleanly, and crossfades the seam so loops never click.
 */
function buildSeamlessLoop(ctx, decoded, { startSec = 0, durationSec = null, targetRms = 0.25 }) {
  const sr = decoded.sampleRate;
  const wantDur = durationSec ?? Math.max(12, decoded.duration - startSec - 0.4);
  const maxStart = Math.max(0, decoded.duration - wantDur - 0.4);
  const startFrame = Math.floor(Math.min(startSec, maxStart) * sr);
  const loopFrames = Math.max(sr, Math.min(Math.round(wantDur * sr), decoded.length - startFrame));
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

  const edgeSmooth = Math.min(96, Math.floor(loopFrames * 0.01));
  const endL = dstL[loopFrames - 1];
  const endR = dstR[loopFrames - 1];
  for (let i = 0; i < edgeSmooth; i++) {
    const w = i / edgeSmooth;
    dstL[i] = endL * (1 - w) + dstL[i] * w;
    dstR[i] = endR * (1 - w) + dstR[i] * w;
  }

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
    this.playlist = ROCK_PLAYLIST;
    this._bufferCache = new Map();
    this._playlistIndex = 0;
    this._activeExtra = null; // { id, source, gain } when playing tracks 2..7 from playlist
    this._rotateTimer = null;
    this._starting = null;
    this.onTrackChange = null;
  }

  getCurrentTrackLabel() {
    const idx = this._playlistIndex % this.playlist.length;
    const item = this.playlist[idx];
    return `${item.title} (${idx + 1}/${this.playlist.length})`;
  }

  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, volume));
    this._applyGains(0.06);
  }

  setState(state) {
    const prev = this.state;
    this.state = state;
    if (state !== prev) {
      // Clear any extra override when switching between menu and combat, or advance on new combat match
      if (state === 'menu') {
        this._playlistIndex = 0;
        this._stopExtraTrack(0.5);
      } else if (state === 'combat' && !this._activeExtra) {
        this._playlistIndex = 2; // Iron Thrash default combat track
      }
      this.onTrackChange?.(this.getCurrentTrackLabel());
    }
    this._applyGains(0.8);
    if (this.sound.ctx?.state === 'running') this.start();
  }

  async _loadBuffer(spec) {
    const cacheKey = `${spec.url}|${spec.durationSec ?? 'full'}`;
    if (this._bufferCache.has(cacheKey)) return this._bufferCache.get(cacheKey);
    const ctx = this.sound.ctx;
    const res = await fetch(spec.url);
    if (!res.ok) throw new Error(`Failed to load music track ${spec.url}: HTTP ${res.status}`);
    const decoded = await ctx.decodeAudioData(await res.arrayBuffer());
    const buf = buildSeamlessLoop(ctx, decoded, spec);
    this._bufferCache.set(cacheKey, buf);
    return buf;
  }

  _effectiveBusGain() {
    // Perceptual quadratic curve + output trim: ~5x quieter (-14 dB) at default 30%
    // with ultra-fine control across the quiet 1%–40% background range!
    const v = Math.max(0, Math.min(1, this.volume));
    return v * v * 0.65;
  }

  async start() {
    if (this._starting) return this._starting;
    this._starting = (async () => {
      const ctx = await this.sound.unlock();
      if (!ctx || this.tracks.combat) return;
      this.bus = ctx.createGain();
      this.bus.gain.value = this._effectiveBusGain();
      this.bus.connect(this.sound.output);

      const entries = Object.entries(CORE_SPECS);
      const decodedList = await Promise.all(
        entries.map(async ([name, spec]) => [name, await this._loadBuffer(spec)])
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
      this._playlistIndex = this.state === 'combat' ? 2 : 0;
      this._applyGains(0.6);
      this.onTrackChange?.(this.getCurrentTrackLabel());
      this._scheduleNextRotation();
    })()
      .catch((err) => {
        console.warn('MusicPlayer failed to load tracks:', err);
      })
      .finally(() => {
        this._starting = null;
      });
    return this._starting;
  }

  _scheduleNextRotation() {
    if (this._rotateTimer) clearTimeout(this._rotateTimer);
    // Automatically cycle through all 7 full rock/metal tracks every 75 seconds!
    this._rotateTimer = setTimeout(() => {
      if (this.sound.ctx?.state === 'running' && this.tracks.combat) {
        this.nextTrack();
      }
    }, 75000);
  }

  async nextTrack() {
    const ctx = await this.sound.unlock();
    if (!ctx) return;
    if (!this.tracks.combat) await this.start();
    if (!this.bus) return;

    this._playlistIndex = (this._playlistIndex + 1) % this.playlist.length;
    const item = this.playlist[this._playlistIndex];
    this.onTrackChange?.(this.getCurrentTrackLabel());
    this._scheduleNextRotation();

    // If cycling back onto the two already-running core stems, crossfade right into them!
    if ((this.state === 'menu' && item.id === 'menu_rock') || (this.state === 'combat' && item.id === 'combat_rock')) {
      this._stopExtraTrack(0.7);
      this._applyGains(0.7);
      return;
    }

    try {
      const buffer = await this._loadBuffer(item);
      this._stopExtraTrack(0.65);

      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(this.bus);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      source.start(0);

      this._activeExtra = { id: item.id, source, gain };
      this._applyGains(0.7);
    } catch (err) {
      console.warn('Failed to switch track:', err);
    }
  }

  _stopExtraTrack(fade = 0.5) {
    if (!this._activeExtra) return;
    const old = this._activeExtra;
    this._activeExtra = null;
    const ctx = this.sound.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      old.gain.gain.setTargetAtTime(0, now, Math.max(0.02, fade / 3));
      setTimeout(() => {
        try { old.source.stop(); old.source.disconnect(); old.gain.disconnect(); } catch (_) {}
      }, Math.round(fade * 1000) + 120);
    } catch (_) {}
  }

  _applyGains(fade) {
    const ctx = this.sound.ctx;
    if (!ctx || !this.bus) return;
    const now = ctx.currentTime;
    const timeConstant = Math.max(0.02, fade / 3);
    this.bus.gain.setTargetAtTime(this._effectiveBusGain(), now, 0.025);
    const hasExtra = Boolean(this._activeExtra);
    for (const [name, track] of Object.entries(this.tracks)) {
      const target = !hasExtra && name === this.state ? 1 : 0;
      track.gain.gain.setTargetAtTime(target, now, timeConstant);
    }
    if (this._activeExtra) {
      this._activeExtra.gain.gain.setTargetAtTime(1, now, timeConstant);
    }
  }
}
