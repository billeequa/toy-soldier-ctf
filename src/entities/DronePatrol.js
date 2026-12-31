import * as THREE from '#three';
import { teamSlot } from './InfantryTeam.js';

// One field operator per eight slots, including a small team's last slot.
export function isFieldOperator(soldier, engine) {
  const slot = teamSlot(soldier, engine);
  const first = slot - slot % 8;
  const count = Math.min(8, engine.teamSize - first);
  const primary = Math.min(3, count - 1);
  // If a human occupies the specialist's slot, another bot in that block takes the assignment.
  const teamStart = soldier.id - slot - 1;
  for (let i = 0; i < count; i++) {
    const local = (primary + i) % count;
    const candidate = engine.soldiers[teamStart + first + local];
    if (candidate && !candidate.isPlayer) return slot === first + local;
  }
  return false;
}

function rallyPoint(soldier, allies) {
  let best = soldier.position, bestScore = -Infinity;
  for (const ally of allies) {
    const count = allies.filter(other => other.position.distanceToSquared(ally.position) < 14 ** 2).length;
    const score = count - .002 * soldier.position.distanceTo(ally.position);
    if (score > bestScore) { bestScore = score; best = ally.position; }
  }
  return best.clone();
}

export function createPatrol(soldier, engine) {
  const terrain = engine.terrain;
  const allies = engine.soldiers.filter(s => s.team === soldier.team && s.alive && !s.vehicle);
  const rally = rallyPoint(soldier, allies);
  // Cross the map on one public route and return along the other.
  const lanes = terrain.travelRoutes.slice(0, 2).map(([route]) =>
    route.slice(1, -1).map(([x, z]) => new THREE.Vector3(x, terrain.getHeight(x, z), z)));
  const first = Math.floor(teamSlot(soldier, engine) / 8) % 2;
  const outward = lanes[first] ?? terrain.groundRoute.map(({ x, z }) => new THREE.Vector3(x, terrain.getHeight(x, z), z));
  const returning = lanes[1 - first] ?? outward;
  const points = [...outward, ...returning.slice().reverse()];
  if (soldier.team === 'red') points.reverse();
  let index = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i].distanceToSquared(rally) < points[index].distanceToSquared(rally)) index = i;
  }
  return { rally, points, index, waypointSince: engine.elapsed, lastLaunch: null };
}

export function advancePatrol(patrol, position, now) {
  const goal = patrol.rally ?? patrol.points[patrol.index];
  const close = Math.hypot(position.x - goal.x, position.z - goal.z) < 5;
  if (close || now - patrol.waypointSince > 24) {
    if (patrol.rally) patrol.rally = null;
    else patrol.index = (patrol.index + 1) % patrol.points.length;
    patrol.waypointSince = now;
  }
  return patrol.rally ?? patrol.points[patrol.index];
}
