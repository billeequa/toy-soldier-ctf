import * as THREE from '#three';
import { MAX_TEAM_SIZE } from '../core/MatchOptions.js';

// Batch the same joint across soldiers of each team. The animation and
// hit-testing rigs stay independent, including attachments and weapons.
const CAPACITY = MAX_TEAM_SIZE;

function updateVisibleBranch(force) {
  if (this.visible && !this.userData.unseen) THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
}

export class InfantryBatches {
  constructor(scene) {
    this.scene = scene;
    this.groups = new Map();
    this.bindings = new WeakMap();
    this.frustum = new THREE.Frustum();
    this.clip = new THREE.Matrix4();
    this.bounds = new THREE.Sphere(new THREE.Vector3(), 2.4);
  }

  prepare(s) {
    if (s.modelDef.id !== 'soldier') return;
    const rig = s.rig;
    if (!this.bindings.has(rig.visual)) {
      rig.root.updateMatrixWorld = updateVisibleBranch;
      this.bind(s, rig.visual, 'near');
      if (s.hpBarGroup) this.bind(s, s.hpBarGroup, 'bars');
    }
    // Dynamic insignia have different part counts and materials for each rank.
    if (rig.packBadge && !this.bindings.has(rig.packBadge)) this.bind(s, rig.packBadge, 'pack/' + s.rank + '/');
    if (s.rankBadge && !this.bindings.has(s.rankBadge)) this.bind(s, s.rankBadge, 'badge/' + s.rank + '/');
    if (s.weaponMesh && !this.bindings.has(s.weaponMesh)) this.bind(s, s.weaponMesh, 'weapon/' + s.weaponMesh.name + '/');
    if (rig.distant && !this.bindings.has(rig.distant.model)) this.bind(s, rig.distant.model, 'far');
  }

  bind(s, branch, label) {
    const rig = s.rig;
    const weapon = label.startsWith('weapon');
    const owned = weapon || label.startsWith('pack/') || label.startsWith('badge/');
    const parts = [];
    const visit = (node, head) => {
      // A head pressed against the camera is hidden along with its helmet.
      if (node === rig.head) head = node;
      if (node !== branch && (node === rig.packBadge || node === s.rankBadge)) return;
      if (node === rig.weaponMount || node === rig.flagMount || node === rig.parachuteGroup ||
          node === rig.reloadMag || (node === s.hpBarGroup && label !== 'bars')) return;
      if (node.isMesh && !node.material.transparent) {
        const key = (weapon ? '' : s.team) + label + parts.length;
        let batch = this.groups.get(key);
        if (!batch) {
          const mesh = owned
            // Weapons and rank badges can be replaced, so the batch keeps a copy.
            ? new THREE.InstancedMesh(node.geometry.clone(), node.material.clone(), CAPACITY * 2)
            : new THREE.InstancedMesh(node.geometry, node.material, CAPACITY);
          mesh.userData.owned = owned;
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          mesh.castShadow = node.castShadow;
          mesh.receiveShadow = node.receiveShadow;
          mesh.frustumCulled = false;
          mesh.count = 0;
          batch = { mesh, material: mesh.material, bars: label === 'bars' || label.startsWith('badge/') };
          this.groups.set(key, batch);
          this.scene.add(mesh);
        }
        // Leave children and world transforms available for pose queries.
        node.layers.disable(0);
        parts.push({ node, mesh: batch.mesh, head });
      }
      for (const child of node.children) visit(child, head);
    };
    visit(branch, null);
    if (label !== 'bars' && !weapon) branch.updateMatrixWorld = updateVisibleBranch;
    this.bindings.set(branch, parts);
    return parts;
  }

  append(branch) {
    const parts = this.bindings.get(branch);
    if (!parts) return;
    for (const { node, mesh, head } of parts) {
      if (node.visible && head?.visible !== false && mesh.count < mesh.instanceMatrix.count) mesh.setMatrixAt(mesh.count++, node.matrixWorld);
    }
  }

  /**
   * Skip the joints of everyone who is out of view and casts no shadow into
   * it. Nothing draws them, and aim and muzzle queries refresh the chain they
   * need. Run this before Three walks the scene, with the camera in place.
   */
  cull(soldiers, camera, shadows) {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const s of soldiers) {
      if (!s.rig) continue;
      // Canopies and flags reach well past the body.
      s.rig.root.userData.unseen = !s.parachuting && !s.carryingFlag && !this._matters(s.rig, shadows);
    }
  }

  _matters(rig, shadows) {
    this.bounds.center.copy(rig.root.position);
    this.bounds.center.y += 1;
    this.seen = this.frustum.intersectsSphere(this.bounds);
    return this.seen || shadows === true ||
      Boolean(shadows && this.bounds.center.distanceToSquared(shadows) < 245 ** 2);
  }

  // Scene.onBeforeRender runs after Three updates the world matrices.
  update(soldiers, camera, shadows, thermal) {
    this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const { mesh } of this.groups.values()) mesh.count = 0;
    for (const s of soldiers) {
      const rig = s.rig;
      if (!rig?.root.visible || s.modelDef.id !== 'soldier') continue;
      if (this._matters(rig, shadows)) {
        this.append(rig.visual.visible ? rig.visual : rig.distant?.model);
        if (rig.visual.visible && rig.packBadge) this.append(rig.packBadge);
        if (rig.visual.visible && s.weaponMesh?.visible) this.append(s.weaponMesh);
      }
      if (this.seen && s.hpBarGroup?.visible) {
        this.append(s.hpBarGroup);
        if (s.rankBadge?.visible) this.append(s.rankBadge);
      }
    }
    for (const { mesh, material, bars } of this.groups.values()) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.material = thermal && !bars ? thermal : material;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  clear() {
    for (const { mesh } of this.groups.values()) {
      mesh.removeFromParent();
      mesh.dispose();
      if (mesh.userData.owned) { mesh.geometry.dispose(); mesh.material.dispose(); }
    }
    this.groups.clear();
    this.bindings = new WeakMap();
  }
}
