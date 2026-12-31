import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
import * as THREE from '#three';
import { createGameServer } from '../server/server.js';
import { MultiplayerSimulation } from '../server/MultiplayerSimulation.js';
import { MatchSimulation } from '../src/core/MatchSimulation.js';
import { Replica } from '../src/network/Replica.js';
import { buildWorld, buildPrivate } from '../server/Snapshot.js';
import { PROTOCOL_VERSION } from '../src/network/Protocol.js';

async function until(predicate, label, timeout = 6000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = predicate();
    if (value) return value;
    await sleep(20);
  }
  throw Error('Timed out: ' + label);
}
async function start(t, config = {}) {
  const game = createGameServer({ password: 'room-secret', match: { modeId: 'tdm', teamSize: 3 }, ...config });
  const address = await game.listen(0);
  t.after(() => game.close());
  return { game, url: `http://127.0.0.1:${address.port}`, ws: `ws://127.0.0.1:${address.port}/ws` };
}
async function connect(t, url, username, options = {}) {
  const socket = new WebSocket(url, { origin: options.origin ?? 'http://127.0.0.1:12345' });
  const messages = [];
  let state, joined;
  socket.on('message', bytes => {
    const msg = JSON.parse(bytes.toString());
    messages.push(msg);
    if (msg.type === 'state') state = msg;
    if (msg.type === 'joined') joined = msg;
  });
  const closed = new Promise(resolve => socket.once('close', resolve));
  socket.on('error', () => {});
  t.after(() => socket.terminate());
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  // The two paths are deliberately different origins, as with downloaded clients.
  socket.send(JSON.stringify({ type: 'join', protocol: PROTOCOL_VERSION, username, password: 'room-secret', ...options.join }));
  const result = {
    socket, messages, closed, get state() { return state; }, get id() { return joined?.id; },
    send: data => socket.send(JSON.stringify(data)), close: () => socket.close(),
    wait: (predicate, label) => until(() => state && predicate(state) && state, label),
  };
  if (!options.reject) await result.wait(() => true, 'initial state');
  else await closed;
  return result;
}
const self = packet => packet.world.soldiers.find(s => s.id === packet.self.id);

test('HTTP serves the actual website and public client, authenticates sockets, hides private files', async t => {
  const { game, url, ws } = await start(t);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /name="toy-soldier-server"/);
  for (const asset of ['/src/main.js', '/vendor/three.module.min.js', '/styles.css']) assert.equal((await fetch(url + asset)).status, 200);
  for (const secret of ['/server/server.js', '/package.json', '/.git/config', '/src/%2e%2e/server/server.js', '/README.md']) assert.equal((await fetch(url + secret)).status, 404);
  const status = await (await fetch(url + '/api/status')).json();
  assert.equal(status.players, 0); assert.equal(status.passwordRequired, true);
  assert.ok(!JSON.stringify(status).includes('room-secret'));
  assert.equal(game.simulation, null);

  for (const [name, join, code] of [
    ['Test', { password: 'wrong' }, 'password'],
    ['Test', { protocol: 999 }, 'version'],
    ['<script>', {}, 'name'],
  ]) {
    const rejected = await connect(t, ws, name, { join, reject: true });
    assert.ok(rejected.messages.some(m => m.type === 'error' && m.code === code));
    assert.equal(game.simulation, null);
  }
});

test('two real sockets share authoritative movement, combat, bot slots, host actions and reconnect', async t => {
  const { game, ws } = await start(t);
  const a = await connect(t, ws, 'Alpha');
  const b = await connect(t, ws, 'Bravo');
  await a.wait(p => p.players.length === 2, 'roster');
  assert.equal(a.state.host, a.id); assert.equal(b.state.host, a.id);
  assert.equal(self(a.state).team, 'blue'); assert.equal(self(b.state).team, 'red');
  assert.equal(game.simulation.bots.length, 4);
  assert.equal(a.state.world.soldiers.filter(s => s.human).length, 2);
  const duplicate = await connect(t, ws, 'alpha', { reject: true });
  assert.ok(duplicate.messages.some(m => m.code === 'name'));
  const initial = self(a.state).position;
  // Send forged game state alongside real input; only controls are applied.
  for (let seq = 1; seq <= 26; seq++) {
    a.send({ type: 'input', seq, viewTick: a.state.world.tick, keys: ['KeyW'], buttons: [],
      position: [90000,90000,90000], hp: 99999, points: 99999, soldierId: b.state.self.id });
    b.send({ type: 'input', seq, viewTick: b.state.world.tick, keys: [], buttons: [] });
    await sleep(34);
  }
  await a.wait(p => p.self.seq >= 26, 'input ack');
  const moved = self(a.state).position;
  assert.ok(Math.hypot(moved[0] - initial[0], moved[2] - initial[2]) > 2);
  assert.ok(moved.every(v => Math.abs(v) < 500));
  assert.ok(self(a.state).hp <= 100);
  await b.wait(p => Math.hypot(...p.world.soldiers.find(s => s.id === a.state.self.id).position.map((v,i) => v - moved[i])) < 3, 'remote movement');
  // Inputs are not sticky after a connection stops sending.
  await sleep(800);
  const stopped = self(a.state).position;
  await sleep(250);
  assert.ok(Math.hypot(...self(a.state).position.map((v,i) => v - stopped[i])) < 1.0);

  // Positioning fixtures is a local process test seam, not a network capability.
  const sim = game.simulation;
  const p = sim.contexts.get(a.id).state.player, q = sim.contexts.get(b.id).state.player;
  const hp = q.hp;
  q.takeDamage(200, p, 'test elimination', null, sim);
  assert.ok(sim.events.some(e => e.method === 'flashDamage' && e.target === b.id));
  assert.ok(sim.events.some(e => e.method === 'showHitmarker' && e.target === a.id));
  await a.wait(packet => packet.world.mode.scores.blue === 1, 'combat score');
  await b.wait(packet => !self(packet).alive, 'death sync');
  assert.equal(hp, 100);
  await b.wait(packet => self(packet).alive, 'respawn sync');

  b.send({ type: 'host', action: 'pause', paused: true });
  await until(() => b.messages.some(m => m.code === 'forbidden'), 'reject non-host');
  assert.equal(game.simulation.paused, false);
  a.send({ type: 'host', action: 'pause', paused: true });
  await b.wait(s => s.world.paused, 'pause');
  const tick = b.state.world.tick;
  await sleep(200);
  assert.equal(b.state.world.tick, tick);
  a.send({ type: 'host', action: 'transfer', id: b.id });
  await a.wait(p => p.host === b.id, 'host transfer');
  b.send({ type: 'host', action: 'pause', paused: false });
  await a.wait(p => !p.world.paused && p.world.tick > tick, 'resume');

  b.send({ type: 'host', action: 'restart', options: { mapId: 'lagoon_islands', modeId: 'conquest', teamSize: 3 } });
  const epoch = a.state.epoch;
  await a.wait(p => p.epoch !== epoch && p.options.modeId === 'conquest' && p.self.deployment, 'restart');
  await b.wait(p => p.epoch === a.state.epoch, 'same epoch');
  a.send({ type: 'action', action: 'deploy' }); b.send({ type: 'action', action: 'deploy' });
  await a.wait(p => self(p).alive, 'deploy A'); await b.wait(p => self(p).alive, 'deploy B');
  b.close(); await b.closed;
  await a.wait(p => p.players.length === 1 && p.host === a.id, 'host succession');
  assert.equal(game.simulation.bots.length, 5);
  a.close(); await a.closed;
  await until(() => game.simulation === null, 'empty match disposed');
  const c = await connect(t, ws, 'Charlie');
  assert.equal(c.state.host, c.id); assert.equal(c.state.options.modeId, 'tdm');
});

test('player input, camera, deployment and inventory contexts are independent', t => {
  const sim = new MultiplayerSimulation({ modeId: 'conquest', teamSize: 2 });
  t.after(() => sim.dispose());
  const a = sim.addPlayer('a','A'), b = sim.addPlayer('b','B');
  sim.playerAction('a',{action:'deploy'}); sim.playerAction('b',{action:'deploy'});
  assert.ok(a.state.player.alive && b.state.player.alive);
  sim.playerAction('a', { action: 'shop', open: true });
  assert.ok(a.state.shopOpen); assert.equal(b.state.shopOpen, false);
  a.state.player.points = 0;
  assert.equal(sim.playerAction('a', { action: 'buyWeapon', id: 'sniper' }), false);
  a.state.player.points = 1000;
  assert.equal(sim.playerAction('a', { action: 'buyWeapon', id: 'sniper' }), true);
  assert.equal(b.state.player.activeWeaponId, 'rifle');
  sim.playerAction('a', { action: 'shop', open: false });
  const initial = b.state.cameraRig.yaw;
  sim.receiveInput('a', { seq: 1, keys: [], buttons: [], dx: 60 });
  sim.step(1/30);
  assert.notEqual(a.state.cameraRig.yaw, 0);
  assert.equal(b.state.cameraRig.yaw, initial);
  b.state.player.takeDamage(1000, a.state.player, 'test', null, sim);
  assert.ok(b.state.deployment); assert.equal(a.state.deployment, null);
  assert.equal(buildPrivate(a).seq, 1);
  assert.equal(buildWorld(sim).soldiers.filter(p => p.human).length, 2);
});

test('vehicle numbers are targeted to the shooter and exclude armor mitigation and overkill', t => {
  const sim = new MultiplayerSimulation({ modeId: 'tdm', teamSize: 1 });
  t.after(() => sim.dispose());
  const a = sim.addPlayer('a', 'A');
  sim.addPlayer('b', 'B');
  const v = sim.vehicles.find(vehicle => vehicle.team === 'red' && vehicle.type === 'jeep');
  v.takeDamage(20, a.state.player, 'rifle', sim);
  const numbers = () => sim.events.filter(event => event.method === 'spawnDamageNumber');
  assert.deepEqual(numbers().map(n => [n.target, ...n.args.slice(1)]), [['a', 11, 'shield', false]]);
  v.armor = 0;
  v.hp = 6;
  v.takeDamage(100, a.state.player, 'rifle', sim);
  assert.deepEqual(numbers().at(-1).args.slice(1), [6, 'hp', true]);
});

test('bounded lag compensation hits historical infantry pose, never old life or bots', t => {
  const sim = new MultiplayerSimulation({ teamSize: 1, modeId: 'tdm', vehicles: { jeep:false,tank:false,heli:false,boat:false,sam:false,flak:false } });
  t.after(() => sim.dispose());
  const a = sim.addPlayer('a','A'), b = sim.addPlayer('b','B');
  const target = b.state.player, owner = a.state.player;
  const terrain = sim.terrain;
  // Find unobstructed horizontal segment. Use a high controlled altitude for a deterministic hitscan fixture.
  owner.position.set(0, 60, 0); target.position.set(0, 60, 10);
  sim.tick = 10; sim.recordHistory(); a.lastSentTick = 10;
  target.position.x = 10; sim.tick = 13; sim.recordHistory();
  a.viewTick = 10;
  assert.deepEqual(sim.rewindInfantry(owner,target).position.toArray(), [0,60,10]);
  const origin=new THREE.Vector3(0,60+target.getCurrentHeight()*.48,0);
  const shield = target.shield;
  sim.projectiles.fireHitscan({ origin, direction:new THREE.Vector3(0,0,1), damage:25, owner, weaponName:'fixture', infantryShot:true, engine:sim });
  assert.ok(target.shield < shield);
  sim.tick=14; sim.recordHistory();
  sim.tick=20; sim.recordHistory();
  assert.equal(sim.rewindInfantry(owner,target).position.x,10);
  target.spawnAt(new THREE.Vector3(12,60,10));
  assert.equal(sim.rewindInfantry(owner,target),null);
  owner.isPlayer=false;
  assert.equal(sim.rewindInfantry(owner,target),null);
});

test('local room codes round-trip with or without grouping, and reject URLs', async () => {
  const { newPeerId, roomCode, parseRoomCode, validRoom } = await import('../src/network/RoomCode.js');
  for (let i = 0; i < 100; i++) {
    const id = newPeerId();
    assert.ok(validRoom(id));
    const code = roomCode(id);
    assert.match(code, /^[A-Z1-9]{4}(-[A-Z1-9]{4}){2}$/);
    assert.equal(parseRoomCode(code), id);
    assert.equal(parseRoomCode(code.toLowerCase().replaceAll('-', ' ')), id);
    assert.equal(parseRoomCode(code.replaceAll('-', '')), id);
    assert.equal(parseRoomCode('https://example.com/#join=' + id), null);
  }
  assert.equal(parseRoomCode('ABCD'), null);
  assert.equal(parseRoomCode('0000-0000-0000'), null);
});

test('a guest follows a Conquest match and sees objectives change hands', t => {
  const host = new MultiplayerSimulation({ mapId: 'rolling_hills', modeId: 'conquest', teamSize: 2 });
  const guest = new MatchSimulation();
  t.after(() => { host.dispose(); guest.dispose(); });
  guest.startReplica = options => guest.startMatch(options);
  guest.updateReplicaUI = () => {};
  const context = host.addPlayer('guest', 'Guest');
  const replica = new Replica(guest);
  // Stand-ins for what the browser draws on each site.
  const color = () => { const seen = []; return { seen, color: { set: c => seen.push(c) } }; };
  const send = () => replica.update(JSON.parse(JSON.stringify({ epoch: 1, options: { mapId: 'rolling_hills', modeId: 'conquest', teamSize: 2 },
    world: buildWorld(host), self: buildPrivate(context), events: [] })), []);
  send();
  const [point] = guest.mode.points;
  point.material = color(); point.ring = { material: color() };
  host.mode.points[0].owner = 'red';
  send();
  assert.equal(point.owner, 'red');
  assert.equal(point.material.seen.length, 1);
  assert.equal(point.ring.material.seen.length, 1);
});

test('every player in a full room can walk straight out of the spawn', t => {
  const sim = new MultiplayerSimulation({ mapId: 'rolling_hills', modeId: 'ctf', teamSize: 8 });
  t.after(() => sim.dispose());
  const players = Array.from({ length: 16 }, (_, i) => sim.addPlayer('p' + i, 'P' + i).state.player);
  for (const s of sim.soldiers) if (!players.includes(s)) s.position.y += 500;
  const spots = players.map(p => p.position.clone());
  players.forEach((p, i) => {
    for (let j = 0; j < i; j++) assert.ok(players[j].team !== p.team || spots[i].distanceTo(spots[j]) > 1.5, 'nobody spawns inside a team mate');
  });
  for (const p of players) p.position.y += 500;
  players.forEach((p, i) => {
    p.position.copy(spots[i]);
    p.velocity.set(0, 0, 0);
    const ahead = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    for (let step = 0; step < 240; step++) p.update(1 / 60, ahead, sim.terrain, sim);
    assert.ok(Math.hypot(p.position.x - spots[i].x, p.position.z - spots[i].z) > 12, `player ${i} is blocked`);
    p.position.y += 500;
  });
});
