import * as THREE from '#three';

// Heavy howitzers behind each base. The gunner never sees the target from the
// gun: a spotter drone finds it, and the crew lobs a shell onto that point.
export const ARTILLERY = {
  minRange: 300, maxRange: 3000, reload: 6.5, reach: 5.2,
  damage: 210, vehicleDamage: 920, blast: 15,
  relaunch: 16, recall: 3, elevation: THREE.MathUtils.degToRad(61), gravity: 26,
};
const MUZZLE = 5.4;
const STATUS = { ready: 'READY TO FIRE', loading: 'LOADING', near: 'TOO CLOSE', far: 'OUT OF RANGE', none: 'NO GROUND IN VIEW' };
const TEAMS = ['blue', 'red'];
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
  }

  start() {
    this.clear();
    const { terrain, scene, headless } = this.sim;
    for (const team of TEAMS) {
      const site = terrain.artillerySites?.[team];
      if (!site) continue;
      const station = {
        team, position: new THREE.Vector3(site.x, site.y, site.z), yaw: site.yaw, elevation: .5,
        cooldown: 0, droneCooldown: 0, recoil: 0, operator: null, shots: [],
        botTimer: team === 'red' ? 14 : 22,
        gun: headless ? null : site.buildGun(),
      };
      if (station.gun) {
        station.gun.root.position.copy(station.position);
        scene.add(station.gun.root);
        this.pose(station);
      }
      this.stations.push(station);
    }
  }

  clear() {
    for (const { gun } of this.stations) gun?.dispose();
    this.stations.length = 0;
  }

  forTeam(team) { return this.stations.find(s => s.team === team) ?? null; }

  /** The friendly gun this soldier can reach on foot. */
  near(soldier) {
    if (!soldier?.alive || soldier.vehicle || soldier.parachuting || soldier.activeDrone) return null;
    const station = this.forTeam(soldier.team);
    return station && station.position.distanceTo(soldier.position) < ARTILLERY.reach ? station : null;
  }

  blocked(station) {
    if (station.operator) return 'GUN IN USE';
    return station.droneCooldown > 0 ? `SPOTTER DRONE READY IN ${Math.ceil(station.droneCooldown)}s` : '';
  }

  operate(soldier, bot = false) {
    const station = this.near(soldier);
    if (!station || this.blocked(station)) return null;
    const { drones, sound, hud } = this.sim;
    const drone = drones.launchDrone(soldier, station.yaw, .35, bot, 'spotter');
    if (!drone) return null;
    drone.velocity.set(Math.sin(drone.yaw) * 7, 12, Math.cos(drone.yaw) * 7);
    station.operator = soldier;
    if (!bot) {
      sound.playVehicleToggle(true);
      hud.showBanner('SPOTTER DRONE UP · [V] OVERHEAD VIEW · [LMB] CALL IN A SHELL · [R] RETARGET IT', 3.4);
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

  fire(drone) {
    const { sim } = this, station = this.forTeam(drone.team), owner = drone.operator;
    if (!station || station.operator !== owner) return false;
    const solution = this.solution(drone, station);
    if (solution.state !== 'ready') {
      if (!drone.isBotControlled) sim.hud.showBanner(ArtilleryBatteries.describe(solution, station), 1.1);
      return false;
    }
    const { point, range } = solution;
    const target = this.scatter(point, range);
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
    sim.sound.playWorldShot('tank_cannon', .8, station.position, 420);
    if (!drone.isBotControlled) {
      // The gunner hears the report over the link however far the drone has gone.
      sim.sound.playShot('tank_cannon', .3);
      sim.hud.showBanner(`SHOT OUT · SPLASH IN ${shot.time.toFixed(0)}s`, 1.6);
    }
    return true;
  }

  // Longer shots land less precisely.
  scatter(point, range) {
    const angle = Math.random() * Math.PI * 2, off = Math.sqrt(Math.random()) * (1.5 + range * .004);
    const target = point.clone();
    target.x += Math.cos(angle) * off;
    target.z += Math.sin(angle) * off;
    target.y = this.sim.terrain.getHeight(target.x, target.z);
    return target;
  }

  /**
   * Steers the newest shell in the air onto the ground under the crosshair.
   * It climbs away again and takes a full flight to arrive, so the splash
   * countdown starts over. The gun's reload is not affected.
   */
  retarget(drone) {
    const { sim } = this, station = this.forTeam(drone.team);
    if (!station || station.operator !== drone.operator) return false;
    const mark = station.shots.findLast(s => sim.projectiles.explosives.includes(s.shell));
    const solution = this.solution(drone, station), reachable = solution.state === 'ready' || solution.state === 'loading';
    if (!mark || !reachable) {
      if (!drone.isBotControlled) sim.hud.showBanner(mark ? ArtilleryBatteries.describe(solution, station) : 'NO SHELL IN THE AIR', 1.1);
      return false;
    }
    const { shell } = mark, target = this.scatter(solution.point, solution.range), time = solution.flight;
    shell.vel.set((target.x - shell.pos.x) / time, (target.y - shell.pos.y) / time + ARTILLERY.gravity * time / 2, (target.z - shell.pos.z) / time);
    shell.fuse = time + 3;
    shell.flight = time;
    shell.whistled = false;
    const { x, y, z } = solution.point;
    Object.assign(mark, { x, y, z, eta: time });
    if (!drone.isBotControlled) sim.hud.showBanner(`SHELL RETARGETED · SPLASH IN ${time.toFixed(0)}s`, 1.6);
    return true;
  }

  recall(drone) {
    this.sim.drones.recallDrone(drone, this.sim);
    const station = this.forTeam(drone.team);
    if (station) station.droneCooldown = ARTILLERY.recall;
  }

  update(dt) {
    for (const s of this.stations) {
      s.cooldown = Math.max(0, s.cooldown - dt);
      s.droneCooldown = Math.max(0, s.droneCooldown - dt);
      for (const shot of s.shots) shot.eta -= dt;
      s.shots = s.shots.filter(shot => shot.eta > 0);
      if (s.operator) {
        const drone = s.operator.activeDrone;
        if (drone?.kind === 'spotter' && drone.alive) {
          const point = this._lookPoint(drone);
          if (point && s.cooldown < ARTILLERY.reload - 1.2) {
            const turn = wrap(Math.atan2(point.x - s.position.x, point.z - s.position.z) - s.yaw);
            s.yaw += THREE.MathUtils.clamp(turn, -.7 * dt, .7 * dt);
          }
        } else {
          s.operator = null;
          s.droneCooldown ||= ARTILLERY.relaunch;
        }
      }
      this._crewWithBots(s, dt);
      this.animate(s, dt);
    }
  }

  _lookPoint(drone) {
    const f = spotterForward(drone);
    return f.y < -.05 ? drone.position.clone().addScaledVector(f, Math.min(600, -(drone.altitudeAGL ?? 40) / f.y)) : null;
  }

  // Both teams regularly crew their howitzer: pick the nearest available gunner on the
  // team (preferring bots near base, falling back to any non-vehicle/non-flag soldier)
  // so both blue AND red actively fly shootable spotter drones and call in barrages!
  _crewWithBots(station, dt) {
    if (station.operator || station.droneCooldown > 0) return;
    station.botTimer -= dt;
    if (station.botTimer > 0) return;
    station.botTimer = 4;
    const { sim } = this;
    const candidates = sim.bots.filter((bot) => {
      const s = bot.soldier;
      return s.team === station.team && s.alive && !s.isPlayer && !s.vehicle && !s.activeDrone &&
        !s.parachuting && !s.carryingFlag && !sim.getSquadForBot(bot);
    });
    if (!candidates.length) return;
    candidates.sort((a, b) =>
      a.soldier.position.distanceToSquared(station.position) -
      b.soldier.position.distanceToSquared(station.position)
    );
    const crew = candidates[0];
    // Launch the spotter drone from the artillery site while the gunner holds position on the link.
    const drone = sim.drones.launchDrone(crew.soldier, station.yaw, .35, true, 'spotter');
    if (!drone) return;
    drone.position.set(station.position.x, station.position.y + 3.2, station.position.z);
    drone.velocity.set(Math.sin(station.yaw) * 10, 14, Math.cos(station.yaw) * 10);
    drone.battery = Math.min(drone.battery, 150);
    drone.shellsLeft = 4;
    station.operator = crew.soldier;
    station.botTimer = 34 + Math.random() * 18;
  }

  animate(s, dt) {
    s.recoil = Math.max(0, s.recoil - dt * 1.1);
    s.elevation += ((s.operator ? ARTILLERY.elevation : .5) - s.elevation) * -Math.expm1(-1.6 * dt);
    if (s.gun) this.pose(s);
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
