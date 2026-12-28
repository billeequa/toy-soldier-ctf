import * as THREE from 'three';

/**
 * Lightweight visual FX pool: tracers, explosions, shockwave rings, dust puffs.
 */
export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.tracers = [];
    this.rings = [];

    this._particleGeo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
    this._ringGeo = new THREE.RingGeometry(0.4, 0.9, 18);
    this._ringGeo.rotateX(-Math.PI / 2);
  }

  spawnTracer(from, to, color = 0xfff3a8, duration = 0.08) {
    const geom = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const line = new THREE.Line(geom, mat);
    this.scene.add(line);
    this.tracers.push({ line, life: duration, maxLife: duration });
  }

  spawnExplosion(pos, radius = 7, color = 0xff7b29) {
    // Expanding shockwave sphere + ring
    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(1.2, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9 })
    );
    flash.position.copy(pos);
    this.scene.add(flash);
    this.rings.push({ mesh: flash, life: 0.32, maxLife: 0.32, targetScale: radius * 0.72 });

    // Burst debris & fire particles
    const count = 18;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xfef08a : i % 3 === 1 ? color : 0x475569,
        transparent: true,
        opacity: 1,
      });
      const m = new THREE.Mesh(this._particleGeo, mat);
      m.position.copy(pos);
      const speed = 5 + Math.random() * 14;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.65;
      const vel = new THREE.Vector3(
        Math.cos(theta) * Math.sin(phi) * speed,
        Math.cos(phi) * speed + 4,
        Math.sin(theta) * Math.sin(phi) * speed
      );
      const s = 0.6 + Math.random() * 1.4;
      m.scale.setScalar(s);
      this.scene.add(m);
      this.particles.push({ mesh: m, vel, life: 0.45 + Math.random() * 0.4, maxLife: 0.85, gravity: 24 });
    }
  }

  spawnImpact(pos, color = 0xfef08a, count = 5) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
      const m = new THREE.Mesh(this._particleGeo, mat);
      m.position.copy(pos);
      m.scale.setScalar(0.45);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 8,
        2 + Math.random() * 6,
        (Math.random() - 0.5) * 8
      );
      this.scene.add(m);
      this.particles.push({ mesh: m, vel, life: 0.25 + Math.random() * 0.15, maxLife: 0.4, gravity: 22 });
    }
  }

  spawnHopDust(pos) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xd6d3c4, transparent: true, opacity: 0.65 });
    const m = new THREE.Mesh(this._particleGeo, mat);
    m.position.set(pos.x + (Math.random() - 0.5) * 0.5, pos.y + 0.15, pos.z + (Math.random() - 0.5) * 0.5);
    m.scale.setScalar(0.5);
    const vel = new THREE.Vector3((Math.random() - 0.5) * 2, 1.4 + Math.random(), (Math.random() - 0.5) * 2);
    this.scene.add(m);
    this.particles.push({ mesh: m, vel, life: 0.28, maxLife: 0.28, gravity: 4 });
  }

  update(dt) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.line);
        t.line.geometry.dispose();
        t.line.material.dispose();
        this.tracers.splice(i, 1);
      } else {
        t.line.material.opacity = t.life / t.maxLife;
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
      } else {
        const p = 1 - r.life / r.maxLife;
        const s = 0.5 + p * r.targetScale;
        r.mesh.scale.setScalar(s);
        r.mesh.material.opacity = (1 - p) * 0.85;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= p.gravity * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += dt * 6;
        p.mesh.rotation.y += dt * 4;
        p.mesh.material.opacity = Math.max(0, p.life / p.maxLife);
      }
    }
  }
}
