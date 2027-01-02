import * as THREE from '#three';
import { surfaceOf } from './SurfaceDetail.js';

// Bake only sibling meshes fixed to the same joint. Animated pivots, team
// colors, transparent panels and textures keep their original semantics.
export function batchRigidParts(group, moving = new Set(), paint = new Set()) {
  const batches = new Map();
  for (const child of group.children) {
    if (child.isGroup) batchRigidParts(child, moving, paint);
    if (!child.isMesh || child.isInstancedMesh || child.children.length ||
        moving.has(child) || !child.visible) continue;
    const mat = child.material;
    // Overlay bars opt out of tone mapping and are rescaled at runtime.
    const unlit = mat.isMeshBasicMaterial && mat.toneMapped;
    if (!(mat.isMeshStandardMaterial || unlit) || mat.transparent || mat.vertexColors ||
        mat.side !== THREE.FrontSide || !child.geometry.attributes.normal) continue;
    const key = unlit || mat.map || paint.has(mat) || mat.emissive.getHex() ? mat : 'baked';
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(child);
  }
  for (const [key, parts] of batches) {
    if (parts.length < 2) continue;
    // Each vertex carries its own color, roughness, metalness and wear.
    const material = key.isMaterial ? key : new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: .6, metalness: .3, userData: { bakedSurface: true },
    });
    const baked = combine(parts, material);
    group.remove(...parts);
    group.add(baked);
  }
}

// Join the vertex-coloured bakes of separate groups that never move apart.
export function joinBaked(root) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert(), batches = new Map();
  root.traverse(mesh => {
    if (!mesh.userData.baked || !mesh.material.vertexColors || !mesh.material.isMeshStandardMaterial) return;
    const key = [mesh.material.roughness, mesh.material.metalness, mesh.castShadow, mesh.receiveShadow].join('/');
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(mesh);
  });
  for (const meshes of batches.values()) {
    if (meshes.length < 2) continue;
    const parts = meshes.map(mesh => {
      const part = new THREE.Mesh(mesh.geometry, mesh.material);
      part.castShadow = mesh.castShadow;
      part.receiveShadow = mesh.receiveShadow;
      mesh.geometry.userData.tinted = true;
      inverse.clone().multiply(mesh.matrixWorld).decompose(part.position, part.quaternion, part.scale);
      return part;
    });
    root.add(combine(parts, meshes[0].material));
    for (const mesh of meshes) { mesh.removeFromParent(); mesh.geometry.dispose(); }
  }
}

// Bake a whole hierarchy that never moves again into one mesh.
export function flatten(root, material) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const parts = [];
  root.traverse(node => {
    if (!node.isMesh || !node.geometry.attributes.normal) return;
    const part = new THREE.Mesh(node.geometry, node.material);
    part.castShadow = node.castShadow;
    part.receiveShadow = node.receiveShadow;
    inverse.clone().multiply(node.matrixWorld).decompose(part.position, part.quaternion, part.scale);
    parts.push(part);
  });
  root.clear();
  if (parts.length) root.add(combine(parts, material));
}

export function combine(parts, material) {
  const positions = [], normals = [], colors = [], uvs = [], indices = [], surfaces = [];
  const baked = material.userData?.bakedSurface;
  const v = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
  for (const part of parts) {
    part.updateMatrix();
    normalMatrix.getNormalMatrix(part.matrix);
    const { index, attributes: { position, normal, uv, color: tint, surface } } = part.geometry;
    const look = baked && !surface ? surfaceOf(part.material) : null;
    const offset = positions.length / 3;
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(part.matrix);
      positions.push(v.x, v.y, v.z);
      v.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix);
      normals.push(v.x, v.y, v.z);
      if (material.vertexColors) {
        const { r, g, b } = part.material.color;
        if (tint && part.geometry.userData.tinted) colors.push(r * tint.getX(i), g * tint.getY(i), b * tint.getZ(i));
        else colors.push(r, g, b);
      }
      if (look) surfaces.push(look[0] * 255, look[1] * 255, look[2] * 255, look[3]);
      else if (baked) for (let k = 0; k < 4; k++) surfaces.push(surface.array[i * 4 + k]);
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
  if (baked) geometry.setAttribute('surface', new THREE.BufferAttribute(new Uint8Array(surfaces), 4, true));
  if (uvs.length) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = parts.some(p => p.castShadow);
  mesh.receiveShadow = parts.some(p => p.receiveShadow);
  mesh.matrixAutoUpdate = false;
  mesh.userData.baked = true;
  return mesh;
}

/**
 * Draw every instanced batch under `root` that shares a shape, a material and
 * shadow flags in one call. World transforms are baked in, so only merge
 * batches whose parents never move. Returns where each old batch now starts.
 */
export function mergeInstances(root, keep = new Set()) {
  root.updateMatrixWorld(true);
  const batches = new Map(), moved = new Map(), matrix = new THREE.Matrix4();
  const toRoot = root.matrixWorld.clone().invert();
  root.traverse(mesh => {
    if (!mesh.isInstancedMesh || keep.has(mesh) || mesh.instanceColor || mesh.children.length || !mesh.visible) return;
    const { type, parameters, id } = mesh.geometry;
    // Separate builders make their own copies of the same plain box.
    const shape = type === 'BoxGeometry' ? type + Object.values(parameters) : id;
    const key = [shape, mesh.material.id, mesh.castShadow, mesh.receiveShadow].join('/');
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(mesh);
  });
  for (const parts of batches.values()) {
    if (parts.length < 2) continue;
    const [first] = parts;
    const merged = new THREE.InstancedMesh(first.geometry, first.material, parts.reduce((n, part) => n + part.count, 0));
    merged.castShadow = first.castShadow;
    merged.receiveShadow = first.receiveShadow;
    let next = 0;
    for (const part of parts) {
      moved.set(part, { mesh: merged, offset: next });
      for (let i = 0; i < part.count; i++) {
        part.getMatrixAt(i, matrix);
        merged.setMatrixAt(next++, matrix.premultiply(part.matrixWorld).premultiply(toRoot));
      }
      part.removeFromParent();
      part.dispose();
      if (part.geometry !== first.geometry) part.geometry.dispose();
    }
    merged.computeBoundingSphere();
    root.add(merged);
  }
  return moved;
}
