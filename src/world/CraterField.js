import * as THREE from '#three';

const LIMIT = 48, SUB = 4, ROW = SUB + 1, N = ROW * ROW;
const smooth = THREE.MathUtils.smoothstep;

// Subdivide only cells crossed by a blast. Render and physics read the same
// triangles. Positions are in metres, network entries in integer centimetres.
export class CraterField {
  constructor(terrain, segments) {
    this.terrain = terrain;
    this.segments = segments;
    this.step = 2 * terrain.halfSize / segments;
    this.slots = new Uint16Array(segments ** 2); // zero means untouched
    this.cells = new Map();
    this.anchors = new Map();
    this.entries = [];
    this.free = [];
    this.used = 0;
    this.revision = 0;
    this.dirtyStamp = 0;
    this.cellChanges = new Uint32Array(segments ** 2);
    this.capacity = Math.min(segments ** 2, LIMIT * (Math.ceil(8.8 / this.step) + 1) ** 2);
    this.heights = new Float32Array(this.capacity * N);
  }

  // Track scenery by cell so an impact only moves objects on changed ground.
  anchor(x, z, move) {
    const i = Math.floor((x + this.terrain.halfSize) / this.step);
    const j = Math.floor((z + this.terrain.halfSize) / this.step);
    const key = j * this.segments + i;
    if (!this.anchors.has(key)) this.anchors.set(key, []);
    this.anchors.get(key).push({ x, z, move });
  }

  // Sweep the hull along the intended route. A tank already on a rim
  // must still be able to move out after a blast under its tracks.
  blocksTank(from, x, z) {
    const dx = x - from.x, dz = z - from.z;
    const lengthSq = dx * dx + dz * dz;
    if (!lengthSq) return false;
    for (const [cx, cz, radius] of this.entries) {
      const u = cx / 100 - from.x, v = cz / 100 - from.z;
      const dot = u * dx + v * dz;
      if (dot <= 0) continue;
      const fraction = Math.min(1, dot / lengthSq);
      if ((u - dx * fraction) ** 2 + (v - dz * fraction) ** 2 < (radius * .008 + 2.1) ** 2) return true;
    }
    return false;
  }

  dig(pos, blast) {
    const t = this.terrain;
    const altitude = Math.max(0, pos.y - t.getHeight(pos.x, pos.z));
    const radius = Math.min(4.4, blast * .39 - altitude * .85);
    if (!(radius >= 1) || Math.max(Math.abs(pos.x), Math.abs(pos.z)) >= t.halfSize) return;
    const surface = t.getSurfaceAt(pos);
    if (surface === 'water' || surface === 'concrete' || surface === 'ice') return;
    const slot = this.revision % LIMIT;
    this.replace(slot, [Math.round(pos.x * 100), Math.round(pos.z * 100), Math.round(radius * 100)]);
    this.revision++;
  }

  sync(revision, entries) {
    if (revision === this.revision) return;
    entries.forEach((entry, slot) => {
      const old = this.entries[slot];
      if (!old || entry.some((n, i) => n !== old[i])) this.replace(slot, entry);
    });
    this.revision = revision;
  }

  replace(slot, entry) {
    const dirty = new Set();
    const update = (data, add) => {
      const x = data[0] / 100, z = data[1] / 100, r = data[2] / 100;
      const index = v => THREE.MathUtils.clamp(Math.floor((v + this.terrain.halfSize) / this.step), 0, this.segments - 1);
      for (let j = index(z - r); j <= index(z + r); j++) {
        for (let i = index(x - r); i <= index(x + r); i++) {
          const key = j * this.segments + i;
          let cell = this.cells.get(key);
          if (!cell) {
            cell = new Set();
            this.cells.set(key, cell);
          }
          if (add) cell.add(slot);
          else cell.delete(slot);
          dirty.add(key);
        }
      }
    };
    if (this.entries[slot]) update(this.entries[slot], false);
    this.entries[slot] = entry;
    this.terrain.grass?.clear(entry[0] / 100, entry[1] / 100, entry[2] / 100);
    update(entry, true);
    const stamp = ++this.dirtyStamp;
    for (const key of dirty) {
      this.cellChanges[key] = stamp;
      this.rebuild(key);
    }
    for (const key of dirty) {
      const anchors = this.anchors.get(key);
      if (anchors) for (const a of anchors) a.move(this.terrain.getHeight(a.x, a.z));
    }
    this.terrain.navigation?.clearCache();
    if (this.geo) this.geo.setDrawRange(0, this.used * SUB * SUB * 6);
  }

  height(slot, u, v) {
    const x = u * SUB, z = v * SUB;
    const i = Math.floor(x), j = Math.floor(z);
    const k = (slot - 1) * N + j * ROW + i;
    const h = this.heights, fx = x - i, fz = z - j;
    return fx + fz <= 1
      ? h[k] * (1 - fx - fz) + h[k + 1] * fx + h[k + ROW] * fz
      : h[k + ROW + 1] * (fx + fz - 1) + h[k + 1] * (1 - fz) + h[k + ROW] * (1 - fx);
  }

  rebuild(key) {
    const cell = this.cells.get(key);
    const t = this.terrain, i = key % this.segments, j = Math.floor(key / this.segments);
    let slot = this.slots[key];
    if (!cell.size) {
      this.cells.delete(key);
      this.free.push(slot);
      this.slots[key] = 0;
      if (this.geo) {
        this.toggleBase(key, true);
        const p = this.geo.attributes.position;
        p.array.fill(0, (slot - 1) * N * 3, slot * N * 3);
        p.addUpdateRange((slot - 1) * N * 3, N * 3);
        p.needsUpdate = true;
      }
      return;
    }
    if (!slot) {
      slot = this.slots[key] = this.free.pop() ?? ++this.used;
      if (this.geo) this.toggleBase(key, false);
    }
    const start = (slot - 1) * N;
    const a = t._vertexHeight(i, j), b = t._vertexHeight(i + 1, j);
    const c = t._vertexHeight(i, j + 1), d = t._vertexHeight(i + 1, j + 1);
    const attr = this.geo?.attributes;
    const base = t.groundMesh?.geometry.attributes;
    const corner = j * (this.segments + 1) + i;
    for (let k = 0; k < N; k++) {
      const u = k % ROW / SUB, v = Math.floor(k / ROW) / SUB;
      const x = (i + u) * this.step - t.halfSize, z = (j + v) * this.step - t.halfSize;
      const y = u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
      let cut = 0, rim = 0, dirt = 0;
      for (const id of cell) {
        const [cx, cz, r] = this.entries[id];
        const f = Math.sqrt((x * 100 - cx) ** 2 + (z * 100 - cz) ** 2) / r;
        if (f >= 1) continue;
        cut = Math.max(cut, Math.min(1.85, r * .0047) * (1 - smooth(f, .23, .78)));
        rim = Math.max(rim, Math.min(.38, r * .00095) * (1 - smooth(Math.abs(f - .8), 0, .2)));
        dirt = Math.max(dirt, 1 - smooth(f, .73, 1));
      }
      const h = this.heights[start + k] = y + rim * (1 - smooth(cut, 0, .1)) - cut;
      if (!attr) continue;
      attr.position.setXYZ(start + k, x, h, z);
      const shade = .28 + rim * .55 - cut * .09;
      for (const name of ['color', 'uv']) {
        const src = base[name], dst = attr[name], size = src.itemSize;
        for (let channel = 0; channel < size; channel++) {
          const n = corner * size + channel, row = (this.segments + 1) * size;
          const data = src.array;
          const original = (data[n] * (1 - u) + data[n + size] * u) * (1 - v)
            + (data[n + row] * (1 - u) + data[n + row + size] * u) * v;
          dst.array[(start + k) * size + channel] = name === 'uv' ? original :
            THREE.MathUtils.lerp(original, shade * (channel === 0 ? 1 : channel === 1 ? .62 : .34), dirt);
        }
      }
    }
    if (!attr) return;
    const h = this.heights;
    for (let k = 0; k < N; k++) {
      const n = start + k;
      const dx = h[k % ROW ? n - 1 : n] - h[k % ROW < SUB ? n + 1 : n];
      const dz = h[k >= ROW ? n - ROW : n] - h[k < N - ROW ? n + ROW : n];
      this.normal.set(dx, 2 * this.step / SUB, dz).normalize();
      attr.normal.setXYZ(n, this.normal.x, this.normal.y, this.normal.z);
    }
    for (const field of Object.values(attr)) {
      field.addUpdateRange(start * field.itemSize, N * field.itemSize);
      field.needsUpdate = true;
    }
  }

  toggleBase(key, visible) {
    const index = this.terrain.groundMesh.geometry.index;
    const a = key + Math.floor(key / this.segments), b = a + this.segments + 1;
    if (visible) index.array.set([a, b, a + 1, b, b + 1, a + 1], key * 6);
    else index.array.fill(a, key * 6, key * 6 + 6);
    index.addUpdateRange(key * 6, 6);
    index.needsUpdate = true;
  }

  createMesh() {
    this.normal = new THREE.Vector3();
    const geo = this.geo = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color', 'uv']) {
      const size = name === 'uv' ? 2 : 3;
      geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(this.capacity * N * size), size).setUsage(THREE.DynamicDrawUsage));
    }
    const indices = new (this.capacity * N > 65535 ? Uint32Array : Uint16Array)(this.capacity * SUB * SUB * 6);
    let cursor = 0;
    for (let n = 0; n < this.capacity * N; n += N) {
      for (let j = 0; j < SUB; j++) for (let i = 0; i < SUB; i++) {
        const a = n + j * ROW + i, b = a + ROW;
        indices[cursor++] = a;
        indices[cursor++] = b;
        indices[cursor++] = a + 1;
        indices[cursor++] = b;
        indices[cursor++] = b + 1;
        indices[cursor++] = a + 1;
      }
    }
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(geo, this.terrain.groundMesh.material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    this.terrain.group.add(mesh);
  }
}
