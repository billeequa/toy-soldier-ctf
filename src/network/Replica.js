import * as THREE from '#three';
import { pickupModel } from '../entities/Loot.js';
import { disposeModel } from '../world/disposeModel.js';
import { Soldier } from '../entities/Soldier.js';
import { JeepVehicle, HelicopterVehicle } from '../entities/Vehicles.js';
import { TankVehicle } from '../entities/Tank.js';
import { AATruckVehicle, GunboatVehicle } from '../entities/SupportVehicles.js';
import { OBJECTIVE_COLORS } from '../modes/Conquest.js';
import { SimulationInput } from '../core/SimulationInput.js';
import { createSilentPresentation } from '../core/SimulationPresentation.js';
import { infantryMoveInput } from '../core/InfantryInput.js';
import { SIM_HZ } from './Protocol.js';
import { bayonetAim, bayonetPose } from '../registries/bayonet.js';
import { shotRecoil } from '../registries/weapons.js';

const VEHICLES = { jeep: JeepVehicle, helicopter: HelicopterVehicle, tank: TankVehicle, aa_truck: AATruckVehicle, gunboat: GunboatVehicle };
const V_FIELDS = 'alive falling yaw pitch roll hp maxHp armor maxArmor speed smoothSteer turretYaw turretPitch gunPitch sightRange sightLimited machineGunYaw machineGunPitch recoil altitudeAGL visualPitch visualRoll flightState gunnerModePref rotorSpeed minigunAmmo rearmTime flareCooldown flaresActiveTimer incomingMissile isBeingLocked samLockProgress samLockRemaining stalled drownTime cannonCooldown cannonAmmo machineGunAmmo machineGunCooldown lockTimer lockRequired samAmmo samReloadTimer losBlocked aaCooldown'.split(' ');
const S_FIELDS = 'name yaw pitch visualYaw alive hp maxHp shield maxShield kills deaths points equippedGearId moveRatio smoothMove onGround crouchBlend crawlBlend isCrouching isSprinting isSwimming parachuting canOpenChute eliminated reloadTimer reloadDuration respawnTimer sprintToggled crouchToggled sprintStamina sprintCooldown sprintRegenDelay slideGrace jumpBuffer groundGrace slideTimer rifleBloom machineGunDeploy shotSerial hasThermalGoggles thermalActive spawnGeneration seatIndex'.split(' ');
const copyFields = (dest, src, keys) => { for (const k of keys) if (src[k] !== undefined) dest[k] = src[k]; };
const matrix = values => new THREE.Vector3().fromArray(values);
const quat = values => new THREE.Quaternion().fromArray(values).normalize();
const damp = (dt, speed = 22) => 1 - Math.exp(-dt * speed);

export class Replica {
  constructor(engine) {
    this.e = engine;
    this.epoch = null;
    this.explosives = new Map();
    this.loot = new Map();
    this.napalm = new Map();
    this.droneMap = new Map();
    this.targets = new Map();
    this.lastVisualEvent = 0;
    this.predictionInput = new SimulationInput();
    this.silent = createSilentPresentation();
    this.cameraTarget = null;
    this.predictedShots = new Map();
    this.nextLocalShot = 0;
    this.localFireBuffer = 0;
  }
  clear() {
    for (const collection of [this.explosives, this.loot, this.napalm]) {
      for (const entry of collection.values()) {
        entry.mesh.removeFromParent();
        if (entry.owned) disposeModel(entry.mesh);
      }
      collection.clear();
    }
    this.droneMap.clear();
    this.targets.clear();
    this.cameraTarget = null;
    this.lastVisualEvent = 0;
    this.predictedShots.clear();
    this.nextLocalShot = 0;
    this.localFireBuffer = 0;
  }

  update(packet, pending, unsentLook = { dx: 0, dy: 0 }) {
    const e = this.e, { world, self, epoch, options } = packet;
    const first = epoch !== this.epoch;
    if (first) {
      this.clear(); this.epoch = epoch; e.startReplica(options);
    }
    if (world.craters) e.terrain.craters.sync(world.craterRevision, world.craters);
    if (world.seaIce) e.terrain.seaIce?.sync(world.seaIce.revision, world.seaIce.broken);
    const soldierMap = new Map(e.soldiers.map(s => [s.id, s]));
    for (const data of world.soldiers) {
      let s = soldierMap.get(data.id);
      if (!s) {
        s = new Soldier({ id: data.id, name: data.name, rank: data.rank, team: data.team, modelId: data.model, scene: e.scene });
        e.soldiers.push(s); soldierMap.set(s.id, s);
      }
      if (data.rank && data.rank !== s.rank) s.setRank(data.rank);
      const local = data.id === self.id;
      const changed = s.isPlayer !== local;
      s.isPlayer = local; s.isHuman = data.human;
      if (changed || s.modelDef.id !== data.model) {
        // Rebuild the overhead bar only when the local slot changes.
        s.hpBarGroup = null; s.hpBarFill = null; s.shieldBarFill = null; s.teamPip = null; s.hpBarBack = null;
        s.setModel(data.model);
      }
      const previousGeneration = s.spawnGeneration;
      const killed = !first && data.deaths > s.deaths;
      copyFields(s, data, S_FIELDS);
      s.setLauncherRaised(Boolean(data.manpadsRaised));
      if (s.activeWeaponId !== data.activeWeaponId) {
        s.unlockedWeapons.add(data.activeWeaponId);
        s.selectWeapon(data.activeWeaponId);
        s.equippedGearId = data.equippedGearId ?? null;
      }
      s.machineGunDeploy = data.machineGunDeploy ?? 0;
      [s.bayonetCooldown, s.bayonetAnim, s.bayonetTurn, s.bayonetHit] = data.bayonet ?? [0, 0, 0, false];
      if (s.weaponBipod) s.weaponBipod.rotation.x = s.machineGunDeploy >= .4 ? 0 : -Math.PI / 2;
      s.position.fromArray(data.position); s.velocity.fromArray(data.velocity);
      if (killed) e.effects.spawnBody(s.position, s.visualYaw, s.team, e.terrain);
      s.vehicle = null; s.carryingFlag = null;
      if (first || previousGeneration !== s.spawnGeneration || s.rig.root.position.distanceTo(s.position) > 14) {
        s.rig.gait = null;
        s.animPhase = data.animPhase ?? 0;
        s.rig.root.position.copy(s.position);
      }
      if (local) e.player = s;
    }
    const vehicleMap = new Map(e.vehicles.map(v => [v.id, v]));
    for (const data of world.vehicles) {
      let v = vehicleMap.get(data.id);
      if (!v) {
        const Vehicle = VEHICLES[data.type];
        if (!Vehicle) continue;
        v = new Vehicle({ id: data.id, team: data.team, scene: e.scene, spawnPos: matrix(data.spawnPos), spawnYaw: data.spawnYaw, aaKind: data.aaKind });
        v.fleetClass = data.fleetClass;
        e.vehicles.push(v); vehicleMap.set(v.id, v);
      }
      copyFields(v, data, V_FIELDS);
      v.position.fromArray(data.position); v.velocity.fromArray(data.velocity);
      if (first || v.mesh.position.distanceTo(v.position) > 14) v.mesh.position.copy(v.position);
      this.targets.set(v.id, quat(data.rotation));
      v.occupants = data.occupants.map(id => soldierMap.get(id) ?? null);
      v.occupants.forEach((s, seat) => { if (s) { s.vehicle = v; s.seatIndex = seat; } });
      v.syncTeamVisuals();
      v.mesh.visible = (v.alive || v.falling) && !(v.occupants[0] === e.player && v.type === 'helicopter' && v.isScopedGunnerActive());
      if (v.type === 'tank') v._syncMesh();
      if (v.aftTurret && data.aftYaw !== undefined) v.aftTurret.rotation.y = data.aftYaw;
      if (v.orbitMarker) {
        v.orbitMarker.visible = Boolean(data.orbitMarker && v.occupants[0] === e.player);
        if (data.orbitMarker) v.orbitMarker.position.fromArray(data.orbitMarker);
      }
      if (v.stores && data.stores) {
        const stores = data.stores;
        if (v.stores.loadout.join(',') !== stores.loadout.join(',')) v.stores.configure(stores.loadout);
        Object.assign(v.stores, { ammo: stores.ammo, activeSlot: stores.activeSlot, cooldown: stores.cooldown ?? 0, markerCandidate: stores.markerCandidate });
        v.stores.mounts.forEach((m, i) => { m.visible = stores.ammo[stores.loadout[i]] > 0; });
        v.stores.marker.visible = Boolean(stores.marker && v.occupants[0] === e.player);
        if (stores.marker) v.stores.marker.position.fromArray(stores.marker);
      }
    }

    for (const data of world.vehicles) {
      if (data.type === 'aa_truck') vehicleMap.get(data.id).lockTarget = vehicleMap.get(data.lockTarget) ?? null;
    }

    // Mode and collision state, replicated without calling gameplay rule methods.
    Object.assign(e.mode.scores, world.mode.scores);
    e.mode.winner = world.mode.winner;
    for (const [team, data] of Object.entries(world.mode.flags ?? {})) {
      const f = e.mode.flags[team];
      f.position.fromArray(data.position); f.state = data.state; f.dropTimer = data.dropTimer;
      f.carrier = soldierMap.get(data.carrier) ?? null;
      if (f.carrier) {
        f.carrier.carryingFlag = f;
        const mount = f.carrier.vehicle?.flagMount ?? f.carrier.rig.flagMount;
        if (f.mesh.parent !== mount) mount.add(f.mesh);
        f.mesh.position.set(0,0,0); f.mesh.scale.setScalar(0.65);
      } else {
        if (f.mesh.parent !== e.scene) e.scene.add(f.mesh);
        f.mesh.position.copy(f.position); f.mesh.scale.setScalar(1);
      }
    }
    for (const p of world.mode.points ?? []) {
      const point = e.mode.points.find(o => o.id === p.id);
      Object.assign(point, p);
      const color = OBJECTIVE_COLORS[point.contested || point.underAttack ? 'contested' : point.owner || 'neutral'];
      point.material?.color.set(color);
      point.ring?.material.color.set(color);
    }
    for (const change of world.obstacles) {
      const ob = e.terrain.obstacles[change.id];
      if (ob?.alive && ob.hp > change.hp) e.terrain.damageObstacle(ob, change.alive ? ob.hp - change.hp : ob.hp + 1, null, null);
    }

    this.syncDrones(world.drones, soldierMap);
    for (const data of world.vehicles) {
      const stores = vehicleMap.get(data.id)?.stores;
      if (!stores || !data.stores) continue;
      stores.aamAmmo = data.stores.aamAmmo ?? stores.aamMax;
      stores.aamCooldown = data.stores.aamCooldown ?? 0;
      const lock = data.stores.airLock;
      stores.airLock = lock ? vehicleMap.get(lock.vehicle) ?? this.droneMap.get(lock.drone) ?? null : null;
      stores._syncWingtipAAMs();
    }
    e.artillery.apply(world.artillery, soldierMap);
    Object.assign(e.drones.deltaCooldown, world.deltaCooldown);
    this.syncTransient(world, vehicleMap);
    e.tick = world.tick; e.elapsed = world.elapsed;
    const wasEnded = e.matchEnded;
    e.matchEnded = world.ended; e.winnerTeam = world.winner;
    const p = e.player;
    const { unlocked, ...inventory } = self.inventory;
    Object.assign(p, inventory);
    p.unlockedWeapons = new Set(unlocked);
    e.muzzleBlocked = self.muzzleBlocked;
    e.squad = { members: self.squad.members.map(id => ({ soldier: soldierMap.get(id) })), label: self.squad.label, order: self.squad.order };
    this.cameraTarget = self.camera;
    Object.assign(e.cameraRig, { yaw: self.camera.yaw, pitch: self.camera.pitch, adsAmount: self.camera.adsAmount, isSniperScoped: self.camera.isSniperScoped, recoilPitch: self.camera.recoilPitch, recoilYaw: self.camera.recoilYaw ?? 0 });
    // Reconcile local on-foot motion against authoritative state, replaying only
    // unacknowledged control frames. Never predict damage, inventory or scores.
    const canPredict = p.alive && !p.vehicle && !p.activeDrone && !self.deployment && !self.shopOpen && !self.loadout && !world.paused && !world.ended;
    this.predictable = canPredict;
    if (canPredict) {
      this.predicting = true;
      for (const input of pending) this.predict(input, true);
      e.cameraRig.applyLook(unsentLook.dx, unsentLook.dy);
    } else {
      this.predicting = false;
      if (first || !this.cameraInitialized || e.camera.position.distanceTo(matrix(self.camera.position)) > 20) {
        e.camera.position.fromArray(self.camera.position); e.camera.quaternion.copy(quat(self.camera.rotation));
        e.camera.fov = self.camera.fov; e.camera.updateProjectionMatrix();
      }
    }
    this.cameraInitialized = true;
    for (const event of packet.events) this.playEvent(event);
    const now = performance.now();
    for (const [key, shot] of this.predictedShots) {
      if (shot.generation !== p.spawnGeneration || shot.serial <= p.shotSerial || now - shot.time > 600 || !canPredict) {
        this.predictedShots.delete(key);
      } else {
        // Preserve unacknowledged kick while the authoritative snapshot catches up.
        const age = (now - shot.time) / 1000;
        e.cameraRig.addGunRecoil(shot.pitch * Math.exp(-8 * age), shot.yaw * Math.exp(-9 * age));
      }
    }
    e.updateReplicaUI(self);
    if (world.ended && !wasEnded) {
      const playerTeam = e.player?.team ?? 'blue';
      e.music.setState(world.winner === playerTeam ? 'victory' : 'defeat');
      e.callbacks.onMatchEnd?.(world.winner, e);
    }
    return first;
  }

  predict(frame, replay = false) {
    const e = this.e, p = e.player;
    if (!this.predictable || !p?.alive || p.vehicle || p.activeDrone || e.paused || e.matchEnded) return;
    const rig = e.cameraRig, input = this.predictionInput;
    input.setFrame({ keys: frame.keys, buttons: frame.buttons });
    input.justPressed = new Set(frame.pressed);
    if (replay) rig.applyLook(frame.dx, frame.dy);
    p.yaw = rig.yaw; p.pitch = rig.pitch;
    // Use the original movement integrator. Restore combat data after stepping
    // because the server exclusively determines weapon and cooldown state.
    const ammo = { ...p.ammo }, reserve = { ...p.reserveAmmo };
    const combat = { reloadTimer: p.reloadTimer, fireCooldown: p.fireCooldown, fireBuffer: p.fireBuffer, grenadeCooldown: p.grenadeCooldown, manpadsCooldown: p.manpadsCooldown };
    p.update(1 / SIM_HZ, infantryMoveInput(rig, input, p.parachuting, p.manpadsRaised || input.isMouseDown(2)), e.terrain,
      { ...this.silent, predictMovementOnly: true, cameraRig: rig, camera: e.camera });
    if (input.wasPressed('KeyV') && !p.equippedGearId) p.bayonetAttack({ sound: this.silent.sound }, bayonetAim(p, e.soldiers, e.camera.position, rig.getForwardVector()));
    Object.assign(p, combat); p.ammo = ammo; p.reserveAmmo = reserve;
    input.endFrame();
  }

  syncDrones(list, soldiers) {
    const e = this.e;
    const ids = new Set(list.map(d => d.id));
    for (const [id, dr] of this.droneMap) if (!ids.has(id)) {
      e.drones.removeModel(dr);
      this.droneMap.delete(id);
      if (dr.operator.activeDrone === dr) dr.operator.activeDrone = null;
      e.drones.drones = e.drones.drones.filter(d => d !== dr);
    }
    for (const data of list) {
      const operator = soldiers.get(data.operator);
      if (!operator) continue;
      let dr = this.droneMap.get(data.id);
      if (!dr) {
        if (data.kind === 'delta_kamikaze') {
          e.drones.deltaCooldown[operator.team] = 0;
          dr = e.drones.launchDeltaKamikaze(operator, e.terrain.airfields[operator.team]);
        } else dr = e.drones.launchDrone(operator, data.yaw, data.pitch, false, data.kind);
        if (!dr) continue;
        this.droneMap.set(data.id, dr);
      }
      copyFields(dr, data, 'yaw pitch roll hp maxHp battery maxBattery boostRemaining boostUsed throwTime throwDuration preLaunchTime launchTime launchDuration underRoof altitudeAGL alive overhead gimbal autoAim'.split(' '));
      dr.position.fromArray(data.position); dr.velocity.fromArray(data.velocity);
      dr.mesh.visible = dr.throwTime > 0 || operator !== e.player || dr.kind === 'delta_kamikaze';
      dr.targetRotation = quat(data.rotation);
      if (dr.mesh.position.distanceToSquared(dr.position) > 144) {
        dr.mesh.position.copy(dr.position);
        dr.mesh.quaternion.copy(dr.targetRotation);
      }
    }
  }

  syncTransient(world, vehicles) {
    const e = this.e;
    const sync = (entries, map, create, update) => {
      const ids = new Set(entries.map(d => d.id));
      for (const [id, obj] of map) if (!ids.has(id)) {
        obj.mesh.removeFromParent();
        if (obj.owned) disposeModel(obj.mesh);
        map.delete(id);
      }
      for (const data of entries) {
        let obj = map.get(data.id);
        if (!obj) { obj = create(data); map.set(data.id, obj); }
        obj.mesh.position.fromArray(data.position); update?.(obj, data);
      }
    };
    sync(world.explosives, this.explosives, data => {
      // Reuse the existing projectile visuals without ticking their physics.
      e.projectiles.spawnExplosive({ origin: matrix(data.position), velocity: new THREE.Vector3(0,0,1), shape: data.shape, radius: data.scale });
      const projectile = e.projectiles.explosives.pop();
      return projectile;
    }, (obj, data) => {
      obj.mesh.quaternion.copy(quat(data.rotation));
      obj.pos.copy(obj.mesh.position);
      obj.homingTarget = vehicles.get(data.homingVehicle) ?? null;
    });
    sync(world.napalm, this.napalm, data => {
      const mesh = new THREE.Mesh(e.projectiles._napalmGeo, e.projectiles._napalmMat);
      mesh.scale.setScalar(data.radius);
      e.scene.add(mesh); return { mesh };
    });
    sync(world.loot, this.loot, data => {
      const mesh = pickupModel(data);
      e.scene.add(mesh); return { mesh, owned: true, fixed: data.fixed };
    });
  }

  playEvent(event) {
    if (event.id <= this.lastVisualEvent) return;
    this.lastVisualEvent = event.id;
    const e = this.e;
    if (event.group === 'combat' && event.method === 'shot') {
      const [weapon, origin, dir, , , serial, generation] = event.args;
      const key = generation + ':' + serial;
      const predicted = this.predictedShots.get(key);
      if (predicted?.weapon !== weapon) {
        e.sound.playShot(weapon, 0.36);
        e.effects.spawnMuzzleFlash(matrix(origin.v), matrix(dir.v));
      }
      this.predictedShots.delete(key);
      return;
    }
    const allowed = {
      effects: ['spawnTracer','spawnExplosion','spawnMuzzleFlash','spawnImpact','spawnSurfaceEffect'],
      sound: ['playWorldShot','playWorldExplosion','playWorldImpact','playWorldBreak','playWorldPainGrunt','playShot','playChime','playHit','playReload','playVehicleToggle','playShieldHit','playGrenadeThrow','playLootPickup','playMetalClank','playBayonetThrust','playBayonetHit'],
      hud: ['addKillFeed','showBanner','showHitmarker','flashDamage','spawnDamageNumber','showDamageDirection'],
    };
    if (!allowed[event.group]?.includes(event.method)) return;
    e[event.group][event.method](...event.args.map(a => a?.v ? matrix(a.v) : a));
  }

  predictShotFeedback(active, dt) {
    const e = this.e, p = e.player, input = e.input;
    const now = performance.now();
    if (p?.activeDrone) p.droneTrigger.flying();
    const blocked = Boolean(p && !p.activeDrone && p.droneTrigger.blocks(dt, input));
    if (blocked || !active || !this.predictable || !p?.alive || p.vehicle || p.manpadsRaised ||
        input.isDown('KeyY') || p.activeDrone || e.shopOpen || e.loadoutHelicopter || !input.isPointerLocked) {
      this.localFireBuffer = 0;
      return;
    }
    if (input.wasMousePressed(0)) this.localFireBuffer = now + 120;
    if (!input.isMouseDown(0) && now > this.localFireBuffer) return;
    if (now < this.nextLocalShot || p.reloadTimer > 0 || e.muzzleBlocked) return;
    const weapon = p.getActiveWeapon();
    if (weapon.id === 'heavy_mg' && p.machineGunDeploy < .4) return;
    const pending = [...this.predictedShots.values()].filter(s => s.generation === p.spawnGeneration && s.serial > p.shotSerial);
    if (p.ammo[weapon.id] <= pending.filter(s => s.weapon === weapon.id).length) return;
    // Local sound, flash and view recoil are cosmetic only. All collision,
    // hit markers, ammo and health remain driven by the host.
    const serial = Math.max(p.shotSerial, ...pending.map(s => s.serial)) + 1;
    const generation = p.spawnGeneration;
    const [pitch, yaw] = shotRecoil(weapon.id, serial, input.isMouseDown(2));
    const muzzle = p.getMuzzleWorldPosition();
    const eye = p.getEyeWorldPosition(), toMuzzle = muzzle.clone().sub(eye);
    const length = toMuzzle.length();
    if (length > 0 && e.terrain.traceCover(eye, toMuzzle.divideScalar(length), length)) return;
    const forward = e.camera.getWorldDirection(new THREE.Vector3());
    e.sound.playShot(weapon.id, 0.36);
    e.effects.spawnMuzzleFlash(muzzle, forward);
    e.cameraRig.addGunRecoil(pitch, yaw);
    this.predictedShots.set(generation + ':' + serial, { weapon: weapon.id, serial, generation, time: now, pitch, yaw });
    this.localFireBuffer = 0;
    this.nextLocalShot = Math.max(now - 35, this.nextLocalShot) + 1000 / weapon.fireRate;
  }

  frame(dt, active = true) {
    const e = this.e, p = e.player;
    if (!p || !this.cameraTarget) return;
    const interpolate = damp(dt);
    for (const s of e.soldiers) {
      const local = s === p;
      const visible = s.alive && !(s.vehicle?.type === 'tank' && s.seatIndex === 0) && !(local && (s.vehicle?.type === 'helicopter' || e.cameraRig.isSniperScoped));
      s.rig.root.visible = visible;
      if (local && this.predictable) s.rig.root.position.copy(s.position);
      else s.rig.root.position.lerp(s.position, interpolate);
      const bayonet = bayonetPose(s.bayonetAnim);
      const a = s.rig.root.rotation.y, facing = s.visualYaw + (bayonet?.guard ?? 0) * s.bayonetTurn;
      s.rig.root.rotation.y += Math.atan2(Math.sin(facing - a), Math.cos(facing - a)) * interpolate;
      if (visible) {
        const sin = Math.sin(s.rig.root.rotation.y), cos = Math.cos(s.rig.root.rotation.y);
        const bedGunner = s.seatIndex === 1 && (s.vehicle?.type === 'jeep' || s.vehicle?.type === 'aa_truck');
        s.syncGrenadeModel();
        s.weaponMesh.visible = !bedGunner && s.vehicle?.type !== 'helicopter' &&
          (!s.equippedGearId || s.manpadsRaised || Boolean(s.vehicle));
        const state = {
          ground: s.onGround && !s.vehicle && (local || e.camera.position.distanceToSquared(s.position) < 28 ** 2)
            ? { terrain: e.terrain, position: s.rig.root.position, sin, cos } : null,
          firing: local && e.input.isMouseDown(0),
          sprinting: s.isSprinting, sliding: s.slideTimer > 0, aiming: s.manpadsRaised || (local && e.input.isMouseDown(2)),
          localForward: (sin * s.velocity.x + cos * s.velocity.z) / 7.45,
          localRight: (sin * s.velocity.z - cos * s.velocity.x) / 7.45, moveRatio: s.moveRatio, smoothMove: s.smoothMove, onGround: s.onGround || bedGunner, inVehicle: Boolean(s.vehicle) && !bedGunner,
          animPhase: s.animPhase, velY: s.velocity.y, crouchBlend: s.crouchBlend, crawlBlend: s.crawlBlend, reloadProgress: s.getReloadProgress(), pitch: s.pitch, parachuting: s.parachuting,
          rifle: s.activeWeaponId === 'rifle' && !s.manpadsRaised, bayonet };
        s.modelDef.motionProfile.animate(s.rig, state, dt); s.animPhase = state.animPhase; s.smoothMove = state.smoothMove;
        if (!local && s.rig.head) s.rig.head.visible = true;
      }
      s._updateOverheadBar(e.camera, e.player);
    }
    for (const v of e.vehicles) {
      if (v.type === 'tank' && v.alive) {
        const dx = v.position.x - v.mesh.position.x, dz = v.position.z - v.mesh.position.z;
        const distance = (Math.sin(v.yaw) * dx + Math.cos(v.yaw) * dz) * interpolate;
        const turn = v.yaw - v.mesh.rotation.y;
        if (Math.abs(distance) > 0.0001 || Math.abs(Math.sin(turn)) > 0.0001) {
          v._updateTracks(distance, Math.sin(turn) * 1.8 * interpolate);
        }
      }
      v.mesh.position.lerp(v.position, interpolate);
      const target = this.targets.get(v.id);
      if (target) v.mesh.quaternion.slerp(target, interpolate);
      v.syncMount?.();
      if (v.mainRotor) v.mainRotor.rotation.y += (v.rotorSpeed ?? 1.5) * dt;
      if (v.tailRotor) v.tailRotor.rotation.x += (v.rotorSpeed ?? 1.5) * dt * 1.8;
      for (const wheel of v.wheels ?? []) wheel.rotation.x += (v.speed ?? 0) * dt * 1.45;
      for (const pivot of v.frontWheelPivots ?? []) pivot.rotation.y = v.smoothSteer * 0.42;
    }
    for (const station of e.artillery.stations) {
      for (const shot of station.shots) shot.eta -= dt;
      station.cooldown = Math.max(0, station.cooldown - dt);
      e.artillery.animate(station, dt);
    }
    for (const dr of this.droneMap.values()) {
      dr.mesh.position.lerp(dr.position, interpolate);
      dr.mesh.quaternion.slerp(dr.targetRotation, interpolate);
      for (const rotor of dr.rotors) rotor.rotation.y += dt * 48;
      if (dr.propeller) dr.propeller.rotation.z += dt * 65;
    }
    for (const obj of this.loot.values()) if (!obj.fixed) obj.mesh.rotation.y += dt * 1.4;
    if ((this.predictable || p.activeDrone?.alive) && p.alive && !e.paused) {
      // Look responds on the very next render frame, independently of packet RTT.
      e.cameraRig.update(dt, p, e.terrain, p.manpadsRaised || (!p.equippedGearId && e.input.isMouseDown(2)));
    } else {
      const camera = this.cameraTarget;
      e.camera.position.lerp(matrix(camera.position), interpolate);
      e.camera.quaternion.slerp(quat(camera.rotation), interpolate);
      e.camera.fov += (camera.fov - e.camera.fov) * interpolate;
      e.camera.updateProjectionMatrix();
    }
    this.predictShotFeedback(active, dt);
    e._presentEffects(dt);
    e.hud.update(dt, e);
    if (e.deployment && !e.paused) e.deploymentUI.update(e.mode.getDeploymentState(p.team));
  }
}
