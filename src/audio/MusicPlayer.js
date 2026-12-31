// All tracks ship offline. These instrumentals can open the first match.
const BATTLE_TRACKS = [
  { id: 'apex_engagement', title: 'Apex Engagement', url: './assets/music/apex_engagement.mp3' },
  { id: 'broken_curb', title: 'Broken Curb', url: './assets/music/broken_curb.mp3' },
  { id: 'concrete_teeth', title: 'Concrete Teeth', url: './assets/music/concrete_teeth.mp3' },
  { id: 'iron_momentum', title: 'Iron Momentum', url: './assets/music/iron_momentum.mp3' },
  { id: 'point_of_impact', title: 'Point of Impact', url: './assets/music/point_of_impact.mp3' },
  { id: 'track_breaker', title: 'Track Breaker', url: './assets/music/track_breaker.mp3' },
  { id: 'redline', title: 'Redline', url: './assets/music/redline.mp3' },
  { id: 'blacktop_siege', title: 'Blacktop Siege', url: './assets/music/blacktop_siege.mp3' },
];

export const ROCK_PLAYLIST = [
  ...BATTLE_TRACKS,
  { id: 'menu_rock', title: 'Heavy Dungeon', url: './assets/music/menu_rock.mp3' },
  { id: 'megasong', title: 'Megasong', url: './assets/music/megasong.mp3' },
  { id: 'combat_rock', title: 'Iron Thrash', url: './assets/music/combat_rock.mp3' },
  { id: 'heavy_battle_2', title: 'Heavy Battle II', url: './assets/music/heavy_battle_2.mp3' },
  { id: 'shadows', title: 'Shadows Awaken', url: './assets/music/shadows.mp3' },
  { id: 'jrpg_rock', title: 'Epic Rock Assault', url: './assets/music/jrpg_rock.mp3' },
  { id: 'punk_metal', title: 'W4CK Garage Punk', url: './assets/music/punk_metal.mp3' },
  { id: 'determination', title: 'Determination', url: './assets/music/determination.mp3' },
  { id: 'bravery_demon', title: 'Bravery Demon', url: './assets/music/bravery_demon.ogg' },
  { id: 'bravery_vampire', title: 'Bravery Vampire', url: './assets/music/bravery_vampire.ogg' },
  { id: 'isle_of_avalon', title: 'Isle of Avalon', url: './assets/music/isle_of_avalon.mp3' },
];

export function shufflePlaylist(items, previous = null) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  if (list.length > 1 && list[0] === previous) [list[0], list[1]] = [list[1], list[0]];
  return list;
}

// Play complete tracks without retaining decoded albums in memory.
export class MusicPlayer {
  constructor(sound) {
    this.sound = sound;
    this.volume = 0.3;
    this.state = 'menu';
    this.playlist = shufflePlaylist(ROCK_PLAYLIST);
    this.index = 0;
    this.firstBattle = true;
    this.bus = null;
    this.audio = null;
    this.onTrackChange = null;
  }

  getCurrentTrackLabel() {
    return this.playlist[this.index].title;
  }

  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, volume));
    this._mix();
  }

  setState(state) {
    this.state = state;
    // Open the first match with a new instrumental. Move it out of the
    // unplayed queue so a pause, respawn or restart never repeats the opener.
    if (state === 'combat' && this.firstBattle) {
      this.firstBattle = false;
      const next = this.playlist.findIndex((item, i) => i >= this.index && BATTLE_TRACKS.includes(item));
      if (next > this.index) {
        const [opener] = this.playlist.splice(next, 1);
        this.playlist.splice(++this.index, 0, opener);
        if (this.audio) this._play();
        else this.onTrackChange?.(this.getCurrentTrackLabel());
      }
    }
    this._mix();
  }

  _mix() {
    if (!this.bus) return;
    const trim = this.state === 'combat' ? 0.52 : 0.68;
    this.bus.gain.setTargetAtTime(this.volume ** 2 * trim, this.sound.ctx.currentTime, 0.03);
  }

  start() {
    const ctx = this.sound.ctx;
    if (ctx?.state !== 'running') return;
    if (!this.audio) {
      this.bus = ctx.createGain();
      this.bus.gain.value = 0;
      this.bus.connect(this.sound.output);
      this.audio = new Audio();
      ctx.createMediaElementSource(this.audio).connect(this.bus);
      this.audio.onended = () => this.nextTrack();
      this._play();
    } else if (!this.loading && this.audio.src && this.audio.paused) this._resume();
  }

  _resume() {
    this.audio.play().catch(error => {
      if (error.name !== 'AbortError') console.warn('Music playback failed', error);
    });
  }

  async _play() {
    // The offline launcher doesn't serve byte ranges. Keep just one compressed
    // track in memory so Chromium can seek to any point without a second GET.
    this.loading?.abort();
    const request = this.loading = new AbortController();
    this.onTrackChange?.(this.getCurrentTrackLabel());
    try {
      const response = await fetch(this.playlist[this.index].url, { signal: request.signal });
      if (!response.ok) throw new Error('Track unavailable (' + response.status + ')');
      const blob = await response.blob();
      if (request.signal.aborted) return;
      if (this.objectURL) URL.revokeObjectURL(this.objectURL);
      this.objectURL = URL.createObjectURL(blob);
      this.audio.src = this.objectURL;
      this._mix();
      this._resume();
    } catch (error) {
      if (error.name !== 'AbortError') console.warn('Music load failed', error);
    } finally {
      if (this.loading === request) this.loading = null;
    }
  }

  nextTrack() {
    const previous = this.playlist[this.index];
    if (++this.index === this.playlist.length) {
      this.playlist = shufflePlaylist(this.playlist, previous);
      this.index = 0;
    }
    if (this.audio) this._play();
    else this.sound.unlock().then(() => this.start());
  }
}
