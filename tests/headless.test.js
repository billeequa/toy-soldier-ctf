import { nextScale } from '../src/core/FrameGovernor.js';
import { InputManager } from '../src/core/InputManager.js';
import { InfantryBatches } from '../src/world/InfantryBatches.js';
import { resolveVehicleContacts } from '../src/entities/VehicleContacts.js';
import * as THREE from '#three';
import { CHARACTER_MODELS } from '../src/registries/characterModels.js';
import { EffectsManager } from '../src/world/Effects.js';
import { statSync } from 'node:fs';
import { FallenSoldiers } from '../src/world/FieldFigures.js';
import { SoundFX } from '../src/audio/SoundFX.js';
import { MusicPlayer, ROCK_PLAYLIST, MATCH_START_TRACKS, MENU_TRACKS, VICTORY_TRACKS, DEFEAT_TRACKS, ALL_TRACKS, NO_REPEAT_WINDOW, shufflePlaylist } from '../src/audio/MusicPlayer.js';
import { computeMatchSummary } from '../src/ui/MatchSummary.js';
import { buildWorld } from '../src/network/Snapshot.js';
import assert from 'node:assert/strict';
import test from './parts.js';
import { MatchSimulation } from '../src/core/MatchSimulation.js';
import { SimulationInput } from '../src/core/SimulationInput.js';
import { listMaps } from '../src/registries/maps.js';
import { Spectator } from '../src/core/Spectator.js';
import { WEAPONS } from '../src/registries/weapons.js';

const DT = 1 / 30;
const MAPS = listMaps().map(map => map.id);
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

test('three-life defaults, shared reserves and death pickups conserve rounds', t => {
  const sim = newMatch(t, { modeId: undefined });
  const p = sim.player, victim = sim.soldiers.find(s => s !== p);
  assert.equal(sim.mode.lives, 3);
  assert.equal(sim.terrain.atmosphere.weather, 'overcast');
  assert.ok(sim.loot.drops.length > 0 && sim.loot.drops.every(d => d.kind === 'ammo'));
  assert.deepEqual(p.ammo, { rifle: 24, pistol: 12 });
  assert.deepEqual(p.reserveAmmo, { rifle: 48, pistol: 24 });
  assert.ok(victim.buyWeapon('sniper'));
  assert.equal(victim.reserveAmmo.rifle, 58);
  victim.ammo.sniper = 1;
  victim.startReload();
  for (let i = 0; i < 65; i++) victim.update(DT, {}, sim.terrain, sim);
  assert.equal(victim.ammo.sniper, 5);
  assert.equal(victim.reserveAmmo.rifle, 54);
  sim.loot.clear();
  victim.die(p, 'rifle', sim);
  assert.deepEqual(sim.loot.drops.filter(d => d.weaponId).map(d => d.weaponId), ['sniper']);
  p.position.copy(victim.position);
  sim.loot.update(DT, sim);
  assert.ok(p.unlockedWeapons.has('sniper'));
  assert.equal(p.ammo.sniper, 0);
  assert.equal(p.reserveAmmo.rifle, 48 + 54 + 24 + 5);
  assert.equal(sim.loot.drops.length, 0);
  assert.ok(!victim.unlockedWeapons.has('sniper'));
  p.selectWeapon('sniper');
  p.reserveAmmo.rifle = 2;
  p.startReload();
  for (let i = 0; i < 65; i++) p.update(DT, {}, sim.terrain, sim);
  assert.equal(p.ammo.sniper, 2);
  assert.equal(p.reserveAmmo.rifle, 0);
  p.startReload();
  assert.ok(p.reloadTimer <= 0);
});

test('infantry share a confirmed hit, advance, and cover a squadmate’s reload', t => {
  const sim = newMatch(t, { teamSize: 4, vehicles: { tank: false, jeep: false } });
  const [point, wing, marksman] = sim.bots.filter(b => b.soldier.team === 'red');
  const foe = sim.player, field = sim.terrain.airfields.blue;
  const place = (s, dx, dz) => {
    const x = field.x + dx, z = field.z + dz;
    s.spawnAt(new THREE.Vector3(x, sim.terrain.getHeight(x, z), z));
  };
  place(foe, 0, 12);
  for (const [i, bot] of [point, wing, marksman].entries()) {
    place(bot.soldier, i * 2 - 2, -12);
  }
  for (const bot of [point, wing, marksman]) {
    bot.soldier.fireCooldown = 5;
    bot.thinkTimer = 0;
    bot.vehicleSkipTimer = bot.droneLaunchCooldown = bot.shopTimer = 99;
    bot.update(DT, sim);
  }
  assert.equal(marksman.soldier.activeWeaponId, 'sniper');
  wing.targetEnemy = foe;
  foe.takeDamage(5, wing.soldier, 'Assault Rifle', null, sim);
  point.update(DT, sim);
  assert.ok(point.pushing && !point.holdingForShot);
  marksman.pauseBurstTimer = 0;
  marksman.targetEnemy = foe;
  marksman.update(DT, sim);
  assert.ok(!marksman.pushing && marksman.holdingForShot);
  const gun = wing.soldier;
  gun.ammo.rifle = 2;
  gun.startReload();
  const support = marksman.soldier;
  support.ammo.sniper = 1;
  marksman.thinkTimer = 0;
  marksman.update(DT, sim);
  assert.ok(gun.reloadTimer > 0 && support.reloadTimer <= 0);
  sim.elapsed += 4;
  point.update(DT, sim);
  assert.equal(Boolean(point.pushing), false);
});

function makeTestEffects(t, scene) {
  const old = globalThis.document;
  t.after(() => { if (old) globalThis.document = old; else delete globalThis.document; });
  globalThis.document = { createElement: () => ({ getContext: () => ({
    createRadialGradient: () => ({ addColorStop() {} }), fillRect() {},
  }) }) };
  return new EffectsManager(scene);
}

test('blast smoke hangs in the air, and weather puffs cannot cut it short', t => {
  const sim = newMatch(t), effects = makeTestEffects(t, sim.scene);
  effects.setQuality('full');
  effects.setAtmosphere(sim.terrain);
  effects.eye = new THREE.Vector3(200, 50, 200);
  effects.spawnExplosion(new THREE.Vector3(0, sim.terrain.getHeight(0, 0), 0), 9, 0xff7b29, 'shell');
  const clouds = effects._puffs.filter(puff => puff.hangs).length;
  assert.ok(clouds > 8);
  for (let i = 0; i < 400; i++) effects._spawnPuff({ x: 0, y: 0, z: 0 }, 0xffffff, 1, .5, .3, 1);
  for (let i = 0; i < 5 / DT; i++) effects.update(DT);
  assert.ok(effects._puffMesh.count > clouds / 2, 'most of it is still there after five seconds');
  for (let i = 0; i < 30 / DT; i++) effects.update(DT);
  assert.equal(effects._puffMesh.count, 0);
});

test('Mekong draws heavy rain outside a sheltered spawn on reduced effects', t => {
  const sim = newMatch(t), terrain = sim.terrain;
  const effects = makeTestEffects(t, sim.scene);
  const room = terrain.getArmoryRoom('blue'), camera = new THREE.PerspectiveCamera();
  camera.position.set(room.x, room.y + 1.4, room.z);
  assert.ok(terrain.isSheltered(camera.position));
  effects.setQuality('reduced');
  effects.setAtmosphere(terrain);
  effects.updateWeather(DT, terrain, camera);
  assert.equal(terrain.atmosphere.weather, 'overcast');
  assert.equal(effects._dynamicWeather, false);
  assert.equal(effects._precipLines.visible, true);
  let drawn = 0;
  for (let i = 0; i < effects._precipPos.length; i += 6) {
    const [x, y, z] = effects._precipPos.subarray(i, i + 3);
    if (y < -9000) continue;
    drawn++;
    assert.ok(!terrain.isSheltered({ x, y, z }));
  }
  assert.ok(drawn > 100);
});

test('a real near miss prompts cover without identifying a hidden shooter', t => {
  const sim = newMatch(t), bot = sim.bots[0], soldier = bot.soldier, terrain = sim.terrain;
  const field = terrain.airfields.blue;
  const x = field.x, z = field.z;
  soldier.spawnAt(new THREE.Vector3(x, terrain.getHeight(x, z), z));
  const eye = soldier.getEyeWorldPosition();
  const origin = eye.clone().add(new THREE.Vector3(1.9, 0, -5));
  const before = soldier.hp + soldier.shield;
  const shoot = maxRange => sim.projectiles.fireHitscan({ origin, direction: new THREE.Vector3(0, 0, 1),
    maxRange, owner: sim.player, damage: 5, infantryShot: true, engine: sim });
  shoot(.5);
  assert.equal(bot.incoming, null);
  shoot(10);
  assert.equal(soldier.hp + soldier.shield, before);
  assert.ok(bot.incoming && !bot.targetEnemy);
  assert.ok(Math.abs(bot.incoming.point.distanceTo(soldier.position) - 18) < .2);
  const wall = terrain.getArmoryRoom('blue');
  sim.player.spawnAt(new THREE.Vector3(wall.x, wall.y + .12, wall.z));
  assert.equal(bot._canSeeEnemy(sim.player, terrain), false);
  bot.thinkTimer = 0;
  bot.update(DT, sim);
  assert.equal(bot.targetEnemy, null);
  assert.ok(bot.duckUntil > sim.elapsed);
  assert.equal(soldier.shotSerial, 0);
  const beforeHit = bot.incoming.until;
  soldier.takeDamage(5, sim.player, 'Rifle', new THREE.Vector3(0, 0, 1), sim);
  assert.ok(bot.incoming.until > beforeHit && !bot.targetEnemy);
  sim.player.spawnAt(origin.clone().setY(terrain.getHeight(origin.x, origin.z)));
  bot._pickEnemy(sim);
  assert.equal(bot.targetEnemy, sim.player);
});

test('Hardcore issues a finite fleet and a new round resets the pool', t => {
  const sim = newMatch(t, { modeId: 'hardcore', teamSize: 20 });
  const blue = sim.vehicles.filter(v => v.team === 'blue');
  assert.deepEqual(blue.map(v => v.fleetClass).sort(), ['boat', 'jeep', 'tank']);
  for (const v of sim.vehicles) v.alive = false;
  sim.fleet.update(300);
  assert.ok(sim.vehicles.every(v => !v.alive));
  assert.equal(sim.fleet.getPadCooldowns().filter(e => e.mode === 'spawn').length, 0);
  sim.startMatch({ modeId: 'hardcore', teamSize: 24, vehicles: { heli: false } });
  assert.equal(sim.vehicles.length, 8);
  assert.ok(sim.vehicles.every(v => v.alive && v.type !== 'helicopter'));
});

test('infantry scan off their route and can spot a stationary enemy on sight', t => {
  const sim = newMatch(t), bot = sim.bots[0], s = bot.soldier, p = sim.player;
  s.position.set(0, 70, 0); s.yaw = 0; p.position.set(0, 70, -40);
  bot.objectivePos.set(0, 70, 60);
  bot._pickEnemy(sim);
  assert.equal(bot.targetEnemy, null);
  for (let frame = 0; frame < 300 && !bot.targetEnemy; frame++) {
    sim.elapsed += DT;
    bot._scanSurroundings(DT, sim, { x: 0, z: 1 });
    bot._pickEnemy(sim);
  }
  assert.equal(bot.targetEnemy, p);
});

test('field drones report visible campers and lose contact at cover', t => {
  const sim = newMatch(t, { modeId: 'hardcore', teamSize: 8 });
  const team = sim.bots.filter(b => b.soldier.team === 'red');
  const op = team[3], recipient = team[0], p = sim.player;
  for (const s of sim.soldiers) if (s.team === p.team && s !== p) s.alive = false;
  op.update(DT, sim);
  assert.ok(op.patrol.points.length > 2);
  const d = sim.drones.launchDrone(op.soldier, 0, 0, true);
  d.patrol = { points: op.patrol.points, index: 0, waypointSince: 0 };
  d.position.set(0, 70, 0); p.position.set(0, 70, 25);
  sim.drones._steerBotDrone(d, DT, sim);
  assert.equal(d.botTarget, p);
  assert.deepEqual(recipient.droneReport.point.toArray(), p.position.toArray());
  const last = recipient.droneReport.point.clone(), room = sim.terrain.getArmoryRoom('blue');
  p.position.set(room.x, room.y + .12, room.z);
  d.position.set(room.x, room.y + 14, room.z);
  assert.ok(!sim.terrain.hasLineOfSight(d.position, p.getEyeWorldPosition()));
  sim.drones._steerBotDrone(d, DT, sim);
  assert.equal(d.botTarget, null);
  assert.deepEqual(recipient.droneReport.point.toArray(), last.toArray());
});

test('movement integrates consistently across frame rates and buffers a landing jump', t => {
  const sim = newMatch(t);
  const s = sim.player;
  const field = sim.terrain.airfields.blue;
  const start = s.position.clone().set(field.x, field.y, field.z);
  const run = hz => {
    s.spawnAt(start);
    for (let i = 0; i < hz / 2; i++) s.update(1 / hz, { x: 1 }, sim.terrain, sim);
    return s.position.x;
  };
  assert.ok(Math.abs(run(30) - run(144)) < 0.001);
  s.spawnAt(start);
  s.position.y += 0.04;
  s.onGround = false;
  s.velocity.y = -2;
  s.update(DT, { jump: true }, sim.terrain, sim);
  assert.ok(s.onGround);
  s.update(DT, {}, sim.terrain, sim);
  assert.ok(!s.onGround && s.velocity.y > 0);
  assert.equal(s.jumpBuffer, 0);
});

test('idle, crouch and lateral strides have finite joints and level planted soles', t => {
  const sim = newMatch(t);
  const s = sim.player;
  for (const input of [{}, { crouch: true }, { x: 1 }, { z: -1 }, { aiming: true }]) {
    for (let i = 0; i < 35; i++) {
      s.update(1 / 120, input, sim.terrain, sim);
      s.rig.root.updateMatrixWorld(true);
      for (const joint of ['leftElbow', 'rightElbow', 'leftFoot', 'rightFoot', 'weaponMount']) {
        assert.ok(s.rig[joint].matrixWorld.elements.every(Number.isFinite));
      }
      if (!input.x && !input.z && !input.aiming) {
        const sole = s.rig.leftFoot.matrixWorld.elements[13] - 0.093;
        assert.ok(Math.abs(sole - s.position.y) < 0.005);
      }
    }
  }
});

test('standing, crouching, running and sprinting have distinct poses, grounded steps and recovery', t => {
  const { player } = newMatch(t);
  const rig = player.rig;
  const sample = state => player.modelDef.motionProfile.animate(rig, state, 1 / 120);
  const state = { animPhase: 0, moveRatio: 0, onGround: true, velY: 0, pitch: 0 };
  const height = () => rig.visual.position.y + rig.leftLeg.position.y;
  sample(state);
  assert.ok(height() > 0.96 && rig.leftKnee.rotation.x ** 2 < 0.12);
  state.crouchBlend = 1;
  sample(state);
  assert.ok(height() < 0.62);
  state.crouchBlend = 0;
  state.localForward = 1;
  for (const speed of [1, 1.48]) {
    state.moveRatio = speed;
    state.sprinting = speed > 1;
    for (let i = 0; i < 120; i++) sample(state);
    let high = 0, low = Infinity, steps = 0, flight = 0, planted = 0, heel = 0;
    let previous = null;
    for (let i = 0; i < 240; i++) {
      if (sample(state)) steps++;
      rig.visual.updateMatrixWorld(true);
      const [left, right] = [rig.leftFoot, rig.rightFoot].map(f => f.matrixWorld.elements[13]);
      if (Math.min(left, right) > 0.15) flight++;
      if (right < 0.094) {
        const z = rig.rightFoot.matrixWorld.elements[14];
        if (previous !== null) assert.ok(Math.abs(z - previous + speed * 7.45 / 120) < 0.002);
        previous = z;
        planted++;
      } else previous = null;
      high = Math.max(high, height());
      low = Math.min(low, height());
      heel = Math.max(heel, right);
    }
    assert.ok(steps >= 7 && steps <= 9);
    assert.ok(planted > 10 && flight > 15 && heel > 0.48);
    assert.ok(low > 0.88 && high > 0.96 && high - low < 0.09);
  }
  Object.assign(state, { localForward: 0, moveRatio: 0, sprinting: false });
  for (let i = 0; i < 80; i++) sample(state);
  assert.ok(height() > 0.96);
});

test('expanded battlefields keep dry armor routes, open water and a path between bases', t => {
  const sim = newMatch(t);
  for (const map of listMaps().filter(map => map.waterLevel !== null && !map.carrier)) {
    sim.startMatch({ mapId: map.id, teamSize: 1, modeId: 'conquest' });
    const terrain = sim.terrain;
    assert.equal(terrain.halfSize, map.id === 'pacific_island' ? 309.375 : 375);
    assert.ok(terrain.navigation.findPath(terrain.blueBase, terrain.redBase).at(-1)?.distanceTo(terrain.redBase) < 1, map.id);
    const boatZ = terrain.getBoatSpawnPos('red').z;
    for (let z = -map.baseZ; z <= map.baseZ; z++) {
      const x = terrain.groundLaneX(z);
      for (const dx of [-2.4, 0, 2.4]) assert.ok(terrain.getHeight(x + dx, z) > map.waterLevel, map.id);
      const obstacle = terrain.findHitObstacle({ x, y: terrain.getHeight(x, z) + 1, z }, 2.4);
      assert.ok(!obstacle || ['tree', 'crate', 'barrel'].includes(obstacle.kind), map.id);
      if (Math.abs(z) <= boatZ) assert.ok(terrain.getHeight(map.riverCenterX(z), z) < map.waterLevel, map.id);
    }
  }
});

test('Cobra guns group tightly in both views and the M60 fires at its muzzle', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'blue');
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'blue');
  assert.equal(heli.mesh.name, 'AH-1 Cobra');
  assert.equal(tank.mesh.name, 'M60 Patton');
  heli.addOccupant(sim.player);
  const shots = [];
  sim.projectiles.fireHitscan = shot => shots.push(shot);
  for (const [mode, limit] of [['free', 0.0061], ['hover', 0.0036]]) {
    heli.flightState = mode;
    for (let i = 0; i < 30; i++) {
      const aim = heli.position.clone();
      aim.y += mode === 'free' ? 0.57 : -1.55;
      aim.z += 100;
      heli.fireMinigun(0.065, sim, aim);
      const shot = shots.at(-1);
      const gunMuzzle = heli.minigunBarrel.localToWorld(heli.position.clone().set(0, 0, 0.78));
      assert.ok(shot.origin.distanceTo(gunMuzzle) < 0.001);
      const offset = shot.direction.clone().sub(aim.sub(gunMuzzle).normalize());
      assert.ok(Math.max(Math.abs(offset.x), Math.abs(offset.y)) <= limit);
      assert.equal(shot.minDamageMult, 0.6);
    }
  }
  assert.equal(shots.length, 60);
  heli.removeOccupant(sim.player, sim);
  tank.addOccupant(sim.player);
  const muzzle = tank.barrel.localToWorld(tank.position.clone().set(0, 0, 4.36));
  tank.fireCannon(sim, muzzle.clone().addScalar(20));
  const shell = sim.projectiles.explosives.at(-1);
  assert.ok(shell.pos.distanceTo(muzzle) < 0.001);
  assert.equal(shell.shape, 'shell');
  assert.ok(shell.mesh.children.length >= 3);
  assert.ok(Math.abs(shell.vel.length() - 1500) < .01);
  assert.equal(shell.blastRadius, 10.5);
});

test('all soundtrack files exist on disk with clean titles', () => {
  for (const track of ALL_TRACKS) {
    assert.ok(!track.title.includes('(') && !track.title.includes(')'), `Clean title without genre: ${track.title}`);
    assert.ok(statSync(new URL('../' + track.url, import.meta.url)).size > 0, `File exists: ${track.url}`);
  }
});

test('contextual soundtrack pools and random 6-song no-repeat gameplay rotation', () => {
  const gameplayIds = new Set(ROCK_PLAYLIST.map(track => track.id));
  for (const track of MATCH_START_TRACKS) assert.ok(gameplayIds.has(track.id), `Match start ${track.id} in gameplay`);
  for (const track of [...MENU_TRACKS, ...VICTORY_TRACKS, ...DEFEAT_TRACKS]) {
    assert.ok(!gameplayIds.has(track.id), `Non-gameplay track ${track.id} excluded from gameplay`);
  }
  const music = new MusicPlayer({});
  assert.ok(MENU_TRACKS.some(t => t.id === music.currentTrack.id), 'Starts on menu music');
  music.setState('combat');
  const opener = music.currentTrack;
  assert.ok(MATCH_START_TRACKS.some(t => t.id === opener.id), 'Fresh match opens with a match-start song');
  assert.equal(music.getCurrentTrackLabel(), opener.title, 'Track label has no count or genre');
  // Pausing and resuming keeps the same combat track
  music.setState('paused');
  music.setState('combat');
  assert.equal(music.currentTrack, opener, 'Unpausing preserves current combat track');
  // Random gameplay rotation never repeats within NO_REPEAT_WINDOW (6) songs
  const seen = [opener.id];
  for (let i = 0; i < 60; i++) {
    music.nextTrack();
    const id = music.currentTrack.id;
    assert.ok(gameplayIds.has(id), 'Gameplay nextTrack stays inside gameplay pool');
    const recent = seen.slice(-NO_REPEAT_WINDOW);
    assert.ok(!recent.includes(id), `Track ${id} repeated within ${NO_REPEAT_WINDOW} songs: ${recent.join(',')}`);
    seen.push(id);
  }
  music.setState('victory');
  assert.ok(VICTORY_TRACKS.some(t => t.id === music.currentTrack.id), 'Victory state plays victory track');
  music.setState('defeat');
  assert.ok(DEFEAT_TRACKS.some(t => t.id === music.currentTrack.id), 'Defeat state plays defeat track');
  music.setState('menu');
  assert.ok(MENU_TRACKS.some(t => t.id === music.currentTrack.id), 'Menu state returns to menu track');
});

test('drone turns ease into a bank and fixed-wing FPV uses the visible tail mount', t => {
  const sim = newMatch(t);
  for (const fixed of [false, true]) {
    const d = fixed ? sim.drones.launchDeltaKamikaze(sim.player, sim.terrain.airfields.blue)
      : sim.drones.launchDrone(sim.player, 0, 0);
    if (fixed) d.preLaunchTime = 0;
    d.yaw -= 0.08;
    d.pitch = -0.23;
    sim.drones.update(DT, sim);
    sim.cameraRig.update(DT, sim.player, sim.terrain, false);
    const view = sim.camera.getWorldDirection(d.position.clone());
    assert.ok(view.dot(sim.drones.getForward(d)) > (fixed ? 0.99 : 0.99999));
    assert.ok(d.roll > 0 && d.roll < 0.2);
    assert.equal(d.mesh.visible, fixed);
    const localCamera = d.mesh.worldToLocal(sim.camera.position.clone());
    assert.ok(localCamera.distanceTo(d.position.clone().set(0, fixed ? 0.57 : 0, fixed ? -1.12 : 0)) < 0.001);
    sim.drones.clear();
  }
});

test('sprint crouch carries momentum and a stationary rifle regains accuracy', t => {
  const sim = newMatch(t);
  const s = sim.player;
  const start = sim.terrain.blueBase.clone();
  s.spawnAt(start);
  for (let i = 0; i < 13; i++) s.update(DT, { z: 1, sprint: true }, sim.terrain, sim);
  const before = s.velocity.z;
  assert.ok(s.rifleBloom > 0.85);
  s.update(DT, { crouch: true }, sim.terrain, sim);
  assert.ok(s.slideTimer > 0 && s.velocity.z > before * 0.9);
  for (let i = 0; i < 55; i++) s.update(DT, {}, sim.terrain, sim);
  assert.ok(s.rifleBloom < 0.02);
});

test('grenades inherit motion, bounce off a wall and expire on their fuse', t => {
  const sim = newMatch(t);
  const s = sim.player;
  const site = sim.terrain.structureSites[0];
  const wall = site.boxes.find(o => o.baseY === site.y && o.height > 3 && o.halfWidth > 0.5);
  s.spawnAt(s.position.clone().set(wall.x, site.y, wall.z - 2));
  s.velocity.x = 2;
  s.throwGrenade(s.position.clone().set(0, 0, 1), sim);
  const [frag] = sim.projectiles.explosives;
  assert.ok(frag.vel.x > 0);
  for (let i = 0; i < 4; i++) sim.projectiles.update(DT, sim);
  assert.ok(frag.vel.z < 0 && frag.vel.x > 0);
  assert.ok(frag.pos.z < wall.z && frag.fuse > 0);
  for (let i = 0; i < 84; i++) sim.projectiles.update(DT, sim);
  assert.equal(sim.projectiles.explosives.length, 0);
});

test('a bot pilot can launch an air-to-air missile without interrupting the match', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const heli = sim.vehicles.find(vehicle => vehicle.type === 'helicopter' && vehicle.team === 'red');
  const pilot = sim.soldiers.find(soldier => !soldier.isPlayer);
  heli.addOccupant(pilot);
  heli.stores.configure(['aam', 'rockets']);
  const aim = heli.position.clone().addScalar(25);
  assert.ok(heli.stores.fire(sim, aim, 'aam'));
  assert.equal(sim.projectiles.explosives.at(-1).owner, pilot);
  assert.doesNotThrow(() => advance(sim, 3));
});

test('pickup drivers cannot fire the bed weapons and rear operators can', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const p = sim.player;
  const technical = sim.vehicles.find(v => v.type === 'jeep' && v.team === 'blue');
  assert.ok(technical.addOccupant(p));
  assert.equal(technical.fireMountedGun(p, sim), false);
  assert.ok(technical.switchSeat(p));
  assert.equal(p.seatIndex, 1);
  const shots = [];
  sim.projectiles.fireHitscan = shot => shots.push(shot);
  assert.ok(technical.fireMountedGun(p, sim));
  assert.equal(shots.length, 1);
  assert.equal(shots[0].owner, p);
  assert.ok(shots[0].origin.distanceTo(technical.getTurretEyePos()) < 1.25);
  technical.removeOccupant(p, sim);

  const aa = sim.vehicles.find(v => v.type === 'aa_truck' && v.team === 'blue');
  assert.ok(aa.addOccupant(p));
  assert.equal(aa.fireAA(sim), false);
  assert.ok(aa.switchSeat(p));
  const target = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'red');
  target.position.copy(aa.position).addScalar(30);
  aa.hasDirectLOS = () => true;
  aa.lockTarget = target;
  aa.lockTimer = aa.lockRequired;
  assert.ok(aa.fireAA(sim));
  const missile = sim.projectiles.explosives.at(-1);
  assert.equal(missile.homingTarget, target);
  assert.ok(missile.pos.distanceTo(aa.getTurretEyePos()) < 1.10);
  aa.position.addScalar(3);
  aa.update(DT, sim.terrain, sim);
  assert.ok(aa.getTurretEyePos().distanceTo(aa.position) < 3);
});

test('SAMs require clear sight within 200 meters and discard an interrupted lock', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const aa = sim.vehicles.find(v => v.type === 'aa_truck' && v.team === 'blue');
  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'red');
  aa.addOccupant(sim.player, false);
  heli.addOccupant(sim.soldiers.find(s => s.team === 'red'));
  aa.update(DT, sim.terrain, sim);
  const origin = aa.getTurretEyePos();
  const forward = aa.getTurretForward();
  let clear = true;
  aa.hasDirectLOS = () => clear;
  const place = distance => heli.position.copy(origin).addScaledVector(forward, distance)
    .sub(heli.getCenter().sub(heli.position));
  place(205);
  aa.update(DT, sim.terrain, sim);
  assert.equal(aa.lockTarget, null);
  place(185);
  aa.update(DT, sim.terrain, sim);
  assert.equal(aa.lockTarget, heli);
  clear = false;
  aa.update(DT, sim.terrain, sim);
  assert.equal(aa.lockTarget, null);
  assert.equal(aa.lockTimer, 0);
});

test('field walls absorb minigun shots and open a breach when destroyed', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const site = sim.terrain.structureSites[0];
  const wall = site.boxes.find(box => box.baseY === site.y && box.height > 3 && box.halfWidth > 1 && box.z < site.z);
  const muzzle = sim.player.position.clone().set(wall.x, wall.baseY + 1.55, wall.z - 2);
  const aim = muzzle.clone().setZ(wall.z + 1);
  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'blue');
  heli.addOccupant(sim.player);
  heli.position.copy(muzzle).sub(muzzle.clone().set(0, 0.57, 3.84));
  heli.mesh.rotation.set(0, 0, 0);
  assert.equal(sim.terrain.hasLineOfSight(muzzle, aim), false);
  heli.fireMinigun(0.08, sim, aim);
  assert.ok(wall.hp < wall.maxHp && wall.alive);
  sim.terrain.damageObstacle(wall, wall.hp);
  assert.equal(wall.alive, false);
  assert.equal(sim.terrain.hasLineOfSight(muzzle, aim), true);
});

test('an enemy taking cover is dropped as a target while the bot remembers its escape direction', t => {
  const sim = newMatch(t);
  const bot = sim.bots.find(entry => entry.soldier.team === 'red');
  const p = sim.player;
  const site = sim.terrain.structureSites[0];
  const wall = site.boxes.find(box => box.baseY === site.y && box.height > 3 && box.halfWidth > 1 && box.z < site.z);
  bot.soldier.spawnAt(p.position.clone().set(wall.x, wall.baseY, wall.z - 3));
  p.spawnAt(p.position.clone().set(wall.x, wall.baseY, wall.z - 1));
  p.velocity.z = 6;
  bot._pickEnemy(sim);
  assert.equal(bot.targetEnemy, p);
  assert.ok(bot.pursuitTime > 0);
  const lastSeen = bot.lastSeenPosition.clone();
  p.position.z = wall.z + 1;
  bot.thinkTimer = 1;
  bot.droneLaunchCooldown = 1;
  bot.update(DT, sim);
  assert.equal(bot.targetEnemy, null);
  assert.ok(bot.pursuitTime > 0);
  assert.deepEqual(bot.lastSeenPosition.toArray(), lastSeen.toArray());
});

test('cockpit strafing rockets fire in triples and infantry equipment uses the wheel and primary fire', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const p = sim.player;
  const rounds = p.ammo.rifle;
  sim.input.requestPointerLock();
  advance(sim, 1, { wheel: 1 });
  assert.equal(p.activeWeaponId, 'pistol');
  advance(sim, 1, { wheel: 1 });
  assert.equal(p.equippedGearId, 'frag');
  const count = p.grenades;
  advance(sim, 1, { buttons: [0] });
  assert.equal(p.grenades, count - 1);
  assert.equal(p.ammo.rifle, rounds);
  advance(sim, 1, { keys: ['Digit1'] });
  assert.equal(p.equippedGearId, null);
  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'blue');
  heli.addOccupant(p);
  heli.stores.configure(['strafe_rockets']);
  const aim = heli.position.clone().addScalar(25);
  heli.flightState = 'hover';
  assert.equal(heli.stores.fire(sim, aim), false);
  heli.flightState = 'free';
  const before = sim.projectiles.explosives.length;
  assert.ok(heli.stores.fire(sim, aim));
  assert.equal(heli.stores.ammo.strafe_rockets, 21);
  assert.equal(sim.projectiles.explosives.length, before + 3);
});

test('fallen bodies persist across respawns, use shared draws, and reset on rematch', t => {
  const sim = newMatch(t);
  const bodies = new FallenSoldiers(sim.scene);
  sim.effects.spawnBody = (...args) => bodies.add(...args);
  sim.effects.clear = () => bodies.clear();
  for (let i = 0; i < 3; i++) {
    sim.player.die(null, 'test', sim);
    sim.respawnSoldier(sim.player);
  }
  assert.equal(bodies.batches.length, 1);
  assert.equal(bodies.batches[0].count, 3);
  sim.startMatch({teamSize: 1});
  assert.equal(bodies.batches.length, 0);
});

test('bodies end up on the bottom of a crater dug under or beside them', t => {
  const sim = newMatch(t), ground = sim.terrain, bodies = new FallenSoldiers(sim.scene);
  const y = ground.getHeight(30, 20);
  const spots = [[30, 20], [31.6, 20], [30, 17.8], [28.2, 21]];
  for (const [x, z] of spots) bodies.add(new THREE.Vector3(x, ground.getHeight(x, z), z), 1, 'red', ground);
  bodies.add(new THREE.Vector3(60, ground.getHeight(60, 20), 20), 0, 'blue', ground);
  const far = bodies.order[4].position.clone();
  bodies.update(DT);
  ground.craters.dig(new THREE.Vector3(30, y, 20), 14);
  const bottom = ground.getHeight(30, 20);
  assert.ok(y - bottom > 1);
  for (let i = 0; i < 90; i++) bodies.update(DT);
  for (const { position } of bodies.order.slice(0, 4)) {
    const gap = position.y - ground.getHeight(position.x, position.z);
    assert.ok(gap > .1 && gap < .5, `lies on the dirt, not ${gap.toFixed(2)} m above it`);
    assert.ok(position.y - bottom < .75, `at the bottom, not ${(position.y - bottom).toFixed(2)} m up the side`);
  }
  assert.ok(bodies.order[4].position.equals(far));
  // A second shell digs deeper, and someone dies on the slope afterwards.
  ground.craters.dig(new THREE.Vector3(30.5, bottom, 20), 14);
  bodies.add(new THREE.Vector3(32, ground.getHeight(32, 20), 20), 0, 'blue', ground);
  for (let i = 0; i < 90; i++) bodies.update(DT);
  for (const [i, { position }] of bodies.order.entries()) if (i !== 4) {
    const gap = position.y - ground.getHeight(position.x, position.z);
    assert.ok(gap > .1 && gap < .5, `body ${i} is ${gap.toFixed(2)} m above the dirt`);
  }
});

test('bots fly the helicopters of the team the player is on', t => {
  const sim = newMatch(t, { teamSize: 10, modeId: 'ctf' });
  const helis = sim.vehicles.filter(v => v.type === 'helicopter' && v.team === sim.player.team);
  assert.ok(helis.length > 0);
  let flown = false;
  for (let i = 0; i < 60 * 30 && !flown; i++) {
    sim.step(1 / 30);
    if (sim.elapsed < 10) assert.ok(!helis[0].occupants[0], 'the first one waits for the player at the start');
    flown = helis[0].occupants[0]?.team === sim.player.team && helis[0].altitudeAGL > 8;
  }
  assert.ok(flown);
});

test('each shuffle contains every recording once and avoids an immediate repeat', () => {
  const last = ROCK_PLAYLIST.at(-1);
  const next = shufflePlaylist(ROCK_PLAYLIST, last);
  assert.notEqual(next[0], last);
  assert.deepEqual(new Set(next), new Set(ROCK_PLAYLIST));
});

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
      if (mapId === 'helicopter_carrier') {
        for (const team of ['blue', 'red']) {
          assert.deepEqual(sim.vehicles.filter(v => v.team === team).map(v => v.type).sort(),
            ['gunboat', 'helicopter', 'helicopter', 'jeep', 'jeep']);
        }
      } else {
        assert.equal(sim.vehicles.length, 4);
        assert.ok(sim.vehicles.every(v => v.type === 'tank'));
      }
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

test('landmark stairs reach both rooftop flanks while the through route stays clear below', t => {
  const sim = newMatch(t);
  const names = new Set();
  const landmarkMaps = listMaps().filter(m => m.battlefield?.landmark);
  for (const { id: mapId } of landmarkMaps) {
    sim.startMatch({ mapId, teamSize: 1, modeId: 'tdm' });
    const { terrain, player } = sim;
    const site = terrain.structureSites.find(s => s.plan === 'gallery');
    names.add(site.name);
    const rooms = terrain.structureSites.filter(s => s.plan === 'armory');
    assert.equal(rooms.length, 2);
    for (const room of rooms) {
      assert.ok(terrain.isSheltered({ x: room.x, y: room.y + 1, z: room.z }));
      assert.equal(room.doors.length, 3);
      assert.ok(terrain.getHeight(11, room.z) < room.y + .35);
      for (const door of room.doors) {
        const lift = new THREE.Vector3(0, 1.5, 0);
        assert.ok(!terrain.structureBetween(door.inside.clone().add(lift), door.outside.clone().add(lift)));
      }
    }
    assert.equal(terrain.travelRoutes.length, 4);
    for (const [points] of terrain.travelRoutes) {
      for (let i = 1; i < points.length; i++) {
        const [x, z] = points[i - 1], [u, v] = points[i];
        for (let j = 0; j <= 20; j++) {
          assert.ok(terrain.getHeight(x + (u - x) * j / 20, z + (v - z) * j / 20) > terrain.getWaterLevel(), mapId);
        }
      }
    }
    for (const building of terrain.structureSites) for (const { inside } of building.doors) {
      assert.ok(Math.abs(terrain.getStandingHeight(inside.x, inside.z) - building.y - 0.12) < 0.02, building.name);
    }
    assert.ok(terrain.navigation.canWalk(site.doors[0].outside, site.doors[1].outside), site.name);
    for (const side of [-1, 1]) {
      const start = player.position.clone().set(site.x + side * 7, site.y, site.z + side * 12);
      player.spawnAt(start);
      for (let i = 0; i < 235; i++) player.update(1 / 120, { x: 0, z: -side }, terrain, sim);
      assert.ok(player.onGround && Math.abs(player.position.y - site.y - 4.05) < 0.01, site.name);
      for (let i = 0; i < 70; i++) player.update(1 / 120, { x: -side, z: 0 }, terrain, sim);
      assert.ok(Math.abs(player.position.x - site.x) < 4.5);
      assert.ok(Math.abs(player.position.y - site.y - 4.05) < 0.01 && !terrain.isSheltered(player.position));
      const shot = player.getEyeWorldPosition();
      shot.z = site.z;
      assert.ok(terrain.traceStructures(shot, start.set(-side, 0, 0), 8), site.name);
    }
  }
  assert.equal(names.size, landmarkMaps.length);
});

test('MANPADS needs continuous aim, launches a physical missile and reacts to flares', t => {
  const sim = newMatch(t, { username: 'Falcon', teamSize: 10 });
  const p = sim.player;
  assert.equal(p.name, 'Maj. Falcon');
  p.points = 1000;
  assert.equal(p.buyConsumable('manpads'), true);
  assert.equal(p.manpadsAmmo, 2);
  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team !== p.team);
  const field = sim.terrain.airfields.blue;
  p.spawnAt(p.position.clone().set(field.x, field.y, field.z));
  const eye = p.getEyeWorldPosition();
  heli.position.copy(eye).add(eye.clone().set(0, 40, 21));
  const aim = heli.getCenter().sub(eye).normalize();
  const track = () => p.trackManpads(DT, aim, sim, true);
  heli.altitudeAGL = 0;
  for (let i = 0; i < 40; i++) assert.equal(track(), false);
  heli.altitudeAGL = 40;
  for (let i = 0; i < 20; i++) assert.equal(track(), false);
  assert.ok(p.manpadsLock > 0);
  p.trackManpads(DT, aim.clone().negate(), sim);
  assert.equal(p.manpadsLock, 0);
  const armor = heli.armor;
  for (let i = 0; i < 34; i++) assert.equal(track(), false);
  assert.equal(track(), true);
  assert.equal(p.manpadsAmmo, 1);
  assert.equal(heli.armor, armor);
  const missile = sim.projectiles.explosives.at(-1);
  assert.equal(missile.shape, 'missile');
  assert.equal(missile.homingTarget, heli);
  const random = t.mock.method(Math, 'random', () => 0);
  sim.projectiles.decoyMissilesTargeting(heli, heli.position);
  random.mock.restore();
  assert.ok(missile.decoyPos && !missile.homingTarget);
  p.lowerManpads();
  p.manpadsCooldown = 0;
  sim.projectiles.clear();
  for (let i = 0; i < 35; i++) track();
  for (let i = 0; i < 45; i++) sim.projectiles.update(DT, sim);
  assert.ok(heli.armor < armor);
  assert.equal(p.manpadsAmmo, 0);
});

test('flares beat about half of the missiles and each missile is tested once', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'red');
  const launch = () => sim.projectiles.spawnExplosive({
    origin: heli.position.clone().setY(heli.position.y + 150), velocity: heli.position.clone().set(0, 1, 0),
    homingTarget: heli, turnRate: 3, shape: 'missile', fuse: 8, weaponName: 'SAM Missile', damage: 1, blastRadius: 1, gravity: 0,
  });
  for (let i = 0; i < 400; i++) launch();
  const { decoyed, tracking } = sim.projectiles.decoyMissilesTargeting(heli, heli.position);
  assert.equal(decoyed + tracking, 400);
  assert.ok(decoyed > 150 && decoyed < 250, `decoyed ${decoyed} of 400`);
  // Missiles that saw through the flares stay on target, even while flares still burn.
  assert.deepEqual(sim.projectiles.decoyMissilesTargeting(heli, heli.position), { decoyed: 0, tracking });
  heli.flaresActiveTimer = 3;
  heli.activeFlarePos.copy(heli.position);
  sim.projectiles.update(DT, sim);
  assert.equal(sim.projectiles.explosives.filter(e => e.homingTarget === heli).length, tracking);
  // A missile launched into burning flares gets the same single chance.
  sim.projectiles.clear();
  for (let i = 0; i < 400; i++) launch();
  for (let i = 0; i < 5; i++) sim.projectiles.update(DT, sim);
  const left = sim.projectiles.explosives.filter(e => e.homingTarget === heli).length;
  assert.ok(left > 150 && left < 250, `${left} of 400 still tracking`);
});

test('soldiers on both teams bring down missiles on helicopters, even on maps without SAM trucks', t => {
  const sim = newMatch(t, { teamSize: 10, modeId: 'tdm', mapId: 'helicopter_carrier' });
  assert.ok(!sim.vehicles.some(v => v.type === 'aa_truck'));
  for (const team of ['blue', 'red']) {
    const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team !== team);
    const crew = sim.bots.find(b => b.soldier.team !== team && !b.soldier.vehicle);
    heli.addOccupant(crew.soldier, true);
    const bot = sim.bots.findLast(b => b.soldier.team === team && !b.soldier.vehicle);
    const s = bot.soldier;
    s.parachuting = false;
    const post = s.position.clone();
    heli.position.copy(s.position).add(new THREE.Vector3(0, 60, 70));
    heli.altitudeAGL = 60;
    sim.terrain.hasLineOfSight = () => true;
    sim.terrain.traceCover = () => null;
    for (const b of sim.bots) b.targetEnemy = null;
    s.points = 2000;
    bot.shopTimer = 0;
    bot._think(DT, sim);
    assert.equal(s.manpadsAmmo, 2, `${team} bot buys missiles`);
    const before = sim.projectiles.explosives.length;
    for (let i = 0; i < 90 && s.manpadsAmmo === 2; i++) {
      // Some bots start the match in the air; keep this one standing.
      bot.targetEnemy = null;
      s.onGround = true;
      s.parachuting = false;
      s.isSwimming = false;
      s.position.copy(post);
      sim.elapsed += DT;
      bot._engageAircraft(DT, sim);
    }
    assert.equal(s.manpadsAmmo, 1);
    assert.equal(sim.projectiles.explosives.length, before + 1);
    assert.ok(sim.projectiles.explosives.at(-1).homingTarget === heli);
    heli.removeOccupant(crew.soldier);
    bot._engageAircraft(DT, sim);
    assert.equal(s.manpadsRaised, false, 'lowers the launcher when the aircraft is gone');
  }
});

test('bots tire from the eighth kill of a life and recover after dying', t => {
  const sim = newMatch(t, { teamSize: 4 });
  for (const team of ['blue', 'red']) {
    const bot = sim.bots.find(b => b.soldier.team === team), s = bot.soldier;
    s.currentStreak = 7;
    assert.equal(bot.fatigue, 0);
    s.currentStreak = 8;
    const first = bot.fatigue;
    s.currentStreak = 11;
    assert.ok(first > 0 && bot.fatigue > first);
    s.currentStreak = 40;
    assert.equal(bot.fatigue, 1);
    s.die(null, 'Test', sim);
    assert.equal(bot.fatigue, 0);
  }
});

test('a bot flies the artillery spotter once, then hands the post over', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const station = sim.artillery.forTeam('red');
  const think = bot => {
    station.droneCooldown = 0;
    for (const b of sim.bots) b._headingToArtillery = false;
    bot.soldier.position.copy(station.computerPos);
    bot.soldier.parachuting = false;
    bot.soldier.onGround = true;
    bot.targetEnemy = bot.incoming = null;
    bot._think(DT, sim);
    return Boolean(station.operator);
  };
  // Squad roles keep some bots away from the post, so use the first that takes it.
  const bot = sim.bots.find(b => b.soldier.team === 'red' && !b.soldier.vehicle && think(b));
  assert.ok(bot, 'a bot takes the post');
  const drone = bot.soldier.activeDrone;
  assert.ok(drone.battery <= 80);
  sim.artillery.recall(drone);
  sim.artillery.update(DT);
  assert.ok(!station.operator);
  assert.ok(!think(bot), 'the same bot does not take it again');
});

test('the click that detonates a drone does not fire the rifle', t => {
  const sim = newMatch(t);
  const p = sim.player;
  const rounds = () => p.ammo[p.activeWeaponId];
  for (const quickTap of [false, true]) {
    p.fpvDrones = 1;
    advance(sim, 1, { keys: ['KeyQ'] });
    advance(sim, 20, {});
    assert.ok(p.activeDrone?.alive);
    const before = rounds();
    advance(sim, quickTap ? 1 : 30, { buttons: [0] });
    assert.equal(p.activeDrone, null);
    // A second click right after the blast is meant for the drone too.
    advance(sim, 1, {});
    advance(sim, 1, quickTap ? { buttons: [0] } : {});
    advance(sim, 15, {});
    assert.equal(rounds(), before);
    advance(sim, 3, { buttons: [0] });
    assert.ok(rounds() < before, 'a fresh click fires again');
    advance(sim, 15, {});
  }
});

test('hex inventory, flight and direct vs splash armor damage', t => {
  const sim = newMatch(t);
  const p = sim.player;
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team !== p.team);
  p.points = 3000;
  assert.ok(p.buyConsumable('fpv_drone'));
  assert.ok(p.buyConsumable('hex_drone'));
  assert.ok(p.buyConsumable('hex_drone'));
  assert.equal(p.buyConsumable('hex_drone'), false);
  for (let i = 0; i < 20 && p.equippedGearId !== 'hex'; i++) p.cycleWeapon(1);
  assert.equal(p.equippedGearId, 'hex');
  advance(sim, 1, { buttons: [0] });
  const hex = p.activeDrone;
  assert.equal(hex.rotors.length, 6);
  assert.equal(p.fpvDrones, 1);
  assert.equal(p.hexDrones, 1);
  hex.position.y += 40;
  hex.pitch = 0;
  for (let i = 0; i < 60; i++) {
    hex.inputForward = 1;
    sim.drones.update(DT, sim);
  }
  assert.ok(Math.abs(hex.velocity.length() - 21) < .1);
  hex.position.copy(tank.getCenter());
  hex.position.y += tank.hitRadius + 1;
  sim.drones.detonateDrone(hex, sim);
  assert.equal(tank.hp, tank.maxHp);
  assert.ok(tank.armor < tank.maxArmor);
  tank.armor = tank.maxArmor;
  sim._useInfantryEquipment('hex');
  p.activeDrone.position.copy(tank.getCenter());
  sim.drones.detonateDrone(p.activeDrone, sim);
  assert.equal(tank.armor, 0);
  assert.ok(Math.abs(tank.hp - 198.5) < 0.5);
});

test('sprint rig reaches both ankle targets and extends each thigh behind the hip', () => {
  const model = CHARACTER_MODELS.soldier;
  const rig = model.buildRig({ primary: 1, dark: 1, accent: 1 });
  const state = { animPhase: 0, pitch: 0, velY: 0, onGround: true,
    sprinting: true, moveRatio: 1.4, localForward: 1.4 };
  const extended = new Set(), planted = new Set();
  for (let i = 0; i < 240; i++) {
    model.motionProfile.animate(rig, state, 1 / 120);
    if (i < 120) continue;
    rig.root.updateMatrixWorld(true);
    for (const side of ['left', 'right']) {
      const ankle = rig[side + 'Foot'].getWorldPosition(new THREE.Vector3());
      assert.ok(ankle.distanceTo(rig.gait[side + 'Boot'].pos) < .001);
      assert.ok(ankle.y >= .092);
      if (ankle.y < .094) planted.add(side);
      if (rig[side + 'Leg'].rotation.x > .15) extended.add(side);
      assert.ok(rig[side + 'Knee'].rotation.x > 0);
    }
  }
  assert.equal(planted.size, 2);
  assert.equal(extended.size, 2);
});

test('ground effects recycle buffers and simplify distant hits', t => {
  const scene = new THREE.Scene();
  const fx = makeTestEffects(t, scene);
  const terrain = { getHeight: x => x * .1, getSurfaceAt: () => 'dirt', mapDef: {} };
  fx.setAtmosphere(terrain);
  fx.eye = new THREE.Vector3();
  const pos = new THREE.Vector3(0, 20, 0);
  fx.spawnExplosion(pos, 8);
  pos.set(0, 0, 0);
  const size = scene.children.length;
  const buffer = fx._pPos;
  for (let i = 0; i < 10000; i++) fx.spawnSurfaceEffect(pos, 'dirt', true);
  for (let i = 0; i < 100; i++) fx.spawnExplosion(pos, 8);
  fx.update(.016);
  assert.equal(scene.children.length, size);
  assert.equal(fx._pPos, buffer);
  assert.equal(fx._particleMesh.count, fx._pLife.filter(life => life > 0).length);
  fx.update(10);
  assert.equal(fx._particleMesh.count, 0);
  const cursor = fx._pCursor, puff = fx._puffCursor;
  pos.z = 90;
  fx.spawnSurfaceEffect(pos, 'dirt', true);
  assert.equal(fx._pCursor, cursor);
  assert.notEqual(fx._puffCursor, puff);
  pos.z = 200;
  const distant = fx._puffCursor;
  fx.spawnSurfaceEffect(pos, 'dirt', true);
  assert.equal(fx._puffCursor, distant);
  fx.clear();
});

test('fast shell excavates walkable cover matching the rendered triangles and replica', t => {
  const sim = newMatch(t, { mapId: 'rolling_hills' });
  const ground = sim.terrain;
  ground._buildTerrainMesh();
  const field = ground.craters;
  const y = ground.getHeight(30, 20);
  const target = new THREE.Vector3(30, y + 1.2, 20);
  const shooter = new THREE.Vector3(30, ground.getHeight(30, 32) + 1.6, 32);
  assert.ok(ground.hasLineOfSight(shooter, target));
  field.dig(new THREE.Vector3(30, y + 30, 20), 10.5);
  assert.equal(field.revision, 0);
  sim.projectiles.spawnExplosive({
    origin: new THREE.Vector3(30, y + 6, 20), velocity: new THREE.Vector3(0, -1500, 0),
    owner: sim.player, antiArmor: true, shape: 'shell', damage: 100,
    blastRadius: 10.5, gravity: 9.81, explodeOnImpact: true, radius: .17,
  });
  sim.projectiles.update(DT, sim);
  assert.equal(sim.projectiles.explosives.length, 0);
  assert.equal(field.revision, 1);
  const floor = ground.getStandingHeight(30, 20, y);
  assert.ok(floor < y - 1.6);
  target.y = floor + 1.2;
  assert.equal(ground.hasLineOfSight(shooter, target), false);
  const replica = newMatch(t, { mapId: 'rolling_hills' }).terrain;
  replica.craters.sync(field.revision, JSON.parse(JSON.stringify(field.entries)));
  const mesh = ground.group.children.find(m => m.geometry === field.geo);
  for (let i = -10; i <= 10; i++) {
    const x = 30 + i * .412, z = 20.017;
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObjects([ground.groundMesh, mesh])[0];
    assert.ok(Math.abs(ground.getHeight(x, z) - hit.point.y) < .001);
    assert.equal(replica.getHeight(x, z), ground.getHeight(x, z));
  }
  // A long simulation step must catch the rising rim even with both ends above ground.
  const start = new THREE.Vector3(30, floor + .6, 20);
  const shell = { pos: start.clone().add(new THREE.Vector3(0, 2, 12)), shape: 'shell',
    owner: sim.player, radius: .17 };
  assert.equal(sim.projectiles._armorProjectileContact(shell, start, sim), 'impact');
  assert.ok(shell.pos.z < 24);
  const positions = field.geo.attributes.position.array;
  const singleDepth = ground.getHeight(45, 20);
  field.dig(new THREE.Vector3(45, singleDepth, 20), 10.5);
  const afterOne = ground.getHeight(45, 20);
  field.dig(new THREE.Vector3(45, afterOne, 20), 10.5);
  const afterTwo = ground.getHeight(45, 20);
  assert.ok(afterTwo < afterOne - 1.1, 'stacked craters must dig deeper than a single crater');
  for (let i = 0; i < 118; i++) {
    const x = 45 + (i % 8) * .1;
    field.dig(new THREE.Vector3(x, ground.getHeight(x, 20), 20), 10.5);
  }
  assert.ok(field.entries.length < 60, 'a saturated hole stops adding craters');
  assert.ok(ground.getHeight(45, 20) > singleDepth - 4.2, 'repeated hits never dig a pit nobody can leave');
  assert.ok(field.used <= field.capacity && field.geo.drawRange.count <= field.geo.index.count);
  assert.equal(field.geo.attributes.position.array, positions);
  assert.ok(ground.getHeight(30, 20) < y - 1.5);
  replica.craters.sync(field.revision, field.entries);
  assert.equal(replica.getHeight(30, 20), ground.getHeight(30, 20));
  assert.equal(replica.getHeight(45, 20), ground.getHeight(45, 20));
});

test('Q prefers the standard quad, then launches the heavy hex', t => {
  const sim = newMatch(t);
  const p = sim.player;
  p.fpvDrones = p.hexDrones = 1;
  p.equippedGearId = 'hex';
  advance(sim, 1, { keys: ['KeyQ'] });
  assert.equal(p.activeDrone.kind, 'quad_fpv');
  assert.equal(p.hexDrones, 1);
  sim.drones.clear();
  advance(sim, 1);
  advance(sim, 1, { keys: ['KeyQ'] });
  assert.equal(p.activeDrone.kind, 'hex_fpv');
});

test('slide after releasing shift and display a grenade in hand and in flight', t => {
  const sim = newMatch(t);
  const p = sim.player;
  p.spawnAt(sim.terrain.blueBase.clone());
  for (let i = 0; i < 13; i++) p.update(DT, { z: 1, sprint: true }, sim.terrain, sim);
  for (let i = 0; i < 5; i++) p.update(DT, { z: 1 }, sim.terrain, sim);
  assert.equal(p.isSprinting, false);
  p.update(DT, { z: 1, crouch: true }, sim.terrain, sim);
  assert.ok(p.slideTimer > .6);
  p.equippedGearId = 'frag';
  p.update(DT, {}, sim.terrain, sim);
  assert.ok(p.rig.heldGrenade.visible && !p.weaponMesh.visible);
  assert.ok(p.throwGrenade(new THREE.Vector3(0, 0, 1), sim));
  assert.equal(sim.projectiles.explosives.at(-1).mesh.name, 'Fragmentation grenade');
  p.grenadeCooldown = 0;
  p.stickyGrenades = 1;
  assert.ok(p.throwStickyGrenade(new THREE.Vector3(0, 0, 1), sim));
  assert.equal(sim.projectiles.explosives.at(-1).mesh.name, 'Magnetic grenade');
});

test('technical tracks the sight on a slope and reloads after the last round', t => {
  const sim = newMatch(t);
  const jeep = sim.vehicles.find(v => v.type === 'jeep');
  assert.ok(jeep.addOccupant(sim.player, false));
  jeep.mesh.rotation.set(.2, .4, -.15);
  const target = jeep.getTurretEyePos().add(new THREE.Vector3(28, 4, 26));
  let shot;
  sim.projectiles.fireHitscan = data => { shot = data; };
  jeep.setTurretAim(target);
  jeep.machineGunAmmo = 1;
  assert.ok(jeep.fireMountedGun(sim.player, sim));
  assert.ok(shot.direction.angleTo(target.sub(shot.origin)) < .00001);
  assert.equal(jeep.machineGunAmmo, 0);
  assert.ok(!jeep.fireMountedGun(sim.player, sim));
  jeep.setTurretAim(jeep.getTurretEyePos().add(new THREE.Vector3(1, 50, 0)));
  assert.ok(jeep.turretPitch <= Math.PI / 6);
  assert.ok(jeep.turretPitchGroup.getWorldDirection(new THREE.Vector3()).y <= .50001);
  for (let i = 0; i < 110; i++) jeep.update(DT, sim.terrain, sim);
  assert.equal(jeep.machineGunAmmo, 120);
});

test('tank and pickup hulls separate without stopping vehicles moving apart', t => {
  const sim = newMatch(t);
  const tank = sim.vehicles.find(v => v.type === 'tank');
  const truck = sim.vehicles.find(v => v.type === 'jeep');
  tank.position.copy(sim.terrain.blueBase);
  truck.position.copy(tank.position);
  tank.yaw = truck.yaw = 0;
  truck.position.z += 5;
  truck.speed = -10;
  resolveVehicleContacts([tank, truck], sim.terrain);
  assert.ok(truck.position.z - tank.position.z >= 6.11);
  assert.equal(Math.abs(truck.speed), 0);
  truck.speed = 10;
  truck.position.z -= .25;
  resolveVehicleContacts([tank, truck], sim.terrain);
  assert.equal(truck.speed, 10);
});

test('bot tanks hold a firing position and back off at close range', t => {
  const sim = newMatch(t);
  const bot = sim.bots.find(b => b.soldier.team !== sim.player.team);
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === bot.soldier.team);
  const enemy = sim.vehicles.find(v => v.type === 'tank' && v.team === sim.player.team);
  assert.ok(tank.addOccupant(bot.soldier));
  assert.ok(enemy.addOccupant(sim.player));
  tank.position.copy(sim.terrain.blueBase);
  tank.yaw = 0;
  enemy.position.copy(tank.position);
  enemy.position.z += 62;
  sim.terrain.hasLineOfSight = () => true;
  sim.terrain.findHitObstacle = () => null;
  sim.vehicles = [tank, enemy];
  bot._updateInTank(DT, sim);
  assert.ok(tank.brake && !tank.driveThrottle);
  enemy.position.z -= 40;
  bot._updateInTank(DT, sim);
  assert.ok(tank.driveThrottle < 0);
});

test('auto-lock waits for a click and preserves a heavy drone lock for two shots', t => {
  const sim = newMatch(t);
  const p = sim.player;
  const field = sim.terrain.airfields.blue;
  p.spawnAt(p.position.clone().set(field.x, field.y, field.z));
  p.manpadsAmmo = 2;
  p.equippedGearId = 'manpads';
  const other = sim.soldiers.find(s => s.team !== p.team);
  const d = sim.drones.launchDrone(other, 0, 0, false, 'hex_fpv');
  const eye = p.getEyeWorldPosition();
  d.position.copy(eye).add(new THREE.Vector3(0, 45, 18));
  const aim = d.position.clone().sub(eye).normalize();
  for (let i = 0; i < 40; i++) p.trackManpads(DT, aim, sim);
  assert.equal(p.manpadsLock, 1);
  assert.equal(p.manpadsAmmo, 2);
  assert.ok(p.trackManpads(DT, aim, sim, true));
  assert.ok(p.trackManpads(DT, aim, sim, true));
  assert.equal(sim.projectiles.explosives.filter(e => e.homingTarget === d).length, 2);
  assert.ok(p.manpadsCooldown > 0);
  let amount;
  sim.hud.spawnDamageNumber = (_, n) => { amount = n; };
  sim.drones.damageDrone(d, 15, p, 'Rifle', sim);
  assert.equal(amount, 15);
});

test('intercepting an armed drone detonates its warhead once and awards the shoot-down', t => {
  const sim = newMatch(t);
  const shooter = sim.player, pilot = sim.soldiers.find(s => s.team !== shooter.team);
  const drone = sim.drones.launchDrone(pilot, 0, 0, false, 'hex_fpv');
  const hit = [], sounds = [], craters = [];
  sim.effects.spawnExplosion = (_, radius) => hit.push(radius);
  sim.sound.playWorldExplosion = (_, radius) => sounds.push(radius);
  sim.terrain.craters.dig = (_, radius) => craters.push(radius);
  drone.position.copy(shooter.position).y += .8;
  const points = shooter.points;
  let damage = 0;
  shooter.takeDamage = amount => { damage += amount; };
  sim.drones.damageDrone(drone, drone.hp, shooter, 'Rifle', sim);
  sim.drones.damageDrone(drone, 100, shooter, 'Rifle', sim);
  assert.deepEqual(hit, [7]);
  assert.deepEqual(sounds, hit);
  assert.deepEqual(craters, hit);
  assert.ok(damage > 0);
  assert.equal(shooter.points, points + 75);
});

test('player takes over a bot tank and both rear seats are exposed', t => {
  const sim = newMatch(t, { teamSize: 4 });
  const p = sim.player;
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === p.team);
  const allies = sim.soldiers.filter(s => s.team === p.team && s !== p);
  for (const a of allies) assert.ok(tank.addOccupant(a));
  p.spawnAt(tank.position.clone());
  assert.equal(sim.findNearestEnterableVehicle(p), tank);
  assert.ok(tank.addOccupant(p));
  assert.equal(tank.occupants[0], p);
  assert.equal(allies[0].vehicle, null);
  for (const s of allies.slice(1)) {
    s.update(DT, {}, sim.terrain, sim);
    assert.ok(s.rig.root.visible);
    assert.ok(tank.mesh.worldToLocal(s.position.clone()).z < -2);
  }
  assert.ok(allies[1].position.distanceTo(allies[2].position) > 2);
});

test('pilot death triggers a spinning descent, impact damage and a single dust burst', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const h = sim.vehicles.find(v => v.type === 'helicopter');
  const p = sim.player;
  h.addOccupant(p);
  h.position.set(20, sim.terrain.getHeight(20, 20) + 34, 20);
  h.altitudeAGL = 34;
  const hp = h.hp + h.armor, yaw = h.yaw;
  let clouds = 0;
  sim.effects.spawnSurfaceEffect = (_, kind) => { if (kind === 'crash') clouds++; };
  p.die(null, 'Crash test', sim);
  assert.ok(h.uncontrolled);
  for (let i = 0; i < 120 && h.alive; i++) h.update(DT, sim.terrain, sim);
  assert.ok(!h.uncontrolled && h.yaw !== yaw);
  assert.ok(h.hp + h.armor < hp);
  assert.equal(clouds, 1);
});

test('fallen models recycle the oldest body across both teams', t => {
  const sim = newMatch(t);
  const bodies = new FallenSoldiers(sim.scene);
  for (let i = 0; i < 520; i++) bodies.add(sim.player.position, i, i % 3 ? 'red' : 'blue', sim.terrain);
  assert.equal(bodies.batches.reduce((n, b) => n + b.count, 0), 400);
  assert.equal(bodies.batches.length, 2);
  bodies.clear();
});

test('drone look eases in and a direct fixed wing hit destroys an armored tank', t => {
  const sim = newMatch(t);
  const p = sim.player;
  const d = sim.drones.launchDeltaKamikaze(p, sim.terrain.airfields[p.team]);
  d.preLaunchTime = 0;
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team !== p.team);
  const yaw = d.yaw;
  sim.drones.applyPlayerLook(d, 100, 0);
  assert.equal(d.yaw, yaw);
  sim.drones.update(DT, sim);
  assert.ok(d.yaw < yaw && d.yaw > yaw - .08);
  d.position.copy(tank.getCenter());
  sim.drones.detonateDrone(d, sim);
  assert.ok(!tank.alive);
});

test('Y equips the launcher and two distinct clicks fire at a fixed wing without holding aim', t => {
  const sim = newMatch(t);
  sim.bots = [];
  const p = sim.player;
  const field = sim.terrain.airfields.blue;
  p.spawnAt(p.position.clone().set(field.x, field.y, field.z));
  p.manpadsAmmo = 2;
  const enemy = sim.soldiers.find(s => s.team !== p.team);
  const drone = sim.drones.launchDeltaKamikaze(enemy, sim.terrain.airfields[enemy.team]);
  sim.cameraRig.yaw = 0;
  sim.cameraRig.pitch = .65;
  drone.position.copy(p.getEyeWorldPosition()).addScaledVector(sim.cameraRig.getForwardVector(), 80);
  drone.yaw = 0;
  drone.pitch = .65;
  drone.velocity.set(0, 0, 0);
  advance(sim, 1, { keys: ['KeyY'] });
  advance(sim, 38);
  assert.equal(p.manpadsTarget, drone);
  assert.equal(p.manpadsLock, 1);
  assert.equal(p.manpadsAmmo, 2);
  advance(sim, 2, { buttons: [0] });
  assert.equal(p.manpadsAmmo, 1);
  advance(sim, 1);
  advance(sim, 1, { buttons: [0] });
  assert.equal(p.manpadsAmmo, 0);
});

test('minigun converges on a close drone under the reticle in both camera modes', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const p = sim.player;
  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === p.team);
  heli.addOccupant(p);
  heli.position.set(20, 62, 20);
  heli.mesh.position.copy(heli.position);
  heli.mesh.quaternion.identity();
  const enemy = sim.soldiers.find(s => s.team !== p.team);
  const drone = sim.drones.launchDrone(enemy, 0, 0);
  drone.position.set(24, 61, 43);
  for (const mode of ['free', 'hover']) {
    heli.flightState = mode;
    sim.camera.position.set(20, mode === 'hover' ? 60 : 64, 21);
    sim.camera.lookAt(drone.position);
    const hp = drone.hp;
    heli.fireMinigun(.07, sim);
    assert.ok(drone.hp < hp);
  }
});

test('airborne drone collisions break both control links', t => {
  const sim = newMatch(t);
  const enemy = sim.soldiers.find(s => s.team !== sim.player.team);
  const a = sim.drones.launchDrone(sim.player, 0, 0);
  const b = sim.drones.launchDeltaKamikaze(enemy, sim.terrain.airfields[enemy.team]);
  b.preLaunchTime = 0;
  a.position.set(0, 48, 0);
  b.position.set(0, 48, 1);
  sim.drones.update(DT, sim);
  assert.equal(sim.drones.drones.length, 0);
  assert.ok(!a.alive && !b.alive && !enemy.activeDrone && !sim.player.activeDrone);
});

test('stationary friendly landing restores gun and ordnance without changing selection', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === sim.player.team);
  heli.addOccupant(sim.player);
  heli.applyLoadout(['rockets', 'strafe_rockets']);
  heli.stores.activeSlot = 1;
  const full = heli.minigunAmmo;
  heli.minigunAmmo = heli.stores.ammo.strafe_rockets = 0;
  heli.velocity.setScalar(0);
  heli.position.copy(sim.terrain.redBase);
  heli._rearm(3, sim.terrain, heli.position.y);
  assert.equal(heli.minigunAmmo, 0);
  heli.position.copy(sim.terrain.blueBase);
  heli._rearm(3, sim.terrain, heli.position.y - 2);
  assert.equal(heli.minigunAmmo, 0);
  for (let i = 0; i < 65; i++) heli.update(DT, sim.terrain, sim);
  assert.equal(heli.minigunAmmo, full);
  assert.equal(heli.stores.selected, 'strafe_rockets');
  assert.equal(heli.stores.ammo.strafe_rockets, 24);
});

test('direct main gun hit destroys a fully armored enemy helicopter', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team !== sim.player.team);
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === sim.player.team);
  tank.addOccupant(sim.player);
  tank.fireCannon(sim, heli.getCenter());
  const shell = sim.projectiles.explosives.at(-1);
  shell.pos.copy(heli.getCenter());
  shell.directVehicle = heli;
  sim.projectiles._detonate(shell, sim);
  assert.equal(heli.alive, false);
});

test('infantry batches follow animated joints and drop hidden soldiers', t => {
  const sim = newMatch(t);
  const s = sim.soldiers.find(s => !s.isPlayer);
  const batches = new InfantryBatches(sim.scene);
  batches.prepare(s);
  sim.scene.updateMatrixWorld();
  batches.update([s], sim.camera, true);
  const [{ node, mesh, crowd }] = batches.bindings.get(s.rig.visual);
  assert.equal(mesh.count, 1);
  assert.ok(node.matrixWorld.elements.every((n, i) => Math.abs(crowd.poses[i] - n) < .0001));
  s.rig.root.visible = false;
  batches.update([s], sim.camera, true);
  assert.equal(mesh.count, 0);
  batches.clear();
  assert.equal(mesh.parent, null);
});

test('Ctrl+D cancels the bookmark shortcut only during play and still strafes', t => {
  globalThis.window = globalThis.document = { addEventListener() {} };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const input = new InputManager({});
  let blocked = 0;
  const event = { code: 'KeyD', ctrlKey: true, preventDefault() { blocked++; } };
  input._onKeyDown(event);
  assert.equal(blocked, 0);
  input._onKeyUp(event);
  input.pointerLockEnabled = true;
  input._onKeyDown(event);
  assert.equal(blocked, 1);
  assert.ok(input.isDown('KeyD'));
  input._onBlur();
  assert.ok(!input.isDown('KeyD') && !input.wasPressed('KeyD'));
});

test('either Shift key toggles sprint once, including after a stop and cooldown', t => {
  const sim = newMatch(t), p = sim.player;
  sim.bots.length = 0;
  advance(sim, 6, { keys: ['ShiftLeft', 'KeyW'] });
  assert.ok(p.sprintToggled && p.isSprinting);
  advance(sim, 2);
  assert.ok(p.sprintToggled && !p.isSprinting);
  advance(sim, 6, { keys: ['KeyW'] });
  assert.ok(p.isSprinting);
  p.sprintStamina = .002;
  advance(sim, 1, { keys: ['KeyW'] });
  assert.ok(!p.isSprinting && p.sprintCooldown > 0);
  advance(sim, 88, { keys: ['KeyW'] });
  assert.ok(p.isSprinting && p.sprintStamina > .85);
  advance(sim, 3, { keys: ['ShiftRight', 'KeyW'] });
  assert.ok(!p.sprintToggled && !p.isSprinting);
});

test('tank sight, barrel and shell limits follow the hull through uphill, downhill and lateral aim', t => {
  const sim = newMatch(t);
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === sim.player.team);
  tank.addOccupant(sim.player);
  tank.yaw = 0;
  const slope = .21;
  tank.mesh.rotation.set(-slope, 0, 0);
  for (const yaw of [0, Math.PI, Math.PI / 2]) {
    for (const limit of [.33, -.43]) {
      tank.turretYaw = yaw;
      tank.gunPitch = tank.setTurretAim(yaw, Math.sign(limit));
      tank._syncMesh();
      const aim = tank.getAimDirection();
      const expectedY = Math.sin(limit) * Math.cos(slope) + Math.cos(limit) * Math.cos(yaw) * Math.sin(slope);
      assert.ok(Math.abs(aim.y - expectedY) < 1e-6);
      assert.ok(tank.aimAtDirection(aim));
      assert.ok(Math.abs(tank.targetGunPitch - limit) < 1e-6);
      const origin = tank.barrel.localToWorld(new THREE.Vector3(0, 0, 4.36));
      const beyond = new THREE.Vector3().setFromSphericalCoords(100, Math.PI / 2 - 2 * limit, yaw)
        .applyQuaternion(tank.mesh.quaternion);
      tank.cannonCooldown = 0;
      tank.fireCannon(sim, origin.add(beyond));
      const shell = sim.projectiles.explosives.at(-1);
      assert.ok(shell.vel.clone().normalize().distanceTo(aim) < 1e-6);
    }
  }
});

test('Ctrl+W keeps forward input, guards tab closure and releases fullscreen W on pause', async t => {
  const events = {};
  globalThis.window = globalThis.document = { addEventListener(name, cb) { events[name] = cb; } };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => {
    delete globalThis.window; delete globalThis.document;
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else delete globalThis.navigator;
  });
  const locks = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    keyboard: { async lock(keys) { locks.push(keys); }, unlock() { locks.push(null); } },
  } });
  const input = new InputManager({});
  input.pointerLockEnabled = true;
  document.pointerLockElement = input.canvas;
  events.pointerlockchange();
  events.keydown({ code: 'ControlLeft' });
  let prevented = 0;
  const event = { ctrlKey: true, code: 'KeyW', preventDefault() { prevented++; } };
  events.keydown(event);
  events.beforeunload(event);
  assert.equal(prevented, 2);
  assert.ok(input.isDown('KeyW'));
  events.keyup({ code: 'ControlLeft' });
  events.beforeunload(event);
  assert.equal(prevented, 2);
  document.fullscreenElement = {};
  events.fullscreenchange();
  document.pointerLockElement = null;
  events.pointerlockchange();
  assert.deepEqual(locks, [['KeyW'], null]);
});

test('helicopter FLIR +10 deg gimbal with backpedal tilt, Shift A2A missiles, level tank camera and spawn cooldowns', t => {
  const sim = newMatch(t, { teamSize: 10 });
  sim.bots = [];
  assert.equal(sim.settings.shakeScale, 0.15);

  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'blue');
  assert.equal(heli.stores.aamAmmo, 3);
  assert.deepEqual(heli.stores.loadout, ['rockets', 'strafe_rockets']);

  heli.addOccupant(sim.player);
  heli.position.y += 28;
  heli.altitudeAGL = 28;
  heli.enterHover();
  heli.visualPitch = 0;
  heli.turretYaw = heli.yaw;

  // Level hover restricts FLIR upward look to ~+10 deg
  heli.applyLook(0, -5000, 1, 1, false);
  heli.update(DT, sim.terrain, sim);
  assert.ok(Math.abs((heli.turretPitch * 180) / Math.PI - 10) < 1.2);

  // Backpedaling pitches nose up and unlocks significant forward FLIR elevation
  for (let i = 0; i < 45; i++) {
    heli.setFlightInput(-1, 0, 0);
    heli.applyLook(0, -800, 1, 1, false);
    heli.update(DT, sim.terrain, sim);
  }
  assert.ok((heli.turretPitch * 180) / Math.PI > 28);

  // Free flight leans the nose about 9 degrees into forward and backward travel
  for (const input of [1, -1]) {
    heli.exitGunnerMode(sim);
    heli.position.y = 90;
    heli.pitch = heli.targetPitch = heli.visualPitch = 0;
    for (let i = 0; i < 120; i++) {
      heli.setFlightInput(input, 0, 0);
      heli.update(DT, sim.terrain, sim);
    }
    const lean = (heli.visualPitch * 180) / Math.PI * input;
    assert.ok(lean > 8 && lean < 10.5, `lean ${lean}`);
  }

  // Shift launches built-in wingtip A2A missile
  advance(sim, 1, { keys: ['ShiftLeft'] });
  assert.equal(heli.stores.aamAmmo, 2);

  // Tank camera stays level to horizon even on tilted terrain
  heli.removeOccupant(sim.player, sim);
  sim.player.parachuting = false;
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'blue');
  tank.addOccupant(sim.player);
  tank.mesh.rotation.set(-0.35, tank.yaw, 0.15);
  sim.cameraRig.yaw = tank.yaw;
  sim.cameraRig.pitch = 0;
  sim.cameraRig.update(DT, sim.player, sim.terrain, false);
  const camDir = new THREE.Vector3();
  sim.camera.getWorldDirection(camDir);
  assert.ok(Math.abs(camDir.y) < 0.025);

  // Destroying a vehicle produces an active spawn pad cooldown entry
  tank.removeOccupant(sim.player, sim);
  const redTank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'red');
  redTank.destroy(sim.player, 'Test', sim);
  sim.fleet.update(0.5);
  const cd = sim.fleet.getPadCooldowns().find(entry => entry.key === 'red_tank');
  assert.ok(cd && cd.remaining > 0);
});

test('tank has coasting momentum, slower uphill climb, suspension lag, and Ctrl camera recenter', t => {
  const sim = newMatch(t);
  sim.bots = [];
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'blue');
  tank.addOccupant(sim.player);

  // Build up flat speed then release throttle: tank should carry momentum instead of stopping instantly
  for (let i = 0; i < 60; i++) {
    tank.setDriveInput(1, 0, false);
    tank.update(DT, sim.terrain, sim);
  }
  const cruiseSpeed = tank.speed;
  assert.ok(cruiseSpeed > 6 && cruiseSpeed <= 14.5);
  for (let i = 0; i < 15; i++) {
    tank.setDriveInput(0, 0, false);
    tank.update(DT, sim.terrain, sim);
  }
  assert.ok(tank.speed > cruiseSpeed * 0.55);

  // Vertical suspension does not snap instantly when ground drops below the hull
  const dropStartY = tank.position.y + 1.2;
  tank.position.y = dropStartY;
  tank.verticalVelocity = 0;
  tank.update(DT, sim.terrain, sim);
  assert.ok(tank.position.y > dropStartY - 0.15);

  // Ctrl while driving tank snaps camera orientation back to default hull forward
  sim.cameraRig.yaw = tank.yaw + 1.4;
  sim.cameraRig.pitch = 0.35;
  advance(sim, 1, { keys: ['ControlLeft'] });
  assert.ok(Math.abs(sim.cameraRig.yaw - tank.yaw) < 0.02);
  assert.ok(Math.abs(sim.cameraRig.pitch - (-0.09)) < 0.02);
});

test('vehicle gravity/jump, water stall depths, buoyancy, swimming, gunboat front seat, armory spawn, and hitscan sniper', t => {
  const sim = newMatch(t, { teamSize: 10 });
  sim.bots = [];
  const { terrain, player } = sim;

  // Sniper is instant hitscan with zero bullet travel lag
  assert.equal(WEAPONS.sniper.kind, 'hitscan');

  // Player spawns inside the sunken Field Armory store bunker and can open store with E
  assert.ok(terrain.isInsideArmory(player));
  const armory = terrain.getArmoryRoom('blue');
  assert.ok(armory.y <= terrain.airfields.blue.y - 3.0);
  advance(sim, 1, { keys: ['KeyE'] });
  assert.equal(sim.shopOpen, true);
  sim.toggleShop(false);

  // Respawn countdown continues ticking while the store is open after death
  player.die(null, 'Test', sim);
  sim.toggleShop(true);
  assert.equal(sim.shopOpen, true);
  const timerBefore = player.respawnTimer;
  advance(sim, 30);
  assert.ok(player.respawnTimer < timerBefore - 0.3);
  sim.toggleShop(false);
  sim.respawnSoldier(player);

  // Jeep vs Tank water stall depth & buoyancy: jeep stalls shallower and floats; tank has deeper max depth and sinks
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'blue');
  const jeep = sim.vehicles.find(v => v.type === 'jeep' && v.team === 'blue');
  assert.ok(tank.maxWaterDepth > jeep.maxWaterDepth);

  const waterY = terrain.getWaterLevel();
  const origGetHeight = terrain.getHeight.bind(terrain);
  // 1.5m deep water: stalls & floats jeep, does NOT stall tank!
  terrain.getHeight = () => waterY - 1.5;
  jeep.addOccupant(player);
  jeep.position.set(0, waterY - 1.4, 0);
  for (let i = 0; i < 60; i++) { jeep.setDriveInput(1, 0, false); jeep.update(DT, terrain, sim); }
  assert.equal(jeep.stalled, true);
  assert.equal(jeep.floating, true);
  assert.ok(jeep.position.y > waterY - 0.85);
  jeep.removeOccupant(player, sim);

  tank.addOccupant(player);
  tank.position.set(0, waterY - 1.45, 0);
  for (let i = 0; i < 60; i++) { tank.setDriveInput(1, 0, false); tank.update(DT, terrain, sim); }
  assert.equal(tank.stalled, false);
  assert.equal(tank.floating, false);

  // 2.4m deep water: tank stalls and exiting floats player up toward surface
  terrain.getHeight = () => waterY - 2.4;
  tank.position.set(0, waterY - 2.35, 0);
  for (let i = 0; i < 60; i++) { tank.setDriveInput(1, 0, false); tank.update(DT, terrain, sim); }
  assert.equal(tank.stalled, true);
  tank.removeOccupant(player, sim);
  const exitY = player.position.y;
  for (let i = 0; i < 60; i++) player.update(DT, { x: 0, z: 0 }, terrain, sim);
  assert.equal(player.isSwimming, true);
  assert.ok(player.position.y > exitY + 0.35);

  // Gunboat always boards front helm seat (0) by default even from aft, and damages swimmers on ram
  terrain.getHeight = origGetHeight;
  const boat = sim.vehicles.find(v => v.type === 'gunboat' && v.team === 'blue');
  player.position.copy(boat.position);
  player.position.z -= 2.4;
  player.isSwimming = false;
  advance(sim, 1, { keys: ['KeyE'] });
  assert.equal(player.vehicle, boat);
  assert.equal(player.seatIndex, 0);
});

test('32v32 dynamic fleet scaling, dual pads, 10s solo reserve, 45 deg/s tank slew, Coastal Battery roof, strict store, delta vehicle priority & gunboat AA', t => {
  // 1. Dynamic fleet scaling: 5v5 tanks only (no helis) -> 32v32 2x tanks, 2x helis, 2x jeeps, 2x boats, 2x SAMs
  const sim5 = newMatch(t, { teamSize: 5, modeId: 'tdm' });
  assert.equal(sim5.vehicles.filter(v => v.type === 'tank' && v.team === 'blue').length, 2);
  assert.equal(sim5.vehicles.filter(v => v.type === 'helicopter').length, 0);

  const sim32 = newMatch(t, { teamSize: 32, modeId: 'tdm', mapId: 'pacific_island' });
  assert.equal(sim32.soldiers.length, 64);
  for (const team of ['blue', 'red']) {
    for (const kind of ['tank', 'heli', 'jeep', 'boat', 'sam']) {
      assert.equal(sim32.vehicles.filter(v => v.fleetClass === kind && v.team === team).length, 2, `${team} 2x ${kind}`);
    }
  }
  // Wider helibase with 2 distinct helipads & 2 distinct tank pads
  assert.equal(sim32.terrain.airfields.blue.spawns.length, 2);
  assert.ok(sim32.terrain.getHelipadPos('blue', 0).distanceTo(sim32.terrain.getHelipadPos('blue', 1)) > 14);
  assert.ok(sim32.terrain.getTankPadPos('blue', 0).distanceTo(sim32.terrain.getTankPadPos('blue', 1)) > 8);

  // 2. Solo 10s friendly bot avoidance of Tank #1 & Heli #1 (padSlot 0)
  const blueBot = sim32.bots.find(b => b.soldier.team === 'blue');
  const blueTank0 = sim32.vehicles.find(v => v.type === 'tank' && v.team === 'blue' && v.padSlot === 0);
  const blueHeli0 = sim32.vehicles.find(v => v.type === 'helicopter' && v.team === 'blue' && v.padSlot === 0);
  sim32.elapsed = 3;
  blueBot.soldier.position.copy(blueTank0.position);
  blueBot.soldier.position.x += 2;
  assert.notEqual(blueBot._considerVehicles(sim32)?.veh, blueTank0);
  blueBot.soldier.position.copy(blueHeli0.position);
  blueBot.soldier.position.x += 2;
  blueBot.vehicleRole = 'heli';
  assert.notEqual(blueBot._considerVehicles(sim32)?.veh, blueHeli0);

  // 3. Coastal Battery roof never lets soldiers fall through
  const battery = sim32.terrain.structureSites.find(s => s.name === 'Coastal Battery');
  assert.ok(battery);
  const p = sim32.player;
  p.spawnAt(new THREE.Vector3(battery.x + 3.0, battery.y + 4.05, battery.z - 5.5));
  for (let i = 0; i < 45; i++) {
    p.update(DT, { x: 0, z: 0.7, jump: i === 6, crouch: i > 20 && i < 28 }, sim32.terrain, sim32);
    assert.ok(p.position.y >= battery.y + 3.98, `Coastal Battery roof held player at step ${i}: y=${p.position.y}`);
  }

  // 4. Strict store-only buying: blocked outside armory while alive, allowed inside armory or while dead
  p.spawnAt(new THREE.Vector3(sim32.terrain.blueBase.x, sim32.terrain.blueBase.y, sim32.terrain.blueBase.z));
  assert.equal(sim32.canUseShop(p), false);
  sim32.toggleShop(true);
  assert.equal(sim32.shopOpen, false);
  const armory = sim32.terrain.getArmoryRoom('blue');
  p.spawnAt(new THREE.Vector3(armory.x, armory.y + 0.12, armory.z));
  assert.equal(sim32.canUseShop(p), true);
  p.die(null, 'Test', sim32);
  assert.equal(sim32.canUseShop(p), true);
  sim32.respawnSoldier(p);

  // 5. Tank turret slews toward crosshair at 1.5x faster rate (67.5 deg/s)
  sim32.bots = [];
  blueTank0.addOccupant(p);
  blueTank0.turretYaw = 0;
  blueTank0.targetTurretYaw = Math.PI / 2;
  blueTank0.update(1.0, sim32.terrain, sim32);
  assert.ok(Math.abs(blueTank0.turretYaw - (Math.PI / 4) * 1.5) < 0.03, `Expected ~67.5 deg slew in 1s, got ${blueTank0.turretYaw}`);
  blueTank0.removeOccupant(p, sim32);

  // 6. Fixed-wing kamikaze CPU drone strictly prioritizes enemy vehicle over closer infantry
  //    (and NPCs can only launch fixed-wing drones from the Pilot Shack control station!)
  const redOp = sim32.soldiers.find(s => s.team === 'red');
  const redField = sim32.terrain.airfields.red;
  redOp.position.set(0, sim32.terrain.getHeight(0, 0), 0);
  assert.equal(sim32.drones.launchDeltaKamikaze(redOp, redField, true), null, 'NPC cannot launch fixed-wing away from Pilot Shack');
  redOp.position.copy(redField.shackPos);
  const delta = sim32.drones.launchDeltaKamikaze(redOp, redField, true);
  assert.ok(delta, 'NPC can launch fixed-wing from Pilot Shack control station');
  p.spawnAt(delta.position.clone().setY(sim32.terrain.getHeight(delta.position.x, delta.position.z)));
  blueTank0.position.set(delta.position.x, sim32.terrain.getHeight(delta.position.x, delta.position.z - 120), delta.position.z - 120);
  // Put the drone over the armor so hills between the launch pad and tank cannot mask it.
  delta.position.copy(blueTank0.getCenter()).y += 32;
  p.position.copy(delta.position).x += 4;
  assert.ok(sim32.terrain.hasLineOfSight(delta.position, blueTank0.getCenter()));
  sim32.drones._steerBotDrone(delta, DT, sim32);
  assert.equal(delta.botTarget, blueTank0);

  // 7. Gunboat AI targets airborne enemy helicopters!
  const blueBoat = sim32.vehicles.find(v => v.type === 'gunboat' && v.team === 'blue');
  const redHeli = sim32.vehicles.find(v => v.type === 'helicopter' && v.team === 'red');
  redHeli.addOccupant(redOp);
  redHeli.position.set(blueBoat.position.x, blueBoat.position.y + 45, blueBoat.position.z + 60);
  const boatTarget = blueBot._pickGunboatTarget(blueBoat, sim32, 155);
  assert.ok(boatTarget && boatTarget.distanceTo(redHeli.getCenter()) < 2.0);

  // 8. Destroyed vehicles leave charred hulks on the battlefield that can be destroyed by shooting further
  const hulksBefore = sim32.terrain.hulks.length;
  redHeli.destroy(p, 'Test', sim32);
  assert.ok(redHeli.falling && redHeli.mesh.visible);
  assert.equal(sim32.terrain.hulks.length, hulksBefore);
  for (let i = 0; i < 200 && redHeli.falling; i++) redHeli.update(DT, sim32.terrain, sim32);
  assert.equal(sim32.terrain.hulks.length, hulksBefore + 1);
  const hulk = sim32.terrain.hulks.at(-1);
  assert.equal(hulk.alive, true);
  assert.equal(hulk.kind, 'hulk');
  const hpBefore = hulk.hp;
  sim32.terrain.damageObstacle(hulk, 80, null, sim32, p);
  assert.ok(hulk.alive && hulk.hp === hpBefore - 80);
  sim32.terrain.damageObstacle(hulk, hulk.hp + 10, null, sim32, p);
  assert.equal(hulk.alive, false);
  assert.equal(sim32.terrain.hulks.includes(hulk), false);
});

test('bots spread fire across infantry targets while concentrating fire on enemy tanks', t => {
  const sim = newMatch(t, { teamSize: 6, modeId: 'tdm', mapId: 'rolling_hills' });
  const field = sim.terrain.airfields.blue;
  const blueBots = sim.bots.filter(b => b.soldier.team === 'blue').slice(0, 3);
  const redSoldiers = sim.soldiers.filter(s => s.team === 'red').slice(0, 3);
  for (let i = 0; i < 3; i++) {
    const bx = field.x - 4 + i * 2;
    const bz = field.z - 6;
    const rx = field.x - 4 + i * 4;
    const rz = field.z + 6;
    blueBots[i].soldier.spawnAt(new THREE.Vector3(bx, sim.terrain.getHeight(bx, bz), bz));
    redSoldiers[i].spawnAt(new THREE.Vector3(rx, sim.terrain.getHeight(rx, rz), rz));
  }
  for (const b of blueBots) b._pickEnemy(sim);
  // Three bots facing three similar visible infantry targets should diversify instead of all 3 piling on 1
  assert.ok(blueBots.every(b => b.targetEnemy !== null), 'All 3 blue bots acquired visible targets');
  const distinctInfantry = new Set(blueBots.map(b => b.targetEnemy)).size;
  assert.ok(distinctInfantry >= 2, `Expected bots to diversify infantry targets, got ${distinctInfantry}`);

  // When an enemy tank rolls in, bots should concentrate fire on the tank!
  const redTank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'red');
  const tx = field.x;
  const tz = field.z + 9;
  redTank.position.set(tx, sim.terrain.getHeight(tx, tz) + 0.05, tz);
  redTank.mesh.position.copy(redTank.position);
  redTank.addOccupant(redSoldiers[0]);
  for (const b of blueBots) {
    b.targetEnemy = null;
    b._pickEnemy(sim);
  }
  const tankFocus = blueBots.filter(b => b.targetEnemy === redSoldiers[0]).length;
  assert.ok(tankFocus >= 2, `Expected bots to concentrate fire on enemy tank, got ${tankFocus}`);
});

test('tank +25% HP, +15% AT scaling, strong rockets, ground clearance, tank explosion + hulk, FF for shells/rockets/FPV, and 1.5s LOS drone alert', t => {
  const sim = newMatch(t, { teamSize: 10, modeId: 'tdm', mapId: 'rolling_hills' });
  sim.bots = [];
  const p = sim.player;
  const ally = sim.soldiers.find(s => s.team === 'blue' && !s.isPlayer);
  const red = sim.soldiers.find(s => s.team === 'red');
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'red');
  const jeep = sim.vehicles.find(v => v.type === 'jeep' && v.team === 'blue');

  // 1. Tank +25% health & armor (600 HP / 300 Armor) + 15% anti-armor scaling
  assert.equal(tank.maxHp, 600);
  assert.equal(tank.maxArmor, 300);
  tank.takeDamage(100, p, 'Anti-Tank Rifle', sim, false, true);
  assert.ok(Math.abs((tank.maxArmor - tank.armor) - 115) < 0.1, 'AT damage scales 1.15x against tanks');

  // 2. Tanks & trucks do not sink below terrain surface
  const field = sim.terrain.airfields.blue;
  tank.position.set(field.x, field.y, field.z);
  jeep.position.set(field.x + 5, field.y, field.z);
  for (let i = 0; i < 30; i++) {
    tank.update(DT, sim.terrain, sim);
    jeep.update(DT, sim.terrain, sim);
  }
  assert.ok(tank.position.y >= sim.terrain.getHeight(tank.position.x, tank.position.z) + 0.08);
  assert.ok(jeep.position.y >= sim.terrain.getHeight(jeep.position.x, jeep.position.z) + 0.08);

  // 3. Tank explodes upon destruction (damaging nearby infantry) AND leaves charred hulk
  const hulksBefore = sim.terrain.hulks.length;
  red.spawnAt(new THREE.Vector3(tank.position.x + 5, sim.terrain.getHeight(tank.position.x + 5, tank.position.z), tank.position.z));
  const redHpBefore = red.hp + red.shield;
  tank.destroy(p, 'Bazooka', sim);
  assert.equal(sim.terrain.hulks.length, hulksBefore + 1);
  assert.ok(red.hp + red.shield < redHpBefore, 'Tank destruction explosion hurts nearby soldier');

  // 4. Friendly fire for tank shells, rockets, and FPV drones
  ally.spawnAt(new THREE.Vector3(field.x, field.y, field.z));
  const allyBeforeShell = ally.hp + ally.shield;
  sim.projectiles.spawnExplosive({
    origin: new THREE.Vector3(field.x, field.y + 1, field.z + 2),
    velocity: new THREE.Vector3(0, 0, -1),
    owner: p, weaponName: 'Tank Cannon', damage: 90, blastRadius: 8, fuse: 0.01, shape: 'shell',
  });
  sim.projectiles.update(0.05, sim);
  assert.ok(ally.hp + ally.shield < allyBeforeShell, 'Tank shell deals friendly fire');

  ally.spawnAt(new THREE.Vector3(field.x, field.y, field.z));
  const allyBeforeRocket = ally.hp + ally.shield;
  sim.projectiles.spawnExplosive({
    origin: new THREE.Vector3(field.x, field.y + 1, field.z + 2),
    velocity: new THREE.Vector3(0, 0, -1),
    owner: p, weaponName: 'Bazooka', damage: 112, blastRadius: 6.8, fuse: 0.01, shape: 'missile',
  });
  sim.projectiles.update(0.05, sim);
  assert.ok(ally.hp + ally.shield < allyBeforeRocket, 'Rocket deals friendly fire');

  ally.spawnAt(new THREE.Vector3(field.x, field.y, field.z));
  const allyBeforeFpv = ally.hp + ally.shield;
  const fpv = sim.drones.launchDrone(p, 0, 0, false);
  fpv.position.set(field.x, field.y + 1.2, field.z + 1.5);
  sim.drones.detonateDrone(fpv, sim);
  assert.ok(ally.hp + ally.shield < allyBeforeFpv, 'FPV drone deals friendly fire');

  // 5. Drone inbound alert ONLY fires 1.5s after a teammate sees the enemy drone
  const banners = [];
  sim.hud.showBanner = (msg) => banners.push(msg);
  ally.spawnAt(new THREE.Vector3(field.x, field.y, field.z));
  p.spawnAt(new THREE.Vector3(field.x - 2, field.y, field.z));
  if (!red.alive) sim.respawnSoldier(red);
  const enemyDrone = sim.drones.launchDrone(red, 0, 0, true);
  // Start out of visual range (>145m) -> no alert even after 2s
  enemyDrone.position.set(field.x, field.y + 40, field.z + 220);
  enemyDrone.velocity.set(0, 0, 0);
  for (let i = 0; i < 65; i++) {
    enemyDrone.position.set(field.x, field.y + 40, field.z + 220);
    sim.drones.update(DT, sim);
  }
  assert.equal(banners.length, 0, 'No drone alert before teammate sees it');
  // Move into clear teammate LOS (45m) -> still no alert at 1.0s, appears at >= 1.5s!
  for (let i = 0; i < 30; i++) {
    enemyDrone.position.set(field.x, field.y + 18, field.z + 45);
    sim.drones.update(DT, sim);
  }
  assert.equal(banners.length, 0, 'No drone alert before 1.5s after spotting');
  for (let i = 0; i < 25; i++) {
    enemyDrone.position.set(field.x, field.y + 18, field.z + 45);
    sim.drones.update(DT, sim);
  }
  assert.ok(banners.some(m => m.includes('DRONE INBOUND')), 'Drone inbound alert fires 1.5s after teammate sees it');
});

test('all 32v32 friendly bots actively advance into battle without standing idle near boats or blocked paths', t => {
  for (const mapId of ['rolling_hills', 'lagoon_islands']) {
    const sim = newMatch(t, { teamSize: 32, modeId: 'tdm', mapId });
    const blueBots = sim.bots.filter(b => b.soldier.team === 'blue');
    const starts = new Map(blueBots.map(b => [b.soldier.id, b.soldier.position.clone()]));
    for (let i = 0; i < 240; i++) sim.step(DT); // 8s of full simulation
    const stuck = blueBots.filter(b => {
      if (!b.soldier.alive || b.soldier.vehicle) return false;
      return b.soldier.position.distanceTo(starts.get(b.soldier.id)) < 4.0;
    });
    assert.equal(stuck.length, 0, `Expected 0 stuck blue bots on ${mapId}, found ${stuck.length}`);
  }
});

test('32v32 infantry batch capacity, no vehicle slope jumping, lethal tank-vs-heli kill, pilot shack cooldown & prep crew', t => {
  const sim = newMatch(t, { teamSize: 32, modeId: 'tdm', mapId: 'rolling_hills' });
  sim.bots = [];

  // 1. InfantryBatches allocates capacity for full 32v32 without overflowing GPU instanceMatrix
  const batches = new InfantryBatches(sim.scene);
  for (const s of sim.soldiers) batches.prepare(s);
  sim.scene.updateMatrixWorld();
  batches.update(sim.soldiers, sim.camera, true);
  for (const { mesh } of batches.groups.values()) {
    assert.ok(mesh.instanceMatrix.count >= 32, `Expected batch capacity >= 32, got ${mesh.instanceMatrix.count}`);
    assert.ok(mesh.count <= mesh.instanceMatrix.count, `Batch count ${mesh.count} must not overflow capacity ${mesh.instanceMatrix.count}`);
  }
  batches.clear();

  // 2. Tanks & pickups drive across hills without violent jumping/bouncing glitches
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'blue');
  const jeep = sim.vehicles.find(v => v.type === 'jeep' && v.team === 'blue');
  const p = sim.player;
  const ally = sim.soldiers.find(s => s.team === 'blue' && !s.isPlayer);
  tank.addOccupant(p);
  jeep.addOccupant(ally);
  tank.position.set(10, sim.terrain.getHeight(10, -25) + 0.14, -25);
  jeep.position.set(22, sim.terrain.getHeight(22, -25) + 0.14, -25);
  tank._prevFloor = null;
  jeep._prevFloor = null;
  let maxTankAirGap = 0;
  let maxJeepAirGap = 0;
  for (let i = 0; i < 120; i++) {
    tank.setDriveInput(1, 0, false);
    jeep.setDriveInput(1, 0, false);
    tank.update(DT, sim.terrain, sim);
    jeep.update(DT, sim.terrain, sim);
    maxTankAirGap = Math.max(maxTankAirGap, tank.position.y - sim.terrain.getHeight(tank.position.x, tank.position.z));
    maxJeepAirGap = Math.max(maxJeepAirGap, jeep.position.y - sim.terrain.getHeight(jeep.position.x, jeep.position.z));
  }
  assert.ok(maxTankAirGap < 1.1, `Tank jumped unexpectedly high off terrain (${maxTankAirGap.toFixed(2)}m)`);
  assert.ok(maxJeepAirGap < 1.1, `Pickup jumped unexpectedly high off terrain (${maxJeepAirGap.toFixed(2)}m)`);

  // 3. Tank round hitting an occupied helicopter is an instant kill (destroys heli AND kills pilot!)
  const redHeli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'red');
  const redPilot = sim.soldiers.find(s => s.team === 'red');
  redHeli.addOccupant(redPilot);
  const killsBefore = p.kills;
  tank.cannonCooldown = 0;
  tank.fireCannon(sim, redHeli.getCenter());
  const shell = sim.projectiles.explosives.at(-1);
  shell.pos.copy(redHeli.getCenter());
  shell.directVehicle = redHeli;
  sim.projectiles._detonate(shell, sim);
  assert.equal(redHeli.alive, false, 'Tank shell destroys helicopter');
  assert.equal(redPilot.alive, false, 'Tank shell kills helicopter pilot instead of letting them parachute away');
  assert.equal(p.kills, killsBefore + 1, 'Tanker receives credit for the kill');
  tank.removeOccupant(p, sim);
  jeep.removeOccupant(ally, sim);

  // 4. Pilot shack floating cooldown marker + ground crew working on fixed-wing drone & stepping away when ready
  const blueField = sim.terrain.airfields.blue;
  assert.ok(blueField._dronePrep && blueField._dronePrep.crew.length === 2, 'Airfield has 2 drone prep technicians');
  sim.camera.position.copy(blueField.droneBayPos); // figures only work where someone can see them
  const away = key => Math.max(...blueField._dronePrep.crew.map(c => Math.hypot(c.figure.root.position.x - c[key][0], c.figure.root.position.z - c[key][1])));
  assert.ok(away('clear') < .1, 'Crew starts stepped away when drone is ready');
  assert.equal(sim.fleet.getPadCooldowns().some(e => e.key === 'blue_pilot_shack'), false);

  const delta = sim.drones.launchDeltaKamikaze(p, blueField, false);
  assert.ok(delta && sim.drones.deltaCooldown.blue > 25 && sim.drones.deltaCooldown.blue <= 30, 'Fixed-wing cooldown is 30s (2/3 of 45s)');
  const shackCd = sim.fleet.getPadCooldowns().find(e => e.key === 'blue_pilot_shack');
  assert.ok(shackCd && shackCd.mode === 'prep' && shackCd.remaining > 25 && shackCd.remaining <= 30, 'Pilot shack exposes floating cooldown');

  // Tick 2.5s while on cooldown -> crew walks up to the drone and actively works on it
  for (let i = 0; i < 75; i++) sim.drones.update(DT, sim);
  assert.ok(away('work') < .1, `Crew should be working at the drone during prep, ${away('work')} m off`);

  // Fast-forward to ready -> crew steps cleanly away to safety stand-back line & cooldown disappears
  sim.drones.deltaCooldown.blue = 1.8;
  for (let i = 0; i < 80; i++) sim.drones.update(DT, sim);
  assert.ok(away('clear') < .1, `Crew should step away when the drone is ready, ${away('clear')} m off`);
  assert.equal(sim.fleet.getPadCooldowns().some(e => e.key === 'blue_pilot_shack'), false);
});

test('freefall over deep water accelerates until entry, then permits diving without impact damage', t => {
  const sim = newMatch(t);
  const p = sim.player;
  const terrain = sim.terrain;
  terrain.getWaterLevel = () => 9;
  terrain.getStandingHeight = terrain.getHeight = () => 0;
  terrain.getCeiling = () => Infinity;
  terrain.resolveObstacleCollision = () => {};
  p.spawnAt(new THREE.Vector3(0, 60, 0));
  p.onGround = false;
  p.deployParachute(sim);
  assert.ok(p.canShoot(), 'pilot can shoot even with the chute out');
  p.cutParachute();
  for (let i = 0; i < 15; i++) p.update(DT, {}, terrain, sim);
  assert.ok(p.velocity.y < -12 && !p.isSwimming);
  for (let i = 0; i < 100 && !p.isSwimming; i++) p.update(DT, {}, terrain, sim);
  assert.ok(p.isSwimming);
  assert.equal(p.hp, p.maxHp);
  assert.equal(p.shield, 50);
  for (let i = 0; i < 90; i++) p.update(DT, {}, terrain, sim);
  const surface = p.position.y;
  for (let i = 0; i < 30; i++) p.update(DT, { crouch: true }, terrain, sim);
  assert.ok(p.position.y < surface - 1);
});

test('hardcore exhausts individual lives and ends when the last soldier on a team falls', t => {
  const sim = newMatch(t, { modeId: 'hardcore', hardcoreLives: 2 });
  const enemy = sim.soldiers.find(s => s.team !== sim.player.team);
  enemy.takeDamage(10000, sim.player, 'Test', null, sim);
  assert.ok(!enemy.eliminated && !sim.matchEnded);
  sim.respawnSoldier(enemy);
  enemy.takeDamage(10000, sim.player, 'Test', null, sim);
  assert.ok(enemy.eliminated && sim.matchEnded);
  sim.respawnSoldier(enemy);
  assert.equal(enemy.alive, false);
});

test('heavy machine gun supports purchase and requires a settled bipod', t => {
  const sim = newMatch(t);
  const p = sim.player;
  p.points = WEAPONS.heavy_mg.cost;
  assert.ok(p.buyWeapon('heavy_mg'));
  assert.ok(!p.canShoot());
  for (let i = 0; i < 20; i++) p.update(DT, { aiming: true }, sim.terrain, sim);
  assert.ok(p.canShoot() && p.weaponBipod.rotation.x === 0);
  p.update(DT, { z: 1 }, sim.terrain, sim);
  assert.ok(!p.canShoot());
});

test('bailing from a moving helicopter releases a pilot in freefall and carries the aircraft into a damaging crash', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const pilot = sim.player;
  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === pilot.team);
  const enemy = sim.soldiers.find(s => s.team !== pilot.team);
  heli.addOccupant(pilot);
  assert.equal(heli.occupants.length, 1);
  const ground = sim.terrain.getHeight(25, 35);
  heli.position.set(25, ground + 24, 35);
  heli.altitudeAGL = 24;
  heli.velocity.set(13, -3, 0);
  heli.removeOccupant(pilot, sim, { bailOut: true });
  assert.ok(pilot.canOpenChute && !pilot.parachuting && pilot.canShoot());
  assert.equal(pilot.velocity.x, 13);
  assert.ok(heli.diveCrash && heli.uncontrolled);
  enemy.spawnAt(new THREE.Vector3(44, sim.terrain.getHeight(44, 35), 35));
  for (let i = 0; i < 120 && heli.alive; i++) heli.update(DT, sim.terrain, sim);
  assert.ok(!heli.alive && heli.position.x > 37);
  assert.ok(enemy.hp < enemy.maxHp);
});

test('player spawning clears held commands, edges and pending mouse movement', t => {
  const sim = newMatch(t);
  sim.input.setFrame({ keys: ['KeyW', 'KeyE'], buttons: [0], dx: 30, wheel: 2 });
  sim.respawnSoldier(sim.player);
  assert.equal(sim.input.keys.size, 0);
  assert.equal(sim.input.justPressed.size, 0);
  assert.equal(sim.input.mouseButtons.size, 0);
  assert.equal(sim.input.mouseJustPressed.size, 0);
  assert.deepEqual(sim.input.consumeMouseDelta(), { dx: 0, dy: 0 });
  assert.equal(sim.input.consumeWheel(), 0);
});

test('walking speed changes with travel direction on a natural slope', t => {
  const sim = newMatch(t);
  const p = sim.player, terrain = sim.terrain;
  terrain.getWaterLevel = () => null;
  terrain.getStandingHeight = terrain.getHeight = (_x, z) => z * .28;
  terrain.resolveObstacleCollision = () => {};
  terrain._structureAt = () => null;
  const speeds = [];
  for (const z of [1, -1]) {
    p.spawnAt(new THREE.Vector3());
    for (let i = 0; i < 30; i++) p.update(DT, { z }, terrain, sim);
    speeds.push(Math.abs(p.velocity.z));
  }
  assert.ok(speeds[0] < 7.45 && speeds[1] > 7.45);
});

test('tank cupola gun can hit a drone off-axis while the cannon is still traversing', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === sim.player.team);
  const enemy = sim.soldiers.find(s => s.team !== sim.player.team);
  tank.addOccupant(sim.player);
  tank.position.set(0, 40, 0);
  tank.mesh.position.copy(tank.position);
  const drone = sim.drones.launchDrone(enemy, 0, 0);
  drone.position.set(45, 68, 10);
  const cannon = tank.getAimDirection();
  const before = drone.hp;
  assert.ok(tank.fireMachineGun(sim, drone.position));
  assert.ok(drone.hp < before);
  assert.ok(tank.getAimDirection().distanceTo(cannon) < 1e-6);
});

test('helicopter air lock tracks the crosshair after half a second and drops behind cover', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === sim.player.team);
  const operators = sim.soldiers.filter(s => s.team !== sim.player.team);
  heli.addOccupant(sim.player);
  const left = sim.drones.launchDrone(operators[0], 0, 0);
  const right = sim.drones.launchDrone(operators[1], 0, 0);
  left.position.set(0, 70, 120);
  right.position.set(9, 70, 35);
  sim.camera.position.set(0, 70, 0);
  sim.camera.lookAt(left.position);
  sim.terrain.hasLineOfSight = () => true;
  for (let i = 0; i < 14; i++) heli.stores.updateAirLock(DT, sim, sim.player);
  assert.equal(heli.stores.airLock, null);
  heli.stores.updateAirLock(DT, sim, sim.player);
  assert.equal(heli.stores.airLock, left);
  sim.camera.lookAt(right.position);
  for (let i = 0; i < 14; i++) heli.stores.updateAirLock(DT, sim, sim.player);
  assert.equal(heli.stores.airLock, left);
  heli.stores.updateAirLock(DT, sim, sim.player);
  assert.equal(heli.stores.airLock, right);
  sim.terrain.hasLineOfSight = () => false;
  heli.stores.updateAirLock(DT, sim, sim.player);
  assert.equal(heli.stores.airLock, null);
});

test('hangar roofs support falling soldiers and block passage from below', t => {
  const sim = newMatch(t);
  const p = sim.player, terrain = sim.terrain;
  const roof = terrain.airfields.blue.hangarRoof;
  // The roof is curved, so it stands highest along its middle.
  const top = roof.baseY + roof.height + roof.rise;
  p.spawnAt(new THREE.Vector3(roof.x, top + 3, roof.z));
  p.onGround = false;
  for (let i = 0; i < 35; i++) p.update(DT, {}, terrain, sim);
  assert.ok(p.onGround && Math.abs(p.position.y - top) < .005);
  assert.equal(terrain.getCeiling(roof.x, roof.z, roof.baseY - 3, .3, 1.7), roof.baseY);
  assert.ok(terrain.getStandingHeight(roof.x, roof.z, roof.baseY - 3) < roof.baseY);
  assert.ok(Math.abs(terrain.getStandingHeight(roof.x + roof.halfWidth, roof.z, top + 1) - roof.baseY - roof.height) < .005);
});

test('tank cannon aim stays steady when the crosshair crosses near terrain at the horizon', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === sim.player.team);
  tank.addOccupant(sim.player);
  sim.cameraRig.yaw = tank.yaw;
  sim.cameraRig.pitch = 0;
  for (const range of [260, 2, 260]) {
    sim.projectiles.aimInfantry = camera => camera.getWorldDirection(new THREE.Vector3())
      .multiplyScalar(range).add(camera.position);
    sim._updateControlledPlayers(DT);
    assert.ok(Math.abs(tank.targetGunPitch) < .07);
  }
});

test('tank shells land under the crosshair at close, medium and long range', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === sim.player.team);
  tank.addOccupant(sim.player);
  sim.cameraRig.yaw = tank.yaw;
  sim.cameraRig.pitch = -.02;
  for (const scoped of [false, true]) for (const range of [28, 70, 210]) {
    sim.cameraRig.isSniperScoped = scoped;
    let point;
    sim.projectiles.aimInfantry = camera => point = camera.getWorldDirection(new THREE.Vector3())
      .multiplyScalar(range).add(camera.position);
    for (let i = 0; i < 60; i++) {
      sim._updateControlledPlayers(DT);
      tank.update(DT, sim.terrain, sim);
    }
    const muzzle = tank.getGunPivotWorldPos();
    const line = new THREE.Ray(muzzle, tank.getAimDirection());
    assert.ok(line.distanceToPoint(point) < .35, `${range} m, scoped ${scoped}: ${line.distanceToPoint(point)}`);
    // The HUD ring is drawn at this point on the gun line.
    const ring = muzzle.clone().addScaledVector(tank.getAimDirection(), tank.getSightReach(sim.camera));
    sim.camera.updateMatrixWorld();
    ring.project(sim.camera);
    assert.ok(Math.hypot(ring.x, ring.y) < .02, `${range} m ring, scoped ${scoped}: ${ring.x}, ${ring.y}`);
  }
});

test('wounds recover after a quiet spell, shields do not, and hardcore wounds stay', t => {
  for (const [modeId, recovers] of [['tdm', true], ['hardcore', false]]) {
    const sim = newMatch(t, { modeId });
    const p = sim.player;
    p.shield = 0;
    p.takeDamage(60, null, 'test', null, sim);
    const wounded = p.hp;
    const wait = seconds => {
      for (let i = 0; i < Math.round(seconds / DT); i++) p.update(DT, {}, sim.terrain, sim);
    };
    wait(5);
    assert.equal(p.hp, wounded);
    wait(3);
    assert.equal(p.hp > wounded, recovers);
    wait(8);
    assert.equal(p.hp, recovers ? p.maxHp : wounded);
    assert.equal(p.shield, 0);
  }
});

test('bots sidestep on open ground and settle their aim on a held target', t => {
  const sim = newMatch(t);
  const bot = sim.bots.find(entry => entry.soldier.team === 'red');
  const s = bot.soldier;
  const field = sim.terrain.airfields.blue;
  s.spawnAt(s.position.clone().set(field.x, field.y, field.z));
  sim.player.position.copy(s.position).add(new THREE.Vector3(0, 0, bot.preferredStandOff * .8));
  bot.targetEnemy = sim.player;
  sim.terrain.navigation.canWalk = () => true;
  let sideways = 0;
  for (let i = 0; i < 600; i++) {
    const input = { x: 0, z: 0, crouch: false, sprint: false };
    bot._fightMovement(DT, input, bot.preferredStandOff * .8, sim);
    assert.ok(Math.hypot(input.x, input.z) <= .81);
    sideways = Math.max(sideways, Math.abs(input.x));
  }
  assert.ok(sideways > .6);
  bot.trackTime = 0;
  const first = bot._aimSettle();
  bot.trackTime = 3;
  assert.ok(bot._aimSettle() < first * .6);
});

test('players spawn facing out of the armory or toward the nearest objective', t => {
  const sim = newMatch(t, { modeId: 'conquest' });
  const p = sim.player;
  assert.equal(sim._spawnYaw(p, p.position, true), 0, 'the front door, straight at the field');
  const goal = sim.mode.points.find(point => point.owner !== p.team);
  const from = new THREE.Vector3(goal.x - 20, 0, goal.z);
  assert.ok(Math.abs(sim._spawnYaw(p, from, false) - Math.PI / 2) < 1e-6);
});

test('every spawn trench leads straight up a ramp onto open ground', t => {
  for (const { id } of listMaps()) {
    const sim = newMatch(t, { mapId: id, modeId: 'conquest', teamSize: 1 });
    sim.bots.length = 0;
    const { terrain, player: p } = sim;
    for (const team of ['blue', 'red']) {
      const room = terrain.getArmoryRoom(team), f = room.facing, grade = terrain.airfields[team].y;
      for (const lane of [0, -10.6, 10.6]) {
        p.spawnAt(new THREE.Vector3(room.x + lane, terrain.getStandingHeight(room.x + lane, room.z + f * (lane ? 6 : 0)), room.z + f * (lane ? 6 : 0)));
        let time = 0;
        for (; time < 7 && (p.position.z - room.z) * f < 20; time += DT) p.update(DT, { x: 0, z: f }, terrain, sim);
        assert.ok(time < 6, `${id} ${team} lane ${lane}: only ${((p.position.z - room.z) * f).toFixed(1)} m along after ${time.toFixed(1)} s`);
      }
      // From the top of the ramp the way ahead is open at eye height.
      const eye = new THREE.Vector3(room.x, grade + 1.6, room.z + f * 19), ahead = eye.clone();
      ahead.z += f * 16;
      assert.ok(!terrain.structureBetween(eye, ahead), id);
      for (let u = 19; u < 44; u += 2) assert.ok(terrain.getHeight(room.x, room.z + f * u) < grade + 1.2, `${id} ${team}: a rise ${u} m ahead`);
    }
  }
});

for (const id of MAPS) {
  test(`boarding a tank starts with an open line of fire on every base pad of ${id}`, t => {
    const sim = newMatch(t, { mapId: id, modeId: 'conquest', teamSize: 20 });
    for (const tank of sim.vehicles.filter(v => v.type === 'tank')) {
      sim.player.team = tank.team;
      sim.player.alive = true;
      tank.occupants.forEach(o => o && tank.removeOccupant(o));
      tank.addOccupant(sim.player);
      sim.cameraRig.resetView(tank.turretYaw);
      sim.cameraRig.pitch = sim._clearGunPitch(tank, sim.player, tank.gunPitch);
      sim.cameraRig.update(0, sim.player, sim.terrain, false);
      const gun = tank.getGunPivotWorldPos();
      const aim = sim.projectiles.aimInfantry(sim.camera, sim.player, sim, 400, false).clone();
      const range = aim.distanceTo(gun);
      const { hitPoint } = sim.projectiles.traceShot({ origin: gun, direction: aim.sub(gun).normalize(),
        maxRange: range, owner: sim.player, rewind: false, engine: sim });
      assert.ok(hitPoint.distanceTo(gun) > range * .92, `${id} ${tank.team}: ${hitPoint.distanceTo(gun)} of ${range}`);
      tank.removeOccupant(sim.player);
    }
  });
}

test('drone boost costs 20% of a two-minute battery and works once per launch', t => {
  const sim = newMatch(t);
  const drone = sim.drones.launchDrone(sim.player, 0, 0);
  assert.equal(drone.battery, 120);
  drone.position.y = 80;
  assert.ok(sim.drones.startBoost(drone));
  assert.equal(drone.battery, 96);
  assert.equal(drone.boostRemaining, 10);
  drone.inputForward = 1;
  sim.drones.update(DT, sim);
  assert.ok(drone.battery < 96 && drone.boostRemaining < 10);
  assert.ok(!sim.drones.startBoost(drone));
});

test('salt mine has a projectile-blocking ceiling, ground routes and a ground-only fleet', t => {
  const sim = newMatch(t, { mapId: 'salt_mine', teamSize: 20, modeId: 'conquest' });
  const { terrain } = sim;
  assert.equal(terrain.getWaterLevel(), null);
  assert.ok(!sim.vehicles.some(v => v.type === 'helicopter' || v.type === 'gunboat'));
  assert.equal(terrain.getCeiling(0, 0, 6, .3, 1.8), 20);
  assert.ok(terrain.traceCover(new THREE.Vector3(0, 8, 0), new THREE.Vector3(0, 1, 0), 20));
  assert.ok(terrain.navigation.findPath(terrain.blueBase, terrain.redBase).at(-1)?.distanceTo(terrain.redBase) < 1);
});

test('Glacier keeps a boat channel open and a shell breaks ice under a tank', t => {
  const sim = newMatch(t, { mapId: 'glacier_outpost', teamSize: 10 });
  const { terrain } = sim, ice = terrain.seaIce;
  const boat = sim.vehicles.find(v => v.type === 'gunboat');
  assert.ok(boat && !ice.supports(boat.position.x, boat.position.z));
  const tile = [...ice.tiles.values()].find(p =>
    ice.supports(p.x, p.z) && terrain._vertexHeight(
      Math.round((p.x / terrain.halfSize + 1) * 180),
      Math.round((p.z / terrain.halfSize + 1) * 180)) < ice.surface - 4);
  const tank = sim.vehicles.find(v => v.type === 'tank');
  tank.position.set(tile.x, ice.surface + .14, tile.z);
  tank.update(DT, terrain, sim);
  sim.projectiles.spawnExplosive({
    origin: new THREE.Vector3(tile.x, ice.surface + 6, tile.z), velocity: new THREE.Vector3(0, -1500, 0),
    owner: sim.player, antiArmor: true, shape: 'shell', damage: 135, vehicleDamage: 1,
    blastRadius: 10.5, gravity: 0, explodeOnImpact: true, radius: .17,
  });
  sim.projectiles.update(DT, sim);
  assert.equal(ice.supports(tile.x, tile.z), false);
  tank.update(DT, terrain, sim);
  assert.ok(tank.stalled && tank.position.y < ice.surface);
  const replica = newMatch(t, { mapId: 'glacier_outpost' });
  replica.terrain.seaIce.sync(ice.revision, ice.broken);
  assert.equal(replica.terrain.getHeight(tile.x, tile.z), terrain.getHeight(tile.x, tile.z));
});

test('dynamic resolution falls quickly, climbs one step and leaves a fast GPU alone', () => {
  const budget = 1000 / 144;
  assert.equal(nextScale(1, budget * .5, 144), 1);
  assert.ok(nextScale(1, budget * 1.5, 144) <= .8);
  assert.ok(nextScale(.7, budget * 4, 144) >= .6 - 1e-9);
  assert.ok(Math.abs(nextScale(.7, budget * .3, 144) - .75) < 1e-9);
  assert.equal(nextScale(.8, budget * .75, 144), .8);
  // Simulate a GPU whose cost follows pixel count. The scale has to settle.
  let scale = 1;
  for (let i = 0; i < 30; i++) scale = nextScale(scale, 2 + 7 * scale * scale, 144);
  const settled = scale;
  for (let i = 0; i < 6; i++) assert.equal(scale = nextScale(scale, 2 + 7 * scale * scale, 144), settled);
  assert.ok(2 + 7 * settled * settled < budget);
});

test('a wreck is a single mesh and releases its geometry when cleared', t => {
  const sim = newMatch(t);
  const vehicle = sim.vehicles.find(v => v.type === 'tank');
  const wreck = sim.terrain.spawnVehicleHulk(vehicle, sim);
  let meshes = 0, disposed = false;
  wreck.mesh.traverse(node => { if (node.isMesh) meshes++; });
  assert.equal(meshes, 1);
  wreck.mesh.children[0].geometry.addEventListener('dispose', () => { disposed = true; });
  sim.terrain.clearHulksNear(wreck, 1);
  assert.ok(disposed && !sim.terrain.hulks.includes(wreck));
});

for (const mapId of ['rolling_hills', 'salt_mine']) {
  test(`infantry bots keep moving after their side has captured the objectives on ${mapId}`, t => {
    const sim = newMatch(t, { teamSize: 20, modeId: 'conquest', mapId, conquestTickets: 9999 });
    const rest = new Map();
    let idle = 0, seen = 0;
    for (let i = 0; i < 75 / DT; i++) {
      // Blue holds everything: the case where the whole team used to settle down.
      for (const point of sim.mode.points) { point.owner = 'blue'; point.progress = 1; }
      sim.step(DT);
      if (i % 30) continue;
      for (const { soldier: s } of sim.bots) {
        if (!s.alive || s.vehicle || s.activeDrone) { rest.delete(s); continue; }
        const last = rest.get(s);
        if (!last || last.at.distanceTo(s.position) > 3) rest.set(s, { at: s.position.clone(), seconds: 0 });
        else last.seconds++;
        seen++;
        if (rest.get(s).seconds >= 12) idle++;
      }
    }
    assert.ok(idle / seen < .03, `${mapId}: ${(100 * idle / seen).toFixed(1)}% of infantry samples were idle`);
  });
}

test('a flag carrier waiting at home does not hold the whole team there', t => {
  const sim = newMatch(t, { teamSize: 12, modeId: 'ctf' });
  const blue = sim.soldiers.filter(s => s.team === 'blue'), red = sim.soldiers.find(s => s.team === 'red');
  const { flags } = sim.mode;
  Object.assign(flags.red, { state: 'carried', carrier: blue[1] });
  Object.assign(flags.blue, { state: 'carried', carrier: red });
  const waiting = blue.filter(s => s !== blue[1] && sim.mode.getBotObjective(s) === blue[1].position);
  assert.ok(waiting.length <= Math.ceil(blue.length / 4));
});

for (const mapId of MAPS) {
  test(`${mapId} dresses the same solid props on the server and keeps spawns, points and roads usable`, t => {
    const list = () => {
      const sim = newMatch(t, { mapId, modeId: 'conquest' });
      return { sim, text: JSON.stringify(sim.terrain.obstacles.map(o => [o.kind, +o.x.toFixed(3), +o.z.toFixed(3), +o.height.toFixed(3), o.radius, o.halfWidth])) };
    };
    const a = list(), b = list();
    assert.equal(a.text, b.text, `${mapId} obstacle order differs between builds`);
    const { terrain } = a.sim;
    for (const point of terrain.conquestPoints) {
      const path = terrain.navigation.findPath(terrain.blueBase, point.position ?? new THREE.Vector3(point.x, terrain.getStandingHeight(point.x, point.z), point.z));
      const end = path.at(-1);
      assert.ok(end && Math.hypot(end.x - point.x, end.z - point.z) < 12, `${mapId}: no route from blue base to ${point.id}`);
    }
  });
}

test('steep banks slow a climb while walking speed on the flat is unchanged', t => {
  const sim = newMatch(t), s = sim.player;
  const real = sim.terrain;
  // A plane rising along +x, so only the grade differs between runs.
  const travel = (grade, direction = 1) => {
    const height = x => 60 + x * grade;
    const terrain = new Proxy(real, { get(target, key) {
      if (key === 'getHeight') return height;
      if (key === 'getStandingHeight') return height;
      if (key === '_structureAt') return () => null;
      if (key === 'resolveObstacleCollision') return () => {};
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    } });
    s.spawnAt(new THREE.Vector3(0, 60, 0));
    s.onGround = true;
    for (let i = 0; i < 60; i++) s.update(1 / 60, { x: direction, z: 0 }, terrain, sim);
    return Math.abs(s.position.x);
  };
  const flat = travel(0), gentle = travel(.3), steep = travel(1), bank = travel(1.8);
  assert.ok(gentle < flat * .9 && gentle > flat * .65, `gentle ${gentle / flat}`);
  assert.ok(steep < flat * .42, `steep ${steep / flat}`);
  assert.ok(bank < flat * .25 && bank > flat * .1, `bank ${bank / flat}`);
  // Never quicker over the ground than on the flat, however steep.
  assert.ok(bank * Math.hypot(1, 1.8) < flat * .5);
});

test('artillery lobs shells onto the spotted point and respects its range', () => {
  const sim = new MatchSimulation();
  try {
    sim.startMatch({ mapId: 'rolling_hills', modeId: 'team_deathmatch', teamSize: 1 });
    sim.bots.length = 0;
    const p = sim.player, station = sim.artillery.forTeam('blue');
    assert.ok(station, 'each open-sky map has a gun behind the base');
    p.position.copy(station.position).add(new THREE.Vector3(3, 0, -3));
    assert.equal(sim.artillery.operate(p), null, 'cannot aim artillery away from the fire-control computer');
    p.position.copy(station.computerPos);
    const drone = sim.artillery.operate(p);
    assert.equal(drone.kind, 'spotter');
    assert.equal(sim.artillery.operate(p), null, 'one gunner at a time');
    const over = (x, z) => {
      drone.position.set(x, sim.terrain.getHeight(x, z) + 80, z);
      drone.overhead = true;
      drone.gimbal = -Math.PI / 2;
    };
    over(station.position.x, station.position.z + 200);
    assert.equal(sim.artillery.fire(drone), false, 'nothing lands inside 300 m');
    assert.equal(sim.artillery.solution(drone).state, 'near');
    over(-20, station.position.z + 420);
    const { point, flight } = sim.artillery.solution(drone);
    assert.equal(sim.artillery.fire(drone), true);
    assert.equal(sim.artillery.fire(drone), false, 'the gun has to reload');
    const shell = sim.projectiles.explosives.at(-1), last = new THREE.Vector3();
    let time = 0, apex = 0;
    while (sim.projectiles.explosives.includes(shell) && time < 30) {
      over(-20, station.position.z + 420);
      last.copy(shell.pos);
      apex = Math.max(apex, last.y);
      sim.step(1 / 30);
      time += 1 / 30;
    }
    assert.ok(Math.abs(time - flight) < .6, `flight ${time} against ${flight}`);
    assert.ok(Math.hypot(last.x - point.x, last.z - point.z) < 7, 'lands on the marked ground');
    assert.ok(apex > 120, 'the shell is lobbed high over the terrain');
    // Losing the drone costs the gunner the link, without a warhead going off.
    const hp = p.hp;
    drone.position.copy(p.position).y += 3;
    sim.drones.damageDrone(drone, 100, sim.soldiers.find(s => s.team === 'red'), 'Rifle', sim);
    sim.step(1 / 30);
    assert.equal(p.activeDrone, null);
    assert.equal(p.hp, hp);
    assert.equal(station.operator, null);
    assert.ok(station.droneCooldown > 10);
  } finally { sim.dispose(); }
});

test('artillery spotter drone plays throw animation and does not allow retargeting shells in flight', () => {
  const sim = new MatchSimulation();
  try {
    sim.startMatch({ mapId: 'rolling_hills', modeId: 'team_deathmatch', teamSize: 1 });
    sim.bots.length = 0;
    const p = sim.player, station = sim.artillery.forTeam('blue');
    p.position.copy(station.computerPos);
    const drone = sim.artillery.operate(p);
    assert.ok(drone && drone.alive, 'Spotter drone launches');
    assert.ok(drone.throwTime > 0.35, 'Spotter drone uses hand-toss throw animation like other FPV drones');
    assert.equal(typeof sim.artillery.retarget, 'undefined', 'Shell retargeting in the air is removed');
    // Step through throw animation and confirm shell fires normally
    for (let i = 0; i < 20; i++) sim.step(1 / 30);
    assert.equal(drone.throwTime, 0, 'Throw animation completes cleanly');
    const z = station.position.z + 420;
    drone.position.set(-20, sim.terrain.getHeight(-20, z) + 80, z);
    drone.overhead = true;
    drone.gimbal = -Math.PI / 2;
    assert.equal(sim.artillery.fire(drone), true, 'Spotter drone still calls in artillery shells');
  } finally { sim.dispose(); }
});

test('tanks roll straight through craters of every size', t => {
  for (const blast of [8, 11, 16, 22]) for (const reverse of [false, true]) {
    const sim = newMatch(t, { teamSize: 1 });
    sim.bots.length = 0;
    const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'blue'), field = sim.terrain;
    // Level ground beside the armour road, with overlapping hits on the way.
    const x = tank.position.x, z = tank.position.z + 22;
    for (const [dx, dz] of [[0, 0], [2, 5], [-1.5, 9]]) field.craters.dig(new THREE.Vector3(x + dx, field.getHeight(x + dx, z + dz), z + dz), blast);
    tank.addOccupant(sim.player);
    tank.yaw = reverse ? Math.PI : 0;
    let slowest = Infinity;
    const start = tank.position.z;
    let time = 0;
    for (; time < 14 && tank.position.z < z + 20; time += DT) {
      tank.setDriveInput(reverse ? -1 : 1, 0, false);
      tank.update(DT, field, sim);
      if (tank.position.z > start + 9) slowest = Math.min(slowest, Math.abs(tank.speed));
    }
    assert.ok(tank.position.z >= z + 20, `blast ${blast} ${reverse ? 'reversing' : 'forward'}: stopped at ${(tank.position.z - z).toFixed(1)} m`);
    assert.ok(slowest > (reverse ? 1.8 : 3.5), `blast ${blast}: slowed to ${slowest.toFixed(1)} m/s`);
    // Parked at the bottom, it can still pull away.
    tank.position.set(x, field.getHeight(x, z) + .2, z);
    tank.speed = 0; tank._prevFloor = null;
    for (time = 0; time < 5; time += DT) { tank.setDriveInput(reverse ? -1 : 1, 0, false); tank.update(DT, field, sim); }
    assert.ok(tank.position.z > z + 14, 'climbs out from a standing start');
  }
});

test('ground shelled over and over stays passable for tanks and infantry', t => {
  const sim = newMatch(t, { teamSize: 1 });
  sim.bots.length = 0;
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'blue'), field = sim.terrain;
  const x = tank.position.x, z = tank.position.z + 24;
  for (const blast of [22, 10.5]) for (let i = 0; i < 40; i++) {
    const dx = Math.sin(i * 2.4) * (i % 5), dz = Math.cos(i * 2.4) * (i % 7);
    field.craters.dig(new THREE.Vector3(x + dx, field.getHeight(x + dx, z + dz), z + dz), blast);
  }
  tank.addOccupant(sim.player);
  tank.yaw = 0;
  const drive = (seconds, throttle) => { for (let i = 0; i < seconds * 60; i++) { tank.setDriveInput(throttle, 0, false); tank.update(1 / 60, field, sim); } };
  drive(12, 1);
  assert.ok(tank.position.z > z + 14, `stopped at ${(tank.position.z - z).toFixed(1)} m`);
  tank.position.set(x, field.getHeight(x, z) + .2, z);
  tank.speed = 0; tank._prevFloor = null;
  drive(8, 1);
  assert.ok(tank.position.z > z + 14, `could not climb out: ${(tank.position.z - z).toFixed(1)} m`);
  tank.removeOccupant(sim.player, sim);
  const p = sim.player;
  p.spawnAt(new THREE.Vector3(x, field.getHeight(x, z), z));
  p.position.set(x, field.getHeight(x, z), z);
  for (let i = 0; i < 60 * 12; i++) p.update(1 / 60, new THREE.Vector3(0, 0, 1), field, sim);
  assert.ok(p.position.z > z + 12, `infantry stuck at ${(p.position.z - z).toFixed(1)} m`);
});

test('a flooded tank drowns its crew after ten seconds and is lost at once when abandoned', t => {
  const sim = newMatch(t, { mapId: 'rolling_hills', teamSize: 2 });
  sim.bots.length = 0;
  const { terrain } = sim, water = terrain.getWaterLevel();
  const z = 0, x = terrain.mapDef.riverCenterX(z);
  assert.ok(water - terrain.getHeight(x, z) > 1.2, 'the river is there');
  const [tank] = sim.vehicles.filter(v => v.type === 'tank');
  tank.maxWaterDepth = 1.2;
  const flood = () => { tank.position.set(x, terrain.getHeight(x, z), z); tank.speed = 0; };
  const run = seconds => { for (let i = 0; i < seconds * 30; i++) sim.step(1 / 30); };
  flood();
  tank.addOccupant(sim.player);
  run(8);
  assert.ok(tank.alive && sim.player.alive, 'there is time to bail out');
  run(3.5);
  assert.ok(!tank.alive && !sim.player.alive, 'the crew goes down with it');
  assert.ok(terrain.hulks.some(h => h.vehicleType === 'tank' && Math.hypot(h.x - x, h.z - z) < 4), 'a wreck stays behind');
  tank.respawn(terrain);
  run(12);
  assert.ok(tank.alive, 'a parked tank on dry land is left alone');
  flood();
  run(4);
  assert.ok(!tank.alive, 'nobody is coming back for it');
});

test('artillery target finding leads a marching group and spares friendlies', t => {
  const sim = newMatch(t, { teamSize: 8, modeId: 'team_deathmatch' });
  sim.bots.length = 0;
  const station = sim.artillery.forTeam('blue'), { terrain } = sim;
  const place = (s, x, z) => s.position.set(x, terrain.getHeight(x, z), z);
  const blue = sim.soldiers.filter(s => s.team === 'blue'), red = sim.soldiers.filter(s => s.team === 'red');
  const z0 = station.position.z + 430;
  blue.forEach((s, i) => place(s, -160 + i * 3, station.position.z));
  // Six march east together; two loners stand still elsewhere.
  const march = t => red.slice(0, 6).forEach((s, i) => place(s, -60 + t * 4 + (i % 3) * 4, z0 + (i > 2 ? 5 : 0)));
  place(red[6], 120, z0 + 60);
  place(red[7], -150, z0 + 40);
  for (let time = 0; time < 5; time += .25) { march(time); sim.artillery._track(.25); }
  const now = red[1].position.x, best = sim.artillery.bestTarget('blue');
  assert.ok(best.count >= 5, 'goes for the group');
  assert.ok(best.x > now + 10 && best.x < now + 26, `leads by ${(best.x - now).toFixed(1)} m`);
  assert.ok(Math.abs(best.z - z0 - 2.5) < 4);
  place(blue[0], best.x + 6, best.z);
  sim.artillery.tracks.clear();
  const safe = sim.artillery.bestTarget('blue');
  assert.ok(!safe || Math.hypot(safe.x - blue[0].position.x, safe.z - blue[0].position.z) > 30, 'never on its own side');
});

test('an FPV drone inside an obstacle hits it', t => {
  const sim = newMatch(t, { teamSize: 1 });
  sim.bots.length = 0;
  const drone = sim.drones.launchDrone(sim.player, 0, 0, false, 'quad_fpv');
  drone.throwTime = 0;
  drone.position.y += 30;
  sim.drones.update(DT, sim);
  assert.equal(drone.alive, true);
  sim.terrain.hitsObstacle = () => true;
  sim.drones.update(DT, sim);
  assert.equal(drone.alive, false);
});

test('the salt mine has no artillery', () => {
  const sim = new MatchSimulation();
  try {
    sim.startMatch({ mapId: 'salt_mine', modeId: 'team_deathmatch', teamSize: 2 });
    assert.equal(sim.artillery.stations.length, 0);
    assert.equal(sim.artillery.near(sim.player), null);
  } finally { sim.dispose(); }
});

test('tiered vehicle destroy points + Tank<->Heli 100pt bonuses, fixed-wing launch anim, 2x spotter battery, enemy artillery, jeep-tank repulsion, beaconless loot & wilted heli hulk', t => {
  const sim = newMatch(t, { teamSize: 10, modeId: 'tdm', mapId: 'rolling_hills' });
  const p = sim.player;

  // 1. Tiered vehicle destruction points (tank > heli > gunboat > aa_truck > jeep) + 100pt Tank<->Heli bonuses!
  sim.bots = [];
  const redTank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'red');
  const redHeli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'red');
  const redJeep = sim.vehicles.find(v => v.type === 'jeep' && v.team === 'red');
  const blueTank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'blue');
  const blueHeli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'blue');

  p.points = 0;
  redJeep.destroy(p, 'Bazooka', sim);
  const jeepPts = p.points;
  assert.equal(jeepPts, 100, 'Jeep destroy awards 100 pts');

  p.points = 0;
  redTank.destroy(p, 'Bazooka', sim);
  const tankPts = p.points;
  assert.ok(tankPts > jeepPts && tankPts === 250, `Tank destroy awards 250 pts (got ${tankPts})`);

  // Tank destroys helicopter -> 200 base + 100 bonus = 300 pts!
  p.points = 0;
  blueTank.addOccupant(p);
  redHeli.position.y = sim.terrain.getHeight(redHeli.position.x, redHeli.position.z) + 28;
  redHeli.destroy(p, 'Tank Cannon', sim);
  assert.equal(p.points, 300, 'Destroying a helicopter with a tank awards 200 + 100 bonus = 300 pts');
  blueTank.removeOccupant(p, sim);

  // While airborne helicopter falls, it keeps its live falling mesh (NOT yet a ground hulk!)
  assert.equal(redHeli.falling, true);
  assert.equal(redHeli.mesh.visible, true);
  const hulksWhileFalling = sim.terrain.hulks.filter(h => h.vehicleType === 'helicopter').length;
  // Once it hits the ground, it switches into the wilted-blade & wilted-barrel helicopter hulk!
  for (let i = 0; i < 240 && redHeli.falling; i++) redHeli.update(DT, sim.terrain, sim);
  assert.equal(redHeli.falling, false);
  const heliHulk = sim.terrain.hulks.filter(h => h.vehicleType === 'helicopter').at(-1);
  assert.ok(heliHulk && sim.terrain.hulks.filter(h => h.vehicleType === 'helicopter').length === hulksWhileFalling + 1);
  assert.equal(heliHulk.wiltedHeliHulk, true, 'Crashed helicopter becomes wilted-blade/barrel hulk on ground impact');
  let hulkMeshes = 0;
  heliHulk.mesh.traverse(n => { if (n.isMesh) hulkMeshes++; });
  assert.equal(hulkMeshes, 1, 'Wilted helicopter hulk stays flattened into 1 draw call');

  // Helicopter destroys tank -> 250 base + 100 bonus = 350 pts!
  redTank.respawn(sim.terrain);
  // Nobody stands close enough for the wreck to add a kill.
  for (const s of sim.soldiers) if (s !== p && s.position.distanceTo(redTank.position) < 40) s.position.x += 80;
  p.points = 0; p.kills = 0;
  blueHeli.addOccupant(p);
  redTank.destroy(p, 'Rockets', sim);
  assert.equal(p.kills, 0);
  assert.equal(p.points, 350, 'Destroying a tank with a helicopter awards 250 + 100 bonus = 350 pts');
  blueHeli.removeOccupant(p, sim);

  // 2. Fixed-wing drone costs 650 pts, holds 1s on tail camera before catapult launch animation
  assert.equal(sim.drones.launchDeltaKamikaze(p, sim.terrain.airfields.blue, false), null, 'Cannot launch fixed-wing without 650 pts');
  p.points = 1000;
  const delta = sim.drones.launchDeltaKamikaze(p, sim.terrain.airfields.blue, false);
  assert.equal(p.points, 350, 'Launching fixed-wing deducts 650 pts');
  assert.ok(delta && delta.preLaunchTime >= 0.99 && delta.launchTime > 1.0, 'Fixed-wing drone starts with 1s tail-cam hold then launch');
  const startY = delta.position.y;
  const startZ = delta.position.z;
  sim.cameraRig.update(DT, p, sim.terrain, false);
  const launchFov = sim.camera.fov;
  for (let i = 0; i < 20; i++) {
    sim.drones.update(DT, sim);
    sim.cameraRig.update(DT, p, sim.terrain, false);
  }
  assert.ok(delta.preLaunchTime > 0 && Math.abs(delta.position.z - startZ) < 0.01, 'Holds stationary on rail during 1s tail-cam hold');
  for (let i = 0; i < 85; i++) {
    sim.drones.update(DT, sim);
    sim.cameraRig.update(DT, p, sim.terrain, false);
  }
  assert.equal(delta.alive, true, 'Fixed-wing drone cleanly clears hangar during catapult launch');
  assert.equal(delta.preLaunchTime, 0, 'Pre-launch hold finishes cleanly');
  assert.equal(delta.launchTime, 0, 'Launch animation finishes cleanly');
  assert.ok(delta.position.y > startY + 6, 'Fixed-wing drone climbs cleanly off launch rail');
  assert.ok(Math.abs(delta.position.z - startZ) > 30, 'Fixed-wing drone accelerates out of the hangar');
  assert.ok(launchFov > sim.camera.fov - 1, 'Camera rides the tail mount cleanly through catapult launch');
  sim.drones.recallDrone(delta, sim);

  // 3. Artillery spotter drone has 2x the battery life of standard drones (240s vs 120s)
  const quad = sim.drones.launchDrone(p, 0, 0, false, 'quad_fpv');
  const quadMaxBat = quad.maxBattery;
  sim.drones.recallDrone(quad, sim);
  const blueArty = sim.artillery.forTeam('blue');
  p.position.copy(blueArty.computerPos);
  const spotter = sim.artillery.operate(p);
  assert.equal(spotter.maxBattery, quadMaxBat * 2, `Spotter battery (${spotter.maxBattery}) should be 2x standard drone (${quadMaxBat})`);
  sim.artillery.recall(spotter);

  // 4. Loot drops have NO vertical beacon markers and matte non-emissive materials (no distant sparkle!)
  sim.loot.clear();
  sim.loot.spawnEnemyDrop(sim.player, sim.terrain);
  assert.ok(sim.loot.drops.length >= 1);
  for (const drop of sim.loot.drops) {
    assert.equal(drop.mesh.children.length, 1, 'Loot drop has only item mesh, zero vertical beacon beams');
    assert.ok(drop.itemMesh.material.roughness >= 0.75 && drop.itemMesh.material.emissiveIntensity === 0);
  }

  // 5. Jeep repulsion from nearby tank steers it away onto an alternate route
  const simNav = newMatch(t, { teamSize: 10, modeId: 'tdm', mapId: 'rolling_hills' });
  const jeep = simNav.vehicles.find(v => v.type === 'jeep' && v.team === 'blue');
  const tank = simNav.vehicles.find(v => v.type === 'tank' && v.team === 'blue');
  const bot = simNav.bots.find(b => b.soldier.team === 'blue');
  jeep.position.set(14, simNav.terrain.getHeight(14, 10), 10);
  tank.position.set(10, simNav.terrain.getHeight(10, 14), 14);
  const raw = { x: -4, z: 4 }; // aimed straight into the tank!
  const { vec: steered } = bot._applyVehicleRepulsion(jeep, raw, simNav);
  assert.ok(steered.x > 0, `Expected tank repulsion to steer jeep outward away from tank (+X), got x=${steered.x.toFixed(2)}`);

  // 6. Artillery stays idle without a spotter drone; NPCs staff the computer and fly a shootable spotter drone to shell the largest group.
  const soldierCountBefore = simNav.soldiers.length;
  const redArty = simNav.artillery.forTeam('red');
  assert.ok(redArty && simNav.artillery.forTeam('blue'), 'Both teams have artillery stations');
  assert.equal(simNav.soldiers.length, soldierCountBefore);
  const blueSquad = simNav.soldiers.filter(s => s.team === 'blue');
  const put = (s, x, z) => s.spawnAt(new THREE.Vector3(x, simNav.terrain.getHeight(x, z), z));
  const reds = simNav.soldiers.filter(s => s.team === 'red');
  simNav.bots = [];
  blueSquad.forEach((s, i) => i < 7 ? put(s, -15 + i * 2, -120) : put(s, 150, -190));
  reds.forEach(s => put(s, 170, 190));
  put(reds[1], 40, -40);
  const work = seconds => { for (let i = 0; i < seconds * 30; i++) { simNav.drones.update(1 / 30, simNav); simNav.artillery.update(1 / 30); } };
  work(4);
  assert.equal(redArty.shots.length, 0, 'Uncrewed artillery stays idle without a live spotter drone');
  // NPC staffs the artillery fire-control computer and launches a real shootable spotter drone
  reds[0].spawnAt(redArty.computerPos.clone());
  const npcSpotter = simNav.artillery.operate(reds[0], true);
  assert.ok(npcSpotter && npcSpotter.kind === 'spotter' && npcSpotter.alive, 'NPC launches a shootable spotter drone from the computer');
  npcSpotter.throwTime = 0;
  npcSpotter.position.set(-9, simNav.terrain.getHeight(-9, -120) + 72, -120);
  work(3);
  assert.ok(redArty.shots.length >= 1, 'NPC spotter drone aims at largest group and calls in artillery');
  assert.ok(Math.hypot(redArty.shots[0].x + 9, redArty.shots[0].z + 120) < 15, 'Shell lands on the largest group');
  // Shooting down the NPC spotter drone cuts the artillery link
  simNav.drones.damageDrone(npcSpotter, 100, blueSquad[0], 'Rifle', simNav);
  simNav.artillery.update(1 / 30);
  assert.equal(redArty.operator, null, 'Shooting down NPC spotter drone idles the artillery');

  // Spotter drone gimbal in [V] overhead mode can tilt all the way up to level (0 rad)
  const blueArtySpot = simNav.artillery.forTeam('blue');
  simNav.player.spawnAt(blueArtySpot.computerPos.clone());
  const pSpotter = simNav.artillery.operate(simNav.player, false);
  pSpotter.throwTime = 0;
  pSpotter.overhead = true;
  pSpotter.gimbal = -0.3;
  pSpotter.lookY = 2.0;
  for (let i = 0; i < 20; i++) simNav.drones.update(1 / 30, simNav);
  assert.ok(pSpotter.gimbal >= -0.05 && pSpotter.gimbal <= 0, `Spotter gimbal should reach level (0), got ${pSpotter.gimbal}`);
  simNav.artillery.recall(pSpotter);

  // Back of hangar has spare drones staged on the floor!
  assert.ok(simNav.terrain.airfields.blue.spareDroneCount >= 5, 'Blue hangar has spare drones sitting on the floor at the back');
  assert.ok(simNav.terrain.airfields.red.spareDroneCount >= 5, 'Red hangar has spare drones sitting on the floor at the back');
});

test('directional tank armor reduces frontal small-arms and bazooka hits without affecting heavy ordnance', t => {
  const sim = newMatch(t, { teamSize: 5, mapId: 'rolling_hills' });
  const p = sim.player;
  const tank = sim.vehicles.find(v => v.type === 'tank' && v.team !== p.team);
  sim.vehicles = [tank];
  sim.soldiers = [p];
  tank.position.set(0, sim.terrain.getHeight(0, 0) + 8, 0);
  tank.yaw = 0; // Front faces +Z
  tank._syncMesh();
  tank.mesh.position.copy(tank.position);

  const resetTank = () => { tank.alive = true; tank.hp = tank.maxHp; tank.armor = tank.maxArmor; };
  const totalLost = () => (tank.maxHp - tank.hp) + (tank.maxArmor - tank.armor);
  const center = tank.getCenter();

  // 1. Anti-Tank Rifle (small arms): front glacis takes 0.42x vs side/rear
  resetTank();
  sim.projectiles.fireHitscan({
    origin: new THREE.Vector3(center.x, center.y, center.z + 10),
    direction: new THREE.Vector3(0, 0, -1),
    maxRange: 80, damage: 52, vehicleDamage: 165, antiArmor: true, infantryShot: true,
    owner: p, weaponName: 'Anti-Tank Rifle', engine: sim,
  });
  const atFront = totalLost();

  resetTank();
  sim.projectiles.fireHitscan({
    origin: new THREE.Vector3(center.x + 10, center.y, center.z),
    direction: new THREE.Vector3(-1, 0, 0),
    maxRange: 80, damage: 52, vehicleDamage: 165, antiArmor: true, infantryShot: true,
    owner: p, weaponName: 'Anti-Tank Rifle', engine: sim,
  });
  const atSide = totalLost();

  resetTank();
  sim.projectiles.fireHitscan({
    origin: new THREE.Vector3(center.x, center.y, center.z - 10),
    direction: new THREE.Vector3(0, 0, 1),
    maxRange: 80, damage: 52, vehicleDamage: 165, antiArmor: true, infantryShot: true,
    owner: p, weaponName: 'Anti-Tank Rifle', engine: sim,
  });
  const atRear = totalLost();

  assert.ok(atFront > 0 && atSide > 0, 'AT Rifle hits must deal damage');
  assert.ok(Math.abs(atFront / atSide - 0.42) < 0.02, `Expected frontal AT ratio ~0.42, got ${(atFront / atSide).toFixed(3)}`);
  assert.ok(Math.abs(atSide - atRear) < 0.01, 'Side and rear small-arms hits take equal standard damage');

  // 2. Bazooka (small-arms rocket): front glacis takes 0.42x vs rear
  resetTank();
  sim.projectiles.spawnExplosive({
    origin: new THREE.Vector3(center.x, center.y, center.z + 8),
    velocity: new THREE.Vector3(0, 0, -55),
    owner: p, weaponName: 'Bazooka', damage: 112, vehicleDamage: 325,
    antiArmor: true, smallArms: true, blastRadius: 6.8, fuse: 2,
    explodeOnImpact: true, gravity: 0, shape: 'missile', radius: 0.24,
  });
  for (let i = 0; i < 10 && sim.projectiles.explosives.length; i++) sim.projectiles.update(DT, sim);
  const bazookaFront = totalLost();

  resetTank();
  sim.projectiles.spawnExplosive({
    origin: new THREE.Vector3(center.x, center.y, center.z - 8),
    velocity: new THREE.Vector3(0, 0, 55),
    owner: p, weaponName: 'Bazooka', damage: 112, vehicleDamage: 325,
    antiArmor: true, smallArms: true, blastRadius: 6.8, fuse: 2,
    explodeOnImpact: true, gravity: 0, shape: 'missile', radius: 0.24,
  });
  for (let i = 0; i < 10 && sim.projectiles.explosives.length; i++) sim.projectiles.update(DT, sim);
  const bazookaRear = totalLost();

  assert.ok(Math.abs(bazookaFront / bazookaRear - 0.42) < 0.02, `Expected frontal Bazooka ratio ~0.42, got ${(bazookaFront / bazookaRear).toFixed(3)}`);

  // 3. Heavy ordnance (Tank 105mm Cannon): NOT reduced by frontal small-arms armor
  resetTank();
  sim.projectiles.spawnExplosive({
    origin: new THREE.Vector3(center.x, center.y, center.z + 10),
    velocity: new THREE.Vector3(0, 0, -400),
    owner: p, weaponName: 'Tank Cannon', damage: 135, vehicleDamage: 350,
    antiArmor: true, blastRadius: 10.5, fuse: 2,
    explodeOnImpact: true, gravity: 0, shape: 'shell', radius: 0.17,
  });
  for (let i = 0; i < 10 && sim.projectiles.explosives.length; i++) sim.projectiles.update(DT, sim);
  const shellFront = totalLost();

  resetTank();
  sim.projectiles.spawnExplosive({
    origin: new THREE.Vector3(center.x, center.y, center.z - 10),
    velocity: new THREE.Vector3(0, 0, 400),
    owner: p, weaponName: 'Tank Cannon', damage: 135, vehicleDamage: 350,
    antiArmor: true, blastRadius: 10.5, fuse: 2,
    explodeOnImpact: true, gravity: 0, shape: 'shell', radius: 0.17,
  });
  for (let i = 0; i < 10 && sim.projectiles.explosives.length; i++) sim.projectiles.update(DT, sim);
  const shellRear = totalLost();

  assert.ok(Math.abs(shellFront - shellRear) < 0.1, `Tank cannon must deal full damage front & rear (front=${shellFront}, rear=${shellRear})`);
});

test('soldiers never slide backwards or render 90-deg horizontal, bots react to rear fire, and drones launch from cover with toss animation', t => {
  const sim = newMatch(t, { teamSize: 8, modeId: 'conquest', mapId: 'rolling_hills' });
  const p = sim.player;

  // 1. Backwards crouch never triggers a slide (forward slide still works)
  p.spawnAt(new THREE.Vector3(0, sim.terrain.getHeight(0, 0), 0));
  p.yaw = 0; // facing +Z
  p.velocity.set(0, 0, -9.5); // moving backwards (-Z)
  p.slideGrace = 0.25;
  p.update(DT, { z: -1, crouch: true }, sim.terrain, sim);
  assert.equal(p.slideTimer, 0, 'Running backwards + crouch must never trigger a slide');
  assert.equal(p.crawlBlend, 0, 'Crawl blend must stay 0 so soldiers never render horizontal');

  // 2. Field drone operator moves upright (never 90-deg horizontal crawl) and deploys from cover with throwTime animation
  const redBots = sim.bots.filter(b => b.soldier.team === 'red');
  const op = redBots[3];
  op.update(DT, sim);
  assert.equal(op.soldier.crawlBlend, 0);
  const cover = op._findDroneCover(sim);
  assert.ok(cover, 'Drone operator finds nearby cover to deploy from');
  op.soldier.spawnAt(cover.point.clone());
  op.droneLaunchCooldown = 0;
  op.patrol.rally = null;
  op._droneCover = cover;
  const launched = op._stageAndLaunchQuadDrone(DT, sim, op.patrol, 58);
  assert.ok(launched && op.soldier.activeDrone, 'Drone operator launches quad FPV from cover');
  assert.ok(op.soldier.activeDrone.throwTime > 0.35, 'Bot drone launch triggers arm-toss deployment animation');
  assert.ok(op.soldier.activeDrone.patrol.points.length >= 4, 'Roaming drone has multi-waypoint map search route');

  // 3. Bot shot from behind immediately alerts and acquires the shooter with LOS (even facing away at 45m!)
  for (const s of sim.soldiers) if (s.team === p.team && s !== p) s.alive = false;
  const bot = redBots[0];
  const bx = sim.terrain.airfields.blue.x, bz = sim.terrain.airfields.blue.z;
  bot.soldier.spawnAt(new THREE.Vector3(bx, sim.terrain.getHeight(bx, bz + 45), bz + 45));
  bot.soldier.yaw = 0; // facing +Z
  p.spawnAt(new THREE.Vector3(bx, sim.terrain.getHeight(bx, bz), bz)); // 45m directly BEHIND bot on open apron
  assert.ok(bot._canSeeEnemy(p, sim.terrain), 'Test setup must have direct LOS');
  bot.incoming = null;
  bot.targetEnemy = null;
  bot._pickEnemy(sim);
  assert.equal(bot.targetEnemy, null, 'Unalerted bot does not see 70m directly behind it');
  bot.soldier.takeDamage(12, p, 'Assault Rifle', new THREE.Vector3(0, 0, 2), sim);
  assert.ok(bot.incoming && bot.thinkTimer === 0, 'Hit bot immediately alerts with zero think delay');
  bot._pickEnemy(sim);
  assert.equal(bot.targetEnemy, p, 'Shot bot immediately acquires shooter behind it when LOS exists');
});

test('bots limit snipers and bazookas, avoid mass tank-cover clumping, and push forward from cover to cover', t => {
  const sim = newMatch(t, { teamSize: 16, modeId: 'conquest', mapId: 'rolling_hills' });
  const redBots = sim.bots.filter(b => b.soldier.team === 'red');
  const blueTank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'blue');
  const redTank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'red');
  assert.ok(blueTank && redTank, '16v16 match spawns tanks for both teams');

  // Put a blue driver in the blue tank so red bots see an active armor threat
  blueTank.addOccupant(sim.player, true);
  // Let all red bots run multiple shop cycles with plenty of points
  for (const bot of redBots) {
    bot.soldier.points = 2000;
    bot.vehicleSkipTimer = bot.droneLaunchCooldown = 99;
    for (let k = 0; k < 4; k++) {
      bot.shopTimer = 0;
      bot.update(DT, sim);
    }
  }
  const redSnipers = redBots.filter(b => b.soldier.unlockedWeapons.has('sniper')).length;
  const redBazookas = redBots.filter(b => b.soldier.unlockedWeapons.has('bazooka')).length;
  assert.ok(redSnipers <= 2, `16v16 team should keep snipers rare (<=2), got ${redSnipers}`);
  assert.ok(redBazookas <= 2, `16v16 team should cap bazookas (<=2), got ${redBazookas}`);

  // A bot owning a bazooka switches back to an anti-infantry weapon when shooting at foot soldiers
  const atBot = redBots.find(b => !b.sharpshooter);
  atBot.soldier.points = 2000;
  atBot.soldier.buyWeapon('bazooka');
  assert.equal(atBot.soldier.activeWeaponId, 'bazooka');
  blueTank.removeOccupant(sim.player, sim);
  sim.player.spawnAt(new THREE.Vector3(0, sim.terrain.getHeight(0, 0), 0));
  atBot.soldier.spawnAt(new THREE.Vector3(0, sim.terrain.getHeight(0, 20), 20));
  atBot.targetEnemy = sim.player;
  atBot._lookAndFire(DT, sim.player.getEyeWorldPosition(), 20, sim);
  assert.notEqual(atBot.soldier.activeWeaponId, 'bazooka', 'Bot switches off bazooka when fighting infantry');

  // Mass tank-cover clumping is gone: at most 1 nearby support bot escorts a moving friendly tank
  const redDriver = redBots[0].soldier;
  redTank.addOccupant(redDriver, true);
  redTank.speed = 6.0;
  for (let i = 1; i < redBots.length; i++) {
    const b = redBots[i];
    b.targetEnemy = null;
    b.soldier.spawnAt(new THREE.Vector3(
      redTank.position.x + (i % 4) * 2 - 3,
      sim.terrain.getStandingHeight(redTank.position.x + (i % 4) * 2 - 3, redTank.position.z - 6),
      redTank.position.z - 6
    ));
    b.thinkTimer = 0;
    b.vehicleSkipTimer = b.droneLaunchCooldown = 99;
    b.update(DT, sim);
  }
  const escortCount = redBots.filter(b => b.escortTank === redTank).length;
  assert.ok(escortCount <= 1, `At most 1 bot should escort a friendly tank, got ${escortCount}`);

  // Frontline non-sniper bot engaging an enemy at 45m does NOT freeze in holdingForShot — it pushes forward!
  const pusher = redBots.find(b => !b.sharpshooter && !b.patrol && b.tactic === 'assault' && !b.soldier.vehicle);
  const bx = sim.terrain.airfields.blue.x, bz = sim.terrain.airfields.blue.z;
  sim.player.spawnAt(new THREE.Vector3(bx, sim.terrain.getHeight(bx, bz), bz));
  pusher.soldier.spawnAt(new THREE.Vector3(bx, sim.terrain.getHeight(bx, bz + 45), bz + 45));
  pusher.life = pusher.soldier.spawnGeneration;
  pusher.soldier.selectWeapon('rifle');
  pusher.cover = null;
  pusher.nextCoverTime = 999;
  pusher.targetEnemy = sim.player;
  pusher.thinkTimer = 10;
  pusher.update(DT, sim);
  assert.equal(pusher.holdingForShot, false, 'Assault bot at 45m pushes instead of freezing in holdingForShot');

  // After a brief cover cycle ends, bot sets cover cooldown and remembers lastCoverObstacle to bound forward
  pusher.cover = {
    hold: pusher.soldier.position.clone(),
    peek: pusher.soldier.position.clone(),
    obstacle: { alive: true, kind: 'wall' },
    enemy: sim.player,
    phase: 'hold',
    timer: 0.5,
    life: 0.01,
    preferForward: true,
  };
  const ended = pusher._updateCover(DT, sim, 30);
  assert.equal(ended, false, 'Expired cover returns false so bot resumes pushing');
  assert.ok(pusher.nextCoverTime > sim.elapsed + 1.5, 'Bot gets a push window before taking next cover');
  assert.ok(pusher.lastCoverObstacle !== null, 'Bot remembers last cover obstacle so it bounds to new cover');
});

test('middle-click squad push, armor ricochet feedback, <35% HP sputtering smoke, raised heli ceilings, and standoff heli AI', t => {
  const sim = newMatch(t, { teamSize: 10, modeId: 'conquest', mapId: 'rolling_hills' });
  const p = sim.player;
  sim.deployPlayer();

  // 1. Middle-click squad push directs 2-3 nearby friendly soldiers to push the marked position
  const blueBots = sim.bots.filter(b => b.soldier.team === 'blue');
  const mark = p.position.clone().add(new THREE.Vector3(0, 0, 55));
  for (let i = 0; i < 4 && i < blueBots.length; i++) {
    blueBots[i].soldier.spawnAt(p.position.clone().add(new THREE.Vector3((i - 1.5) * 3, 0, 4)));
    blueBots[i].vehicleSkipTimer = blueBots[i].droneLaunchCooldown = 99;
  }
  assert.ok(sim.squad.pushAtCrosshair(mark, null), 'Middle-click push directive succeeds');
  assert.equal(sim.squad.order, 'push');
  assert.ok(sim.squad.members.length >= 2 && sim.squad.members.length <= 3, `Expected 2-3 directed soldiers, got ${sim.squad.members.length}`);
  assert.equal(sim.squad.marker.visible, true, '3D tactical push marker becomes visible');
  sim.squad.update(DT);
  const directed = sim.squad.members[0];
  directed.update(DT, sim);
  assert.equal(directed.pushing, true, 'Directed squad soldier actively pushes toward the marked point');

  // 2. Frontal tank armor triggers ricochet clank, sparks, and ricochet damage feedback (rear hit does not)
  const redTank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'red');
  const ricochetCalls = [];
  const sparkCalls = [];
  const dmgPopKinds = [];
  sim.sound.playArmorRicochet = (...args) => ricochetCalls.push(args);
  sim.effects.spawnRicochetSparks = (...args) => sparkCalls.push(args);
  sim.hud.spawnDamageNumber = (_pos, _amt, kind) => dmgPopKinds.push(kind);
  redTank.position.set(0, sim.terrain.getHeight(0, 0) + 1, 0);
  redTank.yaw = 0; // front faces +Z
  redTank._syncMesh();
  const frontPoint = redTank.getCenter().add(new THREE.Vector3(0, 0, 3));
  redTank.takeDamage(120, p, 'Bazooka', sim, true, true, { smallArms: true, hitPoint: frontPoint, hitDir: new THREE.Vector3(0, 0, -1) });
  assert.equal(ricochetCalls.length, 1, 'Frontal Bazooka hit plays armor ricochet sound');
  assert.equal(sparkCalls.length, 1, 'Frontal Bazooka hit spawns ricochet sparks');
  assert.equal(dmgPopKinds.at(-1), 'ricochet', 'Frontal Bazooka hit shows ricochet damage feedback');
  const rearPoint = redTank.getCenter().add(new THREE.Vector3(0, 0, -3));
  redTank.takeDamage(120, p, 'Bazooka', sim, true, true, { smallArms: true, hitPoint: rearPoint, hitDir: new THREE.Vector3(0, 0, 1) });
  assert.equal(ricochetCalls.length, 1, 'Rear Bazooka hit does not trigger frontal ricochet');
  assert.notEqual(dmgPopKinds.at(-1), 'ricochet', 'Rear hit is not labeled ricochet');

  // 3. Raised helicopter flight ceilings (hover/orbit up to 155m, free flight up to 280m AGL)
  const redHeli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'red');
  const heliPilot = sim.bots.find(b => b.soldier.team === 'red' && !b.soldier.vehicle);
  assert.ok(redHeli && heliPilot);
  redHeli.addOccupant(heliPilot.soldier, true);
  const groundY = sim.terrain.getHeight(redHeli.position.x, redHeli.position.z);
  redHeli.flightState = 'hover';
  redHeli.hoverAltitude = 140;
  redHeli.setFlightInput(0, 0, 1);
  redHeli.update(DT, sim.terrain, sim);
  assert.ok(redHeli.hoverAltitude > 120, `Raised hover ceiling should allow >120m AGL, got ${redHeli.hoverAltitude}`);
  redHeli.flightState = 'free';
  redHeli.position.y = groundY + 240;
  redHeli.velocity.set(0, 10, 0);
  redHeli.update(DT, sim.terrain, sim);
  assert.ok(redHeli.position.y > groundY + 230, `Raised free ceiling should allow >230m AGL, got ${redHeli.position.y - groundY}`);

  // 4. Bold standoff helicopter climbs above nearby enemy tank sights and retreats when damaged
  const blueTank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'blue');
  blueTank.addOccupant(p, true);
  blueTank.position.set(0, sim.terrain.getHeight(0, 0), 0);
  redHeli.hp = redHeli.maxHp;
  redHeli.position.set(0, sim.terrain.getHeight(0, 95) + 32, 95);
  redHeli.altitudeAGL = 32;
  heliPilot.heliRetreating = false;
  heliPilot.targetEnemy = p;
  heliPilot._updateInHelicopter(DT, sim);
  assert.equal(redHeli.inputLift, 1, 'Heli at 32m AGL near enemy tank climbs to evade tank sights');
  // A tank standing nose-up on a slope reaches higher, so the pilot keeps climbing.
  const settle = altitude => {
    redHeli.position.y = sim.terrain.getHeight(0, 95) + altitude;
    redHeli.altitudeAGL = altitude;
    heliPilot._updateInHelicopter(DT, sim);
    return redHeli.inputLift;
  };
  const level = blueTank.mesh.quaternion.clone().identity();
  blueTank.mesh.quaternion.copy(level);
  blueTank.turretYaw = Math.PI;
  const safe = blueTank.position.y - sim.terrain.getHeight(0, 95) + 72;
  assert.equal(settle(Math.max(safe, 80)), 0, 'Heli above a level tank holds its height');
  blueTank.mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -.25);
  assert.equal(settle(Math.max(safe, 80)), 1, 'Heli climbs over a tank on a slope');
  blueTank.mesh.quaternion.copy(level);

  // When damaged below 48% HP, heli enters retreat back toward home airfield
  redHeli.hp = redHeli.maxHp * 0.32;
  heliPilot._updateInHelicopter(DT, sim);
  assert.equal(heliPilot.heliRetreating, true, 'Damaged helicopter retreats to home airfield');
});

test('bots spot and shoot enemy drones, and each team has distinct skill tiers with a few lions', t => {
  const sim = newMatch(t, { teamSize: 16, modeId: 'conquest', mapId: 'rolling_hills' });
  const redBots = sim.bots.filter(b => b.soldier.team === 'red');
  const blueBots = sim.bots.filter(b => b.soldier.team === 'blue');

  for (const bot of sim.bots) bot.update(DT, sim);
  const redLions = redBots.filter(b => b.skillTier === 'lion');
  const blueLions = blueBots.filter(b => b.skillTier === 'lion');
  const redRookies = redBots.filter(b => b.skillTier === 'rookie');
  assert.ok(redLions.length >= 2 && redLions.length <= 4, `Expected a few red lions (2-4), got ${redLions.length}`);
  assert.ok(blueLions.length >= 2 && blueLions.length <= 4, `Expected a few blue lions (2-4), got ${blueLions.length}`);
  assert.ok(redRookies.length >= 1, `Expected some variation with rookie tier, got ${redRookies.length}`);
  assert.ok(redLions[0].skill.aimScale < redRookies[0].skill.aimScale, 'Lions aim tighter than rookies');
  assert.ok(redLions[0].skill.reactionScale < redRookies[0].skill.reactionScale, 'Lions react faster than rookies');
  assert.ok(redLions[0].skill.spotMult > redRookies[0].skill.spotMult, 'Lions spot farther than rookies');

  // Army ranks & 1940s American (blue) / Russian (red) names match tiers
  assert.ok(sim.player.name.startsWith('Maj. ') && sim.player.rank === 'major', `Player should be Major, got ${sim.player.name}`);
  assert.ok(redLions.every(b => b.soldier.name.startsWith('Capt. ') && b.soldier.rank === 'captain'), 'Red lions are Captains');
  assert.ok(blueLions.every(b => b.soldier.name.startsWith('Capt. ') && b.soldier.rank === 'captain'), 'Blue lions are Captains');
  assert.ok(redRookies.every(b => b.soldier.name.startsWith('Pvt. ') && b.soldier.rank === 'private'), 'Rookies are Privates');
  assert.ok(blueBots.some(b => /Sullivan|Kowalski|Murphy|Callahan/.test(b.soldier.name)), 'Blue team uses 1940s American names');
  assert.ok(redBots.some(b => /Volkov|Petrov|Sokolov|Morozov/.test(b.soldier.name)), 'Red team uses Russian names');
  assert.ok(redLions[0].soldier.rankBadge && redLions[0].soldier.rankBadge.children.length === 2, 'Captains have double gold bars insignia');

  // Infantry bot spots and fires at an enemy drone hovering in LOS (and switches off bazooka if holding one)
  const hunter = redLions.find(b => !b.soldier.vehicle && !b.soldier.carryingFlag) || redBots[0];
  const bx = sim.terrain.airfields.blue.x, bz = sim.terrain.airfields.blue.z;
  hunter.soldier.spawnAt(new THREE.Vector3(bx, sim.terrain.getHeight(bx, bz), bz));
  hunter.soldier.points = 2000;
  hunter.soldier.buyWeapon('bazooka');
  hunter.targetEnemy = null;
  hunter.incoming = null;
  hunter.cover = null;
  hunter.pauseBurstTimer = 0;
  hunter.vehicleSkipTimer = hunter.droneLaunchCooldown = 99;
  sim.player.spawnAt(new THREE.Vector3(bx + 40, sim.terrain.getHeight(bx + 40, bz + 80), bz + 80));
  const drone = sim.drones.launchDrone(sim.player, 0, 0, false);
  assert.ok(drone && drone.alive);
  drone.throwTime = 0;
  drone.position.set(bx, sim.terrain.getHeight(bx, bz + 28) + 9, bz + 28);
  drone.velocity.set(2, 0, 0);
  hunter._pickDroneTarget(sim);
  assert.equal(hunter.targetDrone, drone, 'Bot spots visible enemy drone');
  assert.equal(hunter._shouldShootDrone(100), true, 'Bot prioritizes enemy drone when no closer soldier threat exists');
  const shotsBefore = hunter.soldier.shotSerial;
  hunter.soldier.fireCooldown = 0;
  hunter._lookAndFire(DT, hunter._droneAimPoint(drone, 28), 28, sim, false, true);
  assert.notEqual(hunter.soldier.activeWeaponId, 'bazooka', 'Bot switches off bazooka to shoot drones');
  assert.ok(hunter.soldier.shotSerial > shotsBefore, 'Bot fires at the enemy drone');
});

test('rifle bayonet on V works for players and bots, near-miss bullets trigger whizz, and heli minigun is audible on the ground', t => {
  const sim = newMatch(t, { teamSize: 4, modeId: 'tdm', mapId: 'rolling_hills' });
  const p = sim.player;
  const enemyBot = sim.bots.find(b => b.soldier.team === 'red');
  const enemy = enemyBot.soldier;
  const bx = sim.terrain.airfields.blue.x, bz = sim.terrain.airfields.blue.z;

  // 1. Player bayonet melee on standard rifle damages/kills close enemy in front and respects cooldown
  p.spawnAt(new THREE.Vector3(bx, sim.terrain.getHeight(bx, bz), bz), 0);
  enemy.spawnAt(new THREE.Vector3(bx, sim.terrain.getHeight(bx, bz + 2.2), bz + 2.2), Math.PI);
  const thrustSounds = [];
  const hitSounds = [];
  sim.sound.playBayonetThrust = (...args) => thrustSounds.push(args);
  sim.sound.playBayonetHit = (...args) => hitSounds.push(args);
  const beforeHp = enemy.hp + enemy.shield;
  const bots = sim.bots;
  sim.bots = [];
  assert.equal(p.bayonetAttack(sim, new THREE.Vector3(0, 0, 1)), true, 'Player bayonet executes with standard rifle');
  assert.equal(thrustSounds.length, 1);
  assert.equal(enemy.hp + enemy.shield, beforeHp, 'Nobody is hurt before the blade gets there');
  advance(sim, 12);
  sim.bots = bots;
  assert.equal(hitSounds.length, 1);
  assert.ok((enemy.hp + enemy.shield) < beforeHp - 100 || !enemy.alive, 'Bayonet deals heavy close-quarters damage');
  assert.equal(p.bayonetAttack(sim, new THREE.Vector3(0, 0, 1)), false, 'Bayonet respects cooldown');

  // 2. Bot uses bayonet automatically when close with standard rifle
  enemy.spawnAt(new THREE.Vector3(bx, sim.terrain.getHeight(bx, bz + 2.3), bz + 2.3), Math.PI);
  p.spawnAt(new THREE.Vector3(bx, sim.terrain.getHeight(bx, bz), bz), 0);
  p.hp = 100; p.shield = 50;
  enemy.selectWeapon('rifle');
  enemy.bayonetCooldown = 0;
  enemyBot.targetEnemy = p;
  const pBefore = p.hp + p.shield;
  enemyBot._lookAndFire(DT, p.getEyeWorldPosition(), 2.3, sim);
  for (let i = 0; i < 12; i++) enemy.update(DT, {}, sim.terrain, sim);
  assert.ok(enemy.bayonetCooldown > 0 && (p.hp + p.shield) < pBefore, 'Bot uses rifle bayonet in close quarters');

  // 3. Enemy near-miss bullet triggers playBulletWhizz for the player
  const whizzes = [];
  sim.sound.playBulletWhizz = (...args) => whizzes.push(args);
  p.spawnAt(new THREE.Vector3(bx, sim.terrain.getHeight(bx, bz), bz), 0);
  const eye = p.getEyeWorldPosition();
  sim.projectiles.fireHitscan({
    origin: eye.clone().add(new THREE.Vector3(1.4, 0, -12)),
    direction: new THREE.Vector3(0, 0, 1),
    maxRange: 30,
    owner: enemy,
    damage: 25,
    infantryShot: true,
    engine: sim,
  });
  assert.equal(whizzes.length, 1, 'Close enemy bullet pass triggers bullet whizz sound');

  // 4. Remote helicopter minigun uses ground-audible heli_minigun audio (~235m) so troops nearby hear it,
  // while distant artillery/drone operators back at base do not.
  const heli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'red');
  if (heli) {
    heli.addOccupant(enemy, true);
    const worldShots = [];
    sim.sound.playWorldShot = (...args) => worldShots.push(args);
    heli.minigunSoundCooldown = 0;
    heli.fireMinigun(0.05, sim, p.position.clone());
    assert.ok(worldShots.some(([id, vol, _pos, range]) => id === 'heli_minigun' && vol >= 0.4 && range >= 200 && range <= 250),
      `Expected ~235m heli_minigun ground sound, got ${JSON.stringify(worldShots)}`);
  }
});

test('end-of-match awards and leaderboards work across all four game modes and multiplayer snapshots', t => {
  for (const modeId of ['hardcore', 'conquest', 'ctf', 'tdm']) {
    let endedWinner = null;
    const sim = newMatch(t, { modeId, teamSize: 4 });
    sim.callbacks.onMatchEnd = (winner) => { endedWinner = winner; };

    const p = sim.player;
    const ally = sim.soldiers.find(s => s.team === 'blue' && !s.isPlayer);
    const reds = sim.soldiers.filter(s => s.team === 'red');

    // Simulate real combat feats: bayonet kill, headshot kill, tank destruction, drone intercept, objective capture
    reds[0].takeDamage(250, p, 'Bayonet', null, sim, null, false);
    reds[1].takeDamage(250, p, 'Longshot Sniper', null, sim, null, true);
    const redTank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'red');
    if (redTank) redTank.destroy(ally, 'Bazooka', sim);
    ally.dronesDestroyed += 2;
    ally.objectivesCaptured += 1;
    p.points = 0; // Spending points in the shop must NOT lower leaderboard score!

    sim.endMatch('blue');
    assert.equal(endedWinner, 'blue', `${modeId} triggers onMatchEnd`);

    const summary = computeMatchSummary(sim, 'blue');
    assert.equal(summary.winnerTeam, 'blue');
    assert.equal(summary.teams.blue.rows.length, 4, `${modeId} blue leaderboard has all 4 soldiers`);
    assert.equal(summary.teams.red.rows.length, 4, `${modeId} red leaderboard has all 4 soldiers`);
    assert.ok(summary.player && summary.player.rank >= 1 && summary.player.score >= 200,
      `${modeId} preserves earned score even after spending shop points`);
    assert.ok(summary.awards.some(a => a.id === 'mvp'), `${modeId} awards MVP`);
    assert.ok(summary.awards.some(a => a.id === 'bayonet' && a.winner.id === p.id), `${modeId} awards Cold Steel bayonet`);
    assert.ok(summary.awards.some(a => a.id === 'objective' && a.winner.id === ally.id), `${modeId} awards Objective Hero`);
    if (redTank) {
      assert.ok(summary.awards.some(a => a.id === 'tank_buster' && a.winner.id === ally.id), `${modeId} awards Tank Buster`);
    }

    // Multiplayer snapshot includes the new award counters
    sim.replicaId = () => 1;
    const world = buildWorld(sim);
    const pSnap = world.soldiers.find(s => s.id === p.id);
    assert.equal(pSnap.bayonetKills, 1);
    assert.equal(pSnap.headshotKills, 1);
    assert.ok(pSnap.score >= 200);
  }
});

test('configuring helicopter blocks NPCs and helicopters ignore friendly fire', t => {
  const sim = newMatch(t, { mapId: 'rolling_hills', modeId: 'conquest', teamSize: 12 });
  const blueHeli = sim.vehicles.find(v => v.type === 'helicopter' && v.team === 'blue');
  const blueBot = sim.bots.find(b => b.soldier.team === 'blue');
  assert.ok(blueHeli && blueBot);

  // 1. NPCs must not claim or enter a helicopter while the user is configuring its loadout
  sim.loadoutHelicopter = blueHeli;
  assert.equal(blueBot._pilotFor(blueHeli, sim), null, 'Bot cannot pilot helicopter under configuration');
  const picked = blueBot._considerVehicles(sim);
  assert.notEqual(picked?.veh, blueHeli, 'Bot skips helicopter under configuration');
  sim.loadoutHelicopter = null;

  // 2. Friendly fire deals zero damage to friendly helicopters (direct & explosive)
  const hpBefore = blueHeli.hp;
  const armorBefore = blueHeli.armor;
  blueHeli.takeDamage(200, sim.player, 'Tank Cannon', sim, true);
  assert.equal(blueHeli.hp, hpBefore, 'Friendly takeDamage does not damage helicopter HP');
  assert.equal(blueHeli.armor, armorBefore, 'Friendly takeDamage does not damage helicopter armor');
  const redShooter = sim.soldiers.find(s => s.team === 'red');
  blueHeli.takeDamage(80, redShooter, 'Bazooka', sim, true);
  assert.ok(blueHeli.hp + blueHeli.armor < hpBefore + armorBefore, 'Enemy fire still damages helicopter');
});

test('enemy team fields an AI Major above Lion whose presence energizes nearby troops', t => {
  const sim = newMatch(t, { mapId: 'rolling_hills', modeId: 'tdm', teamSize: 12 });
  sim.step(DT);

  const redMajorBot = sim.bots.find(b => b.soldier.team === 'red' && b.skillTier === 'major');
  const redLionBot = sim.bots.find(b => b.soldier.team === 'red' && b.skillTier === 'lion');
  const redGruntBot = sim.bots.find(b => b.soldier.team === 'red' && b.skillTier === 'regular');
  const blueAllyBot = sim.bots.find(b => b.soldier.team === 'blue' && b.skillTier === 'regular');

  assert.ok(redMajorBot, 'Red team spawns an AI Major commander to counter the human Major');
  assert.ok(redLionBot, 'Red team still fields Lion Captains alongside its Major');
  assert.equal(redMajorBot.soldier.rank, 'major');
  assert.ok(redMajorBot.soldier.name.startsWith('Maj. '), `Enemy Major has Maj. rank: ${redMajorBot.soldier.name}`);
  assert.equal(redMajorBot.soldier.shield, 50, 'Enemy Major starts with 50 shield like a player Major');
  assert.ok(redMajorBot.skill.aimScale < redLionBot.skill.aimScale, 'Major aim is sharper than Lion');
  assert.ok(redMajorBot.skill.reactionScale < redLionBot.skill.reactionScale, 'Major reacts faster than Lion');

  // Commander aura: nearby troops (within 28m) are energized and gain steadier aim & faster reload
  const majorPos = redMajorBot.soldier.position;
  redGruntBot.soldier.position.copy(majorPos).add(new THREE.Vector3(10, 0, 0));
  redGruntBot.update(DT, sim);
  assert.equal(redGruntBot.soldier.energized, true, 'Red troop near enemy Major is energized');
  const energizedSettle = redGruntBot._aimSettle();

  // Moving beyond 28m drops the aura
  redGruntBot.soldier.position.copy(majorPos).add(new THREE.Vector3(45, 0, 0));
  redGruntBot.update(DT, sim);
  assert.equal(redGruntBot.soldier.energized, false, 'Red troop far from Major is not energized');
  assert.ok(energizedSettle < redGruntBot._aimSettle(), 'Energized aura improves aim steadiness');

  // Human player Major also energizes nearby Blue troops!
  blueAllyBot.soldier.position.copy(sim.player.position).add(new THREE.Vector3(8, 0, 0));
  blueAllyBot.update(DT, sim);
  assert.equal(blueAllyBot.soldier.energized, true, 'Blue troop near player Major is energized');
});

test('Petra has three open Treasury entrances and tank approaches to both rims', t => {
  const sim = newMatch(t, { mapId: 'petra' });
  const { terrain, player } = sim;
  const hall = terrain.structureSites.find(site => site.plan === 'treasury');
  assert.equal(hall.doors.length, 3);
  for (const door of hall.doors) {
    assert.ok(terrain.navigation.canWalk(door.outside, door.inside));
    assert.ok(terrain.navigation.canWalk(door.inside, door.outside));
  }
  const tank = sim.vehicles.find(v => v.id === 'blue_tank');
  tank.addOccupant(player);
  // Follow the Siq from each approach with normal throttle and steering.
  for (const side of [-1, 1]) {
    const points = terrain.battlefield.road.filter(([,z]) => z*side >= 0);
    if (side > 0) points.reverse();
    const [startX,startZ] = points.shift();
    tank.position.set(startX, 6, startZ);
    tank.yaw = side > 0 ? Math.PI : 0;
    tank.speed = 0;
    for (const [x,z] of points) {
      for (let i = 0; i < 360; i++) {
        const dx = x-tank.position.x, dz = z-tank.position.z;
        if (Math.hypot(dx,dz) < 6) break;
        const error = Math.atan2(dx,dz)-tank.yaw;
        tank.setDriveInput(1, THREE.MathUtils.clamp(2*Math.sin(error),-1,1));
        tank.update(DT, terrain, sim);
      }
      assert.ok(Math.hypot(x-tank.position.x,z-tank.position.z) < 6, 'Siq waypoint ' + [x,z]);
    }
  }
  const rim = 52 * terrain.mapDef.scale;
  for (const x of [-rim, rim]) for (const side of [-1, 1]) {
    tank.turnRate = 0;
    tank.position.set(x, 6, side * 275);
    tank.yaw = side > 0 ? Math.PI : 0;
    tank.speed = 0;
    for (let i = 0; i < 900 && tank.position.z * side > 125; i++) {
      tank.setDriveInput(1, 0);
      tank.update(DT, terrain, sim);
    }
    assert.ok(tank.position.z * side <= 125 && tank.position.y >= 37, tank.position.toArray().join(','));
  }
  for (const z of [-50, 50]) {
    const gun = new THREE.Vector3(-rim, 40.5, z);
    const target = new THREE.Vector3(rim, 40.5, z);
    assert.ok(!terrain.structureBetween(gun, target));
    for (let x = -rim; x < rim; x++) assert.ok(terrain.getHeight(x,z) < gun.y);
  }
});

test('Petra Hardcore 32v32 fields two tanks per side and has protected rim positions', t => {
  const { terrain, vehicles } = newMatch(t, { mapId: 'petra', modeId: 'hardcore', teamSize: 32 });
  for (const team of ['blue','red']) {
    assert.equal(vehicles.filter(v => v.team === team && v.type === 'tank').length, 2);
  }
  const scale = terrain.mapDef.scale;
  for (const side of [-1,1]) for (const z of [-60,-44,-30,-17,17,30,44,60]) {
    const height = x => terrain.getHeight(side*x*scale, z*scale);
    assert.ok(height(35) - height(38) > 1, 'cover toward the canyon');
  }
});

test('tank climb limit checks momentum, reverse and diagonal approaches but permits descent', t => {
  const sim = newMatch(t);
  const tank = sim.vehicles.find(v => v.id === 'blue_tank');
  tank.addOccupant(sim.player);
  const travel = (degrees, yaw, throttle) => {
    sim.terrain.getHeight = (x,z) => 90 + z*Math.tan(THREE.MathUtils.degToRad(degrees));
    tank.position.set(0,90.18,0);
    tank.yaw = yaw;
    tank.grounded = true;
    tank.speed = throttle*8;
    tank.setDriveInput(throttle,0);
    tank.update(DT,sim.terrain,sim);
    return tank.position.z;
  };
  assert.ok(travel(54,0,1) > 0);
  assert.equal(travel(56,0,1),0);
  assert.equal(travel(56,Math.PI,-1),0);
  assert.equal(travel(60,Math.PI/4,1),0);
  assert.ok(travel(60,0,-1) < 0);
});

test('NPC minigun respects bank and pitch, and flight distinguishes descent from free fall', t => {
  const sim = newMatch(t, { teamSize: 10 });
  const heli = sim.vehicles.find(v => v.id === 'red_heli');
  const pilot = sim.soldiers.find(s => s.team === 'red');
  heli.addOccupant(pilot);
  heli.position.set(0,90,0);
  heli.mesh.rotation.set(.3,.6,.2,'YXZ');
  let shot;
  sim.projectiles.fireHitscan = ({direction}) => { shot = direction.clone(); };
  heli.fireMinigun(.1,sim,new THREE.Vector3(60,180,80));
  assert.ok(Math.abs(shot.applyQuaternion(heli.mesh.quaternion.clone().invert()).y) < 1e-6);
  const lift = input => {
    heli.velocity.set(0,0,0);
    heli.setFlightInput(0,0,input);
    heli.update(DT,sim.terrain,sim);
    return heli.velocity.y;
  };
  assert.ok(-lift(-1) > lift(1));
  heli.removeOccupant(pilot, sim, { bailOut: true });
  heli.velocity.y = 0;
  heli.update(DT,sim.terrain,sim);
  assert.ok(heli.velocity.y < 0 && heli.velocity.y > -9.8*DT);
  for (let i=0;i<16;i++) heli.update(DT,sim.terrain,sim);
  const before = heli.velocity.y;
  heli.update(DT,sim.terrain,sim);
  assert.ok(Math.abs((heli.velocity.y-before)/DT + 9.8) < 1e-6);
});

test('drone descent is faster than climb at equal lift input', t => {
  const sim = newMatch(t);
  const drone = sim.drones.launchDrone(sim.player, 0, 0);
  drone.position.set(0,80,0);
  drone.throwTime = 0;
  const lift = input => {
    drone.velocity.set(0,0,0);
    drone.liftBlend = drone.inputLift = input;
    sim.drones.update(DT,sim);
    return drone.velocity.y;
  };
  const up = lift(1), down = lift(-1);
  assert.ok(up > 0 && -down > up);
});

test('tank crews prioritize visible armor across Petra over nearby infantry', t => {
  const sim = newMatch(t, { teamSize: 3, mapId: 'petra' });
  const bot = sim.bots.find(b => b.soldier.team === 'blue');
  const tank = sim.vehicles.find(v => v.id === 'blue_tank');
  const enemy = sim.vehicles.find(v => v.id === 'red_tank');
  const [driver, infantry] = sim.soldiers.filter(s => s.team === 'red');
  tank.addOccupant(bot.soldier);
  enemy.addOccupant(driver);
  tank.position.set(-97.5,38.18,50);
  enemy.position.set(97.5,38.18,50);
  infantry.position.set(-97.5,38,70);
  bot.targetEnemy = infantry;
  tank.turretYaw = Math.PI/2;
  let fired = false;
  tank.fireCannon = () => { fired = true; };
  bot._updateInTank(.15,sim);
  assert.equal(bot._laidOn,driver);
  assert.ok(fired);
  sim.terrain.hasLineOfSight = () => false;
  tank.turretYaw = 0;
  bot._updateInTank(DT,sim);
  assert.equal(bot._laidOn,infantry);
});

test('Petra tank AI drives from the pads to opposing ridges and fires across the canyon', t => {
  const sim = newMatch(t, { teamSize: 6, mapId: 'petra' });
  const crews = sim.vehicles.filter(v => v.type === 'tank').map(tank => {
    const bot = sim.bots.find(b => b.soldier.team === tank.team && !b.soldier.vehicle);
    tank.addOccupant(bot.soldier);
    return { tank, bot };
  });
  const firingTeams = new Set();
  for (const { tank } of crews) {
    tank.fireCannon = (_, point) => {
      if (tank.position.y > 35 && point.y > 35 && point.x*tank.position.x < 0) firingTeams.add(tank.team);
    };
  }
  for (let i=0; i<1350; i++) {
    sim.elapsed += DT;
    for (const {tank,bot} of crews) {
      bot._updateInTank(DT,sim);
      tank.update(DT,sim.terrain,sim);
    }
  }
  for (const {tank} of crews) assert.ok(tank.position.y>35 && Math.abs(tank.position.x)>90,tank.id);
  assert.equal(firingTeams.size,2);
});

test('Siq stairs can be walked both ways and both teams can repeatedly use the ammo rooms', t => {
  const sim = newMatch(t, { mapId:'petra' });
  const {terrain,player} = sim;
  const site = terrain.structureSites.find(s=>s.plan==='siq');
  for (const side of [-1,1]) {
    player.spawnAt(new THREE.Vector3(site.x+11.25,side<0 ? 6.12 : 38,side*34));
    for (let i=0;i<600 && player.position.z*side>-34;i++) player.update(DT,{x:0,z:-side},terrain,sim);
    assert.ok(player.position.z*side <= -34);
    assert.ok(Math.abs(player.position.y-(side<0 ? 38 : 6.12))<.1);
  }
  const stores = sim.loot.drops.filter(d=>d.magazine);
  assert.equal(stores.length,2);
  for (const d of stores) {
    for (const door of site.doors) {
      const path = terrain.navigation.findPath(door.outside,d.pos);
      assert.ok(path.at(-1).distanceTo(d.pos)<1);
    }
    for (const s of sim.soldiers) {
      s.spawnAt(d.pos.clone());
      s.reserveAmmo.rifle = 0;
    }
    sim.loot.update(DT,sim);
    assert.ok(sim.soldiers.every(s=>s.reserveAmmo.rifle>0));
    assert.ok(sim.loot.drops.includes(d));
  }
});

test('infantry seek nearby Petra foxholes and crouch under fire', t => {
  const sim = newMatch(t, {mapId:'petra'});
  const bot = sim.bots[0], s = bot.soldier, pit = sim.terrain.ridgeHoles[0];
  const x = pit.x-7;
  s.spawnAt(new THREE.Vector3(x,sim.terrain.getHeight(x,pit.z),pit.z));
  bot.nextPit = 0;
  bot.nextMagazine = 99;
  bot.incoming = {until:10};
  let crouched = false;
  for (let i=0;i<150;i++) {
    sim.elapsed += DT;
    bot.pathTimer -= DT;
    bot._useFieldPositions(DT,sim,1,false,Infinity);
    if (s.isCrouching && s.position.distanceTo(pit)<2.4) crouched = true;
  }
  assert.ok(bot.pit===pit && crouched);
});

test('a flank needs a sighting or incoming fire and elevated fire takes time to locate', t => {
  const sim = newMatch(t), b = sim.bots[0], p = sim.player;
  b.soldier.position.set(0,70,0);
  b.soldier.yaw = 0;
  p.position.set(10,70,0);
  b._pickEnemy(sim);
  assert.ok(!b.targetEnemy);
  b.noticeIncoming(-1,0,0);
  b._pickEnemy(sim);
  assert.equal(b.targetEnemy,p);
  b.targetEnemy = null;
  p.position.set(0,90,30);
  b._pickEnemy(sim);
  assert.ok(!b.targetEnemy);
  b.noticeIncoming(0,-1,0,true,true);
  sim.elapsed = .5;
  b._pickEnemy(sim);
  assert.ok(!b.targetEnemy);
  sim.elapsed = 2.5;
  b._pickEnemy(sim);
  assert.equal(b.targetEnemy,p);
});

test('Flanders infantry advance along communication trenches from both sides', t => {
  const sim = newMatch(t, { mapId: 'flanders_field' });
  const bot = sim.bots[0], s = bot.soldier;
  const { terrain } = sim;
  const at = z => new THREE.Vector3(0, terrain.getStandingHeight(0, z), z);
  for (const side of [-1, 1]) {
    s.spawnAt(at(side * 225));
    bot.path.length = 0;
    bot.pathTimer = 0;
    const goal = at(side * 30);
    const previous = s.position.clone();
    let covered = 0;
    for (let frame = 0; frame < 1800 && s.position.distanceTo(goal) > 2.4; frame++) {
      bot.pathTimer -= DT;
      bot._moveToward(DT, goal, sim, true);
      const { x, z } = s.position;
      if (terrain.mapDef.trenchProfile(x, z).communication > .3) {
        covered += previous.distanceTo(s.position);
      }
      previous.copy(s.position);
    }
    assert.ok(s.position.distanceTo(goal) <= 2.4, 'reaches the front');
    assert.ok(covered > 90, 'travelled ' + covered + ' m in communication trenches');
  }
});

test('Flanders bot ducks out of sight in a trench and peeks over the bank', t => {
  const sim = newMatch(t, { mapId: 'flanders_field' });
  const bot = sim.bots[0], s = bot.soldier, { terrain } = sim;
  s.spawnAt(new THREE.Vector3(-16, terrain.getStandingHeight(-16, 80), 80));
  const threat = s.position.clone().add(new THREE.Vector3(0, 1.4, -18));
  assert.ok(terrain.hasLineOfSight(threat, s.getEyeWorldPosition()));
  bot.incoming = { point: threat, until: 4 };
  let hidden = false, peeked = false;
  for (let frame = 0; frame < 90; frame++) {
    sim.elapsed += DT;
    bot.update(DT, sim);
    const inside = terrain.mapDef.inTrench(s.position.x, s.position.z);
    const visible = terrain.hasLineOfSight(threat, s.getEyeWorldPosition());
    if (inside && s.isCrouching && !visible) hidden = true;
    if (hidden && bot.cover?.phase === 'peek' && visible) peeked = true;
  }
  assert.ok(hidden && peeked);
});

test('carrier stairs connect the decks and floors separate flags and gunfire', t => {
  const sim = newMatch(t, { mapId: 'helicopter_carrier', modeId: 'ctf' });
  const { player, terrain, mode } = sim;
  const p = (x,y,z) => new THREE.Vector3(x,y,z);
  for (const target of [terrain.redBase, p(0,4,0), p(16,13,0), p(0,18,0), p(16,23,0), p(16,28,8)]) {
    const path = terrain.navigation.findPath(terrain.blueBase, target);
    assert.ok(path.at(-1)?.distanceTo(target) < .01, target.toArray().join(','));
  }
  for (const [x,low,high,a,b] of [[20,9,18,94,114],[-12,4,9,70,82],[12,18,23,-8,2]]) {
    for (const direction of [1,-1]) {
      player.spawnAt(p(x,direction>0?low:high,direction>0?a-1:b+1));
      for (let i=0; i<150 && (direction>0 ? player.position.z<b+.5 : player.position.z>a-.5); i++)
        player.update(DT, {x:0,z:direction}, terrain, sim);
      assert.equal(player.position.y, direction>0 ? high : low, JSON.stringify(player.position));
    }
  }
  assert.ok(terrain.structureBetween(p(0,10,108),p(0,19,108)));
  for (const y of [18,4,9]) {
    player.spawnAt(p(0,y,108));
    mode.onUpdate(DT);
    assert.equal(Boolean(player.carryingFlag), y===9);
  }
  mode.onSoldierKilled(player);
  assert.equal(mode.flags.red.position.y,9.35);
});

test('carrier well decks launch out to sea and either team can take the single island gun', t => {
  const sim = newMatch(t, { mapId: 'helicopter_carrier', modeId: 'ctf' });
  const { artillery, terrain, player } = sim;
  for (const boat of sim.vehicles.filter(v => v.type === 'gunboat')) {
    const driver = sim.soldiers.find(s => s.team === boat.team);
    driver.spawnAt(new THREE.Vector3(-22,1.6,Math.sign(boat.position.z)*99.5));
    assert.equal(sim.findNearestEnterableVehicle(driver)?.id, boat.id);
    assert.ok(boat.addOccupant(driver,true));
    for (let i=0; i<60; i++) { boat.throttle = 1; boat.update(DT,terrain,sim); }
    assert.ok(boat.position.x < -36);
    boat.removeOccupant(driver,sim);
  }
  const gun = artillery.forTeam('red');
  assert.equal(artillery.stations.length,1);
  assert.ok(Math.abs(gun.position.x)-28 > 300);
  assert.equal(artillery.forTeam('blue'),gun);
  artillery.update(40);
  assert.equal(gun.operator,null);
  assert.equal(gun.shots.length,0);
  const rival = sim.soldiers.find(s => s.team !== player.team);
  for (const s of [player,rival]) s.spawnAt(gun.computerPos);
  const drone = artillery.operate(player);
  assert.ok(drone);
  assert.equal(artillery.operate(rival,true),null);
  drone.position.set(0,70,52);
  drone.overhead=true;
  drone.gimbal=-Math.PI/2;
  assert.equal(artillery.solution(drone).state,'ready');
  assert.ok(artillery.fire(drone));
  assert.equal(gun.shots.length,1);
  artillery.recall(drone);
  artillery.update(DT);
  artillery.update(20);
  assert.ok(artillery.operate(rival,true));
  assert.equal(gun.operator,rival);
});

test('carrier assault squads cross both ways and rejoin hangar objectives', t => {
  const sim = newMatch(t, { mapId: 'helicopter_carrier', teamSize: 16, modeId: 'tdm' });
  const slots = [1, 2, 4, 6, 7, 9];
  const bots = sim.bots.filter(b => slots.includes((b.soldier.id - 1) % sim.teamSize));
  assert.equal(bots.length, 12);
  for (const bot of bots) bot._pickEnemy = () => {};
  for (let i = 0; i < 1650; i++) {
    sim.elapsed += DT;
    for (const bot of bots) bot.update(DT, sim);
  }
  for (const bot of bots) {
    const { advance } = bot.mapState;
    assert.equal(advance.index, advance.route.length, advance.lane);
    const { position, team } = bot.soldier;
    assert.ok(position.z * (team === 'blue' ? 1 : -1) > 75, advance.lane);
    assert.equal(position.y, 9);
  }
});

test('carrier boat crew boards from below and clears the port well', t => {
  const sim = newMatch(t, { mapId: 'helicopter_carrier', teamSize: 8, modeId: 'tdm' });
  const boat = sim.vehicles.find(v => v.type === 'gunboat' && v.team === 'blue');
  const bot = sim.bots.find(b => b.soldier.id === 6);
  bot._pickEnemy = () => {};
  bot._considerVehicles = () => ({ veh: boat, preferDriver: true });
  let descended = false;
  for (let i = 0; i < 900; i++) {
    sim.elapsed += DT;
    bot.update(DT, sim);
    if (!bot.soldier.vehicle && bot.soldier.position.y < 5) descended = true;
    boat.update(DT, sim.terrain, sim);
  }
  assert.ok(descended);
  assert.equal(boat.occupants[0]?.id, bot.soldier.id);
  assert.ok(boat.position.x < -60 && boat.position.z > -80);
});

test('carrier decks keep a steady walking speed over hidden hull seams', t => {
  const sim = newMatch(t, { mapId: 'helicopter_carrier' });
  const { player, terrain } = sim;
  // Slowest and fastest speed once the soldier is up to pace.
  const walk = (x, y, z, dx, dz, steps) => {
    player.spawnAt(new THREE.Vector3(x, y, z));
    let low = Infinity, high = 0;
    for (let i = 0; i < steps; i++) {
      player.update(DT, { x: dx, z: dz }, terrain, sim);
      if (i < 15) continue;
      const speed = Math.hypot(player.velocity.x, player.velocity.z);
      low = Math.min(low, speed);
      high = Math.max(high, speed);
    }
    return { low, high };
  };
  const full = 7.45;
  // The forecastle beyond the end rail, then the flight deck beside and across a boat well.
  const end = terrain.obstacles.filter(o => o.baseY === 18 && Math.abs(Math.abs(o.z) - 139.8) < .01 && o.halfWidth > 20);
  assert.equal(end.length, 2);
  for (const rail of end) rail.alive = false;
  for (const [name, ...path] of [
    ['bow outbound', 0, 18, -130, 0, -1, 75],
    ['bow inbound', 0, 17.8, -152, 0, 1, 75],
    ['along the well', -16.5, 18, -84, 0, -1, 130],
    ['out over the well', -6, 18, -102, -1, 0, 70],
    ['back from the well', -25, 18, -102, 1, 0, 70],
  ]) {
    const { low, high } = walk(...path);
    assert.ok(low > full * .97 && high < full * 1.03, name + ': ' + low.toFixed(2) + ' to ' + high.toFixed(2));
    assert.ok(player.position.y > 17.7, name + ' stays on the flight deck');
  }
  // The island is real ground, so its beach still slows a climb.
  const beach = walk(-322, terrain.getHeight(-322, 0), 0, -1, 0, 40);
  assert.ok(beach.low < full * .9, 'beach climb ' + beach.low.toFixed(2));
});

test('carrier chain-link stops bodies and thrown grenades but not shots or sight', t => {
  const sim = newMatch(t, { mapId: 'helicopter_carrier' });
  const { player, terrain, projectiles } = sim;
  const enemy = sim.soldiers.find(s => s !== player);
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const shoot = (origin, target) => projectiles.traceShot({ origin, direction: target.clone().sub(origin).normalize(),
    maxRange: 60, owner: player, infantryShot: true, rewind: false, engine: sim });

  // Across the flight deck's edge at railing height, from outside the hull.
  const outside = v(36, 18.5, 60), inside = v(22, 18.5, 60);
  assert.ok(terrain.findHitObstacle(v(27.85, 18.5, 60))?.seeThrough);
  assert.ok(terrain.hasLineOfSight(outside, inside));
  enemy.spawnAt(v(22, 18, 60));
  assert.equal(shoot(outside, enemy.position.clone().setY(18.6)).hitSoldier, enemy);

  // A rocket carries on through; a thrown grenade does not.
  const rocket = { origin: inside.clone(), velocity: v(60, 0, 0), owner: player, weaponName: 'Test', damage: 1,
    blastRadius: 1, fuse: 9, gravity: 0, shape: 'missile', explodeOnImpact: true };
  projectiles.spawnExplosive(rocket);
  for (let i = 0; i < 8; i++) projectiles.update(DT, sim);
  assert.ok(projectiles.explosives[0]?.pos.x > 34, 'rocket clears the railing');
  projectiles.clear();
  projectiles.spawnExplosive({ ...rocket, origin: v(26, 18.5, 60), velocity: v(14, 1, 0), gravity: 20, shape: 'grenade', explodeOnImpact: false });
  for (let i = 0; i < 40; i++) projectiles.update(DT, sim);
  assert.ok(projectiles.explosives[0].pos.x < 27.9, 'grenade stays on deck');
  projectiles.clear();

  // Bodies still stop at it.
  player.spawnAt(v(25, 18, 60));
  for (let i = 0; i < 60; i++) player.update(DT, { x: 1, z: 0 }, terrain, sim);
  assert.ok(player.position.x < 27.8 && player.position.y === 18);

  // Hull plating below the same railing, and the stair walls up to deck level, stay solid.
  assert.ok(!terrain.hasLineOfSight(v(36, 6, 60), v(22, 6, 60)));
  enemy.spawnAt(v(22, 4, 60));
  assert.ok(shoot(v(36, 5, 60), enemy.position.clone().setY(5)).hitObstacle);
  assert.ok(!terrain.hasLineOfSight(v(24, 17, 30), v(20, 17, 30)));
  assert.ok(terrain.hasLineOfSight(v(24, 18.5, 30), v(20, 18.5, 30)));

  // Nothing with holes in it is offered as cover.
  for (const o of terrain.obstacles) if (o.seeThrough) assert.ok(o.fixed && o.height <= 1);
});

const sprintShare = (t, mapId, rationed = true) => {
  const sim = newMatch(t, { mapId, teamSize: 16, modeId: 'hardcore' });
  const tactics = sim.terrain.mapDef.npcPackage;
  const rules = tactics?.sprint;
  if (!rationed) delete tactics.sprint;
  let foot = 0, sprint = 0, top = 0;
  try {
    for (let i = 0; i < 600; i++) {
      sim.step(DT);
      for (const { soldier: s } of sim.bots) {
        if (!s.alive || s.vehicle || s.parachuting || s.activeDrone) continue;
        foot++;
        if (!s.isSprinting || s.energized || !s.onGround) continue;
        sprint++;
        top = Math.max(top, Math.hypot(s.velocity.x, s.velocity.z));
      }
    }
  } finally { if (!rationed) tactics.sprint = rules; }
  return { share: sprint / foot, top };
};

test('bots ration sprinting on the carrier only, and keep their top speed', t => {
  const carrier = sprintShare(t, 'helicopter_carrier'), before = sprintShare(t, 'helicopter_carrier', false);
  assert.ok(carrier.share > .03 && carrier.share < .17, 'carrier share ' + carrier.share.toFixed(3));
  assert.ok(carrier.share < before.share * .55, 'down from ' + before.share.toFixed(3));
  // 7.45 m/s at the same 1.48 multiplier the player uses.
  assert.ok(carrier.top > 10.9, 'top speed ' + carrier.top.toFixed(2));
  assert.equal(listMaps().filter(map => map.npcPackage?.sprint).map(map => map.id).join(), 'helicopter_carrier');
});

test('bots on other maps still sprint freely', t => {
  const hills = sprintShare(t, 'rolling_hills');
  assert.ok(hills.share > .15, 'other maps still sprint freely: ' + hills.share.toFixed(3));
});

test('a bot beside its empty tank boards it instead of leaving for the artillery', t => {
  for (const mapId of ['rolling_hills', 'desert_dunes']) {
    const sim = newMatch(t, { mapId, modeId: 'conquest', teamSize: 3 });
    const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === 'red');
    const bot = sim.bots.find(b => b.soldier.id === sim.teamSize + 2);
    bot.thinkTimer = 1;
    bot.soldier.position.copy(tank.position).x += 4;
    assert.ok(bot.soldier.position.distanceTo(sim.artillery.forTeam('red').computerPos) < 85);
    bot.update(DT, sim);
    assert.equal(tank.occupants[0], bot.soldier, mapId);
  }
});

test('bots of both teams follow the same rules', t => {
  const sim = newMatch(t, { mapId: 'rolling_hills', teamSize: 12 });
  const roster = team => sim.bots.filter(b => b.soldier.team === team && b.soldier.slot > 1)
    .map(b => [b.soldier.slot, b.soldier.rank, b.vehicleRole, b.tactic, b.flankSign, b.flankWidth]);
  assert.equal(roster('blue').length, 11);
  assert.deepEqual(roster('blue'), roster('red'));

  sim.elapsed = 20; // the head start that the human's own team gives is over
  sim.player.position.set(0, 0, 0);
  for (const team of ['blue', 'red']) {
    const driver = sim.bots.find(b => b.soldier.team === team && b.soldier.slot === 2);
    const tank = sim.vehicles.find(v => v.type === 'tank' && v.team === team);
    driver.soldier.position.copy(tank.position).x += 4;
    assert.equal(driver._considerVehicles(sim)?.veh, tank, `${team} tank driver`);

    const helicopter = sim.vehicles.find(v => v.type === 'helicopter' && v.team === team);
    helicopter.addOccupant(sim.bots.find(b => b.soldier.team === team && b.soldier.slot === 4).soldier);
    assert.ok(helicopter.botOutfitted, `${team} helicopter weapons`);
  }
});

test('a bayonet lunge reaches under two metres past the blade and needs real aim', t => {
  const sim = newMatch(t, { mapId: 'rolling_hills' });
  sim.bots = [];
  const p = sim.player, enemy = sim.soldiers.find(s => s !== p), field = sim.terrain.airfields.blue;
  const at = (x, z) => new THREE.Vector3(field.x + x, sim.terrain.getHeight(field.x + x, field.z + z), field.z + z);
  // The crosshair looks past the right shoulder, so an enemy under it stands 1.02 m to that side.
  const lunge = (distance, offAim, dt) => {
    p.spawnAt(at(0, 0), 0);
    enemy.spawnAt(at(-1.02 + offAim, distance), Math.PI);
    enemy.hp = 1000;
    sim.cameraRig.yaw = sim.cameraRig.pitch = 0;
    for (let i = 0; i < 10; i++) sim.step(dt);
    sim.input.setFrame({ keys: ['KeyV'] });
    sim.step(dt);
    sim.input.setFrame();
    for (let time = 0; time < .6; time += dt) sim.step(dt);
    return enemy.hp < 1000;
  };
  for (const dt of [1 / 30, 1 / 60, 1 / 144]) {
    assert.ok(lunge(1, 0, dt) && lunge(2.5, 0, dt) && lunge(3.3, 0, dt), `hits under the crosshair at ${dt}`);
    assert.ok(!lunge(3.7, 0, dt), `falls short at 3.7 m at ${dt}`);
    assert.ok(!lunge(2.5, 1, dt) && !lunge(2.5, -1, dt), `misses a metre off the crosshair at ${dt}`);
  }
});

test('gunfire follows the firing weapon and heavy MG reports follow individual rounds', () => {
  const sound = new SoundFX();
  sound.ctx = { state: 'running', currentTime: 0 };
  const calls = [];
  sound._playSample = (key, options) => {
    calls.push({ key, options, time: sound.ctx.currentTime });
    return true;
  };
  for (const weapon of ['rifle', 'sniper', 'anti_tank_rifle', 'heavy_mg', 'smg', 'shotgun']) {
    const sample = weapon === 'anti_tank_rifle' ? 'sniper' : weapon;
    sound.samples[sample + '_distant'] = {};
    sound.ctx.currentTime++;
    sound.playShot(weapon, .3, .2, 90);
    assert.deepEqual(calls.splice(0).map(c => c.key), [sample + '_distant']);
    sound.playShot(weapon);
    const near = calls.splice(0);
    assert.equal(near[0].key, sample);
    if (sample === 'sniper') assert.equal(near[1].key, 'bolt');
  }
  for (let round = 0; round < 10; round++) {
    sound.ctx.currentTime = 10 + round / WEAPONS.heavy_mg.fireRate;
    sound.playShot('heavy_mg');
  }
  assert.equal(calls.length, 10);
  for (const [i, call] of calls.entries()) {
    assert.equal(call.key, 'heavy_mg');
    assert.equal(call.time, 10 + i / 10);
    assert.equal(call.options.rateJitter, 0);
  }
  sound.playReload('charge');
  assert.equal(calls.at(-1).options.reverb, 0);
});

test('rifle support hand follows the foregrip in carry, aim, fire, run and sprint', () => {
  const model = CHARACTER_MODELS.soldier;
  const rig = model.buildRig({ primary: 1, dark: 1, accent: 1 });
  for (const pose of [{}, { aiming: true }, { firing: true }, { moveRatio: 1 }, { moveRatio: 1, sprinting: true }]) {
    const state = { onGround: true, rifle: true, pitch: 0, moveRatio: 0, localForward: 1, animPhase: 0, ...pose };
    for (let frame = 0; frame < 40; frame++) {
      model.motionProfile.animate(rig, state, 1 / 60);
      const hand = rig.leftElbow.localToWorld(new THREE.Vector3(0, -.36, 0));
      rig.weaponMount.worldToLocal(hand);
      assert.ok(hand.distanceTo(new THREE.Vector3(0, -.027, .45)) < .055, hand.toArray().join(','));
    }
  }
});

test('both hands stay on the rifle and the left boot leads through a bayonet thrust', t => {
  const sim = newMatch(t, { mapId: 'rolling_hills' });
  sim.bots = [];
  const p = sim.player, { rig } = p, grip = new THREE.Vector3(), hand = new THREE.Vector3();
  if (!rig.leftFoot) return;
  p.bayonetAttack(sim);
  sim.replicaId = () => 1;
  assert.ok(buildWorld(sim).soldiers.find(s => s.id === p.id).bayonet[1] > 0, 'other players get to see the thrust');
  let lead = 0;
  for (let i = 0; i < 30; i++) {
    sim.step(1 / 60);
    rig.root.updateMatrixWorld(true);
    grip.set(0, -.059, .02);
    rig.weaponMount.localToWorld(grip);
    rig.rightElbow.localToWorld(hand.set(0, -.335, 0));
    assert.ok(hand.distanceTo(grip) < .03, `right hand leaves the grip by ${hand.distanceTo(grip)}`);
    rig.leftElbow.localToWorld(hand.set(0, -.36, 0));
    rig.weaponMount.worldToLocal(hand);
    assert.ok(hand.distanceTo(grip.set(0, -.027, .45)) < .065, 'support hand stays on the foregrip');
    if (i === 14) {
      const straight = new THREE.Quaternion();
      assert.ok(rig.leftElbow.quaternion.angleTo(straight) < .04, 'left arm fully extended');
      const bend = rig.rightElbow.quaternion.angleTo(straight);
      assert.ok(bend > .1 && bend < .55, 'right elbow slightly bent');
    }
    lead = Math.max(lead, rig.gait.leftBoot.pos.z - rig.gait.rightBoot.pos.z);
  }
  assert.ok(lead > .7, `step of ${lead}`);
});

test('an anti-tank rifle downs a helicopter in as many hits as it takes a tank from the side', t => {
  const sim = newMatch(t, { teamSize: 20, mapId: 'rolling_hills' });
  sim.bots = [];
  sim.soldiers = [sim.player];
  const w = WEAPONS.anti_tank_rifle;
  assert.ok(w.scoped);
  const hits = type => {
    const v = sim.vehicles.find(v => v.type === type && v.team === 'red');
    v.position.y += 40;
    v.mesh.position.copy(v.position);
    v.mesh.updateMatrixWorld(true);
    const target = v.getCenter(), angle = v.yaw + Math.PI / 2;
    const origin = target.clone().add(new THREE.Vector3(Math.sin(angle) * 14, .1, Math.cos(angle) * 14));
    let count = 0;
    while (v.alive && count < 20) {
      count++;
      sim.projectiles.fireHitscan({ origin: origin.clone(), direction: target.clone().sub(origin).normalize(), maxRange: 80,
        damage: w.damage, vehicleDamage: w.vehicleDamage, antiArmor: true, infantryShot: true, owner: sim.player, weaponName: w.name, engine: sim });
    }
    return count;
  };
  const tank = hits('tank');
  assert.equal(tank, 5);
  assert.equal(hits('helicopter'), tank);
});

test('a dead player watches living teammates and switches with Space or left click', t => {
  const sim = newMatch(t, { teamSize: 4, modeId: 'hardcore', mapId: 'rolling_hills', hardcoreLives: 1 });
  sim.bots = [];
  const watch = new Spectator(sim), p = sim.player;
  const mates = sim.soldiers.filter(s => s !== p && s.team === p.team);
  const frame = (input = {}) => {
    sim.input.setFrame(input);
    watch.readInput(DT);
    sim.step(DT);
    watch.update(DT);
  };
  frame({ keys: ['Space'] });
  assert.equal(watch.target, null, 'not while alive');
  p.die(null, 'Test', sim);
  assert.ok(p.eliminated);
  frame();
  assert.equal(watch.target, null, 'stays on the body for a moment');
  for (let i = 0; i < 45; i++) frame();
  assert.ok(mates.includes(watch.target));
  assert.ok(sim.camera.position.distanceTo(watch.target.position) < 7);
  const seen = new Set([watch.target]);
  sim.input.isPointerLocked = true;
  for (const press of [{ keys: ['Space'] }, { buttons: [0] }]) { frame(press); frame(); seen.add(watch.target); }
  assert.equal(seen.size, 3, 'every teammate is reached');
  const fallen = watch.target;
  fallen.die(null, 'Test', sim);
  for (let i = 0; i < 45; i++) frame();
  assert.ok(watch.target.alive && watch.target !== fallen && watch.target.team === p.team);
  p.eliminated = false;
  sim.respawnSoldier(p);
  frame();
  assert.equal(watch.target, null);
  assert.ok(sim.camera.position.distanceTo(p.position) < 7, 'the camera returns to the player');
});

test('holding crouch slides downhill from rest and releases on level ground', t => {
  const sim = newMatch(t, { mapId: 'rolling_hills' });
  const p = sim.player;
  const terrain = Object.create(sim.terrain);
  terrain.getHeight = terrain.getStandingHeight = (x, z) => 20 - .35 * Math.min(z, 10);
  terrain.getWaterLevel = () => null;
  terrain.resolveObstacleCollision = () => {};
  terrain._structureAt = () => null;
  const step = (count, crouch = true) => {
    for (let i = 0; i < count; i++) p.update(DT, { crouch }, terrain, sim);
  };
  p.spawnAt(new THREE.Vector3(0, 20, 0), Math.PI);
  step(8);
  assert.equal(p.slideTimer, 0, 'facing uphill stays crouched');
  p.yaw = 0;
  step(30);
  assert.ok(p.slideTimer > 0 && p.velocity.z > 7 && p.position.y < 19);
  step(1, false);
  assert.equal(p.slideTimer, 0, 'release cancels the slide');
  step(40);
  assert.ok(p.position.z > 10 && p.slideTimer === 0 && p.isCrouching);
});

test('crouch is a toggle with the heavy machine gun and held with everything else', t => {
  const sim = newMatch(t, { mapId: 'rolling_hills' });
  sim.bots = [];
  const p = sim.player;
  const tap = key => { advance(sim, 2, { keys: [key] }); advance(sim, 3); };
  advance(sim, 2, { keys: ['KeyC'] });
  assert.ok(!p.isCrouching, 'C is unbound');
  advance(sim, 2, { keys: ['ControlLeft'] });
  assert.ok(p.isCrouching);
  advance(sim, 3);
  assert.ok(!p.isCrouching, 'the rifle stands up on release');
  p.points = 9999;
  assert.ok(p.buyWeapon('heavy_mg'));
  p.selectWeapon('heavy_mg');
  advance(sim, 2);
  tap('ControlLeft');
  assert.ok(p.isCrouching, 'stays down after a tap');
  tap('KeyC');
  assert.ok(p.isCrouching, 'C does not toggle the heavy gun stance');
  tap('ControlRight');
  assert.ok(!p.isCrouching, 'a second tap stands up');
  tap('ControlLeft');
  tap('Space');
  advance(sim, 40);
  assert.ok(p.onGround && !p.isCrouching, 'jumping stands up');
  tap('ControlRight');
  p.selectWeapon('rifle');
  advance(sim, 2);
  assert.ok(!p.isCrouching, 'another weapon goes back to holding');
});
