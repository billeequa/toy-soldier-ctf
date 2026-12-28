import * as THREE from 'three';

/**
 * Handles:
 * - Instant HITSCAN gunfire (rifle, SMG, shotgun, sniper, helicopter minigun)
 *   with crisp tracer beams and exact ray-vs-entity/terrain/obstacle hits.
 * - Physical arcing explosives (hand grenades, grenade launcher rounds, helicopter rockets).
 */
export class ProjectileManager {
  constructor(scene) {
    this.scene = scene;
    this.explosives = [];
    this._sphereGeo = new THREE.SphereGeometry(1, 8, 8);
  }

  /**
   * Instant hitscan shot from `origin` along `direction`.
   * Checks enemy soldiers, enemy vehicles, cover obstacles, and terrain analytically.
   */
  fireHitscan({
    origin,
    direction,
    maxRange = 220,
    damage,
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
    let hitWorld = false;

    // 1. Check enemy soldiers (capsule/sphere approximation)
    for (const s of soldiers) {
      if (!s.alive || s === owner) continue;
      if (owner && s.team === owner.team) continue;
      if (s.vehicle && s.vehicle.type === 'helicopter') continue;

      const r = s.modelDef.radius * 1.12;
      const h = s.modelDef.height;
      // Check torso sphere & head sphere for accurate hitscan feel
      const torsoCenter = new THREE.Vector3(s.position.x, s.position.y + h * 0.48, s.position.z);
      const headCenter = new THREE.Vector3(s.position.x, s.position.y + h * 0.84, s.position.z);

      const dTorso = this._raySphereDist(origin, dir, torsoCenter, Math.max(r, h * 0.34));
      const dHead = this._raySphereDist(origin, dir, headCenter, r * 0.72);
      const d = dTorso !== null && dHead !== null ? Math.min(dTorso, dHead) : (dTorso ?? dHead);

      if (d !== null && d < bestDist) {
        bestDist = d;
        hitSoldier = s;
        hitVehicle = null;
      }
    }

    // 2. Check vehicles (skip shooter's own vehicle)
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

    // 3. March along ray up to bestDist to check terrain & cover obstacles
    const step = 2.0;
    const p = new THREE.Vector3();
    for (let dist = 1.5; dist < bestDist; dist += step) {
      p.copy(origin).addScaledVector(dir, dist);
      if (p.y <= terrain.getHeight(p.x, p.z) || terrain.hitsObstacle(p)) {
        // Refine hit point slightly
        bestDist = Math.max(0.5, dist - step * 0.4);
        hitSoldier = null;
        hitVehicle = null;
        hitWorld = true;
        break;
      }
    }

    const hitPoint = origin.clone().addScaledVector(dir, bestDist);

    // Draw crisp instant hitscan tracer
    effects.spawnTracer(origin, hitPoint, color, 0.085);

    if (hitSoldier) {
      const kb = dir.clone().multiplyScalar(3.2);
      kb.y = 1.3;
      hitSoldier.takeDamage(damage, owner, weaponName, kb, engine);
      effects.spawnImpact(hitPoint, 0xfef08a, 5);
    } else if (hitVehicle) {
      hitVehicle.takeDamage(damage, owner, weaponName, engine);
      effects.spawnImpact(hitPoint, 0xf97316, 5);
    } else if (hitWorld) {
      effects.spawnImpact(hitPoint, 0xd6d3c4, 3);
    }

    return hitPoint;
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
  }) {
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    const mesh = new THREE.Mesh(this._sphereGeo, mat);
    mesh.scale.setScalar(radius);
    mesh.position.copy(origin);
    this.scene.add(mesh);

    this.explosives.push({
      mesh,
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
      e.mesh.rotation.x += dt * 7;
      e.mesh.rotation.z += dt * 5;

      if (!e.explodeOnImpact) {
        const blinkFreq = 6 + (1 - Math.max(0, e.fuse) / e.maxFuse) * 20;
        const glow = Math.sin(e.fuse * blinkFreq * Math.PI) > 0;
        e.mesh.material.color.setHex(glow ? 0xef4444 : e.baseColor);
      }

      let shouldExplode = e.fuse <= 0;

      if (!shouldExplode && e.explodeOnImpact) {
        for (const s of soldiers) {
          if (!s.alive || s === e.owner) continue;
          if (e.owner && s.team === e.owner.team) continue;
          const dist = e.pos.distanceTo(
            new THREE.Vector3(s.position.x, s.position.y + s.modelDef.height * 0.5, s.position.z)
          );
          if (dist < s.modelDef.radius + 0.95) {
            shouldExplode = true;
            break;
          }
        }
        if (!shouldExplode) {
          for (const v of vehicles) {
            if (!v.alive || (e.owner && e.owner.vehicle === v)) continue;
            if (e.pos.distanceTo(v.getCenter()) < v.hitRadius + 0.55) {
              shouldExplode = true;
              break;
            }
          }
        }
      }

      if (!shouldExplode && terrain.hitsObstacle(e.pos)) {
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
            if (engine.player && e.pos.distanceTo(engine.player.position) < 40) {
              engine.sound.playGrenadeBounce(0.14);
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
        e.mesh.material.dispose();
        this.explosives.splice(i, 1);
      }
    }
  }

  _detonate(e, engine) {
    engine.effects.spawnExplosion(e.pos, e.blastRadius, 0xff7b29);

    if (engine.player) {
      const dist = e.pos.distanceTo(engine.player.position);
      if (dist < 110) {
        engine.sound.playExplosion(0.42 * (1 - dist / 110));
      }
      if (dist < 24) {
        engine.cameraRig.addShake(0.65 * (1 - dist / 24));
      }
    }

    for (const s of engine.soldiers) {
      if (!s.alive) continue;
      const isSelf = s === e.owner;
      if (!isSelf && e.owner && s.team === e.owner.team) continue;

      const center = new THREE.Vector3(s.position.x, s.position.y + s.modelDef.height * 0.5, s.position.z);
      const dist = center.distanceTo(e.pos);
      if (dist <= e.blastRadius) {
        const falloff = 1 - (dist / e.blastRadius) * 0.72;
        const dmg = e.damage * falloff * (isSelf ? 0.35 : 1.0);
        const kb = center.sub(e.pos).normalize().multiplyScalar(14 * falloff);
        kb.y = Math.max(kb.y, 8 * falloff);
        s.takeDamage(dmg, e.owner, e.weaponName, kb, engine);
      }
    }

    for (const v of engine.vehicles) {
      if (!v.alive) continue;
      if (e.owner && e.owner.vehicle === v) continue;
      const dist = v.getCenter().distanceTo(e.pos);
      if (dist <= e.blastRadius + v.hitRadius) {
        const falloff = Math.max(0.25, 1 - dist / (e.blastRadius + v.hitRadius));
        v.takeDamage(e.damage * 1.15 * falloff, e.owner, e.weaponName, engine);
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
      e.mesh.material.dispose();
    }
    this.explosives.length = 0;
  }
}
