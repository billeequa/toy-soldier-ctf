import * as THREE from '#three';

// Bake only sibling meshes fixed to the same joint. Animated pivots, team
// colors, transparent panels and textures keep their original semantics.
export function batchRigidParts(group, moving = new Set(), paint = new Set()) {
  const batches = new Map();
  for (const child of group.children) {
    if (child.isGroup) batchRigidParts(child, moving, paint);
    if (!child.isMesh || child.isInstancedMesh || child.children.length ||
        moving.has(child) || !child.visible) continue;
    const mat = child.material;
    if (!mat.isMeshStandardMaterial || mat.transparent || mat.vertexColors ||
        mat.side !== THREE.FrontSide || !child.geometry.attributes.normal) continue;
    const key = mat.map || paint.has(mat) || mat.emissive.getHex() ? mat :
      mat.metalness > 0.45 ? 'metal' : 'matte';
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(child);
  }
  for (const [key, parts] of batches) {
    if (parts.length < 2) continue;
    const material = key.isMaterial ? key : new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: key === 'metal' ? 0.42 : 0.74,
      metalness: key === 'metal' ? 0.66 : 0.12,
    });
    const baked = combine(parts, material);
    group.remove(...parts);
    group.add(baked);
  }
}

export function combine(parts, material) {
  const positions = [], normals = [], colors = [], uvs = [], indices = [];
  const v = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
  for (const part of parts) {
    part.updateMatrix();
    normalMatrix.getNormalMatrix(part.matrix);
    const { index, attributes: { position, normal, uv } } = part.geometry;
    const offset = positions.length / 3;
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(part.matrix);
      positions.push(v.x, v.y, v.z);
      v.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix);
      normals.push(v.x, v.y, v.z);
      if (material.vertexColors) {
        const { r, g, b } = part.material.color;
        colors.push(r, g, b);
      }
      if (material.map) uvs.push(uv.getX(i), uv.getY(i));
    }
    for (let i = 0; i < (index?.count ?? position.count); i++) {
      indices.push(offset + (index ? index.getX(i) : i));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (colors.length) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  if (uvs.length) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = parts.some(p => p.castShadow);
  mesh.receiveShadow = parts.some(p => p.receiveShadow);
  mesh.matrixAutoUpdate = false;
  return mesh;
}
