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
  part(black, 0, -0.35, 0, 0.16, 0.14, 0.17);
  part(kit, 0, 0, 0.06, 0.145, 0.15, 0.125, 0, true);
  const shin = combine(pieces.splice(0), material);
  part(black, 0, -0.021, 0.053, 0.16, 0.144, 0.275);
  const boot = combine(pieces.splice(0), material);
  boot.matrixAutoUpdate = shin.matrixAutoUpdate = true;
  shin.add(boot);
  thigh.add(shin);
  // Place the torso origin at the belt so a forward lean doesn't detach
  // the whole upper half from the legs. The gun and face aim independently.
  part(primary, 0, 0.28, 0, 0.51, 0.64, 0.36);
  part(black, 0, 0.01, 0, 0.44, 0.13, 0.30);
  part(kit, 0, 0.31, -0.2, 0.32, 0.45, 0.22);
  part(accent, 0, 0.34, -0.32, 0.18, 0.09, 0.02);
  part(kit, 0, 0.31, 0.155, 0.41, 0.37, 0.125);
  for (const side of [-1, 1]) {
    part(primary, side * 0.255, 0.4, 0.05, 0.19, 0.31, 0.21, 0, true);
    part(accent, side * 0.262, 0.33, 0.05, 0.165, 0.035, 0.18);
    part(kit, side * 0.185, 0.29, 0.22, 0.14, 0.15, 0.4);
  }
  const torso = combine(pieces.splice(0), material);
  part(black, 0, 0, 0.02, 0.29, 0.32, 0.29, 0, true);
  part(kit, 0, 0.105, 0, 0.39, 0.27, 0.405, 0, true);
  part(0x3d5561, 0, 0.012, 0.135, 0.245, 0.075, 0.06);
  part(black, 0, 0.075, 0.03, 0.36, 0.03, 0.37);
  const head = combine(pieces.splice(0), material);
  part(black, 0, 0.04, 0.15, 0.1, 0.14, 0.73);
  part(black, 0, 0.06, 0.76, 0.062, 0.066, 0.53);
  part(black, 0, -0.09, 0.24, 0.07, 0.19, 0.10);
  const rifle = combine(pieces.splice(0), material);
  // Relax the shoulders, splay the legs and leave the equipment on the back.
  part(primary, 0, 0.3, 0, 0.45, 0.65, 0.32);
  part(kit, 0, 0.36, -0.19, 0.32, 0.42, 0.19);
  part(accent, 0, 0.41, -0.29, 0.17, 0.07, 0.02);
  part(0xbb886a, 0.04, 0.77, 0.02, 0.3, 0.32, 0.32, 0, true);
  part(kit, 0.04, 0.89, 0, 0.4, 0.32, 0.42, 0, true);
  const strap = 0x555945;
  part(dark, 0, .005, 0, .45, .14, .34);
  part(strap, 0, .24, -.29, .335, .055, .042);
  part(kit, 0, .53, -.22, .37, .14, .18, 0, true); // rolled field blanket
  part(black, .04, .84, -.005, .37, .045, .39);
  function limb(color, ax, ay, bx, by, width, depth) {
    part(color, (ax + bx) / 2, (ay + by) / 2, 0, width,
      Math.hypot(bx - ax, by - ay) + .035, depth, -Math.atan2(bx - ax, by - ay));
  }
  for (const s of [-1, 1]) {
    const kneeX = s * (s < 0 ? .32 : .23), footX = kneeX + s * (s < 0 ? .19 : .04);
    limb(dark, s * .115, -.035, kneeX, -.39, .235, .23);
    limb(primary, kneeX, -.39, footX, -.735, .18, .20);
    part(dark, kneeX, -.39, -.035, .20, .16, .17, 0, true);
    part(black, footX, -.77, .018, .19, .20, .27, -s * .14);
    part(0x333633, footX, -.855, .018, .20, .048, .27, -s * .14);
    const elbowY = s > 0 ? .26 : .17, handY = s > 0 ? .40 : -.025;
    limb(primary, s * .21, .50, s * .43, elbowY, .20, .21);
    limb(dark, s * .43, elbowY, s * .60, handY, .15, .17);
    part(black, s * .62, handY, 0, .15, .14, .13, s * .35, true);
    part(accent, s * .31, (.50 + elbowY) / 2, -.098, .10, .052, .026, s * .55);
    part(strap, s * .125, .34, -.295, .037, .34, .04);
    part(kit, s * .196, .04, -.12, .115, .14, .11);
  }
  const fallen = combine(pieces, material);
  const result = { thigh, torso, head, rifle, fallen };
  templates.set(team, result);
  return result;
}

export function updateDetail(s, camera, detailRange) {
  const rig = s.rig;
  if (!rig.root.visible || s.isPlayer || s.modelDef.id !== 'soldier') return;
  const range = detailRange * 70 / camera.fov;
  const wasFar = Boolean(rig.distant?.model.visible);
  const threshold = wasFar ? range * 0.90 : range;
  const far = !s.vehicle && !s.carryingFlag && !s.parachuting &&
    camera.position.distanceToSquared(s.position) > threshold * threshold;
  if (!far && !rig.distant) return;
  if (!rig.distant) {
    const { torso, thigh, head, rifle } = uniform(s.team);
    const model = new THREE.Group();
    const left = thigh.clone(), right = thigh.clone();
    const chest = torso.clone(), face = head.clone(), gun = rifle.clone();
    chest.add(face, gun);
    model.add(chest, left, right);
    rig.root.add(model);
    const joints = [[model, rig.visual], [chest, rig.upperBody], [face, rig.head], [gun, rig.weaponMount]];
    for (const [leg, side] of [[left, 'left'], [right, 'right']]) {
      const knee = leg.children[0];
      joints.push([leg, rig[side + 'Leg']], [knee, rig[side + 'Knee']], [knee.children[0], rig[side + 'Foot']]);
    }
    for (const [joint, source] of joints) {
      joint.matrixAutoUpdate = true;
      joint.scale.copy(source.scale);
    }
    rig.distant = { model, joints };
    if (s.hpBarGroup) rig.root.add(s.hpBarGroup);
  }
  const { model, joints } = rig.distant;
  rig.visual.visible = !far;
  model.visible = far;
  if (far) {
    for (const [joint, source] of joints) {
      joint.position.copy(source.position);
      joint.quaternion.copy(source.quaternion);
    }
  }
}

const BODY_LIMIT = 400;
const _matrix = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1);

export class FallenSoldiers {
  constructor(scene) {
    this.scene = scene;
    this.batches = [];
    this.order = [];
  }

  add(position, yaw, team, terrain) {
    if (this.order.length === BODY_LIMIT) {
      const entry = this.order.shift();
      const old = entry.batch;
      const last = --old.count;
      if (entry.index !== last) {
        old.instanceMatrix.array.copyWithin(entry.index * 16, last * 16, last * 16 + 16);
        this.order.find(e => e.batch === old && e.index === last).index = entry.index;
        old.instanceMatrix.needsUpdate = true;
      }
    }
    const { fallen } = uniform(team);
    let batch = this.batches.find(b => b.geometry === fallen.geometry && b.count < b.instanceMatrix.count);
    batch ??= this._addBatch(team);
    const { x, y, z } = position;
    const floor = terrain.getStandingHeight(x, z, y);
    const entry = { batch, index: batch.count++, x, z, yaw, ground: floor === terrain.getHeight(x, z),
      floor, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), target: null };
    this.terrain = terrain;
    this.order.push(entry);
    this.rest(entry);
    entry.position.copy(entry.target.position);
    entry.quaternion.copy(entry.target.quaternion);
    entry.target = null;
    this.place(entry);
    batch.computeBoundingSphere();
  }

  _addBatch(team) {
    const { fallen } = uniform(team);
    const batch = new THREE.InstancedMesh(fallen.geometry, fallen.material, BODY_LIMIT);
    batch.count = 0;
    batch.receiveShadow = true;
    this.batches.push(batch);
    this.scene.add(batch);
    return batch;
  }

  /** Have the first batches ready before anyone falls. */
  prepare() {
    if (!this.batches.length) for (const team of ['blue', 'red']) this._addBatch(team);
  }

  // Where a body comes to lie. In a crater it slides down to the bottom.
  rest(entry) {
    const t = this.terrain, up = new THREE.Vector3(0, 1, 0), pose = new THREE.Object3D();
    if (entry.ground) {
      const at = (dx, dz) => t.getHeight(entry.x + dx, entry.z + dz);
      let inCrater = t.craters.covers(entry.x, entry.z);
      for (let i = 0; i < 40 && inCrater; i++) {
        const dx = (at(.5, 0) - at(-.5, 0)), dz = (at(0, .5) - at(0, -.5)), slope = Math.hypot(dx, dz);
        const x = entry.x - dx / slope * .25, z = entry.z - dz / slope * .25;
        if (slope < .16 || t.getHeight(x, z) >= at(0, 0) || !t.craters.covers(x, z)) break;
        entry.x = x; entry.z = z;
      }
      entry.floor = at(0, 0);
      if (inCrater) {
        // Rest on whatever the head, feet and shoulders touch.
        const w = at(-.8, 0), e = at(.8, 0), n = at(0, -.8), s = at(0, .8);
        up.set(w - e, 1.6, n - s).normalize();
        pose.position.y = Math.max(0, (w + e + n + s) / 4 - entry.floor);
      } else up.copy(t.getNormal(entry.x, entry.z));
    }
    pose.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    pose.position.set(entry.x, entry.floor + pose.position.y + .16, entry.z);
    pose.rotateY(entry.yaw);
    pose.rotateX(Math.PI / 2);
    entry.target = pose;
  }

  place({ batch, index, position, quaternion }) {
    batch.setMatrixAt(index, _matrix.compose(position, quaternion, _one));
    batch.instanceMatrix.needsUpdate = true;
  }

  // A blast that digs the ground away takes the bodies on it down with it.
  update(dt) {
    const craters = this.terrain?.craters;
    if (!craters || !this.order.length) return;
    if (this.stamp !== craters.dirtyStamp) {
      this.stamp = craters.dirtyStamp;
      for (const entry of this.order) {
        if (entry.ground && Math.abs(this.terrain.getHeight(entry.x, entry.z) - entry.floor) > .02) this.rest(entry);
      }
    }
    const moved = new Set(), k = -Math.expm1(-9 * dt);
    for (const entry of this.order) {
      const { target } = entry;
      if (!target) continue;
      entry.position.lerp(target.position, k);
      entry.quaternion.slerp(target.quaternion, k);
      if (entry.position.distanceToSquared(target.position) < 1e-4) {
        entry.position.copy(target.position);
        entry.quaternion.copy(target.quaternion);
        entry.target = null;
      }
      this.place(entry);
      moved.add(entry.batch);
    }
    for (const batch of moved) batch.computeBoundingSphere();
  }

  clear() {
    for (const batch of this.batches) {
      batch.removeFromParent();
      batch.dispose();
    }
    this.batches.length = this.order.length = 0;
  }
}
