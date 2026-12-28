import * as THREE from 'three';
import { InputManager } from './InputManager.js';
import { CameraRig } from './CameraRig.js';
import { SoundFX } from '../audio/SoundFX.js';
import { MusicPlayer } from '../audio/MusicPlayer.js';
import { Terrain } from '../world/Terrain.js';
import { EffectsManager } from '../world/Effects.js';
import { Soldier } from '../entities/Soldier.js';
import { Squad } from '../entities/Squad.js';
import { BOT_DIFFICULTIES, normalizeMatchOptions } from './MatchOptions.js';
import { BotAI } from '../entities/BotAI.js';
import { ProjectileManager } from '../entities/Projectiles.js';
import { LootManager } from '../entities/Loot.js';
import { DroneManager } from '../entities/Drones.js';
import { VehicleFleet } from '../entities/VehicleFleet.js';
import { WEAPON_LIST } from '../registries/weapons.js';
import { getGameMode } from '../registries/gameModes.js';
import { getMap } from '../registries/maps.js';
import { HUD } from '../ui/HUD.js';
import { BattlefieldMap } from '../ui/BattlefieldMap.js';
import { TacticalDeployment } from '../ui/TacticalDeployment.js';
import { HangarLoadout } from '../ui/HangarLoadout.js';

const FPV_RENDER_SCALE = 0.55;

const BOT_NAMES_BLUE = [
  'Alpha-1', 'Bravo-2', 'Charlie-3', 'Delta-4', 'Echo-5',
  'Foxtrot-6', 'Golf-7', 'Hotel-8', 'India-9', 'Juliet-10',
  'Kilo-11', 'Lima-12', 'Mike-13', 'Nov-14', 'Oscar-15',
  'Papa-16', 'Quebec-17', 'Romeo-18', 'Sierra-19', 'Tango-20',
];
const BOT_NAMES_RED = [
  'Viper-1', 'Cobra-2', 'Hawk-3', 'Wolf-4', 'Bear-5',
  'Shark-6', 'Falcon-7', 'Lynx-8', 'Raven-9', 'Tiger-10',
  'Rhino-11', 'Jackal-12', 'Mantis-13', 'Hornet-14', 'Puma-15',
  'Bison-16', 'Condor-17', 'Dingo-18', 'Osprey-19', 'Kestrel-20',
];

export class GameEngine {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this._nativePixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this._currentPixelRatio = this._nativePixelRatio;
    this.renderer.setPixelRatio(this._nativePixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.16;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.18, 580);
    this.cameraRig = new CameraRig(this.camera);
    this.input = new InputManager(canvas);
    this.sound = new SoundFX();
    this.sound.listener = this.camera;
    this.music = new MusicPlayer(this.sound);
    this.hud = new HUD();
    this.battlefieldMap = new BattlefieldMap(this);
    this.battlefieldMapOpen = false;
    this.deploymentUI = new TacticalDeployment(this);
    this.hangarUI = new HangarLoadout(this);

    this.settings = {
      targetFps: 144, // Zero follows the display without an additional game cap.
      renderScale: 0.9,
      shadowQuality: 'medium', // 'off' | 'low' | 'medium' | 'high'
      drawDistance: 'far', // 'short' | 'medium' | 'far' | 'ultra'
      effectQuality: 'full',
      foliageDensity: 'high', // 'off' | 'low' | 'medium' | 'high'
      fov: 70,
      shakeScale: 1.0,
      showFps: true,
      lookSensitivity: 1.0,
      adsSensitivity: 1.0,
      invertY: false,
      invertHeliY: false,
      crosshairColor: '#ffffff',
      crosshairScale: 1.0,
      showMinimap: true,
      showKillFeed: true,
      volume: 0.75,
      musicVolume: 0.30,
      muted: false,
    };

    this.hemiLight = null;
    this.sunLight = null;
    this._shadowFrameSkip = 1;
    this._frameCounter = 0;
    this._fpsFrames = 0;
    this._fpsAccumMs = 0;
    this._fpsLastReport = performance.now();
    this._lastRenderTime = performance.now();
    this._nextRenderTime = null;
    this._setupLighting();

    this.selectedMapId = 'rolling_hills';
    this.terrain = null;
    this.loadMap(this.selectedMapId);

    this.effects = new EffectsManager(this.scene);
    this.effects.setAtmosphere(this.terrain);
    this.projectiles = new ProjectileManager(this.scene);
    this.loot = new LootManager(this.scene);
    this.drones = new DroneManager(this.scene);

    this.running = false;
    this.paused = true;
    this.shopOpen = false;
    this.matchEnded = false;
    this.teamSize = 5;
    this.selectedModeId = 'ctf';
    this.selectedModelId = 'soldier';

    this.soldiers = [];
    this.bots = [];
    this.vehicles = [];
    this.fleet = new VehicleFleet(this);
    this.player = null;
    this.mode = null;

    this._lastTime = performance.now();
    this._previewAngle = 0;

    window.addEventListener('resize', () => this._onResize());
    document.addEventListener('pointerlockchange', () => {
      if (!this.input.isPointerLocked && this.running && !this.shopOpen && !this.deployment && !this.loadoutHelicopter && !this.battlefieldMapOpen && !this.matchEnded) {
        this.setPaused(true);
      }
    });

    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  applySettings(partial = {}) {
    const previousCap = this.settings.targetFps;
    Object.assign(this.settings, partial);
    const s = this.settings;
    if (s.targetFps !== previousCap) this._nextRenderTime = null;

    // Controls & Camera
    this.cameraRig.lookSensMult = s.lookSensitivity;
    this.cameraRig.adsSensMult = s.adsSensitivity;
    this.cameraRig.baseFov = s.fov;
    this.cameraRig.invertY = Boolean(s.invertY);
    this.cameraRig.shakeScale = s.shakeScale;

    // Audio
    this.sound.setMuted(s.muted);
    this.sound.setVolume(s.volume);
    this.music.setVolume(s.musicVolume);

    // Resolution / Render Scale
    this._updateRenderScale();

    // Shadow Quality (Huge GPU FPS lever!)
    this._applyShadowQuality(s.shadowQuality);

    // Draw Distance / Fog & Foliage
    this._applyDrawDistance(s.drawDistance);
    if (this.terrain) this.terrain.setFoliageDensity(s.foliageDensity);
    this.effects.setQuality(s.effectQuality);

    // HUD & Crosshair
    this.hud.applySettings(s);
  }

  _applyShadowQuality(quality) {
    if (!this.sunLight) return;
    if (quality === 'off') {
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.renderer.shadowMap.autoUpdate = false;
      this._shadowFrameSkip = 1;
      return;
    }

    const size = quality === 'low' ? 512 : quality === 'medium' ? 1024 : 2048;
    this._shadowFrameSkip = quality === 'low' ? 3 : quality === 'medium' ? 2 : 1;
    this.renderer.shadowMap.enabled = true;
    this.sunLight.castShadow = true;
    this.renderer.shadowMap.autoUpdate = this._shadowFrameSkip === 1;

    if (this.sunLight.shadow.mapSize.width !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  _applyDrawDistance(level) {
    const def = getMap(this.selectedMapId);
    const mult = level === 'short' ? 0.58 : level === 'medium' ? 0.78 : level === 'ultra' ? 1.32 : 1.0;
    const newFar = Math.round(580 * mult);
    if (Math.abs(this.camera.far - newFar) > 1) {
      this.camera.far = newFar;
      this.camera.updateProjectionMatrix();
    }
    if (this.scene.fog && def) {
      this.scene.fog.near = Math.round(def.fogNear * mult);
      this.scene.fog.far = Math.round(def.fogFar * mult);
    }
  }

  _setupLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x3b6930, 0.98);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4d6, 1.65);
    this.sunLight.position.set(115, 180, 75);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 490;
    const d = 215;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    // Soft opposing light keeps uniforms readable on the shaded side of a ridge.
    this.fillLight = new THREE.DirectionalLight(0xc1cdd1, 0.38);
    this.scene.add(this.fillLight);
  }

  loadMap(mapId, modeId) {
    this.selectedMapId = mapId;
    const def = getMap(mapId);
    if (this.terrain) this.terrain.dispose();

    this.scene.background = new THREE.Color(def.fogColor);
    this.scene.fog = new THREE.Fog(def.fogColor, def.fogNear, def.fogFar);
    this.hemiLight.color.setHex(def.hemiSky);
    this.hemiLight.groundColor.setHex(def.hemiGround);
    this.sunLight.color.setHex(def.sunColor);
    this.sunLight.intensity = def.sunIntensity;
    this.hemiLight.intensity = def.light?.fill ?? 0.82;
    this.sunLight.position.fromArray(def.light?.position ?? [115, 130, 75]);
    this.fillLight.position.copy(this.sunLight.position).multiplyScalar(-0.85);
    this.fillLight.position.y = 94;
    this.fillLight.color.setHex(def.hemiSky);
    this.fillLight.intensity = def.light?.rim ?? 0.36;
    this.sunLight.shadow.camera.far = 560;
    this.sunLight.shadow.normalBias = 0.22;
    this.sunLight.shadow.camera.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;

    this.terrain = new Terrain(this.scene, mapId, { conquest: modeId === 'conquest' });
    this.sound.ambience.select(def.groundStyle);
    this.effects?.setAtmosphere(this.terrain);
    if (this.settings) {
      this.terrain.setFoliageDensity(this.settings.foliageDensity);
      this._applyDrawDistance(this.settings.drawDistance);
    }
  }

  _onResize() {
    this._nativePixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this._currentPixelRatio = this._viewPixelRatio();
    this.renderer.setPixelRatio(this._currentPixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  _isFpvView() {
    return Boolean(this.running && !this.matchEnded && this.player?.alive && this.player.activeDrone?.alive);
  }

  _viewPixelRatio(fpv = this._isFpvView()) {
    if (this.matchEnded) return this._nativePixelRatio;
    const normal = Math.max(0.45, Math.min(2.0, this._nativePixelRatio * (this.settings.renderScale || 1)));
    return fpv ? Math.min(0.72, Math.max(0.26, normal * FPV_RENDER_SCALE)) : normal;
  }

  _updateRenderScale() {
    const fpv = this._isFpvView();
    if (this._usingFpvRender !== fpv) {
      this.canvas.classList.toggle('fpv-render', fpv);
      this._usingFpvRender = fpv;
    }
    this._setPixelRatioIfNeeded(this._viewPixelRatio(fpv));
  }

  _setPixelRatioIfNeeded(ratio) {
    if (Math.abs(this._currentPixelRatio - ratio) > 0.02) {
      this._currentPixelRatio = ratio;
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
  }

  startMatch({ modeId = 'ctf', mapId = 'rolling_hills', ...options } = {}) {
    this.matchOptions = normalizeMatchOptions(options);
    const { teamSize, difficulty } = this.matchOptions;
    this.botDifficulty = BOT_DIFFICULTIES[difficulty];
    this._clearMatch();
    this.loadMap(mapId, modeId);

    this.teamSize = teamSize;
    this.selectedModeId = modeId;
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
      modelId: 'soldier',
      scene: this.scene,
    });
    this.soldiers.push(this.player);

    for (let i = 0; i < teamSize - 1; i++) {
      const bot = new Soldier({
        id: nextId++,
        name: BOT_NAMES_BLUE[i % BOT_NAMES_BLUE.length],
        team: 'blue',
        isPlayer: false,
        modelId: 'soldier',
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
        modelId: 'soldier',
        scene: this.scene,
      });
      this.soldiers.push(bot);
      this.bots.push(new BotAI(bot));
      this.respawnSoldier(bot);
    }

    this.fleet.start(this.soldiers.length, this.matchOptions.vehicles);
    this.squad = new Squad(this);

    const modeDef = getGameMode(modeId);
    const mapDef = getMap(mapId);
    this.mode = modeDef.create(this);
    this.mode.onStart();

    this.hud.setVisible(true);
    this.hud.showBanner(`${modeDef.name.toUpperCase()} ON ${mapDef.name.toUpperCase()} — ${teamSize}v${teamSize}!`, 2.6);
    if (this.mode.getDeploymentState(this.player.team)) {
      this.openDeployment(0);
    } else {
      this.respawnSoldier(this.player);
      this.input.pointerLockEnabled = true;
      this.input.requestPointerLock();
    }
    this.music.setState('combat');
  }

  async unlockAudio() {
    if (await this.sound.unlock()) this.music.start();
  }

  returnToMenu() {
    this.running = false;
    this.paused = true;
    this.matchEnded = false;
    this._clearMatch();
    this.hud.setVisible(false);
    this.music.setState('menu');
  }

  _clearMatch() {
    this.setBattlefieldMapOpen(false, false);
    this.closeHangarLoadout(false);
    this.deployment = null;
    this.deploymentUI.close();
    for (const s of this.soldiers) s.dispose();
    for (const v of this.vehicles) v.dispose();
    if (this.mode) this.mode.dispose();
    this.projectiles.clear();
    this.effects.clear();
    this.loot.clear();
    this.drones.clear();
    this.soldiers = [];
    this.bots = [];
    this.vehicles = [];
    this.player = null;
    this.mode = null;
  }

  respawnSoldier(soldier) {
    const base = soldier.team === 'blue' ? this.terrain.blueBase : this.terrain.redBase;
    const direction = soldier.team === 'blue' ? 1 : -1;
    const spawn = base.clone();
    let best = -Infinity;
    for (let slot = 0; slot < 30; slot++) {
      const index = (slot + soldier.id * 7) % 30;
      const x = base.x + (index % 6 - 2.5) * 4.6;
      const z = base.z + direction * (Math.floor(index / 6) * 4 - 11);
      const y = this.terrain.getStandingHeight(x, z);
      if (!this.terrain.navigation.isClear(x, z, y)) continue;
      const clearance = Math.min(
        ...this.soldiers.filter((other) => other.alive && other !== soldier)
          .map((other) => Math.hypot(x - other.position.x, z - other.position.z)),
        ...this.vehicles.filter((vehicle) => vehicle.alive)
          .map((vehicle) => Math.hypot(x - vehicle.position.x, z - vehicle.position.z) - vehicle.hitRadius + 2)
      );
      if (clearance > best) {
        best = clearance;
        spawn.set(x, y, z);
      }
      if (clearance >= 3.5) break;
    }
    const yaw = soldier.team === 'blue' ? 0 : Math.PI;
    soldier.spawnAt(spawn, yaw);
    if (soldier.isPlayer) this.cameraRig.resetView(yaw);
  }

  openDeployment(delay) {
    const state = this.mode.getDeploymentState(this.player.team);
    if (!state || this.matchEnded) return;
    this.setBattlefieldMapOpen(false, false);
    this.closeHangarLoadout(false);
    this.player.alive = false;
    this.player.rig.root.visible = false;
    if (this.shopOpen) {
      this.shopOpen = false;
      this.callbacks.onShopChange?.(false);
    }
    this.deployment = { choice: state.defaultId, remaining: delay, notice: '' };
    this.input.pointerLockEnabled = false;
    this.input.exitPointerLock();
    this.deploymentUI.open(state);
  }

  selectDeploymentSite(id) {
    if (!this.deployment) return;
    const state = this.mode.getDeploymentState(this.player.team);
    const site = [...state.bases, ...state.points].find((entry) => entry.id === id && entry.eligible);
    if (!site) return;
    this.deployment.choice = id;
    this.deployment.notice = '';
    this.deploymentUI.update(state);
  }

  _revalidateDeployment(state = this.mode.getDeploymentState(this.player.team)) {
    const site = [...state.bases, ...state.points].find((entry) => entry.id === this.deployment.choice);
    if (site?.eligible) return site;
    this.deployment.choice = state.defaultId;
    this.deployment.notice = 'That objective is unavailable. Your airbase is selected.';
    return state.bases.find((entry) => entry.id === state.defaultId && entry.eligible);
  }

  deployPlayer() {
    if (!this.deployment || this.paused || this.matchEnded || this.deployment.remaining > 0) return;
    const site = this._revalidateDeployment();
    if (!site) return;
    const isBase = site.id.endsWith('-base');
    const center = site.position.clone();
    if (isBase) {
      center.x -= Math.sign(center.x) * 9.5;
      center.z += this.terrain.airfields[this.player.team].facing * 6.5;
    }
    const offsets = [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [5, 5], [-5, -5]];
    let spawn;
    for (const [dx, dz] of offsets) {
      const x = center.x + dx;
      const z = center.z + dz;
      const y = this.terrain.getStandingHeight(x, z);
      const pos = new THREE.Vector3(x, y, z);
      if (!this.terrain.navigation.isClear(x, z, y) || (this.terrain.getWaterLevel() ?? -Infinity) >= y) continue;
      if (this.soldiers.some((s) => s.alive && pos.distanceToSquared(s.position) < 9)) continue;
      if (this.vehicles.some((v) => v.alive && pos.distanceTo(v.position) < v.hitRadius + 1.2)) continue;
      spawn = pos;
      break;
    }
    if (!spawn) {
      if (!isBase) {
        this.deployment.choice = `${this.player.team}-base`;
        this.deployment.notice = 'That spawn is blocked. Choose a clear objective or deploy from your airbase.';
      } else {
        this.deployment.notice = 'The airbase spawn is blocked. Choose another site or wait for it to clear.';
      }
      return;
    }
    const yaw = this.player.team === 'blue' ? 0 : Math.PI;
    this.player.spawnAt(spawn, yaw);
    this.cameraRig.resetView(yaw);
    this.cameraRig.update(0.05, this.player, this.terrain, false);
    this.deployment = null;
    this.deploymentUI.close();
    this.input.mouseButtons.clear();
    this.input.pointerLockEnabled = true;
    this.input.requestPointerLock();
  }

  canToggleBattlefieldMap() {
    return this.running && !this.paused && !this.matchEnded &&
      !this.shopOpen && !this.deployment && !this.loadoutHelicopter;
  }

  setBattlefieldMapOpen(open, restoreInput = true) {
    if (open === this.battlefieldMapOpen || (open && !this.canToggleBattlefieldMap())) return;
    this.battlefieldMapOpen = open;
    this.battlefieldMap.setOpen(open);
    this.input.mouseButtons.clear();
    this.input.endFrame();
    if (open) {
      this.input.pointerLockEnabled = false;
      this.input.exitPointerLock();
    } else if (restoreInput && this.canToggleBattlefieldMap()) {
      this.input.pointerLockEnabled = true;
      this.input.requestPointerLock();
    }
  }

  setPaused(paused) {
    if (!this.running || this.matchEnded) return;
    this.paused = paused;
    this.music.setState(paused ? 'menu' : 'combat');
    if (paused) {
      this.setBattlefieldMapOpen(false, false);
      this.closeHangarLoadout(false);
      this.deploymentUI.close();
      this.shopOpen = false;
      this.input.pointerLockEnabled = false;
      this.input.exitPointerLock();
    } else if (this.deployment) {
      this.deploymentUI.open(this.mode.getDeploymentState(this.player.team));
    } else {
      this.input.pointerLockEnabled = true;
      this.input.requestPointerLock();
    }
    if (this.callbacks.onPauseChange) this.callbacks.onPauseChange(paused);
  }

  toggleShop(forceState = null) {
    if (!this.running || this.paused || this.matchEnded || this.deployment || this.loadoutHelicopter || this.battlefieldMapOpen) return;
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
    this.music.setState('menu');
    this.setBattlefieldMapOpen(false, false);
    this.closeHangarLoadout(false);
    this.deployment = null;
    this.deploymentUI.close();
    if (this.shopOpen) this.callbacks.onShopChange?.(false);
    this.shopOpen = false;
    this.input.pointerLockEnabled = false;
    this.input.exitPointerLock();
    this._updateRenderScale();
    this.sound.playChime(winnerTeam === 'blue');
    if (this.callbacks.onMatchEnd) {
      this.callbacks.onMatchEnd(winnerTeam, this);
    }
  }

  findNearestEnterableVehicle(soldier) {
    let best = null;
    let bestDist = 6.6;
    for (const v of this.vehicles) {
      if (!v.alive || !v.hasOpenSeat()) continue;
      if (v.hasEnemyOccupant(soldier.team)) continue;
      let d = soldier.position.distanceTo(v.position);
      if (v.type === 'aa_truck' && v.trailerPos) {
        d = Math.min(d, soldier.position.distanceTo(v.trailerPos));
      }
      if (d < bestDist) {
        bestDist = d;
        best = v;
      }
    }
    return best;
  }

  findServiceableHelicopter(soldier) {
    return this.vehicles.find((vehicle) =>
      vehicle.type === 'helicopter' && vehicle.canService(soldier, this.terrain)
    );
  }

  openHangarLoadout(helicopter) {
    if (this.shopOpen || this.deployment || !helicopter.canService(this.player, this.terrain)) return;
    this.loadoutHelicopter = helicopter;
    this.input.pointerLockEnabled = false;
    this.input.exitPointerLock();
    this.hangarUI.open(helicopter);
  }

  applyHangarLoadout(ids) {
    if (this.loadoutHelicopter?.canService(this.player, this.terrain) && this.loadoutHelicopter.applyLoadout(ids)) {
      this.hud.showBanner('HELICOPTER REARMED · [E] BOARD', 1.8);
      this.closeHangarLoadout();
    }
  }

  closeHangarLoadout(restoreInput = true) {
    if (!this.loadoutHelicopter) return;
    this.loadoutHelicopter = null;
    this.hangarUI.close();
    if (restoreInput) {
      this.input.mouseButtons.clear();
      this.input.pointerLockEnabled = true;
      this.input.requestPointerLock();
    }
  }

  _updatePlayer(dt) {
    const p = this.player;
    this.muzzleBlocked = false;
    if (!p || this.deployment) return;

    if (this.battlefieldMapOpen) {
      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: p.isCrouching }, this.terrain, this);
      return;
    }

    if (this.loadoutHelicopter) {
      if (this.input.wasPressed('Escape') || this.input.wasPressed('KeyF')) {
        this.closeHangarLoadout();
      } else if (!this.loadoutHelicopter.canService(p, this.terrain)) {
        this.closeHangarLoadout();
        this.hud.showBanner('HANGAR SERVICE UNAVAILABLE', 1.6);
      } else {
        p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, this.terrain, this);
      }
      return;
    }

    if (this.input.wasPressed('KeyB')) {
      this.toggleShop();
      return;
    }

    if (this.shopOpen) return;

    if (!p.alive) {
      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, this.terrain, this);
      return;
    }

    if (this.input.wasPressed('Digit8')) this.squad.issue('follow');
    if (this.input.wasPressed('Digit9')) this.squad.issue('defend');
    if (this.input.wasPressed('Digit0')) this.squad.issue('capture');

    const { dx, dy } = this.input.consumeMouseDelta();
    const wheel = this.input.consumeWheel();

    // Branch 0: Piloting 1st-Person FPV Strike Drone (character stays right in place!)
    if (p.activeDrone && p.activeDrone.alive) {
      const dr = p.activeDrone;
      this.drones.applyPlayerLook(dr, dx, dy, this.settings.lookSensitivity);

      dr.inputForward = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
      dr.inputStrafe = (this.input.isDown('KeyD') ? 1 : 0) - (this.input.isDown('KeyA') ? 1 : 0);
      dr.inputLift =
        (this.input.isDown('Space') ? 1 : 0) -
        (this.input.isDown('ControlLeft') || this.input.isDown('ControlRight') || this.input.isDown('KeyC') ? 1 : 0);

      // Character stands stationary while operating the FPV goggles!
      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: p.isCrouching }, this.terrain, this);
      this.cameraRig.update(dt, p, this.terrain, false);

      if (
        (this.input.wasMousePressed(0) && this.input.isPointerLocked) ||
        this.input.wasPressed('KeyE') ||
        this.input.wasPressed('KeyQ')
      ) {
        this.drones.detonateDrone(dr, this);
      }
      return;
    }

    // Launch Single-Use FPV Strike Drone on foot with [Q]!
    if (!p.vehicle && !p.parachuting && p.fpvDrones > 0 && this.input.wasPressed('KeyQ')) {
      p.fpvDrones--;
      this.drones.launchDrone(p, this.cameraRig.yaw, this.cameraRig.pitch, false);
      this.sound.playVehicleToggle(true);
      this.hud.showBanner('FPV DRONE LAUNCHED! WASD/SPACE/CTRL FLY | LMB DETONATE | YOUR BODY STAYS IN PLACE', 3.0);
      return;
    }

    if (!p.vehicle && this.input.wasPressed('KeyF')) {
      const helicopter = this.findServiceableHelicopter(p);
      if (helicopter) {
        this.openHangarLoadout(helicopter);
        return;
      }
    }

    // Vehicle Enter / Exit (`E`) and Seat Switch (`F`)
    if (this.input.wasPressed('KeyE')) {
      if (p.vehicle) {
        const oldVeh = p.vehicle;
        oldVeh.removeOccupant(p, this);
        this.cameraRig.yaw = oldVeh.yaw;
        this.cameraRig.pitch = -0.12;
        this.sound.playVehicleToggle(false);
      } else {
        const v = this.findNearestEnterableVehicle(p);
        if (v) {
          let preferDriver = true;
          if (v.type === 'jeep') preferDriver = !v.isNearRearBed(p.position);
          else if (v.type === 'aa_truck') preferDriver = !v.isNearTrailer(p.position);
          else if (v.type === 'gunboat') preferDriver = !v.isNearAftGun(p.position);

          if (v.addOccupant(p, preferDriver)) {
            this.sound.playVehicleToggle(true);
            if (v.type === 'tank') {
              this.cameraRig.resetView(v.turretYaw);
              this.cameraRig.pitch = v.gunPitch;
              this.hud.showBanner('SHERMAN • [WASD] DRIVE · MOUSE TURRET · [LMB] CANNON · [RMB] MACHINE GUN', 3.4);
            } else if (v.type === 'helicopter') {
              v.targetYaw = v.yaw;
              v.targetPitch = 0;
              this.hud.showBanner('ALOUETTE III: [SPACE/CTRL] ALT | [1/2] STORES | [V] FLIR | [R] FLARES', 3.4);
            } else if (v.type === 'aa_truck') {
              if (p.seatIndex === 1) {
                this.cameraRig.yaw = v.turretYaw;
                this.cameraRig.pitch = v.turretPitch;
                this.hud.showBanner(
                  v.aaKind === 'sam'
                    ? 'SAM LAUNCHER: AIM AT ENEMY HELI FOR 4s TO LOCK, THEN [LMB] FIRE! [F] DRIVE TRUCK'
                    : 'TWIN FLAK GUN (SLOW TRAVERSE): TRACK AIRCRAFT & [LMB] AIRBURST! [F] DRIVE TRUCK',
                  3.2
                );
              } else {
                this.cameraRig.yaw = v.yaw;
                this.hud.showBanner('AA TOW TRUCK DRIVER — [F] HOP ONTO TOWED AA GUN!', 2.4);
              }
            } else if (v.type === 'gunboat') {
              this.cameraRig.yaw = v.yaw;
              this.hud.showBanner(
                p.seatIndex === 0
                  ? 'PBR RIVER GUNBOAT: WASD STEER + LMB BOW TWIN .50 | [F] AFT TURRET'
                  : 'PBR AFT 360° TURRET GUNNER — [F] HELM SEAT',
                2.6
              );
            } else if (p.seatIndex > 0) {
              this.hud.showBanner('JEEP REAR GUNNER — SPIN 360° & SHOOT! [F] DRIVE', 2.4);
            } else {
              this.cameraRig.yaw = v.yaw;
              this.hud.showBanner('JEEP DRIVER — [F] HOP IN BACK & SHOOT!', 2.2);
            }
          }
        }
      }
    }

    if (this.input.wasPressed('KeyF') && p.vehicle && p.vehicle.occupants.length > 1) {
      if (p.vehicle.switchSeat(p)) {
        this.sound.playVehicleToggle(p.seatIndex > 0);
        if (p.vehicle.type === 'aa_truck') {
          this.hud.showBanner(
            p.seatIndex === 0 ? 'SWITCHED TO AA TRUCK DRIVER' : `SWITCHED TO TOWED ${p.vehicle.aaKind.toUpperCase()} GUNNER`,
            1.8
          );
        } else if (p.vehicle.type === 'gunboat') {
          this.hud.showBanner(
            p.seatIndex === 0 ? 'SWITCHED TO PBR HELMSMAN + BOW GUN' : 'SWITCHED TO PBR AFT 360° TURRET',
            1.8
          );
        } else {
          this.hud.showBanner(
            p.seatIndex === 0 ? 'SWITCHED TO DRIVER SEAT' : `SWITCHED TO REAR GUNNER #${p.seatIndex}`,
            1.6
          );
        }
      }
    }

    if (p.vehicle?.type !== 'helicopter') {
      for (const weapon of WEAPON_LIST) {
        if (this.input.wasPressed(`Digit${weapon.slot}`)) p.selectWeaponBySlot(weapon.slot);
      }
      if (wheel !== 0) p.cycleWeapon(wheel > 0 ? 1 : -1);
    }
    if (!p.vehicle || p.vehicle.type !== 'helicopter') {
      if (this.input.wasPressed('KeyR')) p.startReload(this);
    }

    // Branch 1: Alouette III Helicopter
    if (p.vehicle && p.vehicle.type === 'helicopter') {
      const heli = p.vehicle;
      if (this.input.wasPressed('Digit1')) heli.stores.select(0);
      if (this.input.wasPressed('Digit2')) heli.stores.select(1);
      heli.applyLook(
        dx,
        dy,
        this.settings.lookSensitivity,
        this.settings.adsSensitivity,
        this.settings.invertHeliY
      );

      if (this.input.wasPressed('KeyH')) {
        const nextMode = heli.toggleGunnerModePref(this);
        this.hud.showBanner(`HELI FLIR MODE: ${nextMode.toUpperCase()} (PRESS [V])`, 2.0);
      }
      if (this.input.wasPressed('KeyV')) {
        const msg = heli.handleGunnerCamToggle(this.terrain, this);
        if (msg) this.hud.showBanner(msg, 2.4);
      }
      // Flares bound to [R] as requested!
      if (this.input.wasPressed('KeyR')) {
        heli.deployFlares(this);
      }

      const fwd = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
      const strafe = (this.input.isDown('KeyD') ? 1 : 0) - (this.input.isDown('KeyA') ? 1 : 0);
      const lift =
        (this.input.isDown('Space') ? 1 : 0) -
        (this.input.isDown('ControlLeft') || this.input.isDown('ControlRight') || this.input.isDown('KeyC') ? 1 : 0);
      heli.setFlightInput(fwd, strafe, lift);

      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, this.terrain, this);
      this.cameraRig.update(dt, p, this.terrain, false);

      if (heli.flightState === 'select_orbit') {
        const aimPt = this.cameraRig.getCrosshairAimPoint(this.terrain, 320);
        heli.updateOrbitMarkerAim(aimPt, this.terrain);
        if (this.input.wasMousePressed(0) && this.input.isPointerLocked) {
          const msg = heli.confirmOrbitTarget(this.terrain, this);
          if (msg) this.hud.showBanner(msg, 2.4);
        } else if (this.input.wasMousePressed(2)) {
          heli.cancelOrbitSelect(this);
          this.hud.showBanner('ORBIT CANCELLED', 1.4);
        }
      } else {
        const aimPt = this.cameraRig.getCrosshairAimPoint(this.terrain, 340);
        const marker = heli.stores.selected === 'missiles' && heli.isScopedGunnerActive()
          ? this.cameraRig.getCrosshairAimPoint(this.terrain, 190, true)
          : null;
        heli.stores.updateMarker(marker, this.terrain, this.input.wasPressed('KeyT'));
        if (this.input.isMouseDown(0) && this.input.isPointerLocked) {
          heli.fireMinigun(dt, this, aimPt);
        }
        const firingStore = heli.stores.selected === 'rockets' ? this.input.isMouseDown(2) : this.input.wasMousePressed(2);
        if (firingStore && this.input.isPointerLocked) heli.stores.fire(this, aimPt);
      }
      return;
    }

    // Branch 2: Mobile AA Truck (Driver OR Towed SAM/Flak Operator)
    if (p.vehicle && p.vehicle.type === 'aa_truck') {
      const aa = p.vehicle;
      const isAiming = this.input.isMouseDown(2);
      if (p.seatIndex === 0) {
        this.cameraRig.applyLook(dx, dy, -0.75, 0.55);
        const throttle = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
        const steer = (this.input.isDown('KeyA') ? 1 : 0) - (this.input.isDown('KeyD') ? 1 : 0);
        aa.setDriveInput(throttle, steer, this.input.isDown('Space'));
        if (Math.abs(dx) < 0.5 && Math.abs(aa.speed) > 2.5) {
          let diff = aa.yaw - this.cameraRig.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.cameraRig.yaw += diff * (1 - Math.exp(-2.2 * dt));
        }
      } else {
        this.cameraRig.applyLook(dx, dy, -0.18, 1.25);
        aa.setTurretAim(this.cameraRig.yaw, this.cameraRig.pitch);
        if (this.input.isMouseDown(0) && this.input.isPointerLocked) {
          aa.fireAA(this);
        }
      }
      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, this.terrain, this);
      this.cameraRig.update(dt, p, this.terrain, isAiming);
      return;
    }

    // Branch 3: Vietnam PBR River Gunboat (Steer + Bow Gun OR 360° Aft Gunner!)
    if (p.vehicle && p.vehicle.type === 'gunboat') {
      const boat = p.vehicle;
      const isAiming = this.input.isMouseDown(2);
      this.cameraRig.applyLook(dx, dy, -0.65, 0.95);
      p.yaw = this.cameraRig.yaw;
      p.pitch = this.cameraRig.pitch;

      if (p.seatIndex === 0) {
        const throttle = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
        const steer = (this.input.isDown('KeyA') ? 1 : 0) - (this.input.isDown('KeyD') ? 1 : 0);
        boat.setDriveInput(throttle, steer);
      }

      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, this.terrain, this);
      this.cameraRig.update(dt, p, this.terrain, isAiming);

      if (this.input.isMouseDown(0) && this.input.isPointerLocked) {
        const aimPt = this.cameraRig.getCrosshairAimPoint(this.terrain, 280);
        boat.fireBoatGun(p.seatIndex, aimPt, this);
      }
      return;
    }

    if (p.vehicle?.type === 'tank') {
      const tank = p.vehicle;
      this.cameraRig.applyLook(dx, dy, -0.43, 0.33);
      tank.setTurretAim(this.cameraRig.yaw, this.cameraRig.pitch);
      const drive = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
      const steer = (this.input.isDown('KeyA') ? 1 : 0) - (this.input.isDown('KeyD') ? 1 : 0);
      tank.setDriveInput(drive, steer, this.input.isDown('Space'));
      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, this.terrain, this);
      this.cameraRig.update(dt, p, this.terrain, false);
      if (this.input.isPointerLocked) {
        const cannon = tank.cannonCooldown <= 0 && this.input.isMouseDown(0);
        const machineGun = tank.machineGunCooldown <= 0 && this.input.isMouseDown(2);
        if (cannon || machineGun) {
          const aimPoint = this.projectiles.aimAtVehicle(this.camera.position,
            this.cameraRig.getInfantryAimPoint(this.terrain, 235), this.vehicles, tank);
          if (cannon) tank.fireCannon(this, aimPoint);
          if (machineGun) tank.fireMachineGun(this, aimPoint);
        }
      }
      return;
    }

    // Branch 4: Jeep Driver
    if (p.vehicle && p.vehicle.type === 'jeep' && p.seatIndex === 0) {
      const jeep = p.vehicle;
      this.cameraRig.applyLook(dx, dy, -0.75, 0.55);
      const throttle = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
      const steer = (this.input.isDown('KeyA') ? 1 : 0) - (this.input.isDown('KeyD') ? 1 : 0);
      jeep.setDriveInput(throttle, steer, this.input.isDown('Space'));

      if (Math.abs(dx) < 0.5 && Math.abs(jeep.speed) > 3) {
        let diff = jeep.yaw - this.cameraRig.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.cameraRig.yaw += diff * (1 - Math.exp(-2.2 * dt));
      }

      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, this.terrain, this);
      this.cameraRig.update(dt, p, this.terrain, false);
      return;
    }

    // Branch 5: Jeep Rear Gunner OR On-Foot (with Parachute cut, Ctrl Crouch, Sniper Scope!)
    this.cameraRig.applyLook(dx, dy);
    const isAiming = this.input.isMouseDown(2);

    p.yaw = this.cameraRig.yaw;
    p.pitch = this.cameraRig.pitch;

    if (p.parachuting && this.input.wasPressed('Space')) {
      p.cutParachute();
    }

    if (p.vehicle && p.vehicle.type === 'jeep' && p.seatIndex > 0) {
      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, this.terrain, this);
    } else {
      const fwd = this.cameraRig.getFlatForward();
      const right = this.cameraRig.getFlatRight();
      const moveF = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
      const moveR = (this.input.isDown('KeyD') ? 1 : 0) - (this.input.isDown('KeyA') ? 1 : 0);

      const moveInput = {
        x: fwd.x * moveF + right.x * moveR,
        z: fwd.z * moveF + right.z * moveR,
        jump: !p.parachuting && this.input.wasPressed('Space'),
        aiming: isAiming,
        sprint: this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight'),
        crouch: this.input.isDown('ControlLeft') || this.input.isDown('ControlRight') || this.input.isDown('KeyC'),
      };
      p.update(dt, moveInput, this.terrain, this);
    }

    this.cameraRig.update(dt, p, this.terrain, isAiming);

    if (!p.vehicle && !p.parachuting) {
      const eye = p.getEyeWorldPosition();
      const muzzle = p.getMuzzleWorldPosition();
      const direction = muzzle.clone().sub(eye);
      const distance = direction.length();
      this.muzzleBlocked = distance > 0 && Boolean(this.terrain.traceCover(eye, direction.divideScalar(distance), distance));
    }
    if (this.input.isMouseDown(0) && this.input.isPointerLocked && !this.muzzleBlocked && p.canShoot()) {
      const aimPoint = this.cameraRig.getInfantryAimPoint(this.terrain);
      const target = p.getActiveWeapon().antiArmor
        ? this.projectiles.aimAtVehicle(this.camera.position, aimPoint, this.vehicles, p.vehicle)
        : aimPoint;
      p.fireAt(target, this, isAiming);
    }
    if (this.input.wasPressed('KeyG')) {
      const aimDir = this.cameraRig.getForwardVector();
      p.throwGrenade(aimDir, this);
    }
    if (this.input.wasPressed('KeyX')) {
      p.throwStickyGrenade(this.cameraRig.getForwardVector(), this);
    }
    if (this.input.wasPressed('KeyY')) p.fireSkyPulse(this.cameraRig.getForwardVector(), this);
  }

  _shouldRender(now, cap) {
    if (cap <= 0) return true;
    const interval = 1000 / cap;
    this._nextRenderTime ??= now;
    if (now + 0.2 < this._nextRenderTime) return false;
    // Keep the deadline on the target cadence across display refresh rates.
    const missed = Math.floor(Math.max(0, now - this._nextRenderTime) / interval);
    this._nextRenderTime += (missed + 1) * interval;
    return true;
  }

  _loop(now) {
    requestAnimationFrame(this._loop);

    const cap = this.settings.targetFps || 0;
    if (!this._shouldRender(now, cap)) return;
    const frameDeltaMs = Math.max(0.5, now - this._lastRenderTime);
    this._lastRenderTime = now;

    // Live FPS counter report every 250ms
    this._fpsFrames++;
    this._fpsAccumMs += frameDeltaMs;
    if (now - this._fpsLastReport >= 250) {
      const avgMs = this._fpsAccumMs / Math.max(1, this._fpsFrames);
      const fps = 1000 / Math.max(0.5, avgMs);
      this.hud.updateFps(fps, avgMs, cap);
      this._fpsFrames = 0;
      this._fpsAccumMs = 0;
      this._fpsLastReport = now;
    }

    const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTime) / 1000));
    this._lastTime = now;

    // Half-rate / third-rate shadow map updates on Medium/Low for much higher FPS!
    this._frameCounter++;
    if (this.renderer.shadowMap.enabled && this._shadowFrameSkip > 1) {
      if (this._frameCounter % this._shadowFrameSkip === 0) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    if (this.terrain) this.terrain.update(dt);

    this.sound.ambience.update(this.terrain, this.camera.position, this.running && !this.paused && !this.matchEnded);

    if (!this.running) {
      this._previewAngle += dt * 0.1;
      this.camera.position.set(
        Math.sin(this._previewAngle) * 125,
        58,
        Math.cos(this._previewAngle) * 125
      );
      this.camera.lookAt(0, 8, 0);
      this.renderer.render(this.scene, this.camera);
      this.input.endFrame();
      return;
    }

    if (!this.paused && !this.matchEnded) {
      if (this.deployment && this.input.wasPressed('Escape')) {
        this.setPaused(true);
        this.input.endFrame();
        return;
      }
      if ((this.input.wasPressed('KeyB') || this.input.wasPressed('Escape')) && this.shopOpen) {
        this.toggleShop(false);
      } else {
        this._updatePlayer(dt);
      }

      for (const bot of this.bots) bot.update(dt, this);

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
      this.drones.update(dt, this);
      if (!this.matchEnded) this.fleet.update(dt);
      this.loot.update(dt, this);
      this.effects.updateWeather(dt, this.terrain, this.camera);
      this.effects.update(dt);
      this.effects.updateContactShadows(this.soldiers, this.terrain);
      if (this.mode) this.mode.onUpdate(dt);
      if (this.deployment) {
        this.deployment.remaining = Math.max(0, this.deployment.remaining - dt);
        const state = this.mode.getDeploymentState(this.player.team);
        this._revalidateDeployment(state);
        this.deploymentUI.update(state);
      }
      this.hud.update(dt, this);
    }

    this._updateRenderScale();
    this.renderer.render(this.scene, this.camera);
    this.input.endFrame();
  }
}
