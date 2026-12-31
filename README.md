# Toy Soldier CTF

A lightweight, modular 3rd-person WebGL sandbox game (Fortnite-style over-the-shoulder view) built with Three.js ES modules.

![Infantry crossing Flanders Field under shellfire](docs/flanders-field.jpg)

| | |
| --- | --- |
| ![Firing the tank's main gun in Mekong Valley](docs/tank.jpg) | ![Cobra cockpit over the river](docs/helicopter.jpg) |
| ![Calling in artillery from the spotter drone](docs/artillery-spotter.jpg) | ![Glacier Outpost](docs/glacier-outpost.jpg) |

## Quick Start

**Downloaded game** — Extract the ZIP. On Windows double-click **play.bat**. On other systems open **Toy-Soldier-CTF.html** in a desktop browser. This runs entirely from your computer. Solo games work offline. Internet access is needed for room codes.

**Source checkout** — Double-click **play.bat** or run the local launcher with Python 3.

```bash
python play.py
```

This starts a local server at `http://127.0.0.1:8080/` and opens the game in your browser. Everything (including Three.js) is bundled locally so it works completely offline. The main menu remembers your username for solo and multiplayer games. The **Play** tab selects the map, mode and team size. **Match options** contains weather, time of day, bots, tickets and vehicle settings.

**Crash logs**. Launch with `play.bat` or `python play.py` and Python 3 installed. The local launcher writes `crash.log` next to the game on a caught error or graphics reset. If the browser exits abruptly, copy `last-session.log` before starting another match. It contains the last five gameplay samples, taken three seconds apart. Opening the HTML directly uses the browser download folder for caught errors. No logs are uploaded.

To build the portable HTML yourself, run `npm ci` followed by `npm run build`. The file in `dist/` contains the game, Three.js, PeerJS, effects and all existing music.

## Quick Host (MP3)

1. Each player opens their own copy of the game. Choose your name and match settings, then select **Host Game** and **Create Match**. Optionally set a password just for this room.
2. Select **Copy Code**. Friends select **Join Game** in their local copies, paste the code, choose their names and enter the password if required.
3. Select **Start / Resume** when ready. Guests select **Enter Match**. Friends can join during play. Up to eight humans can play within the selected team sizes, with bots taking the other slots.

The creator's tab runs the simulation. Keep it open and active. Transferring match controls lets a friend pause or restart. Closing or reloading the creator's tab ends the room. Room codes are random and last for one session. Share passwords separately.

PeerJS Cloud handles signaling and STUN helps establish direct WebRTC connections. No port forwarding or dedicated game server is needed. Some networks block direct connections. The local build has no TURN account. A self-hosted build can set a `toy-soldier-ice` meta tag whose content is an HTTPS endpoint returning a JSON array of RTCIceServer entries with short-lived relay credentials. Never put permanent relay secrets in this project. The dedicated server remains available.

Run `python tests/quick_host_browser.py` with the offline launcher running, npm dependencies installed and Playwright Chromium available. It runs two WebRTC clients with local signaling. Set `TOY_SOLDIER_LIVE_SIGNAL=1` to use PeerJS Cloud.

## Features

- **Shoulder camera**: Smooth right-click aim and a camera that pulls in around walls and close cover. The reticle warns when a muzzle cannot clear cover.
- **Nine battlefields** with distinct routes, elevations, cover, and enterable depots, lodges, relay stations and lookout posts. Multiple entrances let infantry flank defenders, while separate graded routes connect the bases and keep vehicle access open.
  - **Mekong Valley** links Supply Depot, Signal Hill and Terrace Farm. The wooded west bluff gives a longer approach above the valley.
  - **Alpine Fjord** climbs from Avalanche Gate and Glacier Depot to Weather Station. The pine ridge offers higher sightlines and approaches from either end.
  - **Redrock Oasis** links Wash Crossing, Mesa Yard and Oasis Market. The canyon shelf overlooks the lower road and offers cover across its approaches.
  - **Pacific Island** links the beachhead and the north battery across a volcanic ridge.
  - **Maple Hollow** follows a Vermont village and a wooded flank.
  - **Sands of Aral** is a dry salt basin with long sightlines for tanks, broken piers, and three stranded cargo ships with breached holds and climbable weather decks.
  - **Flanders Field** is a First World War front: churned mud, flooded shell holes, trench lines, duckboards, wrecked tanks and a ruined Cloth Hall.
  - **Deep Salt Mine** and **Glacier Outpost** are described below.
  - **Coral Lagoon** connects Reed Landing, Radio Island and Palm Landing by a low road and a western island route, with a boat channel along the opposite shore.
- **Living maps**: every map has its own horizon, set pieces, trees and ground cover. The Deep Salt Mine is a quartz-white cavern with ore trains, stepped quarries, brine pools and rows of floodlights with dim ground between them. It has no time of day or weather. Glacier Outpost has a trapped icebreaker, a crashed plane, crevasses, hot springs and an aurora.
- **Tank ruts**: tracks press a trough between two ridges of soil. Repeated passes over the same ground wear it deeper and flatten the grass.
- **Steep ground slows you down**: soldiers scramble up banks instead of sprinting up them.
- **Sunken spawns**: each team starts in a dugout cut into its trench line, with three ramps up to open ground.
- **Craters**: shells, bombs and wrecks dig holes that last the whole match. Repeated hits overlap and deepen them. They give infantry cover, and tanks drive straight through.
- **Water**: a tank, pickup or truck that stays under water for ten seconds is lost with its crew. An abandoned one is lost within a few seconds and leaves a wreck.
- **Vehicle rewards**: destroying a tank pays 250 points, a helicopter 200, a gunboat 150, a SAM pickup 125 and a technical 100. A tank that kills a helicopter, or a helicopter that kills a tank, earns 100 more.
- **Trenches and armories**. Open the map with `Tab` to find the brown trench lines. Each team has a roofed armory behind its flag with a front ramp and two side exits. Use `B` inside or elsewhere in the friendly base zone.
- **Drone patrols**. Field operators start near groups of teammates, crawl between map routes and relocate between launches. Infantry scan their surroundings and entrances. A patrol drone that spots an exposed enemy shares the last visible position with its squad. In Hardcore, each team can field one bot patrol drone at a time, or two with 16 or more soldiers per team.
- **Drone controls**. Steer with the mouse. Use `WASD`, `Space` and `Ctrl` for rotorcraft, or `W/S` for throttle and `A/D` for bank on a fixed wing. Left click, `E` or `Q` detonates the warhead. Colliding drones detonate even on the same team.
- **Landmark routes**. Press `Tab` to see the road, ridge or island flank, connecting trails and named buildings. Gold footprints mark Lantern Temple, Summit Tram, Sun Gate, Beacon Point, Coastal Battery and Cider Mill. Each has a covered passage and opposing stairs to an exposed firing deck.
- **Grounded infantry**: Shorter jumps, quicker braking, lighter stride motion, and distinct footsteps and impacts on terrain and hard surfaces. The starter rifle has its own shot report, muzzle flash, and recoil recovery.
- **Weapons and Point Shop** (`B`). Use the shotgun for rooms, SMG for short approaches, rifle at midfield and Longshot Sniper for long sightlines. Start with 1,000 points, a rifle and a service pistol. Scroll to equip the pistol. Each gun comes with three magazines total. The HUD shows loaded rounds and the total available to that gun. Rifles, snipers and heavy machine guns share reserves, as do pistols and SMGs. Fallen soldiers leave ammunition and any non-default guns. Outdoor foxholes contain random ammunition boxes.
- **MANPADS**. Open the armory with `B` and buy two missiles for 575 points in **Ordnance**. Carry up to four. Equip with `Y` or scroll. Aim for 1.15 seconds at a visible enemy helicopter, fixed wing or heavy hex within 190 m. Click once per missile. The lock stays active for a second shot, then the launcher reloads for seven seconds.
- **Combined-arms bots** use terrain routes and doorways, take cover and operate vehicles. Order up to three friendly infantry to follow (`8`), defend your current position (`9`), or capture (`0`). Look toward a Conquest site to select it, or let the squad select the nearest available objective. In CTF the squad pursues the flag. In Team Deathmatch it advances on the enemy.
- **Match options** are saved in the browser. Set 1–32 players per side, choose Relaxed, Standard, or Veteran bots, set 25–500 Conquest tickets per team, and enable vehicle classes individually for both teams. Leave tickets blank for the default `max(100, team size × 8)`. Play or restart to apply changes. Reset match options restores 20v20, Standard bots, automatic tickets, and all vehicle classes.
- **Technical pickup**. Drive from the cab or take the rear gunner seat with `E` near the bed or `F` from inside. The gunner aims and fires the mounted machine gun with the mouse. The driver steers and brakes.
- **SAM pickup**. Use the rear seat to aim the launcher. Keep an enemy helicopter in sight until the lock completes, then launch with the left mouse button.
- **M60 Patton tank**: One tank per team parks just forward of its base on every map. Board it with `E`, drive with `WASD`, pivot in place with `A`/`D`, and aim the turret with the mouse in third person. The turret elevation limits follow the slope under the tank. Face uphill for extra elevation or downhill for extra depression. The tank has 600 hull HP and 300 armor. Drive through light cover or build up speed to breach walls. Shells travel at 1,500 m/s. Hits open gaps in walls and destroy nearby cover. A direct main gun hit destroys an enemy helicopter. The ring shows where the gun points and settles on the crosshair. If a bank or wall would stop the shell first, the ring turns red and its dot moves to the real impact point. Press `V` for the stabilized gun sight. Fire the cannon with `LMB`, use the machine gun with `RMB`, and brake with `Space`. The centered panel shows the 32-shell rack and 200-round coax belt. Empty racks and belts reload automatically. Entering a friendly bot-driven tank gives you control. Two exposed riders can sit on the rear deck. Use `F` to switch seats.
- **Anti-tank equipment**: The Point Shop sells the Anti-Tank Rifle (slot `6`, 600 points), Bazooka (slot `7`, 700 points), and two sticky grenades (490 points). The rifle and Bazooka use finite spare rounds that refill on respawn. Start with one sticky grenade and press `X` to throw it. It travels with an enemy ground vehicle if it sticks to the hull.
- **Artillery**: a howitzer stands in a sandbagged pit behind each base, except in the Deep Salt Mine. Press `E` beside it to launch a spotter drone. Fly it like an FPV drone, press `V` for the overhead camera, hold `RMB` to zoom and press `LMB` to call a shell onto the crosshair. Press `T` for auto-aim, which follows the largest group of enemies in sight and leads it by the shell's flight time. Moving the mouse takes over again. Press `R` to move the newest shell in the air to a new point, which restarts its splash countdown. The gun reaches from 300 m to 3 km, fires every 6.5 seconds, and shows the range, flight time and where each shell will land. The drone is unarmed and can be shot down, and the gunner stays exposed at the pit. When nobody is at the controls, the three-man crew shells the largest group of enemies that a teammate is close enough to report.
- **AH-1 Cobras and airbases**. The cockpit panel shows attitude, speed, altitude, weapons, hull and systems. The FLIR view keeps its own overlay. Each map has a Blue and Red airbase with a walk-in hangar, ground access path, and marked apron. Land at your base or its airfield service area and stay still for two seconds to replenish the minigun and equipped stores. Abandoned helicopters can return to a clear helipad after 30 seconds. Occupied helicopters stay in play.
- **Vehicle supply**: Hardcore issues each team one technical, plus one tank at 6 soldiers per team, one gunboat at 12, and one helicopter and SAM truck at 24, subject to map and match settings. Destroyed vehicles are lost for the round. Other modes replenish their team-size-scaled fleets on 30-second waves.
- **FPV and FLIR**. The FPV tab sells quads and shaped-charge hexes. A direct hit from a fixed wing can destroy a fully armored tank. Drone feeds use half the configured render scale. Helicopter FLIR uses 88%. The cockpit uses the configured scale.
- **Hangar loadouts**. Press `F` near a parked friendly helicopter at its airbase to refill the minigun and fit up to two stores. New helicopters carry standard rockets and 24 strafing rockets. Select a store with `1`, `2` or the scroll wheel. Fire the minigun with the left mouse button and the selected store with the right mouse button. Strafing rockets fire in three-round salvos from the cockpit.
- **Technical pickup**. Switch seats with `F`. The gunner can zoom with `RMB` and fire with `LMB` up to 30 degrees above the horizon. A 120-round belt reloads automatically in 3.5 seconds.
- **Equipment**. Scroll to select frag grenades, sticky grenades, the standard FPV quad, the shaped-charge FPV hex or MANPADS in your inventory. Use the selected item with the left mouse button. MANPADS locks automatically while equipped.
- **Default match**: Hardcore gives each soldier three lives. Mekong Valley, Coral Lagoon and Pacific Island start with overcast heavy rain. Select a different mode or weather in match setup.
- **Recovery**: Six seconds after the last hit, health starts to return. Shields still need supplies, and Hardcore wounds do not heal.
- **Conquest**: Capture three objectives in Mekong Valley, Alpine Fjord, Redrock Oasis, or Coral Lagoon. Ground troops and ground vehicles can capture. Opposing teams inside a capture zone stall progress, and an enemy-owned site must be neutralized before it changes hands. Each death costs one ticket. Every four seconds, the team holding fewer points loses tickets equal to the difference. The first team to run out loses.
- **Tactical deployment**: At the start of Conquest and after each elimination, the live map shows ticket totals, objective ownership, contest status, and both airbases. Select an uncontested friendly objective or your airbase, then click **Deploy**. If enemies make your selected objective unavailable, the map selects your airbase. CTF and Team Deathmatch keep automatic base respawns.

## Controls

| Key | Action |
| --- | --- |
| `W A S D` | Move / Drive vehicles / Fly helicopters |
| `Mouse` | Aim / Look / Steer Helicopter / Aim Scoped Minigun |
| `Space` | Tap to jump / Vehicle brake / Hold to ascend in a helicopter / Cut a parachute |
| `H` / `V` | Select helicopter Hover or Orbit / Open or close FLIR, or the gun sight when driving a tank. In Orbit selection, click the ground to set the center. |
| `Ctrl` or `C` / `Shift` | Crouch or descend in a helicopter / Toggle sprint on foot |
| `Q` | Launch a quad first, then a hex when quads run out, or detonate in flight |
| `Left Click` | Fire / Tank cannon / Helicopter minigun / Confirm orbit center |
| `Right Click` | Aim or scope / Tank machine gun / Fire selected helicopter store / Cancel orbit selection |
| `T` | Artillery auto-aim while flying the spotter drone. In a helicopter: lock or clear a virtual ground marker with missiles selected in FLIR. Aim at dry ground in range, lock, then fire. |
| `G` / `X` | Throw frag grenade / Throw anti-tank sticky grenade on foot |
| `1`–`7` / Scroll | Switch infantry weapons. In a helicopter use `1` or `2` to select a fitted store. |
| `8` / `9` / `0` | Order the squad to follow / defend here / capture or advance |
| `Y` | Equip MANPADS for automatic lock and click to fire |
| `R` | Reload on foot / Helicopter flares |
| `E` | Enter or exit a vehicle |
| `F` | Switch vehicle seat / Open the hangar loadout from outside a parked friendly helicopter |
| `B` | Open / Close Point Shop & Live Model Swapper |
| `Tab` | Open or close the terrain map |
| `K` | Hold to view the scoreboard |
| `F10` | Toggle game fullscreen. Fullscreen buttons are also available in the menu, Settings, and the terrain map. |
| `Esc` | Pause / Change Map, Mode, or Model |

## Display and FPS

The game targets 144 FPS at 2560×1440 by default. **Hold Target FPS** reads the GPU's own timer and lowers only the 3D resolution, to 60% at most, when a frame would miss the target. The HUD stays sharp and scales with the display. The timer needs a Chromium browser. Without it the resolution stays fixed. Under **Settings → Graphics & FPS**, choose **Performance (144 FPS)** to set the cap to 144 at 100% scale with shadows off and reduced foliage, effects, and draw distance. Select a different limit there if you prefer. Actual FPS depends on your display refresh rate, browser, and hardware.

The corner minimap remains available while playing and can be disabled in **Controls & HUD**. **Tab** opens the landscape, grid, north arrow, and scale in every mode. Conquest deployment continues to handle spawn selection.

## Presentation and audio

- **Post Processing** (Settings, Graphics) adds HDR bloom, ambient occlusion, anti-aliasing and color grading. The Performance preset turns it off. Changing it recompiles shaders, so expect a pause of a few seconds.
- Objective markers show distances in the world, and the nearest objective still to be taken stays on screen.
- **Mekong Valley** has wet red earth and green slopes under late-morning light. **Alpine Fjord** has bright snow, cool slate, and light flurries. **Redrock Oasis** has terracotta rock, amber afternoon light, and drifting dust. **Coral Lagoon** has clear tropical midday light, turquoise shallows, and sun-bleached timber.
- Graded routes show worn shoulders and wheel tracks. Field buildings have weathered walls, roofs, interior finishes, and signs for their role on the map. Hangars have marked service bays and worn apron paving. Vehicles use riveted paintwork, scratches, and lower-panel grime.
- The **Smoke & Weather** setting controls the pooled smoke, dust, splash puffs, and local weather. Reduced limits puffs and omits ambient flurries and dust. Off hides the soft effects. Tracers, muzzle flashes, and solid impact particles stay visible.
- **Settings → Audio** saves music and effects/ambience volumes independently. Default levels are 30% music and 75% effects. Mute silences the whole mix and retains both sliders. The first click, tap, or key press enables sound. Nearby shots, impacts, explosions, vehicles and drones pan with the listener and fade with distance. Regional wind, water and calls sit under the action, with a quieter bed under roofs.
- All 11 previous rock and metal recordings remain in rotation alongside five original instrumentals, **Neon Relay**, **Afterburn Lane**, **Track Breaker**, **Redline** and **Blacktop Siege**. The first battle prioritizes a new track. All 16 tracks work offline. Press `]` to skip. See [music credits](assets/music/LICENSE-CC0.txt) and [effects credits](assets/sfx/LICENSE-CC0.txt).
- Vehicle bars show hull and armor. Damage numbers reflect damage after mitigation. Fallen soldiers stay on the battlefield until the match resets.

To benchmark at native 2560×1440 with Chrome and Python Playwright installed, run `python scripts/benchmark.py --move --seconds 14`. Add `--team 20 --performance` for the largest match on the Performance preset. Use `python scripts/benchmark.py --battle` for an uncapped 20v20 team deathmatch with a ten-minute timeout. This run sprints for ten seconds, sweeps the camera, and reports the final score, completion flag, 99th percentile frame time and percentage of frames exceeding the 144 FPS budget. The test uncaps the renderer and reports the GPU, actual drawing buffer size, average FPS, and 95th percentile frame time.

Engines, rotors, tracks, drone motors, explosions, heavy guns and reloads are built by `python scripts/make-sfx.py`, which needs numpy, scipy and ffmpeg. All explosions share a close report and a distant thump that crossfade around 50 m and arrive at the speed of sound. Blast size controls loudness and reach. The starter rifle crossfades from 30 to 60 m and fades faster with distance. While you fly a drone you hear the world from where your soldier stands.

## Multiplayer foundation (MP1)

Offline play still uses `play.bat` or `python play.py` with no new dependencies. The browser now runs the same match simulation that can be imported from a standalone Node.js process. This is the groundwork for a dedicated multiplayer server.

### Headless development

With Node.js 22 or newer, run the simulation without a browser, display, audio device, GPU, or external assets:

```bash
npm ci
npm test
npm run simulate -- --map lagoon_islands --mode conquest --team-size 20 --seconds 60
```

The simulator runs as fast as the CPU allows, advancing the match in 1/30-second steps. It prints tick timing, soldier/vehicle counts, team scores and the winning team (if any). It does not listen on a network port.

The shared API is available to Node ES modules and the existing web client:

```js
import { MatchSimulation } from './src/core/MatchSimulation.js';

const match = new MatchSimulation();
try {
  match.startMatch({ mapId: 'rolling_hills', modeId: 'conquest', teamSize: 5 });
  match.deployPlayer();
  for (let i = 0; i < 300; i++) {
    match.input.setFrame({ keys: ['KeyW'] });
    match.step(1 / 30);
  }
  console.log(match.mode.scores);
} finally {
  match.dispose();
}
```

- `MatchSimulation` owns match lifecycle, player commands, spawning, bots, vehicle fleets, terrain collision, projectiles, drones, loot, modes, deployment and the simulation clock. The caller supplies a timestep in (0, 0.05] seconds.
- `SimulationInput` derives held and newly pressed state and mouse input for a manually controlled player. The browser's `InputManager` extends it to translate DOM events.
- `GameEngine` extends the simulation with the WebGL renderer, animation frame timing, camera display, audio, effects, HUD and browser controls. The headless implementation uses silent presentation ports.
- The server-side process retains Three.js CPU transforms and geometry where the original game uses them for aiming, hit detection, attachments and seats. It avoids WebGL, decorative terrain meshes, foliage, Conquest sprites and canvas drawing. Both environments import the exact same bundled Three.js module.

## Multiplayer server (MP2)

The same repository contains the downloadable offline client, browser client, and authoritative dedicated server. No external service is needed for local testing.

**To start a server**, download or clone the repository and install Node.js 22 or newer. In the project directory:

```bash
npm ci
npm run server
```

Visit `http://127.0.0.1:8080/` in a browser, enter a username (and the shared password if configured), join, then click **Enter Match**. Open another browser/profile with a different username to join the same game. From a downloaded copy running via `play.py`, choose **Match options → Dedicated server**, enter the same server address and credentials, then join. Offline play does not require Node.js, an internet connection, or an account.

The first connected human is the match host. From the pause/menu screen, the host can change the map, game mode and match options (restart), pause/resume the whole battle, or transfer host to another connected player. Everyone else can open their own local menu without freezing the match. When the host leaves, the next connected human becomes host. Humans replace bot slots on balanced teams; departing humans are replaced by bots. An empty server releases the match.

### Configuration and hosting

Default bind address is loopback only. For local testing on one machine no configuration is required. Optional environment variables: `PORT` (default 8080), `HOST` (default 127.0.0.1), `TOY_SOLDIER_PASSWORD` (optional shared server password). Alternatively:

```bash
npm run server -- server.example.json
```

Copy the example configuration for local customization; keep any password outside Git. The server serves the website and WebSocket endpoint on the same port. A future public deployment should use a reverse proxy with HTTPS and WebSocket upgrade support, and configure permitted downloaded-client origins if needed. A secure website requires a secure (HTTPS/WSS) server connection. No public server or domain is configured by this milestone.

### Network and latency

- Simulation: fixed 30 Hz; snapshots: approximately 15 Hz; input messages: up to 30 Hz.
- Local on-foot mouse look and movement are predicted without waiting for the server; unacknowledged input is replayed on authoritative snapshots. Other characters and vehicles are visually smoothed between updates.
- The server retains up to 200 ms of infantry hitbox history for rewind of on-foot hitscan shots. It checks shot damage and collisions itself; clients cannot declare hits, kills or positions. Rewind cannot hit a previous life or a vehicle occupant.
- Vehicle/drone control and projectile outcomes remain server-authoritative without local prediction/rewind. Internet latency, bandwidth, large public matches, and packet loss still need real-world testing. The shared password is a simple access gate, not individual accounts or a complete public-server security system.

### Loopback tests

`npm test` starts ephemeral real WebSocket servers for simulated clients and covers login, independent controls, shared combat/world state, host permissions/transfer, pause, restart, departure and hitscan history. To test the two actual browser connection paths, run the Node server at port 8080 and the Python offline launcher at another port (set `PORT=8081`), then:

```bash
TOY_SOLDIER_SERVER_URL=http://127.0.0.1:8080 TOY_SOLDIER_URL=http://127.0.0.1:8081 python tests/multiplayer_browser.py
```

The browser test requires Python Playwright/Chromium and uses the same `TOY_SOLDIER_PASSWORD` as the server.

## Gameplay regression checks

Run `python play.py --no-browser`, then run `python tests/gameplay_smoke.py` `python tests/milestone_two.py`, and `python tests/presentation_smoke.py` from another terminal. The tests use Python Playwright with Chromium. Set `TOY_SOLDIER_CHROMIUM` to use an installed executable or `TOY_SOLDIER_URL` to use a different launcher port. The game itself requires no test packages. Run `python tests/presentation_smoke.py` for the visual regression suite. Run `npm test` for the headless and network suite (after `npm ci`) (all 12 map/mode combinations, input, combat, lifecycle and a 20v20 load test).

---

## Porting Guide (Models & Game Modes)

The project is structured around clean registries so you can swap in new models, motions, and game modes without touching core engine logic.

### 1. Adding a New Character Model (Different Size & Characteristic Motion)

Open `src/registries/characterModels.js`:

- **Motion Profiles** live in `MOTION_PROFILES`. Each profile defines an `animate(rig, state, dt)` function controlling vertical hops, squash/stretch, tilt, limb swings, floating, crawling, etc.
- **Character Models** live in `CHARACTER_MODELS` (or add at runtime via `registerCharacterModel(def)`). Three presets (`toy_soldier`, `heavy_trooper`, `tiny_scout`) are already wired up and swappable live in the menu and Shop!
- **External `.glb` / `.gltf` Models**: Use the built-in `createExternalModelDefinition({ id, name, scale, radius, height, eyeHeight, motionProfile, loadMeshAsync })` helper in `src/registries/characterModels.js`. It automatically wraps your loaded Three.js `Object3D` into the standard soldier rig so weapons, vehicles, flags, hitboxes, and custom motion profiles all work immediately.

### 2. Adding a New Game Mode

1. Create a subclass of `BaseMode` (see `src/modes/BaseMode.js`) implementing `onStart()`, `onUpdate(dt)`, `onSoldierKilled(victim, attacker)`, `getBotObjective(soldier, engine)`, and `getHUDStatus()`.
   - See `src/modes/CaptureTheFlag.js`, `src/modes/TeamDeathmatch.js`, and `src/modes/Conquest.js` for working examples. Modes can implement `getDeploymentState(team)` to enable the tactical deployment screen.
2. Register it in `src/registries/gameModes.js` inside `GAME_MODES` (or call `registerGameMode(...)`). It will automatically appear as a selectable mode on the main menu.

### 3. Adding Weapons or Shop Items

Edit `src/registries/weapons.js` to add entries to `WEAPONS` or `SHOP_CONSUMABLES`.
