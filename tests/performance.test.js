import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '#three';
import { GameEngine } from '../src/core/Engine.js';
import { MatchSimulation } from '../src/core/MatchSimulation.js';
import { CraterField } from '../src/world/CraterField.js';
import { InfantryBatches } from '../src/world/InfantryBatches.js';
import { batchJoints } from '../src/world/JointBatch.js';
import { batchRigidParts, mergeInstances } from '../src/world/RigidParts.js';
import { FrameGovernor } from '../src/core/FrameGovernor.js';
import { Terrain } from '../src/world/Terrain.js';
import { Undergrowth } from '../src/world/Undergrowth.js';

function match(t, mapId = 'rolling_hills') {
  const sim = new MatchSimulation();
  t.after(() => sim.dispose());
  sim.startMatch({ mapId, teamSize: 3, modeId: 'ctf' });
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
    return batches.bindings.get(s.rig.visual).filter(({ crowd }, i) => crowd.poses[i * 16 + 15]).length;
  };
  const whole = drawn();
  s.rig.head.visible = false;
  const headless = drawn();
  assert.ok(headless > 0 && headless < whole - 1);
});

// A timer that reports the given GPU time for the scale each frame was drawn at.
function timed(cost) {
  const gl = {
    QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2,
    getExtension: () => ({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 }), getParameter: () => false,
    createQuery: () => ({}), deleteQuery() {}, endQuery() {},
    beginQuery: (_, query) => { query.ms = cost(governor.scale); },
    getQueryParameter: (query, what) => what === 1 ? true : query.ms * 1e6,
  };
  const governor = new FrameGovernor(gl), seen = [];
  return frames => {
    for (let i = 0; i < frames; i++) { governor.update(144, true); governor.begin(); governor.end(); seen.push(governor.scale); }
    return seen;
  };
}

test('the picture stays sharp when a lower resolution would not be faster', () => {
  const waiting = timed(() => 9)(3000);
  assert.ok(Math.min(...waiting) < 1, 'it tries a lower resolution');
  assert.ok(waiting.filter(scale => scale === 1).length > 2500, 'and goes back when that did not help');
  const filling = timed(scale => 1 + 9 * scale ** 2)(3000);
  assert.ok(filling.at(-1) < .9, 'it stays low when the pixels are the cost');
});

test('parts of different metals and paints share one draw and keep their own finish', () => {
  const group = new THREE.Group(), box = new THREE.BoxGeometry(1, 1, 1);
  const steel = new THREE.MeshStandardMaterial({ roughness: .3, metalness: .9 });
  const cloth = new THREE.MeshStandardMaterial({ roughness: .9, metalness: 0, userData: { surface: 'cloth' } });
  group.add(new THREE.Mesh(box, steel), new THREE.Mesh(box, cloth));
  batchRigidParts(group);
  assert.equal(group.children.length, 1);
  const { surface, position } = group.children[0].geometry.attributes;
  assert.equal(surface.count, position.count);
  assert.ok(surface.getY(0) > .8 && surface.getY(position.count - 1) === 0);
  assert.notEqual(surface.array[3], surface.array.at(-1));
});

test('distant scenery faces the player', () => {
  const terrain = new Terrain(new THREE.Scene(), 'alpine_peaks');
  const { normal } = terrain.group.getObjectByName('backdrop').geometry.attributes;
  let up = 0;
  for (let i = 0; i < normal.count; i++) up += normal.getY(i) > 0;
  assert.ok(up / normal.count > .99);
});

test('a jointed vehicle is drawn in one piece that follows its turret and hides lost parts', () => {
  const root = new THREE.Group(), turret = new THREE.Group(), box = new THREE.BoxGeometry(1, 1, 1);
  const paint = new THREE.MeshStandardMaterial();
  const hull = new THREE.Mesh(box, paint), gun = new THREE.Mesh(box, paint);
  root.position.set(40, 2, -9);
  turret.position.y = 1;
  gun.position.z = 2;
  turret.add(gun);
  root.add(hull, turret);
  batchJoints(root);
  const skin = root.children.find(child => child.isSkinnedMesh), corner = hull.geometry.attributes.position.count;
  const shown = new THREE.Vector3(), real = new THREE.Vector3();
  turret.rotation.y = 1.2;
  root.position.x = 55;
  root.updateMatrixWorld(true);
  skin.skeleton.update();
  shown.fromBufferAttribute(skin.geometry.attributes.position, corner)
    .applyMatrix4(new THREE.Matrix4().fromArray(skin.skeleton.boneMatrices, 16)).applyMatrix4(skin.matrixWorld);
  real.fromBufferAttribute(box.attributes.position, 0).applyMatrix4(gun.matrixWorld);
  assert.ok(shown.distanceTo(real) < 1e-4);
  gun.visible = false;
  skin.skeleton.update();
  assert.equal(skin.skeleton.boneMatrices[16], 0);
  assert.ok(!hull.layers.isEnabled(0) || hull.layers.mask === 0);
});

test('pitched roofs carry a soldier on the slope and lose their footing when destroyed', () => {
  const terrain = new Terrain(new THREE.Scene(), 'maple_hollow', { headless: true });
  const site = terrain.structureSites.find(s => s.pitch), run = site.w / 2 + .43, ridge = site.y + 4.05 + site.pitch.rise;
  assert.ok(Math.abs(terrain.getStandingHeight(site.x, site.z, ridge) - ridge) < .01);
  // Walk from the eaves to the ridge, one short step at a time.
  let feet = site.y + 4.05;
  for (let x = run - .1; x > 0; x -= .1) {
    feet = terrain.getStandingHeight(site.x + x, site.z, feet);
    const at = new THREE.Vector3(site.x + x, feet, site.z);
    terrain.resolveObstacleCollision(at, .45, feet, 1.86, feet, true);
    assert.ok(Math.abs(at.x - site.x - x) < .01, 'the slope pushes nobody off');
  }
  assert.ok(feet > ridge - .2);
  assert.ok(terrain.getStandingHeight(site.x, site.z, site.y + .2) < site.y + .2, 'the room below keeps its own floor');
  terrain.damageObstacle(site.roof, site.roof.hp);
  assert.ok(site.roof.dependents.every(part => !part.alive));
  assert.ok(terrain.getStandingHeight(site.x, site.z, ridge) < site.y + .2);
});

test('undergrowth keeps clear of water, buildings and roads, and only draws what is near', () => {
  for (const id of ['rolling_hills', 'alpine_peaks', 'petra']) {
    const terrain = new Terrain(new THREE.Scene(), id), growth = new Undergrowth(terrain), water = terrain.getWaterLevel();
    const camera = new THREE.PerspectiveCamera(70);
    const plants = Object.entries(growth.kinds).flatMap(([name, { items }]) => items.map(item => ({ name, ...item })));
    assert.ok(plants.length > 3000, `${id} grows ${plants.length} plants`);
    for (const { name, x, y, z } of plants) {
      assert.ok(!terrain._structureAt(x, z, .7), `${name} inside a building on ${id}`);
      assert.ok(terrain._travelWear(x, z) <= .62, `${name} on a road on ${id}`);
      if (water !== null && name !== 'reeds') assert.ok(y > water, `${name} under water on ${id}`);
    }
    camera.position.set(0, terrain.getHeight(0, 0) + 2, 0);
    growth.update(camera);
    const drawn = Object.values(growth.kinds).reduce((sum, { mesh }) => sum + mesh.count, 0);
    assert.ok(drawn > 0 && drawn < plants.length / 3, `${drawn} of ${plants.length} drawn on ${id}`);
    growth.setDensity(0);
    growth.update(camera);
    assert.ok(Object.values(growth.kinds).every(({ mesh }) => mesh.count === 0), 'foliage off hides it');
  }
});

test('routes stay correct when only the ground around a change is checked again', () => {
  const terrain = new Terrain(new THREE.Scene(), 'petra'), { navigation } = terrain;
  const from = terrain.blueBase, to = terrain.redBase;
  const route = () => navigation.findPath(from, to, true).map(p => p.toArray());
  const before = route(), middle = before[before.length >> 1];
  // Wreck the way in one place and dig it up in another.
  const wall = { x: middle[0], z: middle[2], radius: 5, height: 6, baseY: middle[1] - 1, kind: 'rock', alive: true, hp: 9, maxHp: 9 };
  terrain.obstacles.push(wall);
  terrain._indexObstacle(wall);
  terrain._forgetRoutes(wall);
  const around = route();
  navigation.clearCache();
  assert.deepEqual(around, route());
  assert.notDeepEqual(around, before);
  terrain.damageObstacle(wall, 99);
  const [x, y, z] = before[2];
  terrain.craters.dig(new THREE.Vector3(x, y, z), 12);
  const dug = route();
  navigation.clearCache();
  assert.deepEqual(dug, route());
});

test('bots take turns when many need a route at once', t => {
  const sim = match(t), { navigation } = sim.terrain, search = navigation.findPath.bind(navigation);
  let searches = 0;
  navigation.findPath = (...args) => { searches++; const path = search(...args); navigation.allowance = -1; return path; };
  for (let i = 0; i < 60; i++) { searches = 0; sim.step(1 / 60); assert.ok(searches <= 1, `${searches} searches in one step`); }
  assert.equal(navigation.allowance, Infinity);
});

const shellRun = (t, id, shape, pick, aim) => {
  const sim = match(t, id), { terrain } = sim, roof = pick(terrain), shots = [];
  for (const s of sim.soldiers) s.position.set(0, 400, 0);
  const detonate = sim.projectiles._detonate.bind(sim.projectiles);
  sim.projectiles._detonate = (e, engine) => { shots.push({ pos: e.pos.clone(), pierced: Boolean(e.pierced) }); detonate(e, engine); };
  const { origin, velocity } = aim(roof);
  sim.projectiles.spawnExplosive({ origin, velocity, owner: null, weaponName: 'Test', shape, radius: shape === 'shell' ? .17 : .34,
    damage: 135, vehicleDamage: 350, antiArmor: shape === 'shell', blastRadius: 10, gravity: 9.81, fuse: 9, explodeOnImpact: true });
  for (let i = 0; i < 120 && !shots.length; i++) sim.projectiles.update(1 / 60, sim);
  assert.equal(shots.length, 1);
  return { roof, sim, ...shots[0] };
};
const drop = roof => ({ origin: new THREE.Vector3(roof.x + 1.2, roof.baseY + 40, roof.z + 1.2), velocity: new THREE.Vector3(0, -150, 0) });
const thinSite = terrain => terrain.structureSites.find(s => s.pitch && s.roof.thin).roof;

test('shells break through thin roofs and burst inside, and burst on top of thick ones', t => {
  const thin = shellRun(t, 'maple_hollow', 'howitzer', thinSite, drop);
  assert.ok(thin.pierced && thin.pos.y < thin.roof.baseY, `burst at ${thin.pos.y}, roof at ${thin.roof.baseY}`);
  assert.ok(thin.roof.hp < thin.roof.maxHp - 350);
  const hangar = shellRun(t, 'maple_hollow', 'howitzer', terrain => terrain.airfields.blue.hangarRoof, drop);
  assert.ok(hangar.pierced && hangar.pos.y < hangar.roof.baseY - 3);
  // A flat shot from a tank covers 25 m a step, yet must not come out of the other side.
  const flat = shellRun(t, 'maple_hollow', 'shell', thinSite, roof => ({
    origin: new THREE.Vector3(roof.x + 30, roof.baseY + 1.2, roof.z + 1.2), velocity: new THREE.Vector3(-1500, 0, 0) }));
  assert.ok(flat.pierced && Math.abs(flat.pos.x - flat.roof.x) < flat.roof.halfWidth, `burst ${flat.pos.x - flat.roof.x} m from the middle`);
  const thick = shellRun(t, 'maple_hollow', 'howitzer', terrain => terrain.structureSites.find(s => s.plan === 'armory').roof, drop);
  assert.ok(!thick.pierced && thick.pos.y > thick.roof.baseY);
});

test('hits anywhere on a raised roof wear down the roof itself, once per blast', () => {
  const terrain = new Terrain(new THREE.Scene(), 'maple_hollow', { headless: true });
  for (const roof of [thinSite(terrain), terrain.airfields.blue.hangarRoof]) {
    const top = roof.dependents.at(-1), ridge = new THREE.Vector3(roof.x, top.baseY + top.height, roof.z);
    terrain.damageObstacle(top, 100);
    assert.equal(roof.hp, roof.maxHp - 100);
    terrain.damageObstaclesInRadius(ridge, 5, 100, null);
    const lost = roof.maxHp - 100 - roof.hp;
    assert.ok(lost > 90 && lost <= 135, `one blast took ${lost}`);
    terrain.damageObstacle(top, roof.hp);
    assert.ok(!roof.alive && roof.dependents.every(part => !part.alive));
  }
});
