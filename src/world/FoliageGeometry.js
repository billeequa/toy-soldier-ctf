import * as THREE from '#three';
import { surfaceFinish } from './SurfaceFinish.js';
import { noise2D } from '../registries/maps.js';

function indexedMesh(positions, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function pineBranches(seed) {
  const positions = [];
  const indices = [];
  const sides = 16;
  for (const [row, [y, radius]] of [[0, 0.24], [0.22, 1], [0.72, 0.68], [1.6, 0.38], [2.8, 0.015]].entries()) {
    for (let i = 0; i < sides; i++) {
      const angle = Math.PI * 2 * i / sides + row * 0.18;
      const irregular = (1 + 0.21 * Math.sin(i * 2.7 + seed) + 0.1 * Math.cos(i * 5.1 - seed));
      const r = radius * irregular;
      positions.push(Math.cos(angle) * r, y + radius * Math.sin(i * 1.9 + seed) * 0.20, Math.sin(angle) * r);
      if (row > 0) {
        const a = (row - 1) * sides + i;
        const c = (row - 1) * sides + (i + 1) % sides;
        indices.push(a, a + sides, c, c, a + sides, c + sides);
      }
    }
  }
  return indexedMesh(positions, indices);
}

export function palmFrond() {
  const positions = [];
  const indices = [];
  const segments = 11;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const distance = 3.1 * t;
    const y = Math.sin(t * Math.PI) * 0.64 - t * t * 0.72;
    const width = Math.sin(t * Math.PI) ** 0.72 * (i % 2 === 0 ? 0.49 : 0.36);
    positions.push(distance, y, 0, distance - width * 0.29, y - width * 0.37, width,
      distance - width * 0.29, y - width * 0.41, -width);
    if (i > 0) {
      const a = (i - 1) * 3;
      indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4,
        a, a + 2, a + 3, a + 2, a + 5, a + 3);
    }
  }
  return indexedMesh(positions, indices);
}

export function groundTuft() {
  const positions = [];
  const indices = [];
  for (let i = 0; i < 7; i++) {
    const angle = i * 2.399;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const height = 0.22 + (i * 11 % 7) * 0.054;
    const base = i * 5;
    const root = 0.03 * i;
    const width = 0.06 - 0.004 * i;
    positions.push(
      dx * root - dz * width, 0, dz * root + dx * width,
      dx * root + dz * width, 0, dz * root - dx * width,
      dx * 0.22 - dz * width * 0.55, height * 0.65, dz * 0.22 + dx * width * 0.55,
      dx * 0.22 + dz * width * 0.55, height * 0.65, dz * 0.22 - dx * width * 0.55,
      dx * 0.40, height, dz * 0.40
    );
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  return indexedMesh(positions, indices);
}

// Leaf clumps with a triplanar pattern: no stretched poles, a shaded underside
// and a little sunlight carried through the outer leaves.
export function foliageMaterial(color) {
  const material = new THREE.MeshStandardMaterial({ color, map: surfaceFinish('leaf'), roughness: .92 });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeaf;\nvarying vec3 vLeafNormal;\nvarying float vLeafHeight;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLeafHeight = normal.y;
        vec4 leafAt = vec4(position, 1.);
        vec3 leafNormal = normal;
        #ifdef USE_INSTANCING
          leafAt = instanceMatrix * leafAt;
          leafNormal = mat3(instanceMatrix) * leafNormal;
        #endif
        vLeaf = leafAt.xyz;
        vLeafNormal = leafNormal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeaf;\nvarying vec3 vLeafNormal;\nvarying float vLeafHeight;')
      .replace('#include <map_fragment>', `
        vec3 leafBlend = pow(abs(normalize(vLeafNormal)), vec3(4.));
        leafBlend /= leafBlend.x + leafBlend.y + leafBlend.z;
        vec3 leafUv = vLeaf * .85;
        float leaves = dot(leafBlend, vec3(texture2D(map, leafUv.zy).g, texture2D(map, leafUv.xz).g, texture2D(map, leafUv.xy).g));
        float leafGrey = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
        diffuseColor.rgb = mix(vec3(leafGrey), diffuseColor.rgb, .74) * mix(.68, 1.05, smoothstep(.3, .95, leaves)) * mix(.5, 1.05, smoothstep(-.7, .75, vLeafHeight));`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vec3(.06, .08, .02);');
  };
  return material;
}

export function leafCrown() {
  const shape = new THREE.IcosahedronGeometry(1, 3);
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
