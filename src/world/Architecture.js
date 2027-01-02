import * as THREE from '#three';
import { bevelBox } from './Shapes.js';
import { finishCanvas, finishRandom, worldFinish } from './SurfaceFinish.js';
import { styleOf } from './BuildingStyles.js';

// What a building looks like, kept apart from what it is made of in the game.
// Battlefields.js lays out the solid panels; this file clothes each of them in
// real construction. Everything on a map that shares a finish is one draw call,
// and every panel remembers its triangles so that it can be blown out.

export const WALL = .24;          // Half the thickness of an outer wall.
export const EAVE = 4.05;         // Top of the roof deck.
const CEILING = 3.65, FLOOR = .12;

// [relief, metres per tile, roughness]
const FINISHES = {
  siding: ['clapboard', 1.5, .78], boards: ['boards', 1.6, .84], logs: ['logs', 1.24, .9], shingle: ['shingle', 2, .92],
  pantile: ['pantile', 2, .84], thatch: ['thatch', 2.4, .97], plaster: ['plaster', 3.4, .93], brick: ['masonry', 1.7, .92],
  rubble: ['rubble', 2.7, .95], cast: ['cast', 2.6, .93], steel: ['corrugated', 2, .6], plate: ['plate', 2.6, .55], stone: ['stone', 4, .95],
};

const tone = new THREE.Color(), corner = new THREE.Vector3(), facing = new THREE.Vector3();
const spot = new THREE.Vector3(), turn = new THREE.Matrix4(), euler = new THREE.Euler();

class Layer {
  constructor() { this.position = []; this.normal = []; this.uv = []; this.color = []; this.index = []; }
}

export class Architecture {
  constructor(terrain) {
    this.terrain = terrain;
    this.layers = new Map();
    this.signs = [];
    this.random = finishRandom(911);
    this.owner = null;
  }

  begin(site, style) {
    this.site = site;
    this.style = style;
    this.owner = null;
  }

  layer(finish) {
    if (!this.layers.has(finish)) this.layers.set(finish, new Layer());
    return this.layers.get(finish);
  }

  /** Note who the latest triangles belong to. */
  claim(layer, start, owner = this.owner) {
    if (!owner || owner.fixed) return;
    const parts = owner.skin ??= [], last = parts.at(-1), count = layer.index.length - start;
    if (last && last.layer === layer && last.start + last.count === start) last.count += count;
    else parts.push({ layer, start, count });
  }

  /** The panel that carries something fixed at this point of the building. */
  carrier(x, y, z) {
    if (y > 3.5) return this.site.roof;
    const point = corner.set(this.site.x + x, this.site.y + y, this.site.z + z);
    let owner = null, nearest = .8;
    for (const panel of this.site.boxes) {
      if (panel.slab) continue;
      const distance = panel.bounds.distanceToPoint(point);
      if (distance < nearest) { nearest = distance; owner = panel; }
    }
    return owner;
  }

  /** Four corners, counter-clockwise from outside. `uv` in metres, `shade` per corner. */
  quad(finish, color, points, uv, shade = [1, 1, 1, 1]) {
    const layer = this.layer(finish), { position, normal, index } = layer, first = position.length / 3, start = index.length;
    const [a, b, c, d = c] = points;
    facing.set(...b).sub(corner.set(...a)).cross(spot.set(...c).sub(corner)).normalize();
    tone.set(color);
    points.forEach((p, i) => {
      position.push(p[0] + this.site.x, p[1] + this.site.y, p[2] + this.site.z);
      normal.push(facing.x, facing.y, facing.z);
      layer.uv.push(...uv[i]);
      layer.color.push(tone.r * shade[i], tone.g * shade[i], tone.b * shade[i]);
    });
    index.push(first, first + 1, first + 2);
    if (d !== c) index.push(first, first + 2, first + 3);
    this.claim(layer, start);
  }

  /** A timber, stone or sheet. The grain follows the longest side unless `grain` names an axis. */
  box(finish, color, x, y, z, w, h, d, { rx = 0, ry = 0, rz = 0, grain, bevel = 0, shade = 1, owner } = {}) {
    const size = [w, h, d], longest = grain ?? size.indexOf(Math.max(w, h, d));
    const shape = bevel ? bevelBox(w, h, d, bevel) : new THREE.BoxGeometry(w, h, d);
    this.solid(finish, color, shape, x, y, z, { rx, ry, rz, shade, owner, longest });
  }

  solid(finish, color, shape, x, y, z, { rx = 0, ry = 0, rz = 0, shade = 1, owner, longest = 1, smooth = false } = {}) {
    const layer = this.layer(finish), { position: at, normal: face, uv } = shape.attributes;
    const first = layer.position.length / 3, start = layer.index.length, slip = [this.random() * 9, this.random() * 9];
    turn.makeRotationFromEuler(euler.set(rx, ry, rz));
    tone.set(color).multiplyScalar(shade);
    for (let i = 0; i < at.count; i++) {
      const p = [at.getX(i), at.getY(i), at.getZ(i)], n = [Math.abs(face.getX(i)), Math.abs(face.getY(i)), Math.abs(face.getZ(i))];
      const across = n.indexOf(Math.max(...n)), [a, b] = across === 0 ? [2, 1] : across === 1 ? [0, 2] : [0, 1];
      if (smooth) layer.uv.push(uv.getX(i) * smooth[0], uv.getY(i) * smooth[1]);
      else if (b === longest) layer.uv.push(p[b] + slip[0], p[a] + slip[1]);
      else layer.uv.push(p[a] + slip[0], p[b] + slip[1]);
      spot.set(...p).applyMatrix4(turn);
      layer.position.push(spot.x + x + this.site.x, spot.y + y + this.site.y, spot.z + z + this.site.z);
      spot.fromBufferAttribute(face, i).applyMatrix4(turn);
      layer.normal.push(spot.x, spot.y, spot.z);
      layer.color.push(tone.r, tone.g, tone.b);
    }
    for (let i = 0; i < (shape.index?.count ?? at.count); i++) layer.index.push(first + (shape.index ? shape.index.getX(i) : i));
    shape.dispose();
    this.claim(layer, start, owner === undefined ? this.owner ?? this.carrier(x, y, z) : owner);
  }

  drum(finish, color, x, y, z, r, h, { top = r, sides = 10, ...rest } = {}) {
    this.solid(finish, color, new THREE.CylinderGeometry(top, r, h, sides), x, y, z, { smooth: [r * 6.28, h], ...rest });
  }

  /** A bar between two points of the building. */
  bar(finish, color, a, b, thick, wide = thick, options = {}) {
    const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], length = Math.hypot(dx, dy, dz);
    const flat = Math.abs(dx) > Math.abs(dz);
    this.box(finish, color, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, flat ? length : wide, thick, flat ? wide : length,
      flat ? { rz: Math.atan2(dy, dx), ...options } : { rx: -Math.atan2(dy, dz), ...options });
  }

  // ---- Solid panels --------------------------------------------------------

  /** One wall panel: weathered skin outside, its own finish inside and a core in between. */
  panel(ob, role) {
    const { site, style } = this, hx = ob.halfWidth, hz = ob.halfDepth;
    const x = ob.x - site.x, z = ob.z - site.z, lo = ob.baseY - site.y, hi = lo + ob.height;
    this.owner = ob;
    const alongX = hx >= hz, outer = Math.abs(alongX ? z : x), limit = alongX ? site.d / 2 : site.w / 2;
    const outside = role === 'wall' && outer > limit - .4 ? Math.sign(alongX ? z : x) : 0;
    for (const side of [-1, 1]) {
      const shell = role === 'wall' && (outside === side || !outside);
      const [finish, color] = shell ? style.wall : style.inside;
      this.face(finish, color, alongX, side, x, z, hx, hz, lo, hi, shell, shell && style.upright);
    }
    const [finish, color] = role === 'inside' ? style.inside : style.core ?? style.wall, half = alongX ? hz : hx, far = alongX ? hx : hz;
    for (const end of [-1, 1]) {
      const at = (across, y) => alongX ? [x + end * far, y, z + across] : [x + across, y, z + end * far];
      const flip = alongX === (end > 0);
      const points = [at(half, lo), at(-half, lo), at(-half, hi), at(half, hi)], uv = [[0, lo], [half * 2, lo], [half * 2, hi], [0, hi]];
      this.quad(finish, color, flip ? points : points.reverse(), flip ? uv : uv.reverse(), [.8, .8, .8, .8]);
    }
    for (const end of [-1, 1]) {
      const y = end < 0 ? lo : hi;
      if (y < .05) continue;
      const points = [[x - hx, y, z + hz], [x + hx, y, z + hz], [x + hx, y, z - hz], [x - hx, y, z - hz]];
      this.quad(finish, color, end > 0 ? points : points.reverse(), points.map(p => [p[0], p[2]]), [.8, .8, .8, .8]);
    }
    this.owner = null;
  }

  // Splash-back darkens the foot of a wall and the eaves shade its head.
  face(finish, color, alongX, side, x, z, hx, hz, lo, hi, shell, upright) {
    const cuts = [lo, .55, 3.05, hi].filter((y, i, all) => i === 0 || i === all.length - 1 || (y > lo + .01 && y < hi - .01));
    const shade = y => y < .55 ? (shell ? .58 : .7) + (shell ? .42 : .3) * Math.max(0, y) / .55 : y > 3.05 ? 1 - (shell ? .34 : .26) * Math.min(1, (y - 3.05) / .6) : 1;
    const [s, t] = alongX ? [x, hx] : [z, hz], plane = alongX ? z + side * hz : x + side * hx;
    const sign = alongX ? side : -side;
    const at = (along, y) => alongX ? [along, y, plane] : [plane, y, along];
    const map = (along, y) => upright ? [y, along] : [along + (alongX ? 0 : 4.3), y];
    for (let i = 1; i < cuts.length; i++) {
      const [a, b] = [s - t * sign, s + t * sign], y0 = cuts[i - 1], y1 = cuts[i], low = shade(y0), high = shade(y1);
      this.quad(finish, color, [at(a, y0), at(b, y0), at(b, y1), at(a, y1)], [map(a, y0), map(b, y0), map(b, y1), map(a, y1)], [low, low, high, high]);
    }
  }

  /** Counters, sills and anything else that is simply a solid. */
  block(ob, finish, color, options = {}) {
    const { site } = this;
    this.box(finish, color, ob.x - site.x, ob.baseY - site.y + ob.height / 2, ob.z - site.z, ob.halfWidth * 2, ob.height, ob.halfDepth * 2, { owner: ob, ...options });
  }

  // ---- Dressing for the ordinary building plans ----------------------------

  /** Work in the plane of one outer wall: along it, up, and out from its face. */
  facade(axis, side) {
    const { site } = this, plane = side * ((axis === 'x' ? site.d : site.w) / 2 + WALL);
    return {
      axis, side, span: (axis === 'x' ? site.w : site.d) / 2,
      box: (finish, color, along, y, out, w, h, d, options = {}) => {
        const { lean = 0, tip = 0, ...rest } = options;
        if (axis === 'x') this.box(finish, color, along, y, plane + side * out, w, h, d, { rz: lean, rx: tip * side, ...rest });
        else this.box(finish, color, plane + side * out, y, along, d, h, w, { rx: -lean, rz: -tip * side, ...rest, ...(rest.grain === undefined ? {} : { grain: [2, 1, 0][rest.grain] }) });
      },
      at: (along, y, out) => axis === 'x' ? [along, y, plane + side * out] : [plane + side * out, y, along],
      yaw: axis === 'x' ? (side > 0 ? 0 : Math.PI) : side * Math.PI / 2,
    };
  }

  /** Everything on one outer wall, given its openings as [centre, width, sill, head]. */
  wall(axis, side, openings) {
    const f = this.facade(axis, side), { style } = this, { trim } = style;
    f.busy = openings.map(([centre, width]) => [centre, width / 2 + .1]);
    f.free = (at, half) => Math.abs(at) + half < f.span + .05 && !f.busy.some(([c, h]) => Math.abs(c - at) < h + half);
    f.claim = (at, half) => f.free(at, half) && Boolean(f.busy.push([at, half]));
    for (const opening of openings) if (!opening[2]) this.door(f, opening);
    for (const opening of openings) if (opening[2]) this.window(f, opening);
    // Shuttered or blind windows break up the long bays that stay solid.
    let edge = -f.span + .5;
    for (const [centre, width] of [...openings, [f.span - .5, 0]]) {
      const low = centre - width / 2, room = low - edge;
      for (const shift of [0, .5, -.5, .9, -.9]) if (style.blind !== false && room > 2.5 && f.claim(edge + room / 2 + shift, .8)) { this.shuttered(f, edge + room / 2 + shift); break; }
      if (room > 1.5) this.furnish(f, edge + room / 2, Math.min(room - .4, 2.2));
      edge = low + width;
    }
    if (style.skirting !== false) for (let i = 0, last = -f.span; i <= openings.length; i++) {
      const door = openings[i], stop = !door ? f.span : door[2] ? null : door[0] - door[1] / 2;
      if (stop === null) continue;
      if (stop > last) {
        // Skirting inside, in lengths that fall with their own wall.
        const count = Math.max(1, Math.round((stop - last) / 2.4)), step = (stop - last) / count;
        for (let k = 0; k < count; k++) f.box('boards', style.joinery, last + (k + .5) * step, .22, -WALL * 2 - .02, step, .2, .04);
      }
      if (door) last = door[0] + door[1] / 2;
    }
    if (style.corner !== 'none') for (const end of [-1, 1]) {
      if (style.corner === 'quoin') for (let i = 0; i < 9; i++) f.box(trim[0], trim[1], end * (f.span + WALL - (i % 2 ? .17 : .25)), .33 + i * .385, .02, i % 2 ? .38 : .54, .35, .06, { bevel: .02, shade: .9 + i % 3 * .06 });
      else f.box(trim[0], trim[1], end * (f.span + WALL - .07), 1.87, .025, .19, 3.56, .05, { grain: 1 });
    }
  }

  window(f, [centre, width, sill, head]) {
    const { style } = this, [finish, color] = style.trim, tall = head - sill, middle = (sill + head) / 2, left = centre - width / 2, right = centre + width / 2;
    if (style.window === 'slit') {
      // Splayed embrasure with a steel lintel.
      f.box(finish, color, centre, head + .13, .06, width + .7, .26, .14, { bevel: .03 });
      f.box(finish, color, centre, sill - .07, .09, width + .7, .16, .2, { bevel: .03 });
      for (const edge of [left, right]) f.box(finish, color, edge, middle, .04, .16, tall, .1, { bevel: .02 });
      return;
    }
    // Lined reveal, outer casing, drip cap and a sloping sill.
    for (const edge of [left + .025, right - .025]) f.box(finish, color, edge, middle, -WALL, .05, tall, WALL * 2 + .02, { shade: .8 });
    for (const [y, dark] of [[sill + .02, .95], [head - .02, .6]]) f.box(finish, color, centre, y, -WALL, width, .04, WALL * 2 + .02, { shade: dark });
    for (const edge of [left - .06, right + .06]) f.box(finish, color, edge, middle, .03, .15, tall + .06, .06);
    f.box(finish, color, centre, head + .09, .035, width + .34, .17, .07);
    f.box(finish, color, centre, head + .2, .07, width + .46, .05, .15, { tip: .18 });
    f.box(finish, color, centre, sill - .04, .08, width + .4, .08, .2, { tip: .14 });
    f.box(finish, color, centre, sill - .14, .03, width + .2, .13, .05, { shade: .86 });
    for (const edge of [left - .05, right + .05]) f.box(finish, color, edge, middle, -WALL * 2 - .02, .12, tall + .1, .04);
    f.box(finish, color, centre, head + .07, -WALL * 2 - .02, width + .3, .14, .04);
    f.box(finish, color, centre, sill - .03, -WALL * 2 - .06, width + .3, .06, .14);
    // The sashes are smashed: frames stand, most of the glazing bars and glass are gone.
    const deep = -WALL - .02, count = Math.max(2, Math.round(width / .85)), pane = width / count;
    f.box(finish, color, centre, head - .07, deep, width - .1, .07, .06, { shade: .9 });
    f.box(finish, color, centre, sill + .07, deep, width - .1, .07, .06, { shade: .9 });
    for (let i = 1; i < count; i++) f.box(finish, color, left + i * pane, middle, deep, .06, tall - .1, .07, { shade: .9 });
    for (let i = 0; i < count; i++) {
      const x0 = left + i * pane + .05, x1 = x0 + pane - .1;
      if (this.random() < .4) f.box(finish, color, (x0 + x1) / 2 + (this.random() < .5 ? -.5 : .5) * pane * .24, head - .33, deep, pane * .5, .03, .035, { lean: (this.random() - .5) * .16, shade: .85 });
      for (const [x, y, sx, sy] of [[x0, sill + .1, 1, 1], [x1, sill + .1, -1, 1], [x0, head - .1, 1, -1], [x1, head - .1, -1, -1]]) {
        if (this.random() < .25) continue;
        this.shard(f, x, y, deep, sx * (.1 + this.random() * .28), sy * (.1 + this.random() * .3));
      }
    }
    if (style.shutters) for (const end of [-1, 1]) {
      const at = centre + end * (width / 2 + .46);
      if (f.claim(at, .3)) this.shutter(f, at, middle, .56, tall + .12, end * (this.random() < .3 ? .07 : 0));
    }
  }

  shard(f, x, y, out, w, h) {
    const points = [f.at(x, y, out), f.at(x + w, y, out), f.at(x, y + h, out)];
    this.owner = this.carrier(...points[0]);
    const uv = [[0, 0], [1, 0], [0, 1]];
    this.quad('glass', 0x6f8790, points, uv);
    this.quad('glass', 0x6f8790, [...points].reverse(), uv);
    this.owner = null;
  }

  shutter(f, at, y, w, h, lean = 0) {
    const color = this.style.shutterColor ?? this.style.door;
    f.box('boards', color, at, y, .035, w, h, .035, { lean, shade: .72, grain: 1 });
    for (const edge of [-1, 1]) {
      f.box('boards', color, at + edge * (w / 2 - .04), y, .05, .08, h, .05, { lean, grain: 1 });
      f.box('boards', color, at, y + edge * (h / 2 - .05), .05, w, .1, .05, { lean });
    }
    for (let i = 0, n = Math.round(h / .12); i < n; i++) f.box('boards', color, at, y - h / 2 + .13 + i * (h - .26) / (n - 1), .055, w - .14, .07, .02, { lean, tip: .5, shade: .95 });
  }

  /** A closed pair of shutters, or the blind opening that suits the style. */
  shuttered(f, at) {
    const { style } = this, [finish, color] = style.trim;
    if (style.blind === 'vent') {
      f.box('plate', 0x4c5256, at, 2.75, .05, .9, .6, .1);
      for (let i = 0; i < 5; i++) f.box('plate', 0x767d80, at, 2.55 + i * .1, .11, .8, .07, .03, { tip: .6 });
      return;
    }
    for (const edge of [-1, 1]) f.box(finish, color, at + edge * .67, 1.84, .03, .13, 1.5, .06);
    f.box(finish, color, at, 2.64, .035, 1.6, .15, .07); f.box(finish, color, at, 2.74, .07, 1.72, .05, .14, { tip: .18 });
    f.box(finish, color, at, 1.06, .08, 1.66, .08, .2, { tip: .14 });
    for (const edge of [-1, 1]) this.shutter(f, at + edge * .305, 1.84, .6, 1.46);
  }

  door(f, [centre, width, , head]) {
    const { style } = this, [finish, color] = style.trim, left = centre - width / 2, right = centre + width / 2, lintel = head - .24;
    if (style.door === 'none') return;
    for (const edge of [left + .06, right - .06]) f.box(finish, color, edge, head / 2 + .04, -WALL, .12, head - .1, WALL * 2 + .04, { shade: .85, grain: 1 });
    for (const edge of [left - .07, right + .07]) {
      f.box(finish, color, edge, head / 2 + .1, .035, .2, head, .07, { grain: 1 });
      f.box(finish, color, edge, head / 2 + .1, -WALL * 2 - .02, .16, head, .04, { grain: 1 });
    }
    f.box(finish, color, centre, head + .1, .04, width + .5, .22, .08); f.box(finish, color, centre, head + .1, -WALL * 2 - .02, width + .34, .18, .04);
    // A threshold, worn hollow by boots.
    const [step, stepColor] = style.plinth;
    f.box(step, stepColor, centre, .04, -WALL + .02, width - .02, .17, WALL * 2 + .1, { owner: null, shade: .9 });
    f.box(step, stepColor, centre, -.07, .52, width + .5, .24, .9, { owner: null, bevel: .03 });
    if (style.leaf === 'barn') {
      // Ledged and braced doors slid back along their rail.
      f.box('plate', 0x33363a, centre, head + .3, .13, Math.min(f.span * 2, width * 2 + .3), .07, .05);
      for (const end of [-1, 1]) {
        const at = centre + end * (width / 2 + .78);
        if (!f.claim(at, .7)) continue;
        f.box('boards', style.leafColor, at, head / 2 + .1, .1, 1.5, head, .05, { grain: 1 });
        for (const y of [.2, head / 2 + .08, head - .02]) f.box('boards', color, at, y + .02, .14, 1.5, .15, .03);
        for (const edge of [-1, 1]) f.box('boards', color, at + edge * .68, head / 2 + .1, .14, .14, head, .032, { grain: 1 });
        for (const [y, tilt] of [[head * .25 + .15, .72], [head * .75 + .03, -.72]]) f.box('boards', color, at, y, .135, 1.7, .13, .024, { lean: tilt * end });
        for (const edge of [-.5, .5]) { f.box('plate', 0x2a2c2f, at + edge, head + .22, .16, .07, .3, .03); }
      }
      return;
    }
    // Transom lights over the door, where the opening is higher than anyone needs.
    f.box(finish, color, centre, lintel - .03, -WALL, width - .2, .09, .1);
    f.box(finish, color, centre, head - .04, -WALL, width - .2, .08, .1);
    for (let i = 0; i <= 4; i++) f.box(finish, color, left + .14 + i * (width - .28) / 4, head - .12, -WALL, .06, .2, .08);
    f.box('glass', 0x28363d, centre, head - .12, -WALL, width - .3, .2, .015);
    for (const end of [-1, 1]) {
      const at = centre + end * (width / 2 + .74);
      if (f.claim(at, .6)) this.leaf(f, at, lintel, end);
    }
  }

  /** A panelled door folded back against the wall. */
  leaf(f, at, height, end) {
    const { style } = this, paint = style.leafColor, w = 1.24, y = height / 2 + .06;
    if (style.leaf === 'steel') {
      f.box('plate', paint, at, y, .09, w, height - .1, .06);
      for (const k of [.2, .5, .8]) f.box('plate', paint, at, height * k + .05, .13, w - .1, .1, .03, { shade: .8 });
      f.box('plate', 0x8b9092, at - end * .5, 1.1, .16, .05, .34, .05);
      return;
    }
    f.box('boards', paint, at, y, .075, w, height - .1, .045, { grain: 1, shade: .78 });
    for (const edge of [-1, 0, 1]) f.box('boards', paint, at + edge * (w / 2 - .08), y, .1, .15, height - .1, .03, { grain: 1 });
    for (const k of [.05, .42, .95]) f.box('boards', paint, at, .1 + (height - .12) * k, .1, w, .18, .032);
    f.box('plate', 0x8a7440, at + end * .48, 1.12, .14, .05, .13, .07);
    for (const k of [.2, .82]) f.box('plate', 0x35342f, at - end * .6, height * k, .1, .05, .16, .06);
  }

  /** Shallow fittings on the inside of a solid bay. Nothing reaches past a soldier's shoulder. */
  furnish(f, at, room) {
    const kind = Math.floor(this.random() * 5), inner = -WALL * 2, wood = this.style.joinery, pick = list => list[Math.floor(this.random() * list.length)];
    const box = (finish, color, along, y, out, w, h, d, options) => f.box(finish, color, at + along, y, inner - out, w, h, d, options);
    if (kind === 0 || kind === 3) {
      // Open shelves of tins, boxes and bottles.
      const w = Math.min(room, 1.9);
      for (const end of [-1, 1]) box('boards', wood, end * w / 2, 1.3, .17, .05, 2.3, .32, { grain: 1 });
      for (let row = 0; row < 5; row++) {
        const y = .3 + row * .5; box('boards', wood, 0, y, .17, w, .04, .32);
        for (let x = -w / 2 + .15; x < w / 2 - .15;) {
          const size = .1 + this.random() * .22, tall = .12 + this.random() * .24;
          if (this.random() < .72) box(this.random() < .5 ? 'boards' : 'plate', pick([0x6f6248, 0x4f5a42, 0x8b7a58, 0x5e4a38, 0x7d3f31, 0x50616a]), x + size / 2, y + .02 + tall / 2, .15, size, tall, .18, { shade: .85 });
          x += size + .03;
        }
      }
    } else if (kind === 1) {
      // Notice board and a row of coats.
      box('boards', wood, 0, 1.95, .03, Math.min(room, 1.5), .95, .05);
      for (let i = 0; i < 6; i++) box('plaster', pick([0xe5ddc4, 0xd2c8a8, 0xbfc6bd]), (i % 3 - 1) * .42 + (this.random() - .5) * .1, 1.75 + Math.floor(i / 3) * .42, .062, .26, .33, .008, { lean: (this.random() - .5) * .12 });
    } else if (kind === 2) {
      // Steel locker pair.
      for (const end of [-1, 1]) {
        box('plate', 0x59665c, end * .33, 1.05, .2, .62, 1.86, .36, { bevel: .015 });
        box('plate', 0x4a564d, end * .33, 1.05, .39, .54, 1.74, .02);
        for (let i = 0; i < 4; i++) box('plate', 0x2e3632, end * .33, 1.62 + i * .06, .402, .3, .02, .01);
        box('plate', 0x9a9c92, end * .12, 1.05, .41, .03, .14, .03);
      }
    } else {
      // Workbench with a tool board over it.
      const w = Math.min(room, 1.8);
      box('boards', wood, 0, .92, .19, w, .07, .38); box('boards', wood, 0, .3, .19, w - .1, .04, .3);
      for (const end of [-1, 1]) for (const out of [.05, .33]) box('boards', wood, end * (w / 2 - .07), .5, out, .08, .8, .08, { grain: 1, shade: .85 });
      box('boards', wood, 0, 1.75, .02, w, .8, .03, { shade: .8 });
      for (let i = 0; i < 5; i++) { const x = (i - 2) * w * .19; box('boards', 0x8c6a42, x, 1.7, .05, .03, .34, .03, { grain: 1 }); box('plate', 0x6c7073, x, 1.92, .05, .05 + (i * 3 % 4) * .035, .09, .03); }
      box('plate', 0x3c4a42, -.4, 1.03, .18, .46, .16, .24, { bevel: .01 });
    }
  }

  // ---- Roofs, floors and footings ------------------------------------------

  /** Height of the roof surface over the eaves, or null beyond it. */
  shell() {
    const { site, style } = this, { roof, trim } = style, hx = site.w / 2, hz = site.d / 2;
    const [plinth, plinthColor] = style.plinth;
    this.owner = null;
    // Footing, sunk far enough to meet sloping ground.
    for (const side of [-1, 1]) {
      this.box(plinth, plinthColor, 0, -.62, side * (hz + WALL), site.w + .62, 1.42, .14, { owner: null, grain: 0 });
      this.box(plinth, plinthColor, side * (hx + WALL), -.62, 0, .14, 1.42, site.d + .62, { owner: null, grain: 2 });
    }
    const [deck, deckColor] = style.floor, flat = (finish, color, y, up, hx, hz, shade = 1) => {
      const points = [[-hx, y, hz], [hx, y, hz], [hx, y, -hz], [-hx, y, -hz]];
      this.quad(finish, color, up ? points : points.reverse(), points.map(p => [p[2], p[0]]), [shade, shade, shade, shade]);
    };
    flat(deck, deckColor, FLOOR, true, hx + .2, hz + .2, .9);
    if (!site.roof) return;
    this.owner = site.roof;
    const [lining, liningColor] = style.ceiling ?? ['boards', style.joinery];
    flat(lining, liningColor, CEILING, false, hx + .2, hz + .2, .78);
    for (let z = -hz + 1.2; z < hz - .5; z += 2.1) this.box('boards', style.joinery, 0, CEILING - .1, z, site.w - .5, .2, .16, { shade: .8 });
    // A wire-caged lamp over each half of the building.
    for (const z of [-hz / 2, hz / 2]) { this.drum('plate', 0x2c3530, 0, CEILING - .36, z, .2, .12, { top: .05 }); this.drum('plate', 0x22272a, 0, CEILING - .15, z, .012, .32, { sides: 5 }); }
    if (site.pitch) this.pitched();
    else this.flatRoof();
    this.owner = null;
  }

  flatRoof() {
    const { site, style } = this, hx = site.w / 2 + .43, hz = site.d / 2 + .43, [finish, color] = style.roof, [edge, edgeColor] = style.coping ?? style.trim;
    const points = [[-hx, EAVE, hz], [hx, EAVE, hz], [hx, EAVE, -hz], [-hx, EAVE, -hz]];
    this.quad(finish, color, points, points.map(p => [p[0], p[2]]));
    for (const side of [-1, 1]) {
      this.box(edge, edgeColor, 0, 3.88, side * (hz - .06), hx * 2 + .02, .5, .16, { bevel: .03 });
      this.box(edge, edgeColor, side * (hx - .06), 3.88, 0, .16, .5, hz * 2 + .02, { bevel: .03 });
      this.box(edge, edgeColor, 0, 3.66, side * (hz - .12), hx * 2 - .2, .1, .3, { shade: .6 });
      this.box(edge, edgeColor, side * (hx - .12), 3.66, 0, .3, .1, hz * 2 - .2, { shade: .6 });
    }
  }

  /** Lay courses of roofing between an eave line a-b and a ridge line c-d. */
  courses(a, b, c, d, exposure) {
    const { finish, color, lift } = this.roofing, mix = (p, q, t) => p.map((n, i) => n + (q[i] - n) * t);
    const slope = Math.hypot(...[0, 1, 2].map(i => (c[i] + d[i] - a[i] - b[i]) / 2)), rows = Math.max(3, Math.round(slope / exposure));
    for (let row = 0; row < rows; row++) {
      const t0 = row / rows, t1 = Math.min(1, (row + 1) / rows), low = [mix(a, c, t0), mix(b, d, t0)], high = [mix(a, c, t1), mix(b, d, t1)];
      const length = Math.hypot(...low[1].map((n, i) => n - low[0][i])), cells = Math.max(1, Math.round(length / 3.4)), up = p => [p[0], p[1] + lift, p[2]];
      for (let i = 0; i < cells; i++) {
        const s0 = i / cells, s1 = (i + 1) / cells, shade = .86 + this.random() * .24, v0 = t0 * slope, v1 = t1 * slope;
        const p = [up(mix(...low, s0)), up(mix(...low, s1)), mix(...high, s1), mix(...high, s0)];
        const uv = [[s0 * length, v0], [s1 * length, v0], [s1 * length, v1], [s0 * length, v1]];
        this.quad(finish, color, p, uv, [shade, shade, shade * .86, shade * .86]);
        // The butt edge of the course casts a real line of shadow.
        this.quad(finish, color, [mix(...low, s0), mix(...low, s1), p[1], p[0]], [[s0 * length, v0], [s1 * length, v0], [s1 * length, v0 + .05], [s0 * length, v0 + .05]], [.5, .5, .7, .7]);
      }
    }
  }

  pitched() {
    const { site, style } = this, { rise, hip } = site.pitch, [finish, color] = style.roof, [trim, trimColor] = style.trim;
    const hx = site.w / 2 + .43, hz = site.d / 2 + .43, over = style.eave ?? .45, slope = rise / hx, ridge = EAVE + rise;
    const ex = hx + over, ez = hz + (hip ? over : over * .7), low = EAVE - slope * over, inset = hip ? Math.min(hz, hx) : 0, rz = hip ? hz - inset : ez, rough = finish === 'steel' ? 2.4 : .3;
    this.roofing = { finish, color, lift: finish === 'steel' ? .025 : finish === 'thatch' ? .11 : .045 };
    for (const s of [-1, 1]) {
      const a = [s * ex, low, s * ez], b = [s * ex, low, -s * ez], c = [0, ridge, s * rz], d = [0, ridge, -s * rz];
      this.courses(a, b, c, d, rough);
      if (hip) this.courses([-s * ex, low, s * ez], [s * ex, low, s * ez], [0, ridge, s * rz], [0, ridge, s * rz], rough);
      // Underside of the overhang, with the rafter tails showing.
      const drop = .1, soffit = [[s * ex, low - drop, -s * ez], [s * ex, low - drop, s * ez], [s * (hx - .2), EAVE + slope * .2 - drop, s * ez], [s * (hx - .2), EAVE + slope * .2 - drop, -s * ez]];
      if (s < 0) soffit.reverse();
      this.quad('boards', trimColor, soffit, soffit.map(p => [p[2], p[0]]), [.5, .5, .36, .36]);
      for (let z = -hz + .3; z <= hz - .2; z += .85) this.bar('boards', trimColor, [s * (hx - .2), EAVE + slope * .2 - .18, z], [s * (ex - .05), low - .14, z], .13, .07, { shade: .68 });
      // The side wall carries on up to meet it.
      const wx = s * (site.w / 2 + WALL), wz = s * (site.d / 2 + WALL), lid = EAVE + slope * .19, band = [[wx, CEILING, wz], [wx, CEILING, -wz], [wx, lid, -wz], [wx, lid, wz]];
      this.quad(style.wall[0], style.wall[1], band, band.map(p => style.upright ? [p[1], p[2]] : [p[2] + 4.3, p[1]]), [.6, .6, .4, .4]);
      this.box(trim, trimColor, s * (ex - .01), low - .05, 0, .05, .2, ez * 2, { grain: 2 });
      if (style.gutter !== false) {
        // Half-round gutter and a downpipe to the ground.
        this.solid('plate', style.gutter ?? 0x565d60, new THREE.CylinderGeometry(.085, .085, ez * 2, 7, 1, true, Math.PI / 2, Math.PI), s * (ex + .09), low + .02, 0, { rx: Math.PI / 2, smooth: [.3, ez * 2] });
        const z = s * (site.d / 2 + .02), x = s * (site.w / 2 + WALL + .1);
        this.bar('plate', style.gutter ?? 0x565d60, [s * (ex + .07), low - .03, z], [x, low - .5, z], .08);
        this.box('plate', style.gutter ?? 0x565d60, x, (low - .5) / 2, z, .085, low - .5, .085, { owner: this.carrier(x - s * .3, 1.5, z) });
      }
    }
    this.solid(trim === 'siding' ? 'boards' : finish === 'pantile' ? 'pantile' : trim, finish === 'pantile' ? color : trimColor, new THREE.CylinderGeometry(.13, .13, rz * 2 + .06, 7), 0, ridge + .01, 0, { rx: Math.PI / 2, smooth: [.5, rz * 2], shade: .82 });
    if (hip) return;
    for (const s of [-1, 1]) {
      // Gable wall up to the slope, with its bargeboards standing clear of it.
      const z = s * (site.d / 2 + WALL + .005), half = site.w / 2 + WALL, foot = CEILING, [skin, skinColor] = style.gable ?? style.wall, top = y => ridge - .12 - slope * y;
      const flip = p => s > 0 ? p : p.reverse(), map = ([x, y]) => style.upright && !style.gable ? [y, x] : [x, y];
      const shape = [[-half, foot, z], [half, foot, z], [half, top(half), z], [0, top(0), z], [-half, top(half), z]];
      for (const ids of [[0, 1, 2, 4], [4, 2, 3]]) this.quad(skin, skinColor, flip(ids.map(i => shape[i])), flip(ids.map(i => map(shape[i]))), flip(ids.map(i => i < 2 ? .86 : .7)));
      for (const side of [-1, 1]) {
        this.bar(trim, trimColor, [0, ridge - .1, s * ez], [side * ex, low - .1, s * ez], .24, .05);
        const under = [[side * ex, low - .1, s * ez], [0, ridge - .1, s * ez], [0, ridge - .1, z], [side * ex, low - .1, z]];
        this.quad('boards', trimColor, side * s > 0 ? under : under.reverse(), under.map(p => [p[0], p[2]]), [.5, .5, .42, .42]);
      }
      this.attic(s, z, ridge, slope);
    }
  }

  /** Dress an observation deck: capped parapets, joists and a boarded tower. */
  deck(height, { windows = [6, 9, 12] } = {}) {
    const { site, style } = this, { tower, roof } = site, lining = style.lining ?? style.trim, [trim, color] = style.trim;
    for (const ob of site.boxes) {
      const x = ob.x - site.x, z = ob.z - site.z, top = ob.baseY - site.y + ob.height, w = ob.halfWidth * 2, d = ob.halfDepth * 2;
      if (ob.slab || ob === tower || Math.min(w, d) > .7 || ob.height < .7 || Math.abs(top - CEILING) < .05) continue;
      this.box(...(style.cap ?? lining), x, top + .03, z, w > d ? w + .06 : w + .14, .08, d > w ? d + .06 : d + .14, { owner: ob, shade: .9 });
    }
    for (let z = -9; z <= 9; z += 1.5) this.box('boards', style.joinery, 0, CEILING - .1, z, 10.2, .22, .16, { owner: roof, shade: .8 });
    for (const x of [-2.6, 2.6]) this.box('boards', style.joinery, x, CEILING - .3, 0, .22, .24, 19.4, { owner: roof, shade: .75 });
    if (!tower) return;
    this.owner = tower;
    const half = 1.8;
    for (const a of [-1, 1]) for (const b of [-1, 1]) this.box(trim, color, a * (half - .04), (EAVE + height) / 2, b * (half - .04), .22, height - EAVE, .22, { grain: 1 });
    this.box(trim, color, 0, EAVE + .14, 0, half * 2 + .14, .28, half * 2 + .14);
    this.box(trim, color, 0, height - .1, 0, half * 2 + .3, .2, half * 2 + .3);
    for (const y of windows) for (const s of [-1, 1]) for (const axis of ['x', 'z']) {
      const put = (finish, paint, u, v, out, w, h, d, o) => axis === 'x' ? this.box(finish, paint, u, y + v, s * (half + out), w, h, d, o) : this.box(finish, paint, s * (half + out), y + v, u, d, h, w, o);
      put('glass', 0x26343c, 0, 0, .01, .86, 1.3, .04);
      for (const e of [-1, 1]) { put(trim, color, e * .48, 0, .03, .13, 1.42, .08); put(trim, color, 0, e * .7, .04, 1.14, .13, .12); }
      put(trim, color, 0, 0, .035, .05, 1.3, .03); put(trim, color, 0, .12, .035, .86, .05, .03);
    }
    this.owner = null;
  }

  /** The mill's boarded cap: a steep gable turned to face the wind. */
  cap(height) {
    const { site, style } = this, [trim, color] = style.trim, half = 2.25, rise = 2.5, low = height + .05;
    this.owner = site.tower;
    this.roofing = { finish: style.roof[0], color: style.roof[1], lift: .04 };
    for (const s of [-1, 1]) {
      this.courses([s * half, low, s * 2.7], [s * half, low, -s * 2.7], [0, low + rise, s * 2.7], [0, low + rise, -s * 2.7], .28);
      const face = [[-1.8, low, s * 1.95], [1.8, low, s * 1.95], [0, low + 2, s * 1.95]];
      if (s < 0) face.reverse();
      this.quad(...style.tower, face, face.map(p => [p[0], p[1]]), [.9, .9, .7]);
      for (const e of [-1, 1]) this.bar(trim, color, [0, low + rise - .06, s * 2.68], [e * half, low - .06, s * 2.68], .2, .06);
      const under = [[s * half, low - .03, -2.7], [s * half, low - .03, 2.7], [0, low + rise - .05, 2.7], [0, low + rise - .05, -2.7]];
      this.quad('boards', color, s > 0 ? under : under.reverse(), under.map(p => [p[2], p[0]]), [.5, .5, .4, .4]);
    }
    this.owner = null;
  }

  barnDoors(f, centre, width) {
    const { style } = this, [trim, color] = style.trim;
    f.box('plate', 0x33363a, centre, 2.95, .2, width * 2.2, .08, .06);
    for (const end of [-1, 1]) {
      const at = centre + end * (width / 2 + 1);
      f.box('boards', style.tower[1], at, 1.5, .12, 1.9, 2.75, .05, { grain: 1 });
      for (const y of [.22, 1.5, 2.78]) f.box(trim, color, at, y, .16, 1.9, .16, .03);
      for (const edge of [-1, 1]) { f.box(trim, color, at + edge * .87, 1.5, .16, .16, 2.75, .032, { grain: 1 }); f.box('plate', 0x2a2c2f, at + edge * .6, 2.85, .2, .07, .32, .03); }
      for (const [y, tilt] of [[.86, .6], [2.14, -.6]]) f.box(trim, color, at, y, .155, 2, .13, .024, { lean: tilt * end });
    }
  }

  attic(s, z, ridge, slope) {
    const { style } = this, [trim, color] = style.trim, y = EAVE + (ridge - EAVE) * .36, out = k => z + s * k;
    if (style.attic === 'hay') {
      this.box('boards', style.leafColor, 0, y + .1, out(.05), 1.9, 1.7, .05, { grain: 1 });
      for (const e of [-1, 1]) { this.box('boards', color, e * .92, y + .1, out(.09), .14, 1.8, .04, { grain: 1 }); this.box('boards', color, 0, y + .1 + e * .86, out(.09), 1.98, .14, .04); this.box('boards', color, 0, y + .1, out(.08), 2.3, .12, .03, { rz: e * .74 }); }
      this.box('boards', 0x54422f, 0, ridge - .42, out(.55), .17, .2, 1.3); this.drum('plate', 0x2d3033, 0, ridge - .75, out(1.05), .12, .07, { rz: Math.PI / 2 });
    } else if (style.attic === 'round') {
      this.drum(trim, color, 0, y + .2, out(.02), .72, .09, { sides: 24, rx: Math.PI / 2 }); this.drum('glass', 0x26343c, 0, y + .2, out(.05), .56, .08, { sides: 24, rx: Math.PI / 2 });
      this.box(trim, color, 0, y + .2, out(.09), .05, 1.1, .03); this.box(trim, color, 0, y + .2, out(.09), 1.1, .05, .03);
    } else if (style.attic !== 'none') {
      const tall = Math.min(1.3, (ridge - EAVE) * .46);
      this.box('glass', 0x26343c, 0, y, out(.02), .9, tall, .03);
      for (const e of [-1, 1]) { this.box(trim, color, e * .5, y, out(.03), .13, tall + .1, .07, { grain: 1 }); this.box(trim, color, 0, y + e * tall / 2, out(.03), 1.2, .12, .08); }
      this.box(trim, color, 0, y, out(.045), .05, tall, .03); this.box(trim, color, 0, y, out(.045), .9, .05, .03);
    }
    // Ventilation slats high in the point.
    if (style.attic === 'sash') this.box(trim, color, 0, ridge - .9, out(.02), .5, .34, .06, { shade: .6 });
  }

  chimney(x, z, { finish = 'brick', color = 0x8a4b38, size = .95, top = 1.5 } = {}) {
    const { pitch } = this.site, base = EAVE + (pitch ? pitch.rise * (1 - Math.abs(x) / (this.site.w / 2 + .43)) : 0), head = (pitch ? EAVE + pitch.rise : EAVE) + top;
    this.owner = this.site.roof;
    this.box(finish, color, x, (base - .5 + head) / 2, z, size, head - base + .5, size, { grain: 0 });
    for (const [y, grow] of [[head - .28, .14], [head - .14, .24]]) this.box(finish, color, x, y, z, size + grow, .14, size + grow, { grain: 0, shade: .9 });
    for (const e of [-.2, .2]) this.drum('brick', 0xa2593f, x, head + .2, z + e, .15, .5, { top: .12 });
    this.box('plate', 0x777d7e, x, base + .05, z, size + .16, .22, size + .16, { shade: .8 });
    this.owner = null;
  }

  /** Louvred lantern on the ridge; `spire` turns it into a small belfry. */
  cupola(z, { size = 1.5, spire = 1, clock = false } = {}) {
    const { site, style } = this, [trim, color] = style.trim, ridge = EAVE + site.pitch.rise, wall = style.cupola ?? style.wall;
    this.owner = site.roof;
    this.box(wall[0], wall[1], 0, ridge + .2, z, size + .2, 1.1, size + .2, { grain: 0 });
    const base = ridge + .75, tall = size * .85;
    this.box(trim, color, 0, base, z, size + .44, .12, size + .44);
    this.box('boards', 0x2b2f31, 0, base + tall / 2, z, size - .3, tall, size - .3);
    for (const a of [-1, 1]) {
      for (const b of [-1, 1]) this.box(trim, color, a * (size / 2 - .07), base + tall / 2, z + b * (size / 2 - .07), .17, tall, .17, { grain: 1 });
      for (let i = 0; i < 6; i++) {
        const y = base + .16 + i * (tall - .24) / 5;
        this.box('boards', color, 0, y, z + a * (size / 2 - .1), size - .3, .15, .03, { rx: a * .6, shade: .9 }); this.box('boards', color, a * (size / 2 - .1), y, z, .03, .15, size - .3, { rz: -a * .6, shade: .9 });
      }
      if (clock) { this.drum('plaster', 0xe9e3cf, 0, ridge + .32, z + a * (size / 2 + .12), .36, .05, { sides: 20, rx: Math.PI / 2 }); this.box('plate', 0x1f2225, 0, ridge + .42, z + a * (size / 2 + .16), .035, .26, .02); this.box('plate', 0x1f2225, .07, ridge + .32, z + a * (size / 2 + .16), .18, .035, .02); }
    }
    this.box(trim, color, 0, base + tall + .06, z, size + .4, .14, size + .4);
    const [roof, roofColor] = style.roof, half = size / 2 + .3, y = base + tall + .12, peak = y + spire;
    this.roofing = { finish: roof, color: roofColor, lift: .03 };
    for (const s of [-1, 1]) {
      this.courses([s * half, y, z + s * half], [s * half, y, z - s * half], [0, peak, z], [0, peak, z], .3);
      this.courses([-s * half, y, z + s * half], [s * half, y, z + s * half], [0, peak, z], [0, peak, z], .3);
    }
    this.drum('plate', 0x9c8445, 0, peak + .3, z, .025, .8, { sides: 6 }); this.solid('plate', 0x9c8445, new THREE.SphereGeometry(.09, 8, 6), 0, peak + .2, z, { smooth: [1, 1] });
    this.owner = null;
  }

  /** Striped or boarded canopy over an entrance, carried on brackets. */
  canopy(f, centre, width, { finish = this.style.roof[0], color = this.style.roof[1], deep = 1.5, y = 3.3 } = {}) {
    const [trim, trimColor] = this.style.trim, n = Math.round(width / .5), fall = .42;
    this.owner = this.carrier(...f.at(centre + width / 2 - .1, 3.2, -.2));
    for (let i = 0; i < n; i++) f.box(finish, Array.isArray(color) ? color[i % color.length] : color, centre + (i + .5 - n / 2) * width / n, y - fall / 2, deep / 2, width / n - .004, .05, deep + .1, { tip: Math.atan2(fall, deep), grain: 2 });
    f.box(trim, trimColor, centre, y - fall - .06, deep, width, .14, .06);
    for (const end of [-1, 1]) {
      const at = centre + end * (width / 2 - .12), a = f.at(at, 2.35, .05), b = f.at(at, y - fall - .06, deep - .1);
      this.bar(trim, trimColor, a, b, .09); f.box(trim, trimColor, at, 2.75, .05, .1, 1, .09, { grain: 1 });
    }
    this.owner = null;
  }

  /** A painted board. All the lettering on a map shares one texture. */
  sign(f, along, y, title, detail, width = 2.9, out = .09) {
    const key = `${title}/${detail}`, height = width / 4;
    let cell = this.signs.findIndex(sign => sign.key === key);
    if (cell < 0) cell = this.signs.push({ key, title, detail, style: this.style.sign }) - 1;
    const owner = this.carrier(...f.at(along, Math.min(y, 3.4), -.2));
    f.box('boards', this.style.sign.frame, along, y, out - .03, width + .12, height + .12, .05, { owner });
    this.owner = owner;
    const column = cell % 2, row = Math.floor(cell / 2), u = column / 2, v = 1 - (row + 1) / 16, s = f.axis === 'x' ? f.side : -f.side;
    const at = (x, h) => f.at(along + x * s * width / 2, y + h * height / 2, out);
    this.quad('sign', 0xffffff, [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], [[u, v], [u + .5, v], [u + .5, v + 1 / 16], [u, v + 1 / 16]]);
    this.owner = null;
  }

  _signMaterial() {
    const map = finishCanvas(1024, 2048, ctx => this.signs.forEach(({ title, detail, style }, i) => {
      ctx.save();
      ctx.translate(i % 2 * 512, Math.floor(i / 2) * 128);
      ctx.fillStyle = style.ground; ctx.fillRect(0, 0, 512, 128);
      ctx.strokeStyle = style.ink; ctx.lineWidth = 3; ctx.strokeRect(10, 10, 492, 108);
      ctx.fillStyle = style.ink; ctx.textAlign = 'center';
      ctx.font = `bold 50px ${style.font}`; ctx.fillText(title.toUpperCase(), 256, detail ? 68 : 82, 460);
      ctx.font = `21px ${style.font}`; ctx.fillText(detail.toUpperCase(), 256, 100, 440);
      // Flaked and rain-streaked paint.
      const random = finishRandom(647 + i * 31);
      for (let n = 0; n < 300; n++) { ctx.fillStyle = n % 3 ? style.ground : '#2a241c50'; const w = random() * 7; ctx.fillRect(random() * 512, random() * 128, 1 + w, 1 + random() * 2.5); }
      for (let n = 0; n < 24; n++) { ctx.fillStyle = '#1d17101c'; ctx.fillRect(random() * 512, random() * 60, 2 + random() * 5, 128); }
      ctx.restore();
    }));
    map.anisotropy = 8;
    const material = new THREE.MeshStandardMaterial({ map, roughness: .8, vertexColors: true });
    material.userData.ownedMap = true;
    return material;
  }

  /** Hand the finished map over as one mesh for each finish. */
  finish() {
    const { terrain } = this, snow = terrain.mapDef.groundStyle === 'snow' ? 0xeaf3fb : null;
    for (const [finish, layer] of this.layers) {
      let material;
      if (finish === 'glass') { material = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: .07, metalness: .1 }); material.userData.surface = 'glass'; }
      else if (finish === 'sign') material = this._signMaterial();
      else {
        const [relief, metres, roughness] = FINISHES[finish];
        material = worldFinish(0xffffff, relief, metres, roughness, .05, snow, true);
        material.vertexColors = true;
      }
      const geometry = new THREE.BufferGeometry();
      for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]]) geometry.setAttribute(name, new THREE.Float32BufferAttribute(layer[name], size));
      geometry.setIndex(new THREE.Uint32BufferAttribute(layer.index, 1));
      const mesh = layer.mesh = new THREE.Mesh(geometry, material);
      mesh.name = `buildings: ${finish}`;
      mesh.castShadow = finish !== 'glass' && finish !== 'sign';
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      terrain.group.add(mesh);
      for (const name of ['position', 'normal', 'uv', 'color', 'index']) layer[name] = null;
    }
  }
}

/** Take a destroyed panel, and everything fixed to it, out of the picture. */
export function stripSkin(obstacle) {
  for (const { layer, start, count } of obstacle.skin ?? []) {
    const { index } = layer.mesh.geometry;
    index.array.fill(0, start, start + count);
    index.addUpdateRange(start, count);
    index.needsUpdate = true;
  }
  obstacle.skin = null;
}

export { styleOf };
