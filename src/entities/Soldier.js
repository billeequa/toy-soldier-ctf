import * as THREE from 'three';
import { getCharacterModel } from '../registries/characterModels.js';
import { WEAPONS, WEAPON_LIST, SHOP_CONSUMABLES, buildWeaponMesh } from '../registries/weapons.js';

export const TEAM_COLORS = {
  blue: { primary: 0x2563eb, dark: 0x1e3a8a, accent: 0x60a5fa },
  red: { primary: 0xdc2626, dark: 0x7f1d1d, accent: 0xf87171 },
};

function dampAngle(current, target, lambda, dt) {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export class Soldier {
  constructor({ id, name, team, isPlayer = false, modelId = 'toy_soldier', scene }) {
    this.id = id;
    this.name = name;
    this.team = team;
    this.isPlayer = isPlayer;
    this.scene = scene;

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = team === 'blue' ? 0 : Math.PI;
    this.visualYaw = this.yaw;
    this.pitch = 0;

    this.onGround = true;
    this.alive = true;
    this.respawnTimer = 0;

    this.kills = 0;
    this.deaths = 0;
    this.points = 0;

    this.unlockedWeapons = new Set(['rifle']);
    this.activeWeaponId = 'rifle';
    this.ammo = {};
    for (const w of WEAPON_LIST) {
      this.ammo[w.id] = w.magSize;
    }
    this.grenades = 2;
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.grenadeCooldown = 0;

    this.vehicle = null;
    this.seatIndex = -1;
    this.carryingFlag = null;

    this.animPhase = Math.random() * Math.PI * 2;
    this.smoothMove = 0;
    this.moveRatio = 0;
    this.hitFlash = 0;

    this.modelDef = null;
    this.rig = null;
    this.weaponMesh = null;
    this.hpBarGroup = null;
    this.hpBarFill = null;

    this.baseHp = 100;
    this.maxHp = 100;
    this.hp = 100;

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
      this.scene.remove(this.rig.root);
    }

    this.modelDef = def;
    this.maxHp = Math.round(this.baseHp * def.maxHpMultiplier);
    this.hp = Math.max(1, Math.round(this.maxHp * prevHpRatio));

    this.rig = def.buildRig(TEAM_COLORS[this.team]);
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

  _attachOverheadBar() {
    const g = new THREE.Group();
    g.position.set(0, 2.25, 0);
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 0.16),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide })
    );
    const fillMat = new THREE.MeshBasicMaterial({
      color: this.team === 'blue' ? 0x3b82f6 : 0xef4444,
      side: THREE.DoubleSide,
    });
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 0.11), fillMat);
    fill.position.z = 0.01;
    g.add(bg, fill);
    this.rig.visual.add(g);
    this.hpBarGroup = g;
    this.hpBarFill = fill;
  }

  _equipWeaponMesh(weaponId) {
    if (!this.rig) return;
    if (this.weaponMesh) {
      this.rig.weaponMount.remove(this.weaponMesh);
    }
    this.weaponMesh = buildWeaponMesh(weaponId);
    this.rig.weaponMount.add(this.weaponMesh);
  }

  getActiveWeapon() {
    return WEAPONS[this.activeWeaponId] || WEAPONS.rifle;
  }

  selectWeapon(weaponId) {
    if (!this.unlockedWeapons.has(weaponId)) return false;
    if (this.activeWeaponId === weaponId) return true;
    this.activeWeaponId = weaponId;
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
    const owned = WEAPON_LIST.filter((w) => this.unlockedWeapons.has(w.id));
    if (owned.length <= 1) return;
    const idx = owned.findIndex((w) => w.id === this.activeWeaponId);
    const next = owned[(idx + dir + owned.length) % owned.length];
    this.selectWeapon(next.id);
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
    this.selectWeapon(weaponId);
    return true;
  }

  buyConsumable(consumableId) {
    const item = SHOP_CONSUMABLES.find((c) => c.id === consumableId);
    if (!item || this.points < item.cost) return false;
    if (item.id === 'medkit' && this.hp >= this.maxHp) return false;
    if (item.id === 'grenade_pack' && this.grenades >= 9) return false;
    this.points -= item.cost;
    item.apply(this);
    return true;
  }

  startReload(engine = null) {
    const w = this.getActiveWeapon();
    if (this.reloadTimer > 0 || this.ammo[w.id] >= w.magSize) return;
    this.reloadTimer = w.reloadTime;
    if (this.isPlayer && engine) engine.sound.playReload();
  }

  getEyeWorldPosition(out = new THREE.Vector3()) {
    out.copy(this.position);
    out.y += this.modelDef.eyeHeight + (this.rig ? this.rig.visual.position.y * this.modelDef.scale * 0.35 : 0);
    return out;
  }

  getCameraPivot(out = new THREE.Vector3()) {
    out.copy(this.position);
    // Keep third-person camera rock steady with just a tiny hint of bounce
    const hopOffset = this.rig ? this.rig.visual.position.y * this.modelDef.scale * 0.14 : 0;
    out.y += this.modelDef.eyeHeight + hopOffset;
    return out;
  }

  getMuzzleWorldPosition(out = new THREE.Vector3()) {
    if (this.weaponMesh) {
      this.rig.root.updateMatrixWorld(true);
      out.set(0, 0.06, 0.85);
      this.weaponMesh.localToWorld(out);
      return out;
    }
    return this.getEyeWorldPosition(out);
  }

  spawnAt(pos, yaw = 0) {
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.visualYaw = yaw;
    this.pitch = 0;
    this.hp = this.maxHp;
    this.alive = true;
    this.respawnTimer = 0;
    this.onGround = true;
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.smoothMove = 0;
    this.grenades = Math.max(this.grenades, 2);
    for (const w of WEAPON_LIST) {
      this.ammo[w.id] = w.magSize;
    }
    if (this.rig) {
      this.rig.root.visible = true;
      this.rig.root.position.copy(this.position);
      this.rig.root.rotation.y = this.visualYaw;
    }
  }

  update(dt, moveInput, terrain, engine) {
    if (!this.alive) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        engine.respawnSoldier(this);
      }
      return;
    }

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.grenadeCooldown = Math.max(0, this.grenadeCooldown - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt);

    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const w = this.getActiveWeapon();
        this.ammo[w.id] = w.magSize;
      }
    }

    // Inside a vehicle
    if (this.vehicle) {
      this.vehicle.positionSeatOccupant(this);
      this.moveRatio = 0;
      const inFirstPersonHeli = this.isPlayer && this.vehicle.type === 'helicopter';
      const hideForScope = this.isPlayer && engine.cameraRig && engine.cameraRig.isSniperScoped;
      this.rig.root.visible = !inFirstPersonHeli && !hideForScope;
      this.rig.root.position.copy(this.position);
      this.visualYaw = dampAngle(this.visualYaw, this.yaw, 24, dt);
      this.rig.root.rotation.y = this.visualYaw;

      const animState = {
        moveRatio: 0,
        smoothMove: this.smoothMove,
        onGround: true,
        inVehicle: true,
        animPhase: this.animPhase,
        velY: 0,
      };
      this.modelDef.motionProfile.animate(this.rig, animState, dt);
      this.smoothMove = animState.smoothMove;
      if (this.rig.rightArm) {
        this.rig.rightArm.rotation.x = -Math.PI * 0.44 - this.pitch * 0.65;
      }
      this._updateOverheadBar(engine.camera);
      return;
    }

    const hideForScope = this.isPlayer && engine.cameraRig && engine.cameraRig.isSniperScoped;
    this.rig.root.visible = !hideForScope;

    // Silky-smooth exponentially damped WASD movement
    const baseSpeed = 12.6 * this.modelDef.moveSpeedMultiplier;
    const sprintMul = moveInput.sprint ? 1.32 : 1.0;
    const maxSpeed = baseSpeed * sprintMul;

    const wishX = moveInput.x || 0;
    const wishZ = moveInput.z || 0;
    const wishLen = Math.hypot(wishX, wishZ);
    const nx = wishLen > 1e-4 ? wishX / wishLen : 0;
    const nz = wishLen > 1e-4 ? wishZ / wishLen : 0;

    const damping = this.onGround ? (wishLen > 0.05 ? 11.5 : 13.5) : 4.2;
    const blend = 1 - Math.exp(-damping * dt);
    this.velocity.x += (nx * maxSpeed - this.velocity.x) * blend;
    this.velocity.z += (nz * maxSpeed - this.velocity.z) * blend;

    const wasOnGround = this.onGround;
    let jumpedThisFrame = false;

    // Slightly exaggerated springy jump (distinct per character model!)
    if (moveInput.jump && this.onGround) {
      this.velocity.y = 13.8 * this.modelDef.jumpMultiplier;
      this.onGround = false;
      jumpedThisFrame = true;
      if (this.isPlayer) engine.sound.playHop(this.modelDef.hopSoundPitch, true);
      engine.effects.spawnHopDust(this.position);
    }

    // Gravity
    this.velocity.y -= 28.5 * dt;

    // Integrate
    this.position.x += this.velocity.x * dt;
    this.position.y += this.velocity.y * dt;
    this.position.z += this.velocity.z * dt;

    terrain.clampToWorld(this.position, 5);
    terrain.resolveObstacleCollision(this.position, this.modelDef.radius, this.position.y);

    // Smooth slope-snapping ground collision (eliminates clunkiness running down rolling hills!)
    const groundY = terrain.getHeight(this.position.x, this.position.z);
    if (this.position.y <= groundY) {
      this.position.y = groundY;
      if (this.velocity.y < -6) {
        engine.effects.spawnHopDust(this.position);
        if (this.isPlayer) engine.sound.playHop(this.modelDef.hopSoundPitch * 0.85, false);
      }
      this.velocity.y = 0;
      this.onGround = true;
    } else if (wasOnGround && !jumpedThisFrame && this.velocity.y <= 0 && this.position.y - groundY < 0.85) {
      // Stick smoothly to downhill slopes without flickering airborne
      this.position.y = groundY;
      this.velocity.y = 0;
      this.onGround = true;
    } else if (this.position.y > groundY + 0.2) {
      this.onGround = false;
    }

    // Sync mesh & smooth vertical hop locomotion
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.moveRatio = Math.min(1.25, horizSpeed / baseSpeed);

    const animState = {
      moveRatio: this.moveRatio,
      smoothMove: this.smoothMove,
      onGround: this.onGround,
      inVehicle: false,
      animPhase: this.animPhase,
      velY: this.velocity.y,
    };
    const landedHop = this.modelDef.motionProfile.animate(this.rig, animState, dt);
    this.animPhase = animState.animPhase;
    this.smoothMove = animState.smoothMove;

    if (landedHop && this.smoothMove > 0.35) {
      if (this.isPlayer) {
        engine.sound.playHop(this.modelDef.hopSoundPitch, false);
        engine.effects.spawnHopDust(this.position);
      } else if (Math.random() < 0.2) {
        engine.effects.spawnHopDust(this.position);
      }
    }

    if (this.rig.rightArm) {
      this.rig.rightArm.rotation.x = -Math.PI * 0.44 - this.pitch * 0.65;
    }

    this.visualYaw = dampAngle(this.visualYaw, this.yaw, this.isPlayer ? 22 : 12, dt);
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.visualYaw;

    this._updateOverheadBar(engine.camera);
  }

  _updateOverheadBar(camera) {
    if (!this.hpBarGroup || !this.hpBarFill) return;
    const ratio = Math.max(0.001, this.hp / this.maxHp);
    this.hpBarFill.scale.x = ratio;
    this.hpBarFill.position.x = -(1 - ratio) * 0.54;
    if (camera) {
      this.hpBarGroup.lookAt(camera.position);
    }
  }

  canShoot() {
    if (!this.alive || this.fireCooldown > 0 || this.reloadTimer > 0) return false;
    if (this.vehicle && this.vehicle.type === 'jeep' && this.seatIndex === 0) return false;
    if (this.vehicle && this.vehicle.type === 'helicopter') return false;
    return true;
  }

  fireAt(aimPoint, engine, isAiming = false, extraSpread = 0) {
    if (!this.canShoot()) return false;
    const w = this.getActiveWeapon();
    if (this.ammo[w.id] <= 0) {
      this.startReload(engine);
      return false;
    }

    this.ammo[w.id]--;
    this.fireCooldown = 1 / w.fireRate;
    if (this.ammo[w.id] === 0) {
      this.startReload(engine);
    }

    const muzzle = this.getMuzzleWorldPosition(new THREE.Vector3());
    // When scoped sniper, shoot directly from eye/camera axis for pixel-perfect hitscan!
    const isScoped = this.isPlayer && w.scoped && isAiming;
    const origin = isScoped ? engine.camera.position.clone() : muzzle;
    const baseDir = new THREE.Vector3().subVectors(aimPoint, origin).normalize();
    const spread = (isAiming ? w.adsSpread : w.spread) + extraSpread;

    if (w.kind === 'grenade_launcher') {
      const dir = baseDir.clone();
      dir.y += 0.16;
      dir.x += (Math.random() - 0.5) * spread;
      dir.z += (Math.random() - 0.5) * spread;
      dir.normalize();
      engine.projectiles.spawnExplosive({
        origin: muzzle,
        velocity: dir.multiplyScalar(w.projectileSpeed),
        owner: this,
        weaponName: w.name,
        damage: w.damage,
        blastRadius: w.blastRadius,
        fuse: 3.0,
        explodeOnImpact: true,
        color: 0xf59e0b,
        radius: 0.24,
      });
    } else {
      // Instant HITSCAN for all guns!
      for (let p = 0; p < w.pellets; p++) {
        const dir = baseDir.clone();
        dir.x += (Math.random() - 0.5) * spread * 2;
        dir.y += (Math.random() - 0.5) * spread * 2;
        dir.z += (Math.random() - 0.5) * spread * 2;
        dir.normalize();
        engine.projectiles.fireHitscan({
          origin,
          direction: dir,
          maxRange: w.id === 'sniper' ? 300 : 210,
          damage: w.damage,
          owner: this,
          weaponName: w.name,
          color: w.id === 'sniper' ? 0xfef08a : this.team === 'blue' ? 0x93c5fd : 0xfca5a5,
          engine,
        });
      }
    }

    if (this.isPlayer) {
      engine.sound.playShot(w.id, 0.28);
      engine.cameraRig.addShake(
        w.id === 'sniper' ? 0.26 : w.id === 'grenade_launcher' ? 0.26 : w.id === 'shotgun' ? 0.22 : 0.05
      );
    } else if (engine.player) {
      const dist = this.position.distanceTo(engine.player.position);
      if (dist < 75) {
        engine.sound.playShot(w.id, 0.14 * (1 - dist / 75));
      }
    }

    return true;
  }

  throwGrenade(aimDir, engine) {
    if (!this.alive || this.grenades <= 0 || this.grenadeCooldown > 0) return false;
    if (this.vehicle && this.seatIndex === 0) return false;
    this.grenades--;
    this.grenadeCooldown = 0.75;

    const origin = this.getEyeWorldPosition(new THREE.Vector3());
    origin.addScaledVector(aimDir, 0.8);
    const vel = aimDir.clone().multiplyScalar(25);
    vel.y += 7.5;
    if (this.vehicle && this.vehicle.velocity) {
      vel.add(this.vehicle.velocity);
    }

    engine.projectiles.spawnExplosive({
      origin,
      velocity: vel,
      owner: this,
      weaponName: 'Frag Grenade',
      damage: 85,
      blastRadius: 7.8,
      fuse: 1.75,
      explodeOnImpact: false,
      color: 0x22c55e,
      radius: 0.22,
    });

    if (this.isPlayer) engine.sound.playGrenadeThrow();
    return true;
  }

  takeDamage(amount, attacker, weaponName, knockback, engine) {
    if (!this.alive) return;
    this.hp -= amount;
    this.hitFlash = 0.16;

    if (knockback && !this.vehicle) {
      this.velocity.add(knockback);
      if (knockback.y > 2) this.onGround = false;
    }

    if (this.isPlayer) {
      engine.hud.flashDamage();
      engine.cameraRig.addShake(0.2);
    }

    const willDie = this.hp <= 0;
    if (attacker && attacker.isPlayer && attacker !== this) {
      engine.sound.playHit(willDie);
      engine.hud.showHitmarker();
    }

    if (willDie) {
      this.die(attacker, weaponName, engine);
    }
  }

  die(attacker, weaponName, engine) {
    this.alive = false;
    this.hp = 0;
    this.deaths++;
    this.respawnTimer = 3.0;

    if (this.vehicle) {
      this.vehicle.removeOccupant(this);
    }

    if (this.rig) {
      this.rig.root.visible = false;
    }

    engine.effects.spawnExplosion(
      this.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
      3.5,
      this.team === 'blue' ? 0x3b82f6 : 0xef4444
    );

    if (attacker && attacker !== this && attacker.team !== this.team) {
      attacker.kills++;
      const pts = 100;
      attacker.points += pts;
      if (attacker.isPlayer) {
        engine.hud.showBanner(`ELIMINATED ${this.name} (+${pts} PTS)`, 1.7);
      }
      engine.hud.addKillFeed(attacker.name, attacker.team, this.name, this.team, weaponName);
    } else {
      engine.hud.addKillFeed(this.name, this.team, this.name, this.team, weaponName || 'Blast');
    }

    if (engine.mode && typeof engine.mode.onSoldierKilled === 'function') {
      engine.mode.onSoldierKilled(this, attacker);
    }
  }

  dispose() {
    if (this.rig) {
      this.scene.remove(this.rig.root);
    }
  }
}
