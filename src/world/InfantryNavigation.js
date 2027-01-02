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
    this.trenchCost = terrain.mapDef.trenchProfile ? new Float32Array(size) : null;
    // Half-way points between cells, where a thin wall can stand.
    this.gaps = new Int8Array((this.width * 2) ** 2);
    this.scores = new Float64Array(size);
    this.parents = new Int32Array(size);
    this.reached = new Uint32Array(size); // The search that last scored each cell.
    this.search = 0;
    this.water = terrain.getWaterLevel() ?? -Infinity;
    // Cells that searches may still open in this step; the match sets it.
    this.allowance = Infinity;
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
      if (this.trenchCost) {
        // Follow communication trenches through their shallow tank crossings.
        const { depth, communication } = this.terrain.mapDef.trenchProfile(wx, wz);
        this.trenchCost[id] = 3.8 - Math.max(2.8 * communication, 2.35 * depth);
      }
      this.walkable[id] = this.isClear(wx, wz, y) ? 1 : -1;
    }
    return this.walkable[id] === 1;
  }

  _gapIsClear(x, z) {
    const id = z * this.width * 2 + x;
    if (!this.gaps[id]) this.gaps[id] = this.isClear(this._world(x / 2), this._world(z / 2)) ? 1 : -1;
    return this.gaps[id] === 1;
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

  // Search the same grid used for movement. A trench painted over by a road
  // only counts as shelter if the actual terrain blocks the crouched sightline.
  trenchCover(soldier, threat) {
    const origin = soldier.position;
    const { eyeHeight, scale } = soldier.modelDef;
    const eye = new THREE.Vector3();
    const candidates = [];
    const cx = this._index(origin.x), cz = this._index(origin.z);
    for (let z = cz - 6; z <= cz + 6; z++) for (let x = cx - 6; x <= cx + 6; x++) {
      const wx = this._world(x), wz = this._world(z);
      const distance = Math.hypot(wx - origin.x, wz - origin.z);
      if (distance > 12) continue;
      const { depth } = this.terrain.mapDef.trenchProfile(wx, wz);
      if (depth < .45 || !this._cellIsClear(x, z)) continue;
      const hold = new THREE.Vector3(wx, this.heights[this._id(x, z)], wz);
      candidates.push({ hold, score: distance - depth * 2 });
    }
    candidates.sort((a, b) => a.score - b.score);
    let fallback = null;
    for (const {hold} of candidates) {
      eye.copy(hold).y += eyeHeight - .46 * scale;
      if (this.terrain.hasLineOfSight(threat, eye) || !this.canWalk(origin, hold)) continue;
      fallback ??= hold;
      // Stand in the trench or step just up the bank to return fire.
      const heading = Math.atan2(threat.x - hold.x, threat.z - hold.z);
      for (const turn of [0, .8, -.8]) for (const step of [0, 1.2, 2.4]) {
        const x = hold.x + step * Math.sin(heading + turn);
        const z = hold.z + step * Math.cos(heading + turn);
        const peek = new THREE.Vector3(x, this.terrain.getStandingHeight(x, z), z);
        eye.copy(peek).y += eyeHeight;
        if (this.canWalk(hold, peek) && this.terrain.hasLineOfSight(eye, threat)) return { hold, peek };
      }
    }
    return fallback && { hold: fallback, peek: null };
  }

  findPath(from, to, useTrenches = false) {
    const costs = useTrenches && this.trenchCost;
    if ((!costs || from.distanceToSquared(to) < 10 ** 2) && this.canWalk(from, to)) return [to.clone()];
    const start = this._reachableCell(from, true);
    const goal = this._reachableCell(to, false);
    if (start === -1 || goal === -1) return [];

    const gx = this._x(goal);
    const gz = this._z(goal);
    const estimate = (x, z) => Math.hypot(x - gx, z - gz);
    const pending = new OpenNodes();
    const { scores, parents, reached } = this, search = ++this.search;
    scores[start] = 0;
    parents[start] = -1;
    reached[start] = search;
    pending.push({ id: start, cost: 0, priority: 0 });
    let closest = start;
    let closestDistance = estimate(this._x(start), this._z(start));

    // Bound any one search, and return reachable progress when a goal is temporarily blocked.
    let visited = 0;
    while (pending.items.length && visited < this.searchBudget) {
      const { id, cost } = pending.pop();
      if (cost !== scores[id]) continue;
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
        const nextCost = cost + step * (costs ? costs[next] : 1) + rise * 0.45;
        if (reached[next] === search && nextCost >= scores[next]) continue;
        // Wall pieces can be thinner than a cell.
        if (!this._gapIsClear(x * 2 + dx, z * 2 + dz)) continue;
        scores[next] = nextCost;
        parents[next] = id;
        reached[next] = search;
        pending.push({ id: next, cost: nextCost, priority: nextCost + estimate(nx, nz) * (costs ? 2.25 : 1.3) });
      }
    }

    this.allowance -= visited;

    const path = [];
    for (let id = closest; id !== -1; id = parents[id]) {
      path.push(new THREE.Vector3(this._world(this._x(id)), this.heights[id], this._world(this._z(id))));
    }
    path.reverse();
    if (closest === goal && this.canWalk(path.at(-1), to)) path.push(to.clone());

    const waypoints = [];
    let point = from;
    for (let i = 0; i < path.length;) {
      // Long straight shortcuts would erase the bends that keep troops below the parapet.
      let next = Math.min(i + (costs ? 2 : 8), path.length - 1);
      while (next > i && !this.canWalk(point, path[next])) next--;
      point = path[next];
      waypoints.push(point);
      i = next + 1;
    }
    return waypoints;
  }

  /** Forget what was walkable: everywhere, or only around a change. */
  clearCache(x = null, z = null, reach = 0) {
    if (x === null) {
      this.walkable.fill(0);
      this.gaps.fill(0);
      return;
    }
    const clear = (cells, width, scale) => {
      const index = v => THREE.MathUtils.clamp(Math.round((v + this.limit) / CELL * scale), 0, width - 1);
      const from = index(x - reach - CELL), to = index(x + reach + CELL) + 1;
      for (let row = index(z - reach - CELL); row <= index(z + reach + CELL); row++) cells.fill(0, row * width + from, row * width + to);
    };
    clear(this.walkable, this.width, 1);
    clear(this.gaps, this.width * 2, 2);
  }
}
