import * as THREE from '#three';
import { MAX_TEAM_SIZE } from '../core/MatchOptions.js';
import { combine } from './RigidParts.js';
import { surfaceQuality } from './SurfaceFinish.js';

// Draw the soldiers of each team together. The animation and
// hit-testing rigs stay independent, including attachments and weapons.
const CAPACITY = MAX_TEAM_SIZE;

function updateVisibleBranch(force) {
  if (this.visible && !this.userData.unseen) THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
}

const POSED = `
  attribute float crowdPart;
  uniform highp sampler2D crowdPoses;
  mat4 crowdAt;
  mat4 readCrowd() {
    ivec2 at = ivec2(int(crowdPart + .5) * 4, int(instanceMatrix[0][0] + .5));
    return mat4(texelFetch(crowdPoses, at, 0), texelFetch(crowdPoses, at + ivec2(1, 0), 0),
      texelFetch(crowdPoses, at + ivec2(2, 0), 0), texelFetch(crowdPoses, at + ivec2(3, 0), 0));
  }
  #define instanceMatrix crowdAt
`;

// Solid parts bake their finish into the vertices and flat ones their color.
// Textured and glowing parts keep a material of their own.
function sharedLook(m) {
  if (m.isMeshStandardMaterial && !m.map && !m.bumpMap && !m.normalMap && !m.emissive.getHex() && m.side === THREE.FrontSide) return 'solid';
  if (m.isMeshBasicMaterial && !m.map) return `flat ${m.side} ${m.toneMapped} ${m.fog} ${m.depthTest} ${m.depthWrite}`;
  return m;
}

// Join shapes as they are, with every attribute they have in common.
function join(geometries) {
  const joined = new THREE.BufferGeometry(), index = [];
  for (const [name, { itemSize }] of Object.entries(geometries[0].attributes)) {
    if (!geometries.every(g => g.attributes[name]?.itemSize === itemSize)) continue;
    const values = [];
    for (const g of geometries) {
      const from = g.attributes[name];
      for (let i = 0; i < from.count; i++) for (let k = 0; k < itemSize; k++) values.push(from.getComponent(i, k));
    }
    joined.setAttribute(name, new THREE.Float32BufferAttribute(values, itemSize));
  }
  let start = 0;
  for (const g of geometries) {
    const { count } = g.attributes.position;
    for (let i = 0; i < (g.index?.count ?? count); i++) index.push(start + (g.index ? g.index.getX(i) : i));
    start += count;
  }
  joined.setIndex(index);
  return joined;
}

/**
 * Many copies of one jointed figure, one draw per material. A row of the pose
 * texture holds the joint matrices of one figure, and each vertex knows its
 * joint. Every instance only carries the number of its row.
 */
class Crowd {
  constructor(nodes, capacity) {
    this.capacity = capacity;
    this.parts = nodes.length;
    this.count = 0;
    this.poses = new Float32Array(capacity * nodes.length * 16);
    this.texture = new THREE.DataTexture(this.poses, nodes.length * 4, capacity, THREE.RGBAFormat, THREE.FloatType);
    this.depth = this._posed(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
    this.meshes = [];
    this.meshOf = [];
    const looks = new Map();
    nodes.forEach((node, i) => {
      const look = sharedLook(node.material);
      if (!looks.has(look)) looks.set(look, []);
      looks.get(look).push(i);
    });
    for (const [look, members] of looks) {
      const parts = members.map(i => nodes[i]), source = parts[0].material;
      let material, geometry;
      if (look === source) {
        material = source.clone();
        geometry = join(parts.map(part => part.geometry));
      } else {
        material = look === 'solid'
          ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, metalness: .3, userData: { bakedSurface: true } })
          : Object.assign(source.clone(), { vertexColors: true });
        if (look !== 'solid') material.color.set(0xffffff);
        geometry = combine(parts.map(part => {
          part.geometry.userData.tinted = part.material.vertexColors;
          return new THREE.Mesh(part.geometry, part.material);
        }), material).geometry;
      }
      const joint = [];
      members.forEach((i, k) => { for (let n = parts[k].geometry.attributes.position.count; n > 0; n--) joint.push(i); });
      geometry.setAttribute('crowdPart', new THREE.Float32BufferAttribute(joint, 1));
      const mesh = new THREE.InstancedMesh(geometry, this._posed(material), capacity);
      mesh.instanceMatrix.array.fill(0);
      for (let i = 0; i < capacity; i++) mesh.instanceMatrix.array[i * 16] = i;
      mesh.customDepthMaterial = this.depth;
      mesh.castShadow = parts.some(part => part.castShadow);
      mesh.receiveShadow = parts.some(part => part.receiveShadow);
      mesh.frustumCulled = mesh.visible = false;
      mesh.count = 0;
      mesh.userData.material = material;
      this.meshes.push(mesh);
      for (const i of members) this.meshOf[i] = mesh;
    }
  }

  _posed(material) {
    const { onBeforeCompile } = material, key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      onBeforeCompile.call(material, shader, renderer);
      shader.uniforms.crowdPoses = { value: this.texture };
      shader.vertexShader = POSED + shader.vertexShader.replace('void main() {', 'void main() {\n crowdAt = readCrowd();');
    };
    material.customProgramCacheKey = () => `crowd ${surfaceQuality.level} ${material.userData.bakedSurface ?? ''} ${key}`;
    return material;
  }

  show(thermal) {
    for (const mesh of this.meshes) {
      mesh.visible = this.count > 0;
      mesh.count = this.count;
      mesh.material = thermal && !this.bars ? this.thermal ??= this._posed(thermal.clone()) : mesh.userData.material;
    }
    if (this.count) this.texture.needsUpdate = true;
  }

  dispose() {
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.userData.material.dispose();
    }
    this.texture.dispose();
    this.depth.dispose();
    this.thermal?.dispose();
  }
}

export class InfantryBatches {
  constructor(scene) {
    this.scene = scene;
    this.groups = new Map();
    this.crowds = new Map();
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
    const roomy = weapon || label.startsWith('pack/') || label.startsWith('badge/');
    const nodes = [];
    const visit = (node, head) => {
      // A head pressed against the camera is hidden along with its helmet.
      if (node === rig.head) head = node;
      if (node !== branch && (node === rig.packBadge || node === s.rankBadge)) return;
      if (node === rig.weaponMount || node === rig.flagMount || node === rig.parachuteGroup ||
          node === rig.reloadMag || (node === s.hpBarGroup && label !== 'bars')) return;
      if (node.isMesh && !node.material.transparent) nodes.push({ node, head });
      for (const child of node.children) visit(child, head);
    };
    visit(branch, null);
    const name = (weapon ? '' : s.team) + label;
    let crowd = this.crowds.get(name);
    if (!crowd && nodes.length) {
      crowd = new Crowd(nodes.map(({ node }) => node), roomy ? CAPACITY * 2 : CAPACITY);
      crowd.bars = label === 'bars' || label.startsWith('badge/');
      this.crowds.set(name, crowd);
      crowd.meshes.forEach((mesh, i) => { this.groups.set(`${name}#${i}`, { mesh }); this.scene.add(mesh); });
    }
    // Leave children and world transforms available for pose queries.
    for (const { node } of nodes) node.layers.disable(0);
    if (label !== 'bars' && !weapon) branch.updateMatrixWorld = updateVisibleBranch;
    const parts = nodes.map(({ node, head }, i) => ({ node, head, crowd, mesh: crowd.meshOf[i] }));
    this.bindings.set(branch, parts);
    return parts;
  }

  append(branch) {
    const parts = this.bindings.get(branch);
    if (!parts?.length || parts[0].crowd.count === parts[0].crowd.capacity) return;
    const { crowd } = parts[0], row = crowd.count++ * crowd.parts * 16;
    for (let i = 0; i < parts.length; i++) {
      const { node, head } = parts[i];
      if (node.visible && head?.visible !== false) crowd.poses.set(node.matrixWorld.elements, row + i * 16);
      else crowd.poses.fill(0, row + i * 16, row + i * 16 + 16);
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
    for (const crowd of this.crowds.values()) crowd.count = 0;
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
    for (const crowd of this.crowds.values()) crowd.show(thermal);
  }

  clear() {
    for (const crowd of this.crowds.values()) crowd.dispose();
    this.crowds.clear();
    this.groups.clear();
    this.bindings = new WeakMap();
  }
}
