import * as THREE from '#three';
import { combine } from './RigidParts.js';
import { TEAM_COLORS } from '../entities/Soldier.js';

// A low-poly uniform shared by distant troops and fallen soldiers. Keep
// articulated hips at distance so that runners still have a readable stride.
const templates = new Map();
function uniform(team) {
  if (templates.has(team)) return templates.get(team);
  const { primary, dark, accent } = TEAM_COLORS[team];
  const kit = 0x343c32, black = 0x1e2325;
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const pieces = [];
  function part(color, x, y, z, w, h, d, tilt = 0, round = false) {
    const shape = round ? new THREE.IcosahedronGeometry(0.58, 1)
      : color === kit || color === dark || color === primary
        ? new THREE.CylinderGeometry(0.49, 0.43, 1, 8)
        : new THREE.BoxGeometry();
    const m = new THREE.Mesh(shape, { color: new THREE.Color(color) });
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    m.rotation.z = tilt;
    m.castShadow = true;
    pieces.push(m);
  }
  part(dark, 0, -0.214, 0, 0.228, 0.486, 0.235);
  const thigh = combine(pieces.splice(0), material);
  part(dark, 0, -0.186, 0, 0.188, 0.435, 0.2);
  part(black, 0, -0.4, 0.04, 0.19, 0.2, 0.3);
  const shin = combine(pieces.splice(0), material);
  shin.matrixAutoUpdate = true;
  shin.position.y = -0.45;
  thigh.add(shin);
  part(primary, 0, 1.22, 0, 0.47, 0.64, 0.34);
  part(kit, 0, 1.22, -0.2, 0.32, 0.44, 0.21);
  part(accent, 0, 1.33, -0.31, 0.17, 0.07, 0.02);
  part(0xbb886a, 0, 1.65, 0.02, 0.29, 0.32, 0.29, 0, true);
  part(kit, 0, 1.78, 0, 0.4, 0.3, 0.42, 0, true);
  for (const side of [-1, 1]) part(primary, side * 0.27, 1.38, 0.13, 0.15, 0.2, 0.44);
  part(black, -0.19, 1.39, 0.6, 0.1, 0.14, 0.84);
  const torso = combine(pieces.splice(0), material);
  // Relax the shoulders, splay the legs and leave the equipment on the back.
  part(primary, 0, 0.3, 0, 0.45, 0.65, 0.32);
  part(kit, 0, 0.36, -0.19, 0.32, 0.42, 0.19);
  part(accent, 0, 0.41, -0.29, 0.17, 0.07, 0.02);
  part(0xbb886a, 0.04, 0.77, 0.02, 0.3, 0.32, 0.32, 0, true);
  part(kit, 0.04, 0.89, 0, 0.4, 0.32, 0.42, 0, true);
  for (const s of [-1, 1]) {
    part(dark, s * 0.19, -0.35, 0, 0.19, 0.79, 0.21, s * 0.19);
    part(black, s * 0.28, -0.8, 0.01, 0.19, 0.22, 0.29, s * 0.23);
    part(primary, s * 0.38, 0.35, 0, 0.16, 0.44, 0.19, s * 0.68);
    part(kit, s * 0.6, s > 0 ? 0.32 : 0.09, 0, 0.15, 0.34, 0.17, s > 0 ? -0.7 : -1.1);
  }
  const fallen = combine(pieces, material);
  const result = { thigh, torso, fallen };
  templates.set(team, result);
  return result;
}

export function updateDetail(s, camera, detailRange) {
  const rig = s.rig;
  if (!rig.root.visible || s.isPlayer || s.modelDef.id !== 'soldier') return;
  const range = detailRange * 70 / camera.fov;
  const far = !s.carryingFlag && !s.parachuting &&
    camera.position.distanceToSquared(s.position) > range * range;
  if (!far && !rig.distant) return;
  if (!rig.distant) {
    const { torso, thigh } = uniform(s.team);
    const model = new THREE.Group();
    const left = thigh.clone(), right = thigh.clone();
    left.matrixAutoUpdate = right.matrixAutoUpdate = true;
    left.position.copy(rig.leftLeg.position);
    right.position.copy(rig.rightLeg.position);
    const chest = torso.clone();
    chest.matrixAutoUpdate = true;
    model.add(chest, left, right);
    rig.root.add(model);
    rig.distant = { model, chest, left, right };
    if (s.hpBarGroup) rig.root.add(s.hpBarGroup);
  }
  const { model, chest, left, right } = rig.distant;
  rig.visual.visible = !far;
  model.visible = far;
  if (far) {
    model.position.copy(rig.visual.position);
    model.rotation.copy(rig.visual.rotation);
    chest.rotation.y = rig.upperBody.rotation.y * 0.5;
    left.rotation.copy(rig.leftLeg.rotation);
    right.rotation.copy(rig.rightLeg.rotation);
    left.children[0].quaternion.copy(rig.leftKnee.quaternion);
    right.children[0].quaternion.copy(rig.rightKnee.quaternion);
  }
}

export class FallenSoldiers {
  constructor(scene) {
    this.scene = scene;
    this.batches = [];
  }

  add(position, yaw, team, terrain) {
    const { fallen } = uniform(team);
    let batch = this.batches.find(b => b.geometry === fallen.geometry && b.count < b.instanceMatrix.count);
    if (!batch) {
      batch = new THREE.InstancedMesh(fallen.geometry, fallen.material, 64);
      batch.count = 0;
      batch.receiveShadow = true;
      this.batches.push(batch);
      this.scene.add(batch);
    }
    const { x, y, z } = position;
    const floor = terrain.getStandingHeight(x, z, y);
    const pose = new THREE.Object3D();
    pose.position.set(x, floor + 0.16, z);
    if (floor === terrain.getHeight(x, z)) {
      pose.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), terrain.getNormal(x, z));
    }
    pose.rotateY(yaw);
    pose.rotateX(Math.PI / 2);
    pose.updateMatrix();
    batch.setMatrixAt(batch.count++, pose.matrix);
    batch.instanceMatrix.needsUpdate = true;
    batch.computeBoundingSphere();
  }

  clear() {
    for (const batch of this.batches) {
      batch.removeFromParent();
      batch.dispose();
    }
    this.batches.length = 0;
  }
}
