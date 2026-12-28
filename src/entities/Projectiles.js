import * as THREE from 'three';

/**
 * Handles:
 * - Instant HITSCAN gunfire with realistic distance DAMAGE FALLOFF and destructible prop hits
 * - Physical arcing explosives: hand grenades, grenade launcher shells, and 3D MISSILE rockets!
 */
export class ProjectileManager {
  constructor(scene) {
    this.scene = scene;
    this.explosives = [];
    this._sphereGeo = new THREE.SphereGeometry(1, 8, 8);
  }

  fireHitscan({
    origin,
    direction,
    maxRange = 250,
    damage,
    falloffStart = 60,
    falloffEnd = 160,
    minDamageMult = 0.45,
    owner,
    weaponName,
    color = 0xfff3a8,
    engine,
  }) {
    const { terrain, soldiers, vehicles, effects } = engine;
    const dir = direction.clone().normalize();
    let bestDist = maxRange;
    let hitSoldier = null;
    let hitVehicle = null;
    let hitObstacle = null;
    let hitGround = false;

    // 1. Enemy soldiers
    for (const s of soldiers) {
      if (!s.alive || s === owner) continue;
      if (owner && s.team === owner.team) continue;
      if (s.vehicle && s.vehicle.type === 'helicopter') continue;

      const r = s.modelDef.radius * 1.12;
      const h = s.getCurrentHeight();
      const torsoCenter = new THREE.Vector3(s.position.x, s.position.y + h * 0.48, s.position.z);
      const headCenter = new THREE.Vector3(s.position.x, s.position.y + h * 0.86, s.position.z);

      const dTorso = this._raySphereDist(origin, dir, torsoCenter, Math.max(r, h * 0.34));
      const dHead = this._raySphereDist(origin, dir, headCenter, r * 0.68);
      const d = dTorso !== null && dHead !== null ? Math.min(dTorso, dHead) : (dTorso ?? dHead);

      if (d !== null && d < bestDist) {
        bestDist = d;
        hitSoldier = s;
        hitVehicle = null;
      }
    }

    // 2. Vehicles
    for (const v of vehicles) {
      if (!v.alive) continue;
      if (owner && owner.vehicle === v) continue;
      const d = this._raySphereDist(origin, dir, v.getCenter(), v.hitRadius);
      if (d !== null && d < bestDist) {
        bestDist = d;
        hitVehicle = v;
        hitSoldier = null;
      }
    }

    // 3. Terrain & destructible props
    const step = 2.0;
    const p = new THREE.Vector3();
    for (let dist = 1.5; dist < bestDist; dist += step) {
      p.copy(origin).addScaledVector(dir, dist);
      const ob = terrain.findHitObstacle(p);
      if (ob) {
        bestDist = Math.max(0.5, dist - step * 0.35);
        hitSoldier = null;
        hitVehicle = null;
        hitObstacle = ob;
        break;
      }
      if (p.y <= terrain.getHeight(p.x, p.z)) {
        bestDist = Math.max(0.5, dist - step * 0.35);
        hitSoldier = null;
        hitVehicle = null;
        hitGround = true;
        break;
      }
    }

    const hitPoint = origin.clone().addScaledVector(dir, bestDist);

    // Distance damage falloff calculation
    let finalDamage = damage;
    if (falloffStart && falloffEnd && bestDist > falloffStart) {
      const t = Math.min(1, (bestDist - falloffStart) / Math.max(1, falloffEnd - falloffStart));
      finalDamage = damage * (1 - t * (1 - minDamageMult));
    }

    effects.spawnTracer(origin, hitPoint, color, 0.085);

    if (hitSoldier) {
      const kb = dir.clone().multiplyScalar(2.6);
      kb.y = 1.0;
      hitSoldier.takeDamage(finalDamage, owner, weaponName, kb, engine);
      effects.spawnImpact(hitPoint, hitSoldier.shield > 0 ? 0x38bdf8 : 0xfef08a, 5);
    } else if (hitVehicle) {
      hitVehicle.takeDamage(finalDamage, owner, weaponName, engine, false);
      effects.spawnImpact(hitPoint, 0xf97316, 5);
    } else if (hitObstacle) {
      terrain.damageObstacle(hitObstacle, finalDamage, hitPoint, engine, owner);
    } else if (hitGround) {
      effects.spawnImpact(hitPoint, 0xd6d3c4, 3);
    }

    return hitPoint;
  }

  _buildMissileMesh() {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.4 });
    const noseMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.25 });
    const finMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.5 });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa62b });

    // Cylindrical fuselage along +Z (so mesh.lookAt(pos + vel) aims nose forward!)
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.35, 10).rotateX(Math.PI / 2), bodyMat);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.45, 10).rotateX(Math.PI / 2), noseMat);
    nose.position.z = 0.9;

    // 4 cruciform rear stabilizer fins
    const finH = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.03, 0.32), finMat);
    finH.position.z = -0.52;
    const finV = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.54, 0.32), finMat);
    finV.position.z = -0.52;

    // Rocket thruster flame cone at rear (-Z)
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.55, 8).rotateX(-Math.PI / 2), flameMat);
    flame.position.z = -0.95;

    g.add(body, nose, finH, finV, flame);
    return g;
  }

  spawnExplosive({
    origin,
    velocity,
    owner,
    weaponName,
    damage = 80,
    blastRadius = 7.5,
    fuse = 1.8,
    explodeOnImpact = false,
    gravity = 26,
    color = 0x22c55e,
    radius = 0.22,
    shape = 'grenade', // 'grenade' | 'missile'
  }) {
    let mesh;
    if (shape === 'missile') {
      mesh = this._buildMissileMesh();
      mesh.position.copy(origin);
      mesh.lookAt(origin.clone().add(velocity));
    } else {
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.3,
        roughness: 0.4,
      });
      mesh = new THREE.Mesh(this._sphereGeo, mat);
      mesh.scale.setScalar(radius);
      mesh.position.copy(origin);
    }
    this.scene.add(mesh);

    this.explosives.push({
      mesh,
      shape,
      pos: origin.clone(),
      vel: velocity.clone(),
      owner,
      weaponName,
      damage,
      blastRadius,
      fuse,
      maxFuse: fuse,
      explodeOnImpact,
      gravity,
      baseColor: color,
      smokeTimer: 0,
    });
  }

  update(dt, engine) {
    const { terrain, soldiers, vehicles } = engine;
    const normal = new THREE.Vector3();

    for (let i = this.explosives.length - 1; i >= 0; i--) {
      const e = this.explosives[i];
      e.fuse -= dt;
      e.vel.y -= e.gravity * dt;
      e.pos.addScaledVector(e.vel, dt);
      e.mesh.position.copy(e.pos);

      if (e.shape === 'missile') {
        e.mesh.lookAt(e.pos.clone().add(e.vel));
        e.smokeTimer -= dt;
        if (e.smokeTimer <= 0) {
          e.smokeTimer = 0.035;
          engine.effects.spawnHopDust(e.pos);
        }
      } else {
        e.mesh.rotation.x += dt * 7;
        e.mesh.rotation.z += dt * 5;
        if (!e.explodeOnImpact) {
          const blinkFreq = 6 + (1 - Math.max(0, e.fuse) / e.maxFuse) * 20;
          const glow = Math.sin(e.fuse * blinkFreq * Math.PI) > 0;
          e.mesh.material.color.setHex(glow ? 0xef4444 : e.baseColor);
        }
      }

      let shouldExplode = e.fuse <= 0;

      if (!shouldExplode && e.explodeOnImpact) {
        for (const s of soldiers) {
          if (!s.alive || s === e.owner) continue;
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
            if (!v.alive || (e.owner && e.owner.vehicle === v)) continue;
            if (e.pos.distanceTo(v.getCenter()) < v.hitRadius + 0.65) {
              shouldExplode = true;
              break;
            }
          }
        }
      }

      const hitOb = !shouldExplode ? terrain.findHitObstacle(e.pos) : null;
      if (hitOb) {
        if (e.explodeOnImpact) {
          shouldExplode = true;
        } else {
          e.vel.x *= -0.45;
          e.vel.z *= -0.45;
        }
      }

      const groundY = terrain.getHeight(e.pos.x, e.pos.z) + 0.2;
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

      if (shouldExplode) {
        this._detonate(e, engine);
        this.scene.remove(e.mesh);
        this.explosives.splice(i, 1);
      }
    }
  }

  _detonate(e, engine) {
    engine.effects.spawnExplosion(e.pos, e.blastRadius, 0xff7b29);

    if (engine.player) {
      const dist = e.pos.distanceTo(engine.player.position);
      if (dist < 130) {
        engine.sound.playExplosion(0.55 * (1 - dist / 130));
      }
      if (dist < 26) {
        engine.cameraRig.addShake(0.62 * (1 - dist / 26));
      }
    }

    // Damage destructible props inside blast radius!
    engine.terrain.damageObstaclesInRadius(e.pos, e.blastRadius, e.damage, engine, e.owner);

    for (const s of engine.soldiers) {
      if (!s.alive) continue;
      const isSelf = s === e.owner;
      if (!isSelf && e.owner && s.team === e.owner.team) continue;

      const center = new THREE.Vector3(s.position.x, s.position.y + s.getCurrentHeight() * 0.5, s.position.z);
      const dist = center.distanceTo(e.pos);
      if (dist <= e.blastRadius) {
        const falloff = 1 - (dist / e.blastRadius) * 0.72;
        const dmg = e.damage * falloff * (isSelf ? 0.35 : 1.0);
        const kb = center.sub(e.pos).normalize().multiplyScalar(13 * falloff);
        kb.y = Math.max(kb.y, 7.5 * falloff);
        s.takeDamage(dmg, e.owner, e.weaponName, kb, engine);
      }
    }

    for (const v of engine.vehicles) {
      if (!v.alive) continue;
      if (e.owner && e.owner.vehicle === v) continue;
      const dist = v.getCenter().distanceTo(e.pos);
      if (dist <= e.blastRadius + v.hitRadius) {
        const falloff = Math.max(0.25, 1 - dist / (e.blastRadius + v.hitRadius));
        v.takeDamage(e.damage * 1.25 * falloff, e.owner, e.weaponName, engine, true);
      }
    }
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
  }
}
