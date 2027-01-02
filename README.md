# Toy Soldier CTF

A lightweight, combined-arms 3rd-person WebGL shooter built with Three.js ES modules. Runs offline in a desktop browser or online via Quick Host WebRTC rooms and an optional dedicated Node.js server.

![Infantry crossing Flanders Field under shellfire](docs/flanders-field.jpg)

| | |
| --- | --- |
| ![Firing the tank's main gun in Mekong Valley](docs/tank.jpg) | ![Cobra cockpit over the river](docs/helicopter.jpg) |
| ![Calling in artillery from the spotter drone](docs/artillery-spotter.jpg) | ![Glacier Outpost](docs/glacier-outpost.jpg) |

---

## Quick Start

- **Downloaded game**: Extract the ZIP and double-click **play.bat** on Windows (or open **Toy-Soldier-CTF.html** directly in a desktop browser). Solo matches work completely offline; internet access is only needed for Quick Host room codes.
- **Source checkout**: Double-click **play.bat** or launch with Python 3:

```bash
python play.py
```

This serves the game at `http://127.0.0.1:8080/` with Three.js, PeerJS, SFX, and music bundled locally.

- **Build the portable standalone HTML** (requires Node.js 22+):

```bash
npm ci
npm run build
```

The single-file build is written to `dist/Toy-Soldier-CTF.html`.

- **Crash logs**: Running via `play.bat` / `python play.py` writes `crash.log` next to the game on caught errors or WebGL context loss, and keeps the last five gameplay samples in `last-session.log`. No logs are uploaded.

---

## Multiplayer

### Quick Host (Room Codes — No Server Required)

1. Open the game, pick your name and match settings, then choose **Play → Host Game → Create Match** (optional room password).
2. Click **Copy Code** and share it with friends. Friends choose **Join Game**, paste the code, and enter the password if set.
3. Click **Start / Resume** when ready; guests click **Enter Match**. Up to 8 human players can join within the configured team size, with bots filling remaining slots.

The creator's tab runs the match simulation (transferring host controls lets another player pause or restart; closing the creator's tab ends the room). PeerJS Cloud handles signaling and STUN establishes direct WebRTC connections. Self-hosted builds may supply a `toy-soldier-ice` meta tag pointing to an HTTPS endpoint returning short-lived `RTCIceServer` entries; never commit permanent relay credentials.

### Dedicated Server

```bash
npm ci
npm run server
```

Serves both the web client and WebSocket server on `http://127.0.0.1:8080/` (configurable via `PORT`, `HOST`, `TOY_SOLDIER_PASSWORD`, or `npm run server -- server.example.json`). Fixed 30 Hz authoritative simulation with 15 Hz snapshots, local on-foot prediction, and 200 ms hitscan rewind.

---

## Features

### Modes & Battlefields
- **Four game modes**:
  - **Hardcore (Default)**: 3 lives per soldier, no health regeneration, finite vehicle fleets (lost for the round when destroyed).
  - **Conquest**: Capture and hold objectives to drain enemy tickets, with live tactical deployment (`Tab` / respawn map).
  - **Capture the Flag (CTF)** and **Team Deathmatch (TDM)**: Classic objective and elimination modes with 30-second vehicle replenishment waves.
- **Nine battlefields**: **Mekong Valley**, **Alpine Fjord**, **Redrock Oasis**, **Pacific Island**, **Maple Hollow**, **Sands of Aral**, **Flanders Field**, **Deep Salt Mine**, and **Glacier Outpost** — each with enterable structures, landmark rooftops, graded vehicle roads, destructible cover, permanent stacking craters, tank ruts, and dynamic weather/time of day.
- **Flexible match setup**: 1–32 players per side, Relaxed / Standard / Veteran bot difficulty, custom Conquest tickets, and per-class vehicle toggles.

### Infantry, Ranks & Squad Tactics
- **Real names & Army ranks**: Blue team fields 1940s American surnames, Red team fields Russian surnames, and human players carry the rank of **Maj.** Bots spawn across three skill tiers — **Pvt.** (rookies), **Cpl.** (regulars), and a few standout **Capt.** (lions) per team — with in-world overhead rank insignia.
- **Rifle bayonet (`V`)**: Standard rifles carry a fixed bayonet. `V` commits you to a lunge that reaches just under two metres past the blade. It only wounds while the blade is driven forward, so aim and timing matter. Bots follow the same rules.
- **Spectating**: After you die, watch living teammates. `Space` or left click moves to the next one. In Conquest, choose Watch battle on the map; `Enter` brings the map back.
- **Blast deafness**: A close explosion dulls and quiets the battle and makes your ears ring for a few seconds. Tank and helicopter crews are better protected.
- **Squad orders**: **Middle-click (scroll wheel click)** directs 2–3 nearby friendly soldiers to aggressively push the marked spot or enemy target with a 3D tactical beacon. Keys `8` / `9` / `0` issue Follow, Defend, and Capture/Advance orders.
- **Weapons & Point Shop (`B`)**: Finite magazines with shared ammo pools and field resupply pickups. Includes Assault Rifle, Service Pistol, SMG, Pump Shotgun, Longshot Sniper (hitscan), Heavy MG (deployable bipod), Thumper Grenade Launcher, Anti-Tank Rifle, Bazooka, MANPADS (`Y`), frag/sticky grenades (`G`/`X`), shields, medkits, thermal goggles (`N` at night), and FPV quad/hex drones (`Q`).
- **Combined-arms bots**: Infantry push cover-to-cover, react to incoming fire, spot and shoot enemy drones (with realistic low accuracy against agile drones), and crew tanks, helicopters, gunboats, technicals, and SAM pickups.

### Vehicles, Drones & Artillery
- **M60 Patton Tank**: Sloped heavy frontal glacis armor (`0.42×` damage vs. small arms and Bazooka with metallic ricochet clanks, sparks, and popups; flank/rear and heavy ordnance deal full damage), 105mm cannon, coax MG, stabilized gun sight (`V`), hull breach of walls, and rear-deck riders.
- **AH-1 Cobra Helicopter**: Raised flight ceilings (`280m` free flight, `155m` hover/orbit), customizable hangar stores (`F` at airbase: rockets, strafing rockets, bombs, napalm, air-to-surface missiles, HARM) plus built-in wingtip AAMs (`Shift`), FLIR gunner view (`V`), flares (`R`), audible rotary cannon fire from the ground, and bold standoff bot pilots that climb above tank sights and retreat to repair when damaged.
- **Vehicle damage states**: Below **35% HP**, running vehicles sputter/misfire audibly and trail heavy dark engine smoke and sparks. Destroyed vehicles leave destructible battlefield hulks.
- **Artillery & Spotter Drone**: Press `E` at your base howitzer to hand-toss a spotter drone (`V` overhead view, `LMB` call in a shell, `T` auto-aim, `E`/`Q` recall). Uncrewed howitzers shell the largest reported enemy concentration automatically.
- **FPV & Fixed-Wing Drones**: Launch handheld quad/hex FPVs (`Q`) or base Pilot Shack delta-wing kamikaze drones (`E`). Operators stay physically exposed on the ground and hear audio from their soldier's position.
- **River Gunboats, Technical Pickups & Mobile SAMs**: Multi-seat ground and water vehicles with anti-air capability.

---

## Controls

| Key | Action |
| --- | --- |
| `W A S D` | Move / Drive vehicles / Fly helicopters & drones |
| `Mouse` | Aim / Look / Steer aircraft |
| `Left Click` | Fire / Tank cannon / Helicopter minigun / Call artillery shell / Detonate FPV |
| `Right Click` | Aim or scope / Tank coax MG / Fire selected helicopter store / Spotter zoom |
| `Middle Click` | Direct 2–3 nearby friendly soldiers to push the crosshair spot or target |
| `V` | **Rifle bayonet thrust** on foot / Helicopter FLIR / Tank gun sight / Spotter overhead view |
| `Space` | Jump / Vehicle brake / Ascend in helicopter or drone / Deploy or cut parachute |
| `Ctrl` | Crouch (toggle with the heavy machine gun). Hold while facing downhill to slide, or crouch out of a sprint. Descend in a helicopter or drone. |
| `Shift` | Sprint on foot / Helicopter AAM launch / Drone boost |
| `R` | Reload on foot / Helicopter flares |
| `E` | Enter or exit vehicle / Operate artillery or Pilot Shack / Recall spotter drone |
| `F` | Switch vehicle seat / Open hangar loadout outside a parked friendly helicopter |
| `Q` | Launch FPV quad or hex drone / Detonate or recall in flight |
| `G` / `X` / `Y` | Frag grenade / Anti-tank sticky grenade / Equip MANPADS |
| `T` | Artillery spotter auto-aim / Lock FLIR missile ground marker |
| `1`–`7` / Scroll | Switch weapons & equipment / Select helicopter store (`1`–`2`) |
| `8` / `9` / `0` | Squad order: Follow / Defend here / Capture or advance |
| `N` | Toggle thermal goggles (night matches) |
| `B` | Open / Close Point Shop (inside friendly base / armory or while respawning) |
| `Tab` / `K` | Toggle battlefield map / Hold for scoreboard |
| `]` / `F10` / `Esc` | Skip music track / Toggle fullscreen / Pause menu |

---

## Display, Audio & Music

- **Graphics & FPS**: Targets 144 FPS by default with **Hold Target FPS** dynamic resolution scaling on Chromium GPUs. **Settings → Graphics & FPS** provides Performance / Balanced / High / Ultra presets, controls for volumetric light, material detail, anti-aliasing, ambient occlusion, shadows, foliage and draw distance, a live graphics-card readout, and optional HDR post-processing (automatically bypassed on software WebGL renderers).
- **Audio**: Independent music (30%) and effects (75%) sliders, spatialized explosions with distant low-passed thumps, supersonic bullet near-miss whizzes, armor ricochet clanks, engine sputtering below 35% HP, and ground-audible helicopter minigun bursts.
- **Offline Soundtrack**: Contextual menu, match-start, victory, and defeat music plus a randomized gameplay rotation that avoids repeating any track within 6 songs (`]` to skip). See [music credits](assets/music/LICENSE-CC0.txt) and [effects credits](assets/sfx/LICENSE-CC0.txt).

---

## Development, Testing & Modding

```bash
npm ci
npm test                                                                     # Headless simulation & multiplayer server tests
npm run simulate -- --map lagoon_islands --mode conquest --team-size 20 --seconds 60
```

Browser regression suites, including two-client multiplayer (with Playwright Chromium installed). This starts its own local servers and runs several sections at once:

```bash
python tests/run_browser.py                # everything
python tests/run_browser.py tank maps_1    # only sections whose name contains a word
```

To add a browser check, write a function that takes the page, list it in its suite's `SECTIONS`, and add it to `JOBS` in `tests/run_browser.py`. Frames are drawn only in `tests/drawing_smoke.py`; everywhere else drawing is skipped, because software rendering is slow.

### Extending the Game
- **Weapons & Shop**: Add entries to `WEAPONS` or `SHOP_CONSUMABLES` in `src/registries/weapons.js`.
- **Game Modes**: Subclass `BaseMode` (`src/modes/BaseMode.js`) and register it in `src/registries/gameModes.js`.
- **Maps**: Register map definitions in `src/registries/maps.js`.
- **Models**: Add or wrap `.glb`/`.gltf` rigs in `src/registries/characterModels.js`.
