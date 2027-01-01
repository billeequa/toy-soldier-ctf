// All tracks ship offline as standardized 128 kbps 44.1 kHz stereo MP3 (plus legacy OGG).
// Contextual pools: menu, victory, and defeat tracks never play in gameplay rotation.
// Match-start tracks open new matches and also rotate in gameplay alongside unlabeled tracks.

export const MENU_TRACKS = [
  { id: 'on_the_line', title: 'On the Line', url: './assets/music/on_the_line.mp3' },
];

export const VICTORY_TRACKS = [
  { id: 'signal_fires', title: 'Signal Fires', url: './assets/music/signal_fires.mp3' },
  { id: 'what_we_held', title: 'What We Held', url: './assets/music/what_we_held.mp3' },
];

export const DEFEAT_TRACKS = [
  { id: 'last_post_in_d', title: 'Last Post in D', url: './assets/music/last_post_in_d.mp3' },
  { id: 'one_yard_short', title: 'One Yard Short', url: './assets/music/one_yard_short.mp3' },
];

export const MATCH_START_TRACKS = [
  { id: 'final_stance', title: 'Final Stance', url: './assets/music/final_stance.mp3' },
  { id: 'iron_grip', title: 'Iron Grip', url: './assets/music/iron_grip.mp3' },
  { id: 'locked_in_motion', title: 'Locked in Motion', url: './assets/music/locked_in_motion.mp3' },
  { id: 'peak_hour_ritual', title: 'Peak Hour Ritual', url: './assets/music/peak_hour_ritual.mp3' },
  { id: 'redline_ambush', title: 'Redline Ambush', url: './assets/music/redline_ambush.mp3' },
  { id: 'the_iron_gate', title: 'The Iron Gate', url: './assets/music/the_iron_gate.mp3' },
  { id: 'thunder_at_the_gates', title: 'Thunder at the Gates', url: './assets/music/thunder_at_the_gates.mp3' },
  { id: 'break_formation', title: 'Break Formation', url: './assets/music/break_formation.mp3' },
  { id: 'dust_runner', title: 'Dust Runner', url: './assets/music/dust_runner.mp3' },
  { id: 'lockstep', title: 'Lockstep', url: './assets/music/lockstep.mp3' },
  { id: 'splinter_run', title: 'Splinter Run', url: './assets/music/splinter_run.mp3' },
];

export const ROCK_PLAYLIST = [
  ...MATCH_START_TRACKS,
  { id: 'apex_engagement', title: 'Apex Engagement', url: './assets/music/apex_engagement.mp3' },
  { id: 'broken_curb', title: 'Broken Curb', url: './assets/music/broken_curb.mp3' },
  { id: 'concrete_teeth', title: 'Concrete Teeth', url: './assets/music/concrete_teeth.mp3' },
  { id: 'iron_momentum', title: 'Iron Momentum', url: './assets/music/iron_momentum.mp3' },
  { id: 'knuckles_and_concrete', title: 'Knuckles and Concrete', url: './assets/music/knuckles_and_concrete.mp3' },
  { id: 'low_pressure_system', title: 'Low Pressure System', url: './assets/music/low_pressure_system.mp3' },
  { id: 'point_of_impact', title: 'Point of Impact', url: './assets/music/point_of_impact.mp3' },
  { id: 'teeth_on_the_asphalt', title: 'Teeth on the Asphalt', url: './assets/music/teeth_on_the_asphalt.mp3' },
  { id: 'track_breaker', title: 'Track Breaker', url: './assets/music/track_breaker.mp3' },
  { id: 'redline', title: 'Redline', url: './assets/music/redline.mp3' },
  { id: 'blacktop_siege', title: 'Blacktop Siege', url: './assets/music/blacktop_siege.mp3' },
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

export const ALL_TRACKS = [
  ...MENU_TRACKS,
  ...VICTORY_TRACKS,
  ...DEFEAT_TRACKS,
  ...ROCK_PLAYLIST,
];

export const NO_REPEAT_WINDOW = 6;

export function shufflePlaylist(items, previous = null) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  if (list.length > 1 && list[0] === previous) [list[0], list[1]] = [list[1], list[0]];
  return list;
}

/** Pick a random track from `pool`, excluding any ID in the last `windowSize` entries of `recentIds`. */
export function pickRandomTrack(pool, recentIds = [], windowSize = NO_REPEAT_WINDOW) {
  if (!pool.length) return null;
  const maxBlocked = Math.min(windowSize, pool.length - 1);
  const blocked = new Set(maxBlocked > 0 ? recentIds.slice(-maxBlocked) : []);
  const eligible = pool.filter(track => !blocked.has(track.id));
  const candidates = eligible.length ? eligible : pool;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

// Play complete tracks without retaining decoded albums in memory.
export class MusicPlayer {
  constructor(sound) {
    this.sound = sound;
    this.volume = 0.3;
    this.state = 'menu';
    this.playlist = shufflePlaylist(ROCK_PLAYLIST);
    this.index = 0;
    this.recentIds = [];
    this._lastContextTrack = { menu: null, victory: null, defeat: null };
    this.currentTrack = MENU_TRACKS[0];
    this.bus = null;
    this.audio = null;
    this.onTrackChange = null;
  }

  getCurrentTrackLabel() {
    return this.currentTrack?.title ?? '';
  }

  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, volume));
    this._mix();
  }

  _recordGameplay(track) {
    if (!track) return;
    this.recentIds.push(track.id);
    if (this.recentIds.length > NO_REPEAT_WINDOW) {
      this.recentIds.splice(0, this.recentIds.length - NO_REPEAT_WINDOW);
    }
    const idx = this.playlist.indexOf(track);
    if (idx >= 0) this.index = idx;
  }

  _selectFromPool(pool, stateKey, isGameplay = false) {
    let chosen;
    if (isGameplay) {
      chosen = pickRandomTrack(pool, this.recentIds, NO_REPEAT_WINDOW);
      this._recordGameplay(chosen);
    } else {
      const prev = this._lastContextTrack[stateKey];
      chosen = pickRandomTrack(pool, prev ? [prev] : [], 1);
      if (chosen) this._lastContextTrack[stateKey] = chosen.id;
    }
    if (!chosen) return;
    const changed = this.currentTrack?.id !== chosen.id;
    this.currentTrack = chosen;
    if (this.audio) {
      if (changed || this.audio.ended || !this.audio.src) this._play();
      else this._resume();
    } else {
      this.onTrackChange?.(this.getCurrentTrackLabel());
    }
  }

  setState(state) {
    const prevState = this.state;
    this.state = state;

    if (state === 'paused') {
      // Keep the current gameplay song playing quietly while paused.
      this._mix();
      return;
    }

    if (state === 'combat') {
      // Unpausing resumes the active gameplay track; a fresh match opens with a Match Start song.
      if (prevState !== 'paused' && prevState !== 'combat') {
        this._selectFromPool(MATCH_START_TRACKS, 'combat', true);
      }
      this._mix();
      return;
    }

    if (state === 'menu') {
      if (prevState !== 'menu' || !MENU_TRACKS.some(t => t.id === this.currentTrack?.id)) {
        this._selectFromPool(MENU_TRACKS, 'menu', false);
      }
      this._mix();
      return;
    }

    if (state === 'victory') {
      this._selectFromPool(VICTORY_TRACKS, 'victory', false);
      this._mix();
      return;
    }

    if (state === 'defeat') {
      this._selectFromPool(DEFEAT_TRACKS, 'defeat', false);
      this._mix();
      return;
    }

    this._mix();
  }

  _mix() {
    if (!this.bus) return;
    const trim = this.state === 'combat' ? 0.52 : this.state === 'paused' ? 0.38 : 0.68;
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
      this.audio.onended = () => this._onTrackEnded();
      this._play();
    } else if (!this.loading && this.audio.src && this.audio.paused) this._resume();
  }

  _onTrackEnded() {
    if (this.state === 'combat' || this.state === 'paused') {
      this._selectFromPool(ROCK_PLAYLIST, 'combat', true);
    } else if (this.state === 'victory') {
      this._selectFromPool(VICTORY_TRACKS, 'victory', false);
    } else if (this.state === 'defeat') {
      this._selectFromPool(DEFEAT_TRACKS, 'defeat', false);
    } else {
      // Loop menu / map-selection music cleanly.
      if (this.audio) this._play();
    }
  }

  _resume() {
    this.audio.play().catch(error => {
      if (error.name !== 'AbortError') console.warn('Music playback failed', error);
    });
  }

  async _play() {
    // The offline launcher doesn't serve byte ranges. Keep just one compressed
    // track in memory so Chromium can seek to any point without a second GET.
    if (!this.currentTrack) return;
    this.loading?.abort();
    const request = this.loading = new AbortController();
    this.onTrackChange?.(this.getCurrentTrackLabel());
    try {
      const response = await fetch(this.currentTrack.url, { signal: request.signal });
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
    if (this.state === 'victory') {
      this._selectFromPool(VICTORY_TRACKS, 'victory', false);
    } else if (this.state === 'defeat') {
      this._selectFromPool(DEFEAT_TRACKS, 'defeat', false);
    } else if (this.state === 'menu') {
      this._selectFromPool(MENU_TRACKS.length > 1 ? MENU_TRACKS : ROCK_PLAYLIST, 'menu', MENU_TRACKS.length <= 1);
    } else {
      this._selectFromPool(ROCK_PLAYLIST, 'combat', true);
    }
    if (!this.audio) this.sound.unlock?.().then(() => this.start());
  }
}
