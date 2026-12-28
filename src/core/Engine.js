import * as THREE from 'three';
import { InputManager } from './InputManager.js';
import { CameraRig } from './CameraRig.js';
import { SoundFX } from '../audio/SoundFX.js';
import { Terrain } from '../world/Terrain.js';
import { EffectsManager } from '../world/Effects.js';
import { Soldier } from '../entities/Soldier.js';
import { BotAI } from '../entities/BotAI.js';
import { ProjectileManager } from '../entities/Projectiles.js';
import { JeepVehicle, HelicopterVehicle } from '../entities/Vehicles.js';
import { getGameMode } from '../registries/gameModes.js';
import { getMap } from '../registries/maps.js';
import { HUD } from '../ui/HUD.js';

const BOT_NAMES_BLUE = [
  'Pvt. Hopper', 'Cpl. Bouncer', 'Sgt. Sproing', 'Pvt. Wobble', 'Lt. Spring',
  'Pvt. Tumble', 'Cpl. Pogo', 'Sgt. Zippy', 'Pvt. Noodle', 'Cpl. Flip',
];
const BOT_NAMES_RED = [
  'Pvt. Blunder', 'Cpl. Goof', 'Sgt. Bonk', 'Pvt. Stumble', 'Lt. Clank',
  'Pvt. Waddle', 'Cpl. Derp', 'Sgt. Boing', 'Pvt. Plop', 'Cpl. Fizz',
];

export class GameEngine {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.18, 440);
    this.cameraRig = new CameraRig(this.camera);
    this.input = new InputManager(canvas);
    this.sound = new SoundFX();
    this.hud = new HUD();

    this.hemiLight = null;
    this.sunLight = null;
    this._setupLighting();

    this.selectedMapId = 'rolling_hills';
    this.terrain = null;
    this.loadMap(this.selectedMapId);

    this.effects = new EffectsManager(this.scene);
    this.projectiles = new ProjectileManager(this.scene);

    // Match state
    this.running = false;
    this.paused = true;
    this.shopOpen = false;
    this.matchEnded = false;
    this.teamSize = 3;
    this.selectedModeId = 'ctf';
    this.selectedModelId = 'toy_soldier';

    this.soldiers = [];
    this.bots = [];
    this.vehicles = [];
    this.player = null;
    this.mode = null;

    this._lastTime = performance.now();
    this._previewAngle = 0;

    window.addEventListener('resize', () => this._onResize());
    document.addEventListener('pointerlockchange', () => {
      if (!this.input.isPointerLocked && this.running && !this.shopOpen && !this.matchEnded) {
        this.setPaused(true);
      }
    });

    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  _setupLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x4d7c3f, 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff7e6, 1.35);
    this.sunLight.position.set(70, 120, 45);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 320;
    const d = 135;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78 });
    const cloudPositions = [
      [-55, 68, -40], [45, 74, -20], [-20, 70, 55], [70, 66, 65], [-75, 72, 25], [15, 78, -85],
    ];
    for (const [cx, cy, cz] of cloudPositions) {
      const cloud = new THREE.Group();
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(16, 4.2, 9), cloudMat);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(10, 5.2, 7), cloudMat);
      b2.position.set(4, 2.1, 1);
      cloud.add(b1, b2);
      cloud.position.set(cx, cy, cz);
      this.scene.add(cloud);
    }
  }

  loadMap(mapId) {
    this.selectedMapId = mapId;
    const def = getMap(mapId);
    if (this.terrain) this.terrain.dispose();

    this.scene.background = new THREE.Color(def.skyColor);
    this.scene.fog = new THREE.Fog(def.fogColor, def.fogNear, def.fogFar);
    this.hemiLight.color.setHex(def.hemiSky);
    this.hemiLight.groundColor.setHex(def.hemiGround);
    this.sunLight.color.setHex(def.sunColor);
    this.sunLight.intensity = def.sunIntensity;

    this.terrain = new Terrain(this.scene, mapId);
  }

  _onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  startMatch({ teamSize = 3, modeId = 'ctf', modelId = 'toy_soldier', mapId = 'rolling_hills' }) {
    this._clearMatch();
    this.loadMap(mapId);

    this.teamSize = teamSize;
    this.selectedModeId = modeId;
    this.selectedModelId = modelId;
    this.running = true;
    this.paused = false;
    this.shopOpen = false;
    this.matchEnded = false;

    let nextId = 1;
    this.player = new Soldier({
      id: nextId++,
      name: 'YOU',
      team: 'blue',
      isPlayer: true,
      modelId,
      scene: this.scene,
    });
    this.soldiers.push(this.player);
    this.respawnSoldier(this.player);
    this.cameraRig.yaw = 0;
    this.cameraRig.pitch = -0.1;

    for (let i = 0; i < teamSize - 1; i++) {
      const bot = new Soldier({
        id: nextId++,
        name: BOT_NAMES_BLUE[i % BOT_NAMES_BLUE.length],
        team: 'blue',
        isPlayer: false,
        modelId: 'toy_soldier',
        scene: this.scene,
      });
      this.soldiers.push(bot);
      this.bots.push(new BotAI(bot));
      this.respawnSoldier(bot);
    }

    for (let i = 0; i < teamSize; i++) {
      const bot = new Soldier({
        id: nextId++,
        name: BOT_NAMES_RED[i % BOT_NAMES_RED.length],
        team: 'red',
        isPlayer: false,
        modelId: 'toy_soldier',
        scene: this.scene,
      });
      this.soldiers.push(bot);
      this.bots.push(new BotAI(bot));
      this.respawnSoldier(bot);
    }

    this.vehicles.push(
      new JeepVehicle({
        id: 'blue_jeep',
        team: 'blue',
        spawnPos: this.terrain.getJeepPadPos('blue'),
        spawnYaw: 0,
        scene: this.scene,
      }),
      new JeepVehicle({
        id: 'red_jeep',
        team: 'red',
        spawnPos: this.terrain.getJeepPadPos('red'),
        spawnYaw: Math.PI,
        scene: this.scene,
      }),
      new HelicopterVehicle({
        id: 'blue_heli',
        team: 'blue',
        spawnPos: this.terrain.getHelipadPos('blue'),
        spawnYaw: 0,
        scene: this.scene,
      }),
      new HelicopterVehicle({
        id: 'red_heli',
        team: 'red',
        spawnPos: this.terrain.getHelipadPos('red'),
        spawnYaw: Math.PI,
        scene: this.scene,
      })
    );

    const modeDef = getGameMode(modeId);
    const mapDef = getMap(mapId);
    this.mode = modeDef.create(this);
    this.mode.onStart();

    this.hud.setVisible(true);
    this.hud.showBanner(`${modeDef.name.toUpperCase()} ON ${mapDef.name.toUpperCase()} — ${teamSize}v${teamSize}!`, 2.6);
    this.input.pointerLockEnabled = true;
    this.input.requestPointerLock();
    this.sound.ensureContext();
  }

  _clearMatch() {
    for (const s of this.soldiers) s.dispose();
    for (const v of this.vehicles) v.dispose();
    if (this.mode) this.mode.dispose();
    this.projectiles.clear();
    this.soldiers = [];
    this.bots = [];
    this.vehicles = [];
    this.player = null;
    this.mode = null;
  }

  respawnSoldier(soldier) {
    const base = soldier.team === 'blue' ? this.terrain.blueBase : this.terrain.redBase;
    const angle = Math.random() * Math.PI * 2;
    const dist = 5 + Math.random() * 8;
    const x = base.x + Math.cos(angle) * dist;
    const z = base.z + Math.sin(angle) * dist;
    const y = this.terrain.getHeight(x, z);
    const yaw = soldier.team === 'blue' ? 0 : Math.PI;
    soldier.spawnAt(new THREE.Vector3(x, y, z), yaw);
  }

  setPaused(paused) {
    if (!this.running || this.matchEnded) return;
    this.paused = paused;
    if (paused) {
      this.shopOpen = false;
      this.input.pointerLockEnabled = false;
      this.input.exitPointerLock();
    } else {
      this.input.pointerLockEnabled = true;
      this.input.requestPointerLock();
    }
    if (this.callbacks.onPauseChange) this.callbacks.onPauseChange(paused);
  }

  toggleShop(forceState = null) {
    if (!this.running || this.paused || this.matchEnded) return;
    this.shopOpen = forceState !== null ? forceState : !this.shopOpen;
    if (this.shopOpen) {
      this.input.pointerLockEnabled = false;
      this.input.exitPointerLock();
      this.hud.renderShop(this);
    } else {
      this.input.pointerLockEnabled = true;
      this.input.requestPointerLock();
    }
    if (this.callbacks.onShopChange) this.callbacks.onShopChange(this.shopOpen);
  }

  endMatch(winnerTeam) {
    this.matchEnded = true;
    this.shopOpen = false;
    this.input.pointerLockEnabled = false;
    this.input.exitPointerLock();
    this.sound.playChime(winnerTeam === 'blue');
    if (this.callbacks.onMatchEnd) {
      this.callbacks.onMatchEnd(winnerTeam, this);
    }
  }

  findNearestEnterableVehicle(soldier) {
    let best = null;
    let bestDist = 5.6;
    for (const v of this.vehicles) {
      if (!v.alive || !v.hasOpenSeat()) continue;
      if (v.hasEnemyOccupant(soldier.team)) continue;
      const d = soldier.position.distanceTo(v.position);
      if (d < bestDist) {
        bestDist = d;
        best = v;
      }
    }
    return best;
  }

  _updatePlayer(dt) {
    const p = this.player;
    if (!p) return;

    if (this.input.wasPressed('KeyB')) {
      this.toggleShop();
      return;
    }

    if (this.shopOpen) return;

    if (!p.alive) {
      p.update(dt, { x: 0, z: 0, jump: false, sprint: false }, this.terrain, this);
      return;
    }

    const { dx, dy } = this.input.consumeMouseDelta();
    const wheel = this.input.consumeWheel();

    // Vehicle Enter / Exit (`E`) and Jeep Seat Switch (`F`)
    if (this.input.wasPressed('KeyE')) {
      if (p.vehicle) {
        const oldVeh = p.vehicle;
        oldVeh.removeOccupant(p);
        this.cameraRig.yaw = oldVeh.yaw;
        this.cameraRig.pitch = -0.12;
        this.sound.playVehicleToggle(false);
      } else {
        const v = this.findNearestEnterableVehicle(p);
        if (v) {
          const preferDriver = v.type === 'jeep' ? !v.isNearRearBed(p.position) : true;
          if (v.addOccupant(p, preferDriver)) {
            this.sound.playVehicleToggle(true);
            if (v.type === 'helicopter') {
              v.targetYaw = v.yaw;
              v.targetPitch = 0;
              this.hud.showBanner('HELICOPTER: [Q/SHF] ALT | [SPACE] HOVER/ORBIT SCOPED MINIGUN | [H] TOGGLE MODE', 3.4);
            } else if (p.seatIndex > 0) {
              this.hud.showBanner('JEEP REAR GUNNER — SPIN 360° & SHOOT! [F] TO DRIVE', 2.4);
            } else {
              this.cameraRig.yaw = v.yaw;
              this.hud.showBanner('JEEP DRIVER — [F] TO HOP IN BACK & SHOOT!', 2.2);
            }
          }
        }
      }
    }

    if (this.input.wasPressed('KeyF') && p.vehicle && p.vehicle.type === 'jeep') {
      if (p.vehicle.switchSeat(p)) {
        this.sound.playVehicleToggle(p.seatIndex > 0);
        this.hud.showBanner(
          p.seatIndex === 0 ? 'SWITCHED TO DRIVER SEAT' : `SWITCHED TO REAR GUNNER #${p.seatIndex} — SPIN & SHOOT!`,
          1.6
        );
      }
    }

    for (let slot = 1; slot <= 5; slot++) {
      if (this.input.wasPressed(`Digit${slot}`)) {
        p.selectWeaponBySlot(slot);
      }
    }
    if (wheel !== 0) p.cycleWeapon(wheel > 0 ? 1 : -1);
    if (this.input.wasPressed('KeyR')) p.startReload(this);

    // Control Branch 1: Helicopter (Smooth Free Flight + Spacebar Hover / Orbit Scoped Minigun)
    if (p.vehicle && p.vehicle.type === 'helicopter') {
      const heli = p.vehicle;
      heli.applyLook(dx, dy);

      // Toggle Hover vs Orbit mode anytime with [H]
      if (this.input.wasPressed('KeyH')) {
        const nextMode = heli.toggleGunnerModePref(this);
        this.hud.showBanner(`HELI GUNNER MODE SET TO: ${nextMode.toUpperCase()} (PRESS [SPACE])`, 2.0);
      }

      // Spacebar starts/exits Hover or Orbit (and confirms Orbit target when selecting!)
      if (this.input.wasPressed('Space')) {
        const msg = heli.handleSpacebar(this.terrain, this);
        if (msg) this.hud.showBanner(msg, 2.4);
      }

      const fwd = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
      const strafe = (this.input.isDown('KeyD') ? 1 : 0) - (this.input.isDown('KeyA') ? 1 : 0);
      const lift =
        (this.input.isDown('KeyQ') ? 1 : 0) -
        (this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight') || this.input.isDown('KeyC') ? 1 : 0);
      heli.setFlightInput(fwd, strafe, lift);

      p.update(dt, { x: 0, z: 0, jump: false, sprint: false }, this.terrain, this);
      this.cameraRig.update(dt, p, this.terrain, false);

      // Orbit initial target selection: aim marker ring under crosshair
      if (heli.flightState === 'select_orbit') {
        const aimPt = this.cameraRig.getCrosshairAimPoint(this.terrain, 240);
        heli.updateOrbitMarkerAim(aimPt, this.terrain);
        if (this.input.wasMousePressed(0) && this.input.isPointerLocked) {
          const msg = heli.confirmOrbitTarget(this.terrain, this);
          if (msg) this.hud.showBanner(msg, 2.4);
        } else if (this.input.wasMousePressed(2)) {
          heli.cancelOrbitSelect(this);
          this.hud.showBanner('ORBIT SELECTION CANCELLED', 1.4);
        }
      } else {
        const aimPt = this.cameraRig.getCrosshairAimPoint(this.terrain, 260);
        if (this.input.isMouseDown(0) && this.input.isPointerLocked) {
          heli.fireMinigun(this, aimPt);
        }
        if (this.input.isMouseDown(2) && this.input.isPointerLocked) {
          heli.fireRockets(this, aimPt);
        }
      }
      return;
    }

    // Control Branch 2: Driving Jeep (3rd Person)
    if (p.vehicle && p.vehicle.type === 'jeep' && p.seatIndex === 0) {
      const jeep = p.vehicle;
      this.cameraRig.applyLook(dx, dy, -0.75, 0.55);

      const throttle = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
      const steer = (this.input.isDown('KeyA') ? 1 : 0) - (this.input.isDown('KeyD') ? 1 : 0);
      const brake = this.input.isDown('Space');
      jeep.setDriveInput(throttle, steer, brake);

      if (Math.abs(dx) < 0.5 && Math.abs(jeep.speed) > 3) {
        let diff = jeep.yaw - this.cameraRig.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.cameraRig.yaw += diff * (1 - Math.exp(-2.2 * dt));
      }

      p.update(dt, { x: 0, z: 0, jump: false, sprint: false }, this.terrain, this);
      this.cameraRig.update(dt, p, this.terrain, false);
      return;
    }

    // Control Branch 3: Jeep Rear Gunner (360° spin & shoot!) OR On-Foot 3rd Person (with Sniper Scope!)
    this.cameraRig.applyLook(dx, dy);
    const isAiming = this.input.isMouseDown(2);

    p.yaw = this.cameraRig.yaw;
    p.pitch = this.cameraRig.pitch;

    if (p.vehicle && p.vehicle.type === 'jeep' && p.seatIndex > 0) {
      p.update(dt, { x: 0, z: 0, jump: false, sprint: false }, this.terrain, this);
    } else {
      const fwd = this.cameraRig.getFlatForward();
      const right = this.cameraRig.getFlatRight();
      const moveF = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
      const moveR = (this.input.isDown('KeyD') ? 1 : 0) - (this.input.isDown('KeyA') ? 1 : 0);

      const moveInput = {
        x: fwd.x * moveF + right.x * moveR,
        z: fwd.z * moveF + right.z * moveR,
        jump: this.input.isDown('Space'),
        sprint: this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight'),
      };
      p.update(dt, moveInput, this.terrain, this);
    }

    this.cameraRig.update(dt, p, this.terrain, isAiming);

    if (this.input.isMouseDown(0) && this.input.isPointerLocked) {
      const aimPoint = this.cameraRig.getCrosshairAimPoint(this.terrain, 260);
      p.fireAt(aimPoint, this, isAiming);
    }
    if (this.input.wasPressed('KeyG')) {
      const aimDir = this.cameraRig.getForwardVector();
      p.throwGrenade(aimDir, this);
    }
  }

  _loop(now) {
    requestAnimationFrame(this._loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTime) / 1000));
    this._lastTime = now;

    if (!this.running) {
      this._previewAngle += dt * 0.12;
      this.camera.position.set(
        Math.sin(this._previewAngle) * 85,
        44,
        Math.cos(this._previewAngle) * 85
      );
      this.camera.lookAt(0, 6, 0);
      this.renderer.render(this.scene, this.camera);
      this.input.endFrame();
      return;
    }

    if (!this.paused && !this.matchEnded) {
      if ((this.input.wasPressed('KeyB') || this.input.wasPressed('Escape')) && this.shopOpen) {
        this.toggleShop(false);
      } else {
        this._updatePlayer(dt);
      }

      for (const bot of this.bots) {
        if (!bot.soldier.alive) {
          bot.soldier.update(dt, { x: 0, z: 0, jump: false, sprint: false }, this.terrain, this);
        } else {
          bot.update(dt, this);
        }
      }

      for (const v of this.vehicles) {
        v.update(dt, this.terrain, this);
      }

      for (const s of this.soldiers) {
        if (s.alive && s.vehicle) {
          s.vehicle.positionSeatOccupant(s);
          if (s.rig) {
            s.rig.root.position.copy(s.position);
            s.rig.root.rotation.y = s.visualYaw;
          }
        }
      }

      if (this.player && this.player.alive && this.player.vehicle) {
        this.cameraRig.update(dt, this.player, this.terrain, this.input.isMouseDown(2));
      }

      this.projectiles.update(dt, this);
      this.effects.update(dt);
      if (this.mode) this.mode.onUpdate(dt);
      this.hud.update(dt, this);
    }

    this.renderer.render(this.scene, this.camera);
    this.input.endFrame();
  }
}
