import assert from 'node:assert/strict';
import test from 'node:test';
import { MatchSimulation } from '../src/core/MatchSimulation.js';
import { SimulationInput } from '../src/core/SimulationInput.js';

const DT = 1 / 30;
const MAPS = ['rolling_hills', 'alpine_peaks', 'desert_dunes', 'lagoon_islands'];
const MODES = ['ctf', 'conquest', 'tdm'];
const advance = (sim, count, frame = {}) => {
  for (let i = 0; i < count; i++) {
    sim.input.setFrame(frame);
    sim.step(DT);
  }
};
function newMatch(t, options = {}) {
  const sim = new MatchSimulation();
  t.after(() => sim.dispose());
  sim.startMatch({ teamSize: 1, modeId: 'tdm', ...options });
  return sim;
}

test('shared input derives one-shot actions from held buttons and keys', () => {
  const input = new SimulationInput();
  input.setFrame({ keys: ['KeyE'], buttons: [0], dx: 6, dy: -2, wheel: 1 });
  assert.equal(input.wasPressed('KeyE'), true);
  assert.equal(input.wasMousePressed(0), true);
  assert.deepEqual(input.consumeMouseDelta(), { dx: 6, dy: -2 });
  assert.equal(input.consumeWheel(), 1);
  input.endFrame();
  input.setFrame({ keys: ['KeyE'], buttons: [0] });
  assert.equal(input.isDown('KeyE'), true);
  assert.equal(input.isMouseDown(0), true);
  assert.equal(input.wasPressed('KeyE'), false);
  assert.equal(input.wasMousePressed(0), false);
  input.setFrame();
  input.setFrame({ keys: ['KeyE'], buttons: [0] });
  assert.equal(input.wasPressed('KeyE'), true);
  assert.equal(input.wasMousePressed(0), true);
});

for (const mapId of MAPS) {
  for (const modeId of MODES) {
    test(`headless ${mapId} / ${modeId}: full world, bots and vehicles tick`, t => {
      assert.equal(typeof document, 'undefined');
      assert.equal(typeof window, 'undefined');
      const sim = newMatch(t, { mapId, modeId, teamSize: 5 });
      assert.equal(sim.renderer, undefined);
      assert.equal(sim.soldiers.length, 10);
      assert.equal(sim.bots.length, 9);
      assert.equal(sim.vehicles.length, 10);
      assert.equal(sim.terrain.obstacles.length > 50, true);
      if (modeId === 'conquest') {
        assert.equal(sim.deployment.choice, 'blue-base');
        assert.equal(sim.mode.points.length, 3);
        sim.deployPlayer();
      }
      assert.ok(sim.player.alive);
      const positions = sim.soldiers.map(s => s.position.clone());
      advance(sim, 150);
      assert.equal(sim.tick, 150);
      assert.ok(Math.abs(sim.elapsed - 5) < 1e-9);
      assert.ok(sim.soldiers.some((s, i) => s.position.distanceTo(positions[i]) > 0.1));
      for (const e of [...sim.soldiers, ...sim.vehicles]) {
        assert.ok(e.position.toArray().every(Number.isFinite), e.id);
      }
      assert.equal(sim.terrain._waterMesh, null);
      sim.returnToMenu();
      assert.equal(sim.soldiers.length, 0);
      assert.equal(sim.step(DT), false);
      sim.dispose();
      assert.equal(sim.scene.children.length, 0);
    });
  }
}

test('manual inputs, pause, resume and independent match instances', t => {
  const sim = newMatch(t);
  const other = newMatch(t);
  sim.bots = [];
  const initial = sim.player.position.clone();
  const otherInitial = other.player.position.clone();
  advance(sim, 30, { keys: ['KeyW'] });
  assert.ok(sim.player.position.distanceTo(initial) > 1);
  assert.deepEqual(other.player.position, otherInitial);
  assert.equal(other.tick, 0);
  sim.setPaused(true);
  const paused = sim.player.position.clone();
  advance(sim, 30, { keys: ['KeyW'], buttons: [0] });
  assert.deepEqual(sim.player.position, paused);
  assert.equal(sim.tick, 30);
  sim.setPaused(false);
  advance(sim, 30, { keys: ['KeyW'] });
  assert.equal(sim.tick, 60);
  assert.ok(sim.player.position.distanceTo(paused) > 1);
  assert.throws(() => sim.step(0), RangeError);
  assert.throws(() => sim.step(NaN), RangeError);
  assert.throws(() => sim.step(1), RangeError);
});

test('headless tank controls, projectile firing, drone launch and destruction', t => {
  const sim = newMatch(t);
  sim.bots = [];
  const p = sim.player;
  const tank = sim.vehicles.find(v => v.id === 'blue_tank');
  p.spawnAt(tank.position.clone().addScalar(0.15));
  advance(sim, 1, { keys: ['KeyE'] });
  assert.equal(p.vehicle, tank);
  advance(sim, 30, { keys: ['KeyW'] });
  assert.ok(tank.speed > 0);
  advance(sim, 1, { buttons: [0] });
  assert.ok(tank.cannonCooldown > 0);
  advance(sim, 1, { keys: ['KeyE'] });
  assert.equal(p.vehicle, null);
  p.fpvDrones = 1;
  advance(sim, 1, { keys: ['KeyQ'] });
  assert.ok(p.activeDrone?.alive);
  assert.equal(p.fpvDrones, 0);
  // Separate edge releases the drone's detonation command.
  advance(sim, 15, { keys: ['Space'] });
  assert.ok(p.activeDrone?.alive);
  advance(sim, 1, { buttons: [0] });
  assert.equal(p.activeDrone, null);
  const prop = sim.terrain.obstacles.find(o => !o.fixed && o.alive && o.kind === 'crate');
  assert.ok(prop);
  sim.terrain.damageObstacle(prop, prop.hp + 1, null, sim, p);
  assert.equal(prop.alive, false);
});

test('CTF, Conquest deployment, TDM scoring and ending work without renderers', t => {
  const sim = newMatch(t, { modeId: 'ctf' });
  sim.bots = [];
  const p = sim.player;
  const red = sim.soldiers.find(s => s.team === 'red');
  red.position.copy(sim.terrain.redBase).addScalar(20);
  p.spawnAt(sim.mode.flags.red.homePos);
  sim.step(DT);
  assert.equal(p.carryingFlag, sim.mode.flags.red);
  p.spawnAt(sim.mode.flags.blue.homePos);
  sim.step(DT);
  assert.equal(sim.mode.scores.blue, 1);

  sim.startMatch({ modeId: 'conquest', teamSize: 1, tickets: 25 });
  sim.bots = [];
  sim.deployPlayer();
  assert.ok(sim.player.alive);
  const point = sim.mode.points[0];
  sim.player.spawnAt(point.position);
  advance(sim, 135);
  assert.equal(point.owner, 'blue');
  const enemy = sim.soldiers.find(s => s.team === 'red');
  sim.player.takeDamage(1000, enemy, 'test', null, sim);
  assert.equal(sim.mode.scores.blue, 24);
  assert.ok(sim.deployment.remaining > 0);
  advance(sim, 95);
  sim.deployPlayer();
  assert.ok(sim.player.alive);

  sim.startMatch({ modeId: 'tdm', teamSize: 1 });
  sim.bots = [];
  sim.mode.scores.blue = sim.mode.config.killsToWin - 1;
  sim.soldiers.find(s => s.team === 'red').takeDamage(1000, sim.player, 'test', null, sim);
  assert.equal(sim.matchEnded, true);
  assert.equal(sim.winnerTeam, 'blue');
  assert.equal(sim.step(DT), false);
  sim.startMatch({ modeId: 'tdm', teamSize: 1 });
  assert.equal(sim.matchEnded, false);
  assert.equal(sim.winnerTeam, null);
  assert.equal(sim.tick, 0);
});

test('full 20v20 battle at 30 Hz and vehicle waves', t => {
  const sim = newMatch(t, { modeId: 'conquest', mapId: 'lagoon_islands', teamSize: 20, tickets: 500 });
  sim.deployPlayer();
  advance(sim, 1050);
  assert.equal(sim.soldiers.length, 40);
  assert.equal(sim.tick, 1050);
  assert.ok(sim.vehicles.length >= 10);
  for (const group of sim.fleet.classes) {
    assert.ok(sim.vehicles.filter(v => v.fleetClass === group.kind && v.alive).length <= 5);
  }
});
