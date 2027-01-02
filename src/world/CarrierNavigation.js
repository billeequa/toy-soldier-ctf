import * as THREE from '#three';

// A column can hold several nodes, one for each deck or stair tread.
// Build the graph once and share reverse searches among bots with the same goal.
export class CarrierNavigation {
  constructor(terrain) {
    this.terrain = terrain;
    this.clearCache();
  }

  clearCache() {
    this.columns = null;
    this.routes = new Map();
  }

  trenchCover() { return null; }

  isClear(x, z, y = this.terrain.getStandingHeight(x, z)) {
    if (x < -85) return y > .1 && !this.terrain.isInfantryBlocked(x, y, z, .65);
    return y >= 4 && !this.terrain.isInfantryBlocked(x, y, z, .65)
      && this.terrain.getCeiling(x, z, y, .45, 0) >= y + 1.86;
  }

  canWalk(from, to) {
    let y = from.y;
    const n = Math.max(1, Math.ceil(Math.hypot(from.x-to.x, from.z-to.z) / .45));
    for (let i=1; i<=n; i++) {
      const x = from.x+(to.x-from.x)*i/n, z = from.z+(to.z-from.z)*i/n;
      const next = this.terrain.getStandingHeight(x, z, y);
      if (Math.abs(next-y) > .36 || !this.isClear(x, z, next)) return false;
      y = next;
    }
    return Math.abs(to.y-y) < .65;
  }

  _build() {
    this.columns = new Map();
    this.nodes = [];
    for (let z=-138; z<=138; z+=2) for (let x=-26; x<=26; x+=2) {
      const column = [];
      this.columns.set(z*100+x, column);
      const heights = new Set([4,9,18]);
      if (Math.abs(x)===16 && Math.abs(z)<=44) heights.add(13);
      if (x>=8 && x<=24 && Math.abs(z)<=14) { heights.add(23); heights.add(28); }
      for (const {x:sx,a,b,low,high} of this.terrain.stairs) {
        if (x !== sx || (z-a)*(z-b)>0) continue;
        heights.delete(low);
        heights.delete(high);
        heights.add(this.terrain.getStandingHeight(x,z,low+(high-low)*(z-a)/(b-a)));
      }
      for (const y of heights) {
        if (this.terrain.getStandingHeight(x,z,y)!==y || !this.isClear(x,z,y)) continue;
        const node = { id: this.nodes.length, p: new THREE.Vector3(x,y,z), links: [] };
        for (const offset of [-2,-200]) for (const other of this.columns.get(z*100+x+offset) ?? []) {
          if (Math.abs(other.p.y-y)>1.3 || !this.canWalk(node.p,other.p)) continue;
          node.links.push(other.id);
          other.links.push(node.id);
        }
        column.push(node);
        this.nodes.push(node);
      }
    }
  }

  _nearest(p) {
    let best, distance = Infinity;
    const x = Math.round(p.x/2)*2, z = Math.round(p.z/2)*2;
    for (let i=-4; i<=4; i+=2) for (let j=-4; j<=4; j+=2) {
      for (const node of this.columns.get((z+j)*100+x+i) ?? []) {
        const d = node.p.distanceToSquared(p);
        if (node.links.length && d < distance) { best = node; distance = d; }
      }
    }
    return best;
  }

  findPath(from, to) {
    if (this.canWalk(from,to)) return [to.clone()];
    if (!this.columns) this._build();
    let start = this._nearest(from);
    const goal = this._nearest(to);
    if (!start || !goal) return [];
    let next = this.routes.get(goal.id);
    if (!next) {
      next = new Int32Array(this.nodes.length).fill(-1);
      next[goal.id] = goal.id;
      const queue = [goal.id];
      for (let i=0; i<queue.length; i++) {
        for (const id of this.nodes[queue[i]].links) {
          if (next[id] !== -1) continue;
          next[id] = queue[i];
          queue.push(id);
        }
      }
      if (this.routes.size >= 32) this.routes.delete(this.routes.keys().next().value);
      this.routes.set(goal.id, next);
    }
    if (next[start.id] < 0) return [];
    const path = [];
    while (start !== goal) {
      path.push(start.p.clone());
      start = this.nodes[next[start.id]];
    }
    path.push(goal.p.clone());
    if (this.canWalk(goal.p,to)) path.push(to.clone());
    return path;
  }
}
