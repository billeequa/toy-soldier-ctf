import * as THREE from '#three';
import { combine } from './RigidParts.js';

// Draw a jointed model in one call per material. Every part stays in the scene
// graph, so turrets, wheels and rotors are posed, queried and hidden as before.
// The parts themselves are no longer drawn: one skinned copy follows them.
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const matrix = new THREE.Matrix4(), toRoot = new THREE.Matrix4();

class Joints extends THREE.Skeleton {
  constructor(root, parts) {
    root.updateMatrixWorld(true);
    toRoot.copy(root.matrixWorld).invert();
    // Poses are kept relative to the root, so a parked vehicle uploads nothing.
    super(parts, parts.map(part => matrix.multiplyMatrices(toRoot, part.matrixWorld).clone().invert()));
    this.root = root;
  }

  update() {
    const { root, bones, boneInverses, boneMatrices } = this;
    toRoot.copy(root.matrixWorld).invert();
    let moved = false;
    for (let i = 0; i < bones.length; i++) {
      let seen = true;
      for (let node = bones[i]; node && node !== root; node = node.parent) seen &&= node.visible;
      const { elements } = seen ? matrix.multiplyMatrices(toRoot, bones[i].matrixWorld).multiply(boneInverses[i]) : HIDDEN;
      for (let k = 0, at = i * 16; k < 16; k++, at++) {
        if (Math.abs(boneMatrices[at] - elements[k]) < 2e-5) continue;
        boneMatrices[at] = elements[k];
        moved = true;
      }
    }
    if (moved && this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

const BAKED = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, metalness: .3, userData: { bakedSurface: true, shared: true } });

/** Join every solid part under `root`. Call it once the model is complete. */
export function batchJoints(root) {
  const groups = new Map();
  const visit = node => {
    for (const child of node.children) {
      if (!child.visible) continue;
      const { material } = child;
      if (child.isMesh && !child.isInstancedMesh && !material.transparent && child.geometry.attributes.normal) {
        const lamp = material.isMeshBasicMaterial && material.toneMapped && !material.map && !material.vertexColors && material.side === THREE.FrontSide;
        const key = material.userData.bakedSurface || lamp ? BAKED : material;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(child);
      }
      visit(child);
    }
  };
  visit(root);
  const joined = [...groups].filter(([, parts]) => parts.length > 1);
  if (!joined.length) return;
  const joints = new Joints(root, joined.flatMap(([, parts]) => parts));
  const sphere = new THREE.Sphere();
  let bone = 0;
  for (const [material, parts] of joined) {
    const first = bone, skin = [];
    const placed = parts.map(part => {
      const copy = new THREE.Mesh(part.geometry, part.material);
      copy.castShadow = part.castShadow;
      copy.receiveShadow = part.receiveShadow;
      part.geometry.userData.tinted = Boolean(part.userData.baked && part.material.vertexColors);
      matrix.multiplyMatrices(toRoot, part.matrixWorld).decompose(copy.position, copy.quaternion, copy.scale);
      for (let i = part.geometry.attributes.position.count; i > 0; i--) skin.push(bone);
      bone++;
      return copy;
    });
    const { geometry, castShadow, receiveShadow } = combine(placed, material);
    const index = new Uint8Array(skin.length * 4), weight = new Uint8Array(skin.length * 4);
    for (let i = 0; i < skin.length; i++) { index[i * 4] = skin[i]; weight[i * 4] = 255; }
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4, true));
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.name = 'joined parts';
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.bindMode = THREE.DetachedBindMode;
    mesh.skeleton = joints;
    // A turning turret or rotor reaches past the resting shape.
    geometry.computeBoundingSphere();
    mesh.boundingSphere = sphere.copy(geometry.boundingSphere).clone();
    mesh.boundingSphere.radius += mesh.boundingSphere.center.length();
    mesh.boundingSphere.center.set(0, 0, 0);
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
    for (const part of parts) part.layers.disable(0);
  }
}
