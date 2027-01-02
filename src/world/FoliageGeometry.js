import * as THREE from '#three';
import { finishCanvas, finishRandom, surfaceFinish } from './SurfaceFinish.js';
import { airTime } from './Landscape.js';
import { noise2D } from '../registries/maps.js';

function indexedMesh(positions, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Alpha-tested sprays of leaves or needles. The bottom-left corner is solid,
// so opaque parts of the same mesh can share the material and shadow pass.
const SOLID = .012;
const sprays = new Map();
function sprayTexture(kind) {
  if (sprays.has(kind)) return sprays.get(kind);
  const texture = finishCanvas(256, 256, (ctx, size) => {
    const random = finishRandom(kind === 'needle' ? 811 : 97);
    const leaf = (x, y, angle, length, width) => {
      const v = 165 + random() * 90;
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(length * .45, -width, length, 0);
      ctx.quadraticCurveTo(length * .45, width, 0, 0);
      ctx.fill();
      ctx.restore();
    };
    if (kind === 'needle') {
      // A drooping bough: a stem from the trunk with needles along both sides.
      for (let i = 0; i < 46; i++) {
        const t = i / 46, y = size * (.96 - t * .9), reach = size * .47 * (1 - t * .8) * (.75 + random() * .3);
        for (const side of [-1, 1]) leaf(size / 2, y, side > 0 ? -.55 : Math.PI + .55, reach, 5.5);
      }
    } else {
      for (let i = 0; i < 84; i++) {
        const angle = random() * Math.PI * 2, reach = Math.sqrt(random()) * size * .33;
        leaf(size / 2 + Math.cos(angle) * reach, size / 2 + Math.sin(angle) * reach, angle + (random() - .5) * 1.7, 27 + random() * 14, 10);
      }
    }
    ctx.fillStyle = '#e6e6e6';
    ctx.fillRect(0, size - 7, 7, 7);
  });
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 4;
  sprays.set(kind, texture);
  return texture;
}

class Canopy {
  constructor() { this.position = []; this.normal = []; this.uv = []; this.index = []; }
  solid(geometry, matrix = null) {
    const offset = this.position.length / 3, { position, normal } = geometry.attributes;
    const v = new THREE.Vector3(), turn = matrix && new THREE.Matrix3().getNormalMatrix(matrix);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i);
      if (matrix) v.applyMatrix4(matrix);
      this.position.push(v.x, v.y, v.z);
      v.fromBufferAttribute(normal, i);
      if (turn) v.applyMatrix3(turn).normalize();
      this.normal.push(v.x, v.y, v.z);
      this.uv.push(SOLID, SOLID);
    }
    for (let i = 0; i < (geometry.index?.count ?? position.count); i++) this.index.push(offset + (geometry.index ? geometry.index.getX(i) : i));
    geometry.dispose();
    return this;
  }
  card(root, along, across, normal) {
    const offset = this.position.length / 3;
    for (const [s, t] of [[-.5, 0], [.5, 0], [-.5, 1], [.5, 1]]) {
      this.position.push(root.x + across.x * s + along.x * t, root.y + across.y * s + along.y * t, root.z + across.z * s + along.z * t);
      this.normal.push(normal.x, normal.y, normal.z);
      this.uv.push(s + .5, .035 + t * .965);
    }
    this.index.push(offset, offset + 1, offset + 2, offset + 1, offset + 3, offset + 2);
  }
  // Leaf sprays standing off an ellipsoid, facing outward with some tilt.
  shell(center, radii, count, size, seed) {
    const random = finishRandom(seed);
    const n = new THREE.Vector3(), root = new THREE.Vector3(), up = new THREE.Vector3(), side = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const y = 1 - (i + .5) / count * 1.72, ring = Math.sqrt(Math.max(0, 1 - y * y)), angle = i * 2.39996 + random() * .5;
      n.set(Math.cos(angle) * ring, y, Math.sin(angle) * ring);
      root.copy(n).multiply(radii).multiplyScalar(.93).add(center);
      up.set(random() - .5, random() - .5, random() - .5).addScaledVector(n, .75).normalize();
      side.crossVectors(up, n);
      if (side.lengthSq() < .02) side.set(1, 0, 0);
      side.normalize().multiplyScalar(size);
      up.multiplyScalar(size);
      root.addScaledVector(up, -.5);
      n.y = n.y * .8 + .25;
      this.card(root, up, side, n.normalize());
    }
    return this;
  }
  build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.index);
    return geometry;
  }
}
const at = (x, y, z, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(x, y, z);

/** Conifer canopy: dark inner cones carrying whorls of drooping boughs. */
export function pineCanopy(seed) {
  const canopy = new Canopy(), random = finishRandom(seed * 91 + 3);
  const root = new THREE.Vector3(), along = new THREE.Vector3(), across = new THREE.Vector3(), normal = new THREE.Vector3();
  const tiers = 8;
  for (let tier = 0; tier < tiers; tier++) {
    const t = tier / (tiers - 1), y = 1.25 + t * 5.9, reach = THREE.MathUtils.lerp(2.35, .55, t ** .9);
    canopy.solid(new THREE.ConeGeometry(reach * .56, 1.5, 7, 1, true), at(0, y + .35, 0));
    const count = Math.round(THREE.MathUtils.lerp(10, 5, t));
    for (let i = 0; i < count; i++) {
      const angle = (i + random() * .4) / count * Math.PI * 2 + tier * .7, length = reach * (.86 + random() * .3);
      const dx = Math.cos(angle), dz = Math.sin(angle);
      root.set(dx * .05, y + .42 + random() * .15, dz * .05);
      along.set(dx * length, -length * (.30 - t * .1), dz * length);
      across.set(-dz, 0, dx).multiplyScalar(length * .92);
      normal.set(dx * .55, .85, dz * .55).normalize();
      canopy.card(root, along, across, normal);
    }
  }
  canopy.solid(new THREE.ConeGeometry(.2, 1.5, 5), at(0, 7.8, 0));
  return canopy.build();
}

/** Broad crowns from overlapping lumps: [x, y, z, rx, ry, rz]. */
export function crownCanopy(lumps, seed, cards = 24) {
  const canopy = new Canopy();
  for (const [i, [x, y, z, rx, ry, rz]] of lumps.entries()) {
    canopy.solid(leafCrown(1), at(x, y, z, rx * .86, ry * .86, rz * .86));
    canopy.shell(new THREE.Vector3(x, y, z), new THREE.Vector3(rx, ry, rz), cards, (rx + rz) * .46, seed + i * 17);
  }
  return canopy.build();
}

/** A leafy bush, or the crown of a young tree when `trunk` lifts it up. */
export function bushCanopy(lumps, seed, trunk = 0) {
  const canopy = new Canopy();
  if (trunk) canopy.solid(new THREE.CylinderGeometry(.025, .05, trunk + .3, 5, 1, true).translate(0, trunk / 2 + .1, 0));
  for (const [i, [x, y, z, rx, ry, rz]] of lumps.entries()) {
    // A small dark heart closes the gaps. The leaves make the outline.
    canopy.solid(new THREE.IcosahedronGeometry(1, 0), at(x, y + trunk, z, rx * .55, ry * .55, rz * .55));
    canopy.shell(new THREE.Vector3(x, y + trunk, z), new THREE.Vector3(rx, ry, rz).multiplyScalar(.72), 17, (rx + rz) * .62, seed + i * 17);
  }
  return canopy.build();
}
export const CROWNS = {
  broadleaf: [
    [[0, 4.7, 0, 2.1, 1.6, 2], [1.4, 3.9, .7, 1.4, 1.05, 1.4], [-1.3, 4, -.6, 1.5, 1.1, 1.4], [.2, 3.8, -1.4, 1.3, .95, 1.2]],
    [[.3, 5.1, .2, 1.8, 1.5, 1.8], [-1.1, 4.2, .8, 1.5, 1.2, 1.4], [1.2, 4, -.8, 1.5, 1.1, 1.5]],
  ],
  jungle: [
    [[0, 7, 0, 2.7, .95, 2.6], [1.9, 6.2, 1, 1.6, .7, 1.6], [-1.8, 6.4, -1, 1.7, .75, 1.6], [-.4, 5.5, 1.9, 1.2, .6, 1.2]],
    [[.4, 6.6, 0, 2.3, 1, 2.4], [-1.7, 5.7, .9, 1.7, .7, 1.6], [1.6, 5.3, -1.3, 1.4, .65, 1.4]],
  ],
  birch: [
    [[0, 5.6, 0, 1.1, 1.5, 1.1], [.5, 4.3, .3, 1.1, 1, 1.1], [-.4, 6.9, -.1, .75, 1, .75]],
    [[.1, 5, 0, 1.2, 1.3, 1.2], [-.4, 6.4, .2, .9, 1.2, .9]],
  ],
};

export function bambooCanopy(seed) {
  const canopy = new Canopy(), random = finishRandom(seed);
  const along = new THREE.Vector3(), across = new THREE.Vector3(), normal = new THREE.Vector3();
  for (const { x, z, dx, dz, height } of bambooCulms(seed)) {
    for (let i = 0; i < 11; i++) {
      const t = .34 + i / 11 * .68, angle = random() * Math.PI * 2, size = 1.05 + random() * .5;
      const root = new THREE.Vector3(x + dx * t * t, height * t, z + dz * t * t);
      along.set(Math.cos(angle), -.25 - random() * .35, Math.sin(angle)).multiplyScalar(size);
      across.set(-Math.sin(angle), .25, Math.cos(angle)).multiplyScalar(size * .8);
      normal.set(Math.cos(angle) * .6, .8, Math.sin(angle) * .6).normalize();
      canopy.card(root, along, across, normal);
    }
  }
  return canopy.build();
}
export function bambooCulms(seed) {
  const random = finishRandom(seed + 5);
  return Array.from({ length: 11 }, (_, i) => {
    const angle = i * 2.4, reach = .15 + Math.sqrt(i / 11) * .75;
    return { x: Math.cos(angle) * reach, z: Math.sin(angle) * reach, dx: Math.cos(angle) * (.8 + random()), dz: Math.sin(angle) * (.8 + random()), height: 5.4 + random() * 2.4 };
  });
}

/** Tapered tube along a path; keeps bark texture coordinates. */
export function limb(points, radius, top = radius * .6, sides = 7, segments = 7) {
  const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const geometry = new THREE.TubeGeometry(path, segments, 1, sides);
  const { position } = geometry.attributes, center = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    path.getPointAt(i / segments, center);
    const r = THREE.MathUtils.lerp(radius, top, i / segments);
    for (let k = 0; k <= sides; k++) {
      const n = i * (sides + 1) + k;
      v.fromBufferAttribute(position, n).sub(center).multiplyScalar(r).add(center);
      position.setXYZ(n, v.x, v.y, v.z);
    }
  }
  return geometry;
}

/** A crown of arched fronds with separate leaflets. The trunk top is at (.55, 5.6, 0). */
export function palmCrown(seed) {
  const random = finishRandom(seed);
  const position = [], normal = [], index = [];
  for (let f = 0; f < 12; f++) {
    const angle = f / 12 * Math.PI * 2 + random() * .3, lift = f % 3 === 0 ? 1.5 : f % 3 === 1 ? .95 : .35;
    const length = 2.9 + random() * .7, dx = Math.cos(angle), dz = Math.sin(angle);
    const spine = t => [.55 + dx * length * t * (1 - t * .12), 5.6 + lift * 1.5 * t - (1.3 + lift) * 1.35 * t * t, dz * length * t * (1 - t * .12)];
    for (let i = 1; i <= 13; i++) {
      const t = i / 13, [x, y, z] = spine(t), [px, py, pz] = spine(t - .075);
      const leaf = .34 + Math.sin(Math.min(1, t * 1.06) * Math.PI) ** .7 * .68;
      for (const side of [-1, 1]) {
        const base = position.length / 3;
        position.push(px, py, pz, x, y, z,
          x + dx * leaf * .55 - dz * side * leaf, y - leaf * .42 + .05, z + dz * leaf * .55 + dx * side * leaf);
        for (let k = 0; k < 3; k++) normal.push(dx * .25 - dz * side * .3, .9, dz * .25 + dx * side * .3);
        index.push(...(side > 0 ? [base, base + 1, base + 2] : [base + 1, base, base + 2]));
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(position.length / 3 * 2).fill(SOLID), 2));
  geometry.setIndex(index);
  return geometry;
}

/** Low growth: 'shrub', 'fern', 'needle' and 'agave'. */
export function groundTuft(kind = 'shrub') {
  const canopy = new Canopy(), random = finishRandom(kind.length * 31);
  const root = new THREE.Vector3(), along = new THREE.Vector3(), across = new THREE.Vector3(), normal = new THREE.Vector3();
  if (kind === 'agave') {
    for (let i = 0; i < 13; i++) {
      const angle = i * 2.4, lift = .35 + i / 13 * .9, c = Math.cos(angle), s = Math.sin(angle), base = canopy.position.length / 3;
      for (const [out, y, w] of [[.03, 0, .05], [.24, .2 * lift, .085], [.5, .52 * lift, 0]]) for (const side of [-1, 1]) {
        canopy.position.push(c * out - s * w * side, y, s * out + c * w * side);
        canopy.normal.push(c * .4 - s * side * .4, .8, s * .4 + c * side * .4);
        canopy.uv.push(SOLID, SOLID);
      }
      canopy.index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
    }
    return canopy.build();
  }
  for (let i = 0; i < 7; i++) {
    const angle = i * 2.4 + random(), c = Math.cos(angle), s = Math.sin(angle), size = .62 + random() * .3;
    root.set(c * .04, .02, s * .04);
    along.set(c * size * .72, size * (.5 + random() * .4), s * size * .72);
    across.set(-s * size, 0, c * size);
    normal.set(c * .45, .9, s * .45).normalize();
    canopy.card(root, along, across, normal);
  }
  return canopy.build();
}

/** Weathered boulder with flat facets and broken ledges. */
export function boulderShape(seed, ledges = 0) {
  const geometry = new THREE.IcosahedronGeometry(1, 2), position = geometry.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const lump = noise2D(v.x * 1.4 + seed * 7.3 + v.y, v.z * 1.4 - v.y * 1.2 + seed) - .5;
    const chip = noise2D(v.x * 3.6 + seed + v.y * 2.3, v.z * 3.6 - v.y * 2.9) - .5;
    const ledge = ledges ? (Math.round(v.y * ledges) / ledges - v.y) * .55 : 0;
    v.multiplyScalar(1 + lump * .52 + chip * .2);
    v.y += ledge;
    if (v.y < -.55) v.y = -.55;
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

// Leaf clumps with a triplanar pattern: no stretched poles, a shaded underside
// and a little sunlight carried through the outer leaves.
export function foliageMaterial(color, { spray = 'leaf', snow = 0, sway = 1 } = {}) {
  const material = new THREE.MeshStandardMaterial({
    color, map: sprayTexture(spray), alphaTest: .42, side: THREE.DoubleSide, roughness: .92,
  });
  const leafMap = { value: surfaceFinish('leaf') };
  material.customProgramCacheKey = () => 'foliage';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { leafMap, airTime, snowfall: { value: snow }, sway: { value: sway } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeaf;\nvarying vec3 vLeafNormal;\nvarying float vLeafHeight;\nuniform float airTime, sway;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLeafHeight = normal.y;
        vec4 leafAt = vec4(position, 1.);
        vec3 leafNormal = normal;
        #ifdef USE_INSTANCING
          leafAt = instanceMatrix * leafAt;
          leafNormal = mat3(instanceMatrix) * leafNormal;
          float gust = sin(airTime * 1.3 + instanceMatrix[3].x * .11 + instanceMatrix[3].z * .07) + sin(airTime * 3.1 + position.x * 1.7 + position.z * 2.3) * .35;
          transformed.xz += vec2(.017, .011) * gust * sway * max(0., position.y);
        #endif
        vLeaf = leafAt.xyz;
        vLeafNormal = leafNormal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeaf;\nvarying vec3 vLeafNormal;\nvarying float vLeafHeight;\nuniform sampler2D leafMap;\nuniform float snowfall;')
      .replace('#include <map_fragment>', `
        vec3 leafBlend = pow(abs(normalize(vLeafNormal)), vec3(4.));
        leafBlend /= leafBlend.x + leafBlend.y + leafBlend.z;
        vec4 spray = texture2D(map, vMapUv);
        diffuseColor.a *= spray.a;
        vec3 leafUv = vLeaf * .85;
        float leaves = dot(leafBlend, vec3(texture2D(leafMap, leafUv.zy).g, texture2D(leafMap, leafUv.xz).g, texture2D(leafMap, leafUv.xy).g));
        float leafGrey = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
        diffuseColor.rgb = mix(vec3(leafGrey), diffuseColor.rgb, .74) * mix(.68, 1.05, smoothstep(.3, .95, leaves)) * mix(.5, 1.05, smoothstep(-.7, .75, vLeafHeight));
        diffuseColor.rgb *= .62 + .5 * spray.g / max(spray.a, .4);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .92, 1.), snowfall * smoothstep(.42, .72, normalize(vLeafNormal).y * .62 + leaves * .34));`)
      // Leaves are lit as one rounded crown from either side.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vec3(.06, .08, .02);');
  };
  return material;
}

export function leafCrown(detail = 3) {
  const shape = new THREE.IcosahedronGeometry(1, detail);
  const at = shape.attributes.position, normals = shape.attributes.normal;
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  const bump = v => .8 + noise2D(v.x * 2.1 + v.y * 1.3 + 9, v.z * 2.1 - v.y * 1.7 + 4) * .30
    + noise2D(v.x * 5.3 - v.y * 4.1, v.z * 5.3 + v.y * 3.7) * .15;
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i).normalize();
    n.copy(p);
    p.multiplyScalar(bump(p));
    // Flatten the underside so the trunk meets a canopy, not a ball.
    if (p.y < 0) p.y *= .62;
    at.setXYZ(i, p.x, p.y, p.z);
    normals.setXYZ(i, n.x, n.y, n.z);
  }
  // Average face normals across the split vertices, then keep some roundness.
  const sums = new Map(), key = i => `${at.getX(i).toFixed(3)},${at.getY(i).toFixed(3)},${at.getZ(i).toFixed(3)}`;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < at.count; i += 3) {
    a.fromBufferAttribute(at, i);
    b.fromBufferAttribute(at, i + 1).sub(a);
    c.fromBufferAttribute(at, i + 2).sub(a);
    b.cross(c).normalize();
    for (let k = i; k < i + 3; k++) {
      const id = key(k);
      if (!sums.has(id)) sums.set(id, new THREE.Vector3());
      sums.get(id).add(b);
    }
  }
  for (let i = 0; i < at.count; i++) {
    n.fromBufferAttribute(normals, i).multiplyScalar(.45).add(a.copy(sums.get(key(i))).normalize()).normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
  }
  return shape;
}
