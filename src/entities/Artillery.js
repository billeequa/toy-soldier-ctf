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
        autoTimer: team === 'red' ? 9 : 12,
        autoTarget: null,
        reloadStage: 0,
        animTime: 0,
        crewCount: 3, // 3-man scenic gun crew (never included in player count!)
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
    const shot = this._launchShell(station, solution.point, solution.range, owner, !drone.isBotControlled);
    if (!drone.isBotControlled) {
      // The gunner hears the report over the link however far the drone has gone.
      sim.sound.playShot('tank_cannon', .3);
      sim.hud.showBanner(`SHOT OUT · SPLASH IN ${shot.time.toFixed(0)}s`, 1.6);
    }
    return true;
  }

  _launchShell(station, point, range, owner, isHumanOperated = false) {
    const { sim } = this;
    const target = this.scatter(point, range);
    const shot = this.trajectory(station, target);
    station.yaw = shot.yaw;
    station.cooldown = ARTILLERY.reload;
    station.recoil = 1;
    station.reloadStage = 1;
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
    return shot;
  }

  /**
   * Finds the largest concentration of enemies on the map inside valid artillery range
   * (weighted toward enemy groups & armor while avoiding shelling friendly clusters).
   */
  findLargestEnemyCluster(station) {
    const { sim } = this;
    const alive = sim.soldiers.filter(s => s.alive && !s.parachuting);
    const enemies = alive.filter(s => s.team !== station.team);
    if (!enemies.length) return null;

    let bestScore = 0;
    let bestPoint = null;
    let bestRange = 0;
    const clusterRadius = 20;
    const friendlySafety = 18;

    for (const enemy of enemies) {
      const range = Math.hypot(enemy.position.x - station.position.x, enemy.position.z - station.position.z);
      if (range < ARTILLERY.minRange || range > ARTILLERY.maxRange) continue;

      let score = 0;
      let sumX = 0, sumZ = 0, weightSum = 0;
      for (const other of alive) {
        const d = Math.hypot(other.position.x - enemy.position.x, other.position.z - enemy.position.z);
        if (other.team === station.team) {
          if (d < friendlySafety) score -= 6.5;
        } else if (d <= clusterRadius) {
          const w = other.vehicle?.type === 'tank' ? 3.0 : other.vehicle ? 2.0 : 1.0;
          score += w;
          sumX += other.position.x * w;
          sumZ += other.position.z * w;
          weightSum += w;
        }
      }

      if (score > bestScore && weightSum > 0) {
        const cx = sumX / weightSum;
        const cz = sumZ / weightSum;
        const cRange = Math.hypot(cx - station.position.x, cz - station.position.z);
        if (cRange >= ARTILLERY.minRange && cRange <= ARTILLERY.maxRange) {
          bestScore = score;
          bestRange = cRange;
          bestPoint = new THREE.Vector3(cx, sim.terrain.getHeight(cx, cz), cz);
        }
      }
    }

    return bestPoint ? { point: bestPoint, range: bestRange, score: bestScore } : null;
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
      const prevCooldown = s.cooldown;
      s.cooldown = Math.max(0, s.cooldown - dt);
      s.droneCooldown = Math.max(0, s.droneCooldown - dt);
      for (const shot of s.shots) shot.eta -= dt;
      s.shots = s.shots.filter(shot => shot.eta > 0);

      // 3-stage metallic breech/shell-loading clanks while the 3-man crew reloads the howitzer!
      if (s.reloadStage > 0) {
        const playClank = (stage) => {
          if (s.operator?.isPlayer) this.sim.sound.playHeavyReloadClank?.(stage, 0.55);
          else this.sim.sound.playWorldHeavyReload?.(stage, s.position, 0.82, 115);
        };
        if (s.reloadStage === 1 && s.cooldown <= 5.3 && prevCooldown > 5.3) {
          s.reloadStage = 2;
          playClank('open');
        } else if (s.reloadStage === 2 && s.cooldown <= 3.1 && prevCooldown > 3.1) {
          s.reloadStage = 3;
          playClank('ram');
        } else if (s.reloadStage === 3 && s.cooldown <= 1.05 && prevCooldown > 1.05) {
          s.reloadStage = 0;
          playClank('lock');
        } else if (s.cooldown <= 0) {
          s.reloadStage = 0;
        }
      }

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
      } else {
        this._autoFireCrew(s, dt);
      }
      this.animate(s, dt);
    }
  }

  _lookPoint(drone) {
    const f = spotterForward(drone);
    return f.y < -.05 ? drone.position.clone().addScaledVector(f, Math.min(600, -(drone.altitudeAGL ?? 40) / f.y)) : null;
  }

  /**
   * When no player is operating the howitzer, the 3-man crew autonomously aims and
   * shells the largest concentration of enemies on the map (for BOTH teams!).
   */
  _autoFireCrew(station, dt) {
    if (station.operator) return;
    station.autoTimer -= dt;
    if (station.autoTimer <= 4.0) {
      if (!station.autoTarget || station.autoTimer <= 0) {
        station.autoTarget = this.findLargestEnemyCluster(station);
      }
      if (station.autoTarget && station.cooldown < ARTILLERY.reload - 1.2) {
        const desiredYaw = Math.atan2(
          station.autoTarget.point.x - station.position.x,
          station.autoTarget.point.z - station.position.z
        );
        const turn = wrap(desiredYaw - station.yaw);
        station.yaw += THREE.MathUtils.clamp(turn, -0.75 * dt, 0.75 * dt);
      }
    }
    if (station.autoTimer > 0 || station.cooldown > 0) return;

    const cluster = this.findLargestEnemyCluster(station);
    if (!cluster) {
      station.autoTarget = null;
      station.autoTimer = 3.5;
      return;
    }
    // Attribute autonomous crew kills to an alive teammate (not stealing player control!) or team-tagged gunner
    const crewCredit = this.sim.soldiers.find(s => s.team === station.team && !s.isPlayer) ?? null;
    this._launchShell(station, cluster.point, cluster.range, crewCredit, false);
    station.autoTarget = null;
    station.autoTimer = 11 + Math.random() * 6;
  }

  animate(s, dt) {
    s.animTime = (s.animTime ?? 0) + dt;
    s.recoil = Math.max(0, s.recoil - dt * 1.1);
    const active = Boolean(s.operator || s.autoTarget || s.cooldown > 0);
    s.elevation += ((active ? ARTILLERY.elevation : .5) - s.elevation) * -Math.expm1(-1.6 * dt);
    if (s.gun) {
      this.pose(s);
      this._animateCrew(s, dt);
    }
  }

  _animateCrew(s, dt) {
    const crew = s.gun?.crew;
    if (!crew?.length) return;
    const t = s.animTime;
    const reloadProgress = s.cooldown > 0 ? 1 - (s.cooldown / ARTILLERY.reload) : 1; // 0 right after fire -> 1 ready
    const flinch = Math.min(1, s.recoil * 1.4);

    for (const c of crew) {
      if (c.role === 'gunner') {
        // Left-side gunner cranks elevation/traverse handwheel & braces on shot!
        c.torso.rotation.x = 0.14 + flinch * 0.25;
        c.headGroup.rotation.x = -0.10 + flinch * 0.28;
        c.leftArm.rotation.x = -0.95 + Math.sin(t * 2.8) * 0.14 - flinch * 0.4;
        c.rightArm.rotation.x = -1.05 + Math.cos(t * 3.4) * 0.18 - flinch * 0.4;
        c.leftLeg.rotation.x = -0.06;
        c.rightLeg.rotation.x = 0.08;
      } else if (c.role === 'loader') {
        // Loader receives shell from bearer (0..0.32), steps in & rams it into breech (0.32..0.72), then steps clear!
        const loading = s.cooldown > 0 && reloadProgress > 0.24 && reloadProgress < 0.78;
        const ramWave = loading ? Math.sin(((reloadProgress - 0.24) / 0.54) * Math.PI) : 0;
        const targetX = 0.96 - ramWave * 0.42 + (s.cooldown <= 0 ? 0.18 : 0);
        const targetZ = -1.78 + ramWave * 0.46 - (s.cooldown <= 0 ? 0.24 : 0);
        c.root.position.x += (targetX - c.root.position.x) * Math.min(1, dt * 7);
        c.root.position.z += (targetZ - c.root.position.z) * Math.min(1, dt * 7);

        const targetYaw = reloadProgress < 0.28 && s.cooldown > 0 ? 0.85 : -0.58;
        c.root.rotation.y += wrap(targetYaw - c.root.rotation.y) * Math.min(1, dt * 8);

        if (c.heldShell) {
          c.heldShell.visible = s.cooldown > 0 && reloadProgress >= 0.24 && reloadProgress <= 0.64;
        }
        const stride = loading ? Math.sin(t * 7.5) * 0.22 : 0;
        c.leftLeg.rotation.x = stride - 0.06;
        c.rightLeg.rotation.x = -stride + 0.08;
        c.torso.rotation.x = 0.10 + ramWave * 0.24 + flinch * 0.28;
        c.leftArm.rotation.x = -0.85 - ramWave * 0.52 - flinch * 0.35;
        c.rightArm.rotation.x = -0.85 - ramWave * 0.52 - flinch * 0.35;
        c.headGroup.rotation.x = flinch * 0.3;
      } else if (c.role === 'bearer') {
        // Ammo bearer hands off shell to loader (0..0.32), then turns to ready rack to pick up next shell!
        const handingOff = s.cooldown > 0 && reloadProgress < 0.34;
        const grabbingNext = s.cooldown > 0 && reloadProgress >= 0.34 && reloadProgress < 0.72;
        const targetYaw = handingOff ? -1.42 : grabbingNext ? 0.78 : -1.15;
        c.root.rotation.y += wrap(targetYaw - c.root.rotation.y) * Math.min(1, dt * 6);
        if (c.heldShell) {
          c.heldShell.visible = !grabbingNext || reloadProgress > 0.58;
        }
        c.torso.rotation.x = (handingOff ? 0.22 : grabbingNext ? 0.28 : 0.06) + flinch * 0.22;
        c.leftArm.rotation.x = (handingOff ? -1.15 : grabbingNext ? -0.92 : -0.78) - flinch * 0.3;
        c.rightArm.rotation.x = (handingOff ? -1.15 : grabbingNext ? -0.92 : -0.78) - flinch * 0.3;
      }
    }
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
