import * as THREE from '#three';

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
