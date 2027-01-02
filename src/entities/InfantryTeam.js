import * as THREE from '#three';

// Stable four-soldier groups survive deaths and player/bot slot changes.
export function teamSlot(soldier, engine) {
  return (soldier.id - 1) % engine.teamSize;
}

export function nearbySquad(bot, engine) {
  const s = bot.soldier, group = Math.floor(teamSlot(s, engine) / 4);
  return engine.bots.filter(other => {
    const ally = other.soldier;
    return ally !== s && ally.alive && !ally.vehicle && !ally.activeDrone && ally.team === s.team &&
      Math.floor(teamSlot(ally, engine) / 4) === group && ally.position.distanceToSquared(s.position) < 48 ** 2;
  });
}

export function sharedContact(bot, peers, now) {
  let best = null;
  for (const member of [bot, ...peers]) {
    const mark = member.contact;
    if (!mark || mark.until <= now || !mark.enemy.alive || mark.enemy.spawnGeneration !== mark.generation) continue;
    if (!best || mark.hitUntil > best.hitUntil || (mark.hitUntil === best.hitUntil && mark.until > best.until)) best = mark;
  }
  return best;
}

function walkPoint(terrain, x, z) {
  const y = terrain.getStandingHeight(x, z);
  return terrain.navigation.isClear(x, z, y) ? new THREE.Vector3(x, y, z) : null;
}

export function marchPoint(bot, peers, engine) {
  const { terrain } = engine, s = bot.soldier, slot = teamSlot(s, engine) % 4;
  // Let flankers, raiders, and bots with an active flank lane fan out off the main tank road!
  if (bot.flankSign || bot.tactic === 'flanker' || bot.tactic === 'raider') return null;
  const leader = peers.filter(b => b.soldier.id < s.id).sort((a, b) => a.soldier.id - b.soldier.id)[0];
  const goal = leader?.objectivePos ?? bot.objectivePos;
  const sign = Math.sign(goal.z - s.position.z);
  const roadZ = s.position.z + sign * 17;
  const lane = terrain.groundLaneX(roadZ);
  if (Math.abs(goal.z - s.position.z) > 36 && lane !== null) {
    // Keep marching infantry offset to the flanks of the road rather than bunching right behind tanks.
    const sideOffset = (slot % 2 ? 1 : -1) * (5.5 + (slot >> 1) * 2.5);
    return walkPoint(terrain, lane + sideOffset, roadZ);
  }
  return null;
}

export function escortPoint(bot, engine) {
  const s = bot.soldier, slot = teamSlot(s, engine) % 4;
  bot.escortTank = null;
  // Only occasional rear-support infantry lightly screen an actively advancing tank;
  // frontline pushers, flankers, raiders, and anyone engaged with an enemy push independently!
  if (slot !== 3 || bot.sharpshooter || bot.targetEnemy?.alive ||
      bot.tactic === 'flanker' || bot.tactic === 'raider' || bot.tactic === 'assault') {
    return null;
  }
  let closest = 18 ** 2, escort = null, chosenTank = null;
  for (const tank of engine.vehicles) {
    if (tank.type !== 'tank' || !tank.alive || tank.occupants[0]?.team !== s.team) continue;
    // Only escort tanks actively rolling forward — never camp behind a parked or reversing tank!
    if (tank.speed < 2.2) continue;
    const d = s.position.distanceToSquared(tank.position);
    if (d >= closest) continue;
    // Cap at 1 escort bot per friendly tank so infantry don't clump behind armor.
    const alreadyCovered = engine.bots.some((other) =>
      other !== bot && other.soldier.alive && other.soldier.team === s.team &&
      other.escortTank === tank && other.soldier.id < s.id);
    if (alreadyCovered) continue;
    const back = 7.5, side = (s.slot % 2 ? 1 : -1) * 4.5;
    const sin = Math.sin(tank.yaw), cos = Math.cos(tank.yaw);
    const point = walkPoint(engine.terrain, tank.position.x - sin * back + cos * side,
      tank.position.z - cos * back - sin * side);
    if (point) { closest = d; escort = point; chosenTank = tank; }
  }
  bot.escortTank = chosenTank;
  return escort;
}

// Choose a short-lived observation post along the current objective route.
export function findPost(bot, engine) {
  const { terrain } = engine, here = bot.soldier.position, goal = bot.objectivePos;
  const remaining = here.distanceTo(goal);
  let best = null, score = 0;
  const consider = (x, z, bonus) => {
    const p = walkPoint(terrain, x, z);
    if (!p || p.distanceToSquared(here) > 30 ** 2 || p.distanceTo(goal) > remaining + 4) return;
    const value = bonus + p.y - here.y - .12 * p.distanceTo(here);
    if (value > score) { best = p; score = value; }
  };
  for (const site of terrain.structureSites) {
    if (site.plan === 'armory' || Math.hypot(site.x - here.x, site.z - here.z) > 36) continue;
    for (const door of site.doors) consider(door.inside.x, door.inside.z, 6);
  }
  for (const x of [-16, 0, 16]) for (const z of [-16, 0, 16]) {
    if (x || z) consider(here.x + x, here.z + z, 0);
  }
  return best;
}
