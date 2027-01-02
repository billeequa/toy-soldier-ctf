import * as THREE from '#three';

// Choose walkable bays on the enemy side, then sweep laterally before
// pressing on to the next firing line. Coordinates use Flanders' design scale.
function raidRoute(terrain, team, slot, { lanes, lines }) {
  const sign = team === 'blue' ? 1 : -1;
  const { scale, trenchProfile } = terrain.mapDef;
  const lane = lanes[Math.floor(slot / 4) % lanes.length];
  const route = [];
  for (const line of lines) {
    for (const offset of [0, lane > 0 ? -14 : 14]) {
      const x = (lane + offset) * scale, z = sign * line * scale;
      let best = null, score = Infinity;
      for (let dx = -10; dx <= 10; dx += 2) for (let dz = -6; dz <= 6; dz += 2) {
        const u = x + dx, v = z + dz;
        const depth = trenchProfile(u, v).depth;
        const cost = Math.hypot(dx, dz) - depth * 5;
        if (depth < .55 || cost >= score || !terrain.navigation.isClear(u, v)) continue;
        best = new THREE.Vector3(u, terrain.getStandingHeight(u, v), v);
        score = cost;
      }
      if (best) route.push(best);
    }
  }
  return route;
}

function tryFrag(bot, engine, target) {
  const s = bot.soldier;
  if (!s.grenades || s.grenadeCooldown > 0 || engine.elapsed < bot.nextGrenade) return false;
  bot.nextGrenade = engine.elapsed + .6;
  const clear = point => !engine.soldiers.some(a => a.alive && a.team === s.team &&
    a.position.distanceToSquared(point) < 10 ** 2);
  if (!clear(target) || bot.peers.some(b => b.nextGrenade > engine.elapsed + 4)) return false;
  const flat = target.clone().sub(s.position).setY(0).normalize();
  for (const pitch of [.15, .35, 0, .55, -.12]) {
    const aim = flat.clone().multiplyScalar(Math.cos(pitch)).setY(Math.sin(pitch));
    const landing = engine.projectiles.predictFrag(s.fragLaunch(aim, engine), engine.terrain);
    if (landing.distanceToSquared(target) > 5 ** 2 || !clear(landing)) continue;
    if (!s.throwGrenade(aim, engine)) return false;
    bot.nextGrenade = engine.elapsed + 6.5;
    bot.mapState.raid.waitUntil = engine.elapsed + 3;
    return true;
  }
  return false;
}

function assaultTrench(bot, dt, engine, slot, assigned, distance) {
  const s = bot.soldier, { terrain, elapsed } = engine;
  if (!terrain.mapDef.trenchProfile) return false;
  const enemy = bot.targetEnemy;
  const front = s.team === 'blue' ? 1 : -1;
  const defender = enemy?.alive && !enemy.vehicle && enemy.position.z * front > 0 &&
    terrain.mapDef.inTrench(enemy.position.x, enemy.position.z);
  if (!assigned && !defender && !bot.mapState.raid) return false;
  const raid = bot.mapState.raid ??= { waitUntil: 0 };
  if (defender && distance <= 34) {
    raid.contact = enemy.position.clone();
    raid.until = elapsed + 5;
  }
  const contact = raid.until > elapsed && raid.contact;
  if (raid.waitUntil > elapsed && distance > 8) {
    s.update(dt, { x: 0, z: 0, crouch: true, noSlide: true }, terrain, engine);
    return true;
  }
  if (contact && (!enemy || defender)) {
    const range = s.position.distanceTo(contact);
    if (range > 11 && range <= 34 && tryFrag(bot, engine, contact)) {
      s.update(dt, { x: 0, z: 0, crouch: true, noSlide: true }, terrain, engine);
      return true;
    }
    if (range < 9 && defender && terrain.navigation.canWalk(s.position, contact)) {
      // Close along the trench instead of strafing away at rifle standoff range.
      s.selectWeapon('rifle');
      bot._moveToward(dt, contact, engine, true);
      bot._facePoint(dt, enemy.getEyeWorldPosition());
      if (s.onGround && s.position.distanceTo(contact) < 3.1) {
        s.bayonetAttack(engine, contact.clone().sub(s.position));
      }
      return true;
    }
    if (assigned && range > 2 && (!enemy || range <= 28)) {
      // Follow the last sighting around a traverse without tracking through cover.
      bot._moveToward(dt, contact, engine, range < 12 || !enemy);
      if (enemy) bot._lookAndFire(dt, enemy.getEyeWorldPosition(), distance, engine);
      return true;
    }
  }
  if (!assigned || distance < 38 || enemy?.vehicle || bot.incoming?.until > elapsed) return false;
  raid.route ??= raidRoute(terrain, s.team, slot, this);
  const goal = raid.route[0];
  if (!goal) return false;
  const remaining = s.position.distanceTo(goal);
  if (remaining < 3 || elapsed >= raid.deadline) {
    raid.route.shift();
    raid.deadline = undefined;
    return false;
  }
  raid.deadline ??= elapsed + remaining / 3 + 12;
  bot._moveToward(dt, goal, engine, true);
  if (enemy) bot._lookAndFire(dt, enemy.getEyeWorldPosition(), distance, engine);
  return true;
}

export function trenchAssault({ lanes, lines }) {
  return {
    lanes, lines,
    reserveInfantry(bot, slot, engine) {
      return Boolean(engine.terrain.mapDef.trenchProfile) && !bot.sharpshooter &&
        (slot % 4 === 1 || slot % 8 === 7 || slot % 8 === 4);
    },
    updateInfantry: assaultTrench,
  };
}
