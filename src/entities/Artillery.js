import * as THREE from '#three';
import { GunCrew } from '../world/CrewFigures.js';

// Heavy howitzers behind each base. The gunner never sees the target from the
// gun: a spotter drone finds it, and the crew lobs a shell onto that point.
export const ARTILLERY = {
  minRange: 300, maxRange: 3000, reload: 6.5, reach: 5.2,
  damage: 240, vehicleDamage: 920, blast: 22,
  relaunch: 16, recall: 3, elevation: THREE.MathUtils.degToRad(61), gravity: 26,
};
/** Seconds a bot may fly the spotter before the post changes hands. */
export const BOT_SPOTTER_FLIGHT = 80;
const MUZZLE = 5.4;
const STATUS = { ready: 'READY TO FIRE', loading: 'LOADING', near: 'TOO CLOSE', far: 'OUT OF RANGE', none: 'NO GROUND IN VIEW' };
const TEAMS = ['blue', 'red'];
// People keep heading the same way for a few seconds, not for a whole flight.
const HEADING_HOLDS = 5.5;
// Seconds between shells while the crew works alone, and how far a report reaches.
const AUTO_INTERVAL = 20, REPORT_RANGE = 150;
const THREAT = { tank: 3.2, aa_truck: 2.2, gunboat: 1.6, jeep: 1.6, helicopter: 0 };
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/** Direction the spotter's active camera looks along. */
export function spotterForward(drone, out = new THREE.Vector3()) {
  const pitch = drone.overhead ? drone.gimbal : drone.pitch;
  return out.set(Math.sin(drone.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(drone.yaw) * Math.cos(pitch));
}

export class ArtilleryBatteries {
  constructor(sim) {
    this.sim = sim;
    this.stations = [];
    this.tracks = new Map();
    this.trackTimer = 0;
  }

  start() {
    this.clear();
    const { terrain, scene, headless } = this.sim;
    for (const team of [...TEAMS, 'neutral']) {
      const site = terrain.artillerySites?.[team];
      if (!site) continue;
      const computerPos = site.computer
        ? new THREE.Vector3(site.computer.x, terrain.getHeight(site.computer.x, site.computer.z), site.computer.z)
        : new THREE.Vector3(site.x, site.y, site.z);
      const station = {
        team, position: new THREE.Vector3(site.x, site.y, site.z), computerPos, yaw: site.yaw, elevation: .5,
        cooldown: 0, droneCooldown: 0, recoil: 0, operator: null, shots: [],
        autoTimer: 20 + Math.random() * 6, autoTarget: null,
        gun: headless ? null : site.buildGun(),
      };
      if (station.gun) {
        station.gun.root.position.copy(station.position);
        scene.add(station.gun.root);
        this.pose(station);
        if (team !== 'neutral') station.crew = new GunCrew(team, station.gun, (x, z) => terrain.getHeight(x, z));
      }
      this.stations.push(station);
    }
  }

  clear() {
    for (const { gun } of this.stations) gun?.dispose();
    this.stations.length = 0;
    this.tracks.clear();
  }

  forTeam(team) { return this.stations.find(s => s.team === team || s.team === 'neutral') ?? null; }

  /** The friendly fire-control computer this soldier can reach on foot. */
  near(soldier) {
    if (!soldier?.alive || soldier.vehicle || soldier.parachuting || soldier.activeDrone) return null;
    const station = this.forTeam(soldier.team);
    return station && station.computerPos.distanceTo(soldier.position) < 2.8 ? station : null;
  }

  blocked(station) {
    if (station.operator) return 'GUN IN USE';
    return station.droneCooldown > 0 ? `SPOTTER DRONE READY IN ${Math.ceil(station.droneCooldown)}s` : '';
  }

  operate(soldier, isBotControlled = false) {
    const station = this.near(soldier);
    if (!station || this.blocked(station)) return null;
    const { drones, sound, hud, terrain } = this.sim;
    const drone = drones.launchDrone(soldier, station.yaw, .35, isBotControlled, 'spotter');
    if (!drone) return null;
    // Play the exact same hand-toss deployment animation as quad/hex FPV drones!
    drone.throwTime = 0.42;
    drone.underRoof = Boolean(terrain.mapDef.underground || terrain.isSheltered(soldier.position));
    drone.position.copy(soldier.getEyeWorldPosition());
    drone.position.y -= 0.25;
    drone.velocity.set(Math.sin(drone.yaw) * 4.5, 8, Math.cos(drone.yaw) * 4.5);
    if (isBotControlled) {
      drone.overhead = true;
      drone.gimbal = -0.95;
      drone.battery = drone.maxBattery = BOT_SPOTTER_FLIGHT;
    }
    station.operator = soldier;
    if (!isBotControlled) {
      sound.playVehicleToggle(true);
      hud.showBanner('SPOTTER DRONE UP · [V] OVERHEAD VIEW · [LMB] CALL IN A SHELL · [T] AUTO-AIM', 3.4);
    }
    return drone;
  }

  /** Ground under the spotter's crosshair and whether the gun can reach it. */
  solution(drone, station = this.forTeam(drone.team)) {
    const { terrain } = this.sim;
    const direction = spotterForward(drone), hit = terrain.traceCover(drone.position, direction, 700);
    if (!hit || !station) return { point: null, range: 0, state: 'none' };
    const point = drone.position.clone().addScaledVector(direction, hit.distance);
    const range = Math.hypot(point.x - station.position.x, point.z - station.position.z);
    const state = range < ARTILLERY.minRange ? 'near' : range > ARTILLERY.maxRange ? 'far' : station.cooldown > 0 ? 'loading' : 'ready';
    return { point, range, state, flight: this.trajectory(station, point).time };
  }

  static describe(solution, station) {
    if (solution.state === 'near') return `${STATUS.near} · MINIMUM ${ARTILLERY.minRange} m`;
    if (solution.state === 'loading') return `${STATUS.loading} ${station.cooldown.toFixed(1)}s`;
    return STATUS[solution.state];
  }

  muzzle(station) {
    const { x, y, z } = station.position, flat = Math.cos(ARTILLERY.elevation) * MUZZLE;
    return new THREE.Vector3(x + Math.sin(station.yaw) * flat, y + 1.7 + Math.sin(ARTILLERY.elevation) * MUZZLE, z + Math.cos(station.yaw) * flat);
  }

  // One firing angle for every range: the crew changes the powder charge.
  trajectory(station, target) {
    const yaw = Math.atan2(target.x - station.position.x, target.z - station.position.z);
    const from = this.muzzle({ position: station.position, yaw });
    const range = Math.hypot(target.x - from.x, target.z - from.z), rise = target.y - from.y;
    const time = Math.sqrt(Math.max(1, 2 * (range * Math.tan(ARTILLERY.elevation) - rise) / ARTILLERY.gravity));
    const velocity = new THREE.Vector3((target.x - from.x) / time, rise / time + ARTILLERY.gravity * time / 2, (target.z - from.z) / time);
    return { from, velocity, time, yaw };
  }

  /** `error` is how many metres a tired crew can add to the miss. */
  fire(drone, error = 0) {
    const { sim } = this, station = this.forTeam(drone.team), owner = drone.operator;
    if (!station || station.operator !== owner || !owner?.alive || station.computerPos.distanceTo(owner.position) > 4.5) return false;
    const solution = this.solution(drone, station);
    if (solution.state !== 'ready') {
      if (owner.isPlayer) sim.hud.showBanner(ArtilleryBatteries.describe(solution, station), 1.1);
      return false;
    }
    const shot = this._launch(station, solution.point, solution.range, owner, error);
    if (owner.isPlayer) sim.hud.showBanner(`SHOT OUT · SPLASH IN ${shot.time.toFixed(0)}s`, 1.6);
    return true;
  }

  _launch(station, point, range, owner, error = 0) {
    const { sim } = this;
    const target = this.scatter(point, range, error);
    const shot = this.trajectory(station, target);
    station.yaw = shot.yaw;
    station.cooldown = ARTILLERY.reload;
    station.recoil = 1;
    sim.projectiles.spawnExplosive({
      origin: shot.from, velocity: shot.velocity, owner, weaponName: 'Artillery', shape: 'howitzer', radius: .34,
      damage: ARTILLERY.damage, vehicleDamage: ARTILLERY.vehicleDamage, blastRadius: ARTILLERY.blast,
      fuse: shot.time + 3, explodeOnImpact: true, gravity: ARTILLERY.gravity,
    });
    const shell = Object.assign(sim.projectiles.explosives.at(-1), { friendlyFire: true, flight: shot.time });
    station.shots.push({ x: point.x, y: point.y, z: point.z, eta: shot.time, shell });
    sim.effects.spawnMuzzleFlash(shot.from, shot.velocity.clone().normalize());
    sim.effects.spawnSurfaceEffect(station.position, sim.terrain.getSurfaceAt(station.position), true);
    sim.sound.playWorldShot('howitzer', .95, station.position, 900);
    return shot;
  }

  // Longer shots land less precisely.
  scatter(point, range, error = 0) {
    const angle = Math.random() * Math.PI * 2, off = Math.sqrt(Math.random()) * (1.5 + range * .004 + error);
    const target = point.clone();
    target.x += Math.cos(angle) * off;
    target.z += Math.sin(angle) * off;
    target.y = this.sim.terrain.getVehicleHeight(target.x, target.z);
    return target;
  }

  // ---- target finding ----

  // Average course over the last couple of seconds. A dodge or a corner barely
  // moves it, while a squad on the march shows up clearly.
  _track(dt) {
    this.trackTimer -= dt;
    if (this.trackTimer > 0) return;
    const step = .25, blend = -Math.expm1(-step / 1.1);
    this.trackTimer = step;
    for (const s of this.sim.soldiers) {
      const { x, z } = s.position, old = this.tracks.get(s);
      if (!s.alive || !old || old.generation !== s.spawnGeneration || Math.hypot(x - old.x, z - old.z) > 14) {
        this.tracks.set(s, { x, z, vx: 0, vz: 0, generation: s.spawnGeneration });
        continue;
      }
      old.vx += ((x - old.x) / step - old.vx) * blend;
      old.vz += ((z - old.z) / step - old.vz) * blend;
      old.x = x;
      old.z = z;
    }
  }

  /** Where a soldier will probably be `seconds` from now. */
  predict(soldier, seconds) {
    const { x, z } = soldier.position, track = this.tracks.get(soldier);
    if (!track) return { x, z };
    const reach = HEADING_HOLDS * -Math.expm1(-seconds / HEADING_HOLDS), limit = this.sim.terrain.halfSize - 4;
    return { x: THREE.MathUtils.clamp(x + track.vx * reach, -limit, limit), z: THREE.MathUtils.clamp(z + track.vz * reach, -limit, limit) };
  }

  /**
   * The best place to land a shell fired now. Every enemy is moved ahead by the
   * shell's own flight time, then the aim point climbs to the densest spot.
   * Friendlies near it, and shells already on the way there, count against it.
   * `seen` limits the search to what a spotter can actually see.
   */
  bestTarget(team, seen = null) {
    const { sim } = this, station = this.forTeam(team);
    if (!station) return null;
    const enemies = [], friends = [], crews = new Set();
    for (const s of sim.soldiers) {
      if (!s.alive || s.parachuting) continue;
      const range = Math.hypot(s.position.x - station.position.x, s.position.z - station.position.z);
      const lead = this.trajectory(station, s.position).time, at = this.predict(s, lead);
      if (s.team === team) { friends.push(at); continue; }
      if (s.vehicle?.type === 'helicopter' || range > ARTILLERY.maxRange || seen && !seen(s)) continue;
      let weight = 1;
      if (s.vehicle) {
        if (crews.has(s.vehicle)) continue;
        crews.add(s.vehicle);
        weight = THREAT[s.vehicle.type] ?? 1;
      }
      enemies.push({ ...at, weight });
    }
    const R = ARTILLERY.blast, near = (a, b) => Math.max(0, 1 - ((a.x - b.x) ** 2 + (a.z - b.z) ** 2) / R ** 2);
    let best = null;
    for (const start of enemies) {
      const aim = { x: start.x, z: start.z };
      for (let i = 0; i < 4; i++) {
        let sum = 0, x = 0, z = 0;
        for (const e of enemies) {
          const w = near(aim, e) * e.weight;
          sum += w; x += e.x * w; z += e.z * w;
        }
        aim.x = x / sum;
        aim.z = z / sum;
      }
      if (Math.hypot(aim.x - station.position.x, aim.z - station.position.z) < ARTILLERY.minRange + 6) continue;
      let score = 0, count = 0;
      for (const e of enemies) { const w = near(aim, e); score += w * e.weight; if (w > .1) count++; }
      for (const f of friends) if ((f.x - aim.x) ** 2 + (f.z - aim.z) ** 2 < (R + 9) ** 2) score -= 5;
      for (const shot of station.shots) score -= near(aim, shot) * 1.4;
      if (score > .6 && (!best || score > best.score)) best = { ...aim, score, count };
    }
    if (best) best.y = sim.terrain.getVehicleHeight(best.x, best.z);
    return best;
  }

  /** Points the spotter's belly camera at a spot. Returns the angle left to turn. */
  aimCamera(drone, point, dt, rate = 3.2) {
    const dx = point.x - drone.position.x, dz = point.z - drone.position.z, flat = Math.hypot(dx, dz);
    const turn = flat > 2 ? wrap(Math.atan2(dx, dz) - drone.yaw) : 0;
    const tilt = THREE.MathUtils.clamp(-Math.atan2(drone.position.y - point.y, Math.max(.1, flat)), -Math.PI / 2, 0) - drone.gimbal;
    const blend = -Math.expm1(-rate * dt);
    drone.yaw += turn * blend;
    drone.gimbal += tilt * blend;
    return Math.max(Math.abs(turn) * Math.min(1, flat / 20), Math.abs(tilt));
  }

  /** Player auto-aim: follows the best target in sight until the mouse takes over. */
  toggleAutoAim(drone) {
    drone.autoAim = !drone.autoAim;
    drone.aimPoint = null;
    drone.aimTimer = 0;
    if (drone.autoAim) {
      drone.overhead = true;
      if (drone.gimbal < -1.5) drone.gimbal = -1.35;
      this.sim.hud.showBanner('AUTO-AIM ON · LEADS THE BIGGEST GROUP IN SIGHT · MOVE THE MOUSE TO TAKE OVER', 2.2);
    }
  }

  _autoAim(drone, dt) {
    drone.aimTimer = (drone.aimTimer ?? 0) - dt;
    if (drone.aimTimer <= 0) {
      drone.aimTimer = .5;
      drone.aimPoint = this.bestTarget(drone.team, s => s.position.distanceToSquared(drone.position) < 330 ** 2 &&
        this.sim.terrain.hasLineOfSight(drone.position, s.getEyeWorldPosition()));
    }
    if (drone.aimPoint) this.aimCamera(drone, drone.aimPoint, dt);
  }

  recall(drone) {
    this.sim.drones.recallDrone(drone, this.sim);
    const station = this.forTeam(drone.team);
    if (station) station.droneCooldown = ARTILLERY.recall;
  }

  update(dt) {
    this._track(dt);
    for (const s of this.stations) {
      s.cooldown = Math.max(0, s.cooldown - dt);
      s.droneCooldown = Math.max(0, s.droneCooldown - dt);
      for (const shot of s.shots) shot.eta -= dt;
      s.shots = s.shots.filter(shot => shot.eta > 0);
      if (s.operator) {
        const drone = s.operator.activeDrone;
        if (drone?.kind === 'spotter' && drone.alive && s.operator.alive && s.computerPos.distanceTo(s.operator.position) <= 4.5) {
          if (drone.autoAim) this._autoAim(drone, dt);
          const point = this._lookPoint(drone);
          if (point && s.cooldown < ARTILLERY.reload - 1.2) {
            const turn = wrap(Math.atan2(point.x - s.position.x, point.z - s.position.z) - s.yaw);
            s.yaw += THREE.MathUtils.clamp(turn, -.7 * dt, .7 * dt);
          }
        } else {
          s.operator = null;
          s.droneCooldown ||= ARTILLERY.relaunch;
        }
      } else {
        // Artillery stays idle without a live operator flying a spotter drone.
        s.autoTarget = null;
      }
      this.animate(s, dt);
    }
  }

  _lookPoint(drone) {
    const f = spotterForward(drone);
    return f.y < -.01 ? drone.position.clone().addScaledVector(f, Math.min(600, -(drone.altitudeAGL ?? 40) / f.y)) : null;
  }

  /**
   * Steer an NPC-operated spotter drone high over the battlefield, aiming at the
   * largest enemy concentration and calling in shells while the drone stays airborne.
   */
  steerBotSpotter(drone, dt) {
    const { sim } = this;
    const station = this.forTeam(drone.team);
    if (!station || station.operator !== drone.operator) return;
    drone.overhead = true;
    drone.spotScanTimer = (drone.spotScanTimer ?? 0) - dt;
    if (drone.spotScanTimer <= 0) {
      drone.spotScanTimer = 0.6;
      drone.spotTarget = this.bestTarget(drone.team, enemy =>
        drone.position.distanceToSquared(enemy.position) < 420 ** 2 &&
        sim.terrain.hasLineOfSight(drone.position, enemy.getEyeWorldPosition())
      );
    }
    const target = drone.spotTarget;
    const enemyBase = drone.team === 'blue' ? sim.terrain.redBase : sim.terrain.blueBase;
    const destX = target ? target.x : enemyBase.x * 0.45;
    const destZ = target ? target.z : enemyBase.z * 0.45;
    const dx = destX - drone.position.x;
    const dz = destZ - drone.position.z;
    const flatDist = Math.hypot(dx, dz);
    const groundY = sim.terrain.getHeight(drone.position.x, drone.position.z);
    const desiredAlt = groundY + 72;
    drone.inputLift = THREE.MathUtils.clamp((desiredAlt - drone.position.y) * 0.25, -1, 1);

    if (target && flatDist < 260) {
      // Orbit gently at safe spotting altitude while tracking the largest group
      const err = this.aimCamera(drone, target, dt, 3.0);
      drone.inputForward = flatDist > 135 ? 0.55 : flatDist < 65 ? -0.25 : 0.05;
      drone.inputStrafe = 0.42;
      if (err < 0.16 && station.cooldown <= 0 && !(drone.nextCall > sim.elapsed)) {
        const fatigue = sim.bots.find(b => b.soldier === drone.operator)?.fatigue ?? 0;
        if (this.fire(drone, fatigue * 20)) drone.nextCall = sim.elapsed + ARTILLERY.reload + fatigue * 9;
      }
    } else {
      // Fly out toward the battlefield / target area
      const bearing = Math.atan2(dx, dz);
      const turn = wrap(bearing - drone.yaw);
      drone.yaw += turn * Math.min(1, dt * 2.4);
      drone.gimbal = THREE.MathUtils.lerp(drone.gimbal, -0.75, Math.min(1, dt * 2));
      drone.inputForward = 0.92;
      drone.inputStrafe = 0;
    }
  }

  /**
   * With nobody at the spotter controls the crew works from what the team
   * reports: any enemy within REPORT_RANGE of a living teammate. It lays the
   * gun on the best target first and leads it like every other shot.
   */
  _autoFire(station, dt) {
    station.autoTimer -= dt;
    if (station.autoTimer > 4) return;
    station.scanTimer = (station.scanTimer ?? 0) - dt;
    if (station.scanTimer <= 0) {
      station.scanTimer = .5;
      const spotters = this.sim.soldiers.filter(s => s.alive && !s.parachuting && s.team === station.team);
      station.autoTarget = this.bestTarget(station.team, enemy =>
        spotters.some(s => s.position.distanceToSquared(enemy.position) < REPORT_RANGE ** 2));
    }
    const target = station.autoTarget;
    if (!target) return;
    const turn = wrap(Math.atan2(target.x - station.position.x, target.z - station.position.z) - station.yaw);
    if (station.cooldown < ARTILLERY.reload - 1.2) station.yaw += THREE.MathUtils.clamp(turn, -.75 * dt, .75 * dt);
    if (station.autoTimer > 0 || station.cooldown > 0 || Math.abs(turn) > .2) return;
    // The score goes to somebody on the team, never to the player.
    const credit = this.sim.soldiers.find(s => s.team === station.team && !s.isPlayer);
    if (!credit) return;
    const point = new THREE.Vector3(target.x, target.y, target.z);
    this._launch(station, point, Math.hypot(point.x - station.position.x, point.z - station.position.z), credit);
    station.autoTarget = null;
    station.autoTimer = AUTO_INTERVAL + Math.random() * 8;
  }

  animate(s, dt) {
    s.recoil = Math.max(0, s.recoil - dt * 1.1);
    const active = Boolean(s.operator || s.autoTarget || s.cooldown > 0);
    s.elevation += ((active ? ARTILLERY.elevation : .5) - s.elevation) * -Math.expm1(-1.6 * dt);
    if (!s.gun) return;
    this.pose(s);
    const { camera } = this.sim, near = !camera || camera.position.distanceToSquared(s.position) < (150 * 60 / (camera.fov ?? 60)) ** 2;
    if (!s.crew) return;
    s.crew.root.visible = near;
    if (near) s.crew.update(dt, s.cooldown, ARTILLERY.reload, active);
  }

  pose(s) {
    s.gun.root.rotation.y = s.yaw;
    s.gun.barrel.rotation.x = -s.elevation;
    // Slams back at once, then the recuperator eases it out again.
    s.gun.tube.position.z = -1.15 * s.recoil * s.recoil;
  }

  // ---- replication ----
  state() {
    const r = n => Math.round(n * 100) / 100;
    return this.stations.map(s => ({ team: s.team, operator: s.operator?.id ?? null, yaw: r(s.yaw), cooldown: r(s.cooldown),
      droneCooldown: r(s.droneCooldown), recoil: r(s.recoil), shots: s.shots.map(p => [r(p.x), r(p.y), r(p.z), r(p.eta)]) }));
  }

  apply(list, soldiers) {
    for (const data of list ?? []) {
      const s = this.forTeam(data.team);
      if (!s) continue;
      Object.assign(s, { yaw: data.yaw, cooldown: data.cooldown, droneCooldown: data.droneCooldown, recoil: data.recoil,
        operator: soldiers.get(data.operator) ?? null, shots: data.shots.map(([x, y, z, eta]) => ({ x, y, z, eta })) });
    }
  }
}
