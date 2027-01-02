import * as THREE from '#three';
import { MatchSimulation } from '../core/MatchSimulation.js';
import { CameraRig } from '../core/CameraRig.js';
import { SimulationInput } from '../core/SimulationInput.js';
import { Soldier } from '../entities/Soldier.js';
import { BotAI, RANK_BY_TIER, skillTierForSlot, formatRankedName } from '../entities/BotAI.js';
import { Squad } from '../entities/Squad.js';
import { HELI_STORES } from '../entities/HelicopterStores.js';
import { WEAPONS, SHOP_CONSUMABLES } from '../registries/weapons.js';
import { INPUT_KEYS, INPUT_BUTTONS } from './Protocol.js';

const fields = ['player', 'input', 'camera', 'cameraRig', 'settings', 'deployment',
  'shopOpen', 'loadoutHelicopter', 'battlefieldMapOpen', 'squad', 'muzzleBlocked'];
const clamp = (n, min, max, fallback = 0) => typeof n === 'number' && Number.isFinite(n)
  ? Math.max(min, Math.min(max, n)) : fallback;
const keyList = (arr, allow) => Array.isArray(arr) ? [...new Set(arr.filter(v => allow.has(v)))].slice(0, allow.size) : [];
const wireArg = a => a?.isVector3 ? { v: a.toArray() } : a;

export class MultiplayerSimulation extends MatchSimulation {
  constructor(options) {
    super();
    this.contexts = new Map();
    this.activeContext = null;
    this.events = [];
    this.history = [];
    this.nextEvent = 1;
    this.replicaIds = new WeakMap();
    this.nextReplicaId = 1;
    this.startMatch(options);
    const first = this.player;
    first.isPlayer = false;
    first.name = 'Alpha-0';
    this.respawnSoldier(first);
    this.bots.unshift(new BotAI(first));
    this.player = null;
    this.deployment = null;
    this.squad = null;
    this.input = new SimulationInput();
    this.installEventPorts();
  }

  installEventPorts() {
    const emit = (group, method, args, target = null) => {
      // Cap visual/audio traffic. No presentation event affects gameplay.
      if (this.events.length < 256) this.events.push({ id: this.nextEvent++, group, method, args: args.map(wireArg), target });
    };
    for (const method of ['spawnTracer','spawnExplosion','spawnMuzzleFlash','spawnImpact','spawnSurfaceEffect']) {
      this.effects[method] = (...args) => emit('effects', method, args);
    }
    for (const method of ['playWorldShot','playWorldExplosion','playWorldImpact','playWorldBreak','playWorldPainGrunt']) {
      this.sound[method] = (...args) => emit('sound', method, args);
    }
    // Everyone hears a bayonet from where it happens, its owner included.
    for (const method of ['playBayonetThrust','playBayonetHit']) this.sound[method] = pos => emit('sound', method, [pos]);
    for (const method of ['playShot','playChime','playHit','playReload','playVehicleToggle','playShieldHit','playGrenadeThrow','playLootPickup','playMetalClank']) {
      this.sound[method] = (...args) => {
        const ctx = this.activeContext;
        if (ctx) emit('sound', method, args, ctx.id);
        if (ctx && method === 'playShot') {
          const player = ctx.state.player;
          const heli = args[0] === 'heli_minigun';
          emit('sound', 'playWorldShot', heli
            ? [args[0], .48, player.vehicle?.position ?? player.position, 235, player.vehicle?.id]
            : [args[0], args[1] ?? .3, player.position, 125], 'except:' + ctx.id);
        }
      };
    }
    this.presentInfantryShot = (soldier, weapon, muzzle, direction, pitch, yaw) => {
      const ctx = this.contextFor(soldier);
      if (ctx) {
        this.cameraFor(soldier).addGunRecoil(pitch, yaw);
        emit('combat', 'shot', [weapon, muzzle, direction, pitch, yaw, soldier.shotSerial, soldier.spawnGeneration], ctx.id);
        emit('sound', 'playWorldShot', [weapon, 0.36, muzzle, 125], 'except:' + ctx.id);
        emit('effects', 'spawnMuzzleFlash', [muzzle, direction], 'except:' + ctx.id);
      } else {
        this.sound.playWorldShot(weapon, 0.20, muzzle, 112);
        this.effects.spawnMuzzleFlash(muzzle, direction);
      }
    };
    this.hud.showDamageDirection = (...args) => {
      if (this.activeContext) emit('hud', 'showDamageDirection', args, this.activeContext.id);
    };
    this.hud.spawnDamageNumber = (...args) => {
      if (this.activeContext) emit('hud', 'spawnDamageNumber', args, this.activeContext.id);
    };
    this.hud.addKillFeed = (...args) => emit('hud', 'addKillFeed', args);
    this.hud.showBanner = (...args) => emit('hud', 'showBanner', args, this.activeContext?.id ?? null);
    // Per-player hit/damage feedback is targeted by the calling damage handler.
    this.hud.showHitmarker = (...args) => { if (this.activeContext) emit('hud','showHitmarker',args,this.activeContext.id); };
    this.hud.flashDamage = (...args) => { if (this.activeContext) emit('hud','flashDamage',args,this.activeContext.id); };
  }

  capture() { return Object.fromEntries(fields.map(k => [k, this[k]])); }
  withPlayer(ctx, fn) {
    if (this.activeContext === ctx) return fn();
    const previous = this.capture(), priorContext = this.activeContext;
    this.activeContext = ctx;
    Object.assign(this, ctx.state);
    try { return fn(); }
    finally {
      ctx.state = this.capture();
      Object.assign(this, previous);
      this.activeContext = priorContext;
    }
  }
  contextFor(soldier) {
    return [...this.contexts.values()].find(ctx => ctx.state.player === soldier);
  }
  cameraFor(soldier) { return this.contextFor(soldier)?.state.cameraRig ?? this.cameraRig; }
  reportPickup(soldier, label) {
    const ctx = this.contextFor(soldier);
    if (ctx) this.withPlayer(ctx, () => super.reportPickup(soldier, label));
  }
  reportDamageFeedback(victim, attacker, feedback) {
    const { remaining, hitShield, shieldBroke } = feedback;
    const victimCtx = this.contextFor(victim);
    const attackerCtx = this.contextFor(attacker);
    if (victimCtx) this.withPlayer(victimCtx, () => {
      this.showVictimDamage(victim, remaining, hitShield, shieldBroke, attacker?.position);
      if (feedback.amount >= 6) this.sound.playWorldPainGrunt(victim.position, feedback.willDie);
    });
    if (attackerCtx && attacker !== victim) this.withPlayer(attackerCtx, () =>
      this.showAttackerDamage(feedback));
  }
  getSquadForBot(bot) {
    return [...this.contexts.values()].map(c => c.state.squad).find(s => s.includes(bot)) ?? null;
  }
  onPlayerDeath(soldier) {
    const ctx = this.contextFor(soldier);
    if (ctx) this.withPlayer(ctx, () => this.openDeployment(soldier.respawnTimer));
  }

  replaceSoldier(old, name, isPlayer) {
    if (old.vehicle) old.vehicle.removeOccupant(old, this);
    if (old.carryingFlag) this.mode.onSoldierKilled(old, null); // CTF flag drop only.
    if (old.activeDrone) this.drones.loseLink(old.activeDrone, this);
    old.alive = false;
    old.dispose();
    const teamIdx = (old.id - 1) % this.teamSize;
    const hasOtherHuman = this.soldiers.some(s => s !== old && s.team === old.team && s.isPlayer);
    const rankId = isPlayer ? 'major' : RANK_BY_TIER[skillTierForSlot(teamIdx, this.teamSize, !hasOtherHuman)].id;
    const rankedName = formatRankedName(name, rankId);
    const soldier = new Soldier({ id: old.id, slot: old.slot, name: rankedName, team: old.team, isPlayer, rank: rankId, modelId: 'soldier', scene: this.scene });
    if (this.selectedModeId === 'hardcore') {
      soldier.deaths = old.deaths;
      soldier.eliminated = old.eliminated;
      if (soldier.eliminated) {
        soldier.alive = false;
        soldier.hp = soldier.shield = 0;
        soldier.rig.root.visible = false;
      }
    }
    this.soldiers[this.soldiers.indexOf(old)] = soldier;
    const bot = this.bots.find(b => b.soldier === old);
    this.bots = this.bots.filter(b => b !== bot);
    for (const ctx of this.contexts.values()) ctx.state.squad.members = ctx.state.squad.members.filter(b => b !== bot);
    return soldier;
  }

  addPlayer(id, name) {
    const count = team => [...this.contexts.values()].filter(c => c.state.player.team === team).length;
    const preferred = count('blue') <= count('red') ? 'blue' : 'red';
    const slot = this.bots.find(b => b.soldier.team === preferred) ?? this.bots[0];
    if (!slot) return null;
    const botName = slot.soldier.name;
    const soldier = this.replaceSoldier(slot.soldier, name, true);
    const camera = new THREE.PerspectiveCamera(70, 1, 0.18, 580);
    const ctx = { id, name, botName, seq: -1, processedSeq: -1, lastSentTick: 0, viewTick: null, pendingViewTick: null, lastInputAt: Date.now(), state: {
      player: soldier, camera, cameraRig: new CameraRig(camera), input: new SimulationInput(),
      settings: { ...this.settings, shakeScale: 0 }, deployment: null, shopOpen: false,
      loadoutHelicopter: null, battlefieldMapOpen: false, squad: new Squad(this, soldier), muzzleBlocked: false,
    }};
    this.contexts.set(id, ctx);
    this.withPlayer(ctx, () => {
      this.respawnSoldier(soldier);
      this.cameraRig.shakeScale = 1; // Keep deterministic weapon recoil.
      this.cameraRig.addShake = () => {}; // Random screen shake is presentation only.
      this.cameraRig.update(0.01, soldier, this.terrain, false);
      if (this.mode.getDeploymentState(soldier.team)) this.openDeployment(0);
      else this.input.requestPointerLock();
    });
    this.player = this.contexts.values().next().value?.state.player ?? null;
    return ctx;
  }

  removePlayer(id) {
    const ctx = this.contexts.get(id);
    if (!ctx) return;
    const bot = this.replaceSoldier(ctx.state.player, ctx.botName, false);
    this.contexts.delete(id);
    this.bots.push(new BotAI(bot));
    this.respawnSoldier(bot);
    this.player = this.contexts.values().next().value?.state.player ?? null;
  }

  receiveInput(id, msg) {
    const ctx = this.contexts.get(id);
    if (!ctx || !Number.isSafeInteger(msg.seq) || msg.seq <= ctx.seq) return false;
    ctx.seq = msg.seq;
    ctx.lastInputAt = Date.now();
    if (Number.isSafeInteger(msg.viewTick) && msg.viewTick >= 0 && msg.viewTick <= ctx.lastSentTick) {
      ctx.pendingViewTick = Math.max(ctx.pendingViewTick ?? 0, ctx.viewTick ?? 0, msg.viewTick);
    }
    const input = ctx.state.input;
    if (this.paused || this.matchEnded ||
        (msg.generation !== undefined && msg.generation !== ctx.state.player.spawnGeneration)) {
      input.reset(); ctx.processedSeq = ctx.seq; return true;
    }
    input.setFrame({
      keys: keyList(msg.keys, INPUT_KEYS), buttons: keyList(msg.buttons, INPUT_BUTTONS),
      dx: clamp(msg.dx, -240, 240), dy: clamp(msg.dy, -240, 240), wheel: clamp(msg.wheel, -4, 4),
    });
    // A key pressed and released between network sends must still be processed once.
    for (const k of keyList(msg.pressed, INPUT_KEYS)) input.justPressed.add(k);
    for (const k of keyList(msg.mousePressed, INPUT_BUTTONS)) input.mouseJustPressed.add(k);
    input.mouseDeltaX = clamp(input.mouseDeltaX, -240, 240);
    input.mouseDeltaY = clamp(input.mouseDeltaY, -240, 240);
    input.wheelDelta = clamp(input.wheelDelta, -4, 4);
    return true;
  }

  configureControls(ctx, settings) {
    if (!settings || typeof settings !== 'object') return;
    const s = ctx.state.settings, rig = ctx.state.cameraRig;
    s.lookSensitivity = rig.lookSensMult = clamp(settings.lookSensitivity, 0.25, 3, 1);
    s.adsSensitivity = rig.adsSensMult = clamp(settings.adsSensitivity, 0.25, 3, 1);
    s.fov = rig.baseFov = clamp(settings.fov, 50, 110, 70);
    s.invertY = rig.invertY = settings.invertY === true;
    s.invertHeliY = settings.invertHeliY === true;
  }

  playerAction(id, msg) {
    const ctx = this.contexts.get(id);
    if (!ctx) return false;
    if (msg.action === 'controls') { this.configureControls(ctx, msg.settings); return true; }
    if (this.paused || this.matchEnded) return false;
    return this.withPlayer(ctx, () => {
      if (msg.action === 'deploy') { this.deployPlayer(); return true; }
      if (msg.action === 'selectDeployment' && typeof msg.site === 'string') {
        this.selectDeploymentSite(msg.site); return true;
      }
      if (msg.action === 'shop' && typeof msg.open === 'boolean') { this.toggleShop(msg.open); return true; }
      if (msg.action === 'buyWeapon' && this.shopOpen && this.canUseShop(this.player) && Object.hasOwn(WEAPONS, msg.id)) return this.player.buyWeapon(msg.id);
      if (msg.action === 'buyConsumable' && this.shopOpen && this.canUseShop(this.player) && SHOP_CONSUMABLES.some(i => i.id === msg.id)) {
        return this.player.buyConsumable(msg.id, this.terrain.atmosphere.isNight);
      }
      if (msg.action === 'loadout' && Array.isArray(msg.ids) && msg.ids.length <= 2 && msg.ids.every(i => Object.hasOwn(HELI_STORES, i))) { this.applyHangarLoadout(msg.ids); return true; }
      if (msg.action === 'closeLoadout') { this.closeHangarLoadout(); return true; }
      return false;
    });
  }

  setGlobalPause(paused) {
    this.paused = paused;
    for (const ctx of this.contexts.values()) {
      const i = ctx.state.input; i.setFrame(); i.endFrame();
    }
  }

  _updateControlledPlayers(dt) {
    for (const ctx of this.contexts.values()) {
      if (Date.now() - ctx.lastInputAt > 500) { ctx.state.input.setFrame(); ctx.state.input.endFrame(); }
      ctx.viewTick = ctx.pendingViewTick;
      this.withPlayer(ctx, () => {
        // Pointer lock is local UI state. Server receives explicit neutral input
        // for menus and maps. Shop/loadout/deployment are validated independently.
        if (!this.deployment && !this.shopOpen && !this.loadoutHelicopter) this.input.requestPointerLock();
        super._updateControlledPlayers(dt);
      });
      ctx.processedSeq = ctx.seq;
    }
    return true;
  }
  _updateControlledCameras(dt) {
    for (const ctx of this.contexts.values()) this.withPlayer(ctx, () => super._updateControlledCameras(dt));
  }
  _updateDeployments(dt) {
    for (const ctx of this.contexts.values()) this.withPlayer(ctx, () => super._updateDeployments(dt));
  }
  _finishInputFrames() {
    for (const ctx of this.contexts.values()) ctx.state.input.endFrame();
    super._finishInputFrames();
  }
  endMatch(winner) {
    this.matchEnded = true; this.winnerTeam = winner;
    for (const ctx of this.contexts.values()) this.withPlayer(ctx, () => {
      this.deployment = null; this.shopOpen = false; this.loadoutHelicopter = null;
    });
  }
  step(dt) {
    if (!this.paused && !this.matchEnded) this.recordHistory();
    return super.step(dt);
  }
  recordHistory() {
    const poses = new Map(this.soldiers.filter(s => s.alive && !s.vehicle).map(s => [s.id, {
      soldier: s, generation: s.spawnGeneration, position: s.position.clone(), height: s.getCurrentHeight(),
    }]));
    this.history.push({ tick: this.tick, poses });
    while (this.history.length > 8) this.history.shift();
  }
  rewindInfantry(owner, target) {
    if (!owner?.isPlayer || owner.vehicle || target.vehicle) return null;
    const ctx = this.contextFor(owner);
    if (!ctx || ctx.viewTick === null) return null;
    // Limit rewind to six 30 Hz ticks (200 ms). Never resurrect an old life
    // or apply old poses to someone who has since entered a vehicle.
    const wanted = Math.max(this.tick - 6, Math.min(this.tick, ctx.viewTick));
    const frame = this.history.findLast(f => f.tick <= wanted && f.tick >= this.tick - 6);
    const pose = frame?.poses.get(target.id);
    return pose?.soldier === target && pose.generation === target.spawnGeneration ? pose : null;
  }

  replicaId(obj) {
    if (!this.replicaIds.has(obj)) this.replicaIds.set(obj, this.nextReplicaId++);
    return this.replicaIds.get(obj);
  }
}
