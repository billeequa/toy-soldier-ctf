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
