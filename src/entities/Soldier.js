import { grenadeModel } from './GrenadeModel.js';
import * as THREE from '#three';
import { DroneTrigger } from '../core/DroneTrigger.js';
import { disposeModel } from '../world/disposeModel.js';
import { BAYONET, bayonetPose, bayonetReach, bayonetStepTime } from '../registries/bayonet.js';
import { getCharacterModel } from '../registries/characterModels.js';
import { WEAPONS, WEAPON_LIST, EQUIPMENT, SHOP_CONSUMABLES, MANPADS, buildWeaponMesh, getShotSpread, shotRecoil } from '../registries/weapons.js';

export const TEAM_COLORS = {
  blue: { primary: 0x5289bc, dark: 0x435467, accent: 0x38bdf8 },
  red: { primary: 0xad4637, dark: 0x5c4039, accent: 0xf97316 },
};


function dampAngle(current, target, lambda, dt) {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

const RECOVERY_DELAY = 6;
const RECOVERY_RATE = 11;
const FAR_POSE_RANGE = 35;
const FAR_POSE_STEP = .02;

export class Soldier {
  constructor({ id, slot = id, name, team, isPlayer = false, modelId = 'soldier', rank = null, scene }) {
    this.id = id;
    // Place in the team, from 1. Bot roles follow it, so both teams get the same mix.
    this.slot = slot;
    this.name = name;
    this.team = team;
    this.isPlayer = isPlayer;
    this.rank = rank ?? (isPlayer ? 'major' : Soldier.inferRankFromName(name));
    this.scene = scene;

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = team === 'blue' ? 0 : Math.PI;
    this.visualYaw = this.yaw;
    this.pitch = 0;

    this.onGround = true;
    this.crouchBlend = 0;
    this.crawlBlend = 0;
    this.isCrouching = false;
    this.slideGrace = 0;
    this.slideTimer = 0;
    this.rifleBloom = 0;
    this.hasThermalGoggles = false;
    this.thermalActive = false;
    this.parachuting = false;
    // Sprint stamina and exhaustion cooldown
    this.sprintToggled = false;
    this.sprintStamina = 1.0; // 0..1
    this.sprintCooldown = 0; // seconds locked out after exhausting sprint
    this.sprintRegenDelay = 0;
    this.isSprinting = false;
    this.isSwimming = false;
    this._swimSplashTimer = 0;
    this.alive = true;
    this.respawnTimer = 0;
    this.spawnGeneration = 0;

    this.kills = 0;
    this.deaths = 0;
    this.points = 1000;
    this.score = 0;
    this.damageDealt = 0;
    this.vehiclesDestroyed = 0;
    this.tanksDestroyed = 0;
    this.helisDestroyed = 0;
    this.dronesDestroyed = 0;
    this.bayonetKills = 0;
    this.headshotKills = 0;
    this.artilleryKills = 0;
    this.airKills = 0;
    this.sniperKills = 0;
    this.objectivesCaptured = 0;
    this.currentStreak = 0;
    this.bestStreak = 0;

    this.unlockedWeapons = new Set(['rifle', 'pistol']);
    this.activeWeaponId = 'rifle';
    this.ammo = {};
    this.reserveAmmo = {};
    this._refillWeapons();
    this.grenades = 2;
    this.equippedGearId = null;
    this.stickyGrenades = isPlayer ? 1 : 0;
    this.fpvDrones = 0;
    this.hexDrones = 0;
    this.manpadsAmmo = 0;
    this.manpadsCooldown = 0;
    this.manpadsRaised = false;
    this.manpadsLock = 0;
    this.manpadsTarget = null;
    this.manpadsPair = 0;
    this.activeDrone = null;
    this.droneTrigger = new DroneTrigger();
    this.fireCooldown = 0;
    this.fireBuffer = 0;
    this.shotSerial = 0;
    this.reloadTimer = 0;
    this.reloadDuration = 1.4;
    this.grenadeCooldown = 0;
    this.bayonetCooldown = 0;
    this.bayonetAnim = 0;
    this.bayonetTurn = 0;
    this.bayonetHit = false;

    this.vehicle = null;
    this.seatIndex = -1;
    this.carryingFlag = null;

    this.animPhase = Math.random() * Math.PI * 2;
    this.poseWait = 0;
    this.smoothMove = 0;
    this.moveRatio = 0;
    this.hitFlash = 0;

    this.modelDef = null;
    this.rig = null;
    this.weaponMesh = null;
    this.hpBarGroup = null;
    this.hpBarFill = null;
    this.shieldBarFill = null;

    this.baseHp = 100;
    this.maxHp = 100;
    this.hp = 100;
    this.maxShield = 100;
    this.shield = isPlayer || rank === 'major' ? 50 : 25;
    this.energized = false;

    this.setModel(modelId);
  }

  setModel(modelId) {
    const def = getCharacterModel(modelId);
    const prevHpRatio = this.maxHp > 0 ? this.hp / this.maxHp : 1;

    let carriedFlagMesh = null;
    if (this.carryingFlag && this.rig && this.carryingFlag.mesh.parent === this.rig.flagMount) {
      carriedFlagMesh = this.carryingFlag.mesh;
      this.rig.flagMount.remove(carriedFlagMesh);
    }

    if (this.rig) {
      this.dispose();
      this.weaponMesh = null;
    }

    this.modelDef = def;
    this.maxHp = Math.round(this.baseHp * def.maxHpMultiplier);
    this.hp = Math.max(1, Math.round(this.maxHp * prevHpRatio));

    this.rig = def.buildRig(TEAM_COLORS[this.team]);
    this._attachPackBadge();
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.visualYaw;
    this.scene.add(this.rig.root);

    if (!this.isPlayer) {
      this._attachOverheadBar();
    }

    this._equipWeaponMesh(this.activeWeaponId);

    if (carriedFlagMesh) {
      this.rig.flagMount.add(carriedFlagMesh);
    }
  }

  static inferRankFromName(name) {
    const text = String(name || '');
    if (/^Maj\.?\s/i.test(text)) return 'major';
    if (/^Capt\.?\s/i.test(text)) return 'captain';
    if (/^Pvt\.?\s/i.test(text)) return 'private';
    return 'corporal';
  }

  setRank(rank) {
    this.rank = rank;
    this._attachPackBadge();
    if (this.hpBarGroup) this._rebuildRankBadge();
  }

  _rebuildRankBadge() {
    if (this.rankBadge) {
      this.hpBarGroup.remove(this.rankBadge);
      disposeModel(this.rankBadge);
      this.rankBadge = null;
    }
    this.rankBadge = this._makeRankBadge();
    this.rankBadge.position.set(0, .16, .015);
    this.hpBarGroup.add(this.rankBadge);
  }

  _attachPackBadge() {
    if (this.modelDef.id !== 'soldier') return;
    if (this.rig.packBadge) disposeModel(this.rig.packBadge);
    const badge = this._makeRankBadge();
    badge.position.set(0, .334, -.338);
    badge.rotation.y = Math.PI;
    badge.scale.setScalar(this.rank === 'major' ? .39 : .55);
    this.rig.upperBody.add(badge);
    this.rig.packBadge = badge;
  }

  _makeRankBadge() {
    const badge = new THREE.Group();

    const bar = (w, h, color, x = 0, y = 0, rz = 0) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false })
      );
      m.position.set(x, y, 0);
      m.rotation.z = rz;
      return m;
    };
    if (this.rank === 'major') {
      // Gold oak-leaf / diamond star for Majors (players)
      badge.add(bar(0.16, 0.16, 0xfbbf24, 0, 0.02, Math.PI / 4));
      const center = bar(0.08, 0.08, 0xfef08a, 0, 0.02, 0);
      center.position.z = .002;
      badge.add(center);
    } else if (this.rank === 'captain') {
      // Classic double gold Captain bars (Lions!)
      badge.add(bar(0.055, 0.16, 0xfacc15, -0.055, 0.02, 0));
      badge.add(bar(0.055, 0.16, 0xfacc15, 0.055, 0.02, 0));
    } else if (this.rank === 'corporal') {
      // Two subtle chevrons for Corporals (Regulars)
      const col = this.team === 'blue' ? 0xcbd5e1 : 0xfca5a5;
      for (const y of [0, 0.055]) {
        badge.add(bar(0.09, 0.024, col, -0.036, y, 0.45));
        badge.add(bar(0.09, 0.024, col, 0.036, y, -0.45));
      }
    } else {
      // Single chevron for Privates (Rookies)
      const col = this.team === 'blue' ? 0x94a3b8 : 0xf87171;
      badge.add(bar(0.085, 0.022, col, -0.034, 0, 0.45));
      badge.add(bar(0.085, 0.022, col, 0.034, 0, -0.45));
    }
    return badge;
  }

  _attachOverheadBar() {
    const g = new THREE.Group();
    g.position.set(0, 2.16, 0);
    const flat = (width, height, color) => new THREE.Mesh(new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false }));
    const bg = flat(.86, .1, 0x10161d);
    const hpFill = flat(.82, .06, this.team === 'blue' ? 0x4d9bff : 0xff5a4f);
    hpFill.position.z = .01;
    const shFill = flat(.82, .025, 0xbfe9ff);
    shFill.position.set(0, .066, .01);
    // A small arrow is enough to tell friend from foe at a glance.
    this.teamPip = new THREE.Mesh(new THREE.CircleGeometry(.1, 3).rotateZ(-Math.PI / 2), hpFill.material);

    g.add(bg, hpFill, shFill, this.teamPip);
    this.hpBarBack = bg;
    this.rig.visual.add(g);
    this.hpBarGroup = g;
    this.hpBarFill = hpFill;
    this.shieldBarFill = shFill;
    this._rebuildRankBadge();
  }

  _equipWeaponMesh(weaponId) {
    if (!this.rig) return;
    if (this.weaponMesh) {
      disposeModel(this.weaponMesh);
    }
    this.weaponMesh = buildWeaponMesh(this.manpadsRaised ? 'manpads' : weaponId);
    this.weaponMesh.name = this.manpadsRaised ? 'manpads' : weaponId;
    this.rig.weaponMount.add(this.weaponMesh);
    this.weaponBipod = this.weaponMesh.getObjectByName('Bipod');
    this.machineGunDeploy = 0;
  }

  syncGrenadeModel() {
    const id = !this.vehicle && !this.activeDrone && !this.manpadsRaised ? this.equippedGearId : null;
    const rig = this.rig;
    if (rig.heldGrenade?.userData.gear !== id) {
      if (rig.heldGrenade) rig.heldGrenade.visible = false;
      if (id !== 'frag' && id !== 'sticky') return;
      rig.grenades ??= {};
      const model = rig.grenades[id] ??= grenadeModel(id === 'sticky');
      model.userData.gear = id;
      model.position.set(0, -.025, .06);
      model.scale.setScalar(id === 'sticky' ? .125 : .09);
      rig.weaponMount.add(model);
      rig.heldGrenade = model;
    }
    if (rig.heldGrenade) rig.heldGrenade.visible = true;
  }

  getActiveWeapon() {
    return WEAPONS[this.activeWeaponId] || WEAPONS.rifle;
  }

  selectWeapon(weaponId) {
    if (!this.unlockedWeapons.has(weaponId)) return false;
    this.equippedGearId = null;
    if (this.activeWeaponId === weaponId) return true;
    this.activeWeaponId = weaponId;
    this._switchSoundPending = this.isPlayer && this.alive;
    this.reloadTimer = 0;
    this._equipWeaponMesh(weaponId);
    return true;
  }

  selectWeaponBySlot(slot) {
    const w = WEAPON_LIST.find((x) => x.slot === slot);
    if (w && this.unlockedWeapons.has(w.id)) {
      return this.selectWeapon(w.id);
    }
    return false;
  }

  cycleWeapon(dir) {
    const owned = WEAPON_LIST.filter(w => this.unlockedWeapons.has(w.id));
    const equipment = EQUIPMENT.filter(item => this[item.count] > 0);
    const slots = [...owned, ...equipment];
    const current = this.equippedGearId || this.activeWeaponId;
    const index = slots.findIndex(item => item.id === current);
    const next = slots[(index + dir + slots.length) % slots.length];
    if (next.count) this.equippedGearId = next.id;
    else this.selectWeapon(next.id);
  }

  buyWeapon(weaponId) {
    const w = WEAPONS[weaponId];
    if (!w) return false;
    if (this.unlockedWeapons.has(weaponId)) {
      this.selectWeapon(weaponId);
      return true;
    }
    if (this.points < w.cost) return false;
    this.points -= w.cost;
    this.unlockedWeapons.add(weaponId);
    this.ammo[weaponId] = w.magSize;
    this.reserveAmmo[w.ammoType] = (this.reserveAmmo[w.ammoType] ?? 0) + 2 * w.magSize;
    this.selectWeapon(weaponId);
    return true;
  }

  buyConsumable(consumableId, atNight = false) {
    const item = SHOP_CONSUMABLES.find((c) => c.id === consumableId);
    if (!item || this.points < item.cost || (item.canBuy && !item.canBuy(this))) return false;
    if (item.nightOnly && !atNight) return false;
    if (item.id === 'medkit' && this.hp >= this.maxHp) return false;
    if (item.id === 'shield_potion' && this.shield >= this.maxShield) return false;
    if (item.id === 'grenade_pack' && this.grenades >= 9) return false;
    if (item.id === 'fpv_drone' && this.fpvDrones >= 2) return false;
    this.points -= item.cost;
    item.apply(this);
    return true;
  }

  startReload(engine = null) {
    const w = this.getActiveWeapon();
    if (this.reloadTimer > 0 || this.ammo[w.id] >= w.magSize) return;
    if (!(this.reserveAmmo[w.ammoType] > 0)) return;
    this.reloadDuration = w.reloadTime;
    this.reloadTimer = w.reloadTime;
    if (this.isPlayer && engine) engine.sound.playReload();
  }

  getReloadProgress() {
    if (this.reloadTimer <= 0 || this.reloadDuration <= 0) return 0;
    return Math.max(0, Math.min(1, 1 - this.reloadTimer / this.reloadDuration));
  }

  getCurrentHeight() {
    return this.modelDef.height * (1 - this.crouchBlend * .28 - this.crawlBlend * .35);
  }

  getEyeWorldPosition(out = new THREE.Vector3()) {
    out.copy(this.position);
    const crouchDrop = (this.crouchBlend * .46 + this.crawlBlend * .57) * this.modelDef.scale;
    out.y += this.modelDef.eyeHeight - crouchDrop;
    return out;
  }

  getCameraPivot(out = new THREE.Vector3()) {
    out.copy(this.position);
    const crouchDrop = this.crouchBlend * 0.44 * this.modelDef.scale;
    out.y += this.modelDef.eyeHeight - crouchDrop;
    return out;
  }

  getMuzzleWorldPosition(out = new THREE.Vector3()) {
    if (this.weaponMesh) {
      const weapon = this.getActiveWeapon();
      out.set(0, weapon.id === 'bazooka' ? 0.095 : 0.06,
        weapon.id === 'bazooka' ? 1.17 : weapon.id === 'anti_tank_rifle' ? 1.57 : weapon.id === 'pistol' ? .22 : 0.85);
      this.weaponMesh.localToWorld(out);
      return out;
    }
    return this.getEyeWorldPosition(out);
  }

  _refillWeapons() {
    this.ammo = {};
    this.reserveAmmo = {};
    for (const id of this.unlockedWeapons) {
      const w = WEAPONS[id];
      this.ammo[id] = w.magSize;
      this.reserveAmmo[w.ammoType] = (this.reserveAmmo[w.ammoType] ?? 0) + 2 * w.magSize;
    }
  }

  spawnAt(pos, yaw = 0) {
    this.lowerManpads();
    this.equippedGearId = null;
    this.spawnGeneration++;
    if (this.rig) this.rig.gait = null;
    this.jumpBuffer = this.groundGrace = 0;
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.visualYaw = yaw;
    this.pitch = 0;
    this.hp = this.maxHp;
    this.recoveryDelay = 0;
    this.shield = this.isPlayer || this.rank === 'major' ? 50 : 25;
    this.energized = false;
    this.alive = true;
    this.respawnTimer = 0;
    this.onGround = true;
    this.crouchBlend = 0;
    this.crawlBlend = 0;
    this.isCrouching = false;
    this.isSwimming = false;
    this.parachuting = false;
    this.canOpenChute = false;
    this.machineGunDeploy = 0;
    this.sprintToggled = false;
    this.crouchToggled = undefined;
    this.sprintStamina = 1.0;
    this.sprintCooldown = 0;
    this.sprintRegenDelay = 0;
    this.slideGrace = 0;
    this.slideTimer = 0;
    this.rifleBloom = 0;
    this.isSprinting = false;
    this.fireCooldown = 0;
    this.fireBuffer = 0;
    this.shotSerial = 0;
    this.reloadTimer = 0;
    this.bayonetCooldown = 0;
    this.bayonetAnim = 0;
    this.bayonetTurn = 0;
    this.bayonetHit = false;
    this.smoothMove = 0;
    this.grenades = Math.max(this.grenades, 2);
    if (this.isPlayer) this.stickyGrenades = Math.max(this.stickyGrenades, 1);
    this._refillWeapons();
    if (this.rig) {
      this.rig.root.visible = true;
      this.rig.root.position.copy(this.position);
      this.rig.root.rotation.y = this.visualYaw;
    }
  }

  deployParachute(engine = null) {
    if (!this.alive || this.onGround || this.vehicle) return;
    this.parachuting = true;
    this.canOpenChute = false;
    if (this.velocity.y < -4.5) this.velocity.y = -4.5;
    if (this.isPlayer && engine) {
      engine.sound.playGrenadeThrow();
      engine.hud.showBanner('PARACHUTE DEPLOYED — WASD TO STEER | [SPACE] CUT CHUTE', 2.6);
    }
  }

  cutParachute() {
    this.parachuting = false;
  }

  update(dt, moveInput, terrain, engine) {
    if (!this.alive) {
      if (this.eliminated) return;
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        engine.respawnSoldier(this);
      }
      return;
    }

    if (this._switchSoundPending && !engine.predictMovementOnly) {
      this._switchSoundPending = false;
      engine.sound.playReload('switch');
    }

    // Retain the sub-tick remainder so automatic fire honors its actual RPM.
    this.fireCooldown = this.fireCooldown > 0 ? this.fireCooldown - dt : 0;
    this.fireBuffer = Math.max(0, this.fireBuffer - dt);
    this.grenadeCooldown = Math.max(0, this.grenadeCooldown - dt);
    this.bayonetCooldown = Math.max(0, this.bayonetCooldown - dt);
    this.bayonetAnim = this.activeWeaponId === 'rifle' ? Math.max(0, this.bayonetAnim - dt) : 0;
    this.manpadsCooldown = Math.max(0, this.manpadsCooldown - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt);

    if (this.reloadTimer > 0) {
      const before = this.reloadTimer;
      this.reloadTimer -= dt * (this.energized ? 1.15 : 1);
      if (this.isPlayer && before > .9 && this.reloadTimer <= .9) engine.sound.playReload('charge');
      if (this.reloadTimer <= 0) {
        const w = this.getActiveWeapon();
        const rounds = Math.min(w.magSize - this.ammo[w.id], this.reserveAmmo[w.ammoType] ?? 0);
        this.ammo[w.id] += rounds;
        this.reserveAmmo[w.ammoType] -= rounds;
      }
    }

    // Infantry patch themselves up after a quiet spell. Shields still need supplies.
    if (!engine.predictMovementOnly && this.hp < this.maxHp && engine.mode?.allowRecovery !== false) {
      this.recoveryDelay -= dt;
      if (this.recoveryDelay <= 0) this.hp = Math.min(this.maxHp, this.hp + RECOVERY_RATE * dt);
    }

    const reloadProgress = this.getReloadProgress();
    const bedGunner = this.seatIndex === 1 && (this.vehicle?.type === 'jeep' || this.vehicle?.type === 'aa_truck');
    if (this.equippedGearId) {
      const gear = EQUIPMENT.find(item => item.id === this.equippedGearId);
      if (!gear || !this[gear.count]) this.equippedGearId = null;
    }
    this.syncGrenadeModel();
    this.weaponMesh.visible = !bedGunner && this.vehicle?.type !== 'helicopter' &&
      (!this.equippedGearId || this.manpadsRaised || Boolean(this.vehicle));

    // Inside a vehicle
    if (this.vehicle) {
      this.crouchBlend = 0;
      this.crawlBlend = 0;
      this.isCrouching = false;
      this.isSwimming = false;
      this.isSprinting = false;
      this.slideGrace = 0;
      this.slideTimer = 0;
      this.rifleBloom *= Math.exp(-4.8 * dt);
      this.parachuting = false;
      this.jumpBuffer = this.groundGrace = 0;
      this.vehicle.positionSeatOccupant(this);
      this.moveRatio = 0;
      const enclosed = (this.vehicle.type === 'tank' && this.seatIndex === 0) || (this.isPlayer && this.vehicle.type === 'helicopter');
      const hideForScope = this.isPlayer && engine.cameraRig && engine.cameraRig.isSniperScoped;
      this.rig.root.visible = !enclosed && !hideForScope;
      if (this.rig.head) this.rig.head.visible = true;
      this.rig.root.position.copy(this.position);
      this.visualYaw = dampAngle(this.visualYaw, this.yaw, 24, dt);
      this.rig.root.rotation.y = this.visualYaw;

      const animState = {
        moveRatio: 0,
        smoothMove: this.smoothMove,
        onGround: true,
        inVehicle: !bedGunner,
        animPhase: this.animPhase,
        velY: 0,
        crouchBlend: 0,
        reloadProgress,
        pitch: this.pitch,
        parachuting: false,
      };
      this.modelDef.motionProfile.animate(this.rig, animState, dt);
      this.smoothMove = animState.smoothMove;
      this._updateOverheadBar(engine.camera, engine.player);
      return;
    }

    const hideForScope = this.isPlayer && engine.cameraRig && engine.cameraRig.isSniperScoped;
    this.rig.root.visible = !hideForScope;

    const crouchHeld = moveInput.crouch;
    // With the heavy machine gun, a tap of the crouch key stays down until the next one.
    if (this.activeWeaponId !== 'heavy_mg' || this.equippedGearId) this.crouchToggled = undefined;
    else if (moveInput.toggleCrouch !== undefined) {
      if (this.crouchToggled === undefined) this.crouchToggled = Boolean(moveInput.crouch);
      else if (moveInput.toggleCrouch) this.crouchToggled = !this.crouchToggled;
      if (moveInput.jump || moveInput.toggleSprint || this.parachuting || this.isSwimming) this.crouchToggled = false;
      moveInput = { ...moveInput, crouch: this.crouchToggled };
    }

    const deployingGun = this.activeWeaponId === 'heavy_mg' && !this.equippedGearId &&
      this.onGround && !this.isSwimming && moveInput.aiming && !moveInput.jump;
    const wishX = deployingGun ? 0 : moveInput.x || 0;
    const wishZ = deployingGun ? 0 : moveInput.z || 0;
    const wishLen = Math.hypot(wishX, wishZ);
    const nx = wishLen > 1e-4 ? wishX / wishLen : 0;
    const nz = wishLen > 1e-4 ? wishZ / wishLen : 0;

    const baseSpeed = 7.45 * this.modelDef.moveSpeedMultiplier * (this.energized ? 1.08 : 1);
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const sinYaw = Math.sin(this.yaw), cosYaw = Math.cos(this.yaw);
    const fwdDot = speed > 0.05 ? (this.velocity.x * sinYaw + this.velocity.z * cosYaw) / speed : 0;
    const wishDot = wishLen > 0.05 ? (nx * sinYaw + nz * cosYaw) : 1;

    // Only allow sliding while moving FORWARD in the facing direction — never slide backwards!
    this.slideTimer = this.onGround && moveInput.crouch && !moveInput.noSlide && fwdDot > 0.15
      ? Math.max(0, this.slideTimer - dt)
      : 0;
    this.slideGrace = this.isSprinting && speed > baseSpeed && fwdDot > 0.45
      ? .25
      : Math.max(0, this.slideGrace - dt);
    if (!this.onGround || moveInput.jump || this.parachuting || fwdDot <= 0.15) this.slideGrace = 0;
    if (!moveInput.noSlide && this.slideGrace > 0 && moveInput.crouch && speed > baseSpeed * .72 && fwdDot > 0.45 && wishDot >= 0) {
      this.slideGrace = 0;
      const boost = Math.max(1, baseSpeed * 1.28 / speed);
      this.velocity.x *= boost;
      this.velocity.z *= boost;
      this.slideTimer = 0.72;
    }
    if (moveInput.jump || this.parachuting) this.slideTimer = 0;
    this.isCrouching = Boolean(moveInput.crouch && this.onGround && !this.parachuting);
    const targetCrouch = this.isCrouching ? 1 : 0;
    this.crawlBlend = 0;
    this.crouchBlend += (targetCrouch - this.crouchBlend) * (1 - Math.exp(-12 * dt));

    // Timed sprint with a 2.8-second cooldown when exhausted.
    if (moveInput.toggleSprint) this.sprintToggled = !this.sprintToggled;
    if (this.sprintCooldown > 0) {
      this.sprintCooldown = Math.max(0, this.sprintCooldown - dt);
      // A latched sprint must not re-trigger on a single frame of stamina.
      if (this.isPlayer) this.sprintStamina = 1 - this.sprintCooldown / 2.8;
    }
    const wantsSprint = Boolean(
      (this.sprintToggled || moveInput.sprint) && !moveInput.aiming &&
      wishLen > 0.1 &&
      !this.isCrouching &&
      !this.parachuting &&
      this.sprintCooldown <= 0 &&
      this.sprintStamina > 0
    );

    if (wantsSprint) {
      this.isSprinting = true;
      this.sprintStamina = Math.max(0, this.sprintStamina - dt / 6.5);
      this.sprintRegenDelay = 0.9;
      if (this.sprintStamina <= 0.001) {
        this.sprintStamina = 0;
        this.sprintCooldown = 2.8; // 2.8s cooldown before sprinting again!
        this.isSprinting = false;
      }
    } else {
      this.isSprinting = false;
      if (this.sprintCooldown <= 0) {
        if (this.sprintRegenDelay > 0) {
          this.sprintRegenDelay -= dt;
        } else {
          this.sprintStamina = Math.min(1.0, this.sprintStamina + dt / 3.4);
        }
      }
    }

    const waterY = terrain.getWaterLevel();
    const curFloorY = terrain.getStandingHeight(this.position.x, this.position.z, this.position.y);
    const swimSurfaceY = waterY !== null ? waterY - 0.68 : -Infinity;
    const waterDepthHere = waterY !== null ? waterY - curFloorY : 0;
    this.isSwimming = Boolean(
      waterDepthHere > .85 && this.position.y <= waterY - .25
    );
    if (this.isSwimming) {
      this.isCrouching = false;
      this.slideTimer = 0;
      this.slideGrace = 0;
    }

    // Gravity can start a slide without a sprint. Only use the ground under
    // the soldier, never a hillside underneath a deck, building or bridge.
    let downhillX = 0, downhillZ = 0;
    if (this.isPlayer && crouchHeld && this.isCrouching && !moveInput.noSlide && !moveInput.jump &&
        !deployingGun && !this.activeDrone && !this.bayonetAnim && wishDot >= 0 &&
        (speed < .1 || fwdDot > .15) && !terrain.isDeck?.(this.position.x, this.position.z) &&
        !terrain._structureAt?.(this.position.x, this.position.z, 1.5) &&
        Math.abs(curFloorY - terrain.getHeight(this.position.x, this.position.z)) < .12) {
      const normal = terrain.getNormal(this.position.x, this.position.z);
      const slope = Math.hypot(normal.x, normal.z);
      const facing = normal.x * sinYaw + normal.z * cosYaw;
      if (slope > .16 && facing > slope * .45) {
        // Refresh while descending, then coast briefly on flatter ground.
        this.slideTimer = Math.max(this.slideTimer, .22);
        const downhillSpeed = Math.min(baseSpeed * 1.8, baseSpeed * (.55 + 2 * slope));
        downhillX = downhillSpeed * normal.x / slope;
        downhillZ = downhillSpeed * normal.z / slope;
      }
    }
    const sliding = this.slideTimer > 0;
    const downhill = downhillX !== 0 || downhillZ !== 0;

    // Integrate exponential steering analytically so the same input travels the same distance at 30 or 144 Hz.
    const speedMul = this.isSwimming
      ? (this.isSprinting ? 0.72 : 0.58)
      : this.parachuting ? 1.12 : this.isCrouching ? .58 - .19 * this.crawlBlend : this.isSprinting ? 1.48 : 1.0;
    let slopeSpeed = 1;
    if (this.onGround && !this.isSwimming && !sliding && wishLen > .05 &&
        !terrain._structureAt?.(this.position.x, this.position.z, 1.5) &&
        !terrain.isDeck?.(this.position.x, this.position.z) && !terrain.isDeck?.(this.position.x + nx, this.position.z + nz)) {
      const grade = terrain.getStandingHeight(this.position.x + nx, this.position.z + nz, this.position.y) - curFloorY;
      // Ignore small mesh irregularities. Legs cover the length of the slope,
      // not its shadow, and climbing costs effort, so a bank is a scramble.
      if (Math.abs(grade) > .04) {
        const climb = Math.max(0, grade), along = Math.hypot(1, grade);
        slopeSpeed = grade > 0
          ? Math.max(.17, 1 / (along * (1 + climb * .55 + climb * climb * .5)))
          : Math.min(1.24, 1 - grade * .6) / along;
      }
    }
    const bracing = deployingGun && !sliding && !this.isSwimming && speed < .65;
    this.machineGunDeploy = bracing ? Math.min(.4, (this.machineGunDeploy || 0) + dt) : 0;
    if (this.weaponBipod) this.weaponBipod.rotation.x = this.machineGunDeploy >= .4 ? 0 : -Math.PI / 2;

    const maxSpeed = baseSpeed * speedMul * slopeSpeed *
      (moveInput.aiming && !this.parachuting ? 0.74 : 1) * (this.activeWeaponId === 'heavy_mg' ? .87 : 1);

    const reversing = this.velocity.x * nx + this.velocity.z * nz < 0;
    const groundResponse = wishLen < 0.05 ? 32 : reversing ? 34 : 24;
    const onIce = this.onGround && terrain.seaIce?.supports(this.position.x, this.position.z);
    const damping = onIce ? 2.7 : this.isSwimming ? 5.2 : sliding ? 2.8 : this.parachuting ? 2.6 : this.onGround ? groundResponse : wishLen ? 8.2 : 0.65;
    const blend = -Math.expm1(-damping * dt);
    const slideX = downhill ? downhillX : this.velocity.x * .60;
    const slideZ = downhill ? downhillZ : this.velocity.z * .60;
    const targetX = sliding ? slideX + nx * maxSpeed * .12 : nx * maxSpeed;
    const targetZ = sliding ? slideZ + nz * maxSpeed * .12 : nz * maxSpeed;
    let dx = targetX * dt + (this.velocity.x - targetX) * blend / damping;
    let dz = targetZ * dt + (this.velocity.z - targetZ) * blend / damping;
    this.velocity.x += (targetX - this.velocity.x) * blend;
    this.velocity.z += (targetZ - this.velocity.z) * blend;
    const lunge = this.bayonetAnim > 0 && !this.bayonetHit && this.onGround && !this.isSwimming
      ? bayonetStepTime(this.bayonetAnim, dt) : 0;
    if (lunge > 0) {
      // A lunge is a commitment: the same step whether standing or sprinting.
      const lungeX = Math.sin(this.yaw + this.bayonetTurn) * BAYONET.stepSpeed * Math.min(1, slopeSpeed);
      const lungeZ = Math.cos(this.yaw + this.bayonetTurn) * BAYONET.stepSpeed * Math.min(1, slopeSpeed);
      dx = dx * (1 - lunge / dt) + lungeX * lunge;
      dz = dz * (1 - lunge / dt) + lungeZ * lunge;
      this.velocity.x = lungeX;
      this.velocity.z = lungeZ;
    }

    const wasOnGround = this.onGround;
    let jumpedThisFrame = false;

    this.jumpBuffer = moveInput.jump ? 0.12 : Math.max(0, (this.jumpBuffer || 0) - dt);
    this.groundGrace = this.onGround ? 0.085 : Math.max(0, (this.groundGrace || 0) - dt);
    if (this.parachuting) this.jumpBuffer = this.groundGrace = 0;
    if (this.isSwimming) {
      if (this.jumpBuffer > 0 && waterDepthHere < 1.38) {
        // Kick up onto shallow shoreline banks
        this.jumpBuffer = 0;
        this.velocity.y = 7.4;
        jumpedThisFrame = true;
      }
      this.onGround = false;
    } else if (this.jumpBuffer > 0 && this.groundGrace > 0) {
      this.jumpBuffer = this.groundGrace = 0;
      this.velocity.y = 8.75 * this.modelDef.jumpMultiplier;
      this.onGround = false;
      this.isCrouching = false;
      jumpedThisFrame = true;
      if (this.isPlayer) engine.sound.playFootstep(terrain.getSurfaceAt(this.position), 0.65);
    }

    const oldVy = this.velocity.y;
    // Buoyant swimming / floating to surface vs parachute vs normal gravity
    if (this.isSwimming) {
      const targetSwimY = moveInput.crouch ? Math.max(curFloorY, this.position.y - 1.8) : swimSurfaceY;
      const buoyAccel = (targetSwimY - this.position.y) * 18.0 - this.velocity.y * 4.6;
      this.velocity.y = THREE.MathUtils.clamp(this.velocity.y + buoyAccel * dt, -5.5, 6.8);
    } else if (this.parachuting) {
      this.velocity.y = Math.max(-4.6, this.velocity.y - 9.0 * dt);
    } else {
      this.velocity.y -= 29 * dt;
    }

    const previousY = this.position.y;
    const bodyHeight = this.getCurrentHeight();
    this.position.x += dx;
    this.position.y += (this.parachuting || this.isSwimming ? this.velocity.y : (oldVy + this.velocity.y) * 0.5) * dt;
    this.position.z += dz;

    terrain.clampToWorld(this.position, 6);
    if (this.velocity.y > 0) {
      const ceiling = terrain.getCeiling(this.position.x, this.position.z, previousY, this.modelDef.radius, bodyHeight);
      if (this.position.y + bodyHeight > ceiling) {
        this.position.y = ceiling - bodyHeight;
        this.velocity.y = 0;
      }
    }
    terrain.resolveObstacleCollision(this.position, this.modelDef.radius, this.position.y, bodyHeight, previousY, true);
    const groundY = terrain.getStandingHeight(this.position.x, this.position.z, previousY);
    // Enter the water on the crossing frame, before testing for a ground impact.
    if (waterY !== null && waterY - groundY > .85 && this.position.y <= waterY - .25) {
      this.isSwimming = true;
      this.parachuting = this.canOpenChute = false;
      this.velocity.y = Math.max(this.velocity.y, -4.5);
    }
    if (this.isSwimming) {
      if (this.position.y < groundY) {
        this.position.y = groundY;
        if (this.velocity.y < 0) this.velocity.y = 0;
      }
      this.onGround = false;
      const horizSpd = Math.hypot(this.velocity.x, this.velocity.z);
      this._swimSplashTimer -= dt;
      if (this._swimSplashTimer <= 0 && (horizSpd > 0.7 || Math.abs(this.velocity.y) > 0.8)) {
        this._swimSplashTimer = 0.24;
        engine.effects.spawnWaterWake(
          { x: this.position.x, y: waterY + 0.04, z: this.position.z },
          { x: Math.sin(this.yaw), z: Math.cos(this.yaw) },
          Math.max(2.5, horizSpd)
        );
      }
    } else if (this.position.y <= groundY) {
      this.position.y = groundY;
      if (this.parachuting) {
        this.velocity.y = 0;
        this.parachuting = false;
        engine.effects.spawnHopDust(this.position, terrain.getSurfaceAt(this.position));
      } else if (this.velocity.y < -6.5) {
        engine.effects.spawnHopDust(this.position, terrain.getSurfaceAt(this.position));
        if (this.isPlayer) {
          engine.sound.playFootstep(terrain.getSurfaceAt(this.position), 1);
          engine.cameraRig.addShake(0.06);
        }
      }
      const impactSpeed = -this.velocity.y;
      this.velocity.y = 0;
      this.onGround = true;
      this.canOpenChute = false;
      if (impactSpeed > 16) {
        this.takeDamage((impactSpeed - 16) * 5.5, null, 'Fall', null, engine);
        if (!this.alive) return;
      }
    } else if (wasOnGround && !jumpedThisFrame && !this.parachuting && this.velocity.y <= 0 && this.position.y - groundY < 0.9) {
      this.position.y = groundY;
      this.velocity.y = 0;
      this.onGround = true;
    } else if (this.position.y > groundY + 0.2) {
      this.onGround = false;
    }

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.moveRatio = Math.min(1.48, horizSpeed / baseSpeed);
    const movingBloom = this.onGround ? THREE.MathUtils.smoothstep(horizSpeed / baseSpeed, 0.05, 0.9) : 1;
    const bloomResponse = movingBloom > this.rifleBloom ? 21 : 4.8;
    this.rifleBloom += (movingBloom - this.rifleBloom) * -Math.expm1(-bloomResponse * dt);

    this.visualYaw = dampAngle(this.visualYaw, this.yaw, this.isPlayer ? 26 : 11, dt);
    // Prediction can replay several inputs per packet. Only the displayed
    // frame should advance a network player's gait, bob or foot contacts.
    if (engine.predictMovementOnly) return;
    this._strikeWithBayonet(engine, dt);
    const fwdX = Math.sin(this.visualYaw);
    const fwdZ = Math.cos(this.visualYaw);
    const rightX = -fwdZ;
    const rightZ = fwdX;
    const localForward = Math.max(-1.25, Math.min(1.35, (this.velocity.x * fwdX + this.velocity.z * fwdZ) / baseSpeed));
    const localRight = Math.max(-1.25, Math.min(1.25, (this.velocity.x * rightX + this.velocity.z * rightZ) / baseSpeed));

    const animState = {
      moveRatio: this.moveRatio,
      localForward,
      localRight,
      ground: this.onGround && (this.isPlayer || engine.camera?.position.distanceToSquared(this.position) < 28 ** 2)
        ? { terrain, position: this.position, sin: fwdX, cos: fwdZ } : null,
      sprinting: this.isSprinting,
      sliding,
      aiming: moveInput.aiming,
      firing: this.fireCooldown > 0,
      smoothMove: this.smoothMove,
      onGround: this.onGround,
      inVehicle: false,
      animPhase: this.animPhase,
      velY: this.velocity.y,
      crouchBlend: this.crouchBlend, crawlBlend: this.crawlBlend,
      reloadProgress,
      pitch: this.pitch,
      parachuting: this.parachuting,
      rifle: this.activeWeaponId === 'rifle' && !this.manpadsRaised,
      bayonet: bayonetPose(this.bayonetAnim),
    };
    // Past this range a body only needs a new pose about fifty times a second.
    this.poseWait += dt;
    const posed = this.isPlayer || engine.headless !== false || this.poseWait >= FAR_POSE_STEP ||
      engine.camera.position.distanceToSquared(this.position) < FAR_POSE_RANGE ** 2;
    const tookStep = posed && this.modelDef.motionProfile.animate(this.rig, animState, this.poseWait);
    if (posed) this.poseWait = 0;
    if (this.activeDrone?.throwTime && this.rig.rightArm) {
      const lift = Math.sin(Math.PI * (1 - this.activeDrone.throwTime / .42));
      this.rig.rightArm.rotation.x = -lift * (this.activeDrone.underRoof ? 1.55 : 2.55);
    }
    this.animPhase = animState.animPhase;
    this.smoothMove = animState.smoothMove;

    if (tookStep && this.smoothMove > 0.25) {
      if (this.isPlayer) {
        engine.sound.playFootstep(terrain.getSurfaceAt(this.position), this.isCrouching ? 0.32 : this.isSprinting ? 0.8 : 0.52);
      } else if (Math.random() < 0.12) {
        engine.effects.spawnHopDust(this.position, terrain.getSurfaceAt(this.position));
      }
    }

    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.visualYaw + (animState.bayonet?.guard ?? 0) * this.bayonetTurn;

    this._updateOverheadBar(engine.camera, engine.player);
  }

  _updateOverheadBar(camera, viewer = null) {
    if (!this.hpBarGroup || !this.hpBarFill || !camera) return;
    // Bars appear while a fight is on. Allies otherwise carry a small arrow.
    const vitality = this.hp + this.shield, now = performance.now();
    if (vitality < this._shownVitality - .5) this._barUntil = now + 2600;
    this._shownVitality = vitality;
    const distance = camera.position.distanceTo(this.position);
    const ally = viewer ? viewer.team === this.team : this.team === 'blue';
    const bar = this._barUntil > now && distance < (ally ? 30 : 90);
    const officerSpot = !bar && !ally && (this.rank === 'captain' || this.rank === 'major') && distance < 42;
    const pip = !bar && ally && distance < 75;
    this.hpBarGroup.visible = bar || pip || officerSpot;
    if (!this.hpBarGroup.visible) return;
    this.hpBarBack.visible = this.hpBarFill.visible = bar;
    this.teamPip.visible = pip;
    if (this.rankBadge) this.rankBadge.visible = bar || officerSpot || (pip && distance < 48);
    const shield = Math.max(0, this.shield / this.maxShield);
    this.shieldBarFill.visible = bar && shield > .01;
    const ratio = Math.max(.001, this.hp / this.maxHp);
    this.hpBarFill.scale.x = ratio;
    this.hpBarFill.position.x = -(1 - ratio) * .41;
    this.shieldBarFill.scale.x = Math.max(.001, shield);
    this.shieldBarFill.position.x = -(1 - shield) * .41;
    this.hpBarGroup.scale.setScalar(THREE.MathUtils.clamp(distance / 20, .75, 2.4));
    this.hpBarGroup.lookAt(camera.position);
  }

  canShoot() {
    if (!this.alive || this.fireCooldown > 1e-8 || this.reloadTimer > 0) return false;
    if (this.vehicle && (this.vehicle.type !== 'jeep' || this.seatIndex === 0)) return false;
    return this.activeWeaponId !== 'heavy_mg' || this.machineGunDeploy >= .4;
  }

  fireAt(aimPoint, engine, isAiming = false, extraSpread = 0) {
    if (!this.canShoot()) return false;
    const w = this.getActiveWeapon();
    if (this.ammo[w.id] <= 0) {
      this.startReload(engine);
      return false;
    }

    this.ammo[w.id]--;
    this.fireCooldown = 1 / w.fireRate + Math.max(-0.05, Math.min(0, this.fireCooldown));
    this.fireBuffer = 0;
    this.shotSerial++;
    if (this.ammo[w.id] === 0) {
      this.startReload(engine);
    }

    const muzzle = this.getMuzzleWorldPosition(new THREE.Vector3());
    const origin = muzzle;
    const baseDir = new THREE.Vector3().subVectors(aimPoint, origin).normalize();
    const spread = getShotSpread(this, isAiming, w) + extraSpread;
    this.rifleBloom = Math.min(1, this.rifleBloom + (w.bloomPerShot ?? 0.32));

    if (w.kind === 'grenade_launcher' || w.kind === 'rocket') {
      const rocket = w.kind === 'rocket';
      const dir = baseDir.clone();
      if (!rocket) {
        dir.y += 0.16;
        dir.x += (Math.random() - 0.5) * spread;
        dir.z += (Math.random() - 0.5) * spread;
      }
      dir.normalize();
      engine.projectiles.spawnExplosive({
        origin: muzzle,
        velocity: dir.multiplyScalar(w.projectileSpeed),
        owner: this,
        weaponName: w.name,
        damage: w.damage,
        vehicleDamage: w.vehicleDamage,
        antiArmor: w.antiArmor,
        smallArms: true,
        blastRadius: w.blastRadius,
        fuse: rocket ? 4.5 : 3.0,
        acceleration: rocket ? 72 : 0,
        maxSpeed: rocket ? 140 : 160,
        gravity: rocket ? 0 : 26,
        shape: rocket ? 'missile' : 'grenade',
        explodeOnImpact: true,
        color: 0xf59e0b,
        radius: 0.24,
      });
    } else {
      for (let p = 0; p < w.pellets; p++) {
        const right = new THREE.Vector3().crossVectors(baseDir, new THREE.Vector3(0, 1, 0)).normalize();
        if (right.lengthSq() < 0.01) right.set(1, 0, 0);
        const up = new THREE.Vector3().crossVectors(right, baseDir).normalize();
        const angle = Math.random() * Math.PI * 2;
        // A centered pellet guarantees that a well-aimed shotgun isn't
        // arbitrarily missing its whole pattern; other pellets fill the cone.
        const radius = w.pellets > 1 && p === 0 ? 0 : Math.sqrt(Math.random()) * Math.tan(spread);
        const dir = baseDir.clone().addScaledVector(right, Math.cos(angle) * radius)
          .addScaledVector(up, Math.sin(angle) * radius).normalize();
        const shot = {
          origin,
          direction: dir,
          maxRange: w.id === 'sniper' ? 440 : 300,
          damage: w.damage,
          headshotMultiplier: w.headshotMultiplier,
          vehicleDamage: w.vehicleDamage,
          antiArmor: w.antiArmor,
          falloffStart: w.falloffStart,
          falloffExponent: w.falloffExponent,
          falloffEnd: w.falloffEnd,
          minDamageMult: w.minDamageMult,
          owner: this,
          weaponName: w.name,
          color: w.id === 'sniper' ? 0xffecb1 : 0xffd5a0,
          infantryShot: true,
          engine,
        };
        if (w.kind === 'bullet') engine.projectiles.spawnBullet({ ...shot, speed: w.projectileSpeed, gravity: w.projectileGravity });
        else engine.projectiles.fireHitscan(shot);
      }
    }

    const [pitch, yaw] = shotRecoil(w.id, this.shotSerial, isAiming);
    engine.presentInfantryShot(this, w.id, muzzle, baseDir, pitch, yaw);

    return true;
  }

  /** Close-quarters bayonet thrust with the standard rifle ([V]). */
  bayonetAttack(engine, aimDir = null) {
    if (!this.alive || this.vehicle || this.parachuting || this.activeDrone || this.equippedGearId) return false;
    if (this.activeWeaponId !== 'rifle' || this.bayonetCooldown > 0) return false;
    this.bayonetCooldown = BAYONET.cooldown;
    this.bayonetAnim = BAYONET.duration;
    this.bayonetHit = false;
    this.fireCooldown = Math.max(this.fireCooldown, BAYONET.duration - .05);
    this.reloadTimer = 0;
    // The lunge keeps turning with the soldier, so aim can be corrected on the way in.
    const turn = aimDir && Math.hypot(aimDir.x, aimDir.z) > 1e-4 ? Math.atan2(aimDir.x, aimDir.z) - this.yaw : 0;
    this.bayonetTurn = Math.atan2(Math.sin(turn), Math.cos(turn));
    engine.sound.playBayonetThrust?.(this.position, this.isPlayer);
    return true;
  }

  /** Where the blade is during the drive forward decides the hit, for players and bots alike. */
  _strikeWithBayonet(engine, dt) {
    const time = BAYONET.duration - this.bayonetAnim;
    if (this.bayonetAnim <= 0 || this.bayonetHit || this.isSwimming || time < BAYONET.strikeFrom || time - dt > BAYONET.strikeTo) return;
    const fx = Math.sin(this.yaw + this.bayonetTurn), fz = Math.cos(this.yaw + this.bayonetTurn);
    const eye = this.getEyeWorldPosition();
    let target = null, nearest = bayonetReach(time);
    for (const other of engine.soldiers || []) {
      if (!other.alive || other.team === this.team || other.vehicle) continue;
      const x = other.position.x - this.position.x, z = other.position.z - this.position.z;
      const along = x * fx + z * fz;
      if (along < -.2 || along > nearest || Math.abs(x * fz - z * fx) > BAYONET.halfWidth) continue;
      if (Math.abs(other.position.y - this.position.y) > BAYONET.height) continue;
      if (!engine.terrain.hasLineOfSight(eye, other.getEyeWorldPosition())) continue;
      nearest = along;
      target = other;
    }
    if (!target) return;
    this.bayonetHit = true;
    const impactPos = target.position.clone();
    impactPos.y += target.getCurrentHeight() * 0.62;
    target.takeDamage(BAYONET.damage, this, 'Bayonet', new THREE.Vector3(fx * 5.2, 1.8, fz * 5.2), engine, impactPos, false);
    engine.effects?.spawnImpact?.(impactPos, 0xef4444, 5);
    engine.sound.playBayonetHit?.(impactPos, this.isPlayer || target.isPlayer);
    if (this.isPlayer) engine.cameraRig?.addShake?.(0.14);
  }

  fragLaunch(aimDir, engine) {
    const origin = this.getEyeWorldPosition(new THREE.Vector3());
    const wall = engine.terrain.traceCover(origin, aimDir, 0.63, { clearance: 0.13 });
    origin.addScaledVector(aimDir, wall ? Math.max(0, wall.distance - 0.03) : 0.63);
    const vel = aimDir.clone().multiplyScalar(19);
    vel.y += 5.1;
    vel.addScaledVector(this.vehicle?.velocity ?? this.velocity, 0.76);

    return {
      origin,
      velocity: vel,
      owner: this,
      weaponName: 'Frag Grenade',
      damage: 115,
      smallArms: true,
      blastRadius: 8.2,
      gravity: 12.5,
      fuse: 2.85,
      explodeOnImpact: false,
      color: 0x566338,
      radius: 0.125,
    };
  }

  throwGrenade(aimDir, engine) {
    if (!this.alive || this.grenades <= 0 || this.grenadeCooldown > 0) return false;
    if (this.vehicle && this.seatIndex === 0) return false;
    this.grenades--;
    this.grenadeCooldown = 0.75;

    engine.projectiles.spawnExplosive(this.fragLaunch(aimDir, engine));
    if (this.isPlayer) engine.sound.playGrenadeThrow();
    return true;
  }

  setLauncherRaised(raised) {
    if (this.manpadsRaised === raised) return;
    this.manpadsRaised = raised;
    this._equipWeaponMesh(this.activeWeaponId);
  }

  lowerManpads() {
    this.manpadsTarget = null;
    this.manpadsLock = 0;
    this.setLauncherRaised(false);
  }

  trackManpads(dt, direction, engine, fire = false) {
    if (!this.alive || this.parachuting || this.vehicle || this.activeDrone ||
        !this.manpadsAmmo || this.manpadsCooldown > 0) return false;
    this.setLauncherRaised(true);
    const origin = this.getEyeWorldPosition();
    let target = null, best = 0.992;
    const consider = (candidate, center) => {
      const delta = center.sub(origin);
      const distance = delta.length();
      if (distance < 1 || distance > MANPADS.range) return;
      const aim = delta.divideScalar(distance).dot(direction);
      if (aim <= best || engine.terrain.traceCover(origin, delta, distance)) return;
      target = candidate;
      best = aim;
    };
    for (const v of engine.vehicles) {
      if (v.alive && v.type === 'helicopter' && v.altitudeAGL >= 5 &&
          (v.occupants[0]?.team ?? v.team) !== this.team) consider(v, v.getCenter());
    }
    for (const d of engine.drones.drones) {
      if (d.alive && d.team !== this.team && (d.kind === 'hex_fpv' || d.kind === 'delta_kamikaze')) {
        consider(d, d.position.clone());
      }
    }
    if (target !== this.manpadsTarget) this.manpadsLock = 0;
    this.manpadsTarget = target;
    if (!target) return false;
    this.manpadsLock = Math.min(1, this.manpadsLock + dt / MANPADS.lockTime);
    if (target.type === 'helicopter') {
      target.isBeingLocked = true;
      target.samLockProgress = Math.max(target.samLockProgress, this.manpadsLock);
      target.samLockRemaining = Math.min(target.samLockRemaining || Infinity, MANPADS.lockTime * (1 - this.manpadsLock));
    }
    if (!fire || this.manpadsLock < 1) return false;

    const dir = (target.getCenter?.() ?? target.position.clone()).sub(origin).normalize();
    engine.projectiles.spawnExplosive({
      origin: origin.addScaledVector(dir, 1.05), velocity: dir.multiplyScalar(32),
      acceleration: 75, maxSpeed: 126, turnRate: 4, homingTarget: target,
      owner: this, weaponName: 'MANPADS', shape: 'missile', fuse: 5,
      vehicleDamage: MANPADS.damage, antiArmor: true, damage: 60, blastRadius: 6, proximityRadius: 2.5,
      explodeOnImpact: true, gravity: 0,
    });
    this.manpadsAmmo--;
    if (++this.manpadsPair === 2 || !this.manpadsAmmo) {
      this.manpadsPair = 0;
      this.manpadsCooldown = MANPADS.cooldown;
      this.lowerManpads();
    }
    if (this.isPlayer) {
      engine.sound.playShot('rocket', 0.42);
      engine.cameraRig.addShotRecoil(0.035);
      engine.hud.showBanner('MANPADS · MISSILE AWAY', 1.2);
    } else engine.sound.playWorldShot('rocket', .29, origin, 160);
    return true;
  }

  throwStickyGrenade(aimDir, engine) {
    if (!this.alive || this.parachuting || this.vehicle || !this.stickyGrenades || this.grenadeCooldown > 0) return false;
    this.stickyGrenades--;
    this.grenadeCooldown = 0.85;
    const origin = this.getEyeWorldPosition().addScaledVector(aimDir, 0.53);
    const velocity = aimDir.clone().multiplyScalar(15);
    velocity.y += 4;
    velocity.addScaledVector(this.velocity, 0.65);
    engine.projectiles.spawnExplosive({
      origin, velocity, owner: this, weaponName: 'Anti-Tank Sticky Grenade', damage: 64,
      vehicleDamage: 292, antiArmor: true, smallArms: true, sticky: true, blastRadius: 5.0, fuse: 2.8,
      shape: 'sticky', radius: 0.25, gravity: 23,
    });
    if (this.isPlayer) engine.sound.playGrenadeThrow();
    return true;
  }

  takeDamage(amount, attacker, weaponName, knockback, engine, impactPos = null, isHeadshot = false) {
    // Only the driver is protected by the hull. Rear riders are exposed.
    if (!this.alive || (this.vehicle?.type === 'tank' && this.seatIndex === 0)) return;

    let incoming = amount;
    // Keep bot fire genuinely dangerous while preventing cheap 1-shot insta-deaths from full HP+shield.
    if (this.isPlayer && attacker && !attacker.isPlayer && incoming < 500) {
      const isExplosive = /cannon|grenade|rocket|bazooka|drone|missile|bomb|flak|barrel/i.test(weaponName || '');
      const isHeavyPrecision = isHeadshot || /sniper|anti-tank/i.test(weaponName || '');
      const singleHitCap = isExplosive ? 92 : isHeavyPrecision ? 75 : 48;
      incoming = Math.min(incoming, singleHitCap);
      const now = engine?.elapsed ?? 0;
      if (this._lastBotHitAt !== undefined && now - this._lastBotHitAt < 0.07) {
        incoming *= 0.78;
      }
      this._lastBotHitAt = now;
    }

    let remaining = incoming;
    let hitShield = false;
    let shieldBroke = false;

    if (this.shield > 0) {
      hitShield = true;
      const absorbed = Math.min(this.shield, remaining);
      this.shield -= absorbed;
      remaining -= absorbed;
      if (this.shield <= 0.01) {
        this.shield = 0;
        shieldBroke = true;
      }
    }

    if (remaining > 0) {
      this.hp -= remaining;
    }
    this.hitFlash = 0.18;
    this.recoveryDelay = RECOVERY_DELAY;

    if (knockback && !this.vehicle) {
      this.velocity.add(knockback);
      if (knockback.y > 2) this.onGround = false;
    }

    if (incoming > 0 && attacker && !attacker.isPlayer && attacker.team !== this.team && !attacker.vehicle) {
      const bot = engine.bots?.find(b => b.soldier === attacker);
      if (bot?.targetEnemy === this && bot._canSeeEnemy(this, engine.terrain)) bot.contact = { enemy: this, point: this.position.clone(), generation: this.spawnGeneration,
        until: engine.elapsed + 3.5, hitUntil: engine.elapsed + 3.5 };
    }
    if (!this.isPlayer && incoming > 0 && attacker?.team && attacker.team !== this.team && !this.vehicle) {
      const bot = engine.bots?.find(b => b.soldier === this);
      // Use local impact motion. A directionless hit gives the victim a startle, not the attacker's position.
      const angle = knockback ? 0 : Math.random() * Math.PI * 2;
      bot?.noticeIncoming(knockback?.x ?? Math.sin(angle), knockback?.z ?? Math.cos(angle), engine.elapsed, true,
        attacker.position && attacker.position.y - this.position.y > Math.max(3, this.position.distanceTo(attacker.position)*.24));
    }
    const willDie = this.hp <= 0;
    if (engine?.sound && incoming >= 6) {
      if (this.isPlayer) {
        engine.sound.playPainGrunt(willDie, willDie ? 0.84 : 0.66);
      } else {
        engine.sound.playWorldPainGrunt(this.position, willDie, willDie ? 0.68 : 0.42);
      }
    }
    const popPos = impactPos
      ? impactPos.clone()
      : new THREE.Vector3(this.position.x, this.position.y + this.getCurrentHeight() * 0.72, this.position.z);
    engine.reportDamageFeedback(this, attacker, {
      amount: incoming,
      remaining,
      hitShield,
      shieldBroke,
      willDie,
      impactPos: popPos,
      isHeadshot,
    });

    if (attacker && attacker !== this && attacker.team !== this.team && incoming > 0) {
      attacker.damageDealt += Math.round(incoming);
    }

    if (willDie) {
      this.die(attacker, weaponName, engine, isHeadshot);
    }
  }

  die(attacker, weaponName, engine, isHeadshot = false) {
    if (!this.alive) return;
    engine.effects.spawnBody(this.position, this.visualYaw, this.team, engine.terrain);
    this.alive = false;
    this.hp = 0;
    this.shield = 0;
    this.lowerManpads();
    this.deaths++;
    this.currentStreak = 0;
    this.respawnTimer = 3.0;

    if (this.vehicle) {
      this.vehicle.removeOccupant(this);
    }

    if (this.rig) {
      this.rig.root.visible = false;
    }

    const hitPos = this.position.clone().add(new THREE.Vector3(0, 1.0, 0));
    engine.effects.spawnImpact(hitPos, 0x8a7d6d, 10);
    engine.effects.spawnSurfaceEffect(this.position, 'dirt');

    // Spawn enemy loot drops when eliminated!
    if (engine.loot) {
      engine.loot.spawnEnemyDrop(this, engine.terrain);
      this.unlockedWeapons = new Set(['rifle', 'pistol']);
      this.selectWeapon('rifle');
      this.ammo = {};
      this.reserveAmmo = {};
    }

    if (attacker && attacker !== this && attacker.team !== this.team) {
      attacker.kills++;
      const pts = 100;
      attacker.points += pts;
      attacker.score += pts;
      attacker.currentStreak++;
      if (attacker.currentStreak > attacker.bestStreak) attacker.bestStreak = attacker.currentStreak;
      if (isHeadshot) attacker.headshotKills++;
      const wName = weaponName || '';
      if (wName === 'Bayonet') attacker.bayonetKills++;
      if (/artillery|howitzer/i.test(wName)) attacker.artilleryKills++;
      if (/sniper|longshot/i.test(wName)) attacker.sniperKills++;
      if (attacker.vehicle?.type === 'helicopter' || /^(m134 minigun|bombs|rockets|strafing rockets|napalm|air-to-surface missiles|harm anti-radiation|air-to-air missiles)$/i.test(wName)) {
        attacker.airKills++;
      }
      if (attacker.isPlayer) {
        engine.hud.showBanner(`${this.name.toUpperCase()} ELIMINATED  +${pts}`, 1.5, 'kill');
      }
      engine.hud.addKillFeed(attacker.name, attacker.team, this.name, this.team, weaponName);
    } else {
      engine.hud.addKillFeed(this.name, this.team, this.name, this.team, weaponName || 'Blast');
    }

    if (engine.mode && typeof engine.mode.onSoldierKilled === 'function') {
      engine.mode.onSoldierKilled(this, attacker);
    }
    if (this.isPlayer) engine.onPlayerDeath(this);
  }

  dispose() {
    if (this.rig) {
      this.rig.flagMount.clear();
      disposeModel(this.rig.root);
    }
  }
}
