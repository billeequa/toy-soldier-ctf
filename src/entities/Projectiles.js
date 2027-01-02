import { grenadeModel } from './GrenadeModel.js';
import { blastDamageFactor } from './Blast.js';
import { damageAtRange } from '../registries/weapons.js';
import * as THREE from '#three';

/**
 * Handles:
 * - Instant HITSCAN gunfire with distance damage falloff, destructible props,
 *   AND direct occupant hitboxes inside Jeeps, Boats, AA Trailers & Helicopters
 *   (with directional belly/lower shielding on helicopters!).
 * - Accelerating 3D Helicopter Rockets, Heat-Seeking SAM Missiles (decoyed by Flares!),
 *   Proximity-Airburst Flak Shells, and bouncing Frag/Launcher Grenades.
 */
/** Chance that flares beat one homing missile. */
export const FLARE_DECOY_CHANCE = .5;

export class ProjectileManager {
  constructor(scene) {
    this.scene = scene;
    this.explosives = [];
    this.bullets = [];
    this.napalmZones = [];
    this._napalmGeo = new THREE.RingGeometry(0.80, 1, 32).rotateX(-Math.PI / 2);
    this._napalmMat = new THREE.MeshBasicMaterial({
      color: 0xff893e, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false,
    });
    this._sphereGeo = new THREE.SphereGeometry(1, 8, 8);
    // Shared missile geometries & materials (zero GPU leaks when firing salvos!)
    this._mBodyGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.45, 8).rotateX(Math.PI / 2);
    this._mNoseGeo = new THREE.ConeGeometry(0.11, 0.48, 8).rotateX(Math.PI / 2);
    this._mFinHGeo = new THREE.BoxGeometry(0.58, 0.03, 0.34);
    this._mFinVGeo = new THREE.BoxGeometry(0.03, 0.58, 0.34);
    this._mFlameGeo = new THREE.ConeGeometry(0.12, 0.65, 6).rotateX(-Math.PI / 2);
    this._mBodyMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.38 });
    this._mNoseMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.25 });
    this._mFinMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.48, metalness: 0.5 });
    this._mFlameMat = new THREE.MeshBasicMaterial({ color: 0xffa62b });
    this._flakMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    this._frag = grenadeModel();
    this._sticky = grenadeModel(true);
    // A heavy shell falls dark: no tracer, just the iron and a hot base.
    this._howitzer = new THREE.Group();
    const iron = new THREE.MeshStandardMaterial({ color: 0x5d6344, metalness: .5, roughness: .45 });
    this._howitzer.add(
      new THREE.Mesh(new THREE.CylinderGeometry(.62, .66, 2.6, 14).rotateX(Math.PI / 2), iron),
      new THREE.Mesh(new THREE.ConeGeometry(.62, 1.9, 14).rotateX(Math.PI / 2).translate(0, 0, 2.25), iron),
      new THREE.Mesh(new THREE.CircleGeometry(.5, 14).rotateY(Math.PI).translate(0, 0, -1.31), new THREE.MeshBasicMaterial({ color: 0xff9a4a })));
    // Shared shell geometry, authored nose-first along local +Z.
    this._shell = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(.84, .84, 3.4, 10).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xb78c4a, metalness: .55, roughness: .4 }));
    const tip = new THREE.Mesh(new THREE.ConeGeometry(.85, 1.8, 10).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xfff5bd }));
    tip.position.z = 2.6;
    const tail = new THREE.Mesh(new THREE.ConeGeometry(1.05, 24, 10).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffb52e, transparent: true, opacity: .86,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    tail.position.z = -13.7;
    this._shell.add(body, tip, tail);
  }

  // Pure geometric trace, shared by the camera sight line, muzzle and swept bullets.
  traceShot({ origin, direction, maxRange = 280, owner, infantryShot = false,
    lightImpact = false, preciseCover = false, rewind = infantryShot, engine }) {
    const { terrain, soldiers, vehicles, drones } = engine;
    const dir = direction.clone().normalize();
    let bestDist = maxRange;
    let hitSoldier = null;
    let hitHeadshot = false;
    let hitVehicle = null;
    let hitDrone = null;
    let hitObstacle = null;
    let hitGround = false;

    // 0. Check shootable FPV Drones in the sky!
    if (drones) {
      for (const dr of drones.drones) {
        if (!dr.alive || (owner && dr.team === owner.team)) continue;
        const dd = this._raySphereDist(origin, dir, dr.position, dr.hitRadius);
        if (dd !== null && dd < bestDist) {
          bestDist = dd;
          hitDrone = dr;
        }
      }
    }

    // 1. Check ALL enemy soldiers (INCLUDING occupants inside Jeeps, Boats, AA Trailers, and Helicopters!)
    for (const s of soldiers) {
      if (!s.alive || s === owner || (s.vehicle?.type === 'tank' && s.seatIndex === 0)) continue;
      if (owner && s.team === owner.team) continue;

      const r = s.modelDef.radius * 1.15;
      const historical = rewind ? engine.rewindInfantry?.(owner, s) : null;
      const pos = historical?.position ?? s.position;
      const h = historical?.height ?? s.getCurrentHeight();
      const torsoCenter = new THREE.Vector3(pos.x, pos.y + h * 0.48, pos.z);
      const headCenter = new THREE.Vector3(pos.x, pos.y + h * 0.86, pos.z);

      const dTorso = this._raySphereDist(origin, dir, torsoCenter, Math.max(r, h * 0.35));
      const dHead = this._raySphereDist(origin, dir, headCenter, r * 0.7);
      const d = dTorso !== null && dHead !== null ? Math.min(dTorso, dHead) : (dTorso ?? dHead);

      if (d !== null && d < bestDist) {
        bestDist = d;
        hitSoldier = s;
        hitHeadshot = dHead !== null && (dTorso === null || dHead <= dTorso + 0.08);
        hitVehicle = null;
        hitDrone = null;
      }
    }

    // 2. Check vehicles (skip shooter's own vehicle; allow direct soldier hit to take priority if closer or within occupant radius!)
    for (const v of vehicles) {
      if (!v.alive) continue;
      if (owner && owner.vehicle === v) continue;
      const d = this._raySphereDist(origin, dir, v.getCenter(), v.hitRadius);
      if (d !== null && d < bestDist) {
        if (hitSoldier && hitSoldier.vehicle === v) continue;
        bestDist = d;
        hitVehicle = v;
        hitSoldier = null;
        hitDrone = null;
      }
    }

    // 3. Terrain & destructible props (O(1) spatial grid lookup, coarser 3.2m step for rapid fire!)
    const cover = terrain.traceCover(origin, dir, bestDist, infantryShot || preciseCover
      ? undefined : { nearStep: 0.75, step: lightImpact ? 3.5 : 2.2 });
    if (cover) {
      bestDist = cover.distance;
      hitSoldier = hitVehicle = hitDrone = null;
      hitObstacle = cover.obstacle;
      hitGround = !hitObstacle;
    }

    const hitPoint = origin.clone().addScaledVector(dir, bestDist);

    return { dir, bestDist, hitSoldier, hitHeadshot, hitVehicle, hitDrone,
      hitObstacle, hitGround, hitPoint };
  }

  aimInfantry(camera, owner, engine, maxRange = 440, rewind = true) {
    const origin = camera.position;
    const direction = camera.getWorldDirection(new THREE.Vector3());
    const hit = this.traceShot({ origin, direction, maxRange, owner, infantryShot: true, rewind, engine });
    // Aim a short distance inside the intersected collider rather than at its
    // camera-facing surface: the muzzle views it from a different angle.
    if (hit.hitSoldier || hit.hitVehicle || hit.hitDrone) {
      const penetration = hit.hitHeadshot && hit.hitSoldier ? 0.12 : 0.22;
      return hit.hitPoint.addScaledVector(direction, penetration);
    }
    return hit.hitPoint;
  }

  fireHitscan(shot) {
    const hit = this.traceShot(shot);
    this._resolveShot(shot, hit);
    return hit.hitPoint;
  }

  spawnBullet(shot) {
    this.bullets.push({ ...shot, pos: shot.origin.clone(),
      velocity: shot.direction.clone().normalize().multiplyScalar(shot.speed),
      traveled: 0 });
  }

  _advanceBullets(dt, engine) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      const delta = b.velocity.clone().multiplyScalar(dt);
      delta.y -= 0.5 * b.gravity * dt * dt;
      const length = Math.min(delta.length(), b.maxRange - b.traveled);
      const direction = delta.normalize();
      const shot = { ...b, origin: b.pos, direction, maxRange: length, rewind: false, engine };
      const hit = this.traceShot(shot);
      if (hit.hitSoldier || hit.hitVehicle || hit.hitDrone || hit.hitObstacle || hit.hitGround || b.traveled + length >= b.maxRange - 1e-6) {
        this._resolveShot(shot, hit, b.traveled);
        this.bullets.splice(i, 1);
        continue;
      }
      this._alertNearMisses(shot, hit);
      engine.effects.spawnTracer(b.pos, hit.hitPoint, b.color, 0.035);
      b.pos.copy(hit.hitPoint);
      b.traveled += length;
      b.velocity.y -= b.gravity * dt;
    }
  }

  _alertNearMisses({ origin, owner, engine }, { dir, bestDist, hitSoldier }) {
    if (!owner || bestDist <= 0) return;
    for (const bot of engine.bots ?? []) {
      const s = bot.soldier;
      if (!s.alive || s.vehicle || s.team === owner.team) continue;
      const dx = s.position.x - origin.x, dy = s.position.y + s.getCurrentHeight() * .6 - origin.y;
      const dz = s.position.z - origin.z;
      const along = THREE.MathUtils.clamp(dx * dir.x + dy * dir.y + dz * dir.z, 0, bestDist);
      if ((dx - along * dir.x) ** 2 + (dy - along * dir.y) ** 2 + (dz - along * dir.z) ** 2 < 4.3 ** 2) {
        bot.noticeIncoming(dir.x, dir.z, engine.elapsed, false, dir.y < -.22);
      }
    }
    // Ballistic bullet whizz / snap when enemy gunfire passes close to the player!
    const player = engine.player;
    if (player?.alive && player.team !== owner.team && hitSoldier !== player && !player.activeDrone) {
      const ear = player.getEyeWorldPosition();
      const dx = ear.x - origin.x, dy = ear.y - origin.y, dz = ear.z - origin.z;
      const along = THREE.MathUtils.clamp(dx * dir.x + dy * dir.y + dz * dir.z, 0, bestDist);
      if (along > 2.0) {
        const rx = dx - along * dir.x, ry = dy - along * dir.y, rz = dz - along * dir.z;
        const distSq = rx * rx + ry * ry + rz * rz;
        if (distSq < 4.6 ** 2) {
          const closest = new THREE.Vector3(origin.x + along * dir.x, origin.y + along * dir.y, origin.z + along * dir.z);
          engine.sound?.playBulletWhizz?.(closest, Math.sqrt(distSq), dir);
        }
      }
    }
  }

  _resolveShot({
    origin, damage, vehicleDamage, tankDamage, antiArmor = false, smallArms = false, falloffStart = 75,
    falloffEnd = 200, minDamageMult = 0.6, falloffExponent = 1,
    headshotMultiplier = 1, owner, weaponName, color = 0xfff3a8,
    lightImpact = false, infantryShot = false, engine,
  }, hit, traveled = 0) {
    const { terrain, effects, drones } = engine;
    const { dir, bestDist, hitSoldier, hitHeadshot, hitVehicle, hitDrone,
      hitObstacle, hitGround, hitPoint } = hit;
    this._alertNearMisses({ origin, owner, engine }, hit);
    const finalDamage = damageAtRange(damage, traveled + bestDist, falloffStart, falloffEnd, minDamageMult, falloffExponent);

    if (bestDist > 0.05) effects.spawnTracer(origin, hitPoint, color, infantryShot ? 0.045 : 0.08);

    const impactCount = lightImpact ? 1 : 3;
    if (hitDrone) {
      drones.damageDrone(hitDrone, finalDamage, owner, weaponName, engine);
      effects.spawnImpact(hitPoint, 0xfacc15, 3);
    } else if (hitSoldier) {
      // Helicopter directional shielding: strong belly plate underneath, light front/side protection!
      if (hitSoldier.vehicle && hitSoldier.vehicle.type === 'helicopter') {
        const heli = hitSoldier.vehicle;
        const shield = heli.getPilotDamageMultiplier(dir);
        if (antiArmor && vehicleDamage) {
          // An anti-tank round goes through the crew and still wrecks the airframe.
          heli.takeDamage(vehicleDamage * finalDamage / Math.max(1, damage), owner, weaponName, engine, true);
        } else if (shield.deflectedToHull > 0) {
          heli.takeDamage(finalDamage * shield.deflectedToHull, owner, weaponName, engine, false);
        }
        if (shield.pilotMult > 0) {
          hitSoldier.takeDamage(finalDamage * shield.pilotMult * (hitHeadshot ? headshotMultiplier : 1), owner, weaponName, null, engine, hitPoint, hitHeadshot);
        }
        effects.spawnImpact(hitPoint, shield.hitBelly ? 0xf97316 : 0xfef08a, impactCount);
      } else {
        if (infantryShot) engine.sound.playWorldImpact('plastic', hitPoint, .25);
        const kb = dir.clone().multiplyScalar(2.4);
        kb.y = 0.9;
        hitSoldier.takeDamage(finalDamage * (hitHeadshot ? headshotMultiplier : 1), owner, weaponName, kb, engine, hitPoint, hitHeadshot);
        effects.spawnImpact(hitPoint, hitSoldier.shield > 0 ? 0x38bdf8 : 0xfef08a, impactCount);
      }
    } else if (hitVehicle) {
      if (infantryShot) engine.sound.playWorldImpact('metal', hitPoint, .25, 52, true);
      const vehTeam = hitVehicle.occupants[0]?.team ?? hitVehicle.team;
      if (!((hitVehicle.type === 'tank' || hitVehicle.type === 'helicopter') && owner?.team === vehTeam)) {
        const baseDamage = hitVehicle.type === 'tank' ? tankDamage ?? vehicleDamage : vehicleDamage;
        const damageToVehicle = baseDamage === undefined ? finalDamage : baseDamage * finalDamage / Math.max(1, damage);
        // Helicopter armor softens bullets, but not anti-tank rounds.
        hitVehicle.takeDamage(damageToVehicle, owner, weaponName, engine, antiArmor && hitVehicle.type === 'helicopter', antiArmor, {
          smallArms: Boolean(smallArms || infantryShot),
          hitDir: dir,
          hitPoint,
        });
      }
      effects.spawnImpact(hitPoint, 0xf97316, impactCount);
    } else if (hitObstacle) {
      terrain.damageObstacle(hitObstacle, finalDamage, hitPoint, engine, owner);
      if (infantryShot) {
        const surface = hitObstacle.surface ?? (hitObstacle.kind === 'barrel' ? 'metal' :
          hitObstacle.kind === 'rock' || hitObstacle.kind === 'wall' ? 'concrete' : 'wood');
        this._infantryImpact(hitPoint, surface, engine);
      }
    } else if (hitGround) {
      const surface = terrain.getSurfaceAt(hitPoint);
      if (surface === 'dirt' || surface === 'snow' || surface === 'sand') {
        effects.spawnSurfaceEffect(hitPoint, surface, true);
        if (infantryShot) engine.sound.playWorldImpact(surface, hitPoint, 0.25);
      } else if (infantryShot) this._infantryImpact(hitPoint, surface, engine);
      else effects.spawnImpact(hitPoint, 0xd6d3c4, lightImpact ? 1 : 2);
    }

    return hitPoint;
  }

  _infantryImpact(point, surface, engine) {
    const color = { metal: 0xffce79, concrete: 0xb6b2a9, wood: 0xb28c61, snow: 0xe3e9ea,
      dirt: 0x9d885e, sand: 0xcdb38a, water: 0x99c5cd };
    engine.effects.spawnImpact(point, color[surface] ?? color.dirt, surface === 'metal' ? 4 : 2);
    engine.effects.spawnSurfaceEffect(point, surface);
    engine.sound.playWorldImpact(surface, point, 0.25, 52, true);
  }

  _buildMissileMesh() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(this._mBodyGeo, this._mBodyMat);
    const nose = new THREE.Mesh(this._mNoseGeo, this._mNoseMat);
    nose.position.z = 0.96;
    const finH = new THREE.Mesh(this._mFinHGeo, this._mFinMat);
    finH.position.z = -0.55;
    const finV = new THREE.Mesh(this._mFinVGeo, this._mFinMat);
    finV.position.z = -0.55;
    const flame = new THREE.Mesh(this._mFlameGeo, this._mFlameMat);
    flame.position.z = -1.04;
    g.add(body, nose, finH, finV, flame);
    return g;
  }

  spawnExplosive({
    origin,
    velocity,
    acceleration = 0,
    maxSpeed = 160,
    homingTarget = null,
    turnRate = 3.2,
    proximityRadius = 0,
    owner,
    weaponName,
    damage = 80,
    vehicleDamage,
    antiArmor = false,
    smallArms = false,
    sticky = false,
    blastRadius = 7.5,
    fuse = 1.8,
    explodeOnImpact = false,
    gravity = 26,
    color = 0x22c55e,
    radius = 0.22,
    napalm = false,
    markerTarget = null,
    shape = 'grenade', // 'grenade' | 'missile' | 'flak'
  }) {
    let mesh;
    if (shape === 'missile') {
      mesh = this._buildMissileMesh();
      mesh.position.copy(origin);
      mesh.lookAt(markerTarget || origin.clone().add(velocity));
    } else if (shape === 'shell' || shape === 'howitzer') {
      mesh = (shape === 'shell' ? this._shell : this._howitzer).clone();
      mesh.scale.setScalar(radius);
      mesh.position.copy(origin);
      mesh.lookAt(origin.clone().add(velocity));
    } else {
      mesh = shape === 'grenade' ? this._frag.clone() : shape === 'sticky' ? this._sticky.clone()
        : new THREE.Mesh(this._sphereGeo, this._flakMat);
      mesh.scale.setScalar(radius);
      mesh.position.copy(origin);
    }
    this.scene.add(mesh);

    this.explosives.push({
      mesh,
      shape,
      pos: origin.clone(),
      vel: velocity.clone(),
      acceleration,
      maxSpeed,
      homingTarget,
      decoyPos: null,
      turnRate,
      proximityRadius,
      owner,
      radius,
      sourceVehicle: owner?.vehicle,
      weaponName,
      damage,
      vehicleDamage,
      antiArmor,
      smallArms,
      sticky,
      attachment: null,
      directVehicle: null,
      blastRadius,
      fuse,
      maxFuse: fuse,
      napalm,
      markerTarget,
      markerStart: markerTarget ? origin.clone() : null,
      explodeOnImpact,
      gravity,
      baseColor: color,
      smokeTimer: 0,
    });
  }

  /** A missile is tested against flares once. A missile that sees through them keeps tracking. */
  _fooledByFlares(e) {
    if (e.flareTested) return false;
    e.flareTested = true;
    return Math.random() < FLARE_DECOY_CHANCE;
  }

  /**
   * Gives each missile tracking `heli` a chance to turn toward its flares.
   * Returns how many were decoyed and how many still track it.
   */
  decoyMissilesTargeting(heli, flarePos) {
    let decoyed = 0, tracking = 0;
    for (const e of this.explosives) {
      if (e.homingTarget !== heli) continue;
      if (!this._fooledByFlares(e)) { tracking++; continue; }
      decoyed++;
      e.homingTarget = null;
      e.decoyPos = flarePos.clone().add(
        new THREE.Vector3((Math.random() - 0.5) * 18, -6 - Math.random() * 8, (Math.random() - 0.5) * 18)
      );
      e.fuse = Math.min(e.fuse, 1.4);
    }
    return { decoyed, tracking };
  }

  update(dt, engine) {
    const { terrain, soldiers, vehicles } = engine;
    const normal = new THREE.Vector3();
    const previous = new THREE.Vector3();
    const travel = new THREE.Vector3();
    this._updateNapalm(dt, engine);
    this._advanceBullets(dt, engine);

    for (let i = this.explosives.length - 1; i >= 0; i--) {
      const e = this.explosives[i];
      e.fuse -= dt;
      if (e.attachment) {
        if (e.attachment.vehicle?.alive) {
          e.attachment.vehicle.mesh.localToWorld(e.pos.copy(e.attachment.local));
        } else if (e.attachment.vehicle) {
          e.fuse = Math.min(e.fuse, 0.15);
        }
        e.mesh.position.copy(e.pos);
        if (e.fuse <= 0) this._finishExplosive(i, e, engine);
        continue;
      }
      if (e.markerTarget) {
        // This arcade strike animates to a fixed map marker over a fixed duration.
        previous.copy(e.pos);
        const progress = 1 - Math.max(0, e.fuse) / e.maxFuse;
        e.pos.lerpVectors(e.markerStart, e.markerTarget, progress);
        e.pos.y += Math.sin(progress * Math.PI) * 5;
        e.mesh.position.copy(e.pos);
        e.mesh.lookAt(e.markerTarget);
        e.smokeTimer -= dt;
        if (e.smokeTimer <= 0) {
          e.smokeTimer = 0.018;
          const stepVel = e.pos.clone().sub(previous).multiplyScalar(1 / Math.max(0.005, dt));
          engine.effects.spawnMissileTrail(e.pos, stepVel, false);
        }
        if (e.fuse <= 0) this._finishExplosive(i, e, engine);
        continue;
      }

      if (e.shape === 'grenade' && !e.explodeOnImpact) {
        this._advanceFrag(e, Math.min(dt, Math.max(0, e.fuse + dt)), engine);
        if (e.fuse <= 0) this._finishExplosive(i, e, engine);
        continue;
      }

      // Safe Active Heat-Seeking SAM & Anti-Radiation HARM Guidance!
      if (e.homingTarget && e.homingTarget.alive) {
        if (e.homingTarget.type === 'helicopter') {
          e.homingTarget.incomingMissile = true;
        }
        if ((e.homingTarget.flaresActiveTimer || 0) > 0 && this._fooledByFlares(e)) {
          e.decoyPos = e.homingTarget.activeFlarePos.clone();
          e.homingTarget = null;
          e.fuse = Math.min(e.fuse, 1.2);
        } else {
          const speed = Math.max(22, e.vel.length());
          const targetPt =
            e.homingTarget.type === 'aa_truck'
              ? e.homingTarget.getTurretEyePos()
              : typeof e.homingTarget.getCenter === 'function'
                ? e.homingTarget.getCenter()
                : e.homingTarget.position;
          const toTarget = new THREE.Vector3().subVectors(targetPt, e.pos);
          if (toTarget.lengthSq() > 0.25 && e.vel.lengthSq() > 0.25) {
            const desiredDir = toTarget.normalize();
            const curDir = e.vel.clone().normalize();
            curDir.lerp(desiredDir, Math.min(0.65, dt * e.turnRate));
            if (curDir.lengthSq() > 1e-4) {
              curDir.normalize();
              e.vel.copy(curDir).multiplyScalar(speed);
            }
          }
        }
      } else if (e.decoyPos) {
        const speed = Math.max(22, e.vel.length());
        const toDecoy = new THREE.Vector3().subVectors(e.decoyPos, e.pos);
        if (toDecoy.lengthSq() > 0.25 && e.vel.lengthSq() > 0.25) {
          const curDir = e.vel.clone().normalize().lerp(toDecoy.normalize(), Math.min(0.65, dt * 4.5));
          if (curDir.lengthSq() > 1e-4) {
            e.vel.copy(curDir.normalize()).multiplyScalar(speed);
          }
        }
      }

      // Rocket motor acceleration!
      if (e.acceleration > 0) {
        const curSpeed = e.vel.length();
        if (curSpeed > 0.1 && curSpeed < e.maxSpeed) {
          const newSpeed = Math.min(e.maxSpeed, curSpeed + e.acceleration * dt);
          e.vel.multiplyScalar(newSpeed / curSpeed);
        }
      }

      e.vel.y -= e.gravity * dt;
      previous.copy(e.pos);
      e.pos.addScaledVector(e.vel, dt);
      e.mesh.position.copy(e.pos);

      if (e.shape === 'missile') {
        e.mesh.lookAt(e.pos.clone().add(e.vel));
        e.smokeTimer -= dt;
        if (e.smokeTimer <= 0) {
          e.smokeTimer = 0.016;
          engine.effects.spawnMissileTrail(e.pos, e.vel, false);
        }
      } else if (e.shape === 'shell' || e.shape === 'howitzer') {
        e.mesh.lookAt(travel.copy(e.pos).add(e.vel));
      } else if (e.shape === 'flak') {
        e.smokeTimer -= dt;
        if (e.smokeTimer <= 0) {
          e.smokeTimer = 0.022;
          engine.effects.spawnMissileTrail(e.pos, e.vel, true);
        }
      } else if (e.shape === 'grenade' || e.shape === 'sticky') {
        e.mesh.rotation.x += dt * 7;
        e.mesh.rotation.z += dt * 5;
      }

      travel.subVectors(e.pos, previous);
      const distance = travel.length();
      // Rockets and shells fly through chain-link. Thrown charges bounce off.
      const openMesh = e.explodeOnImpact;
      if (distance > 0) travel.divideScalar(distance);
      if (distance > 0 && !e.pierced && (e.shape === 'shell' || e.shape === 'howitzer')) this._pierceRoof(e, previous, travel, distance, engine);
      const roof = e.pierced?.roof ?? null;
      const structure = distance > 0 && terrain.traceStructures(previous, travel, distance, 0, openMesh, roof);
      let reached = structure ? Math.max(0, structure.distance - 0.04) : distance;
      let shouldExplode = e.fuse <= 0;
      if (roof) {
        // It bursts on whatever it meets inside, or just before it leaves again.
        if (e.pierced.left <= reached) { reached = Math.max(0, e.pierced.left); shouldExplode = true; }
        e.pierced.left -= distance;
      }
      if (reached < distance) e.pos.copy(previous).addScaledVector(travel, reached);
      if (e.antiArmor && (!shouldExplode || roof)) {
        const contact = this._armorProjectileContact(e, previous, engine);
        if (contact === 'attached') continue;
        shouldExplode ||= contact === 'impact';
      }

      if (!shouldExplode && structure && e.explodeOnImpact) shouldExplode = true;

      // Flak proximity airburst near enemy helicopters & airborne UAV drones!
      if (!shouldExplode && e.proximityRadius > 0) {
        for (const v of vehicles) {
          if (v.type !== 'helicopter' || !v.alive) continue;
          if (e.owner && v.occupants[0] && v.occupants[0].team === e.owner.team) continue;
          if (e.owner && !v.occupants[0] && v.team === e.owner.team) continue;
          if (e.pos.distanceTo(v.getCenter()) <= e.proximityRadius) {
            shouldExplode = true;
            break;
          }
        }
        if (!shouldExplode && engine.drones) {
          for (const dr of engine.drones.drones) {
            if (!dr.alive || (e.owner && dr.team === e.owner.team)) continue;
            if (e.pos.distanceTo(dr.position) <= e.proximityRadius + dr.hitRadius) {
              shouldExplode = true;
              break;
            }
          }
        }
      }

      if (!shouldExplode && e.explodeOnImpact) {
        if (e.homingTarget && e.homingTarget.alive && (e.homingTarget.kind === 'delta_kamikaze' || e.homingTarget.kind === 'quad_fpv' || e.homingTarget.kind === 'hex_fpv' || e.homingTarget.kind === 'spotter')) {
          if (e.pos.distanceTo(e.homingTarget.position) < e.homingTarget.hitRadius + 1.8) {
            shouldExplode = true;
          }
        }
        for (const s of soldiers) {
          if (!s.alive || s === e.owner || (s.vehicle?.type === 'tank' && s.seatIndex === 0)) continue;
          if (e.owner && s.team === e.owner.team) continue;
          const dist = e.pos.distanceTo(
            new THREE.Vector3(s.position.x, s.position.y + s.getCurrentHeight() * 0.5, s.position.z)
          );
          if (dist < s.modelDef.radius + 1.0) {
            shouldExplode = true;
            break;
          }
        }
        if (!shouldExplode) {
          for (const v of vehicles) {
            if (!v.alive || v === e.sourceVehicle || (e.owner && e.owner.vehicle === v)) continue;
            if (e.antiArmor && e.owner?.team === (v.occupants[0]?.team ?? v.team)) continue;
            const hitCenter = e.pos.distanceTo(v.getCenter()) < v.hitRadius + 0.85;
            if (hitCenter) {
              shouldExplode = true;
              break;
            }
          }
        }
      }

      if (!shouldExplode) {
        const hitOb = structure?.obstacle ?? terrain.findHitObstacle(e.pos, 0, openMesh, roof);
        if (hitOb) {
          if (e.explodeOnImpact) {
            shouldExplode = true;
          } else if (hitOb.slab) {
            e.vel.y *= -0.42;
          } else {
            e.vel.x *= -0.45;
            e.vel.z *= -0.45;
          }
        }
      }

      const groundY = terrain.getStandingHeight(e.pos.x, e.pos.z, roof ? Math.min(previous.y, roof.baseY - 1) : previous.y) + 0.2;
      if (!shouldExplode && e.pos.y <= groundY) {
        e.pos.y = groundY;
        if (e.explodeOnImpact) {
          shouldExplode = true;
        } else {
          terrain.getNormal(e.pos.x, e.pos.z, normal);
          const vn = e.vel.dot(normal);
          if (vn < -1.5) {
            e.vel.addScaledVector(normal, -1.48 * vn);
            e.vel.multiplyScalar(0.76);
            if (engine.player && e.pos.distanceTo(engine.player.position) < 45) {
              engine.sound.playGrenadeBounce(0.18);
            }
          } else {
            e.vel.y = 0;
            e.vel.multiplyScalar(0.88);
          }
        }
      }

      if (e.shape === 'shell') {
        e.smokeTimer -= dt;
        if (shouldExplode) engine.effects.spawnTracer(previous, e.pos, 0xffdf87, .075);
        else if (e.smokeTimer <= 0) {
          e.smokeTimer = .022;
          engine.effects.spawnMissileTrail(e.pos, e.vel, true);
        }
      }
      if (shouldExplode) this._finishExplosive(i, e, engine);
      else e.mesh.position.copy(e.pos);
    }
  }

  // Run the same bounce and drag calculation without spawning a mesh or sound.
  predictFrag(launch, terrain) {
    const preview = { ...launch, pos: launch.origin.clone(), vel: launch.velocity.clone() };
    this._advanceFrag(preview, launch.fuse, { terrain });
    return preview.pos;
  }

  _advanceFrag(e, dt, engine) {
    const { terrain } = engine;
    const steps = Math.max(1, Math.ceil(dt * 120));
    const h = dt / steps;
    const normal = new THREE.Vector3(), next = new THREE.Vector3();
    for (let i = 0; i < steps; i++) {
      const submerged = e.pos.y < (terrain.getWaterLevel() ?? -Infinity);
      e.vel.multiplyScalar(Math.exp(-(submerged ? 5 : 0.075) * h));
      e.vel.y -= e.gravity * h * (submerged ? 0.48 : 1);
      next.copy(e.pos).addScaledVector(e.vel, h);
      const floor = terrain.getStandingHeight(next.x, next.z, e.pos.y);
      const ob = terrain.findHitObstacle(next, e.radius);
      let contact = false;
      let hard = false;
      if (ob && !(ob.slab && ob.baseY + ob.height <= floor + 0.001)) {
        const dx = next.x - ob.x, dz = next.z - ob.z;
        const top = ob.baseY + ob.height;
        if (e.pos.y >= top + e.radius - 0.005) normal.set(0, 1, 0);
        else if (e.pos.y <= ob.baseY - e.radius + 0.005) normal.set(0, -1, 0);
        else if (ob.bank !== undefined) normal.set(ob.sin, 0, ob.cos);
        else if (ob.halfWidth === undefined) normal.set(dx, 0, dz).normalize();
        else if (Math.abs(dx) - ob.halfWidth > Math.abs(dz) - ob.halfDepth) normal.set(Math.sign(dx), 0, 0);
        else normal.set(0, 0, Math.sign(dz));
        next.copy(e.pos);
        hard = ob.kind === 'wall' || ob.kind === 'rock';
        contact = true;
      } else if (next.y <= floor + e.radius) {
        next.y = floor + e.radius;
        hard = terrain.getSurfaceAt(next) === 'concrete';
        if (hard) normal.set(0, 1, 0);
        else terrain.getNormal(next.x, next.z, normal);
        contact = true;
      }
      if (contact) {
        const speed = -e.vel.dot(normal);
        if (speed > 0) {
          const bounce = speed > 1.25 ? (hard ? 0.49 : 0.31) : 0;
          e.vel.addScaledVector(normal, speed * (1 + bounce));
          e.vel.multiplyScalar(bounce ? 0.77 : Math.exp(-h * (hard ? 3.6 : 6.2)));
          if (bounce && !submerged && engine.player?.position.distanceToSquared(next) < 45 ** 2) {
            engine.sound.playGrenadeBounce(Math.min(0.4, speed * 0.026));
          }
        }
      }
      e.pos.copy(next);
      if (!e.mesh) continue;
      const spin = Math.min(18, e.vel.length() * 2.3);
      e.mesh.rotation.x += spin * h;
      e.mesh.rotation.z += spin * h * 0.62;
    }
    e.mesh?.position.copy(e.pos);
  }

  /**
   * A shell breaks through a thin roof and carries on to burst inside. Notes the
   * roof and how far the shell can go, measured from `from`, before it is out again.
   */
  _pierceRoof(e, from, direction, distance, engine) {
    const { terrain } = engine;
    const hit = terrain.traceStructures(from, direction, distance, e.radius);
    const roof = hit && (hit.obstacle.raisedOn ?? hit.obstacle);
    if (!roof?.thin) return;
    const entry = from.clone().addScaledVector(direction, hit.distance);
    // From below it meets the ceiling and bursts there.
    if (entry.y < roof.baseY - e.radius + .02) return;
    if (e.antiArmor) {
      // Leave the roof alone when something in front of it stops the shell.
      const end = e.pos.clone();
      e.pos.copy(from).addScaledVector(direction, Math.max(0, hit.distance - .05));
      const stopped = this._armorProjectileContact(e, from, engine);
      e.pos.copy(end);
      e.directVehicle = null;
      if (stopped) return;
    }
    const probe = new THREE.Vector3();
    let inside = false, left = hit.distance;
    for (let along = 0; along < 60; along += .25) {
      probe.copy(entry).addScaledVector(direction, along);
      if (probe.y < terrain.getStandingHeight(probe.x, probe.z, Infinity)) inside = true;
      else if (inside || along > 1.5) break;
      left = hit.distance + along;
    }
    e.pierced = { roof, left };
    terrain.damageObstacle(roof, e.vehicleDamage ?? e.damage, entry, engine, e.owner);
    engine.sound.playWorldImpact(roof.surface, entry, .9, 120);
  }

  _armorProjectileContact(explosive, previous, engine) {
    const direction = explosive.pos.clone().sub(previous);
    const distance = direction.length();
    if (distance < 0.0001) return null;
    direction.divideScalar(distance);
    const cover = engine.terrain.traceCover(previous, direction, distance,
      explosive.shape === 'shell' ? { step: .2, nearStep: .2, clearance: explosive.radius, without: explosive.pierced?.roof ?? null } : { openMesh: !explosive.sticky });
    let hitDistance = cover?.distance ?? distance;
    let hitVehicle = null;

    for (const vehicle of engine.vehicles) {
      if (!vehicle.alive || vehicle === explosive.sourceVehicle) continue;
      if (explosive.sticky && (vehicle.type === 'helicopter' || vehicle.type === 'gunboat')) continue;
      const team = vehicle.occupants[0]?.team ?? vehicle.team;
      if (explosive.owner?.team === team) continue;
      const center = vehicle.getCenter();
      const shellHeli = explosive.shape === 'shell' && vehicle.type === 'helicopter';
      const radius = vehicle.hitRadius + (explosive.sticky ? 0.03 : shellHeli ? 1.15 : 0.33);
      const travel = previous.distanceToSquared(center) <= radius * radius ? 0 :
        this._raySphereDist(previous, direction, center, radius);
      if (travel === null || travel > hitDistance) continue;
      hitVehicle = vehicle;
      hitDistance = travel;
    }
    let hitInfantry = false;
    if (explosive.shape === 'shell') {
      for (const s of engine.soldiers) {
        if (!s.alive || s.team === explosive.owner?.team || s.vehicle) continue;
        const center = s.position.clone();
        center.y += s.getCurrentHeight() * .5;
        const travel = this._raySphereDist(previous, direction, center, s.modelDef.radius + explosive.radius);
        if (travel === null || travel >= hitDistance) continue;
        hitDistance = travel;
        hitVehicle = null;
        hitInfantry = true;
      }
    }
    if (!hitVehicle && !cover && !hitInfantry) return null;

    explosive.pos.copy(previous).addScaledVector(direction, hitDistance);
    explosive.directVehicle = hitVehicle;
    if (!explosive.sticky) return 'impact';
    explosive.fuse = Math.min(explosive.fuse, 1.45);
    explosive.vel.set(0, 0, 0);
    explosive.attachment = {
      vehicle: hitVehicle,
      local: hitVehicle?.getStickyMount?.(explosive.pos) ??
        (hitVehicle ? hitVehicle.mesh.worldToLocal(explosive.pos.clone()) : null),
    };
    explosive.mesh.rotation.set(0, 0, 0);
    explosive.mesh.position.copy(explosive.pos);
    if (hitVehicle) engine.sound.playWorldImpact('metal', explosive.pos, 0.22, 48);
    return 'attached';
  }

  _finishExplosive(i, explosive, engine) {
    this.scene.remove(explosive.mesh);
    this.explosives.splice(i, 1);
    this._detonate(explosive, engine);
  }

  _updateNapalm(dt, engine) {
    for (let i = this.napalmZones.length - 1; i >= 0; i--) {
      const zone = this.napalmZones[i];
      zone.life -= dt;
      if (zone.life <= 0) {
        this.scene.remove(zone.mesh);
        this.napalmZones.splice(i, 1);
        continue;
      }
      zone.pulse -= dt;
      if (zone.pulse > 0) continue;
      zone.pulse += 0.8;
      engine.effects.spawnImpact(zone.pos, 0xff9e42, 7);
      for (const soldier of engine.soldiers) {
        if (!soldier.alive || soldier.team === zone.owner?.team || soldier.vehicle || soldier.parachuting) continue;
        const dx = soldier.position.x - zone.pos.x;
        const dz = soldier.position.z - zone.pos.z;
        if (dx * dx + dz * dz < zone.radius ** 2 && Math.abs(soldier.position.y - zone.pos.y) < 4) {
          soldier.takeDamage(14, zone.owner, 'Napalm', null, engine);
        }
      }
    }
  }

  _detonate(e, engine) {
    const burstColor = e.shape === 'flak' ? 0x334155 : e.markerTarget ? e.baseColor : 0xff7b29;
    if (e.napalm) {
      const ground = engine.terrain.getHeight(e.pos.x, e.pos.z);
      if (ground >= (engine.terrain.getWaterLevel() ?? -Infinity)) {
        const pos = new THREE.Vector3(e.pos.x, ground + 0.25, e.pos.z);
        const mesh = new THREE.Mesh(this._napalmGeo, this._napalmMat);
        mesh.position.copy(pos);
        mesh.scale.setScalar(e.blastRadius);
        this.scene.add(mesh);
        this.napalmZones.push({ pos, mesh, radius: e.blastRadius, life: 4.1, pulse: 0.8, owner: e.owner });
      }
    }
    if (!e.napalm && e.shape !== 'flak') engine.terrain.craters.dig(e.pos, e.blastRadius);
    engine.effects.spawnExplosion(e.pos, e.blastRadius, burstColor, e.shape === 'shell' || e.shape === 'howitzer' ? e.shape : '');
    engine.sound.playWorldExplosion(e.pos, e.blastRadius);

    if (engine.player) {
      const dist = e.pos.distanceTo(engine.player.position);
      const felt = e.shape === 'howitzer' ? 95 : 42;
      if (dist < felt) {
        engine.cameraRig.addShake((e.shape === 'howitzer' ? 1.15 : .85) * (1 - dist / felt) ** (e.shape === 'howitzer' ? 1.6 : 1));
      }
    }

    engine.terrain.damageObstaclesInRadius(e.pos, e.blastRadius, e.damage, engine, e.owner, e.shape === 'shell' || e.shape === 'howitzer');

    // Tank shells and rockets inflict real friendly fire on allies & friendly vehicles!
    const friendlyFire = Boolean(
      e.friendlyFire ||
      e.shape === 'shell' ||
      /tank cannon|rocket|bazooka|strafing/i.test(e.weaponName || '')
    );

    // The roof it came through no longer shields anyone from it.
    const roof = e.pierced?.roof ?? null;
    for (const s of engine.soldiers) {
      if (!s.alive || (s.vehicle?.type === 'tank' && s.seatIndex === 0)) continue;
      const isSelf = s === e.owner;
      if (!isSelf && !friendlyFire && e.owner && s.team === e.owner.team) continue;

      const center = new THREE.Vector3(s.position.x, s.position.y + s.getCurrentHeight() * 0.5, s.position.z);
      const dist = center.distanceTo(e.pos);
      if (dist <= e.blastRadius) {
        if (engine.terrain.structureBetween(e.pos, center, 0, roof)) continue;
        const frag = e.shape === 'grenade' && !e.explodeOnImpact;
        if (frag && engine.terrain.traceCover(e.pos, center.clone().sub(e.pos).normalize(), dist)) continue;
        const falloff = frag ? 1 - THREE.MathUtils.smoothstep(dist, 1.25, e.blastRadius)
          : 1 - (dist / e.blastRadius) * 0.72;
        // A big shell kills outright close in, and mostly wounds at the rim.
        const dmg = e.damage * (e.shape === 'howitzer' ? 1 - .82 * Math.min(1, dist / e.blastRadius) ** .8 : blastDamageFactor(falloff)) * (isSelf ? 0.35 : 1.0);
        const kb = center.sub(e.pos).normalize().multiplyScalar(12 * falloff);
        kb.y = Math.max(kb.y, 7 * falloff);
        s.takeDamage(dmg, e.owner, e.weaponName, kb, engine);
      }
    }

    for (const v of engine.vehicles) {
      if (!v.alive) continue;
      if (v === e.sourceVehicle || (e.owner && e.owner.vehicle === v)) continue;
      const vehTeam = v.occupants[0]?.team ?? v.team;
      if (v.type === 'helicopter' && e.owner?.team === vehTeam) continue;
      if (!friendlyFire && (e.antiArmor || v.type === 'tank') && e.owner?.team === vehTeam) continue;
      const center = v.getCenter();
      const dist = center.distanceTo(e.pos);
      if (v === e.directVehicle || dist <= e.blastRadius + v.hitRadius) {
        if (v !== e.directVehicle && engine.terrain.structureBetween(e.pos, center, 0, roof)) continue;
        const falloff = v === e.directVehicle ? 1 : Math.max(0.3, 1 - dist / (e.blastRadius + v.hitRadius));
        const lethal = e.shape === 'shell' && v.type === 'helicopter' &&
          (v === e.directVehicle || dist <= v.hitRadius + 2.4);
        const damage = lethal ? v.hp + v.armor + 100 : (e.vehicleDamage ?? e.damage * 1.25) * blastDamageFactor(falloff);
        const hitDir = !e.attachment && e.vel.lengthSq() > 1 ? e.vel.clone().normalize() : null;
        v.takeDamage(damage, e.owner, e.weaponName, engine, true, e.antiArmor, {
          smallArms: Boolean(e.smallArms),
          hitDir,
          hitPoint: e.pos,
        });
      }
    }

    // Also damage shootable drones caught in blast!
    if (engine.drones) {
      for (const dr of engine.drones.drones) {
        if (!dr.alive || (!friendlyFire && e.owner && dr.team === e.owner.team)) continue;
        if (dr.position.distanceTo(e.pos) <= e.blastRadius + dr.hitRadius) {
          engine.drones.damageDrone(dr, e.vehicleDamage ?? e.damage, e.owner, e.weaponName, engine);
        }
      }
    }
  }

  aimAtVehicle(origin, terrainAim, vehicles, ownVehicle) {
    const direction = terrainAim.clone().sub(origin);
    const range = direction.length();
    if (range <= 0) return terrainAim;
    direction.divideScalar(range);
    let closest = range;
    for (const vehicle of vehicles) {
      if (!vehicle.alive || vehicle === ownVehicle) continue;
      const center = vehicle.getCenter();
      const surface = this._raySphereDist(origin, direction, center, vehicle.hitRadius);
      if (surface === null || surface >= closest) continue;
      closest = surface;
    }
    return closest < range ? origin.clone().addScaledVector(direction, closest + 0.06) : terrainAim;
  }

  _raySphereDist(origin, dir, center, radius) {
    const ocX = origin.x - center.x;
    const ocY = origin.y - center.y;
    const ocZ = origin.z - center.z;
    const b = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
    const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t >= 0) return t;
    const t2 = -b + Math.sqrt(disc);
    return t2 >= 0 ? t2 : null;
  }

  clear() {
    for (const e of this.explosives) {
      this.scene.remove(e.mesh);
    }
    this.explosives.length = 0;
    this.bullets.length = 0;
    for (const zone of this.napalmZones) this.scene.remove(zone.mesh);
    this.napalmZones.length = 0;
  }
}
