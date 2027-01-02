import { bayonetAim } from '../registries/bayonet.js';
import { resolveVehicleContacts } from '../entities/VehicleContacts.js';
// Match lifecycle, player commands and gameplay tick shared by browser and Node.
import * as THREE from '#three';
import { CameraRig } from './CameraRig.js';
import { Terrain } from '../world/Terrain.js';
import { Soldier } from '../entities/Soldier.js';
import { Squad } from '../entities/Squad.js';
import { BOT_DIFFICULTIES, normalizeMatchOptions } from './MatchOptions.js';
import { BotAI, RANK_BY_TIER, skillTierForSlot, formatRankedName } from '../entities/BotAI.js';
import { ProjectileManager } from '../entities/Projectiles.js';
import { LootManager } from '../entities/Loot.js';
import { DroneManager, DELTA_DRONE_COST } from '../entities/Drones.js';
import { ArtilleryBatteries } from '../entities/Artillery.js';
import { VehicleFleet } from '../entities/VehicleFleet.js';
import { WEAPON_LIST } from '../registries/weapons.js';
import { getGameMode } from '../registries/gameModes.js';
import { getMap } from '../registries/maps.js';
import { infantryMoveInput } from './InfantryInput.js';
import { SimulationInput } from './SimulationInput.js';
import { createSilentPresentation } from './SimulationPresentation.js';

// 1940s American surnames for the player's team (Blue)
const BOT_NAMES_BLUE = [
  'Miller', 'Sullivan', 'Kowalski', 'Murphy', 'Callahan',
  "O'Connor", 'Henderson', 'Bauer', 'Gallagher', 'Whitaker',
  'Crawford', 'Donovan', 'Keller', 'Benson', 'Hargrove',
  'Walsh', 'Ramirez', 'Brooks', 'Delgado', 'Vance',
  'Fletcher', 'Prescott', 'Dalton', 'Barton', 'Reyes',
  'Halvorsen', 'Graves', 'Sutton', 'Brenner', 'McAllister',
  'Holloway', 'Chambers',
];
// Russian surnames for the enemy team (Red)
const BOT_NAMES_RED = [
  'Volkov', 'Petrov', 'Sokolov', 'Morozov', 'Orlov',
  'Kuznetsov', 'Lebedev', 'Kozlov', 'Novikov', 'Smirnov',
  'Ivanov', 'Popov', 'Vasiliev', 'Fedorov', 'Mikhailov',
  'Karpov', 'Zhukov', 'Tarasov', 'Baranov', 'Grigorov',
  'Belyaev', 'Belov', 'Komarov', 'Gusev', 'Titov',
  'Voronov', 'Makarov', 'Egorov', 'Pavlov', 'Stepanov',
  'Nikolaev', 'Zaitsev',
];
const ROUTE_CELLS_PER_SECOND = 220_000;

export class MatchSimulation {
  constructor({
    scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(70, 1, 0.18, 580),
    input = new SimulationInput(),
    callbacks = {},
    headless = true,
  } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.cameraRig = new CameraRig(camera);
    this.input = input;
    this.callbacks = callbacks;
    this.headless = headless;
    Object.assign(this, createSilentPresentation());
    this.battlefieldMapOpen = false;
    this.deployment = null;
    this.loadoutHelicopter = null;
    this.pilotShackOpen = false;

    this.settings = {
      targetFps: 144, // Zero follows the display without an additional game cap.
      renderScale: 1,
      shadowQuality: 'medium', // 'off' | 'low' | 'medium' | 'high'
      drawDistance: 'far', // 'short' | 'medium' | 'far' | 'ultra'
      effectQuality: 'full',
      postProcessing: true,
      antialias: 2, // 0 off, 1 fast edge smoothing, 2 or 4 samples
      ambientOcclusion: true,
      volumetrics: 'medium', // 'off' | 'low' | 'medium' | 'high'
      materialDetail: 'high', // 'low' | 'medium' | 'high'
      dynamicResolution: true,
      foliageDensity: 'high', // 'off' | 'low' | 'medium' | 'high'
      fov: 70,
      shakeScale: 0.15,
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

    this.selectedMapId = 'rolling_hills';
    this.selectedTimeOfDay = 'auto';
    this.selectedWeather = 'auto';
    this.terrain = null;
    this.projectiles = new ProjectileManager(this.scene);
    this.loot = new LootManager(this.scene);
    this.drones = new DroneManager(this.scene);

    this.running = false;
    this.paused = true;
    this.shopOpen = false;
    this.matchEnded = false;
    this.teamSize = 20;
    this.selectedModeId = 'hardcore';
    this.selectedModelId = 'soldier';

    this.soldiers = [];
    this.bots = [];
    this.vehicles = [];
    this.fleet = new VehicleFleet(this);
    this.artillery = new ArtilleryBatteries(this);
    this.player = null;
    this.mode = null;

    this.tick = 0;
    this.elapsed = 0;
    this.winnerTeam = null;
  }

  loadMap(mapId, modeId, { timeOfDay = this.selectedTimeOfDay, weather = this.selectedWeather } = {}) {
    this.selectedMapId = mapId;
    this.selectedTimeOfDay = timeOfDay;
    this.selectedWeather = weather;
    if (this.terrain) this.terrain.dispose();
    this.terrain = new Terrain(this.scene, mapId, {
      conquest: modeId === 'conquest',
      headless: this.headless,
      timeOfDay,
      weather,
    });
  }

  // Hooks for browser-only presentation. Headless simulation never renders.
  _presentEffects(_dt) {}
  _presentEndMatch() {}

  startMatch({ modeId = 'hardcore', mapId = 'rolling_hills', ...options } = {}) {
    this.matchOptions = normalizeMatchOptions(options);
    const { teamSize, difficulty, timeOfDay, weather } = this.matchOptions;
    this.botDifficulty = BOT_DIFFICULTIES[difficulty];
    this._clearMatch();
    this.loadMap(mapId, modeId, { timeOfDay, weather });

    this.loot.stockFoxholes(this.terrain);
    this.teamSize = teamSize;
    this.selectedModeId = modeId;
    this.running = true;
    this.paused = false;
    this.shopOpen = false;
    this.matchEnded = false;
    this.tick = 0;
    this.elapsed = 0;
    this.winnerTeam = null;
    this.input.endFrame();

    let nextId = 1;
    this.player = new Soldier({
      id: nextId++,
      name: formatRankedName(options.username || 'Miller', 'major'),
      team: 'blue',
      isPlayer: true,
      rank: 'major',
      modelId: 'soldier',
      scene: this.scene,
    });
    this.soldiers.push(this.player);

    for (let i = 0; i < teamSize - 1; i++) {
      const id = nextId++;
      const teamIdx = (id - 1) % teamSize;
      const tier = skillTierForSlot(teamIdx, teamSize);
      const rankInfo = RANK_BY_TIER[tier];
      const bot = new Soldier({
        id,
        slot: teamIdx + 1,
        name: formatRankedName(BOT_NAMES_BLUE[(i + 1) % BOT_NAMES_BLUE.length], rankInfo.id),
        team: 'blue',
        isPlayer: false,
        rank: rankInfo.id,
        modelId: 'soldier',
        scene: this.scene,
      });
      this.soldiers.push(bot);
      this.bots.push(new BotAI(bot));
      this.respawnSoldier(bot);
    }

    for (let i = 0; i < teamSize; i++) {
      const id = nextId++;
      const teamIdx = (id - 1) % teamSize;
      const tier = skillTierForSlot(teamIdx, teamSize, true);
      const rankInfo = RANK_BY_TIER[tier];
      const bot = new Soldier({
        id,
        slot: teamIdx + 1,
        name: formatRankedName(BOT_NAMES_RED[i % BOT_NAMES_RED.length], rankInfo.id),
        team: 'red',
        isPlayer: false,
        rank: rankInfo.id,
        modelId: 'soldier',
        scene: this.scene,
      });
      this.soldiers.push(bot);
      this.bots.push(new BotAI(bot));
      this.respawnSoldier(bot);
    }

    const availableVehicles = { ...this.matchOptions.vehicles };
    for (const type of this.terrain.mapDef.disabledVehicles ?? []) availableVehicles[type] = false;
    this.fleet.start(teamSize, availableVehicles);
    this.artillery.start();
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
    this.closePilotShack(false);
    this.deployment = null;
    this.deploymentUI.close();
    for (const s of this.soldiers) s.dispose();
    for (const v of this.vehicles) v.dispose();
    if (this.mode) this.mode.dispose();
    this.projectiles.clear();
    this.effects.clear();
    this.loot.clear();
    this.drones.clear();
    this.artillery.clear();
    this.fleet.dispose();
    this.soldiers = [];
    this.bots = [];
    this.vehicles = [];
    this.player = null;
    this.mode = null;
  }

  reportPickup(soldier, label) {
    this.sound.playLootPickup();
    this.hud.showBanner(`PICKED UP: ${label}`, 1.5);
  }

  respawnSoldier(soldier) {
    if (soldier.eliminated) return;
    // Bots can come back at a forward post, as players do from the map.
    const post = soldier.isPlayer ? null : this.mode?.getForwardSpawn?.(soldier);
    const base = post ?? (soldier.team === 'blue' ? this.terrain.blueBase : this.terrain.redBase);
    const direction = soldier.team === 'blue' ? 1 : -1;
    const spawn = new THREE.Vector3(base.x, base.y ?? this.terrain.getStandingHeight(base.x, base.z), base.z);
    let placedInArmory = false;

    // Spawn players directly inside their subterranean Field Armory store bunker!
    const armory = soldier.isPlayer ? this.terrain.getArmoryRoom(soldier.team) : null;
    if (armory) {
      // Staggered to fit the width of the front door, so everyone can walk straight out.
      const armoryOffsets = [[0, 0], [0, 2.2], [0, -2.2], [1.2, 1.1], [-1.2, 1.1], [1.2, -1.1], [-1.2, -1.1]];
      for (const [ox, ahead] of armoryOffsets) {
        const x = armory.x + ox;
        const z = armory.z + ahead * armory.facing;
        const y = this.terrain.getStandingHeight(x, z);
        if (!this.terrain.navigation.isClear(x, z, y)) continue;
        if (this.soldiers.some((other) => other.alive && other !== soldier && Math.hypot(x - other.position.x, z - other.position.z) < 1.6)) continue;
        spawn.set(x, y, z);
        placedInArmory = true;
        break;
      }
    }

    if (!placedInArmory) {
      let best = -Infinity;
      const totalSlots = 42;
      for (let slot = 0; slot < totalSlots; slot++) {
        const index = (slot + (soldier.isPlayer ? 21 : soldier.id * 7)) % totalSlots;
        // The outer lanes of the yard end at a dugout wall. Bots walk around it.
        if (soldier.isPlayer && !post && Math.abs(index % 7 - 3) > 1) continue;
        const x = base.x + (index % 7 - 3) * 4.4;
        const z = base.z + direction * (Math.floor(index / 7) * 3.8 - 6.5);
        const y = this.terrain.getStandingHeight(x, z);
        if (!this.terrain.navigation.isClear(x, z, y) || (post && y < (this.terrain.getWaterLevel() ?? -Infinity) + .3)) continue;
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
    }
    const yaw = this._spawnYaw(soldier, spawn, placedInArmory);
    soldier.spawnAt(spawn, yaw);
    if (soldier === this.player) this.input.reset();
    if (soldier.isPlayer) this.cameraFor(soldier).resetView(yaw);
  }

  // The view sees over low rises that the gun, four metres lower, cannot shoot
  // over. Start a tank driver on the nearest pitch with an open line of fire.
  _clearGunPitch(tank, driver, preferred) {
    const rig = this.cameraRig, gun = tank.getGunPivotWorldPos(), before = rig.pitch;
    let best = preferred;
    for (const offset of [0, .02, .04, .06, .08, .1, .12]) {
      rig.pitch = preferred + offset;
      rig.update(0, driver, this.terrain, false);
      const direction = this.projectiles.aimInfantry(this.camera, driver, this, 400, false).clone().sub(gun);
      const range = direction.length();
      const { hitPoint } = this.projectiles.traceShot({ origin: gun, direction: direction.divideScalar(range),
        maxRange: range, owner: driver, rewind: false, engine: this });
      if (hitPoint.distanceTo(gun) > range * .93) {
        best = rig.pitch;
        break;
      }
    }
    rig.pitch = before;
    return best;
  }

  // Players start looking at a way out of the armory or toward the nearest
  // objective they still need. Bots pick their own direction immediately.
  _spawnYaw(soldier, spawn, inArmory) {
    const forward = soldier.team === 'blue' ? 0 : Math.PI;
    if (!soldier.isPlayer) return forward;
    if (inArmory) return forward; // The front door opens onto the ramp and the field.
    const goals = (this.mode?.points ?? []).filter(p => p.owner !== soldier.team && Math.hypot(p.x - spawn.x, p.z - spawn.z) > 12);
    if (!goals.length) return forward;
    const goal = goals.reduce((a, b) => Math.hypot(a.x - spawn.x, a.z - spawn.z) <= Math.hypot(b.x - spawn.x, b.z - spawn.z) ? a : b);
    return Math.atan2(goal.x - spawn.x, goal.z - spawn.z);
  }

  cameraFor(_soldier) { return this.cameraRig; }

  onPlayerDeath(soldier) {
    if (soldier === this.player) this.openDeployment(soldier.respawnTimer);
  }

  presentInfantryShot(soldier, weaponId, muzzle, direction, pitch, yaw) {
    if (soldier.isPlayer) {
      this.sound.playShot(weaponId, 0.36);
      this.cameraFor(soldier).addGunRecoil(pitch, yaw);
    } else this.sound.playWorldShot(weaponId, 0.20, muzzle, 112);
    this.effects.spawnMuzzleFlash(muzzle, direction);
  }

  reportDamageFeedback(victim, attacker, feedback) {
    const { remaining, hitShield, shieldBroke } = feedback;
    if (victim.isPlayer) this.showVictimDamage(victim, remaining, hitShield, shieldBroke, attacker?.position);
    if (attacker?.isPlayer && attacker !== victim) this.showAttackerDamage(feedback);
  }

  showVictimDamage(victim, remaining, hitShield, shieldBroke, source) {
    if (source) this.hud.showDamageDirection(source);
    this.hud.flashDamage(remaining > 0 || shieldBroke ? 'red' : 'shield');
    this.cameraFor(victim).addShake(remaining > 0 ? 0.28 : 0.15);
    if (hitShield) this.sound.playShieldHit(shieldBroke);
  }

  showAttackerDamage({ amount, remaining, hitShield, shieldBroke, willDie, impactPos, isHeadshot, ricochet }) {
    if (amount >= 1 && impactPos) {
      const kind = ricochet ? 'ricochet' : isHeadshot ? 'headshot' : hitShield && remaining <= 0 ? 'shield' : shieldBroke ? 'crack' : 'hp';
      this.hud.spawnDamageNumber(impactPos, Math.round(amount), kind, willDie);
    }
    this.sound.playHit(willDie, hitShield && remaining <= 0, isHeadshot);
    if (shieldBroke) this.sound.playShieldHit(true);
    this.hud.showHitmarker(willDie ? 'kill' : ricochet ? 'ricochet' : shieldBroke ? 'crack' : isHeadshot ? 'headshot' : hitShield && remaining <= 0 ? 'shield' : 'hp');
  }

  getSquadForBot(bot) { return this.squad?.includes(bot) ? this.squad : null; }

  openDeployment(delay) {
    const state = this.mode.getDeploymentState(this.player.team);
    if (!state || this.matchEnded) return;
    this.setBattlefieldMapOpen(false, false);
    this.closeHangarLoadout(false);
    this.closePilotShack(false);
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
    const armory = isBase ? this.terrain.getArmoryRoom(this.player.team) : null;
    const center = armory ? new THREE.Vector3(armory.x, armory.y, armory.z) : site.position.clone();
    if (isBase && !armory) {
      center.x -= Math.sign(center.x) * 9.5;
      center.z += this.terrain.airfields[this.player.team].facing * 6.5;
    }
    const offsets = armory
      ? [[0, 0], [2.4, 0], [-2.4, 0], [0, armory.facing * 1.6], [2.4, armory.facing * 1.6], [-2.4, armory.facing * 1.6], [0, -armory.facing * 1.6]]
      : [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [5, 5], [-5, -5]];
    const minDistSq = armory ? 2.25 : 9;
    let spawn;
    for (const [dx, dz] of offsets) {
      const x = center.x + dx;
      const z = center.z + dz;
      const y = this.terrain.getStandingHeight(x, z);
      const pos = new THREE.Vector3(x, y, z);
      if (!this.terrain.navigation.isClear(x, z, y) || (!armory && (this.terrain.getWaterLevel() ?? -Infinity) >= y)) continue;
      if (this.soldiers.some((s) => s.alive && pos.distanceToSquared(s.position) < minDistSq)) continue;
      if (this.vehicles.some((v) => v.alive && pos.distanceTo(v.position) < v.hitRadius + 1.2)) continue;
      spawn = pos;
      break;
    }
    if (!spawn && armory) {
      // Base armory bunker is always a valid fallback even in dense 32v32 battles
      spawn = new THREE.Vector3(armory.x, this.terrain.getStandingHeight(armory.x, armory.z), armory.z);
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
    const yaw = this._spawnYaw(this.player, spawn, Boolean(armory));
    this.player.spawnAt(spawn, yaw);
    this.input.reset();
    this.cameraRig.resetView(yaw);
    this.cameraRig.update(0.05, this.player, this.terrain, false);
    this.deployment = null;
    this.deploymentUI.close();
    if (this.shopOpen) {
      this.shopOpen = false;
      this.callbacks.onShopChange?.(false);
    }
    this.input.mouseButtons.clear();
    this.input.pointerLockEnabled = true;
    this.input.requestPointerLock();
  }

  canToggleBattlefieldMap() {
    return this.running && !this.paused && !this.matchEnded &&
      !this.shopOpen && !this.deployment && !this.loadoutHelicopter && !this.pilotShackOpen;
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
    if (!this.running || this.matchEnded || this.paused === paused) return;
    this.paused = paused;
    this.music.setState(paused ? 'paused' : 'combat');
    if (paused) {
      this.setBattlefieldMapOpen(false, false);
      this.closeHangarLoadout(false);
      this.closePilotShack(false);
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

  canUseShop(soldier = this.player) {
    if (!soldier) return false;
    if (!soldier.alive || Boolean(this.deployment)) return true;
    return Boolean(this.terrain?.isInsideArmory(soldier));
  }

  toggleShop(forceState = null) {
    if (!this.running || this.paused || this.matchEnded || this.loadoutHelicopter || this.pilotShackOpen || this.battlefieldMapOpen) return;
    const nextOpen = forceState !== null ? forceState : !this.shopOpen;
    if (nextOpen && !this.canUseShop(this.player)) {
      this.hud.showBanner('STORE ONLY AVAILABLE INSIDE ARMORY OR WHILE RESPAWNING', 2.4);
      this.sound.playVehicleToggle(false);
      return;
    }
    this.shopOpen = nextOpen;
    if (this.shopOpen) {
      this.input.pointerLockEnabled = false;
      this.input.exitPointerLock();
      this.hud.renderShop(this);
    } else if (!this.deployment) {
      this.input.keys.delete('Space');
      this.input.justPressed.delete('Space');
      this.input.pointerLockEnabled = true;
      this.input.requestPointerLock();
    }
    if (this.callbacks.onShopChange) this.callbacks.onShopChange(this.shopOpen);
  }

  deployFromShop() {
    if (!this.shopOpen || !this.running || this.paused || this.matchEnded) return;
    if (this.deployment) {
      if (this.deployment.remaining > 0) return;
      this.deployPlayer();
    } else {
      if (this.player && !this.player.alive && this.player.respawnTimer > 0) return;
      this.toggleShop(false);
    }
  }

  endMatch(winnerTeam) {
    this.matchEnded = true;
    this.winnerTeam = winnerTeam;
    const playerTeam = this.player?.team ?? 'blue';
    this.music.setState(winnerTeam === playerTeam ? 'victory' : 'defeat');
    this.setBattlefieldMapOpen(false, false);
    this.closeHangarLoadout(false);
    this.closePilotShack(false);
    this.deployment = null;
    this.deploymentUI.close();
    if (this.shopOpen) this.callbacks.onShopChange?.(false);
    this.shopOpen = false;
    this.input.pointerLockEnabled = false;
    this.input.exitPointerLock();
    this._presentEndMatch();
    this.sound.playChime(winnerTeam === 'blue');
    if (this.callbacks.onMatchEnd) {
      this.callbacks.onMatchEnd(winnerTeam, this);
    }
  }

  findNearestEnterableVehicle(soldier) {
    let best = null;
    let bestDist = 6.6;
    for (const v of this.vehicles) {
      if (!v.alive || (!v.hasOpenSeat() && !v.canReplaceBot?.(soldier))) continue;
      if (v.hasEnemyOccupant(soldier.team)) continue;
      const d = soldier.position.distanceTo(v.position);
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

  findNearestPilotShack(soldier) {
    if (this.terrain.mapDef.underground) return null;
    const field = this.terrain?.airfields?.[soldier?.team];
    return field && field.isNearPilotShack(soldier) ? field : null;
  }

  openPilotShack() {
    if (this.shopOpen || this.deployment || this.loadoutHelicopter || !this.findNearestPilotShack(this.player)) return;
    this.pilotShackOpen = true;
    this.input.pointerLockEnabled = false;
    this.input.exitPointerLock();
    this.pilotShackUI.open(this.player.team);
  }

  closePilotShack(restoreInput = true) {
    if (!this.pilotShackOpen) return;
    this.pilotShackOpen = false;
    this.pilotShackUI.close();
    if (restoreInput && !this.paused && !this.deployment) {
      this.input.mouseButtons.clear();
      this.input.pointerLockEnabled = true;
      this.input.requestPointerLock();
    }
  }

  launchFromPilotShack(kind) {
    const field = this.findNearestPilotShack(this.player);
    if (!field || !this.player?.alive) {
      this.closePilotShack();
      return;
    }
    let drone = null;
    if (kind === 'delta_kamikaze') {
      if ((this.player.points ?? 0) < DELTA_DRONE_COST) {
        this.hud.showBanner(`NEED ${DELTA_DRONE_COST} PTS TO BUY FIXED-WING DRONE`, 1.8);
        return;
      }
      drone = this.drones.launchDeltaKamikaze(this.player, field);
      if (drone) {
        this.sound.playVehicleToggle(true);
        this.hud.showBanner(`DELTA-WING KAMIKAZE LAUNCHED (-${DELTA_DRONE_COST} PTS) · W/S SPEED · MOUSE STEER · LMB DETONATE`, 3.4);
      }
    }
    if (drone) {
      this.closePilotShack(true);
    }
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
    if (p && (!this._manpadsEquipped(p) || this.deployment || this.battlefieldMapOpen ||
        this.shopOpen || this.pilotShackOpen || p.vehicle || p.activeDrone || !p.alive ||
        this.input.wasPressed('KeyB') || this.input.wasPressed('KeyE') || this.input.wasPressed('KeyQ'))) p.lowerManpads();
    if (p && (this.deployment || this.battlefieldMapOpen || this.pilotShackOpen ||
        this.loadoutHelicopter || this.shopOpen || p.vehicle || p.activeDrone || !p.alive ||
        !this.input.isPointerLocked || this.input.wasPressed('KeyB'))) p.fireBuffer = 0;
    if (!p || this.deployment) return;

    if (this.battlefieldMapOpen) {
      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: p.isCrouching }, this.terrain, this);
      return;
    }

    if (this.pilotShackOpen) {
      if (this.input.wasPressed('Escape') || this.input.wasPressed('KeyE')) {
        this.closePilotShack();
      } else if (!this.findNearestPilotShack(p)) {
        this.closePilotShack();
      } else {
        // Player remains physically standing & vulnerable inside the open Pilot Shack!
        p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, this.terrain, this);
      }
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

    if (this.shopOpen) {
      if (!this.canUseShop(p)) {
        this.toggleShop(false);
        return;
      }
      // Keep respawn countdown ticking smoothly while the player shops after death!
      if (!p.alive && !this.deployment) {
        p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, this.terrain, this);
      }
      return;
    }

    if (!p.alive) {
      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, this.terrain, this);
      return;
    }

    if (this.input.wasPressed('Digit8')) this.squad.issue('follow');
    if (this.input.wasPressed('Digit9')) this.squad.issue('defend');
    if (this.input.wasPressed('Digit0')) this.squad.issue('capture');
    // Middle-click (scroll wheel click) directs 2-3 nearby friendly soldiers to push the crosshair point/target!
    if (this.input.wasMousePressed(1) && this.input.isPointerLocked &&
        !(p.activeDrone && p.activeDrone.alive) &&
        !(p.vehicle?.type === 'helicopter' && p.vehicle.flightState === 'select_orbit')) {
      this.squad.pushAtCrosshair();
    }
    this.squad?.update(dt);
    if (p.hasThermalGoggles && !p.activeDrone && !p.vehicle && this.input.wasPressed('KeyN')) {
      p.thermalActive = !p.thermalActive;
    }

    const { dx, dy } = this.input.consumeMouseDelta();
    const wheel = this.input.consumeWheel();

    // Branch 0: Piloting Remote Strike Drones (Delta-Wing Kamikaze or Quad FPV — body stays vulnerable!)
    if (p.activeDrone && p.activeDrone.alive) {
      p.droneTrigger.flying();
      const dr = p.activeDrone;
      if (this.input.wasPressed('ShiftLeft') || this.input.wasPressed('ShiftRight')) this.drones.startBoost(dr);
      this.drones.applyPlayerLook(dr, dx, dy, this.settings.lookSensitivity);

      dr.inputForward = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
      dr.inputStrafe = (this.input.isDown('KeyD') ? 1 : 0) - (this.input.isDown('KeyA') ? 1 : 0);
      dr.inputLift =
        (this.input.isDown('Space') ? 1 : 0) -
        (this.input.isDown('ControlLeft') || this.input.isDown('ControlRight') || this.input.isDown('KeyC') ? 1 : 0);

      // Settle into cover as the camera transfers to the aircraft.
      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: !dr.throwTime }, this.terrain, this);
      if (dr.kind === 'spotter') {
        if (this.input.wasPressed('KeyV')) {
          dr.overhead = !dr.overhead;
          dr.autoAim = false;
          dr.gimbal = -Math.PI / 2;
          dr.lookX = dr.lookY = 0;
          // Coming back to the nose camera, look at the ground ahead.
          if (!dr.overhead) dr.pitch = -.3;
        }
        if (this.input.wasMousePressed(0) && this.input.isPointerLocked) this.artillery.fire(dr);
        if (this.input.wasPressed('KeyT')) this.artillery.toggleAutoAim(dr);
        if (this.input.wasPressed('KeyE') || this.input.wasPressed('KeyQ')) this.artillery.recall(dr);
        return;
      }
      if (
        !(dr.preLaunchTime > 0) &&
        !(dr.throwTime > 0) &&
        ((this.input.wasMousePressed(0) && this.input.isPointerLocked) ||
        this.input.wasPressed('KeyE') ||
        this.input.wasPressed('KeyQ'))
      ) {
        this.drones.detonateDrone(dr, this);
      }
      return;
    }

    if (!p.vehicle && this.input.wasPressed('KeyF')) {
      const helicopter = this.findServiceableHelicopter(p);
      if (helicopter) {
        this.openHangarLoadout(helicopter);
        return;
      }
    }

    // Vehicle Enter / Exit (`E`), Open Pilot Shack (`E`), and Seat Switch (`F`)
    if (this.input.wasPressed('KeyE')) {
      if (p.vehicle) {
        const oldVeh = p.vehicle;
        oldVeh.removeOccupant(p, this, { bailOut: oldVeh.type === 'helicopter' });
        this.cameraRig.yaw = oldVeh.yaw;
        this.cameraRig.pitch = -0.12;
        this.sound.playVehicleToggle(false);
      } else {
        const battery = this.artillery.near(p);
        if (battery) {
          const reason = this.artillery.blocked(battery);
          if (reason) this.hud.showBanner(reason, 1.5);
          else this.artillery.operate(p);
          return;
        }
        const shack = this.findNearestPilotShack(p);
        const v = this.findNearestEnterableVehicle(p);
        if (shack) {
          const remaining = this.drones.deltaCooldown[p.team];
          if (remaining > 0) this.hud.showBanner('DRONE READY IN ' + Math.ceil(remaining) + 's', 1.5);
          else this.launchFromPilotShack('delta_kamikaze');
          return;
        }
        if (v) {
          let preferDriver = true;
          if (v.type === 'jeep' || v.type === 'aa_truck') preferDriver = !v.isNearRearBed(p.position);
          // Gunboats always default to the front helm + bow gun seat (seat 0)!

          if (v.addOccupant(p, preferDriver)) {
            this.sound.playVehicleToggle(true);
            if (v.type === 'tank' && p.seatIndex > 0) {
              this.cameraRig.resetView(v.yaw);
              this.hud.showBanner('RIDING ON REAR DECK · [F] SEAT · [E] EXIT', 2);
            } else if (v.type === 'tank') {
              this.cameraRig.resetView(v.turretYaw);
              this.cameraRig.pitch = this._clearGunPitch(v, p, v.gunPitch);
              this.hud.showBanner('M60 PATTON • [WASD] DRIVE · MOUSE TURRET · [LMB] CANNON · [RMB] MACHINE GUN', 3.4);
            } else if (v.type === 'helicopter') {
              v.targetYaw = v.yaw;
              v.targetPitch = 0;
            } else if (v.type === 'aa_truck') {
              if (p.seatIndex === 1) {
                this.cameraRig.yaw = v.turretYaw;
                this.cameraRig.pitch = v.turretPitch;
                this.hud.showBanner(
                  'SAM LAUNCHER: MAINTAIN DIRECT LOS ON ENEMY HELI FOR 4s TO LOCK, THEN [LMB] FIRE! [F] DRIVE TRUCK',
                  3.2
                );
              } else {
                this.cameraRig.yaw = v.yaw;
                this.hud.showBanner('SAM PICKUP DRIVER · [F] LAUNCHER SEAT', 2.4);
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
              this.hud.showBanner('TECHNICAL GUNNER · [LMB] FIRE · [F] DRIVE', 2.4);
            } else {
              this.cameraRig.yaw = v.yaw;
              this.hud.showBanner('TECHNICAL DRIVER · [F] GUNNER SEAT', 2.2);
            }
          }
        } else if (this.terrain.isInsideArmory(p)) {
          this.toggleShop(true);
          return;
        }
      }
    }

    if (this.input.wasPressed('KeyF') && p.vehicle && p.vehicle.occupants.length > 1) {
      if (p.vehicle.switchSeat(p)) {
        this.sound.playVehicleToggle(p.seatIndex > 0);
        if (p.vehicle.type === 'tank') {
          this.hud.showBanner(p.seatIndex ? 'RIDING ON REAR DECK' : 'M60 DRIVER', 1.4);
        } else if (p.vehicle.type === 'aa_truck') {
          this.hud.showBanner(
            p.seatIndex === 0 ? 'SWITCHED TO SAM PICKUP DRIVER' : 'SWITCHED TO SAM LAUNCHER',
            1.8
          );
        } else if (p.vehicle.type === 'gunboat') {
          this.hud.showBanner(
            p.seatIndex === 0 ? 'SWITCHED TO PBR HELMSMAN + BOW GUN' : 'SWITCHED TO PBR AFT 360° TURRET',
            1.8
          );
        } else {
          this.hud.showBanner(
            p.seatIndex === 0 ? 'SWITCHED TO DRIVER SEAT' : 'SWITCHED TO REAR GUNNER',
            1.6
          );
        }
      }
    }

    if (!p.vehicle) {
      for (const weapon of WEAPON_LIST) {
        if (!weapon.scrollOnly && this.input.wasPressed(`Digit${weapon.slot}`)) p.selectWeaponBySlot(weapon.slot);
      }
      if (this.input.wasPressed('KeyY') && p.manpadsAmmo) p.equippedGearId = 'manpads';
      if (wheel !== 0) p.cycleWeapon(wheel > 0 ? 1 : -1);
    }
    if (!p.vehicle && !p.equippedGearId && this.input.wasPressed('KeyR')) p.startReload(this);

    // Branch 1: AH-1 Cobra Helicopter
    if (p.vehicle && p.vehicle.type === 'helicopter') {
      const heli = p.vehicle;
      if (this.input.wasPressed('Digit1')) heli.stores.select(0);
      if (this.input.wasPressed('Digit2')) heli.stores.select(1);
      if (wheel !== 0 && heli.stores.loadout.length > 1) {
        heli.stores.select((heli.stores.activeSlot + Math.sign(wheel) + heli.stores.loadout.length) % heli.stores.loadout.length);
      }
      heli.applyLook(
        dx,
        dy,
        this.settings.lookSensitivity,
        this.settings.adsSensitivity,
        this.settings.invertHeliY
      );

      if (this.input.wasPressed('KeyH')) {
        heli.toggleGunnerModePref(this);
      }
      if (this.input.wasPressed('KeyV')) {
        heli.handleGunnerCamToggle(this.terrain, this);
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
      heli.stores.updateAirLock(dt, this, p);

      if (heli.flightState === 'select_orbit') {
        const aimPt = this.cameraRig.getCrosshairAimPoint(this.terrain, 320);
        heli.updateOrbitMarkerAim(aimPt, this.terrain);
        if (this.input.wasMousePressed(0) && this.input.isPointerLocked) {
          heli.confirmOrbitTarget(this.terrain, this);
        } else if (this.input.wasMousePressed(2)) {
          heli.cancelOrbitSelect(this);
        }
      } else {
        const marker = heli.stores.selected === 'missiles' && heli.isScopedGunnerActive()
          ? this.cameraRig.getCrosshairAimPoint(this.terrain, 280, true)
          : null;
        heli.stores.updateMarker(marker, this.terrain, this.input.wasPressed('KeyT'));
        if (this.input.isMouseDown(0) && this.input.isPointerLocked) {
          heli.fireMinigun(dt, this);
        }
        if ((this.input.wasPressed('ShiftLeft') || this.input.wasPressed('ShiftRight')) && this.input.isPointerLocked) {
          heli.stores.fireAAM(this, this.cameraRig.getCrosshairAimPoint(this.terrain, 520));
        }
        const firingStore = ['rockets', 'strafe_rockets'].includes(heli.stores.selected)
          ? this.input.isMouseDown(2) : this.input.wasMousePressed(2);
        if (firingStore && this.input.isPointerLocked) heli.stores.fire(this, this.cameraRig.getCrosshairAimPoint(this.terrain, 460));
      }
      return;
    }

    // Mobile SAM pickup driver and launcher operator.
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

    // Branch 3: Vietnam PBR River Gunboat (Steer + Bow Gun OR 360° Aft Gunner — anti-air capable!)
    if (p.vehicle && p.vehicle.type === 'gunboat') {
      const boat = p.vehicle;
      const isAiming = this.input.isMouseDown(2);
      this.cameraRig.applyLook(dx, dy, -0.65, 1.38);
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
        let aimPt = this.projectiles.aimAtVehicle(
          this.camera.position,
          this.cameraRig.getCrosshairAimPoint(this.terrain, 380),
          this.vehicles,
          boat
        );
        // Also snap convergence onto enemy airborne drones under the crosshair!
        if (this.drones?.drones?.length) {
          const camDir = new THREE.Vector3();
          this.camera.getWorldDirection(camDir);
          let bestDist = this.camera.position.distanceTo(aimPt);
          for (const dr of this.drones.drones) {
            if (!dr.alive || dr.team === p.team) continue;
            const to = dr.position.clone().sub(this.camera.position);
            const proj = to.dot(camDir);
            if (proj <= 2 || proj >= bestDist) continue;
            const perpSq = to.lengthSq() - proj * proj;
            if (perpSq <= (dr.hitRadius + 1.4) ** 2) {
              bestDist = proj;
              aimPt = dr.position.clone();
            }
          }
        }
        boat.fireBoatGun(p.seatIndex, aimPt, this);
      }
      return;
    }

    if (p.vehicle?.type === 'tank') {
      const tank = p.vehicle;
      if (p.seatIndex > 0) {
        this.cameraRig.applyLook(dx, dy);
        p.update(dt, {}, this.terrain, this);
        this.cameraRig.update(dt, p, this.terrain, false);
        return;
      }
      if (this.input.wasPressed('KeyV')) this.cameraRig.isSniperScoped = !this.cameraRig.isSniperScoped;
      this.cameraRig.applyLook(dx, dy, -0.62, 0.55);
      // [CTRL] snaps/centers tank camera back to default forward orientation behind the hull
      const ctrlPressed = this.input.wasPressed('ControlLeft') || this.input.wasPressed('ControlRight');
      const ctrlHeld = this.input.isDown('ControlLeft') || this.input.isDown('ControlRight');
      if (ctrlPressed) {
        this.cameraRig.yaw = tank.yaw;
        this._tankRestPitch = this._clearGunPitch(tank, p, -0.09);
        this.cameraRig.pitch = this._tankRestPitch;
      } else if (ctrlHeld && Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
        let diff = tank.yaw - this.cameraRig.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.cameraRig.yaw += diff * (1 - Math.exp(-14 * dt));
        this.cameraRig.pitch += ((this._tankRestPitch ?? -0.09) - this.cameraRig.pitch) * (1 - Math.exp(-14 * dt));
      }
      const drive = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
      const steer = (this.input.isDown('KeyA') ? 1 : 0) - (this.input.isDown('KeyD') ? 1 : 0);
      tank.setDriveInput(drive, steer, this.input.isDown('Space'));
      p.update(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, this.terrain, this);
      this.cameraRig.update(dt, p, this.terrain, false);
      const sight = this.camera.getWorldDirection(new THREE.Vector3());
      const aimPoint = this.projectiles.aimInfantry(this.camera, p, this, 400, false);
      tank.aimWithSight(this.camera, sight, aimPoint, dt);
      tank.aimMachineGun(aimPoint, sight);
      if (this.input.isPointerLocked) {
        const cannon = tank.cannonCooldown <= 0 && this.input.isMouseDown(0);
        const machineGun = tank.machineGunCooldown <= 0 && this.input.isMouseDown(2);
        if (cannon) tank.fireCannon(this);
        if (machineGun) tank.fireMachineGun(this, aimPoint, sight);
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

    if (p.vehicle?.type === 'jeep' && p.seatIndex === 1) {
      const pickup = p.vehicle;
      this.cameraRig.applyLook(dx, dy, -0.38, Math.PI / 6);
      const aiming = this.input.isMouseDown(2);
      p.update(dt, {}, this.terrain, this);
      this.cameraRig.update(dt, p, this.terrain, aiming);
      pickup.setTurretAim(this.projectiles.aimInfantry(this.camera, p, this, 300, false));
      if (this.input.isMouseDown(0) && this.input.isPointerLocked) pickup.fireMountedGun(p, this);
      return;
    }

    // On-foot infantry controls.
    this.cameraRig.applyLook(dx, dy);
    const triggerLive = !p.droneTrigger.blocks(dt, this.input) && this.input.isPointerLocked;
    const clicked = triggerLive && this.input.wasMousePressed(0);
    const tracking = this._manpadsEquipped(p) && !p.parachuting && p.manpadsAmmo > 0 &&
      p.manpadsCooldown <= 0;
    const isAiming = tracking || (!p.equippedGearId && this.input.isMouseDown(2));

    p.yaw = this.cameraRig.yaw;
    p.pitch = this.cameraRig.pitch;

    if (this.input.wasPressed('Space')) {
      if (p.parachuting) p.cutParachute();
      else if (p.canOpenChute) p.deployParachute(this);
    }

    const moveInput = infantryMoveInput(this.cameraRig, this.input, p.parachuting, isAiming);
    p.update(dt, moveInput, this.terrain, this);

    this.cameraRig.update(dt, p, this.terrain, isAiming);

    if (!p.vehicle && !p.equippedGearId) {
      const eye = p.getEyeWorldPosition();
      const muzzle = p.getMuzzleWorldPosition();
      const direction = muzzle.clone().sub(eye);
      const distance = direction.length();
      this.muzzleBlocked = distance > 0 && Boolean(this.terrain.traceCover(eye, direction.divideScalar(distance), distance));
    }
    if (tracking) {
      p.fireBuffer = 0;
      p.trackManpads(dt, this.cameraRig.getForwardVector(), this, clicked);
      return;
    }
    if (this.input.wasPressed('KeyY') && !p.manpadsAmmo) this.hud.showBanner('MANPADS · BUY MISSILES IN ORDNANCE [B]', 1.5);
    if (this.input.wasPressed('KeyV') && !p.equippedGearId && p.activeWeaponId === 'rifle') {
      p.bayonetAttack(this, bayonetAim(p, this.soldiers, this.camera.position, this.cameraRig.getForwardVector()));
    }
    if (!p.equippedGearId && clicked) p.fireBuffer = 0.12;
    if (!triggerLive || p.equippedGearId) p.fireBuffer = 0;
    if (!p.equippedGearId && (this.input.isMouseDown(0) || p.fireBuffer > 0) && triggerLive && !this.muzzleBlocked && p.canShoot()) {
      const w = p.getActiveWeapon();
      const target = this.projectiles.aimInfantry(this.camera, p, this, w.id === 'sniper' ? 440 : 300, w.kind !== 'bullet');
      p.fireAt(target, this, isAiming);
    }
    let use = clicked ? p.equippedGearId : null;
    if (this.input.wasPressed('KeyG')) use = 'frag';
    else if (this.input.wasPressed('KeyX')) use = 'sticky';
    else if (this.input.wasPressed('KeyQ')) use = p.fpvDrones > 0 ? 'fpv' : 'hex';
    if (use) this._useInfantryEquipment(use);
  }

  _manpadsEquipped(p) {
    return p.equippedGearId === 'manpads' && p.manpadsAmmo > 0;
  }

  _useInfantryEquipment(id) {
    const p = this.player;
    if (p.vehicle || p.parachuting) return;
    const direction = this.cameraRig.getForwardVector();
    if (id === 'frag') p.throwGrenade(direction, this);
    else if (id === 'sticky') p.throwStickyGrenade(direction, this);
    else if (id === 'fpv' || id === 'hex') {
      const hex = id === 'hex';
      const stock = hex ? 'hexDrones' : 'fpvDrones';
      if (!p[stock] || !this.drones.launchDrone(p, this.cameraRig.yaw, this.cameraRig.pitch, false, hex ? 'hex_fpv' : 'quad_fpv')) return;
      const dr = p.activeDrone;
      dr.throwTime = .42;
      dr.underRoof = this.terrain.mapDef.underground || this.terrain.isSheltered(p.position);
      dr.position.copy(p.getEyeWorldPosition());
      dr.position.y -= .25;
      const speed = dr.underRoof ? 14 : 7;
      dr.velocity.set(Math.sin(dr.yaw) * speed, dr.underRoof ? .4 : 7, Math.cos(dr.yaw) * speed);
      dr.mesh.position.copy(dr.position);
      p[stock]--;
      this.sound.playVehicleToggle(true);
      this.hud.showBanner('FPV LINK ACTIVE · WASD FLY · SPACE / CTRL ALTITUDE · LMB DETONATE', 3.0);
    }
  }

  _updateControlledPlayers(dt) {
    if (this.deployment && this.input.wasPressed('Escape')) {
      if (this.shopOpen) {
        this.toggleShop(false);
        return true;
      }
      this.setPaused(true);
      return false;
    }
    if ((this.input.wasPressed('KeyB') || this.input.wasPressed('KeyE') || this.input.wasPressed('Escape')) && this.shopOpen) {
      this.toggleShop(false);
    } else if (this.deployment && this.input.wasPressed('KeyB')) {
      this.toggleShop(true);
    } else {
      this._updatePlayer(dt);
    }
    return true;
  }

  _updateControlledCameras(dt) {
    if (this.player?.alive && (this.player.vehicle || this.player.activeDrone)) {
      this.cameraRig.update(dt, this.player, this.terrain, this.input.isMouseDown(2));
    }
  }

  _updateDeployments(dt) {
    if (this.deployment) {
      this.deployment.remaining = Math.max(0, this.deployment.remaining - dt);
      const state = this.mode.getDeploymentState(this.player.team);
      this._revalidateDeployment(state);
      this.deploymentUI.update(state);
    }
  }

  _finishInputFrames() { this.input.endFrame(); }

  /**
   * Advance one simulation tick in seconds using the current input state.
   * The caller chooses the cadence. Paused, ended and inactive matches do not
   * advance. Input edges are consumed exactly once, even while paused.
   */
  step(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || dt > 0.05) {
      throw new RangeError('Simulation dt must be greater than 0 and at most 0.05 seconds');
    }
    try {
      if (!this.running || this.paused || this.matchEnded) return false;
      if (!this._updateControlledPlayers(dt)) return false;
      this._syncAudioListener?.();

      this.tick++;
      this.elapsed += dt;
      // Share long route searches out over frames. One always runs to its end;
      // the rest wait a moment once this much ground has been searched.
      const { navigation } = this.terrain;
      navigation.allowance = dt * ROUTE_CELLS_PER_SECOND;
      // Blue bots come first in the list, so turn the order around every other step: neither team always acts first.
      const count = this.bots.length, backwards = this.tick % 2 === 1;
      try { for (let n = 0; n < count; n++) this.bots[backwards ? count - 1 - n : n].update(dt, this); } finally { navigation.allowance = Infinity; }

      for (const v of this.vehicles) {
        v.update(dt, this.terrain, this);
      }
      resolveVehicleContacts(this.vehicles, this.terrain);

      for (const s of this.soldiers) {
        if (s.alive && s.vehicle) {
          s.vehicle.positionSeatOccupant(s);
          if (s.rig) {
            s.rig.root.position.copy(s.position);
            s.rig.root.rotation.y = s.visualYaw;
          }
        }
      }

      this.projectiles.update(dt, this);
      this.drones.update(dt, this);
      this.artillery.update(dt);
      this._updateControlledCameras(dt);
      this._syncAudioListener?.();
      if (!this.matchEnded) this.fleet.update(dt);
      this.terrain?.updateHulks?.(dt, this);
      this.loot.update(dt, this);
      this._presentEffects(dt);
      if (this.mode) this.mode.onUpdate(dt);
      this._updateDeployments(dt);
      this.hud.update(dt, this);
      return true;
    } finally {
      this._finishInputFrames();
    }
  }

  dispose() {
    this.returnToMenu();
    this.terrain?.dispose();
    this.terrain = null;
    this.squad?.dispose?.();
    this.squad = null;
    this.fleet.classes = [];
  }
}
