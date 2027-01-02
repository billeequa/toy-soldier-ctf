import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '#three';
import { MatchSimulation } from '../src/core/MatchSimulation.js';
import { buildWorld } from '../src/network/Snapshot.js';
import { listMaps } from '../src/registries/maps.js';
import { InfantryBatches } from '../src/world/InfantryBatches.js';

const dt = 1 / 30;
function match(t) {
  const sim = new MatchSimulation();
  t.after(() => sim.dispose());
  sim.startMatch({ mapId: 'flanders_field', teamSize: 5, modeId: 'tdm' });
  return sim;
}

test('trench assault is opt-in and both teams can breach and sweep enemy lines', t => {
  const sim = match(t);
  const tactics = sim.terrain.mapDef.npcPackage;
  for (const map of listMaps()) {
    if (!map.trenchProfile) assert.notEqual(map.npcPackage?.updateInfantry, tactics.updateInfantry);
  }
  const raiders = sim.bots.filter(b => [2, 7].includes(b.soldier.id));
  for (const bot of raiders) bot._pickEnemy = () => {};
  for (let frame = 0; frame < 1900; frame++) {
    sim.elapsed += dt;
    for (const bot of raiders) bot.update(dt, sim);
  }
  for (const bot of raiders) {
    assert.ok(bot.mapState.raid.route.length <= 4);
    assert.ok(bot.soldier.position.z * (bot.soldier.team === 'blue' ? 1 : -1) > 32);
  }
});

test('a raider throws a frag, waits out its fuse and charges a surviving defender with the rifle bayonet', t => {
  const sim = match(t);
  const bot = sim.bots.find(b => b.soldier.id === 2);
  const s = bot.soldier, enemy = sim.soldiers.find(u => u.team === 'red');
  const at = z => new THREE.Vector3(-32, sim.terrain.getStandingHeight(-32, z), z);
  s.spawnAt(at(28));
  enemy.spawnAt(at(46));
  bot.targetEnemy = enemy;
  s.yaw = 0;
  // Keep this test focused on grenades and melee, independent of random rifle accuracy.
  s.fireCooldown = 30;
  const step = () => {
    sim.elapsed += dt;
    bot.update(dt, sim);
    sim.projectiles.update(dt, sim);
  };
  step();
  assert.equal(s.grenades, 1);
  for (let i = 0; i < 89; i++) step();
  assert.ok(s.position.z < 30 && enemy.hp < 100 && enemy.alive);
  for (let i = 0; i < 120 && enemy.alive; i++) step();
  assert.equal(s.bayonetKills, 1);
});

test('allies occupying a trench prevent a frag throw', t => {
  const sim = match(t);
  const bot = sim.bots.find(b => b.soldier.id === 2);
  const enemy = sim.soldiers.find(u => u.team === 'red');
  const at = z => new THREE.Vector3(-32, sim.terrain.getStandingHeight(-32, z), z);
  bot.soldier.spawnAt(at(28));
  enemy.spawnAt(at(46));
  sim.player.spawnAt(at(45));
  bot.targetEnemy = enemy;
  bot.update(dt, sim);
  assert.equal(bot.soldier.grenades, 2);
});

test('pack badges follow player and bot ranks, including changes after batching', t => {
  const sim = match(t);
  sim.replicaId = () => 1;
  const batches = new InfantryBatches(sim.scene);
  t.after(() => batches.clear());
  const s = sim.bots[0].soldier;
  assert.equal(sim.player.rank, 'major');
  assert.equal(sim.player.rig.packBadge.children[0].material.color.getHex(), 0xfbbf24);
  for (const [rank, count] of [['private',2], ['corporal',4], ['captain',2], ['major',2]]) {
    const old = s.rig.packBadge;
    s.setRank(rank);
    batches.prepare(s);
    assert.equal(old.parent, null);
    assert.equal(s.rig.packBadge.parent, s.rig.upperBody);
    const parts = batches.bindings.get(s.rig.packBadge);
    assert.equal(parts.length, count);
    parts.forEach(({mesh},i) => {
      const { color, position } = mesh.geometry.attributes, bar = s.rankBadge.children[i];
      assert.equal(new THREE.Color().fromBufferAttribute(color, i * 4).getHex(), bar.material.color.getHex());
      assert.ok(Math.abs(position.getX(i * 4 + 1) - position.getX(i * 4) - bar.geometry.parameters.width) < 1e-6);
    });
    assert.equal(buildWorld(sim).soldiers.find(u => u.id === s.id).rank, rank);
  }
});

test('trench walls stop soldiers, let them drop in from the field and always leave a way out', t => {
  const sim = match(t), { terrain, player: p } = sim;
  sim.bots.length = sim.vehicles.length = 0;
  const walls = terrain.obstacles.filter(o => o.bank !== undefined);
  assert.ok(walls.length > 150, walls.length + ' walls');
  // `out` runs from the middle of the packed earth toward the trench, `along` beside it.
  const spot = (o, out, along = 0) => {
    const x = o.x + o.sin * out + o.cos * along, z = o.z + o.cos * out - o.sin * along;
    return new THREE.Vector3(x, terrain.getStandingHeight(x, z), z);
  };
  const out = o => (p.position.x - o.x) * o.sin + (p.position.z - o.z) * o.cos;
  const walk = (o, sign, done) => {
    for (let i = 0; i < 60 && !done(); i++) p.update(dt, { x: o.sin * sign, z: o.cos * sign, sprint: true }, terrain, sim);
  };
  let dropped = 0;
  for (const o of walls) {
    const where = `wall at ${o.x.toFixed(1)}, ${o.z.toFixed(1)}`;
    for (const along of [-.35, 0, .35]) {
      p.spawnAt(spot(o, o.halfDepth + 1.4, along * 2 * o.halfWidth));
      walk(o, -1, () => false);
      const beside = Math.abs((p.position.x - o.x) * o.cos - (p.position.z - o.z) * o.sin);
      assert.ok(out(o) >= o.halfDepth || beside > o.halfWidth, where + ' let a soldier through');
    }
    p.spawnAt(spot(o, -.5));
    assert.ok(p.position.y > o.baseY + 1.2, where + ' can be stood on');
    walk(o, 1, () => out(o) > o.halfDepth + .8);
    if (out(o) > o.halfDepth + .8) dropped++;
    const from = spot(o, o.halfDepth + 2), to = spot(o, -6);
    const path = terrain.navigation.findPath(from, to);
    if (terrain.navigation.isClear(to.x, to.z)) assert.ok(path.at(-1)?.distanceTo(to) < 3, where + ' has a way out for bots');
  }
  assert.ok(dropped > walls.length * .95, `${dropped} of ${walls.length} can be dropped into`);
});

test('a shell blows a trench wall open, and tanks ride over the ones still standing', t => {
  const sim = match(t), { terrain, player: p } = sim;
  sim.replicaId = () => 1;
  const wall = terrain.obstacles.find(o => o.bank !== undefined);
  const face = new THREE.Vector3(wall.x + wall.sin * wall.halfDepth, wall.baseY + 1, wall.z + wall.cos * wall.halfDepth);
  assert.equal(terrain.findHitObstacle(new THREE.Vector3(wall.x, wall.baseY + 1, wall.z)), wall);
  const hull = face.clone();
  terrain.resolveObstacleCollision(hull, 1.5, wall.baseY, 2);
  assert.ok(hull.equals(face));
  assert.ok(terrain.isInfantryBlocked(face.x, wall.baseY, face.z, .5));
  terrain.damageObstaclesInRadius(face, 5, 200, sim, p, true);
  assert.ok(!wall.alive);
  assert.ok(!terrain.isInfantryBlocked(wall.x, terrain.getStandingHeight(wall.x, wall.z), wall.z, .1));
  assert.ok(buildWorld(sim).obstacles.some(o => !o.alive && terrain.obstacles[o.id] === wall));
});
