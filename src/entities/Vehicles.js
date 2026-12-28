import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function dampAngle(current, target, lambda, dt) {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

class BaseVehicle {
  constructor({ id, type, team, spawnPos, spawnYaw, maxHp, maxArmor, hitRadius, seatCount, scene }) {
    this.id = id;
    this.type = type;
    this.team = team;
    this.scene = scene;
    this.spawnPos = spawnPos.clone();
    this.spawnYaw = spawnYaw;
    this.position = spawnPos.clone();
    this.velocity = new THREE.Vector3();
    this.yaw = spawnYaw;
    this.pitch = 0;
    this.roll = 0;

    this.maxHp = maxHp;
    this.hp = maxHp;
    this.maxArmor = maxArmor;
    this.armor = maxArmor;
    this.alive = true;
    this.respawnTimer = 0;
    this.hitRadius = hitRadius;
    this.occupants = new Array(seatCount).fill(null);

    this.mesh = new THREE.Group();
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw;
    this.scene.add(this.mesh);
  }

  getCenter() {
    return new THREE.Vector3(this.position.x, this.position.y + 1.55, this.position.z);
  }

  hasEnemyOccupant(team) {
    return this.occupants.some((o) => o && o.team !== team);
  }

  hasOpenSeat() {
    return this.occupants.some((o) => o === null);
  }

  hasOpenRearSeat() {
    for (let i = 1; i < this.occupants.length; i++) {
      if (this.occupants[i] === null) return true;
    }
    return false;
  }

  addOccupant(soldier, preferDriver = true) {
    if (!this.alive || !soldier.alive || soldier.vehicle) return false;
    if (this.hasEnemyOccupant(soldier.team)) return false;

    let seat = -1;
    if (preferDriver && this.occupants[0] === null) {
      seat = 0;
    } else {
      for (let i = 1; i < this.occupants.length; i++) {
        if (this.occupants[i] === null) {
          seat = i;
          break;
        }
      }
      if (seat === -1 && this.occupants[0] === null) {
        seat = 0;
      }
    }

    if (seat === -1) return false;
    this.occupants[seat] = soldier;
    soldier.vehicle = this;
    soldier.seatIndex = seat;
    soldier.velocity.set(0, 0, 0);
    return true;
  }

  switchSeat(soldier) {
    if (soldier.vehicle !== this) return false;
    const cur = soldier.seatIndex;
    for (let offset = 1; offset < this.occupants.length; offset++) {
      const next = (cur + offset) % this.occupants.length;
      if (this.occupants[next] === null) {
        this.occupants[cur] = null;
        this.occupants[next] = soldier;
        soldier.seatIndex = next;
        return true;
      }
    }
    return false;
  }

  removeOccupant(soldier) {
    if (soldier.vehicle !== this) return;
    const seat = soldier.seatIndex;
    if (seat >= 0 && this.occupants[seat] === soldier) {
      this.occupants[seat] = null;
    }
    soldier.vehicle = null;
    soldier.seatIndex = -1;
    const sideAngle = this.yaw + (seat === 0 ? Math.PI / 2 : -Math.PI / 2);
    soldier.position.set(
      this.position.x + Math.sin(sideAngle) * 3.2,
      this.position.y + 1.0,
      this.position.z + Math.cos(sideAngle) * 3.2
    );
    soldier.velocity.set(0, 4.0, 0);
    soldier.onGround = false;
    if (soldier.rig) soldier.rig.root.visible = true;
  }

  /**
   * Vehicle Armor absorbs incoming fire first (with ballistic damage reduction against bullets!),
   * and triggers metallic hull clanks + red warning flash for occupants!
   */
  takeDamage(amount, attacker, weaponName, engine, isExplosive = false) {
    if (!this.alive) return;

    let remaining = amount;
    if (this.armor > 0) {
      // Armor reduces bullet damage by 45%; explosives hit armor hard!
      const effective = isExplosive ? remaining : remaining * 0.55;
      const absorbed = Math.min(this.armor, effective);
      this.armor -= absorbed;
      remaining = Math.max(0, effective - absorbed);
    }

    if (remaining > 0) {
      this.hp -= remaining;
    }

    const playerInside = this.occupants.some((o) => o && o.isPlayer);
    if (playerInside) {
      // Unmistakable metallic hull clank when your helicopter or armored jeep takes fire!
      engine.sound.playMetalClank(this.type === 'helicopter' ? 0.52 : 0.36);
      engine.hud.flashDamage(this.armor > 0 ? 'armor' : 'red');
      engine.cameraRig.addShake(this.type === 'helicopter' ? 0.16 : 0.22);
    } else if (this.type === 'helicopter' && engine.player && this.position.distanceTo(engine.player.position) < 70) {
      engine.sound.playMetalClank(0.24 * (1 - this.position.distanceTo(engine.player.position) / 70));
    }

    if (attacker && attacker.isPlayer) {
      engine.sound.playHit(this.hp <= 0, this.armor > 0);
      engine.hud.showHitmarker(this.armor > 0 ? 'shield' : 'hp');
    }

    if (this.hp <= 0) {
      this.destroy(attacker, weaponName, engine);
    }
  }

  destroy(attacker, weaponName, engine) {
    this.alive = false;
    this.hp = 0;
    this.armor = 0;
    this.respawnTimer = this.type === 'helicopter' ? 11 : 9;
    this.mesh.visible = false;

    engine.effects.spawnExplosion(this.getCenter(), 9.0, 0xf97316);
    if (engine.player && this.position.distanceTo(engine.player.position) < 130) {
      engine.sound.playExplosion(0.55);
    }

    for (let i = 0; i < this.occupants.length; i++) {
      const occ = this.occupants[i];
      if (!occ) continue;
      this.removeOccupant(occ);
      occ.takeDamage(70, attacker, weaponName || `${this.type} Blast`, new THREE.Vector3(0, 9, 0), engine);
    }
  }

  respawn(terrain) {
    this.alive = true;
    this.hp = this.maxHp;
    this.armor = this.maxArmor;
    this.position.copy(this.spawnPos);
    this.position.y = terrain.getHeight(this.spawnPos.x, this.spawnPos.z) + 0.35;
    this.velocity.set(0, 0, 0);
    this.yaw = this.spawnYaw;
    this.pitch = 0;
    this.roll = 0;
    this.mesh.visible = true;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(0, this.yaw, 0);
  }

  dispose() {
    this.scene.remove(this.mesh);
  }
}

/**
 * Realistic Tactical Humvee / Military Light Tactical Vehicle (Jeep):
 * - Wide low-slung military stance, sloped louvered hood, armored doors,
 *   brush guard, suspension axles, multi-spoke off-road wheels, full roll cage,
 *   rear spare wheel, and open rear 360° gunner flatbed.
 */
export class JeepVehicle extends BaseVehicle {
  constructor({ id, team, spawnPos, spawnYaw, scene }) {
    super({
      id,
      type: 'jeep',
      team,
      spawnPos,
      spawnYaw,
      maxHp: 320,
      maxArmor: 160,
      hitRadius: 2.7,
      seatCount: 3,
      scene,
    });
    this.speed = 0;
    this.throttle = 0;
    this.steer = 0;
    this.smoothSteer = 0;
    this.brake = false;
    this.wheels = [];
    this.frontWheelPivots = [];
    this._seatOffsets = [
      new THREE.Vector3(-0.62, 0.94, 0.32),
      new THREE.Vector3(-0.6, 1.08, -1.35),
      new THREE.Vector3(0.6, 1.08, -1.35),
    ];
    this._buildMesh();
  }

  _buildMesh() {
    const teamHex = this.team === 'blue' ? 0x2563eb : 0xb91c1c;
    const bodyHex = this.team === 'blue' ? 0x3b4d5e : 0x5c3734;
    const armorMat = new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.6, metalness: 0.22 });
    const accentMat = new THREE.MeshStandardMaterial({ color: teamHex, roughness: 0.48, metalness: 0.16 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1b222a, roughness: 0.68, metalness: 0.35 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.35, metalness: 0.7 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x14171b, roughness: 0.92 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x2e3640, roughness: 0.8 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.34,
      roughness: 0.12,
      metalness: 0.3,
    });

    // Steel ladder frame & front/rear axles
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.28, 4.9), darkMat);
    frame.position.set(0, 0.56, 0);
    this.mesh.add(frame);

    for (const az of [1.62, -1.58]) {
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 2.7, 8).rotateZ(Math.PI / 2), darkMat);
      axle.position.set(0, 0.58, az);
      this.mesh.add(axle);
    }

    // Wide Humvee-style lower hull & flared wheel-well sponsons
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.58, 5.15), armorMat);
    lowerBody.position.set(0, 0.92, 0);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    this.mesh.add(lowerBody);

    // Team identification stripe
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.12, 4.7), accentMat);
    stripe.position.set(0, 1.04, -0.05);
    this.mesh.add(stripe);

    // Sloped wide Humvee hood + louvered vent grille
    const hoodMain = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.44, 1.78), armorMat);
    hoodMain.position.set(0, 1.32, 1.62);
    hoodMain.rotation.x = 0.08;
    hoodMain.castShadow = true;
    this.mesh.add(hoodMain);

    const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.52), darkMat);
    hoodVent.position.set(0, 1.56, 1.65);
    hoodVent.rotation.x = 0.08;
    this.mesh.add(hoodVent);

    // Recessed military 7-slot grille + brush guard + tow hooks
    const grilleBack = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.48, 0.12), darkMat);
    grilleBack.position.set(0, 1.24, 2.52);
    this.mesh.add(grilleBack);
    for (let s = -3; s <= 3; s++) {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.16), steelMat);
      slot.position.set(s * 0.23, 1.24, 2.55);
      this.mesh.add(slot);
    }

    const hlMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
    for (const sx of [-1.06, 1.06]) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.14), darkMat);
      housing.position.set(sx, 1.26, 2.51);
      const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 12).rotateX(Math.PI / 2), hlMat);
      bulb.position.set(sx, 1.26, 2.55);
      this.mesh.add(housing, bulb);
    }

    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.26, 0.3), darkMat);
    bumper.position.set(0, 0.84, 2.68);
    const guardTop = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 1.95, 8).rotateZ(Math.PI / 2), darkMat);
    guardTop.position.set(0, 1.44, 2.75);
    for (const sx of [-0.94, 0.94]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.64, 8), darkMat);
      post.position.set(sx, 1.14, 2.74);
      this.mesh.add(post);
    }
    this.mesh.add(bumper, guardTop);

    // Sloped split armored windshield + side mirrors
    const wsGroup = new THREE.Group();
    wsGroup.position.set(0, 1.54, 0.88);
    wsGroup.rotation.x = -0.26;
    const wsFrameT = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.12, 0.12), armorMat);
    wsFrameT.position.set(0, 0.9, 0);
    const wsPillarC = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.92, 0.1), armorMat);
    wsPillarC.position.set(0, 0.45, 0);
    for (const sx of [-1.18, 1.18]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.92, 0.12), armorMat);
      p.position.set(sx, 0.45, 0);
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.24, 0.08), darkMat);
      mirror.position.set(sx * 1.15, 0.34, 0.06);
      wsGroup.add(p, mirror);
    }
    const wsGlass = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.82, 0.05), glassMat);
    wsGlass.position.set(0, 0.45, 0);
    wsGroup.add(wsFrameT, wsPillarC, wsGlass);
    this.mesh.add(wsGroup);

    // Cab doors (low cut), dashboard, steering wheel, seats, roll cage
    const dash = new THREE.Mesh(new THREE.BoxGeometry(2.28, 0.36, 0.48), darkMat);
    dash.position.set(0, 1.32, 0.68);
    const sw = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 8, 14), darkMat);
    sw.position.set(-0.62, 1.48, 0.5);
    sw.rotation.x = 0.5;
    this.mesh.add(dash, sw);

    for (const sx of [-0.62, 0.62]) {
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.72, 0.16), seatMat);
      back.position.set(sx, 1.42, -0.04);
      back.rotation.x = -0.14;
      this.mesh.add(back);
    }

    // Full tubular tactical roll cage over cab
    const cageL = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 1.24, 8), darkMat);
    cageL.position.set(-1.18, 1.82, -0.32);
    const cageR = cageL.clone();
    cageR.position.x = 1.18;
    const cageTop = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 2.42, 8).rotateZ(Math.PI / 2), darkMat);
    cageTop.position.set(0, 2.42, -0.32);
    for (const sx of [-1.18, 1.18]) {
      const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 1.06, 8).rotateX(Math.PI / 2), darkMat);
      topRail.position.set(sx, 2.42, 0.18);
      this.mesh.add(topRail);
    }
    this.mesh.add(cageL, cageR, cageTop);

    // Open rear combat bed (roomy for 2 gunners spinning 360°!)
    const bedDeck = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.1, 2.25), darkMat);
    bedDeck.position.set(0, 1.22, -1.38);
    for (const sx of [-1.25, 1.25]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.5, 2.3), armorMat);
      side.position.set(sx, 1.42, -1.38);
      this.mesh.add(side);
    }
    const tailgate = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.54, 0.18), armorMat);
    tailgate.position.set(0, 1.42, -2.52);
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.24, 0.26), darkMat);
    rearBumper.position.set(0, 0.84, -2.66);
    const ammoCrate = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.34, 0.44), new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.78 }));
    ammoCrate.position.set(0, 1.42, -0.62);
    this.mesh.add(bedDeck, tailgate, rearBumper, ammoCrate);

    // Taillights & rear spare tire
    const tlMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    for (const sx of [-1.06, 1.06]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.08), tlMat);
      tl.position.set(sx, 1.28, -2.62);
      this.mesh.add(tl);
    }
    const spare = this._createOffroadWheel(tireMat, steelMat, darkMat);
    spare.rotation.y = Math.PI / 2;
    spare.scale.setScalar(0.84);
    spare.position.set(0, 1.38, -2.82);
    this.mesh.add(spare);

    // 4 hefty off-road wheels
    const wheelSpecs = [
      { pos: [-1.42, 0.62, 1.62], front: true },
      { pos: [1.42, 0.62, 1.62], front: true },
      { pos: [-1.42, 0.62, -1.58], front: false },
      { pos: [1.42, 0.62, -1.58], front: false },
    ];
    for (const spec of wheelSpecs) {
      const pivot = new THREE.Group();
      pivot.position.set(...spec.pos);
      const wheel = this._createOffroadWheel(tireMat, steelMat, darkMat);
      pivot.add(wheel);
      this.mesh.add(pivot);
      this.wheels.push(wheel);
      if (spec.front) this.frontWheelPivots.push(pivot);
    }
  }

  _createOffroadWheel(tireMat, rimMat, hubMat) {
    const g = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.48, 18).rotateZ(Math.PI / 2), tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.51, 12).rotateZ(Math.PI / 2), rimMat);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.54, 8).rotateZ(Math.PI / 2), hubMat);
    // Lug spokes so wheel rotation is clearly visible!
    const spoke1 = new THREE.Mesh(new THREE.BoxGeometry(0.53, 0.56, 0.08), hubMat);
    const spoke2 = new THREE.Mesh(new THREE.BoxGeometry(0.53, 0.08, 0.56), hubMat);
    g.add(tire, rim, hub, spoke1, spoke2);
    return g;
  }

  setDriveInput(throttle, steer, brake) {
    this.throttle = throttle;
    this.steer = steer;
    this.brake = brake;
  }

  isNearRearBed(worldPos) {
    const local = worldPos.clone().sub(this.position);
    local.applyAxisAngle(UP, -this.yaw);
    return local.z < -0.15;
  }

  positionSeatOccupant(soldier) {
    const offset = this._seatOffsets[soldier.seatIndex] || this._seatOffsets[0];
    const worldPos = offset.clone().applyQuaternion(this.mesh.quaternion).add(this.position);
    soldier.position.copy(worldPos);
    if (soldier.seatIndex === 0) {
      soldier.yaw = this.yaw;
    }
  }

  update(dt, terrain, engine) {
    if (!this.alive) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) this.respawn(terrain);
      return;
    }

    const hasDriver = Boolean(this.occupants[0]);
    if (!hasDriver) {
      this.throttle = 0;
      this.steer = 0;
      this.brake = true;
    }

    this.smoothSteer = damp(this.smoothSteer, this.steer, 9.5, dt);

    const maxForward = 23;
    const maxReverse = -10;
    const accel = 20;

    if (this.brake) {
      this.speed = damp(this.speed, 0, 5.8, dt);
    } else if (Math.abs(this.throttle) > 0.05) {
      this.speed += this.throttle * accel * dt;
      this.speed = Math.max(maxReverse, Math.min(maxForward, this.speed));
    } else {
      this.speed = damp(this.speed, 0, 2.2, dt);
    }

    if (Math.abs(this.speed) > 0.4) {
      const turnDir = this.speed >= 0 ? 1 : -1;
      const steerFactor = Math.min(1, Math.abs(this.speed) / 8);
      this.yaw += this.smoothSteer * turnDir * 2.0 * steerFactor * dt;
    }

    const forwardX = Math.sin(this.yaw);
    const forwardZ = Math.cos(this.yaw);
    this.velocity.set(forwardX * this.speed, 0, forwardZ * this.speed);

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    terrain.clampToWorld(this.position, 6);

    const beforeX = this.position.x;
    const beforeZ = this.position.z;
    terrain.resolveObstacleCollision(this.position, 2.3, this.position.y + 1.0);
    if (Math.hypot(this.position.x - beforeX, this.position.z - beforeZ) > 0.05) {
      this.speed *= 0.45;
    }

    if (Math.abs(this.speed) > 11 && this.occupants[0]) {
      const driver = this.occupants[0];
      for (const s of engine.soldiers) {
        if (!s.alive || s.vehicle || s.team === driver.team) continue;
        if (s.position.distanceTo(this.position) < 2.7) {
          const kb = new THREE.Vector3(forwardX * 13, 8, forwardZ * 13);
          s.takeDamage(55, driver, 'Jeep Ram', kb, engine);
        }
      }
    }

    const groundY = terrain.getHeight(this.position.x, this.position.z);
    this.position.y = damp(this.position.y, groundY + 0.05, 22, dt);
    this.mesh.position.copy(this.position);

    const normal = terrain.getNormal(this.position.x, this.position.z, new THREE.Vector3());
    const yawQuat = new THREE.Quaternion().setFromAxisAngle(UP, this.yaw);
    const tiltQuat = new THREE.Quaternion().setFromUnitVectors(UP, normal);
    const targetQuat = tiltQuat.multiply(yawQuat);
    this.mesh.quaternion.slerp(targetQuat, 1 - Math.exp(-9.5 * dt));

    for (const w of this.wheels) w.rotation.x += this.speed * dt * 1.4;
    for (const p of this.frontWheelPivots) p.rotation.y = this.smoothSteer * 0.42;

    this.throttle = 0;
    this.steer = 0;
    this.brake = false;
  }
}

/**
 * Realistic Attack Gunship Helicopter (Apache-inspired):
 * - Sleek beveled fuselage, tandem cockpit canopy, dual turbine nacelles with intakes/exhausts,
 *   swept stub wings with 7-tube missile pods, tapered tail boom with vertical swept fin & tailplane,
 *   4-blade rotor + swashplate, FLIR sensor turret, and chin rotary cannon.
 * - Armor layer (240 Armor + 380 Hull) + metallic clanks when damaged!
 * - Space = Ascend, Ctrl = Descend, [V] = Engage/Exit Hover or Orbit FLIR Minigun Cam, [H] = Toggle Hover/Orbit.
 * - Fires real 3D MISSILE rockets (not balls!) and instant HITSCAN rotary minigun!
 */
export class HelicopterVehicle extends BaseVehicle {
  constructor({ id, team, spawnPos, spawnYaw, scene }) {
    super({
      id,
      type: 'helicopter',
      team,
      spawnPos,
      spawnYaw,
      maxHp: 380,
      maxArmor: 240,
      hitRadius: 3.6,
      seatCount: 1,
      scene,
    });

    this.rotorSpeed = 2.0;
    this.mainRotor = null;
    this.tailRotor = null;
    this.minigunGroup = null;
    this.minigunBarrel = null;

    this.chaingunCooldown = 0;
    this.rocketCooldown = 0;
    this.altitudeAGL = 0;

    this.flightState = 'free'; // 'free' | 'select_orbit' | 'hover' | 'orbit'
    this.gunnerModePref = 'hover';
    this.targetYaw = spawnYaw;
    this.targetPitch = 0;
    this.visualPitch = 0;
    this.visualRoll = 0;
    this.hoverAltitude = 26;

    this.orbitCenter = new THREE.Vector3();
    this.orbitRadius = 40;
    this.orbitAltitude = 30;
    this.orbitAngle = 0;
    this.orbitDirection = 1;

    this.turretYaw = spawnYaw;
    this.turretPitch = -0.32;
    this.scopeBlend = 0;

    this.inputForward = 0;
    this.inputStrafe = 0;
    this.inputLift = 0;

    // Cockpit eye cleanly behind windshield; FLIR camera cleanly forward/under nose (never blocked by gun!)
    this._cockpitLocal = new THREE.Vector3(0, 2.02, 1.38);
    this._gunnerCamLocal = new THREE.Vector3(0, 0.55, 4.1);

    this._buildMesh();
    this._buildOrbitMarker();
  }

  _buildMesh() {
    const teamHex = this.team === 'blue' ? 0x2563eb : 0xb91c1c;
    const hullHex = this.team === 'blue' ? 0x334658 : 0x573434;
    const hullMat = new THREE.MeshStandardMaterial({ color: hullHex, roughness: 0.48, metalness: 0.28 });
    const accentMat = new THREE.MeshStandardMaterial({ color: teamHex, roughness: 0.44, metalness: 0.22 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a222b, roughness: 0.62, metalness: 0.42 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.72 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.22,
      roughness: 0.1,
      metalness: 0.3,
      side: THREE.DoubleSide,
    });
    const mfdMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });

    // Sculpted Apache-style central fuselage behind cockpit
    const midHull = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 1.25, 3.6, 8).rotateX(Math.PI / 2), hullMat);
    midHull.scale.set(0.92, 0.96, 1.0);
    midHull.position.set(0, 1.78, -1.1);
    midHull.castShadow = true;
    this.mesh.add(midHull);

    // Side avionics cheek sponsons (signature Apache silhouette!)
    for (const sx of [-1.02, 1.02]) {
      const sponson = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 3.2), accentMat);
      sponson.position.set(sx, 1.22, 0.4);
      sponson.castShadow = true;
      const sponsonTip = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.9, 6).rotateX(Math.PI / 2), hullMat);
      sponsonTip.position.set(sx, 1.22, 2.42);
      this.mesh.add(sponson, sponsonTip);
    }

    // Dual turbine engine cowlings on upper flanks + intakes & exhaust nozzles
    for (const sx of [-0.82, 0.82]) {
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 2.4, 12).rotateX(Math.PI / 2), darkMat);
      eng.position.set(sx, 2.38, -0.85);
      eng.castShadow = true;
      const intake = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.32, 10).rotateX(Math.PI / 2), steelMat);
      intake.position.set(sx, 2.38, 0.46);
      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.52, 10).rotateX(Math.PI / 2), steelMat);
      exhaust.position.set(sx, 2.34, -2.22);
      this.mesh.add(eng, intake, exhaust);
    }

    // Narrow aerodynamic cockpit tub + sloped nosecone + FLIR target sensor ball!
    const cockpitFloor = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.46, 2.85), hullMat);
    cockpitFloor.position.set(0, 1.05, 1.55);
    cockpitFloor.castShadow = true;
    this.mesh.add(cockpitFloor);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.84, 1.95, 8).rotateX(Math.PI / 2), hullMat);
    nose.scale.set(0.95, 0.54, 1.0);
    nose.position.set(0, 1.18, 3.65);
    nose.castShadow = true;
    this.mesh.add(nose);

    // Front FLIR / targeting optical sensor turret (where the green FLIR cam looks out from!)
    const flirBall = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), darkMat);
    flirBall.position.set(0, 1.12, 4.45);
    const flirLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.08, 12).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x22c55e })
    );
    flirLens.position.set(0, 1.12, 4.7);
    this.mesh.add(flirBall, flirLens);

    // Cockpit dashboard & glowing MFDs (visible in 1st-person cockpit view)
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.32, 0.65), darkMat);
    dash.position.set(0, 1.42, 2.38);
    const mfdL = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.04), mfdMat);
    mfdL.position.set(-0.3, 1.48, 2.04);
    const mfdR = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.04), mfdMat);
    mfdR.position.set(0.3, 1.48, 2.04);
    this.mesh.add(dash, mfdL, mfdR);

    // Sleek angled Apache flat-pane armored canopy struts
    const strutGeo = new THREE.CylinderGeometry(0.038, 0.038, 1.55, 8);
    for (const sx of [-0.78, 0.78]) {
      const pF = new THREE.Mesh(strutGeo, darkMat);
      pF.position.set(sx, 2.08, 2.35);
      pF.rotation.x = -0.48;
      const pM = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 1.18, 8), darkMat);
      pM.position.set(sx, 2.06, 0.88);
      this.mesh.add(pF, pM);
    }
    const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 1.62, 8).rotateZ(Math.PI / 2), darkMat);
    topBar.position.set(0, 2.66, 2.02);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.18, 2.25), hullMat);
    roof.position.set(0, 2.7, 0.85);
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.52, 1.32, 0.04), glassMat);
    windshield.position.set(0, 2.08, 2.35);
    windshield.rotation.x = -0.48;
    this.mesh.add(topBar, roof, windshield);

    // Under-belly rotary chin gun (hidden automatically during FLIR gunner cam so it never blocks view!)
    this.minigunGroup = new THREE.Group();
    const chinMount = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), darkMat);
    chinMount.position.set(0, 0.72, 2.25);
    this.minigunGroup.add(chinMount);

    this.minigunBarrel = new THREE.Group();
    this.minigunBarrel.position.set(0, 0.66, 2.72);
    for (let b = 0; b < 4; b++) {
      const ang = (b / 4) * Math.PI * 2;
      const brl = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.05, 6).rotateX(Math.PI / 2), steelMat);
      brl.position.set(Math.cos(ang) * 0.068, Math.sin(ang) * 0.068, 0.25);
      this.minigunBarrel.add(brl);
    }
    this.minigunGroup.add(this.minigunBarrel);
    this.mesh.add(this.minigunGroup);

    // Swept attack stub wings + 4 ordnance pylons + 7-tube missile pods!
    for (const sx of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.14, 1.15), hullMat);
      wing.position.set(sx * 1.88, 1.56, -0.05);
      wing.rotation.z = -sx * 0.1; // subtle anhedral droop
      wing.castShadow = true;
      this.mesh.add(wing);

      // Outer missile pod
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.55, 12).rotateX(Math.PI / 2), darkMat);
      pod.position.set(sx * 2.42, 1.24, 0.12);
      pod.castShadow = true;
      const podRing = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 12).rotateX(Math.PI / 2), accentMat);
      podRing.position.set(sx * 2.42, 1.24, 0.52);
      const navLight = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 8, 8),
        new THREE.MeshBasicMaterial({ color: sx < 0 ? 0xef4444 : 0x22c55e })
      );
      navLight.position.set(sx * 3.08, 1.46, -0.05);
      this.mesh.add(pod, podRing, navLight);
    }

    // Long tapered aerodynamic tail boom + horizontal stabilator + swept vertical tail fin!
    const tailBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.62, 6.2, 10).rotateX(Math.PI / 2), hullMat);
    tailBoom.position.set(0, 1.88, -5.6);
    tailBoom.castShadow = true;
    this.mesh.add(tailBoom);

    const hStab = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.1, 0.68), accentMat);
    hStab.position.set(0, 1.88, -7.8);
    this.mesh.add(hStab);

    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.25, 1.25), hullMat);
    tailFin.position.set(0, 2.82, -8.55);
    tailFin.rotation.x = 0.34;
    tailFin.castShadow = true;
    const finStripe = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.45, 1.15), accentMat);
    finStripe.position.set(0, 3.2, -8.7);
    finStripe.rotation.x = 0.34;
    this.mesh.add(tailFin, finStripe);

    // Landing gear skids + crossbars
    const skidGeo = new THREE.CylinderGeometry(0.07, 0.07, 4.9, 8).rotateX(Math.PI / 2);
    for (const sx of [-1.26, 1.26]) {
      const skid = new THREE.Mesh(skidGeo, darkMat);
      skid.position.set(sx, 0.14, 0.35);
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.78, 8).rotateX(-0.7), darkMat);
      tip.position.set(sx, 0.38, 3.04);
      this.mesh.add(skid, tip);
      for (const sz of [-0.85, 1.35]) {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.05, 8), steelMat);
        strut.position.set(sx * 0.88, 0.6, sz);
        strut.rotation.z = sx < 0 ? -0.26 : 0.26;
        this.mesh.add(strut);
      }
    }

    // Main Rotor Mast + Swashplate + 4 Sleek Tapered Blades
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 0.72, 10), steelMat);
    mast.position.set(0, 3.08, -0.05);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.18, 12), darkMat);
    hub.position.set(0, 3.44, -0.05);
    this.mesh.add(mast, hub);

    this.mainRotor = new THREE.Group();
    this.mainRotor.position.set(0, 3.5, -0.05);
    const bladeGeo = new THREE.BoxGeometry(10.8, 0.04, 0.34);
    const b1 = new THREE.Mesh(bladeGeo, darkMat);
    const b2 = new THREE.Mesh(bladeGeo, darkMat);
    b2.rotation.y = Math.PI / 2;
    this.mainRotor.add(b1, b2);
    this.mesh.add(this.mainRotor);

    // 4-blade Tail Rotor on side of swept fin
    this.tailRotor = new THREE.Group();
    this.tailRotor.position.set(0.28, 3.05, -8.7);
    const tb1 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.85, 0.14), darkMat);
    const tb2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 1.85), darkMat);
    this.tailRotor.add(tb1, tb2);
    this.mesh.add(this.tailRotor);
  }

  _buildOrbitMarker() {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(4.8, 6.2, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    const inner = new THREE.Mesh(
      new THREE.RingGeometry(1.2, 1.8, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 52, 10),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.22 })
    );
    beam.position.y = 26;
    g.add(ring, inner, beam);
    g.visible = false;
    this.scene.add(g);
    this.orbitMarker = g;
  }

  getCockpitWorldPos(out = new THREE.Vector3()) {
    this.mesh.updateMatrixWorld(true);
    out.copy(this._cockpitLocal);
    this.mesh.localToWorld(out);
    return out;
  }

  getGunnerCamWorldPos(out = new THREE.Vector3()) {
    this.mesh.updateMatrixWorld(true);
    out.copy(this._gunnerCamLocal);
    this.mesh.localToWorld(out);
    return out;
  }

  isScopedGunnerActive() {
    return this.flightState === 'hover' || this.flightState === 'orbit';
  }

  toggleGunnerModePref(engine) {
    this.gunnerModePref = this.gunnerModePref === 'hover' ? 'orbit' : 'hover';
    if (engine) engine.sound.playVehicleToggle(this.gunnerModePref === 'orbit');

    if (this.flightState === 'hover' && this.gunnerModePref === 'orbit') {
      this.flightState = 'select_orbit';
      this.orbitMarker.visible = true;
    } else if ((this.flightState === 'orbit' || this.flightState === 'select_orbit') && this.gunnerModePref === 'hover') {
      this.orbitMarker.visible = false;
      this.enterHover();
    }
    return this.gunnerModePref;
  }

  handleGunnerCamToggle(terrain, engine) {
    if (this.flightState === 'free') {
      if (this.gunnerModePref === 'hover') {
        this.enterHover();
        if (engine) engine.sound.playVehicleToggle(true);
        return 'FLIR MINIGUN CAM (HOVER) — [V] EXIT | [H] SWITCH TO ORBIT';
      } else {
        this.flightState = 'select_orbit';
        this.hoverAltitude = Math.max(18, this.altitudeAGL);
        this.orbitMarker.visible = true;
        if (engine) engine.sound.playVehicleToggle(true);
        return 'SELECT ORBIT TARGET: AIM & CLICK (OR PRESS [V]) TO LOCK ORBIT';
      }
    }

    if (this.flightState === 'select_orbit') {
      return this.confirmOrbitTarget(terrain, engine);
    }

    this.exitGunnerMode(engine);
    return 'FREE FLIGHT MODE — [SPC/CTRL] ALT | [V] FLIR ' + this.gunnerModePref.toUpperCase();
  }

  enterHover() {
    this.flightState = 'hover';
    this.orbitMarker.visible = false;
    this.hoverAltitude = Math.max(14, this.altitudeAGL);
    this.turretYaw = this.yaw;
    this.turretPitch = Math.max(-0.9, Math.min(-0.18, -this.pitch - 0.15));
  }

  confirmOrbitTarget(terrain, engine) {
    this.orbitCenter.copy(this.orbitMarker.position);
    this.orbitMarker.visible = true;
    this.orbitRadius = 40;
    this.orbitAltitude = Math.max(26, this.altitudeAGL);
    this.orbitAngle = Math.atan2(
      this.position.x - this.orbitCenter.x,
      this.position.z - this.orbitCenter.z
    );
    this.flightState = 'orbit';

    const toTarget = new THREE.Vector3().subVectors(this.orbitCenter, this.position);
    this.turretYaw = Math.atan2(toTarget.x, toTarget.z);
    this.turretPitch = Math.max(-1.1, Math.min(0.2, Math.atan2(toTarget.y, Math.hypot(toTarget.x, toTarget.z))));
    if (engine) engine.sound.playVehicleToggle(true);
    return 'ORBIT AUTOPILOT LOCKED — FLIR MINIGUN CAM ONLINE!';
  }

  cancelOrbitSelect(engine) {
    if (this.flightState !== 'select_orbit') return;
    this.orbitMarker.visible = false;
    this.flightState = 'free';
    if (engine) engine.sound.playVehicleToggle(false);
  }

  exitGunnerMode(engine) {
    this.flightState = 'free';
    this.orbitMarker.visible = false;
    this.targetYaw = this.yaw;
    this.targetPitch = 0;
    if (engine) engine.sound.playVehicleToggle(false);
  }

  updateOrbitMarkerAim(aimPoint, terrain) {
    if (this.flightState !== 'select_orbit') return;
    const x = Math.max(-terrain.halfSize + 18, Math.min(terrain.halfSize - 18, aimPoint.x));
    const z = Math.max(-terrain.halfSize + 18, Math.min(terrain.halfSize - 18, aimPoint.z));
    const y = terrain.getHeight(x, z) + 0.35;
    this.orbitMarker.position.set(x, y, z);
  }

  removeOccupant(soldier) {
    super.removeOccupant(soldier);
    this.flightState = 'free';
    this.orbitMarker.visible = false;
    this.scopeBlend = 0;
    if (this.minigunGroup) this.minigunGroup.visible = true;
  }

  positionSeatOccupant(soldier) {
    soldier.position.copy(this.position);
    soldier.yaw = this.yaw;
  }

  setFlightInput(forward, strafe, lift) {
    this.inputForward = forward;
    this.inputStrafe = strafe;
    this.inputLift = lift;
  }

  applyLook(dx, dy, lookMult = 1.0, adsMult = 1.0) {
    if (this.isScopedGunnerActive()) {
      const sens = 0.0011 * lookMult * adsMult;
      this.turretYaw -= dx * sens;
      this.turretPitch -= dy * sens;
      this.turretPitch = Math.max(-1.28, Math.min(0.28, this.turretPitch));
    } else {
      const sens = 0.0018 * lookMult;
      this.targetYaw -= dx * sens;
      this.targetPitch = Math.max(-0.52, Math.min(0.45, this.targetPitch + dy * sens * 0.85));
    }
  }

  getTurretForward(out = new THREE.Vector3()) {
    out.set(
      Math.sin(this.turretYaw) * Math.cos(this.turretPitch),
      Math.sin(this.turretPitch),
      Math.cos(this.turretYaw) * Math.cos(this.turretPitch)
    ).normalize();
    return out;
  }

  fireMinigun(engine, aimPoint = null) {
    if (this.chaingunCooldown > 0 || !this.occupants[0]) return;
    this.chaingunCooldown = this.isScopedGunnerActive() ? 0.065 : 0.09;

    const pilot = this.occupants[0];
    this.mesh.updateMatrixWorld(true);

    // Spawn tracers slightly below FLIR lens so they look awesome streaming out from underneath
    const muzzle = new THREE.Vector3(0, 0.32, 3.6).applyQuaternion(this.mesh.quaternion).add(this.position);
    let dir;
    if (aimPoint) {
      dir = new THREE.Vector3().subVectors(aimPoint, muzzle).normalize();
    } else if (this.isScopedGunnerActive()) {
      dir = this.getTurretForward();
    } else {
      dir = new THREE.Vector3(0, 0, 1).applyQuaternion(this.mesh.quaternion).normalize();
    }

    const spread = this.isScopedGunnerActive() ? 0.01 : 0.022;
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();

    if (this.minigunBarrel) this.minigunBarrel.rotation.z += 0.9;

    engine.projectiles.fireHitscan({
      origin: muzzle,
      direction: dir,
      maxRange: 300,
      damage: 21,
      falloffStart: 95,
      falloffEnd: 240,
      minDamageMult: 0.45,
      owner: pilot,
      weaponName: 'Heli Minigun',
      color: 0x86efac,
      engine,
    });
    engine.sound.playShot('minigun', 0.24);
    engine.cameraRig.addShake(this.isScopedGunnerActive() ? 0.015 : 0.035);
  }

  fireRockets(engine, aimPoint = null) {
    if (this.rocketCooldown > 0 || !this.occupants[0]) return;
    this.rocketCooldown = 2.1;

    const pilot = this.occupants[0];
    this.mesh.updateMatrixWorld(true);

    for (const side of [-2.42, 2.42]) {
      const origin = new THREE.Vector3(side, 1.24, 1.1)
        .applyQuaternion(this.mesh.quaternion)
        .add(this.position);
      let dir;
      if (aimPoint) {
        dir = new THREE.Vector3().subVectors(aimPoint, origin).normalize();
      } else if (this.isScopedGunnerActive()) {
        dir = this.getTurretForward();
      } else {
        dir = new THREE.Vector3(0, 0, 1).applyQuaternion(this.mesh.quaternion).normalize();
      }

      // Real 3D MISSILE rockets with fins & exhaust trails!
      engine.projectiles.spawnExplosive({
        origin,
        velocity: dir.multiplyScalar(74),
        owner: pilot,
        weaponName: 'Heli Missile',
        damage: 94,
        blastRadius: 9.5,
        fuse: 4.5,
        explodeOnImpact: true,
        gravity: 2.0,
        shape: 'missile',
      });
    }
    engine.sound.playShot('rocket', 0.34);
    engine.cameraRig.addShake(this.isScopedGunnerActive() ? 0.1 : 0.22);
  }

  update(dt, terrain) {
    if (!this.alive) {
      this.orbitMarker.visible = false;
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) this.respawn(terrain);
      return;
    }

    this.chaingunCooldown = Math.max(0, this.chaingunCooldown - dt);
    this.rocketCooldown = Math.max(0, this.rocketCooldown - dt);

    const piloted = Boolean(this.occupants[0]);
    const targetRotor = piloted ? 24 : 1.5;
    this.rotorSpeed = damp(this.rotorSpeed, targetRotor, 3.2, dt);
    if (this.mainRotor) this.mainRotor.rotation.y += this.rotorSpeed * dt;
    if (this.tailRotor) this.tailRotor.rotation.x += this.rotorSpeed * 1.6 * dt;

    const targetScope = piloted && this.isScopedGunnerActive() ? 1 : 0;
    this.scopeBlend = damp(this.scopeBlend, targetScope, 7.5, dt);

    // Hide chin gun mesh when viewing through FLIR camera so it is NEVER in your face!
    if (this.minigunGroup) {
      this.minigunGroup.visible = this.scopeBlend < 0.35;
    }

    const groundY = terrain.getHeight(this.position.x, this.position.z) + 0.14;
    this.altitudeAGL = Math.max(0, this.position.y - groundY);

    if (piloted) {
      if (this.flightState === 'orbit') {
        this.orbitRadius = Math.max(24, Math.min(62, this.orbitRadius - this.inputForward * 14 * dt));
        this.orbitAltitude = Math.max(16, Math.min(58, this.orbitAltitude + this.inputLift * 14 * dt));
        this.orbitAngle += this.orbitDirection * (15.5 / Math.max(20, this.orbitRadius)) * dt;

        const targetX = this.orbitCenter.x + Math.sin(this.orbitAngle) * this.orbitRadius;
        const targetZ = this.orbitCenter.z + Math.cos(this.orbitAngle) * this.orbitRadius;
        const targetGround = terrain.getHeight(targetX, targetZ);
        const targetY = Math.max(targetGround + 16, this.orbitCenter.y + this.orbitAltitude);

        const desiredVx = (targetX - this.position.x) * 2.1;
        const desiredVy = (targetY - this.position.y) * 2.2;
        const desiredVz = (targetZ - this.position.z) * 2.1;

        this.velocity.x = damp(this.velocity.x, Math.max(-26, Math.min(26, desiredVx)), 3.6, dt);
        this.velocity.y = damp(this.velocity.y, Math.max(-14, Math.min(14, desiredVy)), 3.8, dt);
        this.velocity.z = damp(this.velocity.z, Math.max(-26, Math.min(26, desiredVz)), 3.6, dt);

        if (Math.hypot(this.velocity.x, this.velocity.z) > 2.0) {
          const flightHeading = Math.atan2(this.velocity.x, this.velocity.z);
          this.yaw = dampAngle(this.yaw, flightHeading, 3.2, dt);
        }
        this.pitch = damp(this.pitch, 0.05, 4.0, dt);
        this.visualPitch = damp(this.visualPitch, 0.07, 4.0, dt);
        this.visualRoll = damp(this.visualRoll, -0.2 * this.orbitDirection, 3.2, dt);
        this.orbitMarker.rotation.y += dt * 1.3;
      } else if (this.flightState === 'hover' || this.flightState === 'select_orbit') {
        if (this.flightState === 'select_orbit') {
          this.yaw = dampAngle(this.yaw, this.targetYaw, 8.0, dt);
          this.pitch = damp(this.pitch, this.targetPitch, 8.0, dt);
          this.orbitMarker.rotation.y += dt * 2.2;
        } else {
          // Space / Ctrl adjusts hover altitude smoothly!
          this.hoverAltitude = Math.max(10, Math.min(60, this.hoverAltitude + this.inputLift * 14 * dt));
          this.yaw = dampAngle(this.yaw, this.turretYaw, 1.3, dt);
          this.pitch = damp(this.pitch, 0, 5.0, dt);
        }

        const desiredY = groundY + this.hoverAltitude;
        const desiredVy = (desiredY - this.position.y) * 2.5;
        const fwdX = Math.sin(this.yaw);
        const fwdZ = Math.cos(this.yaw);
        const rightX = -Math.cos(this.yaw);
        const rightZ = Math.sin(this.yaw);
        const nudgeSpeed = this.flightState === 'hover' ? 8 : 4;
        const dvx = (fwdX * this.inputForward + rightX * this.inputStrafe) * nudgeSpeed;
        const dvz = (fwdZ * this.inputForward + rightZ * this.inputStrafe) * nudgeSpeed;

        this.velocity.x = damp(this.velocity.x, dvx, 3.6, dt);
        this.velocity.z = damp(this.velocity.z, dvz, 3.6, dt);
        this.velocity.y = damp(this.velocity.y, Math.max(-14, Math.min(14, desiredVy)), 4.0, dt);

        this.visualPitch = damp(this.visualPitch, this.flightState === 'select_orbit' ? this.pitch : 0.02, 5.0, dt);
        this.visualRoll = damp(this.visualRoll, 0, 5.0, dt);
      } else {
        // Calmer, ultra-smooth Free Flight (Space = Up, Ctrl = Down!)
        this.yaw = dampAngle(this.yaw, this.targetYaw, 7.0, dt);
        this.pitch = damp(this.pitch, this.targetPitch, 7.0, dt);

        const fwdX = Math.sin(this.yaw);
        const fwdZ = Math.cos(this.yaw);
        const rightX = -Math.cos(this.yaw);
        const rightZ = Math.sin(this.yaw);

        const maxHoriz = 27;
        const desiredVx = (fwdX * this.inputForward + rightX * this.inputStrafe) * maxHoriz;
        const desiredVz = (fwdZ * this.inputForward + rightZ * this.inputStrafe) * maxHoriz;

        let desiredVy = this.inputLift * 16;
        if (Math.abs(this.inputForward) > 0.1) {
          desiredVy += -this.pitch * this.inputForward * 14;
          if (this.altitudeAGL < 4 && this.inputForward > 0 && desiredVy < 5) {
            desiredVy = 6.5;
          }
        }

        this.velocity.x = damp(this.velocity.x, desiredVx, 3.0, dt);
        this.velocity.z = damp(this.velocity.z, desiredVz, 3.0, dt);
        this.velocity.y = damp(this.velocity.y, desiredVy, 3.6, dt);

        const targetVisPitch = Math.max(-0.5, Math.min(0.45, this.pitch + this.inputForward * 0.08));
        const targetVisRoll = this.inputStrafe * 0.22;
        this.visualPitch = damp(this.visualPitch, targetVisPitch, 5.2, dt);
        this.visualRoll = damp(this.visualRoll, targetVisRoll, 5.2, dt);
      }
    } else {
      this.orbitMarker.visible = false;
      this.velocity.x = damp(this.velocity.x, 0, 2.8, dt);
      this.velocity.z = damp(this.velocity.z, 0, 2.8, dt);
      if (this.position.y > groundY + 0.06) {
        this.velocity.y = damp(this.velocity.y, -7.0, 2.5, dt);
      } else {
        this.velocity.y = 0;
      }
      this.pitch = damp(this.pitch, 0, 4.0, dt);
      this.visualPitch = damp(this.visualPitch, 0, 4.0, dt);
      this.visualRoll = damp(this.visualRoll, 0, 4.0, dt);
    }

    this.position.addScaledVector(this.velocity, dt);
    terrain.clampToWorld(this.position, 10);

    const newGround = terrain.getHeight(this.position.x, this.position.z) + 0.14;
    if (this.position.y < newGround) {
      this.position.y = newGround;
      if (this.velocity.y < 0) this.velocity.y = 0;
    }
    const maxAlt = newGround + 76;
    if (this.position.y > maxAlt) {
      this.position.y = maxAlt;
      if (this.velocity.y > 0) this.velocity.y = 0;
    }

    this.mesh.position.copy(this.position);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.rotation.y = this.yaw;
    this.mesh.rotation.x = this.visualPitch;
    this.mesh.rotation.z = this.visualRoll;

    this.inputForward = 0;
    this.inputStrafe = 0;
    this.inputLift = 0;
  }

  dispose() {
    super.dispose();
    if (this.orbitMarker) this.scene.remove(this.orbitMarker);
  }
}
