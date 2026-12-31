import * as THREE from '#three';
import { MAX_TEAM_SIZE } from '../core/MatchOptions.js';

// Batch the same joint across soldiers of each team. The animation and
// hit-testing rigs stay independent, including attachments and weapons.
const CAPACITY = MAX_TEAM_SIZE;

function updateVisibleBranch(force) {
  if (this.visible) THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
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
    if (s.isPlayer || s.modelDef.id !== 'soldier') return;
    const rig = s.rig;
    if (!this.bindings.has(rig.visual)) {
      rig.root.updateMatrixWorld = updateVisibleBranch;
      this.bind(s, rig.visual, 'near');
      if (s.hpBarGroup) this.bind(s, s.hpBarGroup, 'bars');
    }
    if (s.weaponMesh && !this.bindings.has(s.weaponMesh)) this.bind(s, s.weaponMesh, 'weapon/' + s.weaponMesh.name + '/');
    if (rig.distant && !this.bindings.has(rig.distant.model)) this.bind(s, rig.distant.model, 'far');
  }

  bind(s, branch, label) {
    const rig = s.rig;
    const weapon = label.startsWith('weapon');
    const parts = [];
    const visit = node => {
      if (node === rig.weaponMount || node === rig.flagMount || node === rig.parachuteGroup ||
          node === rig.reloadMag || (node === s.hpBarGroup && label !== 'bars')) return;
      if (node.isMesh && !node.material.transparent) {
        const key = (weapon ? '' : s.team) + label + parts.length;
        let batch = this.groups.get(key);
        if (!batch) {
          const mesh = weapon
            // Each soldier disposes its own weapon, so the batch keeps a copy.
            ? new THREE.InstancedMesh(node.geometry.clone(), node.material.clone(), CAPACITY * 2)
            : new THREE.InstancedMesh(node.geometry, node.material, CAPACITY);
          mesh.userData.owned = weapon;
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          mesh.castShadow = node.castShadow;
          mesh.receiveShadow = node.receiveShadow;
          mesh.frustumCulled = false;
          mesh.count = 0;
          batch = { mesh, material: mesh.material, bars: label === 'bars' };
          this.groups.set(key, batch);
          this.scene.add(mesh);
        }
        // Leave children and world transforms available for pose queries.
        node.layers.disable(0);
        parts.push({ node, mesh: batch.mesh });
      }
      for (const child of node.children) visit(child);
    };
    visit(branch);
    if (label !== 'bars' && !weapon) branch.updateMatrixWorld = updateVisibleBranch;
    this.bindings.set(branch, parts);
    return parts;
  }

  append(branch) {
    const parts = this.bindings.get(branch);
    if (!parts) return;
    for (const { node, mesh } of parts) {
      if (node.visible && mesh.count < mesh.instanceMatrix.count) mesh.setMatrixAt(mesh.count++, node.matrixWorld);
    }
  }

  // Scene.onBeforeRender runs after Three updates the world matrices.
  update(soldiers, camera, shadows, thermal) {
    this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const { mesh } of this.groups.values()) mesh.count = 0;
    for (const s of soldiers) {
      const rig = s.rig;
      if (s.isPlayer || !rig?.root.visible || s.modelDef.id !== 'soldier') continue;
      this.bounds.center.copy(rig.root.position);
      this.bounds.center.y += 1;
      const seen = this.frustum.intersectsSphere(this.bounds);
      const castsNearby = shadows === true || (shadows && this.bounds.center.distanceToSquared(shadows) < 245 ** 2);
      if (seen || castsNearby) {
        this.append(rig.visual.visible ? rig.visual : rig.distant?.model);
        if (rig.visual.visible && s.weaponMesh?.visible) this.append(s.weaponMesh);
      }
      if (seen && s.hpBarGroup?.visible) this.append(s.hpBarGroup);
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
