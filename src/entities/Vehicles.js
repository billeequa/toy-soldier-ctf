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
  constructor({ id, type, team, spawnPos, spawnYaw, maxHp, hitRadius, seatCount, scene }) {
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
    return new THREE.Vector3(this.position.x, this.position.y + 1.5, this.position.z);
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
      this.position.x + Math.sin(sideAngle) * 3.1,
      this.position.y + 1.0,
      this.position.z + Math.cos(sideAngle) * 3.1
    );
    soldier.velocity.set(0, 4.5, 0);
    soldier.onGround = false;
    if (soldier.rig) soldier.rig.root.visible = true;
  }

  takeDamage(amount, attacker, weaponName, engine) {
    if (!this.alive) return;
    this.hp -= amount;
    if (attacker && attacker.isPlayer) {
      engine.sound.playHit(false);
      engine.hud.showHitmarker();
    }
    if (this.hp <= 0) {
      this.destroy(attacker, weaponName, engine);
    }
  }

  destroy(attacker, weaponName, engine) {
    this.alive = false;
    this.hp = 0;
    this.respawnTimer = this.type === 'helicopter' ? 10 : 8;
    this.mesh.visible = false;

    engine.effects.spawnExplosion(this.getCenter(), 8.5, 0xf97316);
    if (engine.player && this.position.distanceTo(engine.player.position) < 110) {
      engine.sound.playExplosion(0.45);
    }

    for (let i = 0; i < this.occupants.length; i++) {
      const occ = this.occupants[i];
      if (!occ) continue;
      this.removeOccupant(occ);
      occ.takeDamage(65, attacker, weaponName || `${this.type} Blast`, new THREE.Vector3(0, 9, 0), engine);
    }
  }

  respawn(terrain) {
    this.alive = true;
    this.hp = this.maxHp;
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
 * Upgraded 3rd-Person Military Jeep:
 * - Sculpted hood, grille slats, bullbar, wheel-arch fenders, rimmed tires,
 *   steering wheel, bucket seats, roll cage, spare tire, and open rear gunner bed.
 * - Seat 0: Driver | Seats 1 & 2: Rear 360° Free-Aim Gunners.
 */
export class JeepVehicle extends BaseVehicle {
  constructor({ id, team, spawnPos, spawnYaw, scene }) {
    super({
      id,
      type: 'jeep',
      team,
      spawnPos,
      spawnYaw,
      maxHp: 340,
      hitRadius: 2.6,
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
      new THREE.Vector3(-0.54, 0.92, 0.3), // Driver (front left)
      new THREE.Vector3(-0.56, 1.04, -1.28), // Rear gunner left
      new THREE.Vector3(0.56, 1.04, -1.28), // Rear gunner right
    ];
    this._buildMesh();
  }

  _buildMesh() {
    const teamHex = this.team === 'blue' ? 0x2563eb : 0xdc2626;
    const bodyHex = this.team === 'blue' ? 0x365578 : 0x7a3434;
    const bodyMat = new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.52, metalness: 0.18 });
    const accentMat = new THREE.MeshStandardMaterial({ color: teamHex, roughness: 0.44, metalness: 0.14 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.35 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.35, metalness: 0.65 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.9 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.36,
      roughness: 0.15,
      metalness: 0.2,
    });

    // Underbody frame + sculpted main tub
    const underbody = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.32, 4.7), trimMat);
    underbody.position.set(0, 0.52, 0);
    this.mesh.add(underbody);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.56, 4.86), bodyMat);
    chassis.position.set(0, 0.84, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    this.mesh.add(chassis);

    // Team accent side stripes
    const stripeGeo = new THREE.BoxGeometry(2.5, 0.14, 4.4);
    const stripe = new THREE.Mesh(stripeGeo, accentMat);
    stripe.position.set(0, 0.94, -0.05);
    this.mesh.add(stripe);

    // Tapered front hood + raised power bulge
    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.5, 1.62), bodyMat);
    hood.position.set(0, 1.28, 1.54);
    hood.castShadow = true;
    this.mesh.add(hood);

    const hoodCap = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.12, 1.38), accentMat);
    hoodCap.position.set(0, 1.56, 1.52);
    this.mesh.add(hoodCap);

    // Classic slotted front grille
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.44, 0.12), trimMat);
    grille.position.set(0, 1.24, 2.36);
    this.mesh.add(grille);
    for (let g = -3; g <= 3; g++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.16), steelMat);
      slat.position.set(g * 0.22, 1.24, 2.38);
      this.mesh.add(slat);
    }

    // Round glowing headlights + front bullbar bumper
    const hlGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.12, 12);
    hlGeo.rotateX(Math.PI / 2);
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
    for (const sx of [-0.95, 0.95]) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.1, 12).rotateX(Math.PI / 2), trimMat);
      ring.position.set(sx, 1.28, 2.35);
      const lens = new THREE.Mesh(hlGeo, hlMat);
      lens.position.set(sx, 1.28, 2.38);
      this.mesh.add(ring, lens);
    }

    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.24, 0.28), trimMat);
    frontBumper.position.set(0, 0.8, 2.52);
    const bullTop = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.55, 8).rotateZ(Math.PI / 2), steelMat);
    bullTop.position.set(0, 1.36, 2.6);
    const bullL = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.62, 8), steelMat);
    bullL.position.set(-0.75, 1.08, 2.58);
    const bullR = bullL.clone();
    bullR.position.x = 0.75;
    this.mesh.add(frontBumper, bullTop, bullL, bullR);

    // Flared wheel-arch fenders
    const fenderGeo = new THREE.BoxGeometry(0.32, 0.14, 1.28);
    for (const sx of [-1.26, 1.26]) {
      for (const sz of [1.52, -1.48]) {
        const f = new THREE.Mesh(fenderGeo, trimMat);
        f.position.set(sx, 1.28, sz);
        this.mesh.add(f);
      }
    }

    // Cab interior: dashboard, steering wheel, and 2 bucket seats
    const dash = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.34, 0.42), trimMat);
    dash.position.set(0, 1.32, 0.72);
    this.mesh.add(dash);

    const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 8, 14), trimMat);
    steerWheel.position.set(-0.54, 1.46, 0.56);
    steerWheel.rotation.x = 0.45;
    this.mesh.add(steerWheel);

    for (const sx of [-0.54, 0.54]) {
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.66, 0.16), seatMat);
      seatBack.position.set(sx, 1.38, -0.02);
      seatBack.rotation.x = -0.12;
      this.mesh.add(seatBack);
    }

    // Sloped windshield frame & glass
    const wsGroup = new THREE.Group();
    wsGroup.position.set(0, 1.54, 0.88);
    wsGroup.rotation.x = -0.22;
    const wsL = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.96, 8), trimMat);
    wsL.position.set(-1.05, 0.46, 0);
    const wsR = wsL.clone();
    wsR.position.x = 1.05;
    const wsTop = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.16, 8).rotateZ(Math.PI / 2), trimMat);
    wsTop.position.set(0, 0.94, 0);
    const wsGlass = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.86, 0.05), glassMat);
    wsGlass.position.set(0, 0.46, 0);
    wsGroup.add(wsL, wsR, wsTop, wsGlass);
    this.mesh.add(wsGroup);

    // Full tubular roll cage over front cab (open rear bed so gunners spin freely!)
    const cageGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.25, 8);
    const rbL = new THREE.Mesh(cageGeo, trimMat);
    rbL.position.set(-1.06, 1.82, -0.24);
    const rbR = rbL.clone();
    rbR.position.x = 1.06;
    const rbTop = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.18, 8).rotateZ(Math.PI / 2), trimMat);
    rbTop.position.set(0, 2.42, -0.24);
    const barL = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.04, 8).rotateX(Math.PI / 2), trimMat);
    barL.position.set(-1.06, 2.42, 0.24);
    const barR = barL.clone();
    barR.position.x = 1.06;
    this.mesh.add(rbL, rbR, rbTop, barL, barR);

    // Open rear gunner bed rails, textured floor plate & ammo crate
    const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.08, 2.1), trimMat);
    bedFloor.position.set(0, 1.14, -1.3);
    const railL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.48, 2.2), bodyMat);
    railL.position.set(-1.14, 1.32, -1.3);
    const railR = railL.clone();
    railR.position.x = 1.14;
    const tailgate = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.52, 0.18), bodyMat);
    tailgate.position.set(0, 1.32, -2.38);
    const ammoBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.34, 0.42),
      new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.75 })
    );
    ammoBox.position.set(0, 1.34, -0.58);
    this.mesh.add(bedFloor, railL, railR, tailgate, ammoBox);

    // Taillights + rear mounted spare tire!
    const tlMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    for (const sx of [-0.95, 0.95]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.08), tlMat);
      tl.position.set(sx, 1.24, -2.49);
      this.mesh.add(tl);
    }

    const spare = this._createDetailedWheel(tireMat, steelMat, trimMat);
    spare.rotation.y = Math.PI / 2;
    spare.scale.setScalar(0.84);
    spare.position.set(0, 1.28, -2.65);
    this.mesh.add(spare);

    // 4 detailed wheels with turning front pivots
    const wheelSpecs = [
      { pos: [-1.32, 0.56, 1.52], front: true },
      { pos: [1.32, 0.56, 1.52], front: true },
      { pos: [-1.32, 0.56, -1.48], front: false },
      { pos: [1.32, 0.56, -1.48], front: false },
    ];
    for (const spec of wheelSpecs) {
      const pivot = new THREE.Group();
      pivot.position.set(...spec.pos);
      const wheel = this._createDetailedWheel(tireMat, steelMat, trimMat);
      pivot.add(wheel);
      this.mesh.add(pivot);
      this.wheels.push(wheel);
      if (spec.front) this.frontWheelPivots.push(pivot);
    }
  }

  _createDetailedWheel(tireMat, rimMat, hubMat) {
    const g = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.44, 16).rotateZ(Math.PI / 2), tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.47, 12).rotateZ(Math.PI / 2), rimMat);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.5, 8).rotateZ(Math.PI / 2), hubMat);
    g.add(tire, rim, hub);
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

    this.smoothSteer = damp(this.smoothSteer, this.steer, 10, dt);

    const maxForward = 28;
    const maxReverse = -11;
    const accel = 24;

    if (this.brake) {
      this.speed = damp(this.speed, 0, 6.0, dt);
    } else if (Math.abs(this.throttle) > 0.05) {
      this.speed += this.throttle * accel * dt;
      this.speed = Math.max(maxReverse, Math.min(maxForward, this.speed));
    } else {
      this.speed = damp(this.speed, 0, 2.2, dt);
    }

    if (Math.abs(this.speed) > 0.4) {
      const turnDir = this.speed >= 0 ? 1 : -1;
      const steerFactor = Math.min(1, Math.abs(this.speed) / 8);
      this.yaw += this.smoothSteer * turnDir * 2.15 * steerFactor * dt;
    }

    const forwardX = Math.sin(this.yaw);
    const forwardZ = Math.cos(this.yaw);
    this.velocity.set(forwardX * this.speed, 0, forwardZ * this.speed);

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    terrain.clampToWorld(this.position, 6);

    const beforeX = this.position.x;
    const beforeZ = this.position.z;
    terrain.resolveObstacleCollision(this.position, 2.2, this.position.y + 1.0);
    if (Math.hypot(this.position.x - beforeX, this.position.z - beforeZ) > 0.05) {
      this.speed *= 0.45;
    }

    // Run over enemy soldiers at speed
    if (Math.abs(this.speed) > 12 && this.occupants[0]) {
      const driver = this.occupants[0];
      for (const s of engine.soldiers) {
        if (!s.alive || s.vehicle || s.team === driver.team) continue;
        if (s.position.distanceTo(this.position) < 2.6) {
          const kb = new THREE.Vector3(forwardX * 14, 9, forwardZ * 14);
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
    this.mesh.quaternion.slerp(targetQuat, 1 - Math.exp(-10 * dt));

    for (const w of this.wheels) w.rotation.x += this.speed * dt * 1.45;
    for (const p of this.frontWheelPivots) p.rotation.y = this.smoothSteer * 0.42;

    this.throttle = 0;
    this.steer = 0;
    this.brake = false;
  }
}

/**
 * Upgraded Attack Helicopter with:
 * - Sleek aerodynamic fuselage, twin engine nacelles, shrouded tail rotor,
 *   gimbaled rotary minigun, rocket pods, and curved landing skids.
 * - Silky-smooth damped Free Flight + Spacebar Hover / Orbit autopilot modes!
 * - Press [H] to toggle Hover vs Orbit mode.
 * - Press [Space] to enter Hover (or pick Orbit target position on terrain),
 *   smoothly zooming into a gimbal-stabilized Scoped Minigun view!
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
      hitRadius: 3.4,
      seatCount: 1,
      scene,
    });

    this.rotorSpeed = 2.0;
    this.mainRotor = null;
    this.tailRotor = null;
    this.minigunBarrel = null;

    this.chaingunCooldown = 0;
    this.rocketCooldown = 0;
    this.altitudeAGL = 0;

    // Smooth flight & autopilot state
    this.flightState = 'free'; // 'free' | 'select_orbit' | 'hover' | 'orbit'
    this.gunnerModePref = 'hover'; // 'hover' | 'orbit' (toggled with H)
    this.targetYaw = spawnYaw;
    this.targetPitch = 0;
    this.visualPitch = 0;
    this.visualRoll = 0;
    this.hoverAltitude = 24;

    // Orbit autopilot parameters
    this.orbitCenter = new THREE.Vector3();
    this.orbitRadius = 34;
    this.orbitAltitude = 28;
    this.orbitAngle = 0;
    this.orbitDirection = 1; // counter-clockwise

    // Gimbal-stabilized Scoped Minigun aim (completely decoupled from heli bank/orbit!)
    this.turretYaw = spawnYaw;
    this.turretPitch = -0.35;
    this.scopeBlend = 0; // 0 = cockpit 1P, 1 = zoomed stabilized minigun scope

    this.inputForward = 0;
    this.inputStrafe = 0;
    this.inputLift = 0;

    this._cockpitLocal = new THREE.Vector3(0, 1.98, 1.42);
    this._gunnerCamLocal = new THREE.Vector3(0, 0.85, 2.75);

    this._buildMesh();
    this._buildOrbitMarker();
  }

  _buildMesh() {
    const teamHex = this.team === 'blue' ? 0x2563eb : 0xdc2626;
    const bodyHex = this.team === 'blue' ? 0x2d4661 : 0x6b2c2c;
    const bodyMat = new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.45, metalness: 0.25 });
    const accentMat = new THREE.MeshStandardMaterial({ color: teamHex, roughness: 0.42, metalness: 0.2 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.4 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.7 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.22,
      roughness: 0.12,
      metalness: 0.25,
      side: THREE.DoubleSide,
    });
    const mfdMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });

    // Sculpted rear fuselage (behind pilot so 1P cockpit is completely clear)
    const midBody = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.28, 3.0, 12).rotateX(Math.PI / 2), bodyMat);
    midBody.scale.set(1.02, 0.85, 1);
    midBody.position.set(0, 1.78, -0.85);
    midBody.castShadow = true;
    this.mesh.add(midBody);

    // Twin dorsal turbine engine nacelles + exhaust ports
    for (const sx of [-0.66, 0.66]) {
      const nacelle = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 1.5, 6, 10).rotateX(Math.PI / 2), darkMat);
      nacelle.position.set(sx, 2.48, -0.75);
      nacelle.castShadow = true;
      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.45, 10).rotateX(Math.PI / 2), steelMat);
      exhaust.position.set(sx, 2.46, -1.78);
      this.mesh.add(nacelle, exhaust);
    }

    // Sleek tapered nose & cockpit floor
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.42, 2.55), bodyMat);
    floor.position.set(0, 1.0, 1.55);
    floor.castShadow = true;
    this.mesh.add(floor);

    const noseCone = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.65, 10).rotateX(Math.PI / 2), accentMat);
    noseCone.scale.set(1.02, 0.52, 1);
    noseCone.position.set(0, 1.18, 3.45);
    noseCone.castShadow = true;
    this.mesh.add(noseCone);

    // Cockpit interior console + dual glowing displays + stick
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.36, 0.72), darkMat);
    dash.position.set(0, 1.38, 2.38);
    this.mesh.add(dash);

    const mfdL = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.05), mfdMat);
    mfdL.position.set(-0.34, 1.45, 2.01);
    const mfdR = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.05), mfdMat);
    mfdR.position.set(0.34, 1.45, 2.01);
    this.mesh.add(mfdL, mfdR);

    // Sleek angled canopy frame + glass
    const strutGeo = new THREE.CylinderGeometry(0.045, 0.045, 1.45, 8);
    for (const sx of [-0.94, 0.94]) {
      const pF = new THREE.Mesh(strutGeo, darkMat);
      pF.position.set(sx, 2.05, 2.38);
      pF.rotation.x = -0.42;
      const pS = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.25, 8), darkMat);
      pS.position.set(sx, 1.98, 0.85);
      this.mesh.add(pF, pS);
    }
    const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.92, 8).rotateZ(Math.PI / 2), darkMat);
    topBar.position.set(0, 2.66, 2.06);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.16, 2.15), accentMat);
    roof.position.set(0, 2.68, 0.96);
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.82, 1.26, 0.04), glassMat);
    windshield.position.set(0, 2.05, 2.38);
    windshield.rotation.x = -0.42;
    this.mesh.add(topBar, roof, windshield);

    // Under-nose gimbaled multi-barrel rotary Minigun turret
    const turretMount = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), darkMat);
    turretMount.position.set(0, 0.78, 2.85);
    this.mesh.add(turretMount);

    this.minigunBarrel = new THREE.Group();
    this.minigunBarrel.position.set(0, 0.74, 3.35);
    for (let b = 0; b < 4; b++) {
      const ang = (b / 4) * Math.PI * 2;
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.1, 6).rotateX(Math.PI / 2), steelMat);
      barrel.position.set(Math.cos(ang) * 0.08, Math.sin(ang) * 0.08, 0.25);
      this.minigunBarrel.add(barrel);
    }
    this.mesh.add(this.minigunBarrel);

    // Stub attack wings + twin rocket pods + nav strobes
    const wings = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.14, 1.05), bodyMat);
    wings.position.set(0, 1.48, 0.35);
    wings.castShadow = true;
    this.mesh.add(wings);

    for (const sx of [-1.85, 1.85]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 1.38, 10).rotateX(Math.PI / 2), accentMat);
      pod.position.set(sx, 1.24, 0.55);
      pod.castShadow = true;
      const podFace = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 10).rotateX(Math.PI / 2), darkMat);
      podFace.position.set(sx, 1.24, 1.22);
      const navLight = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 8, 8),
        new THREE.MeshBasicMaterial({ color: sx < 0 ? 0xef4444 : 0x22c55e })
      );
      navLight.position.set(sx * 1.22, 1.48, 0.35);
      this.mesh.add(pod, podFace, navLight);
    }

    // Tapered tail boom + horizontal stabilizers + swept fin + shrouded tail rotor
    const tailBoom = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.55, 5.2, 10).rotateX(Math.PI / 2),
      bodyMat
    );
    tailBoom.position.set(0, 1.88, -4.65);
    tailBoom.castShadow = true;
    this.mesh.add(tailBoom);

    const hStab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.1, 0.62), accentMat);
    hStab.position.set(0, 1.92, -6.2);
    this.mesh.add(hStab);

    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.85, 1.05), accentMat);
    tailFin.position.set(0, 2.65, -7.05);
    tailFin.rotation.x = 0.28;
    tailFin.castShadow = true;
    this.mesh.add(tailFin);

    const shroud = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.09, 8, 16).rotateY(Math.PI / 2), darkMat);
    shroud.position.set(0.06, 2.38, -7.05);
    this.mesh.add(shroud);

    // Curved landing skids
    const skidGeo = new THREE.CylinderGeometry(0.075, 0.075, 4.6, 8).rotateX(Math.PI / 2);
    for (const sx of [-1.22, 1.22]) {
      const skid = new THREE.Mesh(skidGeo, darkMat);
      skid.position.set(sx, 0.14, 0.45);
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.72, 8).rotateX(-0.7), darkMat);
      tip.position.set(sx, 0.36, 2.98);
      this.mesh.add(skid, tip);
      for (const sz of [-0.65, 1.35]) {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.96, 8), steelMat);
        strut.position.set(sx * 0.92, 0.58, sz);
        strut.rotation.z = sx < 0 ? -0.22 : 0.22;
        this.mesh.add(strut);
      }
    }

    // Main Rotor Mast + 4 Swept Blades
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.62, 10), steelMat);
    mast.position.set(0, 2.98, 0.18);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.18, 10), darkMat);
    hub.position.set(0, 3.3, 0.18);
    this.mesh.add(mast, hub);

    this.mainRotor = new THREE.Group();
    this.mainRotor.position.set(0, 3.36, 0.18);
    const bladeGeo = new THREE.BoxGeometry(9.6, 0.045, 0.34);
    const b1 = new THREE.Mesh(bladeGeo, darkMat);
    const b2 = new THREE.Mesh(bladeGeo, darkMat);
    b2.rotation.y = Math.PI / 2;
    this.mainRotor.add(b1, b2);
    this.mesh.add(this.mainRotor);

    // Tail Rotor inside shroud
    this.tailRotor = new THREE.Group();
    this.tailRotor.position.set(0.12, 2.38, -7.05);
    const tb1 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.96, 0.12), steelMat);
    const tb2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.96), steelMat);
    this.tailRotor.add(tb1, tb2);
    this.mesh.add(this.tailRotor);
  }

  _buildOrbitMarker() {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 5.4, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    const inner = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.6, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 45, 10),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.25 })
    );
    beam.position.y = 22.5;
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

    // If currently in hover/orbit/select_orbit, smoothly transition to the newly toggled mode!
    if (this.flightState === 'hover' && this.gunnerModePref === 'orbit') {
      this.flightState = 'select_orbit';
      this.orbitMarker.visible = true;
    } else if ((this.flightState === 'orbit' || this.flightState === 'select_orbit') && this.gunnerModePref === 'hover') {
      this.orbitMarker.visible = false;
      this.enterHover();
    }
    return this.gunnerModePref;
  }

  handleSpacebar(terrain, engine) {
    if (this.flightState === 'free') {
      if (this.gunnerModePref === 'hover') {
        this.enterHover();
        if (engine) engine.sound.playVehicleToggle(true);
        return 'HOVER SCOPED MINIGUN ENGAGED — [SPACE] EXIT | [H] SWITCH TO ORBIT';
      } else {
        // Begin Orbit target position selection!
        this.flightState = 'select_orbit';
        this.hoverAltitude = Math.max(16, this.altitudeAGL);
        this.orbitMarker.visible = true;
        if (engine) engine.sound.playVehicleToggle(true);
        return 'SELECT ORBIT POSITION: AIM & CLICK (OR PRESS [SPACE]) TO LOCK ORBIT';
      }
    }

    if (this.flightState === 'select_orbit') {
      // Lock the currently aimed ground target!
      return this.confirmOrbitTarget(terrain, engine);
    }

    // Currently in hover or orbit -> smoothly exit back to free flight!
    this.exitGunnerMode(engine);
    return 'FREE FLIGHT MODE — [SPACE] ENGAGE ' + this.gunnerModePref.toUpperCase();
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
    this.orbitMarker.visible = true; // keep subtle target ring visible on ground while orbiting!
    this.orbitRadius = 34;
    this.orbitAltitude = Math.max(24, this.altitudeAGL);
    this.orbitAngle = Math.atan2(
      this.position.x - this.orbitCenter.x,
      this.position.z - this.orbitCenter.z
    );
    this.flightState = 'orbit';

    // Point stabilized minigun turret directly at the chosen orbit target!
    const toTarget = new THREE.Vector3().subVectors(this.orbitCenter, this.position);
    this.turretYaw = Math.atan2(toTarget.x, toTarget.z);
    this.turretPitch = Math.max(-1.1, Math.min(0.2, Math.atan2(toTarget.y, Math.hypot(toTarget.x, toTarget.z))));
    if (engine) engine.sound.playVehicleToggle(true);
    return 'ORBIT AUTOPILOT LOCKED — SCOPED MINIGUN ONLINE! [SPACE] EXIT | [H] HOVER';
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
    const x = Math.max(-terrain.halfSize + 14, Math.min(terrain.halfSize - 14, aimPoint.x));
    const z = Math.max(-terrain.halfSize + 14, Math.min(terrain.halfSize - 14, aimPoint.z));
    const y = terrain.getHeight(x, z) + 0.35;
    this.orbitMarker.position.set(x, y, z);
  }

  removeOccupant(soldier) {
    super.removeOccupant(soldier);
    this.flightState = 'free';
    this.orbitMarker.visible = false;
    this.scopeBlend = 0;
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

  applyLook(dx, dy) {
    if (this.isScopedGunnerActive()) {
      // Silky-smooth low-sensitivity stabilized minigun aiming!
      const sens = 0.00115;
      this.turretYaw -= dx * sens;
      this.turretPitch -= dy * sens;
      this.turretPitch = Math.max(-1.28, Math.min(0.28, this.turretPitch));
    } else {
      // Smooth damped free-flight steering
      this.targetYaw -= dx * 0.002;
      this.targetPitch = Math.max(-0.55, Math.min(0.45, this.targetPitch + dy * 0.0016));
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
    this.chaingunCooldown = this.isScopedGunnerActive() ? 0.06 : 0.085;

    const pilot = this.occupants[0];
    this.mesh.updateMatrixWorld(true);

    const muzzle = new THREE.Vector3(0, 0.74, 3.85).applyQuaternion(this.mesh.quaternion).add(this.position);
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

    // Instant HITSCAN minigun!
    engine.projectiles.fireHitscan({
      origin: muzzle,
      direction: dir,
      maxRange: 250,
      damage: this.isScopedGunnerActive() ? 22 : 20,
      owner: pilot,
      weaponName: 'Heli Minigun',
      color: 0xfde047,
      engine,
    });
    engine.sound.playShot('minigun', 0.2);
    engine.cameraRig.addShake(this.isScopedGunnerActive() ? 0.02 : 0.045);
  }

  fireRockets(engine, aimPoint = null) {
    if (this.rocketCooldown > 0 || !this.occupants[0]) return;
    this.rocketCooldown = 2.0;

    const pilot = this.occupants[0];
    this.mesh.updateMatrixWorld(true);

    for (const side of [-1.85, 1.85]) {
      const origin = new THREE.Vector3(side, 1.24, 1.4)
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

      engine.projectiles.spawnExplosive({
        origin,
        velocity: dir.multiplyScalar(78),
        owner: pilot,
        weaponName: 'Heli Rocket',
        damage: 92,
        blastRadius: 9.0,
        fuse: 4.0,
        explodeOnImpact: true,
        gravity: 2.5,
        color: 0xf97316,
        radius: 0.28,
      });
    }
    engine.sound.playShot('rocket', 0.28);
    engine.cameraRig.addShake(this.isScopedGunnerActive() ? 0.14 : 0.25);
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

    // Smooth scope blend transition
    const targetScope = piloted && this.isScopedGunnerActive() ? 1 : 0;
    this.scopeBlend = damp(this.scopeBlend, targetScope, 7.5, dt);

    const groundY = terrain.getHeight(this.position.x, this.position.z) + 0.14;
    this.altitudeAGL = Math.max(0, this.position.y - groundY);

    if (piloted) {
      if (this.flightState === 'orbit') {
        // Silky-smooth autopilot orbit around selected ground position!
        this.orbitRadius = Math.max(20, Math.min(54, this.orbitRadius - this.inputForward * 14 * dt));
        this.orbitAltitude = Math.max(16, Math.min(48, this.orbitAltitude + this.inputLift * 14 * dt));
        this.orbitAngle += this.orbitDirection * (19.5 / Math.max(18, this.orbitRadius)) * dt;

        const targetX = this.orbitCenter.x + Math.sin(this.orbitAngle) * this.orbitRadius;
        const targetZ = this.orbitCenter.z + Math.cos(this.orbitAngle) * this.orbitRadius;
        const targetGround = terrain.getHeight(targetX, targetZ);
        const targetY = Math.max(targetGround + 16, this.orbitCenter.y + this.orbitAltitude);

        const desiredVx = (targetX - this.position.x) * 2.4;
        const desiredVy = (targetY - this.position.y) * 2.4;
        const desiredVz = (targetZ - this.position.z) * 2.4;

        this.velocity.x = damp(this.velocity.x, Math.max(-32, Math.min(32, desiredVx)), 4.0, dt);
        this.velocity.y = damp(this.velocity.y, Math.max(-16, Math.min(16, desiredVy)), 4.0, dt);
        this.velocity.z = damp(this.velocity.z, Math.max(-32, Math.min(32, desiredVz)), 4.0, dt);

        // Smoothly align fuselage along flight tangent & gentle bank inward
        if (Math.hypot(this.velocity.x, this.velocity.z) > 2.0) {
          const flightHeading = Math.atan2(this.velocity.x, this.velocity.z);
          this.yaw = dampAngle(this.yaw, flightHeading, 3.6, dt);
        }
        this.pitch = damp(this.pitch, 0.06, 4.0, dt);
        this.visualPitch = damp(this.visualPitch, 0.08, 4.0, dt);
        this.visualRoll = damp(this.visualRoll, -0.22 * this.orbitDirection, 3.5, dt);

        // Keep orbit marker rotating softly on the ground
        this.orbitMarker.rotation.y += dt * 1.4;
      } else if (this.flightState === 'hover' || this.flightState === 'select_orbit') {
        // Silky-smooth stabilized hover!
        if (this.flightState === 'select_orbit') {
          this.yaw = dampAngle(this.yaw, this.targetYaw, 8.5, dt);
          this.pitch = damp(this.pitch, this.targetPitch, 8.5, dt);
          this.orbitMarker.rotation.y += dt * 2.2;
        } else {
          // Gentle hover altitude / micro-reposition control while scoped
          this.hoverAltitude = Math.max(10, Math.min(54, this.hoverAltitude + this.inputLift * 14 * dt));
          this.yaw = dampAngle(this.yaw, this.turretYaw, 1.4, dt);
          this.pitch = damp(this.pitch, 0, 5.0, dt);
        }

        const desiredY = groundY + this.hoverAltitude;
        const desiredVy = (desiredY - this.position.y) * 2.6;
        // Gentle lateral drift if user taps WASD in hover
        const fwdX = Math.sin(this.yaw);
        const fwdZ = Math.cos(this.yaw);
        const rightX = -Math.cos(this.yaw);
        const rightZ = Math.sin(this.yaw);
        const nudgeSpeed = this.flightState === 'hover' ? 9 : 4;
        const dvx = (fwdX * this.inputForward + rightX * this.inputStrafe) * nudgeSpeed;
        const dvz = (fwdZ * this.inputForward + rightZ * this.inputStrafe) * nudgeSpeed;

        this.velocity.x = damp(this.velocity.x, dvx, 3.8, dt);
        this.velocity.z = damp(this.velocity.z, dvz, 3.8, dt);
        this.velocity.y = damp(this.velocity.y, Math.max(-14, Math.min(14, desiredVy)), 4.2, dt);

        this.visualPitch = damp(this.visualPitch, this.flightState === 'select_orbit' ? this.pitch : 0.02, 5.0, dt);
        this.visualRoll = damp(this.visualRoll, 0, 5.0, dt);
      } else {
        // Silky-smooth damped Free Flight!
        this.yaw = dampAngle(this.yaw, this.targetYaw, 7.5, dt);
        this.pitch = damp(this.pitch, this.targetPitch, 7.5, dt);

        const fwdX = Math.sin(this.yaw);
        const fwdZ = Math.cos(this.yaw);
        const rightX = -Math.cos(this.yaw);
        const rightZ = Math.sin(this.yaw);

        const maxHoriz = 35;
        const desiredVx = (fwdX * this.inputForward + rightX * this.inputStrafe) * maxHoriz;
        const desiredVz = (fwdZ * this.inputForward + rightZ * this.inputStrafe) * maxHoriz;

        // Smooth lift: Q / Shift vertical + subtle forward pitch climb/dive + auto-liftoff when pressing W on pad
        let desiredVy = this.inputLift * 19;
        if (Math.abs(this.inputForward) > 0.1) {
          // Negative pitch = nose up = climb smoothly!
          desiredVy += -this.pitch * this.inputForward * 18;
          if (this.altitudeAGL < 4 && this.inputForward > 0 && desiredVy < 6) {
            desiredVy = 7.5; // effortless takeoff from helipad
          }
        }

        this.velocity.x = damp(this.velocity.x, desiredVx, 3.2, dt);
        this.velocity.z = damp(this.velocity.z, desiredVz, 3.2, dt);
        this.velocity.y = damp(this.velocity.y, desiredVy, 3.8, dt);

        const targetVisPitch = Math.max(-0.55, Math.min(0.5, this.pitch + this.inputForward * 0.09));
        const targetVisRoll = this.inputStrafe * 0.24;
        this.visualPitch = damp(this.visualPitch, targetVisPitch, 5.5, dt);
        this.visualRoll = damp(this.visualRoll, targetVisRoll, 5.5, dt);
      }
    } else {
      // Unpiloted: smoothly settle onto ground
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
    terrain.clampToWorld(this.position, 8);

    const newGround = terrain.getHeight(this.position.x, this.position.z) + 0.14;
    if (this.position.y < newGround) {
      this.position.y = newGround;
      if (this.velocity.y < 0) this.velocity.y = 0;
    }
    const maxAlt = newGround + 68;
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
