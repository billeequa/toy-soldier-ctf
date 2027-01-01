# Game audio

Keep falling shells silent throughout flight, including artillery in multiplayer. Never add an incoming-shell whistle, descending tone, or shell or casing hitting the ground or floor. Firing, reload mechanisms, explosions, and the brief ear ring after a nearby blast are separate effects.

## Soundtrack conventions

- Standardize all newly imported music tracks to 128 kbps, 44.1 kHz, stereo MP3 in `assets/music/` using `snake_case` filenames.
- Keep soundtrack pools separated by context in `src/audio/MusicPlayer.js`:
  - **Menu / Map Selection** (`MENU_TRACKS`), **Victory** (`VICTORY_TRACKS`), and **Defeat** (`DEFEAT_TRACKS`) play only on their respective screens and never enter gameplay rotation.
  - **Match Start** (`MATCH_START_TRACKS`) open new matches and also rotate in gameplay alongside unlabeled gameplay tracks (`ROCK_PLAYLIST`).
- Gameplay playback picks tracks in random order excluding repeats within the last 6 songs (`NO_REPEAT_WINDOW = 6`).
- Display only the clean track title in the UI — never show track counts, playlist indices, or genre labels.
