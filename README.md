# Toy Soldier CTF

A lightweight, modular 3rd-person WebGL sandbox game (Fortnite-style over-the-shoulder view) built with Three.js ES Modules and zero build tools.

## Quick Start

Double-click **`play.bat`** or run from a terminal:

```bash
python play.py
```

This starts a local server at `http://127.0.0.1:8080/` and opens the game in your browser. Everything (including Three.js) is bundled locally so it works completely offline.

## Features

- **Fortnite-Style 3rd-Person Camera**: Over-the-right-shoulder camera with accurate crosshair-to-world aiming and right-click ADS zoom.
- **Rolling Hill Terrain**: Smooth analytical heightfield with team bases, low-poly cover, helipads, and jeep pads.
- **Bouncy Toy Soldiers**: Exaggerated rhythmic hop locomotion with squash-and-stretch and playful sway.
- **Weapons & Point Shop (`B`)**: Earn points from kills and flag plays to buy **Zipper SMG**, **Popper Shotgun**, **Longshot Sniper**, **Frag Grenades (`G`)**, **Thumper Grenade Launcher**, and **Field Medkits**.
- **Charmingly Dumb Bots**: Supports **1v1**, **3v3**, **5v5**, and **10v10** matches. Bots hop around hills, aim imperfectly, toss occasional grenades, and jump into jeeps with you.
- **Jeep (3rd Person + 360° Rear Bed Gunners)**: Drive over rolling hills in 3rd person, or hop into the rear bed (`E` near the back or `F` inside) to spin around 360° and shoot with any weapon. Friendly bots will hop into your rear seats to gun for you — or jump into the driver seat to chauffeur you if you hop in the back!
- **Helicopter (1st-Person Cockpit)**: Board a helicopter (`E`) to transition into a 1st-person cockpit view with overhead spinning rotors, artificial horizon HUD, nose chaingun (`LMB`), and rocket salvo (`RMB`).

## Controls

| Key | Action |
| --- | --- |
| `W A S D` | Move (smooth vertical hopping) / Drive Jeep / Fly Heli |
| `Mouse` | Aim / Look / Steer Helicopter / Aim Scoped Minigun |
| `Space` | Exaggerated Jump / Jeep Brake / **Heli Start/Exit Hover or Orbit Scoped Minigun** |
| `H` | **Toggle Helicopter Hover ↔ Orbit Mode** (Orbit lets you pick a ground target first) |
| `Q` / `Shift` | Helicopter Ascend / Descend (`Shift` also sprints on foot) |
| `Left Click` | Hitscan Fire / Heli Rotary Minigun / Lock Orbit Position |
| `Right Click` | Aim / **4x Sniper Scope** / Heli Rockets |
| `G` | Throw Frag Grenade |
| `1`–`5` / Scroll | Switch Unlocked Weapons |
| `R` | Reload |
| `E` | Enter / Exit Jeep or Helicopter |
| `F` | Switch Jeep Seat (Driver ↔ Rear 360° Gunner) |
| `B` | Open / Close Point Shop & Live Model Swapper |
| `Tab` | Scoreboard |
| `Esc` | Pause / Change Map, Mode, or Model |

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
   - See `src/modes/CaptureTheFlag.js` and `src/modes/TeamDeathmatch.js` as working examples.
2. Register it in `src/registries/gameModes.js` inside `GAME_MODES` (or call `registerGameMode(...)`). It will automatically appear as a selectable mode on the main menu.

### 3. Adding Weapons or Shop Items

Edit `src/registries/weapons.js` to add entries to `WEAPONS` or `SHOP_CONSUMABLES`.
