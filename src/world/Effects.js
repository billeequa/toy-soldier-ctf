import * as THREE from 'three';

const MAX_TRACERS = 160;
const MAX_PARTICLES = 420;
const MAX_FLASHES = 14;
const MAX_CONTACT_SHADOWS = 48;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * ZERO-ALLOCATION POOLED VISUAL FX MANAGER
 * ========================================
 * Fixes GPU/WebGL lag & crashes during 6000 RPM minigun fire and 20v20 battles:
 * - ALL tracers render in 1 single pre-allocated LineSegments draw call!
 * - ALL debris/sparks/smoke render in 1 single InstancedMesh draw call!
 * - Explosion flashes reuse a fixed pool of 14 spheres (zero new materials/geometries per shot!).
 */
export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this._dummy = new THREE.Object3D();
    this._tmpColor = new THREE.Color();

    // 1. Single LineSegments ring buffer for ALL tracers
    this._tracerPositions = new Float32Array(MAX_TRACERS * 6);
    this._tracerColors = new Float32Array(MAX_TRACERS * 6);
    this._tracerLife = new Float32Array(MAX_TRACERS);
    this._tracerMaxLife = new Float32Array(MAX_TRACERS);
    this._tracerBaseColors = new Float32Array(MAX_TRACERS * 3);
    this._tracerCursor = 0;

    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.BufferAttribute(this._tracerPositions, 3));
    tGeo.setAttribute('color', new THREE.BufferAttribute(this._tracerColors, 3));
    tGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 600);
    const tMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.92 });
    this._tracerLines = new THREE.LineSegments(tGeo, tMat);
    this._tracerLines.frustumCulled = false;
    this.scene.add(this._tracerLines);

    // 2. Single InstancedMesh ring buffer for ALL particles/sparks/debris/smoke
    const pGeo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this._particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this._particleMesh.frustumCulled = false;
    this._particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this._pPos = new Float32Array(MAX_PARTICLES * 3);
    this._pVel = new Float32Array(MAX_PARTICLES * 3);
    this._pRot = new Float32Array(MAX_PARTICLES * 2);
    this._pScale = new Float32Array(MAX_PARTICLES);
    this._pGrav = new Float32Array(MAX_PARTICLES);
    this._pLife = new Float32Array(MAX_PARTICLES);
    this._pMaxLife = new Float32Array(MAX_PARTICLES);
    this._pCursor = 0;

    // Initialize all particle instances hidden (scale 0)
    this._dummy.scale.set(0, 0, 0);
    this._dummy.updateMatrix();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this._particleMesh.setMatrixAt(i, this._dummy.matrix);
      this._particleMesh.setColorAt(i, this._tmpColor.setHex(0xffffff));
    }
    this._particleMesh.instanceMatrix.needsUpdate = true;
    if (this._particleMesh.instanceColor) this._particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this._particleMesh);

    // 3. Fixed pool of explosion flash spheres (shared geometry)
    this._flashes = [];
    const fGeo = new THREE.SphereGeometry(1.0, 10, 8);
    for (let i = 0; i < MAX_FLASHES; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.85, depthWrite: false });
      const mesh = new THREE.Mesh(fGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this._flashes.push({ mesh, life: 0, maxLife: 0.3, targetScale: 4 });
    }
    this._flashCursor = 0;

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 48;
    const ctx = canvas.getContext('2d');
    const shade = ctx.createRadialGradient(24, 24, 2, 24, 24, 23);
    shade.addColorStop(0, 'rgba(18,21,19,0.45)');
    shade.addColorStop(0.55, 'rgba(18,21,19,0.22)');
    shade.addColorStop(1, 'rgba(18,21,19,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 48, 48);
    const contactMaterial = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false,
    });
    const contactGeometry = new THREE.PlaneGeometry(1.65, 1.46).rotateX(-Math.PI / 2);
    this._contactShadows = new THREE.InstancedMesh(contactGeometry, contactMaterial, MAX_CONTACT_SHADOWS);
    this._contactShadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._contactShadows.frustumCulled = false;
    this._contactShadows.count = 0;
    this._contactNormal = new THREE.Vector3();
    scene.add(this._contactShadows);
  }

  updateContactShadows(soldiers, terrain) {
    let count = 0;
    const water = terrain.getWaterLevel() ?? -Infinity;
    for (const soldier of soldiers) {
      if (!soldier.alive || soldier.vehicle || soldier.parachuting || (soldier.isPlayer && !soldier.rig.root.visible)) continue;
      const { x, y, z } = soldier.position;
      const floor = terrain.getHeight(x, z);
      const lift = Math.max(0, y - floor);
      if (floor < water || lift > 0.65) continue;
      const stamp = this._dummy;
      stamp.position.set(x, floor + 0.065, z);
      stamp.quaternion.setFromUnitVectors(UP, terrain.getNormal(x, z, this._contactNormal));
      stamp.scale.setScalar(1 - lift);
      stamp.updateMatrix();
      this._contactShadows.setMatrixAt(count++, stamp.matrix);
      if (count === MAX_CONTACT_SHADOWS) break;
    }
    this._contactShadows.count = count;
    this._contactShadows.instanceMatrix.needsUpdate = true;
  }

  spawnTracer(from, to, color = 0xfff3a8, duration = 0.065) {
    const i = this._tracerCursor;
    this._tracerCursor = (this._tracerCursor + 1) % MAX_TRACERS;

    const pIdx = i * 6;
    this._tracerPositions[pIdx] = from.x;
    this._tracerPositions[pIdx + 1] = from.y;
    this._tracerPositions[pIdx + 2] = from.z;
    this._tracerPositions[pIdx + 3] = to.x;
    this._tracerPositions[pIdx + 4] = to.y;
    this._tracerPositions[pIdx + 5] = to.z;

    this._tmpColor.setHex(color);
    const cBase = i * 3;
    this._tracerBaseColors[cBase] = this._tmpColor.r;
    this._tracerBaseColors[cBase + 1] = this._tmpColor.g;
    this._tracerBaseColors[cBase + 2] = this._tmpColor.b;

    this._tracerColors[pIdx] = this._tmpColor.r;
    this._tracerColors[pIdx + 1] = this._tmpColor.g;
    this._tracerColors[pIdx + 2] = this._tmpColor.b;
    this._tracerColors[pIdx + 3] = this._tmpColor.r;
    this._tracerColors[pIdx + 4] = this._tmpColor.g;
    this._tracerColors[pIdx + 5] = this._tmpColor.b;

    this._tracerLife[i] = duration;
    this._tracerMaxLife[i] = duration;
  }

  _spawnParticle(x, y, z, vx, vy, vz, scale, life, gravity, hexColor) {
    const i = this._pCursor;
    this._pCursor = (this._pCursor + 1) % MAX_PARTICLES;

    const p3 = i * 3;
    this._pPos[p3] = x;
    this._pPos[p3 + 1] = y;
    this._pPos[p3 + 2] = z;
    this._pVel[p3] = vx;
    this._pVel[p3 + 1] = vy;
    this._pVel[p3 + 2] = vz;
    this._pRot[i * 2] = Math.random() * 6;
    this._pRot[i * 2 + 1] = Math.random() * 6;
    this._pScale[i] = scale;
    this._pGrav[i] = gravity;
    this._pLife[i] = life;
    this._pMaxLife[i] = life;

    this._tmpColor.setHex(hexColor);
    this._particleMesh.setColorAt(i, this._tmpColor);
    if (this._particleMesh.instanceColor) this._particleMesh.instanceColor.needsUpdate = true;
  }

  spawnExplosion(pos, radius = 7, color = 0xff7b29) {
    const f = this._flashes[this._flashCursor];
    this._flashCursor = (this._flashCursor + 1) % MAX_FLASHES;
    f.mesh.position.copy(pos);
    f.mesh.scale.setScalar(0.8);
    f.mesh.material.color.setHex(color === 0x334155 ? 0x475569 : 0xffc857);
    f.mesh.material.opacity = 0.85;
    f.mesh.visible = true;
    f.life = 0.32;
    f.maxLife = 0.32;
    f.targetScale = radius * 0.72;

    const count = 14;
    for (let k = 0; k < count; k++) {
      const speed = 5 + Math.random() * 13;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.65;
      const col = k % 3 === 0 ? 0xfef08a : k % 3 === 1 ? color : 0x3f4752;
      this._spawnParticle(
        pos.x,
        pos.y,
        pos.z,
        Math.cos(theta) * Math.sin(phi) * speed,
        Math.cos(phi) * speed + 3.5,
        Math.sin(theta) * Math.sin(phi) * speed,
        0.75 + Math.random() * 1.4,
        0.42 + Math.random() * 0.38,
        22,
        col
      );
    }
  }

  spawnMuzzleFlash(position, direction) {
    const { x, y, z } = position;
    this._spawnParticle(x, y, z, direction.x * 5, direction.y * 5, direction.z * 5, 0.31, 0.048, 0, 0xffcd75);
  }

  spawnImpact(pos, color = 0xfef08a, count = 3) {
    const capped = Math.min(4, count);
    for (let k = 0; k < capped; k++) {
      this._spawnParticle(
        pos.x,
        pos.y,
        pos.z,
        (Math.random() - 0.5) * 7.5,
        2 + Math.random() * 5,
        (Math.random() - 0.5) * 7.5,
        0.42,
        0.2 + Math.random() * 0.14,
        22,
        color
      );
    }
  }

  spawnHopDust(pos) {
    this._spawnParticle(
      pos.x + (Math.random() - 0.5) * 0.4,
      pos.y + 0.15,
      pos.z + (Math.random() - 0.5) * 0.4,
      (Math.random() - 0.5) * 1.8,
      1.1 + Math.random() * 0.9,
      (Math.random() - 0.5) * 1.8,
      0.55,
      0.26,
      3.5,
      0xc7c2b4
    );
  }

  update(dt) {
    // 1. Update pooled tracer lines
    let tracersDirty = false;
    for (let i = 0; i < MAX_TRACERS; i++) {
      if (this._tracerLife[i] > 0) {
        this._tracerLife[i] -= dt;
        tracersDirty = true;
        const pIdx = i * 6;
        if (this._tracerLife[i] <= 0) {
          this._tracerPositions[pIdx] = 0;
          this._tracerPositions[pIdx + 1] = -9999;
          this._tracerPositions[pIdx + 2] = 0;
          this._tracerPositions[pIdx + 3] = 0;
          this._tracerPositions[pIdx + 4] = -9999;
          this._tracerPositions[pIdx + 5] = 0;
        } else {
          const fade = this._tracerLife[i] / this._tracerMaxLife[i];
          const cBase = i * 3;
          const r = this._tracerBaseColors[cBase] * fade;
          const g = this._tracerBaseColors[cBase + 1] * fade;
          const b = this._tracerBaseColors[cBase + 2] * fade;
          this._tracerColors[pIdx] = r;
          this._tracerColors[pIdx + 1] = g;
          this._tracerColors[pIdx + 2] = b;
          this._tracerColors[pIdx + 3] = r;
          this._tracerColors[pIdx + 4] = g;
          this._tracerColors[pIdx + 5] = b;
        }
      }
    }
    if (tracersDirty) {
      this._tracerLines.geometry.attributes.position.needsUpdate = true;
      this._tracerLines.geometry.attributes.color.needsUpdate = true;
    }

    // 2. Update pooled instanced particles
    let particlesDirty = false;
    const dummy = this._dummy;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this._pLife[i] > 0) {
        this._pLife[i] -= dt;
        particlesDirty = true;
        if (this._pLife[i] <= 0) {
          dummy.scale.set(0, 0, 0);
          dummy.position.set(0, -9999, 0);
          dummy.updateMatrix();
          this._particleMesh.setMatrixAt(i, dummy.matrix);
        } else {
          const p3 = i * 3;
          this._pVel[p3 + 1] -= this._pGrav[i] * dt;
          this._pPos[p3] += this._pVel[p3] * dt;
          this._pPos[p3 + 1] += this._pVel[p3 + 1] * dt;
          this._pPos[p3 + 2] += this._pVel[p3 + 2] * dt;
          this._pRot[i * 2] += dt * 5;
          this._pRot[i * 2 + 1] += dt * 4;

          const s = this._pScale[i] * Math.min(1, (this._pLife[i] / this._pMaxLife[i]) * 1.4);
          dummy.position.set(this._pPos[p3], this._pPos[p3 + 1], this._pPos[p3 + 2]);
          dummy.rotation.set(this._pRot[i * 2], this._pRot[i * 2 + 1], 0);
          dummy.scale.set(s, s, s);
          dummy.updateMatrix();
          this._particleMesh.setMatrixAt(i, dummy.matrix);
        }
      }
    }
    if (particlesDirty) {
      this._particleMesh.instanceMatrix.needsUpdate = true;
    }

    // 3. Update pooled explosion flash spheres
    for (let i = 0; i < MAX_FLASHES; i++) {
      const f = this._flashes[i];
      if (f.life > 0) {
        f.life -= dt;
        if (f.life <= 0) {
          f.mesh.visible = false;
        } else {
          const p = 1 - f.life / f.maxLife;
          f.mesh.scale.setScalar(0.6 + p * f.targetScale);
          f.mesh.material.opacity = (1 - p) * 0.8;
        }
      }
    }
  }
}
