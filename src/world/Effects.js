import { FallenSoldiers } from './FieldFigures.js';
import { MAX_TEAM_SIZE } from '../core/MatchOptions.js';
import * as THREE from '#three';

const MAX_TRACERS = 200;
const MAX_PARTICLES = 640;
const MAX_FLASHES = 24;
const MAX_CONTACT_SHADOWS = MAX_TEAM_SIZE * 2;
const MAX_PUFFS = 128;
const MAX_PRECIP = 520;
const SURFACE_DUST = {
  concrete: 0xc6beb0, wood: 0xc39c71, snow: 0xe3f2fc, sand: 0xe0b988, water: 0xbdebf4,
};
const AIR = {
  loam: { dust: 0xb98660, wind: .68, drift: 0 },
  snow: { dust: 0xdaecf6, wind: .95, drift: 1 },
  sand: { dust: 0xd5a378, wind: 1.65, drift: 2 },
  coral: { dust: 0xc6b38f, wind: .86, drift: 0 },
};
const UP = new THREE.Vector3(0, 1, 0);

/**
 * ZERO-ALLOCATION POOLED VISUAL FX MANAGER
 * ========================================
 * Fixes GPU/WebGL lag & crashes during 6000 RPM minigun fire and 20v20 battles:
 * - ALL tracers render in 1 single pre-allocated LineSegments draw call!
 * - Debris and sparks share one instanced batch; soft puffs share a second batch.
 * - Explosion flashes reuse a fixed pool of 14 spheres (zero new materials/geometries per shot!).
 */
export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.bodies = new FallenSoldiers(scene);
    // Keep tread impressions independent of the bullet and blast mark budget.
    this.scars = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x241b12, transparent: true, opacity: .58,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, depthWrite: false }), 768);
    this.scars.count = this.scarCursor = 0;
    this.scars.frustumCulled = false;
    this.stamp = new THREE.Object3D();
    this.stampNormal = new THREE.Vector3();
    this.trails = new WeakMap();
    this.treads = new THREE.InstancedMesh(this.scars.geometry, this.scars.material, 8192);
    this.treads.count = this.treadCursor = 0;
    this.treads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.treadCells = new Uint32Array(this.treads.instanceMatrix.count);
    this.scarCells = new Uint32Array(this.scars.instanceMatrix.count);
    this.treads.frustumCulled = false;
    scene.add(this.scars, this.treads);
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

    this._pColors = new Float32Array(MAX_PARTICLES * 3);
    this._particleMesh.setColorAt(0, this._tmpColor);
    this._particleMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this._particleMesh.count = 0;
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

    const puffGeometry = new THREE.PlaneGeometry(1, 1);
    this._puffAlpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS), 1);
    this._puffColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 3), 3);
    puffGeometry.setAttribute('puffAlpha', this._puffAlpha.setUsage(THREE.DynamicDrawUsage));
    puffGeometry.setAttribute('puffColor', this._puffColor.setUsage(THREE.DynamicDrawUsage));
    const puffMaterial = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true, uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      vertexShader: `
        #include <fog_pars_vertex>
        attribute float puffAlpha;
        attribute vec3 puffColor;
        varying vec2 vPuff;
        varying vec4 vColor;
        void main() {
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
          float size = length(instanceMatrix[0].xyz);
          mvPosition.xy += position.xy * size;
          gl_Position = projectionMatrix * mvPosition;
          vPuff = uv * 2. - 1.;
          vColor = vec4(puffColor, puffAlpha);
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <fog_pars_fragment>
        varying vec2 vPuff;
        varying vec4 vColor;
        void main() {
          float silhouette = 1. - smoothstep(.17, 1., length(vPuff));
          float wisps = .78 + .22 * sin(12. * vPuff.x + 8. * vPuff.y) * cos(9. * vPuff.y);
          gl_FragColor = vec4(vColor.rgb, vColor.a * silhouette * wisps);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this._puffMesh = new THREE.InstancedMesh(puffGeometry, puffMaterial, MAX_PUFFS);
    this._puffMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._puffMesh.frustumCulled = false;
    this._puffMesh.count = 0;
    this._puffs = Array.from({ length: MAX_PUFFS }, () => ({ life: 0 }));
    this._puffCursor = 0;
    this._quality = 'full';
    this._air = AIR.loam;
    this._weatherClock = 0;
    this._weatherPhase = 0;
    this._weatherKind = 'rain';
    this._weatherIntensity = 0.8;
    this._dynamicWeather = true;
    this._weatherPosition = new THREE.Vector3();
    scene.add(this._puffMesh);

    // 4. Single LineSegments draw call for intense 3D Rain / Blizzard / Sandstorm streaks!
    this._precipPos = new Float32Array(MAX_PRECIP * 6);
    this._precipState = new Float32Array(MAX_PRECIP * 3); // x, y, z offsets relative to camera volume
    for (let i = 0; i < MAX_PRECIP; i++) {
      this._precipState[i * 3] = (Math.random() - 0.5) * 68;
      this._precipState[i * 3 + 1] = Math.random() * 34;
      this._precipState[i * 3 + 2] = (Math.random() - 0.5) * 68;
    }
    const prGeo = new THREE.BufferGeometry();
    prGeo.setAttribute('position', new THREE.BufferAttribute(this._precipPos, 3));
    prGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 600);
    this._precipMat = new THREE.LineBasicMaterial({
      color: 0xd6ecff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this._precipLines = new THREE.LineSegments(prGeo, this._precipMat);
    this._precipLines.frustumCulled = false;
    this._precipLines.visible = false;
    scene.add(this._precipLines);
  }

  spawnBody(position, yaw, team, terrain) {
    this.bodies.add(position, yaw, team, terrain);
  }

  clear() {
    this.bodies.clear();
    this.scars.count = this.scarCursor = 0;
    this.treads.count = this.treadCursor = 0;
    this.trails = new WeakMap();
    this._tracerLife.fill(0);
    this._tracerPositions.fill(0);
    this._tracerLines.geometry.attributes.position.needsUpdate = true;
    this._particleMesh.count = 0;
    this._pLife.fill(0);
    for (const flash of this._flashes) {
      flash.life = 0;
      flash.mesh.visible = false;
    }
    for (const puff of this._puffs) puff.life = 0;
    this._puffMesh.count = 0;
    this._contactShadows.count = 0;
  }

  setQuality(quality) {
    if (this._quality === quality) return;
    this._quality = quality;
    this.treads.visible = this.scars.visible = quality !== 'off';
    this._puffCursor = 0;
    if (quality === 'off') {
      for (const puff of this._puffs) puff.life = 0;
      this._puffMesh.count = 0;
      this._precipLines.visible = false;
    }
  }

  setAtmosphere(terrain) {
    this.terrain = terrain;
    this._air = AIR[terrain.mapDef.groundStyle] ?? AIR.loam;
    const atmo = terrain.atmosphere;
    this._weatherKind = atmo?.weatherKind ?? 'rain';
    this._weatherIntensity = atmo?.weatherIntensity ?? 0.8;
    this._dynamicWeather = Boolean(atmo?.dynamicPulse);
    this._weatherClock = 0;
    for (const puff of this._puffs) puff.life = 0;
    this._puffMesh.count = 0;
    if (this._precipMat) {
      const col = this._weatherKind === 'sand' ? 0xd9a872 : this._weatherKind === 'snow' ? 0xf0f8ff : (atmo?.isNight ? 0x7ea2c9 : 0xcbe4f7);
      this._precipMat.color.setHex(col);
      this._precipMat.opacity = this._weatherKind === 'sand' ? 0.34 : this._weatherKind === 'snow' ? 0.62 : 0.44;
    }
    this._precipLines.visible = this._quality !== 'off' && this._weatherIntensity > 0.05 && this._weatherKind !== 'clear';
  }

  _spawnPuff(pos, color, size, time, opacity, lift, drift = 1, pushX = 0, pushZ = 0) {
    if (this._quality === 'off') return;
    const puff = this._puffs[this._puffCursor];
    this._puffCursor = (this._puffCursor + 1) % (this._quality === 'reduced' ? 40 : MAX_PUFFS);
    puff.x = pos.x;
    puff.y = pos.y + .16;
    puff.z = pos.z;
    puff.color = color;
    puff.size = size;
    puff.life = puff.duration = time;
    puff.opacity = opacity;
    puff.lift = lift;
    puff.drift = drift;
    puff.pushX = pushX;
    puff.pushZ = pushZ;
  }

  updateWeather(dt, terrain, camera) {
    this.eye = camera.position;
    if (this._quality === 'off' || this._weatherKind === 'clear' || this._weatherIntensity <= 0.02) {
      this._precipLines.visible = false;
      return;
    }

    this._weatherPhase += dt * 0.14;
    const pulse = this._dynamicWeather ? (0.72 + 0.45 * Math.sin(this._weatherPhase)) : 1.0;
    const intensity = Math.max(0.15, this._weatherIntensity * pulse);
    const near = camera.position;
    const sheltered = terrain.isSheltered(near);

    // 1. Pooled 3D Diagonal Rain / Blizzard / Sandstorm Streaks around the camera!
    this._precipLines.visible = !sheltered;
    if (!sheltered) {
      const qualityCap = this._quality === 'reduced' ? 0.42 : 1.0;
      const activeCount = Math.min(MAX_PRECIP, Math.round(MAX_PRECIP * Math.min(1, intensity * 0.72) * qualityCap));
      const isRain = this._weatherKind === 'rain';
      const isSnow = this._weatherKind === 'snow';
      const isSand = this._weatherKind === 'sand';

      const fallSpeed = isRain ? 46 * (0.85 + intensity * 0.25) : isSnow ? 11.5 * (0.8 + intensity * 0.3) : 4.2;
      const windX = (isSand ? 28 : isSnow ? 12 : 8.5) * intensity;
      const windZ = (isSand ? 10 : 4.2) * intensity;
      const lenScale = isRain ? 0.042 : isSnow ? 0.032 : 0.068;
      const posArr = this._precipPos;
      const st = this._precipState;
      const halfBox = 34;
      const heightBox = 32;

      for (let i = 0; i < MAX_PRECIP; i++) {
        const p6 = i * 6;
        if (i >= activeCount) {
          posArr[p6 + 1] = posArr[p6 + 4] = -9999;
          continue;
        }
        const s3 = i * 3;
        let ox = st[s3] + windX * dt;
        let oy = st[s3 + 1] - fallSpeed * dt;
        let oz = st[s3 + 2] + windZ * dt;

        if (oy < -6) oy += heightBox;
        if (ox > halfBox) ox -= halfBox * 2;
        if (ox < -halfBox) ox += halfBox * 2;
        if (oz > halfBox) oz -= halfBox * 2;
        if (oz < -halfBox) oz += halfBox * 2;
        st[s3] = ox;
        st[s3 + 1] = oy;
        st[s3 + 2] = oz;

        const wx = near.x + ox;
        const wy = near.y + oy - 8;
        const wz = near.z + oz;

        posArr[p6] = wx;
        posArr[p6 + 1] = wy;
        posArr[p6 + 2] = wz;
        posArr[p6 + 3] = wx - windX * lenScale;
        posArr[p6 + 4] = wy + fallSpeed * lenScale;
        posArr[p6 + 5] = wz - windZ * lenScale;
      }
      this._precipLines.geometry.attributes.position.needsUpdate = true;
    }

    // 2. Blowing storm mist / snow squall / sandstorm ground gusts!
    if (this._quality !== 'full') return;
    this._weatherClock += dt;
    const interval = Math.max(0.075, 0.19 / Math.max(0.5, intensity));
    if (this._weatherClock < interval) return;
    this._weatherClock = 0;
    if (sheltered || near.y - terrain.getHeight(near.x, near.z) > 22) return;

    const snow = this._weatherKind === 'snow';
    const sand = this._weatherKind === 'sand';
    const count = snow ? 3 : sand ? 2 : intensity >= 1.1 ? 2 : 1;
    const puffColor = snow ? 0xe6f3fc : sand ? 0xd9a874 : 0xb8cbd9;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const distance = 4 + Math.random() * 19;
      const x = near.x + Math.sin(angle) * distance;
      const z = near.z + Math.cos(angle) * distance;
      const floor = terrain.getHeight(x, z);
      if (terrain.isSheltered(this._weatherPosition.set(x, floor + 1, z))) continue;
      this._weatherPosition.y = snow
        ? Math.max(near.y + 1, floor + 2) + Math.random() * 7
        : floor + (sand ? 0.65 : 0.45);
      this._spawnPuff(
        this._weatherPosition,
        puffColor,
        snow ? 0.14 : sand ? 2.1 : 1.7,
        snow ? 1.8 : 1.45,
        snow ? 0.68 : sand ? 0.24 : 0.15,
        snow ? -1.4 : sand ? 0.25 : 0.35,
        (sand ? 2.4 : 1.6) * intensity
      );
    }
  }

  _scar(x, z, yaw, width, length, tread = false) {
    const t = this.terrain;
    if (!t?.getNormal || this._quality === 'off') return;
    const y = t.getHeight(x, z);
    if (y <= (t.getWaterLevel() ?? -Infinity)) return;
    if (tread) t.wearTrack?.(x, z);
    const obj = this.stamp;
    obj.position.set(x, y + .024, z);
    obj.quaternion.setFromUnitVectors(UP, t.getNormal(x, z, this.stampNormal));
    obj.rotateY(yaw);
    obj.scale.set(width, 1, length);
    obj.updateMatrix();
    const pool = tread ? this.treads : this.scars;
    const cursor = tread ? this.treadCursor : this.scarCursor;
    pool.setMatrixAt(cursor, obj.matrix);
    const field = t.craters;
    if (field?.cellChanges) {
      const col = Math.floor((x + t.halfSize) / field.step);
      const row = Math.floor((z + t.halfSize) / field.step);
      (tread ? this.treadCells : this.scarCells)[cursor] = row * field.segments + col;
    }
    pool.count = Math.min(pool.instanceMatrix.count, pool.count + 1);
    if (tread) this.treadCursor = (cursor + 1) % pool.instanceMatrix.count;
    else this.scarCursor = (cursor + 1) % pool.instanceMatrix.count;
    pool.instanceMatrix.addUpdateRange(cursor * 16, 16);
    pool.instanceMatrix.needsUpdate = true;
  }

  updateVents(dt, terrain, camera) {
    if (!terrain.steamVents?.length || this._quality === 'off') return;
    this._ventTimer = (this._ventTimer ?? 0) - dt;
    if (this._ventTimer > 0) return;
    this._ventTimer = .24;
    for (const p of terrain.steamVents) {
      if (camera.position.distanceToSquared(p) < 155 ** 2) {
        this._spawnPuff(p, 0xe0f7ff, 1.85, 2.4, .32, 2.2, .4);
      }
    }
  }

  updateTankTrails(dt, vehicles) {
    if (this._quality === 'off') return;
    const field = this.terrain.craters;
    if (this.scarField !== field) {
      this.scarField = field;
      this.scarStamp = 0;
    }
    if (field.dirtyStamp !== this.scarStamp) {
      for (const pool of [this.scars, this.treads]) {
        const buffer = pool.instanceMatrix;
        const cells = pool === this.treads ? this.treadCells : this.scarCells;
        for (let i = 0; i < pool.count; i++) {
          if (!(field.cellChanges[cells[i]] > this.scarStamp)) continue;
          const n = i * 16;
          const y = this.terrain.getHeight(buffer.array[n + 12], buffer.array[n + 14]);
          if (Math.abs(y - buffer.array[n + 13]) > .10) {
            buffer.array[n + 13] = y + .024;
            buffer.addUpdateRange(n + 13, 1);
            buffer.needsUpdate = true;
          }
        }
      }
      this.scarStamp = field.dirtyStamp;
    }
    for (const v of vehicles) {
      if (v.type !== 'tank' || !v.alive) continue;
      const p = v.mesh.position;
      let state = this.trails.get(v);
      if (!state) this.trails.set(v, state = { x: p.x, z: p.z, exhaust: 0 });
      const sin = Math.sin(v.yaw), cos = Math.cos(v.yaw);
      if (Math.hypot(p.x - state.x, p.z - state.z) >= .78) {
        state.x = p.x;
        state.z = p.z;
        for (const side of [-1.82, 1.82]) {
          this._scar(p.x - sin * 2.4 + cos * side, p.z - cos * 2.4 - sin * side, v.yaw, .75, .87, true);
        }
      }
      state.exhaust -= dt;
      if (v.speed > .5 && state.exhaust <= 0 && this.eye.distanceToSquared(p) < 140 ** 2) {
        state.exhaust = .13;
        this._spawnPuff({ x: p.x - sin * 3.25, y: p.y + 1.1, z: p.z - cos * 3.25 },
          0x363432, 1.18, 1.4, .48, 1.2, .6);
      }
    }
  }

  _wreckCloud(pos, dusty) {
    if (this._quality === 'off') return;
    const count = this._quality === 'full' ? 15 : 6;
    for (let i = 0; i < count; i++) {
      const angle = i * 2.4, r = Math.sqrt(i / count) * (dusty ? 6 : 3.4);
      const smoke = !dusty || i % 3 === 0;
      this._spawnPuff({ x: pos.x + Math.sin(angle) * r, z: pos.z + Math.cos(angle) * r,
        y: pos.y + (smoke ? i * .22 : 0) }, smoke ? 0x25282b : this._air.dust,
        6 + Math.random() * 6, smoke ? 5.8 : 3, .68, smoke ? 2.8 : .8, 1.65);
    }
  }

  spawnSurfaceEffect(pos, surface, bullet = false) {
    if (surface === 'crash') return this._wreckCloud(pos, true);
    if (bullet) {
      const distanceSq = this.eye?.distanceToSquared(pos) ?? 0;
      if (this._quality === 'off' || distanceSq > 145 ** 2) return;
      if (distanceSq < 65 ** 2) {
        this._scar(pos.x, pos.z, Math.random() * 6.28, .14, .18);
        const count = this._quality === 'full' ? 5 : 2;
        for (let i = 0; i < count; i++) {
          const speed = 2 + Math.random() * 3.6;
          this._spawnParticle(pos.x, pos.y + .05, pos.z,
            Math.random() * 4 - 2, speed, Math.random() * 4 - 2,
            .11 + Math.random() * .16, speed / 10, 20,
            SURFACE_DUST[surface] ?? (i % 2 ? 0x69462c : 0x977353));
        }
      }
    }
    if (surface === 'metal') return;
    this._spawnPuff(pos, SURFACE_DUST[surface] ?? this._air.dust,
      surface === 'water' ? .32 : .43, .45, .32, surface === 'water' ? .95 : .56);
  }

  _updatePuffs(dt) {
    if (this._quality === 'off') {
      this._puffMesh.count = 0;
      return;
    }
    let count = 0;
    for (const puff of this._puffs) {
      if (puff.life <= 0) continue;
      puff.life -= dt;
      if (puff.life <= 0) continue;
      const age = 1 - puff.life / puff.duration;
      const t = puff.duration - puff.life;
      const spread = 1 - (1 - age) ** 4;
      this._dummy.position.set(puff.x + t * this._air.wind * puff.drift + spread * puff.pushX,
        puff.y + t * puff.lift, puff.z + t * .30 + spread * puff.pushZ);
      this._dummy.rotation.set(0, 0, 0);
      this._dummy.scale.setScalar(puff.size * (.52 + age * 1.35));
      this._dummy.updateMatrix();
      this._puffMesh.setMatrixAt(count, this._dummy.matrix);
      const color = this._tmpColor.setHex(puff.color);
      this._puffColor.setXYZ(count, color.r, color.g, color.b);
      this._puffAlpha.setX(count, puff.opacity * (1 - age) * Math.min(1, age * 10 + .1));
      count++;
    }
    this._puffMesh.count = count;
    if (count) {
      this._puffMesh.instanceMatrix.needsUpdate = true;
      this._puffColor.needsUpdate = true;
      this._puffAlpha.needsUpdate = true;
    }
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

    this._tmpColor.setHex(hexColor).toArray(this._pColors, p3);
  }

  spawnExplosion(pos, radius = 7, color = 0xff7b29, vehicle = '') {
    if (vehicle === 'tank' || vehicle === 'helicopter') this._wreckCloud(pos, vehicle === 'tank');
    if (this.terrain?.getNormal && pos.y - this.terrain.getHeight(pos.x, pos.z) < radius * .45) {
      if (vehicle === 'shell' && this._quality !== 'off') {
        const count = this._quality === 'full' && (!this.eye || this.eye.distanceToSquared(pos) < 120 ** 2) ? 10 : 4;
        const ground = this.terrain.getHeight(pos.x, pos.z);
        for (let i = 0; i < count; i++) {
          const angle = (i + Math.random() * .45) * Math.PI * 2 / count;
          const reach = radius * (.55 + Math.random() * .3);
          this._spawnPuff({ x: pos.x, y: ground + .35, z: pos.z }, this._air.dust,
            radius * .42, 1.6 + Math.random(), .55, .42, .8, Math.sin(angle) * reach, Math.cos(angle) * reach);
        }
      }
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4, r = radius * (.04 + Math.random() * .23);
        this._scar(pos.x + Math.sin(a) * r, pos.z + Math.cos(a) * r, a, .32, .35 + Math.random() * .75);
      }
    }
    const isFlak = color === 0x334155;
    // Stage 1: blinding hot inner core flash
    const core = this._flashes[this._flashCursor];
    this._flashCursor = (this._flashCursor + 1) % MAX_FLASHES;
    core.mesh.position.copy(pos);
    core.mesh.scale.setScalar(0.9);
    core.mesh.material.color.setHex(isFlak ? 0x64748b : 0xfff3b0);
    core.mesh.material.opacity = 0.92;
    core.mesh.visible = true;
    core.life = core.maxLife = 0.16;
    core.targetScale = radius * 0.48;

    // Stage 2: expanding fiery orange fireball envelope
    const fireball = this._flashes[this._flashCursor];
    this._flashCursor = (this._flashCursor + 1) % MAX_FLASHES;
    fireball.mesh.position.set(pos.x, pos.y + 0.4, pos.z);
    fireball.mesh.scale.setScalar(1.0);
    fireball.mesh.material.color.setHex(isFlak ? 0x334155 : color);
    fireball.mesh.material.opacity = 0.78;
    fireball.mesh.visible = true;
    fireball.life = fireball.maxLife = 0.34;
    fireball.targetScale = radius * 0.74;

    // Towering multi-layer smoke & fireball plume
    this._spawnPuff(pos, isFlak ? 0x334155 : 0xff6b1a, radius * 0.56, 0.55, 0.65, 1.35, 0.4);
    this._spawnPuff(pos, this._air.dust, radius * 0.82, 1.45, 0.48, 0.85, 0.85);
    this._spawnPuff(pos, 0x26292e, radius * 0.68, 2.2, 0.62, 1.95, 1.1);
    if (this._quality === 'full') {
      this._spawnPuff({ x: pos.x + (Math.random() - 0.5) * 1.4, y: pos.y + 0.8, z: pos.z + (Math.random() - 0.5) * 1.4 }, 0x3f434a, radius * 0.58, 2.65, 0.48, 2.85, 1.3);
      this._spawnPuff({ x: pos.x + (Math.random() - 0.5) * 1.8, y: pos.y + 0.2, z: pos.z + (Math.random() - 0.5) * 1.8 }, 0x1c1f24, radius * 0.72, 2.4, 0.52, 1.3, 0.9);
    }

    // Violent burst of hot sparks, fiery chunks & flying shrapnel/dirt debris
    const count = this._quality === 'reduced' ? 16 : 26;
    for (let k = 0; k < count; k++) {
      const speed = 7 + Math.random() * 18;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.72;
      const col = k % 4 === 0 ? 0xfff099 : k % 4 === 1 ? 0xff6b1a : k % 4 === 2 ? 0x272a2e : this._air.dust;
      this._spawnParticle(
        pos.x,
        pos.y + 0.2,
        pos.z,
        Math.cos(theta) * Math.sin(phi) * speed,
        Math.cos(phi) * speed + 4.8,
        Math.sin(theta) * Math.sin(phi) * speed,
        0.75 + Math.random() * 1.65,
        0.48 + Math.random() * 0.48,
        24,
        col
      );
    }
  }

  spawnMissileTrail(pos, vel = null, isShell = false) {
    // Thick billowing smoke ribbon + bright hot motor flame sparks!
    const smokeColor = isShell ? 0xcbd5e1 : 0xe2e8f0;
    const smokeSize = isShell ? 0.62 : 1.15;
    const smokeLife = isShell ? 0.55 : 1.35;
    this._spawnPuff(pos, smokeColor, smokeSize, smokeLife, isShell ? 0.38 : 0.58, isShell ? 0.35 : 0.55, 0.7);
    if (!isShell && this._quality === 'full') {
      this._spawnPuff(pos, 0xff922b, 0.52, 0.16, 0.72, 0.15, 0.2);
    }
    this._spawnParticle(
      pos.x + (Math.random() - 0.5) * 0.18,
      pos.y + (Math.random() - 0.5) * 0.18,
      pos.z + (Math.random() - 0.5) * 0.18,
      (Math.random() - 0.5) * 1.6,
      0.5 + Math.random() * 1.2,
      (Math.random() - 0.5) * 1.6,
      isShell ? 0.48 : 0.72,
      isShell ? 0.14 : 0.22,
      2.5,
      isShell ? 0xffe082 : 0xff7b1c
    );
    if (vel && vel.lengthSq() > 4) {
      const len = vel.length();
      const tailLen = isShell ? 2.8 : 2.1;
      const tail = {
        x: pos.x - (vel.x / len) * tailLen,
        y: pos.y - (vel.y / len) * tailLen,
        z: pos.z - (vel.z / len) * tailLen,
      };
      this.spawnTracer(tail, pos, isShell ? 0xffe694 : 0xff922b, 0.08);
    }
  }

  spawnMuzzleFlash(position, direction, heavy = false) {
    const { x, y, z } = position;
    const scale = heavy ? 1.15 : 0.42;
    this._spawnParticle(x, y, z, direction.x * 6, direction.y * 6, direction.z * 6, scale, heavy ? 0.095 : 0.055, 0, 0xffe082);
    if (heavy) {
      this._spawnPuff(position, 0xff8c2b, 1.35, 0.24, 0.75, 0.6, 0.3);
      this._spawnPuff(position, 0x52575e, 2.2, 1.15, 0.52, 1.1, 0.9);
      for (let k = 0; k < 6; k++) {
        this._spawnParticle(
          x, y, z,
          direction.x * (12 + Math.random() * 10) + (Math.random() - 0.5) * 6,
          direction.y * (12 + Math.random() * 10) + (Math.random() - 0.5) * 5,
          direction.z * (12 + Math.random() * 10) + (Math.random() - 0.5) * 6,
          0.55, 0.22, 14, k % 2 === 0 ? 0xffd166 : 0xff6b1a
        );
      }
    }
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

  spawnHopDust(pos, surface) {
    this.spawnSurfaceEffect(pos, surface);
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
      SURFACE_DUST[surface] ?? this._air.dust
    );
  }

  spawnVehicleDust(pos, intensity = 1, surface = null) {
    if (this._quality === 'off') return;
    const dustColor = (surface && SURFACE_DUST[surface]) || this._air.dust;
    const size = (0.95 + Math.random() * 0.55) * Math.min(1.8, Math.max(0.55, intensity));
    this._spawnPuff(
      {
        x: pos.x + (Math.random() - 0.5) * 0.85,
        y: pos.y + 0.28,
        z: pos.z + (Math.random() - 0.5) * 0.85,
      },
      dustColor,
      size,
      0.95 + Math.random() * 0.45,
      0.34 * Math.min(1.2, intensity),
      0.62 + Math.random() * 0.35,
      0.85
    );
    if (this._quality === 'full' && Math.random() < 0.55) {
      this._spawnParticle(
        pos.x + (Math.random() - 0.5) * 0.7,
        pos.y + 0.18,
        pos.z + (Math.random() - 0.5) * 0.7,
        (Math.random() - 0.5) * 2.4,
        1.2 + Math.random() * 1.4,
        (Math.random() - 0.5) * 2.4,
        0.48,
        0.34,
        10,
        dustColor
      );
    }
  }

  spawnWaterWake(pos, forward, speed = 10) {
    if (this._quality === 'off') return;
    const fx = forward?.x ?? 0;
    const fz = forward?.z ?? 1;
    // Perpendicular right vector for classic twin V-wake foam trails
    const rx = -fz;
    const rz = fx;
    const strength = Math.min(1.5, Math.max(0.5, speed / 12));
    for (const side of [-1, 1]) {
      const px = pos.x + rx * side * (0.95 + Math.random() * 0.35);
      const pz = pos.z + rz * side * (0.95 + Math.random() * 0.35);
      this._spawnPuff(
        { x: px, y: pos.y + 0.08, z: pz },
        0xeaf8ff,
        (0.85 + Math.random() * 0.4) * strength,
        0.9 + Math.random() * 0.35,
        0.48,
        0.24,
        0.35
      );
      if (this._quality === 'full') {
        this._spawnParticle(
          px,
          pos.y + 0.15,
          pz,
          rx * side * (1.8 + Math.random() * 1.4) - fx * 1.2,
          1.4 + Math.random() * 1.4,
          rz * side * (1.8 + Math.random() * 1.4) - fz * 1.2,
          0.34,
          0.28,
          14,
          0xf0faff
        );
      }
    }
  }

  update(dt) {
    this._updatePuffs(dt);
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
    this._tracerLines.visible = tracersDirty;
    if (tracersDirty) {
      this._tracerLines.geometry.attributes.position.needsUpdate = true;
      this._tracerLines.geometry.attributes.color.needsUpdate = true;
    }

    // 2. Update pooled instanced particles
    // Compact the live ring entries into a contiguous GPU draw.
    let active = 0;
    const dummy = this._dummy;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this._pLife[i] > 0) {
        this._pLife[i] -= dt;
        if (this._pLife[i] <= 0) continue;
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
        this._particleMesh.setMatrixAt(active, dummy.matrix);
        this._particleMesh.setColorAt(active++, this._tmpColor.fromArray(this._pColors, p3));
      }
    }
    this._particleMesh.count = active;
    if (active) {
      const { instanceMatrix, instanceColor } = this._particleMesh;
      instanceMatrix.clearUpdateRanges();
      instanceColor.clearUpdateRanges();
      instanceMatrix.addUpdateRange(0, active * 16);
      instanceColor.addUpdateRange(0, active * 3);
      instanceMatrix.needsUpdate = instanceColor.needsUpdate = true;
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
