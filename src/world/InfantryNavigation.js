import * as THREE from '#three';

const CELL = 2;
const CLEARANCE = 0.68;
const STEP_HEIGHT = 0.55;
const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [-1, 1], [1, -1]];

class OpenNodes {
  constructor() {
    this.items = [];
  }

  push(node) {
    const { items } = this;
    let index = items.length;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (items[parent].priority <= node.priority) break;
      items[index] = items[parent];
      index = parent;
    }
    items[index] = node;
  }

  pop() {
    const { items } = this;
    const first = items[0];
    const last = items.pop();
    if (!items.length) return first;
    let index = 0;
    while (index * 2 + 1 < items.length) {
      let child = index * 2 + 1;
      if (child + 1 < items.length && items[child + 1].priority < items[child].priority) child++;
      if (last.priority <= items[child].priority) break;
      items[index] = items[child];
      index = child;
    }
    items[index] = last;
    return first;
  }
}

export class InfantryNavigation {
  constructor(terrain) {
    this.terrain = terrain;
    this.limit = terrain.halfSize - 6;
    this.searchBudget = Math.ceil(4400 * (terrain.mapDef.scale ?? 1) ** 2);
    this.width = Math.floor(this.limit * 2 / CELL) + 1;
    const size = this.width ** 2;
    this.heights = new Float32Array(size);
    this.walkable = new Int8Array(size);
    this.water = terrain.getWaterLevel() ?? -Infinity;
  }

  _id(x, z) {
    return z * this.width + x;
  }

  _x(id) {
    return id % this.width;
  }

  _z(id) {
    return Math.floor(id / this.width);
  }

  _world(index) {
    return index * CELL - this.limit;
  }

  _index(value) {
    return Math.round((value + this.limit) / CELL);
  }

  isClear(x, z, height = this.terrain.getStandingHeight(x, z)) {
    if (Math.abs(x) > this.limit || Math.abs(z) > this.limit || height < this.water - 0.4) return false;
    return !this.terrain.isInfantryBlocked(x, height, z, CLEARANCE);
  }

  _cellIsClear(x, z) {
    if (x < 0 || x >= this.width || z < 0 || z >= this.width) return false;
    const id = this._id(x, z);
    if (!this.walkable[id]) {
      const wx = this._world(x);
      const wz = this._world(z);
      const y = this.terrain.getStandingHeight(wx, wz);
      this.heights[id] = y;
      this.walkable[id] = this.isClear(wx, wz, y) ? 1 : -1;
    }
    return this.walkable[id] === 1;
  }

  canWalk(from, to) {
    const distance = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.max(1, Math.ceil(distance / 1.05));
    let last = this.terrain.getStandingHeight(from.x, from.z);
    for (let i = 1; i <= steps; i++) {
      const x = THREE.MathUtils.lerp(from.x, to.x, i / steps);
      const z = THREE.MathUtils.lerp(from.z, to.z, i / steps);
      const y = this.terrain.getStandingHeight(x, z);
      if (Math.abs(y - last) > STEP_HEIGHT || !this.isClear(x, z, y)) return false;
      last = y;
    }
    return true;
  }

  _reachableCell(point, fromPoint) {
    const x = this._index(point.x);
    const z = this._index(point.z);
    let nearest = -1;
    let best = Infinity;
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        const nx = x + dx;
        const nz = z + dz;
        const position = { x: this._world(nx), z: this._world(nz) };
        const distance = Math.hypot(point.x - position.x, point.z - position.z);
        if (distance >= best || !this._cellIsClear(nx, nz)) continue;
        if (fromPoint && !this.canWalk(point, position)) continue;
        nearest = this._id(nx, nz);
        best = distance;
      }
    }
    return nearest;
  }

  findPath(from, to) {
    if (this.canWalk(from, to)) return [to.clone()];
    const start = this._reachableCell(from, true);
    const goal = this._reachableCell(to, false);
    if (start === -1 || goal === -1) return [];

    const gx = this._x(goal);
    const gz = this._z(goal);
    const estimate = (x, z) => Math.hypot(x - gx, z - gz);
    const pending = new OpenNodes();
    const scores = new Map([[start, 0]]);
    const parents = new Map();
    pending.push({ id: start, cost: 0, priority: 0 });
    let closest = start;
    let closestDistance = estimate(this._x(start), this._z(start));

    // Bound any one search, and return reachable progress when a goal is temporarily blocked.
    for (let visited = 0; pending.items.length && visited < this.searchBudget;) {
      const { id, cost } = pending.pop();
      if (cost !== scores.get(id)) continue;
      visited++; // Stale heap entries never expand a cell.
      const x = this._x(id);
      const z = this._z(id);
      const remaining = estimate(x, z);
      if (remaining < closestDistance) {
        closest = id;
        closestDistance = remaining;
      }
      if (id === goal) break;
      for (const [dx, dz] of NEIGHBORS) {
        const nx = x + dx;
        const nz = z + dz;
        if (!this._cellIsClear(nx, nz)) continue;
        const diagonal = dx !== 0 && dz !== 0;
        if (diagonal && (!this._cellIsClear(nx, z) || !this._cellIsClear(x, nz))) continue;
        const next = this._id(nx, nz);
        const rise = Math.abs(this.heights[next] - this.heights[id]);
        const step = diagonal ? Math.SQRT2 : 1;
        if (rise > STEP_HEIGHT * CELL * step) continue;
        const nextCost = cost + step + rise * 0.45;
        if (nextCost >= (scores.get(next) ?? Infinity)) continue;
        // Wall pieces can be thinner than a cell.
        if (!this.isClear(this._world(x + dx / 2), this._world(z + dz / 2))) continue;
        scores.set(next, nextCost);
        parents.set(next, id);
        pending.push({ id: next, cost: nextCost, priority: nextCost + estimate(nx, nz) * 1.3 });
      }
    }

    const path = [];
    for (let id = closest; id !== undefined; id = parents.get(id)) {
      path.push(new THREE.Vector3(this._world(this._x(id)), this.heights[id], this._world(this._z(id))));
    }
    path.reverse();
    if (closest === goal && this.canWalk(path.at(-1), to)) path.push(to.clone());

    const waypoints = [];
    let point = from;
    for (let i = 0; i < path.length;) {
      let next = Math.min(i + 8, path.length - 1);
      while (next > i && !this.canWalk(point, path[next])) next--;
      point = path[next];
      waypoints.push(point);
      i = next + 1;
    }
    return waypoints;
  }

  clearCache() {
    this.walkable.fill(0);
  }
}
