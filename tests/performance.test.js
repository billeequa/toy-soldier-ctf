import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '#three';
import { GameEngine } from '../src/core/Engine.js';
import { MatchSimulation } from '../src/core/MatchSimulation.js';
import { CraterField } from '../src/world/CraterField.js';
import { InfantryBatches } from '../src/world/InfantryBatches.js';
import { mergeInstances } from '../src/world/RigidParts.js';
import { Terrain } from '../src/world/Terrain.js';

function match(t) {
  const sim = new MatchSimulation();
  t.after(() => sim.dispose());
  sim.startMatch({ mapId: 'rolling_hills', teamSize: 3, modeId: 'ctf' });
  return sim;
}

function instances(matrices, material, geometry = new THREE.BoxGeometry(1, 1, 1)) {
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  return mesh;
}
const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);

test('bots decide about thirty times a second and keep moving on the frames between', t => {
  const sim = match(t), bot = sim.bots.find(b => !b.soldier.vehicle), s = bot.soldier;
  const field = sim.terrain.airfields.blue;
  s.spawnAt(new THREE.Vector3(field.x, sim.terrain.getHeight(field.x, field.z), field.z));
  let decisions = 0, steps = 0;
  bot._think = (dt, engine) => { decisions++; bot._move(dt, { forward: 1, jump: true }, engine); };
  const update = s.update.bind(s);
  s.update = (...args) => { steps++; assert.ok(args[0] < .01); update(...args); };
  for (let i = 0; i < 144; i++) bot.update(1 / 144, sim);
  assert.equal(steps, 144);
  assert.ok(decisions >= 24 && decisions <= 32, `${decisions} decisions`);
  assert.equal(bot.lastInput.jump, false);

  // At the server's own 30 Hz every step still gets a decision.
  decisions = 0;
  s.update = () => {};
  for (let i = 0; i < 30; i++) bot.update(1 / 30, sim);
  assert.equal(decisions, 30);

  // An order never outlives the soldier it was given to.
  s.spawnGeneration++;
  assert.equal(bot._coast(1 / 144, sim), false);
});

test('a 144 cap shows every refresh of a 144 Hz screen and still holds on faster ones', () => {
  const rate = (hz, jitter) => {
    const engine = { _tickGap: 1000 / 60, _shouldRender: GameEngine.prototype._shouldRender };
    let shown = 0;
    for (let i = 0; i < hz * 6; i++) {
      const drawn = engine._shouldRender(i * 1000 / hz + (i % 2 ? jitter : -jitter), 144);
      if (drawn && i >= hz * 2) shown++;
    }
    return shown / 4;
  };
  assert.ok(Math.abs(rate(144, .4) - 144) < .5);
  assert.ok(Math.abs(rate(240, .1) - 144) < 2);
  assert.ok(Math.abs(rate(60, .4) - 60) < .5);
});

test('the frame-rate governor still scales the picture without post-processing', () => {
  const engine = { settings: { renderScale: 1, postProcessing: false }, governor: { scale: .7 }, _nativePixelRatio: 1,
    _canPostProcess: true, _isFlirView: () => false, _usesPost: GameEngine.prototype._usesPost };
  const ratio = () => GameEngine.prototype._viewPixelRatio.call(engine, false);
  assert.ok(Math.abs(ratio() - .7) < 1e-9);
  engine.settings.postProcessing = true;
  assert.equal(ratio(), 1);
});

test('merged scenery keeps its place in the world and its damage links', () => {
  const root = new THREE.Group(), material = new THREE.MeshBasicMaterial();
  const a = new THREE.Group(), b = new THREE.Group();
  a.position.set(10, 0, 0);
  b.position.set(0, 0, -20);
  const first = instances([at(1, 0, 0), at(2, 0, 0)], material), second = instances([at(0, 3, 0)], material);
  const other = instances([at(0, 0, 0)], new THREE.MeshBasicMaterial());
  a.add(first);
  b.add(second, other);
  root.add(a, b);
  const moved = mergeInstances(root);
  assert.equal(moved.has(other), false);
  const { mesh, offset } = moved.get(second), matrix = new THREE.Matrix4();
  assert.equal(mesh, moved.get(first).mesh);
  assert.equal(mesh.count, 3);
  mesh.getMatrixAt(offset, matrix);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(matrix).toArray(), [0, 3, -20]);
  assert.equal(first.parent, null);
});

test('hangar walls are drawn once, at the hangar', () => {
  const group = new THREE.Group(), material = new THREE.MeshBasicMaterial();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(3, 7, 1), material);
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  crate.position.set(5, 0, 5);
  const hangar = { mesh: wall, structureInstance: { mesh: instances([at(0, 0, 0)], material), index: 0 } };
  const prop = { mesh: crate };
  Terrain.prototype._batchTrees.call({ group, obstacles: [hangar, prop] });
  assert.equal(hangar.treeParts, undefined);
  assert.equal(prop.treeParts.length, 1);
  assert.equal(group.children.reduce((n, mesh) => n + mesh.count, 0), 1);
});

test('water follows the ground of a crater dug beside it', () => {
  const segments = 8, side = segments + 1, ground = new THREE.PlaneGeometry(32, 32, segments, segments);
  ground.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(side * side * 3), 3));
  const terrain = { halfSize: 16, mapDef: {}, group: new THREE.Group(), _vertexHeight: () => .3, getHeight: () => .3,
    getWaterLevel: () => 0, getSurfaceAt: () => 'dirt', groundMesh: new THREE.Mesh(ground, new THREE.MeshBasicMaterial()) };
  const field = new CraterField(terrain, segments);
  field.createMesh();
  const water = { renderOrder: 1, material: { uniforms: { craters: {} }, craterMaterial: new THREE.MeshBasicMaterial() } };
  field.flood(water);
  const mask = water.material.uniforms.craters.value.image.data;
  assert.ok(mask.every(n => n === 0));
  field.dig(new THREE.Vector3(2, .3, 2), 20);
  // The lake leaves out exactly the reshaped cells, and the flooded mesh shares their triangles.
  assert.ok(mask.some(n => n === 255));
  mask.forEach((n, key) => assert.equal(n > 0, field.slots[key] > 0));
  const flooded = terrain.group.children.find(mesh => mesh.name === 'crater water');
  assert.equal(flooded.geometry, field.geo);
  assert.ok(Math.min(...field.heights) < 0);
});

test('soldiers out of view are skipped unless they cast a shadow or reach past their body', t => {
  const sim = match(t), batches = new InfantryBatches(sim.scene), s = sim.bots[0].soldier;
  const camera = new THREE.PerspectiveCamera(70, 1.6, .1, 500);
  const unseen = shadows => { batches.cull([s], camera, shadows); return s.rig.root.userData.unseen; };
  s.parachuting = false;
  s.rig.root.position.set(0, 0, 40); // behind a camera that looks down -Z
  assert.equal(unseen(null), true);
  assert.equal(unseen(new THREE.Vector3()), false);
  s.parachuting = true;
  assert.equal(unseen(null), false);
  s.parachuting = false;
  s.rig.root.position.z = -40;
  assert.equal(unseen(null), false);
});

test('the player is batched, and a hidden head takes its helmet with it', t => {
  const sim = match(t), batches = new InfantryBatches(sim.scene);
  const s = sim.player ?? sim.bots[0].soldier;
  s.rig.root.visible = s.rig.visual.visible = true;
  batches.prepare(s);
  sim.scene.updateMatrixWorld();
  const drawn = () => {
    batches.update([s], sim.camera, true);
    return batches.bindings.get(s.rig.visual).reduce((n, { mesh }) => n + mesh.count, 0);
  };
  const whole = drawn();
  s.rig.head.visible = false;
  const headless = drawn();
  assert.ok(headless > 0 && headless < whole - 1);
});
