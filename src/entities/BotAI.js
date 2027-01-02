import { nearbySquad, sharedContact, teamSlot, escortPoint, findPost, marchPoint } from './InfantryTeam.js';
import { advancePatrol, createDroneSearchRoute, createPatrol, isFieldOperator } from './DronePatrol.js';
import { MANPADS, WEAPONS } from '../registries/weapons.js';
import { BOT_SPOTTER_FLIGHT } from './Artillery.js';
import { DELTA_DRONE_COST } from './Drones.js';
import { MAX_ELEVATION } from './Tank.js';
import * as THREE from '#three';

/**
 * Full-Spectrum Vehicle-Capable Dumb Bot AI:
 * - Pilots AH-1 Cobra Helicopters (strafe, minigun, varied stores, auto-flares vs SAM!)
 * - Operates mobile SAM pickups against enemy helicopters!
 * - Steers & guns Vietnam PBR River Gunboats along waterways!
 * - Drives technical pickups and operates mounted guns (and chauffeurs the player!)
 * - Still has charmingly imperfect infantry aim & occasional goofy wanders.
 */
export const RANK_BY_TIER = Object.freeze({
  rookie: { id: 'private', prefix: 'Pvt.' },
  regular: { id: 'corporal', prefix: 'Cpl.' },
  lion: { id: 'captain', prefix: 'Capt.' },
  major: { id: 'major', prefix: 'Maj.' },
});

export function skillTierForSlot(teamIdx, teamSize, isBotCommander = false) {
  if (isBotCommander && teamIdx === 0) return 'major';
  if (teamSize >= 12) {
    if (teamIdx === 0 || teamIdx === 5 || teamIdx === 11 || (teamIdx > 11 && teamIdx % 10 === 0 && teamIdx < 30)) {
      return 'lion';
    }
    if (teamIdx % 6 === 4) return 'rookie';
    return 'regular';
  }
  if (teamSize >= 4) {
    if (teamIdx === 0 || (teamSize >= 7 && teamIdx === 5)) return 'lion';
    if (teamSize >= 5 && teamIdx % 6 === 4) return 'rookie';
    return 'regular';
  }
  return 'regular';
}

export function formatRankedName(baseName, rankId) {
  const clean = String(baseName || 'Soldier').trim();
  if (/^(Maj|Capt|Sgt|Cpl|Pvt)\.?\s/i.test(clean)) return clean;
  const prefix = rankId === 'major' ? 'Maj.' : rankId === 'captain' ? 'Capt.' : rankId === 'private' ? 'Pvt.' : 'Cpl.';
  return `${prefix} ${clean}`;
}

const SKILL_PROFILES = Object.freeze({
  major: Object.freeze({
    tier: 'major',
    reactionScale: 0.48,
    aimScale: 0.40,
    spreadScale: 0.46,
    burstPauseScale: 0.56,
    spotMult: 1.40,
    settleMin: 0.24,
    settleTime: 0.38,
    leadMult: 1.0,
    dronePriority: 1.45,
    coverBonus: 0.24,
  }),
  lion: Object.freeze({
    tier: 'lion',
    reactionScale: 0.68,
    aimScale: 0.56,
    spreadScale: 0.62,
    burstPauseScale: 0.72,
    spotMult: 1.24,
    settleMin: 0.36,
    settleTime: 0.55,
    leadMult: 0.92,
    dronePriority: 1.25,
    coverBonus: 0.14,
  }),
  regular: Object.freeze({
    tier: 'regular',
    reactionScale: 1.0,
    aimScale: 1.0,
    spreadScale: 1.0,
    burstPauseScale: 1.0,
    spotMult: 1.0,
    settleMin: 0.52,
    settleTime: 1.05,
    leadMult: 0.55,
    dronePriority: 1.0,
    coverBonus: 0.0,
  }),
  rookie: Object.freeze({
    tier: 'rookie',
    reactionScale: 1.28,
    aimScale: 1.38,
    spreadScale: 1.32,
    burstPauseScale: 1.28,
    spotMult: 0.88,
    settleMin: 0.72,
    settleTime: 1.45,
    leadMult: 0.25,
    dronePriority: 0.75,
    coverBonus: -0.08,
  }),
});

// Slightly under 1/30 s, so a 30 Hz server or test still decides on every step.
const THINK_STEP = .0325;

// A bot that keeps killing without dying grows tired: slower, sloppier and
// careless. It starts at the 8th kill of a life and is complete at the 14th.
const TIRED_AFTER = 7, FULLY_TIRED = 14;
// How many soldiers a team arms against aircraft, and the gap between their missiles.
const MANPADS_PER_TEAM = 2, MANPADS_GAP = 1.6;

export class BotAI {
  constructor(soldier) {
    this.soldier = soldier;
    this.thinkWait = soldier.slot % 5 / 5 * THINK_STEP;
    this.lastInput = null;
    this.peers = [];
    this.incoming = null;
    this.nextDuck = 0;
    this.postUntil = this.nextPost = this.nextGrenade = 0;
    this.thinkTimer = Math.random() * 0.6;
    this.targetEnemy = null;
    this.targetDrone = null;
    this.skill = SKILL_PROFILES.regular;
    this.skillTier = 'regular';
    this.lastSeenPosition = new THREE.Vector3();
    this.pursuitTime = 0;
    this.objectivePos = new THREE.Vector3();
    this.fireBurstTimer = 0;
    this.pauseBurstTimer = 0;
    this.cover = null;
    this.aimNoise = new THREE.Vector3();
    this._tankUp = new THREE.Vector3();
    this.shopTimer = 5 + Math.random() * 6;
    this.droneLaunchCooldown = 14 + Math.random() * 22;
    this.deltaPersonalCooldown = 0;
    this._headingToPilotShack = false;
    this._headingToArtillery = false;
    this.heliOrbitPhase = Math.random() * Math.PI * 2;
    this.boatDir = soldier.team === 'blue' ? 1 : -1;
    this.vehicleRole = this._pickRole(soldier.slot);
    // Independent tactical archetypes & flanking lanes weighted toward aggressive frontline pushers!
    const tactics = ['assault', 'flanker', 'raider', 'assault', 'flanker', 'raider', 'antitank', 'marksman'];
    this.tactic = tactics[soldier.slot % tactics.length];
    this.flankSign = soldier.slot % 3 === 0 ? -1 : soldier.slot % 3 === 1 ? 1 : 0;
    this.flankWidth = 12 + (soldier.slot % 4) * 6;
    this.creativityTimer = 8 + Math.random() * 10;
    this.preferredStandOff = this.tactic === 'marksman' ? 24 : this.tactic === 'antitank' ? 17 : this.tactic === 'assault' ? 11 : this.tactic === 'flanker' ? 9 : 6;
    this.nextCoverTime = 0;
    this.lastCoverObstacle = null;
    this.escortTank = null;
    this.strafeSign = soldier.slot % 2 ? 1 : -1;
    this.strafeTimer = 0;
    this.trackTime = 0;
    this.trackedEnemy = null;
    this.vehicleSkipTimer = 0;
    this.idleTimer = 0;
    this.lastProgressPos = new THREE.Vector3();
    this.path = [];
    this.pathGoal = new THREE.Vector3(Infinity, 0, Infinity);
    this.pathTimer = 0;
    this.pathDistance = Infinity;
    this.pathStall = 0;
  }

  _assignSkillTier(teamIdx, teamSize, isBotCommander = false) {
    const tier = skillTierForSlot(teamIdx, teamSize, isBotCommander);
    this.skillTier = tier;
    this.skill = SKILL_PROFILES[tier];
    const rankInfo = RANK_BY_TIER[tier];
    if (rankInfo && this.soldier.rank !== rankInfo.id) {
      this.soldier.setRank(rankInfo.id);
    }
    if (tier === 'major') {
      // Enemy Majors act as aggressive frontline commanders rather than passive stragglers.
      if (this.tactic === 'marksman') this.tactic = 'assault';
      this.preferredStandOff = 10;
    }
  }

  _pickRole(id) {
    // Spread bots across infantry, heli, AA, boat, and jeep roles cleanly!
    const mod = id % 7;
    if (mod === 1) return 'heli';
    if (mod === 2) return 'aa';
    if (mod === 3) return 'boat';
    if (mod === 4) return 'jeep';
    return 'infantry';
  }

  /** 0 when fresh, 1 when worn out. Dying resets the streak and the fatigue with it. */
  get fatigue() {
    return THREE.MathUtils.clamp((this.soldier.currentStreak - TIRED_AFTER) / (FULLY_TIRED - TIRED_AFTER), 0, 1);
  }

  // Decisions run about thirty times a second, spread across the squad so they
  // never land on one frame. Legs, gravity and timers still move every frame.
  update(dt, engine) {
    const waited = this.thinkWait + dt;
    const limit = engine.restBots ? THINK_STEP * 1.5 : THINK_STEP;
    if (waited < limit && this._coast(dt, engine)) {
      this.thinkWait = waited;
      return;
    }
    this.frameDt = dt;
    const coasted = this.lastInput;
    this.thinkWait = 0;
    this.lastInput = null;
    this._think(coasted ? waited : dt, engine);
  }

  /** Carry on with the last order. False when this bot needs a fresh one. */
  _coast(dt, engine) {
    const s = this.soldier;
    if (!this.lastInput || !s.alive || s.vehicle || s.parachuting || s.activeDrone?.alive ||
        this.lastInputLife !== s.spawnGeneration) return false;
    s.update(dt, this.lastInput, engine.terrain, engine);
    return true;
  }

  _think(dt, engine) {
    const s = this.soldier;
    if (!s.alive) {
      this.pathTimer = 0;
      this.path.length = 0;
      // Soldiers own their respawn timer.
      s.update(this.frameDt ?? dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, engine.terrain, engine);
      return;
    }

    const teamIdx = teamSlot(s, engine);
    const slot = teamIdx % 4;
    const fieldOperator = isFieldOperator(s, engine);
    // Keep snipers rare (~1 per 12 soldiers, while slot 2 of Squad 0 remains marksman for 4v4).
    this.sharpshooter = (teamIdx % 12 === 2) && !fieldOperator;
    // Commander aura: an alive friendly Major within 28m energizes nearby troops.
    s.energized = s.rank !== 'major' && engine.soldiers.some(
      ally => ally !== s && ally.alive && ally.team === s.team && ally.rank === 'major' &&
        ally.position.distanceToSquared(s.position) <= 28 * 28
    );
    if (this.life !== s.spawnGeneration) {
      const hasHumanAlly = engine.soldiers.some(ally => ally.isPlayer && ally.team === s.team);
      this._assignSkillTier(teamIdx, engine.teamSize, !hasHumanAlly);
      if (this.life !== undefined) {
        this.targetEnemy = this.trackedEnemy = this.targetDrone = this.cover = null;
        this.pursuitTime = this.pauseBurstTimer = 0;
        this.overhead = this.incoming = this.duckPoint = null;
        this.nextDuck = 0;
      }
      this.life = s.spawnGeneration;
      this.pit = null;
      this.pitUntil = this.nextPit = this.nextMagazine = 0;
      this.patrol = null;
      this.droneReport = null;
      this._droneCover = null;
      this._droneCoverTimer = 0;
      this.mapState = {};
      this.nextTrenchCheck = 0;
      this.nextCoverTime = 0;
      this.lastCoverObstacle = null;
      this.escortTank = null;
      this.heliRetreating = false;
      this.contact = this.post = this.lootTarget = this.escort = this.march = null;
      this.pushing = false;
      this.nextPost = engine.elapsed + 4 + slot;
      this.nextGrenade = engine.elapsed;
      if (this.sharpshooter) s.buyWeapon('sniper');
    }
    if (fieldOperator && !this.patrol) {
      this.patrol = createPatrol(s, engine);
      this.droneLaunchCooldown = 8 + teamSlot(s, engine) % 11;
    }
    const squad = engine.getSquadForBot(this);
    const ordered = squad && !s.carryingFlag;
    this.pathTimer -= dt;
    this.thinkTimer -= dt;
    this.shopTimer -= dt;
    if (!s.activeDrone?.alive) {
      this.droneLaunchCooldown -= dt;
      this.deltaPersonalCooldown = Math.max(0, this.deltaPersonalCooldown - dt);
    }
    this.vehicleSkipTimer = Math.max(0, this.vehicleSkipTimer - dt);
    this.creativityTimer -= dt;
    if (this.creativityTimer <= 0) {
      // Periodically rotate flank angle/lane so bots creatively probe different routes instead of swamping one lane
      this.creativityTimer = 11 + Math.random() * 12;
      this.flankSign = this.flankSign === 0 ? (Math.random() < 0.5 ? -1 : 1) : -this.flankSign;
    }
    this.pursuitTime = Math.max(0, this.pursuitTime - dt);
    if (this.targetEnemy) {
      const enemy = this.targetEnemy;
      if (!enemy.alive || !this._canSeeEnemy(enemy, engine.terrain)) this.targetEnemy = null;
      else this._rememberEnemy(enemy);
    }
    if (this.targetDrone) {
      const dr = this.targetDrone;
      if (!dr.alive || dr.team === s.team || !this._canSeeDrone(dr, engine.terrain)) {
        this.targetDrone = null;
      }
    }

    const tactics = engine.terrain.mapDef.npcPackage;
    const reserved = !ordered && !s.carryingFlag && !s.vehicle && !fieldOperator &&
      (tactics?.reserveRunners || !engine.mode?.isRunner?.(s)) && tactics?.reserveInfantry?.(this, teamIdx, engine);

    this.reservedInfantry = reserved;

    // The first shots at a new target go wide, then the bot settles its aim.
    if (this.targetEnemy !== this.trackedEnemy) {
      this.trackedEnemy = this.targetEnemy;
      this.trackTime = 0;
    } else this.trackTime += dt;

    // While piloting an FPV Strike Drone or Artillery Spotter Drone, stand briefly for the arm-toss animation, then crouch!
    if (s.activeDrone && s.activeDrone.alive) {
      this._headingToPilotShack = false;
      this._headingToArtillery = false;
      this._move(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: !s.activeDrone.throwTime, noSlide: true }, engine);
      return;
    }

    // One eligible nearby NPC per team can staff an uncrewed artillery fire-control computer and fly its spotter drone.
    const artyStation = engine.artillery?.forTeam?.(s.team);
    const playerNearArty = Boolean(
      artyStation && engine.player?.alive && engine.player.team === s.team &&
      engine.player.position.distanceTo(artyStation.computerPos) < 14
    );
    if (
      !reserved && artyStation &&
      !artyStation.operator &&
      artyStation.droneCooldown <= 0 &&
      !playerNearArty &&
      this.skillTier !== 'major' &&
      !fieldOperator &&
      !ordered &&
      !this.sharpshooter &&
      !this.targetEnemy &&
      !(this.artilleryRest > engine.elapsed) &&
      !(this.incoming?.until > engine.elapsed) &&
      !s.vehicle &&
      !s.parachuting &&
      !s.carryingFlag &&
      s.onGround &&
      !s.isSwimming &&
      engine.teamSize >= 3 &&
      (this._headingToArtillery || (
        s.position.distanceTo(artyStation.computerPos) < 85 &&
        // Never walk away from an empty tank to go and sit at a computer.
        !engine.vehicles.some(v => v.type === 'tank' && v.team === s.team && v.alive && !v.stalled &&
          !v.occupants[0] && v.position.distanceToSquared(s.position) < 10 ** 2) &&
        !engine.bots.some(b => b !== this && b.soldier.team === s.team && b._headingToArtillery)
      ))
    ) {
      if (engine.artillery.near(s)) {
        this._headingToArtillery = false;
        if (engine.artillery.operate(s, true)) {
          // One flight each, then somebody else takes the safe seat behind the lines.
          this.artilleryRest = engine.elapsed + BOT_SPOTTER_FLIGHT + 90;
          return;
        }
      } else {
        this._headingToArtillery = true;
        const input = this._computeMoveInput(dt, artyStation.computerPos, engine, 1.8);
        this._move(dt, input, engine);
        return;
      }
    } else {
      this._headingToArtillery = false;
    }

    // Bots occasionally buy & launch a Fixed-Wing Delta Kamikaze (from Pilot Shack only, 1 bot at a time, no lining up!)
    // OR launch a Quad FPV Strike Drone from cover.
    if (
      engine.selectedModeId !== 'hardcore' && !reserved && !fieldOperator && !ordered && !this.sharpshooter && !this.targetEnemy && !(this.incoming?.until > engine.elapsed) &&
      this.droneLaunchCooldown <= 0 &&
      !s.vehicle &&
      !s.parachuting &&
      !s.carryingFlag &&
      s.onGround &&
      !s.isSwimming &&
      engine.drones &&
      engine.drones.drones.length < 4
    ) {
      const airfield = engine.terrain?.airfields?.[s.team];
      const deltaReady = Boolean(
        !engine.terrain.mapDef.underground &&
        airfield &&
        engine.drones.deltaCooldown[s.team] <= 0 &&
        this.deltaPersonalCooldown <= 0 &&
        (s.points ?? 0) >= DELTA_DRONE_COST
      );
      if (deltaReady) {
        if (airfield.isAtPilotControlStation(s)) {
          this._headingToPilotShack = false;
          this.droneLaunchCooldown = 28 + Math.random() * 20;
          const launched = engine.drones.launchDeltaKamikaze(s, airfield, true);
          if (launched) {
            // After flying a fixed-wing drone, go do regular combat instead of camping the shack.
            this.deltaPersonalCooldown = 95 + Math.random() * 35;
            return;
          }
        } else if (
          (this._headingToPilotShack || (
            s.position.distanceTo(airfield.shackPos) < 60 &&
            !engine.bots.some(b => b !== this && b.soldier.team === s.team && b._headingToPilotShack)
          ))
        ) {
          this._headingToPilotShack = true;
          const input = this._computeMoveInput(dt, airfield.shackPos, engine, 2.2);
          this._move(dt, input, engine);
          return;
        }
      }
      this._headingToPilotShack = false;
      if (this._stageAndLaunchQuadDrone(dt, engine, null, 52)) {
        this.droneLaunchCooldown = 24 + Math.random() * 20;
        return;
      }
      if (this._droneCover) return;
      this.droneLaunchCooldown = 10;
    }

    if (this.shopTimer <= 0 && !this.sharpshooter) {
      this.shopTimer = 6.0 + Math.random() * 6.0;
      const armorThreat = engine.vehicles.some((vehicle) => vehicle.type === 'tank' && vehicle.alive &&
        vehicle.occupants[0] && vehicle.occupants[0].team !== s.team);
      const maxRockets = Math.max(1, Math.ceil(engine.teamSize / 10));
      const maxAtRifles = Math.max(1, Math.ceil(engine.teamSize / 10));
      let teamBazookas = 0, teamAtRifles = 0;
      for (const ally of engine.soldiers) {
        if (!ally.alive || ally.team !== s.team) continue;
        if (ally.unlockedWeapons.has('bazooka')) teamBazookas++;
        if (ally.unlockedWeapons.has('anti_tank_rifle')) teamAtRifles++;
      }
      // Only dedicated AT specialists (plus a rare fallback if the whole team has zero AT) buy rockets/AT rifles!
      const wantsAT = armorThreat && (this.tactic === 'antitank' || (teamBazookas === 0 && teamAtRifles === 0 && Math.random() < 0.14));
      let boughtArmorGear = false;
      // Without this, nothing on the ground can answer an aircraft on maps that have no SAM truck.
      if (!s.manpadsAmmo && engine.vehicles.some(v => this._isEnemyAircraft(v)) &&
          engine.soldiers.filter(a => a.alive && a.team === s.team && !a.isPlayer && a.manpadsAmmo > 0).length < MANPADS_PER_TEAM) {
        s.buyConsumable('manpads');
      }
      if (wantsAT) {
        const prevWeapon = s.activeWeaponId;
        if (teamBazookas < maxRockets && !s.unlockedWeapons.has('bazooka') && Math.random() < 0.42 && s.buyWeapon('bazooka')) {
          boughtArmorGear = true;
        } else if (teamAtRifles < maxAtRifles && !s.unlockedWeapons.has('anti_tank_rifle') && Math.random() < 0.55 && s.buyWeapon('anti_tank_rifle')) {
          boughtArmorGear = true;
        } else if (s.stickyGrenades === 0 && Math.random() < 0.5 && s.buyConsumable('sticky_grenades')) {
          boughtArmorGear = true;
        }
        // Keep anti-infantry weapon equipped until actually engaging a tank!
        if (boughtArmorGear && this.targetEnemy?.vehicle?.type !== 'tank' && !WEAPONS[prevWeapon]?.antiArmor) {
          s.selectWeapon(prevWeapon);
        }
      }
      if (!boughtArmorGear) {
        const roll = Math.random();
        if ((this.tactic === 'flanker' || this.tactic === 'raider' || this.tactic === 'assault') &&
            s.points >= WEAPONS.smg.cost && !s.unlockedWeapons.has('smg') && roll < 0.45) {
          s.buyWeapon('smg');
        } else if ((this.tactic === 'raider' || this.tactic === 'flanker') &&
            s.points >= WEAPONS.shotgun.cost && !s.unlockedWeapons.has('shotgun') && roll < 0.72) {
          s.buyWeapon('shotgun');
        } else if ((this.tactic === 'assault' || this.tactic === 'antitank') &&
            s.points >= WEAPONS.heavy_mg.cost && !s.unlockedWeapons.has('heavy_mg') && roll < 0.65) {
          s.buyWeapon('heavy_mg');
        } else if (s.points >= WEAPONS.grenade_launcher.cost && !s.unlockedWeapons.has('grenade_launcher') && roll < 0.14) {
          s.buyWeapon('grenade_launcher');
        } else if (s.shield < 50 && Math.random() < 0.45) {
          s.buyConsumable('shield_potion');
        } else if (s.grenades < 2 && Math.random() < 0.35) {
          s.buyConsumable('grenade_pack');
        }
      }
    }

    const rethinking = this.thinkTimer <= 0;
    if (rethinking) {
      const { reaction, aimError } = engine.botDifficulty;
      const skill = this.skill;
      const night = engine.terrain.atmosphere?.isNight;
      const fatigue = this.fatigue;
      const error = aimError * skill.aimScale * (night ? 1.45 : 1) * (1 + fatigue * 2);
      this.thinkTimer = (0.14 + Math.random() * 0.14) * reaction * skill.reactionScale * (night ? 1.12 : 1) * (1 + fatigue);
      this.aimNoise.set(
        (Math.random() - 0.5) * 1.45 * error,
        (Math.random() - 0.5) * 1.05 * error,
        (Math.random() - 0.5) * 1.45 * error
      );
      this.peers = nearbySquad(this, engine);
      this._pickEnemy(engine);
      this._pickDroneTarget(engine);
      this._pickObjective(engine);
    }

    if (s.vehicle) this.pit = null;
    // Vehicle-specific AI behaviors!
    if (s.vehicle) {
      if (s.vehicle.type === 'helicopter') return this._updateInHelicopter(dt, engine);
      if (s.vehicle.type === 'aa_truck') return this._updateInAATruck(dt, engine);
      if (s.vehicle.type === 'gunboat') return this._updateInGunboat(dt, engine);
      if (s.vehicle.type === 'jeep') return this._updateInJeep(dt, engine);
      if (s.vehicle.type === 'tank') {
        if (s.seatIndex === 0) return this._updateInTank(dt, engine);
        if (!s.vehicle.occupants[0]) s.vehicle.switchSeat(s);
        else if (this.targetEnemy?.alive && Math.abs(s.vehicle.speed) < 3) s.vehicle.removeOccupant(s);
        return s.update(this.frameDt ?? dt, {}, engine.terrain, engine);
      }
    }

    // Parachuting down safely
    if (s.parachuting) {
      const toObj = new THREE.Vector3().subVectors(this.objectivePos, s.position);
      const len = Math.hypot(toObj.x, toObj.z) || 1;
      this._move(dt, { x: toObj.x / len, z: toObj.z / len, jump: false, sprint: false, crouch: false }, engine);
      return;
    }

    if (this._engageAircraft(dt, engine)) return;

    if (fieldOperator && !ordered && !s.carryingFlag && !engine.mode?.isRunner?.(s) &&
        !(this.incoming?.until > engine.elapsed) && (!this.targetEnemy || s.position.distanceToSquared(this.targetEnemy.position) > 70 ** 2)) {
      this._patrolWithDrone(dt, engine);
      return;
    }

    // Consider boarding a friendly vehicle (only the closest 1-2 bots per vehicle — never swamp or stall!)
    if (!reserved && !fieldOperator && !s.carryingFlag && !ordered && !this.sharpshooter && !this.targetEnemy && !(this.incoming?.until > engine.elapsed) && this.vehicleSkipTimer <= 0) {
      const action = this._considerVehicles(engine);
      if (action) {
        const targetPos = action.veh.position;
        const dist = engine.terrain.mapDef.carrier ? s.position.distanceTo(targetPos) :
          Math.hypot(targetPos.x - s.position.x, targetPos.z - s.position.z);
        if (dist < 6.0) {
          action.veh.addOccupant(s, action.preferDriver);
          return;
        }
        const approach = tactics?.boardingApproach?.(s, action.veh);
        this._moveToward(dt, approach ?? targetPos, engine, true, !approach && action.veh.type === 'gunboat');
        return;
      }
    }

    // Anti-idle watchdog: if a foot bot is not shooting and barely moved for 2s, break free and push!
    const movedSinceCheck = Math.hypot(s.position.x - this.lastProgressPos.x, s.position.z - this.lastProgressPos.z);
    if (movedSinceCheck > 1.2 || this.holdingForShot) {
      this.lastProgressPos.copy(s.position);
      this.idleTimer = 0;
    } else {
      this.idleTimer += dt;
      if (this.idleTimer > 2.0) {
        this.idleTimer = 0;
        this.lastProgressPos.copy(s.position);
        this.path.length = 0;
        this.pathTimer = 0;
        this.cover = null;
        this.vehicleSkipTimer = 6.0;
        this.flankSign = this.flankSign === 0 ? (Math.random() < 0.5 ? -1 : 1) : -this.flankSign;
        this._pickObjective(engine);
      }
    }

    // Independent tactical infantry combat: use cover, flank creatively, avoid swamping, focus-fire armor!
    const hasEnemy = this.targetEnemy && this.targetEnemy.alive;
    const enemyDist = hasEnemy ? s.position.distanceTo(this.targetEnemy.position) : Infinity;
    const now = engine.elapsed;
    const free = !ordered && !s.carryingFlag && !engine.mode?.isRunner?.(s);
    const alarm = this.incoming?.until > now ? this.incoming : null;
    if (!ordered && !s.carryingFlag && !s.isSwimming &&
        tactics?.updateInfantry?.(this, dt, engine, teamIdx, reserved, enemyDist)) return;
    // Keep the hold/peek cycle running while the parapet hides the target.
    if (engine.terrain.mapDef.trenchProfile && !s.carryingFlag && !s.isSwimming &&
        !ordered && enemyDist > 9 && (alarm || free)) {
      if (!this.cover && (alarm || enemyDist < 95) && now >= this.nextTrenchCheck && now >= this.nextCoverTime) {
        this.nextTrenchCheck = now + .7;
        const threat = hasEnemy ? this.targetEnemy.getEyeWorldPosition() : alarm.point;
        const position = engine.terrain.navigation.trenchCover(s, threat);
        if (position) {
          this.cover = { ...position, trench: true, threat: threat.clone(), phase: 'approach',
            timer: 3, life: position.peek ? 5.5 : 3.5, preferForward: true };
          this.path.length = 0;
          this.pathTimer = 0;
        }
      }
      if (this.cover?.trench && this._updateCover(dt, engine, enemyDist)) return;
    }
    if (alarm && now >= this.nextDuck && !s.isSwimming && !s.carryingFlag) {
      this.duckPoint = this._findThreatShelter(alarm, engine.terrain);
      this.duckUntil = now + (hasEnemy ? .45 : 1.15);
      this.nextDuck = now + 2.8;
    }
    if (alarm && now < this.duckUntil && !s.isSwimming && !s.carryingFlag) {
      this.pushing = this.holdingForShot = false;
      const input = this.duckPoint ? this._computeMoveInput(dt, this.duckPoint, engine, .8) : { x: 0, z: 0 };
      // Never slide backwards while ducking under fire; snap-face the threat and immediately return fire if visible!
      this._move(dt, { ...input, crouch: !hasEnemy, sprint: false, noSlide: true }, engine);
      const look = hasEnemy ? this.targetEnemy.getEyeWorldPosition() : alarm.point;
      this._facePoint(dt, look, 15);
      if (hasEnemy) this._lookAndFire(dt, look, enemyDist, engine);
      return;
    }
    const report = this.droneReport;
    const sighting = report?.until > now && report.enemy.alive && report.enemy.spawnGeneration === report.generation ? report : null;
    const mark = sharedContact(this, this.peers, now) ?? sighting;
    const pressing = free && mark?.hitUntil > now && slot < 2 &&
      s.position.distanceToSquared(mark.point) > 14 ** 2 && s.hp > s.maxHp * .4;
    const covering = this.peers.some(b => b.soldier.alive && (b.soldier.reloadTimer > 0 || b.pushing));
    this.pushing = pressing;
    const gun = s.getActiveWeapon();
    if (rethinking && !pressing && !covering && s.ammo[gun.id] <= gun.magSize * (hasEnemy ? .35 : .7)) s.startReload();
    if (free && rethinking) {
      this.march = marchPoint(this, this.peers, engine);
      this.escort = escortPoint(this, engine);
      if (!hasEnemy && !this.escort && now >= this.nextPost && this.sharpshooter) {
        this.post = findPost(this, engine);
        this.postUntil = now + 10;
        this.nextPost = now + 25;
      }
      this.lootTarget = null;
      let nearest = 19 ** 2;
      if (!hasEnemy && !mark) for (const drop of engine.loot.drops) {
        if (drop.fixed || (drop.weaponId && s.unlockedWeapons.has(drop.weaponId))) continue;
        if (drop.rounds && ![...s.unlockedWeapons].some(id => drop.rounds[WEAPONS[id].ammoType] > 0)) continue;
        const distance = drop.pos.distanceToSquared(s.position);
        if (distance < nearest && engine.terrain.navigation.isClear(drop.pos.x, drop.pos.z)) {
          nearest = distance;
          this.lootTarget = drop;
        }
      }
    }
    const armed = [...s.unlockedWeapons].some(id => s.ammo[id] > 0 || s.reserveAmmo[WEAPONS[id].ammoType] > 0);
    if (!armed && !s.carryingFlag) {
      if (rethinking || !engine.loot.drops.includes(this.resupply)) {
        let nearest = Infinity;
        this.resupply = null;
        for (const drop of engine.loot.drops) {
          if (![...s.unlockedWeapons].some(id => drop.rounds?.[WEAPONS[id].ammoType] > 0)) continue;
          const distance = s.position.distanceToSquared(drop.pos);
          if (distance < nearest) { nearest = distance; this.resupply = drop; }
        }
      }
      if (this.resupply) {
        this.holdingForShot = false;
        this._moveToward(dt, this.resupply.pos, engine, true);
        return;
      }
    }
    if (free && this._useFieldPositions(dt,engine,teamIdx,hasEnemy,enemyDist)) return;
    const squadTarget = ordered ? squad.getTarget(this) : null;
    const squadPush = Boolean(ordered && squad.order === 'push' && squadTarget);
    if (squadPush && s.position.distanceToSquared(squadTarget) > 10 ** 2) {
      this.pushing = true;
    }

    if (!pressing && !covering && !squadTarget && hasEnemy && !s.carryingFlag && !s.isSwimming && !(engine.mode?.isRunner?.(s) && s.hp > s.maxHp * .4)) {
      if (this.cover && (!this.cover.obstacle?.alive || this.cover.enemy !== this.targetEnemy || enemyDist > 85 || enemyDist < 8)) {
        this.lastCoverObstacle = this.cover.obstacle;
        this.nextCoverTime = Math.max(this.nextCoverTime, now + 1.8);
        this.cover = null;
      }
      const hurt = s.hp < s.maxHp * .45;
      if (hurt && !this.cover && rethinking && enemyDist > 9 && enemyDist < 80) {
        this.cover = this._findCover(engine, { preferForward: false });
        if (this.cover) this.cover.life = 6.5;
      }
      if (!this.cover && now >= this.nextCoverTime && enemyDist > 14 && enemyDist < 78 && rethinking) {
        const coverChance = Math.max(0.08, (alarm ? 0.55 : this.tactic === 'raider' ? 0.22 : 0.34) + this.skill.coverBonus);
        if (Math.random() < coverChance) {
          this.cover = this._findCover(engine, { preferForward: true });
        }
      }
      if (this.cover && this._updateCover(dt, engine, enemyDist)) return;
    } else {
      this.cover = null;
    }

    const enemyInWater = Boolean(hasEnemy && (this.targetEnemy.isSwimming || (engine.terrain.getWaterLevel() !== null && this.targetEnemy.position.y < engine.terrain.getWaterLevel() + 0.35)));
    const fightingArmor = Boolean(hasEnemy && this.targetEnemy.vehicle?.type === 'tank');
    // Flag runners only break stride for close threats.
    const running = !squadTarget && engine.mode?.isRunner?.(s);
    const engageRange = running ? (s.position.distanceTo(this.objectivePos) < 75 ? 0 : 24) : fightingArmor ? 105 : enemyInWater ? 85 : this.tactic === 'marksman' ? 95 : 72;
    const engagingEnemy = !squadTarget && hasEnemy && enemyDist < engageRange && !s.carryingFlag;
    const searching = !running && !hasEnemy && this.pursuitTime > 0 && !s.carryingFlag;
    const loot = free && !hasEnemy && !mark && this.lootTarget && engine.loot.drops.includes(this.lootTarget);
    const station = free && now < this.postUntil ? this.post : null;
    const formation = free ? this.escort ?? station ?? this.march : null;
    const rawTarget = squadTarget ?? (pressing ? mark.point : loot ? this.lootTarget.pos :
      engagingEnemy ? this.targetEnemy.position : searching ? this.lastSeenPosition :
      free && sighting && !hasEnemy ? sighting.point : formation ?? this.objectivePos);
    const moveTarget = (!formation && !pressing && !loot && !squadTarget && !enemyInWater && !s.carryingFlag)
      ? this._applyFlankOffset(rawTarget, engine.terrain)
      : rawTarget;
    const standOff = pressing ? 9 : loot || (!engagingEnemy && formation) || squadTarget ? 1.5 : engagingEnemy ? (enemyInWater ? 3.5 : fightingArmor ? 24 : this.preferredStandOff) : 2.2;
    const allowWaterPursuit = Boolean(engagingEnemy || searching || s.isSwimming || (squadTarget && engine.player?.isSwimming));
    // Only dedicated snipers / heavy MG bipod / long-range marksmen kneel motionless to aim — frontline troops KEEP PUSHING!
    const wantsStillAim = this.sharpshooter || s.activeWeaponId === 'sniper' ||
      (s.activeWeaponId === 'heavy_mg' && enemyDist > 52) ||
      (this.tactic === 'marksman' && enemyDist > 60);
    this.holdingForShot = !pressing && !squadPush && armed && hasEnemy && wantsStillAim && enemyDist < (running || s.carryingFlag || ordered ? 18 : 150) &&
      !s.isSwimming && s.onGround && s.reloadTimer <= 0 && this.pauseBurstTimer <= 0;
    const suppress = free && !hasEnemy && covering && mark && !pressing && s.reloadTimer <= 0 &&
      gun.kind === 'hitscan' && !gun.antiArmor && s.ammo[gun.id] > gun.magSize * .35 &&
      s.position.distanceToSquared(mark.point) < 120 ** 2;
    const moveInput = this.holdingForShot || suppress ? { x: 0, z: 0, aiming: true, crouch: true, noSlide: true } :
      this._computeMoveInput(dt, moveTarget, engine, standOff, allowWaterPursuit);
    if (!pressing && !this.holdingForShot && engagingEnemy && !fightingArmor && !enemyInWater) {
      this._fightMovement(dt, moveInput, enemyDist, engine);
    }
    // Never let a combat crouch or stop trigger a weird backwards slide on bots!
    if (moveInput.crouch) moveInput.noSlide = true;
    this._move(dt, moveInput, engine);

    if (suppress) {
      this._lookAndFire(dt, mark.point.clone().add(new THREE.Vector3(0, 1, 0)), s.position.distanceTo(mark.point), engine, true);
    } else if (this._shouldShootDrone(enemyDist)) {
      const dr = this.targetDrone;
      const drDist = s.position.distanceTo(dr.position);
      const aimPos = this._droneAimPoint(dr, drDist);
      this._lookAndFire(dt, aimPos, drDist, engine, false, true);
    } else if (hasEnemy && enemyDist < 150) {
      const aimPos = this.targetEnemy.position.clone();
      aimPos.y += this.targetEnemy.getCurrentHeight() * 0.58;
      aimPos.addScaledVector(this.aimNoise, Math.min(1.15, enemyDist / 42) * this._aimSettle());
      if (this.targetEnemy.vehicle?.type === 'tank') aimPos.copy(this.targetEnemy.vehicle.getCenter());

      if (this.holdingForShot || this.pauseBurstTimer > 0 || engagingEnemy || pressing || squadPush || enemyDist < 42) {
        this._lookAndFire(dt, aimPos, enemyDist, engine);
      } else {
        this._facePoint(dt, aimPos, 12);
      }
    } else {
      if (alarm) this._facePoint(dt, alarm.point, 14);
      else if (mark) this._facePoint(dt, mark.point, 10);
      else this._scanSurroundings(dt, engine, moveInput);
    }
  }

  /** Every order to a soldier on foot goes through here. */
  _move(dt, input, engine) {
    if (input.sprint && !this._maySprint(engine)) input = { ...input, sprint: false };
    // The decision covers several frames, but the body has only to move one.
    this.lastInput = { ...input, jump: false };
    this.lastInputLife = this.soldier.spawnGeneration;
    this.soldier.update(this.frameDt ?? dt, input, engine.terrain, engine);
  }

  // Maps can ration sprinting: short bursts for a reason, then a rest that
  // differs by bot, so a squad never breaks into a sprint together.
  _maySprint(engine) {
    const s = this.soldier, rules = engine.terrain.mapDef.npcPackage?.sprint, now = engine.elapsed;
    if (!rules || s.isSwimming) return true;
    if (this.sprintLife !== s.spawnGeneration) {
      this.sprintLife = s.spawnGeneration;
      this.sprintUntil = 0;
      this.nextSprint = now + Math.random() * rules.rest[1];
    }
    if (now < this.sprintUntil) return true;
    const urgent = s.carryingFlag || this.incoming?.until > now;
    if (now < this.nextSprint - (urgent ? rules.urgency : 0)) return false;
    if (!urgent && !this.pushing && engine.terrain.isSheltered(s.position)) return false;
    this.sprintUntil = now + rules.burst;
    this.nextSprint = this.sprintUntil + THREE.MathUtils.randFloat(...rules.rest);
    return true;
  }

  _scanSurroundings(dt, engine, movement) {
    const s = this.soldier;
    if (!(this.scanUntil > engine.elapsed)) {
      this.scanStep = ((this.scanStep ?? s.id) + 1) % 6;
      this.scanUntil = engine.elapsed + .85 + (s.slot % 4) * .16;
      const moving = Math.hypot(movement.x, movement.z) > .1;
      const forward = moving ? Math.atan2(movement.x, movement.z) :
        Math.atan2(this.objectivePos.x - s.position.x, this.objectivePos.z - s.position.z);
      const offsets = [0, 1.15, -.7, 2.55, -1.45, .35];
      this.scanYaw = forward + offsets[this.scanStep] * (s.slot % 2 ? 1 : -1);
      this.scanPitch = 0;
      if (this.scanStep === 2 || this.scanStep === 5) {
        let nearest = 28 ** 2;
        for (const site of engine.terrain.structureSites) for (const door of site.doors) {
          const p = door.outside, d = s.position.distanceToSquared(p);
          if (d < 4 || d >= nearest) continue;
          nearest = d;
          this.scanYaw = Math.atan2(p.x - s.position.x, p.z - s.position.z);
          this.scanPitch = Math.atan2(p.y - s.position.y, Math.sqrt(d));
        }
      }
    }
    s.yaw = this._lerpAngle(s.yaw, this.scanYaw, Math.min(1, dt * 4));
    s.pitch += (this.scanPitch - s.pitch) * Math.min(1, dt * 4);
  }

  _useFieldPositions(dt, engine, slot, fighting, distance) {
    const s = this.soldier, {terrain,elapsed:now} = engine;
    if (s.isSwimming || distance < 10) return false;
    const home = s.team === 'blue' ? -1 : 1;
    // Send a rotating detail from each team to the back rooms. Nearby troops
    // with depleted reserves can break off and resupply regardless of role.
    if (terrain.ridgeHoles.length && !fighting && now >= this.nextMagazine) {
      const w = s.getActiveWeapon();
      const low = (s.reserveAmmo[w.ammoType] ?? 0) < w.magSize;
      const raider = (slot+s.spawnGeneration)%4 === 0;
      const side = raider && slot%8 < 4 ? -home : home;
      const stash = engine.loot.drops.find(d => d.magazine && d.pos.z*side > 0);
      if (stash && (raider || (low && s.position.distanceTo(stash.pos)<110))) {
        if (s.position.distanceTo(stash.pos)<2.3) this.nextMagazine = now+90;
        else {
          this._moveToward(dt,stash.pos,engine,true);
          return true;
        }
      }
    }
    if (this.pit && now >= this.pitUntil) {
      this.pit = null;
      this.nextPit = now+15;
    }
    if (!this.pit && now >= this.nextPit) {
      const guard = terrain.ridgeHoles.length && (this.sharpshooter || slot%6 === 4) &&
        s.position.z*home > 180;
      let best = fighting || this.incoming?.until > now ? 24 : 0;
      if (!best && !guard) return false;
      for (const point of terrain.fightingPositions) {
        if (point.z*home < 0 && !best) continue;
        const d = Math.hypot(point.x-s.position.x,point.z-s.position.z);
        const assigned = guard && point.ridge && point.z*home > 0 && Math.sign(point.x) === (slot%4<2 ? home : -home)
          && Math.abs(point.z) === (slot%3===0 ? 44 : 30)*terrain.mapDef.scale;
        if (d >= best && !assigned) continue;
        if (engine.bots.some(b=>b !== this && b.soldier.alive && b.pit === point)) continue;
        if (!assigned && Math.abs(terrain.getHeight(point.x,point.z)-s.position.y)>5) continue;
        best = d;
        this.pit = point;
        this.pitUntil = now+Math.max(12,d/4+15);
        if (assigned) break;
      }
    }
    if (!this.pit) return false;
    const p = this.pit;
    p.y = terrain.getHeight(p.x,p.z);
    if (Math.hypot(p.x-s.position.x,p.z-s.position.z)>2.1) {
      if (fighting && s.position.distanceTo(p)>24) return false;
      const target = p.ridge && s.position.y < 23 && Math.abs(s.position.x) < 60
        ? new THREE.Vector3(Math.sign(p.x)*95, 6, home*271) : p;
      this._moveToward(dt,target,engine,true);
    } else {
      const peek = (now+s.id)%3 < 1.25 && s.reloadTimer<=0;
      this._move(dt, {x:0,z:0,crouch:!peek,noSlide:true}, engine);
      if (fighting && peek) this._lookAndFire(dt,this.targetEnemy.getEyeWorldPosition(),distance,engine);
      else this._scanSurroundings(dt,engine,{x:-Math.sign(p.x),z:-home});
    }
    return true;
  }

  _findDroneCover(engine) {
    const s = this.soldier;
    const terrain = engine.terrain;
    const threatPos = this.incoming?.until > engine.elapsed
      ? this.incoming.point
      : (s.team === 'blue' ? terrain.redBase : terrain.blueBase);
    const candidates = terrain.obstacles
      .filter((o) => o.alive && !o.fixed && o.bank === undefined && o.height >= 1.05 &&
        ['wall', 'rock', 'crate', 'hulk'].includes(o.kind) &&
        Math.hypot(o.x - s.position.x, o.z - s.position.z) < 42)
      .sort((a, b) =>
        Math.hypot(a.x - s.position.x, a.z - s.position.z) -
        Math.hypot(b.x - s.position.x, b.z - s.position.z));
    const waterY = terrain.getWaterLevel() ?? -Infinity;
    for (const ob of candidates.slice(0, 10)) {
      const awayX = ob.x - threatPos.x;
      const awayZ = ob.z - threatPos.z;
      const awayLen = Math.hypot(awayX, awayZ) || 1;
      const nx = awayX / awayLen, nz = awayZ / awayLen;
      const extent = ob.halfWidth !== undefined
        ? Math.min(ob.halfWidth / Math.max(0.001, Math.abs(nx)), ob.halfDepth / Math.max(0.001, Math.abs(nz)))
        : ob.radius;
      const px = ob.x + nx * (extent + 1.05);
      const pz = ob.z + nz * (extent + 1.05);
      const py = terrain.getStandingHeight(px, pz);
      if (py <= waterY + 0.25) continue;
      const spot = new THREE.Vector3(px, py, pz);
      if (terrain.findHitObstacle(new THREE.Vector3(px, py + 0.65, pz), 0.38)) continue;
      if (terrain.isSheltered(new THREE.Vector3(px, py + 1.5, pz))) continue;
      return { point: spot, obstacle: ob };
    }
    // Fall back to a nearby shell crater if no solid prop cover is within 42m.
    for (const [cx, cz, cr] of terrain.craters?.entries || []) {
      const px = cx / 100, pz = cz / 100;
      if (cr < 180 || Math.hypot(px - s.position.x, pz - s.position.z) > 36) continue;
      const py = terrain.getStandingHeight(px, pz);
      if (py <= waterY + 0.25) continue;
      if (terrain.isSheltered(new THREE.Vector3(px, py + 1.5, pz))) continue;
      return { point: new THREE.Vector3(px, py, pz), obstacle: { alive: true } };
    }
    return null;
  }

  /**
   * Moves a bot operator into nearby cover, then launches a quad FPV drone with the full
   * arm-toss deployment animation (throwTime = 0.42s) and a map-roaming search route.
   */
  _stageAndLaunchQuadDrone(dt, engine, patrolRoute = null, battery = 56) {
    const s = this.soldier;
    const terrain = engine.terrain;
    if (!this._droneCover || !this._droneCover.obstacle?.alive) {
      this._droneCover = this._findDroneCover(engine);
      this._droneCoverTimer = 0;
    }
    if (!this._droneCover) return false;
    const dist = Math.hypot(this._droneCover.point.x - s.position.x, this._droneCover.point.z - s.position.z);
    if (dist > 1.45) {
      if (this._droneCoverTimer >= 4.5) {
        this._droneCover = null;
        this._droneCoverTimer = 0;
        return false;
      }
      this._droneCoverTimer += dt;
      const input = this._computeMoveInput(dt, this._droneCover.point, engine, 0.8);
      this._move(dt, { ...input, crouch: false, sprint: dist > 6, noSlide: true }, engine);
      if (input.x || input.z) s.yaw = this._lerpAngle(s.yaw, Math.atan2(input.x, input.z), Math.min(1, dt * 8));
      return false;
    }
    if (terrain.isSheltered(s.getEyeWorldPosition())) {
      this._droneCover = null;
      return false;
    }
    const enemyBase = s.team === 'blue' ? terrain.redBase : terrain.blueBase;
    const aimGoal = patrolRoute ? patrolRoute.points[patrolRoute.index] : enemyBase;
    const yaw = Math.atan2(aimGoal.x - s.position.x, aimGoal.z - s.position.z);
    s.yaw = yaw;
    const drone = engine.drones.launchDrone(s, yaw, .25, true);
    this._droneCover = null;
    this._droneCoverTimer = 0;
    if (!drone) return false;
    // Play the exact same hand-toss deployment animation as the player!
    drone.throwTime = 0.42;
    drone.underRoof = Boolean(terrain.mapDef.underground || terrain.isSheltered(s.position));
    drone.position.copy(s.getEyeWorldPosition());
    drone.position.y -= 0.25;
    drone.patrol = patrolRoute ?? createDroneSearchRoute(s, engine);
    drone.battery = drone.maxBattery = battery;
    this._move(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false, noSlide: true }, engine);
    return true;
  }

  _patrolWithDrone(dt, engine) {
    const s = this.soldier, patrol = this.patrol;
    const goal = advancePatrol(patrol, s.position, engine.elapsed);
    const moved = !patrol.lastLaunch || patrol.lastLaunch.distanceToSquared(s.position) > 7 ** 2;
    if (this.droneLaunchCooldown <= 0 && moved && !patrol.rally && s.onGround && !s.isSwimming) {
      const active = engine.drones.drones.filter(d => d.alive && d.isBotControlled && d.team === s.team);
      const limit = engine.teamSize >= 16 ? 2 : 1;
      if (active.length < limit) {
        const route = createDroneSearchRoute(s, engine);
        const launched = this._stageAndLaunchQuadDrone(dt, engine, route, 58);
        if (launched) {
          patrol.lastLaunch = s.position.clone();
          this.droneLaunchCooldown = engine.selectedModeId === 'hardcore' ? 12 : 20;
          return;
        }
        if (this._droneCover) return;
        this.droneLaunchCooldown = 1;
      } else {
        this.droneLaunchCooldown = 1;
      }
    }
    const input = this._computeMoveInput(dt, goal, engine, 1.5);
    // Upright tactical movement (no 90-deg horizontal plank crawl!)
    this._move(dt, { ...input, crouch: false, sprint: false, noSlide: true }, engine);
    this._scanSurroundings(dt, engine, input);
  }

  _updateInHelicopter(dt, engine) {
    const s = this.soldier;
    const heli = s.vehicle;
    s.update(this.frameDt ?? dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, engine.terrain, engine);

    const hpFrac = heli.hp / Math.max(1, heli.maxHp);
    const recentHit = (engine.elapsed - (heli.lastDamagedAt ?? -999)) < 3.5;
    const heavyBurst = recentHit && (heli.recentDamage || 0) > 95;

    // Flares only matter against a missile in the air, so save them for one.
    if (heli.incomingMissile && heli.flareCooldown <= 0) heli.deployFlares(engine);

    // Retreat to home airfield when damaged; return to combat once patched up!
    if (hpFrac < 0.55 || (hpFrac < 0.75 && heavyBurst)) {
      this.heliRetreating = true;
    } else if (this.heliRetreating && hpFrac >= 0.85) {
      this.heliRetreating = false;
    }

    const home = engine.terrain.airfields[s.team];
    const homePos = home?.spawn ?? (s.team === 'blue' ? engine.terrain.blueBase : engine.terrain.redBase);

    // Stay above the steepest angle that each enemy tank's guns can reach.
    let tankSafeAlt = 0;
    let inTankSights = false;
    const groundY = heli.position.y - heli.altitudeAGL;
    let nearestEnemyTank = null;
    let nearestTankDist = 225;
    for (const v of engine.vehicles) {
      if (v.type !== 'tank' || !v.alive) continue;
      const occTeam = v.getOccupiedTeam?.() ?? v.occupants?.[0]?.team;
      if (!occTeam || occTeam === s.team) continue;
      const hd = Math.hypot(v.position.x - heli.position.x, v.position.z - heli.position.z);
      if (hd < nearestTankDist) {
        nearestTankDist = hd;
        nearestEnemyTank = v;
      }
      // Start the climb well before the tank comes into range.
      if (hd < 265) {
        const toHeliYaw = Math.atan2(heli.position.x - v.position.x, heli.position.z - v.position.z);
        const aimDelta = Math.abs(Math.atan2(Math.sin(toHeliYaw - v.turretYaw), Math.cos(toHeliYaw - v.turretYaw)));
        // A tank parked nose-up on a slope reaches higher, and one on a hill starts higher.
        const hullUp = this._tankUp.set(0, 1, 0).applyQuaternion(v.mesh.quaternion);
        const tilt = -(hullUp.x * Math.sin(toHeliYaw) + hullUp.z * Math.cos(toHeliYaw));
        const reach = MAX_ELEVATION + THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(tilt, -1, 1)), -.1, .3);
        const turretBonus = aimDelta < 0.6 ? 16 : 0;
        const needed = v.position.y - groundY + hd * Math.tan(reach + .08) + 24 + turretBonus;
        tankSafeAlt = Math.max(tankSafeAlt, Math.min(155, Math.max(72, needed)));
        if (aimDelta < .6 && Math.atan2(heli.position.y - v.position.y, hd) < reach + .04) inTankSights = true;
      }
    }

    // Prioritize high-value standoff targets (enemy helis, enemy tanks, AA trucks, or spotted enemies)
    let combatTarget = this.targetEnemy?.alive ? this.targetEnemy : null;
    if (!combatTarget || (!combatTarget.vehicle && nearestEnemyTank)) {
      let bestAir = null, bestAirDist = 240;
      for (const v of engine.vehicles) {
        if (!v.alive || v === heli) continue;
        const occTeam = v.getOccupiedTeam?.() ?? v.occupants?.[0]?.team;
        if (!occTeam || occTeam === s.team) continue;
        const d = heli.position.distanceTo(v.position);
        if (v.type === 'helicopter' && d < bestAirDist) {
          bestAirDist = d;
          bestAir = v.occupants.find(o => o && o.alive) ?? null;
        }
      }
      if (bestAir) combatTarget = bestAir;
      else if (nearestEnemyTank?.occupants?.[0]?.alive) combatTarget = nearestEnemyTank.occupants[0];
    }

    this.heliOrbitPhase += dt * (this.heliRetreating ? 0.25 : 0.42);

    if (this.heliRetreating) {
      const dx = homePos.x - heli.position.x;
      const dz = homePos.z - heli.position.z;
      const homeDist = Math.hypot(dx, dz);
      const desiredYaw = Math.atan2(dx, dz);
      heli.targetYaw = this._lerpAngle(heli.targetYaw, desiredYaw, Math.min(1, dt * 3.4));
      heli.targetPitch = homeDist > 30 ? 0.14 : 0.0;
      // Climb high while breaking contact from tanks/AA, then descend onto home pad to repair!
      const retreatAlt = homeDist < 24 ? 0.5 : Math.max(96, tankSafeAlt + 12);
      const lift = heli.altitudeAGL < retreatAlt - 3 ? 1 : heli.altitudeAGL > retreatAlt + 4 ? -0.85 : 0;
      const fwd = homeDist < 12 ? 0 : homeDist < 30 ? 0.42 : 1.0;
      heli.setFlightInput(fwd, 0, lift);
      return;
    }

    // Bold standoff combat positioning: hold 82-108m horizontal standoff, strafe-orbiting with nose on target!
    const focusPos = combatTarget?.alive ? (combatTarget.vehicle?.position ?? combatTarget.position) : this.objectivePos;
    const toTargetX = focusPos.x - heli.position.x;
    const toTargetZ = focusPos.z - heli.position.z;
    const horizDist = Math.hypot(toTargetX, toTargetZ) || 1;
    const bearingToTarget = Math.atan2(toTargetX, toTargetZ);

    const standoffMin = combatTarget?.vehicle?.type === 'tank' ? 88 : 80;
    const standoffMax = combatTarget?.vehicle?.type === 'tank' ? 128 : 118;
    const strafeDir = (s.slot % 2 ? 1 : -1) * (Math.sin(this.heliOrbitPhase * 0.45) >= -0.35 ? 1 : -1);

    let fwdInput = 0.72;
    let strafeInput = 0;
    let desiredYaw = bearingToTarget;

    if (combatTarget?.alive && horizDist <= standoffMax + 35) {
      // Face the target boldly while strafing laterally around standoff distance so weapons stay on target!
      desiredYaw = bearingToTarget;
      if (horizDist < standoffMin) {
        fwdInput = -0.68; // Backpedal boldly out of close-range tank/infantry danger!
        strafeInput = strafeDir * 0.82;
      } else if (horizDist > standoffMax) {
        fwdInput = 0.86;
        strafeInput = strafeDir * 0.45;
      } else {
        fwdInput = 0.12;
        strafeInput = strafeDir * 0.92;
      }
    } else {
      // Advance boldly toward the midfield/objective along a wide sweeping arc
      const goalX = focusPos.x + Math.sin(this.heliOrbitPhase) * 68;
      const goalZ = focusPos.z + Math.cos(this.heliOrbitPhase) * 68;
      desiredYaw = Math.atan2(goalX - heli.position.x, goalZ - heli.position.z);
      fwdInput = 0.92;
      strafeInput = 0;
    }

    // Under fire, slide sideways at full speed and change direction every so often.
    const fatigue = this.fatigue;
    const evading = fatigue < .5 && (heli.incomingMissile || inTankSights || recentHit);
    if (evading) {
      strafeInput = Math.sin(engine.elapsed * 1.9 + s.slot) >= 0 ? 1 : -1;
      fwdInput = Math.min(fwdInput, inTankSights ? 0 : .3);
    }

    heli.targetYaw = this._lerpAngle(heli.targetYaw, desiredYaw, Math.min(1, dt * 3.0));
    heli.targetPitch = fwdInput > 0.4 ? 0.08 : fwdInput < -0.2 ? -0.14 : 0.02;

    // Hold a safe height, and go higher over enemy tanks or after taking hits.
    const baseStandoffAlt = combatTarget?.vehicle?.type === 'helicopter'
      ? Math.max(68, (combatTarget.vehicle.altitudeAGL || 45) + 12)
      : 66;
    const desiredAlt = Math.max(baseStandoffAlt, tankSafeAlt) + (recentHit ? 12 : 0);
    const lift = heli.altitudeAGL < desiredAlt - 4 ? 1 : heli.altitudeAGL > desiredAlt + 8 ? -0.65 : 0;
    heli.setFlightInput(fwdInput, strafeInput, lift);

    // Bold standoff weapons employment!
    if (combatTarget && combatTarget.alive) {
      // Against men on foot the first rounds land wide and walk in, and the gun rests between bursts.
      const onFoot = !combatTarget.vehicle;
      if (this._laidOn !== combatTarget) { this._laidOn = combatTarget; this._layTime = 0; }
      this._layTime += dt;
      const stray = onFoot ? 1 + .5 / (1 + this._layTime) : 1;
      const bursting = !onFoot || (engine.elapsed + s.slot * .37) % 2.6 < 2.2 - fatigue * 1.2;
      const aimPos = (combatTarget.vehicle ? combatTarget.vehicle.getCenter() : combatTarget.position.clone())
        .addScaledVector(this.aimNoise, Math.max(1.2, horizDist * 0.022) * stray);
      if (!combatTarget.vehicle) aimPos.y += 1.0;
      const dist = heli.position.distanceTo(aimPos);
      if (heli.altitudeAGL > 12) {
        // Engage enemy aircraft with built-in AAMs!
        if (combatTarget.vehicle?.type === 'helicopter' && dist < 260 && heli.stores.totalAamAmmo > 0 && Math.random() < dt * 1.1) {
          heli.stores.fireAAM(engine, aimPos);
        }
        // Focused minigun standoff bursts
        if (dist < 205 && bursting && Math.random() < 0.88) {
          heli.fireMinigun(dt, engine, aimPos);
        }
        // Bold rocket / missile / HARM standoff salvos
        if (dist < 230 && Math.random() < dt * 1.15 * (1 - fatigue * .6)) {
          const drop = horizDist < 28 && combatTarget.vehicle?.type !== 'helicopter' && tankSafeAlt === 0;
          const candidates = heli.stores.loadout.filter((id) =>
            heli.stores.ammo[id] > 0 && (drop
              ? (id === 'bombs' || id === 'napalm')
              : (id === 'rockets' || id === 'strafe_rockets' || id === 'missiles' || id === 'harm'))
          );
          if (candidates.length) {
            heli.stores.fire(engine, aimPos, candidates[Math.floor(Math.random() * candidates.length)]);
          }
        }
      }
    } else if (this.targetDrone?.alive && heli.altitudeAGL > 12) {
      const dr = this.targetDrone;
      const drDist = heli.position.distanceTo(dr.position);
      const aimPos = this._droneAimPoint(dr, drDist);
      if (drDist < 240 && heli.stores.totalAamAmmo > 0 && (dr.kind === 'delta_kamikaze' || dr.kind === 'hex_fpv') && Math.random() < dt * 0.9) {
        heli.stores.fireAAM(engine, aimPos);
      }
      if (drDist < 210 && Math.random() < 0.85) {
        heli.fireMinigun(dt, engine, aimPos);
      }
    }
  }

  _updateInAATruck(dt, engine) {
    const s = this.soldier;
    const aa = s.vehicle;
    if (aa.drownTime > 1.6) {
      this._leaveVehicle(aa, engine);
      return;
    }
    s.update(this.frameDt ?? dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, engine.terrain, engine);

    // Find any airborne enemy-occupied helicopter with direct LOS!
    let enemyAirPos = null;
    let bestD = aa.lockRange;
    const turretOrigin = aa.getTurretEyePos(new THREE.Vector3());
    for (const v of engine.vehicles) {
      if (v.type !== 'helicopter' || !v.alive) continue;
      const occTeam = v.getOccupiedTeam();
      if (!occTeam || occTeam === s.team || v.altitudeAGL < 4) continue;
      const center = v.getCenter();
      const d = turretOrigin.distanceTo(center);
      if (d < bestD && aa.hasDirectLOS(turretOrigin, center, engine.terrain)) {
        bestD = d;
        enemyAirPos = center;
      }
    }

    if (s.seatIndex === 0) {
      // Truck Driver: move AA truck out to an open midfield overlook, then switch to the launcher seat if empty!
      const spot = aa.hp < aa.maxHp * .5 ? aa.spawnPos : s.team === 'blue' ? new THREE.Vector3(-28, 0, -55) : new THREE.Vector3(28, 0, 55);
      const dx = spot.x - aa.position.x;
      const dz = spot.z - aa.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 14) {
        // Parked: man the launcher, or rejoin the infantry if it already has a crew.
        aa.setDriveInput(0, 0, true);
        if (!aa.occupants[1]) aa.switchSeat(s);
        else this._leaveVehicle(aa, engine);
      } else {
        let diff = Math.atan2(dx, dz) - aa.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this._driveWithRecovery(aa, dt, .59, THREE.MathUtils.clamp(diff * 1.4, -1, 1));
      }
    } else {
      // SAM operator: tracks enemy helicopters with direct LOS and fires once locked!
      const targetPos = enemyAirPos;

      if (targetPos) {
        const to = new THREE.Vector3().subVectors(targetPos, turretOrigin);
        const yaw = Math.atan2(to.x, to.z);
        const pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
        aa.setTurretAim(yaw, pitch);

        if (aa.lockTimer >= aa.lockRequired) {
          aa.fireAA(engine);
        }
      } else {
        // Slowly scan the skies, and rejoin the fight when nothing is flying.
        this.quietSky = this._enemyAirborne(engine) ? 0 : (this.quietSky ?? 0) + dt;
        if (this.quietSky > 12) {
          this.quietSky = 0;
          this._leaveVehicle(aa, engine);
          return;
        }
        aa.setTurretAim(aa.turretYaw + dt * 0.5, 0.35);
      }
    }
  }

  _leaveVehicle(vehicle, engine) {
    this._driveRecovery = null;
    vehicle.removeOccupant(this.soldier, engine);
    this.vehicleSkipTimer = 20;
  }

  _enemyAirborne(engine) {
    return engine.vehicles.some(v => v.type === 'helicopter' && v.alive && v.occupants.some(o => o && o.team !== this.soldier.team));
  }

  _pickGunboatTarget(boat, engine, maxGroundRange) {
    const s = this.soldier;
    const origin = boat.getCenter();
    let bestPos = null;
    let bestScore = Infinity;

    // 1. Air defense: actively engage enemy helicopters & drones overhead!
    for (const v of engine.vehicles) {
      if (!v.alive || v === boat || v.type !== 'helicopter') continue;
      const occTeam = v.getOccupiedTeam?.();
      if (!occTeam || occTeam === s.team) continue;
      const c = v.getCenter();
      const d = origin.distanceTo(c);
      if (d < 275 && engine.terrain.hasLineOfSight(origin, c)) {
        const score = d * 0.55;
        if (score < bestScore) {
          bestScore = score;
          bestPos = c.clone();
        }
      }
    }
    if (engine.drones?.drones?.length) {
      for (const dr of engine.drones.drones) {
        if (!dr.alive || dr.team === s.team) continue;
        const d = origin.distanceTo(dr.position);
        if (d < 235 && engine.terrain.hasLineOfSight(origin, dr.position)) {
          const score = d * 0.52;
          if (score < bestScore) {
            bestScore = score;
            bestPos = dr.position.clone();
          }
        }
      }
    }
    // 2. Enemy boats, vehicles & infantry along the river and banks
    if (!bestPos) {
      for (const v of engine.vehicles) {
        if (!v.alive || v === boat) continue;
        const occTeam = v.getOccupiedTeam?.();
        if (!occTeam || occTeam === s.team) continue;
        const c = v.getCenter();
        const d = origin.distanceTo(c);
        if (d < maxGroundRange + 35 && engine.terrain.hasLineOfSight(origin, c)) {
          const score = d * 0.8;
          if (score < bestScore) {
            bestScore = score;
            bestPos = c.clone();
          }
        }
      }
    }
    if (!bestPos && this.targetEnemy && this.targetEnemy.alive) {
      const d = boat.position.distanceTo(this.targetEnemy.position);
      if (d < maxGroundRange) {
        bestPos = this.targetEnemy.position.clone();
        bestPos.y += 1.0;
      }
    }
    return bestPos;
  }

  _updateInGunboat(dt, engine) {
    const s = this.soldier;
    const boat = s.vehicle;
    s.update(this.frameDt ?? dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, engine.terrain, engine);

    if (s.seatIndex === 0) {
      // Patrol back and forth along the navigable river channel!
      const limit = 110 * (engine.terrain.mapDef.scale ?? 1);
      const reach = boat.hp < boat.maxHp * .5 ? -.22 : .65;
      if (boat.position.z > (s.team === 'blue' ? limit * reach : limit)) this.boatDir = -1;
      if (boat.position.z < (s.team === 'red' ? -limit * reach : -limit)) this.boatDir = 1;

      const lookAheadZ = boat.position.z + this.boatDir * 28;
      const riverFn = engine.terrain.mapDef.riverCenterX;
      const targetX = typeof riverFn === 'function' ? riverFn(lookAheadZ) : boat.position.x;

      const waypoint = engine.terrain.mapDef.npcPackage?.gunboatWaypoint?.(boat, lookAheadZ);
      const dx = (waypoint?.x ?? targetX) - boat.position.x;
      const dz = (waypoint?.z ?? lookAheadZ) - boat.position.z;
      let diff = Math.atan2(dx, dz) - boat.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      this._driveWithRecovery(boat, dt, .62, THREE.MathUtils.clamp(diff * 1.6, -1, 1));

      // Helmsman fires the Bow Twin .50-Cal Gun at air threats AND shore targets!
      const aimPos = this._pickGunboatTarget(boat, engine, 155);
      if (aimPos) {
        aimPos.addScaledVector(this.aimNoise, Math.max(.85, boat.position.distanceTo(aimPos) * .024));
        const to = aimPos.clone().sub(boat.position);
        s.yaw = Math.atan2(to.x, to.z);
        s.pitch = Math.atan2(to.y, Math.max(1, Math.hypot(to.x, to.z)));
        boat.fireBoatGun(0, aimPos, engine);
      } else {
        s.yaw = boat.yaw;
        s.pitch = 0;
      }
    } else {
      // Aft 360° Turret Gunner actively defends against helicopters, drones, boats & shore infantry!
      const aimPos = this._pickGunboatTarget(boat, engine, 175);
      if (aimPos) {
        aimPos.addScaledVector(this.aimNoise, Math.max(.8, boat.position.distanceTo(aimPos) * .024));
        const to = aimPos.clone().sub(s.position);
        s.yaw = this._lerpAngle(s.yaw, Math.atan2(to.x, to.z), Math.min(1, dt * 8));
        s.pitch = Math.atan2(to.y, Math.max(1, Math.hypot(to.x, to.z)));
        boat.fireBoatGun(1, aimPos, engine);
      } else {
        s.yaw += dt * 0.9;
        s.pitch = 0.25;
      }
    }
  }

  _updateInJeep(dt, engine) {
    const s = this.soldier;
    const jeep = s.vehicle;
    if (jeep.drownTime > 1.6) {
      this._leaveVehicle(jeep, engine);
      return;
    }
    s.update(this.frameDt ?? dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, engine.terrain, engine);

    if (s.seatIndex === 0) {
      const damaged = jeep.hp < jeep.maxHp * .45;
      const goal = damaged ? jeep.spawnPos : this.objectivePos;
      const dist = Math.hypot(goal.x - jeep.position.x, goal.z - jeep.position.z);
      const rawVec = this._groundDriveVector(jeep, goal, engine.terrain);
      const { vec: toObj, tankBlocked } = this._applyVehicleRepulsion(jeep, rawVec, engine);
      const playerInBack = jeep.occupants.some((o, idx) => idx > 0 && o && o.isPlayer);
      if (!damaged && this.targetEnemy?.alive && s.position.distanceToSquared(this.targetEnemy.position) < 52 ** 2) {
        jeep.setDriveInput(0, 0, true);
        if (Math.abs(jeep.speed) < 1 && !jeep.occupants[1]) this._leaveVehicle(jeep, engine);
        return;
      }
      if (dist < 12 && !playerInBack) {
        jeep.removeOccupant(s, engine);
        return;
      }
      const desired = Math.atan2(toObj.x, toObj.z);
      const terrain = engine.terrain;
      const clearance = heading => {
        for (const d of [3, 6, 9, 12]) {
          const x = jeep.position.x + Math.sin(heading) * d, z = jeep.position.z + Math.cos(heading) * d;
          const y = terrain.getVehicleHeight(x, z);
          if (terrain.isInfantryBlocked(x, y + .4, z, 1.6) || y < (terrain.getWaterLevel() ?? -Infinity)) return d;
        }
        return 15;
      };
      let heading = desired, room = clearance(desired);
      if (room < 15) {
        for (const offset of [.55, -.55, 1.05, -1.05, 1.55, -1.55]) {
          const available = clearance(desired + offset);
          if (available > room) { heading = desired + offset; room = available; }
          if (room === 15) break;
        }
      }
      const diff = Math.atan2(Math.sin(heading - jeep.yaw), Math.cos(heading - jeep.yaw));
      const throttle = tankBlocked || room < 9 || Math.abs(diff) > 1 || dist < 14 ? .35 : .7;
      this._driveWithRecovery(jeep, dt, throttle, THREE.MathUtils.clamp(diff * 1.55, -1, 1));
      if (this._driveRecovery.stalls >= 2) this._leaveVehicle(jeep, engine);
    } else {
      const hasEnemy = this.targetEnemy && this.targetEnemy.alive;
      if (hasEnemy && s.position.distanceTo(this.targetEnemy.position) < 85) {
        const aimPos = this.targetEnemy.position.clone().addScaledVector(this.aimNoise, 0.85);
        aimPos.y += 1.0;
        jeep.setTurretAim(aimPos);
        const origin = jeep.getTurretEyePos();
        const direction = aimPos.clone().sub(origin);
        const distance = direction.length();
        if (distance > 0 && !engine.terrain.traceCover(origin, direction.divideScalar(distance), distance)) {
          const turret = jeep.turretPitchGroup.getWorldDirection(new THREE.Vector3());
          if (turret.dot(direction) > 0.98) jeep.fireMountedGun(s, engine);
        }
      }
      if (!jeep.occupants[0] && !jeep.occupants.some((o) => o && o.isPlayer) && Math.random() < dt * 0.4) {
        jeep.removeOccupant(s, engine);
      }
    }
  }

  _updateInTank(dt, engine) {
    const s = this.soldier;
    const tank = s.vehicle;
    if (tank.drownTime > 1.6) {
      this._leaveVehicle(tank, engine);
      return;
    }
    s.update(this.frameDt ?? dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, engine.terrain, engine);

    // Favor clear opposing rim shots while retaining close defense.
    const armorRange = 400;
    let enemyTank = null, tankRange = armorRange;
    const sight = tank.getCenter();
    sight.y += .9;
    const tactics = engine.terrain.mapDef.npcPackage;
    let bestScore = Infinity;
    for (const v of engine.vehicles) {
      if (v.type !== 'tank' || !v.alive || !v.occupants[0]?.alive || v.occupants[0].team === s.team) continue;
      const range = tank.position.distanceTo(v.position);
      const score = tactics?.tankTargetScore?.(tank, v, range) ?? range;
      if (range >= armorRange || score >= bestScore || !engine.terrain.hasLineOfSight(sight,v.getCenter())) continue;
      enemyTank = v;
      tankRange = range;
      bestScore = score;
    }
    const goal = enemyTank && tank.position.distanceTo(enemyTank.position) < 150
      ? enemyTank.position
      : this.targetEnemy?.alive && tank.position.distanceTo(this.targetEnemy.position) < 90
        ? this.targetEnemy.position
        : this.objectivePos;

    const route = tactics?.tankDriveVector?.(tank, engine.terrain);
    const { x: dx, z: dz } = route ?? this._groundDriveVector(tank, goal, engine.terrain);
    const distance = Math.hypot(dx, dz);
    const targetHeading = Math.atan2(dx, dz);
    const water = engine.terrain.getWaterLevel() ?? -Infinity;
    const side = s.slot % 2 === 0 ? 1 : -1;
    let steer = 0;
    let throttle = 0;

    const damaged = tank.hp < tank.maxHp * .55;
    const infantryRange = this.targetEnemy?.alive ? tank.position.distanceTo(this.targetEnemy.position) : Infinity;
    const hold = route ? distance <= 12 : tankRange < (damaged ? 125 : 96) || infantryRange < (damaged ? 100 : 70);

    const vehicleBlocked = (px, pz) => engine.vehicles.some((v) => {
      if (v === tank || !v.alive || Math.abs(v.position.y - tank.position.y) > 4) return false;
      const r = v.hitRadius + 2.8;
      if (Math.hypot(v.position.x - px, v.position.z - pz) < r) return true;
      return false;
    });

    if (hold) {
      if (enemyTank && tankRange < (damaged ? 58 : 42)) {
        const away = Math.atan2(tank.position.x - enemyTank.position.x, tank.position.z - enemyTank.position.z);
        const reverse = Math.cos(away - tank.yaw) < 0;
        const angle = away - tank.yaw + (reverse ? Math.PI : 0);
        steer = THREE.MathUtils.clamp(Math.atan2(Math.sin(angle), Math.cos(angle)) * 2, -1, 1);
        const sign = reverse ? -1 : 1;
        const x = tank.position.x + sign * Math.sin(tank.yaw) * 7;
        const z = tank.position.z + sign * Math.cos(tank.yaw) * 7;
        const y = engine.terrain.getHeight(x, z);
        if (Math.cos(angle) > .65 && y > water - .5 && !vehicleBlocked(x, z) &&
          !engine.terrain.findHitObstacle(new THREE.Vector3(x, y + 1, z), 2)) throttle = sign * .8;
      }
    } else if (distance > 12) {
      const sgn = this._driveRecovery?.turn ?? side;
      let foundRoute = false;
      for (const offset of [0, 0.45 * sgn, -0.45 * sgn, 0.9 * sgn, -0.9 * sgn, 1.35 * sgn, -1.35 * sgn, 1.85 * sgn, -1.85 * sgn]) {
        const look = targetHeading + offset;
        const probeDist = Math.min(distance, 7.5);
        const px = tank.position.x + Math.sin(look) * probeDist;
        const pz = tank.position.z + Math.cos(look) * probeDist;
        const floor = engine.terrain.getHeight(px, pz);
        const probe = new THREE.Vector3(px, floor + 0.9, pz);
        if (floor < water - 0.6 || engine.terrain.findHitObstacle(probe, 1.65) || vehicleBlocked(px, pz)) continue;
        const delta = Math.atan2(Math.sin(look - tank.yaw), Math.cos(look - tank.yaw));
        steer = THREE.MathUtils.clamp(delta * 2.1, -1, 1);
        throttle = Math.abs(delta) < 1.15 ? Math.min(damaged ? .55 : .8, Math.max(.45, distance / 18)) : 0.2;
        foundRoute = true;
        break;
      }
      if (!foundRoute) {
        // Turn and back out instead of freezing dead in place!
        throttle = -0.7;
        steer = sgn;
      }
    }
    if ((hold && !throttle) || distance <= 12) {
      this._driveRecovery = null;
      tank.setDriveInput(0, steer, true);
    } else {
      this._driveWithRecovery(tank, dt, throttle, steer);
    }

    // Don't keep tracking a previously spotted tank through cover.
    const targetUnit = enemyTank?.occupants[0] ??
      (this.targetEnemy?.vehicle?.type === 'tank' ? null : this.targetEnemy);
    if (!targetUnit?.alive && this.targetDrone?.alive) {
      const dr = this.targetDrone;
      const drDist = tank.position.distanceTo(dr.position);
      if (drDist < 135 && tank.machineGunCooldown <= 0) {
        const aimPos = this._droneAimPoint(dr, drDist);
        tank.aimAtDirection(aimPos.clone().sub(tank.getCenter()));
        tank.fireMachineGun(engine, aimPos);
        return;
      }
    }
    if (!targetUnit?.alive) {
      tank.setTurretAim(tank.yaw + Math.sin(engine.elapsed * .7 + s.id) * .85, -0.06);
      return;
    }
    const enemy = targetUnit;
    const point = enemy.vehicle?.getCenter() ?? enemy.getEyeWorldPosition();
    if (!enemy.vehicle) point.y -= 0.55;
    const dir = point.clone().sub(tank.getCenter());
    const range = dir.length();
    if (!tank.aimAtDirection(dir)) return;
    const turn = tank.targetTurretYaw - tank.turretYaw;
    const angle = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (Math.abs(angle) > 0.16 || range > (enemyTank ? armorRange : 165) || range < 2) return;

    // Crews have to spot, lay and range a man on foot; armour is a bigger mark.
    const soft = !enemy.vehicle;
    if (this._laidOn !== enemy) { this._laidOn = enemy; this._layTime = 0; }
    this._layTime += dt;
    if (soft && this._layTime < (.35 + range / 120) * (1 + this.fatigue * 2)) return;
    const shootShell = tank.cannonCooldown <= 0 && (enemy.vehicle || range >= 14) && Math.random() < dt * (soft ? 2.4 : 7);
    const burst = !soft || (this._layTime + this.soldier.id * .37) % 2.4 < 1.35;
    const shootMG = tank.machineGunCooldown <= 0 && enemy.vehicle?.type !== 'tank' && range < 140 && burst && Math.random() < dt * 15;
    if (!shootShell && !shootMG) return;
    const origin = sight;
    const shot = point.clone().sub(origin);
    const length = shot.length();
    if (engine.terrain.traceCover(origin, shot.divideScalar(length), length, { nearStep: 0.5, step: 2 })) return;
    const stray = soft ? Math.max(.35, range * .022 / (1 + this._layTime * .16)) : .36;
    if (shootShell) tank.fireCannon(engine, soft ? point.clone().addScaledVector(this.aimNoise, stray * 2.2) : point);
    if (shootMG) tank.fireMachineGun(engine, point.addScaledVector(this.aimNoise, stray));
  }

  _driveWithRecovery(vehicle, dt, throttle, steer, blocked = false) {
    const p = vehicle.position;
    if (this._driveRecovery?.vehicle !== vehicle) {
      this._driveRecovery = { vehicle, x: p.x, z: p.z, window: 0, time: 0, stalls: 0,
        turn: this.soldier.slot % 2 ? -1 : 1, throttle: 0 };
    }
    const state = this._driveRecovery;
    if (state.time > 0) {
      state.time = Math.max(0, state.time - dt);
      vehicle.setDriveInput(state.throttle, state.turn, false);
      return;
    }
    state.window += dt;
    if (state.window >= 1.2) {
      const moved = Math.hypot(p.x - state.x, p.z - state.z);
      state.x = p.x;
      state.z = p.z;
      state.window = 0;
      if (Math.abs(throttle) > .12 && moved < .85) {
        state.stalls++;
        state.turn *= -1;
        state.throttle = vehicle.type === 'jeep' ? .48 : throttle > 0 ? -1 : 1;
        state.time = 1.45;
        vehicle.setDriveInput(state.throttle, state.turn, false);
        return;
      }
      if (moved >= .85) state.stalls = 0;
    }
    vehicle.setDriveInput(blocked ? 0 : throttle, steer, blocked);
  }

  _groundDriveVector(vehicle, goal, terrain) {
    const dz = goal.z - vehicle.position.z;
    if (Math.abs(dz) > 26) {
      const lookZ = vehicle.position.z + Math.sign(dz) * 18;
      const lane = terrain.groundLaneX(lookZ);
      if (lane !== null) return { x: lane - vehicle.position.x, z: lookZ - vehicle.position.z };
    }
    return { x: goal.x - vehicle.position.x, z: dz };
  }

  /**
   * Steers light ground vehicles (jeeps / AA trucks) cleanly around nearby tanks & vehicles
   * with strong tank repulsion + flank-bypass tangent so they never jam against tanks at base!
   */
  _applyVehicleRepulsion(vehicle, driveVec, engine) {
    const len = Math.hypot(driveVec.x, driveVec.z) || 1;
    let dx = driveVec.x / len;
    let dz = driveVec.z / len;
    let repX = 0;
    let repZ = 0;
    let tankBlocked = false;
    const fwdX = Math.sin(vehicle.yaw);
    const fwdZ = Math.cos(vehicle.yaw);

    for (const other of engine.vehicles) {
      if (other === vehicle || !other.alive || other.type === 'helicopter' || other.type === 'gunboat') continue;
      if (Math.abs(other.position.y - vehicle.position.y) > 4.5) continue;
      const awayX = vehicle.position.x - other.position.x;
      const awayZ = vehicle.position.z - other.position.z;
      const d = Math.hypot(awayX, awayZ);
      const isTank = other.type === 'tank';
      const repelRadius = isTank ? 18.5 : 11.5;
      if (d >= repelRadius || d < 0.01) continue;

      const nx = awayX / d;
      const nz = awayZ / d;
      const t = (repelRadius - d) / repelRadius;
      const weight = (isTank ? 3.4 : 1.6) * t * (0.45 + t);
      repX += nx * weight;
      repZ += nz * weight;

      // Add a consistent flank-bypass tangent around the outer side of the tank so the jeep swings around it!
      const sideSign = Math.abs(awayX) > 0.5 ? Math.sign(awayX) : (vehicle.position.x >= 0 ? 1 : -1);
      const tx = -nz * sideSign;
      const tz = nx * sideSign;
      // Ensure tangent keeps making forward progress along desired route rather than looping backward
      const tangentSign = (tx * dx + tz * dz) >= -0.15 ? 1 : -1;
      repX += tx * tangentSign * weight * 0.85;
      repZ += tz * tangentSign * weight * 0.85;

      // If bumper-to-bumper directly behind/against a tank, back out and turn wide!
      const forwardDot = (-nx * fwdX) + (-nz * fwdZ);
      if (isTank && d < 7.4 && forwardDot > 0.45) {
        tankBlocked = true;
      }
    }

    dx += repX;
    dz += repZ;
    return { vec: { x: dx, z: dz }, tankBlocked };
  }

  /** The bot that should walk to its team's empty helicopter and fly it. */
  _pilotFor(heli, engine) {
    if (!heli.alive || heli.stalled || heli.occupants[0] || heli.hasEnemyOccupant(heli.team)) return null;
    if (engine.loadoutHelicopter === heli) return null;
    // A human near the pad may want the first one, so give them the chance.
    const humans = engine.soldiers.filter(s => s.isPlayer && s.team === heli.team);
    if (humans.length && (heli.padSlot ?? 0) === 0 && (engine.elapsed < 10 ||
        humans.some(s => s.alive && !s.vehicle && !s.activeDrone && s.position.distanceTo(heli.position) < 22))) return null;
    let pilot = null, best = 190;
    for (const bot of engine.bots) {
      const s = bot.soldier;
      if (isFieldOperator(s, engine) || teamSlot(s, engine) % 12 === 2 || s.team !== heli.team || !s.alive || s.vehicle || s.activeDrone || s.carryingFlag || s.isSwimming ||
          bot.vehicleSkipTimer > 0 || engine.getSquadForBot(bot)) continue;
      if (bot.reservedInfantry) continue;
      // Whoever has set out keeps the job unless someone is much closer.
      const distance = s.position.distanceTo(heli.position) - (heli.pilotBot === bot ? 40 : 0);
      if (distance < best && !engine.vehicles.some(v => v !== heli && v.type === 'helicopter' && v.pilotBot === bot && !v.occupants[0] && v.alive)) {
        best = distance;
        pilot = bot;
      }
    }
    heli.pilotBot = pilot;
    return pilot;
  }

  _considerVehicles(engine) {
    const s = this.soldier;
    const conquest = engine.selectedModeId === 'conquest';
    // The only team difference: bots leave vehicles free for a human on their own side.
    const human = engine.player?.team === s.team ? engine.player : null;
    const savedForHuman = v => Boolean(human) && !engine.remote && engine.elapsed < 10 && v.team === s.team &&
      (v.padSlot ?? 0) === 0 && (v.type === 'tank' || v.type === 'helicopter');
    if (engine.teamSize >= 3 && s.slot === 2) {
      const tank = engine.vehicles.find((vehicle) =>
        vehicle.type === 'tank' && vehicle.team === s.team && vehicle.alive && !vehicle.occupants[0] &&
        !savedForHuman(vehicle) && s.position.distanceTo(vehicle.position) < 48
      );
      if (tank) return { veh: tank, preferDriver: true };
    }
    for (const heli of engine.vehicles) {
      if (heli.type === 'helicopter' && heli.team === s.team && this._pilotFor(heli, engine) === this) return { veh: heli, preferDriver: true };
    }
    const isClosestCrewCandidate = (veh, maxCandidates = 1) => {
      const myDistSq = s.position.distanceToSquared(veh.position);
      let closer = 0;
      for (const b of engine.bots) {
        if (b === this || b.reservedInfantry || !b.soldier.alive || b.soldier.team !== s.team || b.soldier.vehicle ||
            isFieldOperator(b.soldier, engine) || teamSlot(b.soldier, engine) % 12 === 2) continue;
        if (b.soldier.position.distanceToSquared(veh.position) < myDistSq) {
          if (++closer >= maxCandidates) return false;
        }
      }
      return true;
    };

    for (const v of engine.vehicles) {
      if (!v.alive || v.stalled || !v.hasOpenSeat() || v.hasEnemyOccupant(s.team)) continue;
      if (engine.loadoutHelicopter === v) continue;

      if (v.type === 'tank' && v.occupants[0]?.team === s.team && v.hasOpenRearSeat() &&
          (s.slot % 5 === 0) && s.position.distanceTo(this.objectivePos) > 75 &&
          Math.abs(v.speed) < 3 && s.position.distanceTo(v.position) < 7 && !this.targetEnemy?.alive) {
        return { veh: v, preferDriver: false };
      }
      // Priority 1: Player is in the back of a Jeep or Gunboat waiting for a driver!
      if (v.type === 'jeep' || v.type === 'gunboat') {
        const playerGunner = v.occupants.some((o, idx) => idx > 0 && o && o.isPlayer && o.team === s.team);
        if (playerGunner && !v.occupants[0] && s.position.distanceTo(v.position) < 65 && isClosestCrewCandidate(v, 1)) {
          return { veh: v, preferDriver: true };
        }
        // Or friendly driver nearby -> hop into gunner seat!
        const friendlyDriver = v.occupants[0] && v.occupants[0].team === s.team;
        if (friendlyDriver && v.hasOpenRearSeat() && s.position.distanceTo(v.position) < 32 && isClosestCrewCandidate(v, 1)) {
          return { veh: v, preferDriver: false };
        }
      }

      // Priority 2: Any unoccupied neutral vehicle is up for grabs by either team!
      // Bots can grab any neutral vehicle nearby (< 42m), or their home-side vehicles at normal base range.
      const isHomeSide = v.team === s.team;
      const distToVeh = s.position.distanceTo(v.position);
      if (!isHomeSide && (v.occupants.some(Boolean) || distToVeh > 42)) continue;

      const humanOnFoot = Boolean(human?.alive && !human.vehicle);
      // In solo play, friendly NPCs avoid Tank #1 and Helicopter #1 for the first 10s so the player can jump in!
      if (savedForHuman(v)) continue;
      if (v.type === 'tank' && !v.occupants[0] && engine.teamSize >= 2 && distToVeh < (isHomeSide ? 88 : 42)) {
        // Leave a tank open only if the player is standing right beside it (< 18m)
        const playerClaiming = humanOnFoot && human.position.distanceTo(v.position) < 18;
        if (!playerClaiming && isClosestCrewCandidate(v, 1)) return { veh: v, preferDriver: true };
      }

      // An abandoned enemy helicopter nearby is fair game. Home ones have assigned pilots.
      if (v.type === 'helicopter' && !isHomeSide && !v.occupants[0] && distToVeh < 42 && isClosestCrewCandidate(v, 1)) {
        return { veh: v, preferDriver: true };
      }

      // Leave close-by non-tank/non-heli vehicles open when player is standing right near them
      if (humanOnFoot && isHomeSide && human.position.distanceTo(v.position) < 18) {
        if (v.type === 'aa_truck' && !v.occupants[1] && distToVeh < 28 && this.vehicleRole === 'aa' && isClosestCrewCandidate(v, 1)) {
          const enemyHeliUp = engine.vehicles.some((h) => h.type === 'helicopter' && h.alive && h.getOccupiedTeam() && h.getOccupiedTeam() !== s.team && h.altitudeAGL > 6);
          if (enemyHeliUp) return { veh: v, preferDriver: false };
        }
        continue;
      }

      if (conquest && engine.teamSize < 5 && (v.type === 'aa_truck' || v.type === 'gunboat')) continue;

      if (v.type === 'aa_truck' && this.vehicleRole === 'aa' && (this._enemyAirborne(engine) || engine.elapsed < 30) && s.position.distanceTo(v.position) < 65 && isClosestCrewCandidate(v, 2)) {
        if (!v.occupants[1]) return { veh: v, preferDriver: false };
        if (!v.occupants[0]) return { veh: v, preferDriver: true };
      }

      if (v.type === 'gunboat' && this.vehicleRole === 'boat' && s.position.distanceTo(v.position) < 95 && isClosestCrewCandidate(v, 2)) {
        return { veh: v, preferDriver: !v.occupants[0] };
      }

      if (v.type === 'jeep' && this.vehicleRole === 'jeep' && !v.occupants[0] && s.position.distanceTo(v.position) < 42 && isClosestCrewCandidate(v, 1)) {
        return { veh: v, preferDriver: true };
      }
    }
    return null;
  }

  _applyFlankOffset(goal, terrain) {
    const s = this.soldier;
    if (!this.flankSign || terrain.mapDef.trenchProfile) return goal;
    const dx = goal.x - s.position.x;
    const dz = goal.z - s.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 24) return goal;
    // Arc laterally toward a dry flanking corridor so teammates fan out instead of marching single-file
    const perpX = (-dz / dist) * this.flankSign;
    const perpZ = (dx / dist) * this.flankSign;
    const scale = Math.min(1, (dist - 20) / 40) * (this.tactic === 'flanker' || this.tactic === 'raider' ? 1.0 : 0.55);
    const fx = THREE.MathUtils.clamp(s.position.x + dx * 0.55 + perpX * this.flankWidth * scale, -terrain.halfSize + 10, terrain.halfSize - 10);
    const fz = THREE.MathUtils.clamp(s.position.z + dz * 0.55 + perpZ * this.flankWidth * scale, -terrain.halfSize + 10, terrain.halfSize - 10);
    const fy = terrain.getStandingHeight(fx, fz);
    if (fy <= (terrain.getWaterLevel() ?? -Infinity) + 0.35 || !terrain.navigation.isClear(fx, fz, fy)) return goal;
    return new THREE.Vector3(fx, fy, fz);
  }

  noticeIncoming(dx, dz, now, hit = false, high = false) {
    const s = this.soldier;
    if (!s.alive || s.vehicle || Math.hypot(dx, dz) < .001) return;
    // Repeated rounds from one bearing must not restart the recognition delay.
    if (high) {
      const yaw = Math.atan2(-dx,-dz);
      if (!this.overhead || this.overhead.until < now || Math.cos(yaw-this.overhead.yaw)<.75) {
        this.overhead = { yaw, ready:now+1.6*this.skill.reactionScale };
      }
      this.overhead.until = now+4.2;
    }
    if (!hit && this.incoming?.sampleAfter > now) return;
    const jitter = high ? .85 : hit ? 0.16 : 0.28;
    const yaw = Math.atan2(-dx, -dz) + (Math.random() - .5) * 2 * jitter;
    const point = s.position.clone();
    point.x += Math.sin(yaw) * 18;
    point.z += Math.cos(yaw) * 18;
    point.y += 1.4;
    this.incoming = { point, until: now + (hit ? 4.2 : 2.8), sampleAfter: now + (hit ? .2 : .4) };
    this.thinkTimer = hit ? 0 : Math.min(this.thinkTimer, .08);
    this._droneCover = null;
  }

  _findThreatShelter(alarm, terrain) {
    const origin = this.soldier.position;
    const away = Math.atan2(origin.x - alarm.point.x, origin.z - alarm.point.z);
    const eye = new THREE.Vector3();
    let fallback = null;
    for (const distance of [3.5, 6.5, 9]) for (const turn of [0, 1, -1, 1.7, -1.7]) {
      const x = origin.x + Math.sin(away + turn) * distance, z = origin.z + Math.cos(away + turn) * distance;
      const p = new THREE.Vector3(x, terrain.getStandingHeight(x, z), z);
      if (!terrain.navigation.canWalk(origin, p)) continue;
      fallback ??= p;
      eye.copy(p).y += .9;
      if (!terrain.hasLineOfSight(alarm.point, eye)) return p;
    }
    return fallback;
  }

  _isEnemyAircraft(vehicle) {
    return vehicle.type === 'helicopter' && vehicle.alive && vehicle.altitudeAGL >= 5 &&
      Boolean(vehicle.occupants[0]) && vehicle.occupants[0].team !== this.soldier.team;
  }

  /** Stop, track an enemy helicopter with shoulder-fired missiles and launch on a full lock. */
  _engageAircraft(dt, engine) {
    const s = this.soldier, now = engine.elapsed;
    const near = this.targetEnemy?.alive && s.position.distanceToSquared(this.targetEnemy.position) < 30 ** 2 && !this.targetEnemy.vehicle;
    if (!s.manpadsAmmo || s.manpadsCooldown > 0 || s.carryingFlag || s.isSwimming || !s.onGround || near) {
      if (s.manpadsRaised) s.lowerManpads();
      this.aircraft = null;
      return false;
    }
    if (!(this.nextSkyCheck > now)) {
      this.nextSkyCheck = now + .5;
      const eye = s.getEyeWorldPosition();
      let nearest = (MANPADS.range - 5) ** 2;
      this.aircraft = null;
      for (const v of engine.vehicles) {
        if (!this._isEnemyAircraft(v)) continue;
        const center = v.getCenter(), distance = center.distanceToSquared(eye);
        if (distance < nearest && engine.terrain.hasLineOfSight(eye, center)) { nearest = distance; this.aircraft = v; }
      }
    }
    if (!this.aircraft || !this._isEnemyAircraft(this.aircraft)) {
      if (s.manpadsRaised) s.lowerManpads();
      return false;
    }
    const center = this.aircraft.getCenter();
    this._facePoint(dt, center);
    this._move(dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false }, engine);
    if (s.trackManpads(dt, center.sub(s.getEyeWorldPosition()).normalize(), engine, now >= (this.nextMissile ?? 0))) {
      this.nextMissile = now + MANPADS_GAP;
    }
    return true;
  }

  _pickEnemy(engine) {
    const s = this.soldier;
    const hasAntiArmor = this.tactic === 'antitank' || s.unlockedWeapons.has('bazooka') || s.unlockedWeapons.has('anti_tank_rifle') || s.stickyGrenades > 0;
    // Count how many friendly bots are currently targeting each enemy so we spread fire on infantry
    // while CONCENTRATING fire on high-value armor (tanks, helicopters, flag carriers)!
    const allyFocus = new Map();
    for (const bot of engine.bots) {
      if (bot === this || !bot.soldier.alive || bot.soldier.team !== s.team || !bot.targetEnemy?.alive) continue;
      allyFocus.set(bot.targetEnemy, (allyFocus.get(bot.targetEnemy) || 0) + 1);
    }
    let best = null;
    let bestScore = Infinity;
    const alerted = Boolean(this.incoming?.until > engine.elapsed);
    const activeSquad = engine.getSquadForBot(this);
    const markedEnemy = activeSquad?.order === 'push' ? activeSquad.pushEntity : null;
    const markedVehicle = activeSquad?.order === 'push' ? activeSquad.pushVehicle : null;
    const maxSpotRange = s.vehicle?.type === 'helicopter' ? 235 : 165 * this.skill.spotMult;
    for (const other of engine.soldiers) {
      if (!other.alive || other.team === s.team) continue;
      const d = s.position.distanceTo(other.position);
      if (d > maxSpotRange) continue;
      const isMarked = (markedEnemy && other === markedEnemy) || (markedVehicle && other.vehicle === markedVehicle);
      if (!s.vehicle && other !== this.targetEnemy) {
        const dx = other.position.x - s.position.x, dz = other.position.z - s.position.z;
        const length = Math.hypot(dx, dz) || 1;
        const facing = (dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw)) / length;
        const range = (this.sharpshooter ? 160 : 128) * this.skill.spotMult * (other.isCrouching ? .78 : 1) *
          (engine.terrain.atmosphere.isNight ? .74 : 1);
        const high = other.position.y-s.position.y > Math.max(3,length*.25);
        if (high) {
          if (!this.overhead || engine.elapsed < this.overhead.ready || engine.elapsed > this.overhead.until ||
              Math.cos(Math.atan2(dx,dz)-this.overhead.yaw) < .75) continue;
        } else if (!isMarked) {
          const warned = alerted && ((this.incoming.point.x-s.position.x)*dx +
            (this.incoming.point.z-s.position.z)*dz) > length*12;
          if (!warned && (d > range || facing < (d > 65 ? .45 : .25))) continue;
        }
      }
      const inTank = other.vehicle?.type === 'tank';
      const inHeli = other.vehicle?.type === 'helicopter';
      const focusCount = allyFocus.get(other) || 0;
      const shared = this.peers.some(b => b.targetEnemy === other && b.soldier.alive);
      let score = d - (shared ? 30 : 0) - (isMarked ? 95 : 0);
      if (alerted) {
        const bearing = this.incoming.point;
        const agreement = ((other.position.x - s.position.x) * (bearing.x - s.position.x) +
          (other.position.z - s.position.z) * (bearing.z - s.position.z)) / (18 * Math.max(1, d));
        score -= Math.max(0, agreement) * 58;
      }
      if (inTank) {
        // Concentrate fire on enemy tanks (especially AT specialists and when teammates are engaging!)
        score -= hasAntiArmor ? 68 : 40;
        if (focusCount > 0 && focusCount < 6) score -= 12;
      } else if (inHeli) {
        score -= (s.manpadsAmmo > 0 ? 55 : 22);
      } else if (other.carryingFlag) {
        score -= 34;
      } else {
        // Spread infantry targets independently so bots don't swamp one soldier
        score += (shared ? Math.max(0, focusCount - 3) : focusCount) * 22 + ((s.id * 7 + other.id * 13) % 11);
      }
      if (score < bestScore && this._canSeeEnemy(other, engine.terrain)) {
        bestScore = score;
        best = other;
      }
    }
    this.targetEnemy = best;
    if (best) {
      this._rememberEnemy(best);
      if (!this.contact || this.contact.hitUntil <= engine.elapsed || !this.contact.enemy.alive) {
        this.contact = { enemy: best, point: best.position.clone(), generation: best.spawnGeneration,
          until: engine.elapsed + 2.5, hitUntil: 0 };
      }
    }
  }

  _canSeeEnemy(enemy, terrain) {
    const s = this.soldier;
    const origin = s.vehicle?.type === 'helicopter' ? s.vehicle.getCockpitWorldPos() : s.getEyeWorldPosition();
    const target = enemy.vehicle?.type === 'tank' ? enemy.vehicle.getCenter() : enemy.getEyeWorldPosition();
    return terrain.hasLineOfSight(origin, target);
  }

  _canSeeDrone(drone, terrain) {
    const s = this.soldier;
    const origin = s.vehicle?.type === 'helicopter' ? s.vehicle.getCockpitWorldPos() : s.getEyeWorldPosition();
    return terrain.hasLineOfSight(origin, drone.position);
  }

  _pickDroneTarget(engine) {
    const s = this.soldier;
    const drones = engine.drones?.drones;
    if (!drones?.length) {
      this.targetDrone = null;
      return;
    }
    const maxRange = (s.vehicle?.type === 'helicopter' ? 235 : this.sharpshooter ? 170 : 132) * this.skill.spotMult;
    let best = null;
    let bestScore = Infinity;
    for (const dr of drones) {
      if (!dr.alive || dr.team === s.team) continue;
      const d = s.position.distanceTo(dr.position);
      if (d > maxRange) continue;
      // Score lower for urgent incoming strike drones (especially delta kamikaze and close FPVs).
      let score = d / this.skill.dronePriority;
      if (dr.kind === 'delta_kamikaze') score -= 42;
      else if (dr.kind === 'quad_fpv' || dr.kind === 'hex_fpv') score -= (d < 65 ? 36 : 16);
      if (score < bestScore && this._canSeeDrone(dr, engine.terrain)) {
        bestScore = score;
        best = dr;
      }
    }
    this.targetDrone = best;
  }

  _shouldShootDrone(enemyDist) {
    const dr = this.targetDrone;
    if (!dr?.alive || dr.team === this.soldier.team) return false;
    const drDist = this.soldier.position.distanceTo(dr.position);
    if (!this.targetEnemy?.alive) return true;
    // Always prioritize close/diving drones or incoming delta kamikazes; lions engage farther threats too.
    const urgentRange = (dr.kind === 'delta_kamikaze' ? 115 : 68) * this.skill.dronePriority;
    return drDist < urgentRange && drDist < enemyDist * (dr.kind === 'delta_kamikaze' ? 2.2 : 1.45);
  }

  _droneAimPoint(drone, dist) {
    // Small, agile drones are tough to track: weak lead and extra dispersion that grows with drone speed.
    const leadTime = Math.min(0.28, dist / 240) * this.skill.leadMult * 0.38;
    const speed = drone.velocity ? drone.velocity.length() : 0;
    const wobble = Math.min(2.2, Math.max(0.55, dist / 26)) * this._aimSettle() * (1.25 + (speed / 24) * 0.75);
    const aim = drone.position.clone();
    if (drone.velocity) aim.addScaledVector(drone.velocity, leadTime);
    aim.addScaledVector(this.aimNoise, wobble);
    return aim;
  }

  _rememberEnemy(enemy) {
    this.lastSeenPosition.copy(enemy.position);
    const separation = enemy.position.clone().sub(this.soldier.position).setY(0).normalize();
    this.pursuitTime = enemy.isSwimming ? 5.0 : enemy.velocity.dot(separation) > 2.0 ? 2.8 : 0;
    if (this.pursuitTime > 0) this.lastSeenPosition.addScaledVector(enemy.velocity, 0.35);
  }

  _pickObjective(engine) {
    if (engine.mode && typeof engine.mode.getBotObjective === 'function') {
      const pos = engine.mode.getBotObjective(this.soldier, engine);
      if (pos) {
        this.objectivePos.copy(pos);
        return;
      }
    }
    const fallback = this.soldier.team === 'blue' ? engine.terrain.redBase : engine.terrain.blueBase;
    this.objectivePos.copy(fallback);
  }

  _aimSettle() {
    const skill = this.skill;
    const startMult = skill.tier === 'major' ? 0.72 : skill.tier === 'lion' ? 0.85 : skill.tier === 'rookie' ? 1.15 : 1;
    const base = THREE.MathUtils.lerp(1.22 * startMult, skill.settleMin, Math.min(1, this.trackTime / skill.settleTime));
    return this.soldier.energized ? base * 0.90 : base;
  }

  // Fight aggressively on the move: push diagonally forward while strafing,
  // only give ground if rushed or badly hurt, and let marksmen kneel for long shots.
  _fightMovement(dt, input, enemyDist, engine) {
    const s = this.soldier;
    if (Math.hypot(input.x, input.z) > .1 && enemyDist > this.preferredStandOff) return;
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeSign = Math.random() < .72 ? -this.strafeSign : this.strafeSign;
      this.strafeRest = Math.random() < (this.tactic === 'marksman' ? .55 : .12);
      this.strafeTimer = .55 + Math.random() * 1.05;
    }
    if (this.strafeRest) {
      input.x = input.z = 0;
      input.crouch = enemyDist > 16;
      input.noSlide = true;
      return;
    }
    const enemy = this.targetEnemy.position;
    const dx = (enemy.x - s.position.x) / enemyDist, dz = (enemy.z - s.position.z) / enemyDist;
    const hurt = s.hp < s.maxHp * .35;
    const bayonetCharge = !hurt && !this.sharpshooter && s.activeWeaponId === 'rifle' && !this.targetEnemy.vehicle && enemyDist < 4.5;
    const pushBias = bayonetCharge
      ? .78
      : (hurt || enemyDist < this.preferredStandOff * .45)
        ? -.65
        : (!this.sharpshooter && enemyDist > this.preferredStandOff * .85 ? .55 : .22);
    const x = -dz * this.strafeSign + dx * pushBias, z = dx * this.strafeSign + dz * pushBias;
    const length = Math.hypot(x, z) || 1;
    const step = this._strafeStep ??= new THREE.Vector3();
    step.set(s.position.x + x / length * 1.4, s.position.y, s.position.z + z / length * 1.4);
    if (!engine.terrain.navigation.canWalk(s.position, step)) {
      this.strafeSign *= -1;
      input.x = input.z = 0;
      return;
    }
    input.x = x / length * .8;
    input.z = z / length * .8;
    input.sprint = false;
  }

  _computeMoveInput(dt, target, engine, standOff, allowWaterPursuit = false) {
    const s = this.soldier;
    const { navigation } = engine.terrain;
    const waterY = engine.terrain.getWaterLevel();
    const targetInWater = waterY !== null && (engine.terrain.getHeight(target.x, target.z) < waterY - 0.15 || target.y < waterY + 0.25);
    const remaining = Math.hypot(target.x - s.position.x, target.z - s.position.z);
    const input = { x: 0, z: 0, jump: false, crouch: false, sprint: remaining > 18 || Boolean(s.carryingFlag) };
    if (remaining < standOff && (navigation.canWalk(s.position, target) || (allowWaterPursuit && (s.isSwimming || targetInWater)))) return input;

    // Allow NPCs to run right into the water and swim after enemies (or swim back to shore)!
    if (s.isSwimming || (allowWaterPursuit && targetInWater)) {
      const dx = target.x - s.position.x;
      const dz = target.z - s.position.z;
      const dist = Math.hypot(dx, dz) || 1;
      input.x = dx / dist;
      input.z = dz / dist;
      input.sprint = remaining > 14;
      input.jump = Boolean(s.isSwimming && waterY !== null && engine.terrain.getHeight(s.position.x + input.x * 1.4, s.position.z + input.z * 1.4) > waterY - 0.7);
      return input;
    }

    let waypoint = this.path[0];
    if (waypoint) {
      const distance = Math.hypot(waypoint.x - s.position.x, waypoint.z - s.position.z);
      if (distance < 0.8) {
        this.path.shift();
        waypoint = this.path[0];
        this.pathDistance = Infinity;
        this.pathStall = 0;
      } else if (this.pathDistance - distance > 0.35) {
        this.pathDistance = distance;
        this.pathStall = 0;
      } else {
        this.pathStall += dt;
      }
    }

    const goalMoved = Math.hypot(target.x - this.pathGoal.x, target.z - this.pathGoal.z);
    if (this.pathTimer <= 0 && !(navigation.allowance <= 0) && (!waypoint || goalMoved > 4 || this.pathStall > 0.8)) {
      this.path = navigation.findPath(s.position, target, true);
      waypoint = this.path[0];
      this.pathGoal.copy(target);
      this.pathTimer = 0.45 + (s.slot % 7) * 0.065;
      this.pathDistance = Infinity;
      this.pathStall = 0;
    }
    if (!waypoint) {
      // Never freeze motionless when A* fails (e.g. steep ridge, water crossing, or crowded spawn): steer directly!
      if (remaining > standOff) {
        const dx = target.x - s.position.x;
        const dz = target.z - s.position.z;
        const heading = Math.atan2(dx, dz);
        const side = this.flankSign || this.strafeSign;
        const probe = this._strafeStep ??= new THREE.Vector3();
        for (const offset of [0, .65, -.65, 1.3, -1.3, 1.95, -1.95]) {
          const mx = Math.sin(heading + offset * side), mz = Math.cos(heading + offset * side);
          probe.set(s.position.x + mx * 2, s.position.y, s.position.z + mz * 2);
          if (!navigation.canWalk(s.position, probe)) continue;
          input.x = mx;
          input.z = mz;
          break;
        }
      }
      return input;
    }
    const dx = waypoint.x - s.position.x;
    const dz = waypoint.z - s.position.z;
    const distance = Math.hypot(dx, dz) || 1;
    const speed = Math.min(1, distance / 1.2);
    let mx = dx / distance * speed;
    let mz = dz / distance * speed;

    // Anti-swamping ally separation: gently fan out when friendly infantry bunch within 5m
    if (engine.soldiers.length > 2) {
      let sepX = 0, sepZ = 0, neighbors = 0;
      for (let i = 0; i < engine.soldiers.length; i++) {
        const ally = engine.soldiers[i];
        if (ally === s || !ally.alive || ally.team !== s.team || ally.vehicle) continue;
        const ax = s.position.x - ally.position.x;
        const az = s.position.z - ally.position.z;
        if (engine.terrain.mapDef.carrier && Math.abs(ally.position.y - s.position.y) > 2.5) continue;
        const dSq = ax * ax + az * az;
        if (dSq > 0.04 && dSq < 25) {
          const d = Math.sqrt(dSq);
          const push = (5 - d) / 5;
          sepX += (ax / d) * push;
          sepZ += (az / d) * push;
          if (++neighbors >= 4) break;
        }
      }
      if (neighbors > 0) {
        const separation = engine.terrain.mapDef.inTrench?.(s.position.x, s.position.z) ? .16 : .42;
        mx += sepX * separation;
        mz += sepZ * separation;
        const mag = Math.hypot(mx, mz);
        if (mag > 1) { mx /= mag; mz /= mag; }
      }
    }
    input.x = mx;
    input.z = mz;
    return input;
  }

  _moveToward(dt, target, engine, sprint, allowWater = false) {
    const s = this.soldier;
    const movement = this._computeMoveInput(dt, target, engine, 2, allowWater);
    this._move(dt, { ...movement, sprint }, engine);
    if (movement.x || movement.z) {
      s.yaw = this._lerpAngle(s.yaw, Math.atan2(movement.x, movement.z), Math.min(1, dt * 7));
    }
  }

  _findCover(engine, { preferForward = true } = {}) {
    const soldier = this.soldier;
    const terrain = engine.terrain;
    const eye = this.targetEnemy.getEyeWorldPosition();
    const advX = eye.x - soldier.position.x;
    const advZ = eye.z - soldier.position.z;
    const advLen = Math.hypot(advX, advZ) || 1;
    const advNx = advX / advLen, advNz = advZ / advLen;
    const scoreObstacle = (ob) => {
      const ox = ob.x - soldier.position.x;
      const oz = ob.z - soldier.position.z;
      const dist = Math.hypot(ox, oz);
      let score = dist;
      // Strongly prefer solid terrain cover (walls, rocks, crates) over crowding around vehicle hulks.
      if (ob.kind === 'hulk') score += 5.5;
      if (preferForward && dist > 0.5) {
        const forwardness = (ox * advNx + oz * advNz) / dist;
        if (forwardness > 0.15) score -= forwardness * 6.5;
        else if (forwardness < -0.15) score += 9.0;
      }
      return score;
    };
    const candidates = terrain.obstacles
      .filter((obstacle) => obstacle.alive && !obstacle.fixed && obstacle.bank === undefined && obstacle.height >= 1.18 &&
        ['wall', 'rock', 'crate', 'hulk'].includes(obstacle.kind) &&
        (!preferForward || obstacle !== this.lastCoverObstacle) &&
        Math.hypot(obstacle.x - soldier.position.x, obstacle.z - soldier.position.z) < (preferForward ? 18 : 14))
      .sort((a, b) => scoreObstacle(a) - scoreObstacle(b));
    const fits = (point) => point.y > (terrain.getWaterLevel() ?? -Infinity) + 0.2 &&
      !terrain.findHitObstacle(new THREE.Vector3(point.x, point.y + 0.65, point.z), 0.35);
    for (const obstacle of candidates.slice(0, 6)) {
      const away = new THREE.Vector3(obstacle.x - eye.x, 0, obstacle.z - eye.z).normalize();
      const center = new THREE.Vector3(obstacle.x, 0, obstacle.z);
      const extent = obstacle.halfWidth !== undefined
        ? Math.min(obstacle.halfWidth / Math.max(0.001, Math.abs(away.x)),
          obstacle.halfDepth / Math.max(0.001, Math.abs(away.z)))
        : obstacle.radius;
      const hold = center.clone().addScaledVector(away, extent + 0.95);
      hold.y = terrain.getHeight(hold.x, hold.z);
      if (!fits(hold)) continue;
      const target = hold.clone();
      target.y += 1.0;
      const toHold = target.sub(eye);
      const distance = toHold.length();
      if (terrain.traceCover(eye, toHold.divideScalar(distance), distance)?.obstacle !== obstacle) continue;
      const side = new THREE.Vector3(-away.z, 0, away.x).multiplyScalar(soldier.slot % 2 === 0 ? 1 : -1);
      for (const sign of [1, -1]) {
        const peek = hold.clone().addScaledVector(side, sign * (obstacle.radius + 0.7));
        peek.y = terrain.getHeight(peek.x, peek.z);
        if (!fits(peek)) continue;
        const peekEye = peek.clone();
        peekEye.y += soldier.modelDef.eyeHeight;
        const sight = eye.clone().sub(peekEye);
        const range = sight.length();
        if (!terrain.traceCover(peekEye, sight.divideScalar(range), range, { step: 2.2, nearStep: 0.5 })) {
          return {
            hold, peek, obstacle, enemy: this.targetEnemy,
            phase: 'approach', timer: 2.2,
            life: preferForward ? (3.2 + Math.random() * 1.1) : 6.5,
            preferForward,
          };
        }
      }
    }
    return null;
  }

  _updateCover(dt, engine, enemyDist) {
    const cover = this.cover;
    const soldier = this.soldier;
    cover.life -= dt;
    cover.timer -= dt;
    if (cover.life <= 0) {
      this.lastCoverObstacle = cover.obstacle;
      this.nextCoverTime = engine.elapsed + (cover.preferForward ? (2.4 + Math.random() * 1.8) : 1.5);
      this.cover = null;
      return false;
    }
    const at = (point) => Math.hypot(soldier.position.x - point.x, soldier.position.z - point.z) < 0.65;
    if (cover.phase === 'approach') {
      if (at(cover.hold)) {
        cover.phase = 'hold';
        cover.timer = 0.35 + Math.random() * 0.25;
      } else if (cover.timer <= 0) {
        this.lastCoverObstacle = cover.obstacle;
        this.nextCoverTime = engine.elapsed + 2.0;
        this.cover = null;
        return false;
      }
    } else if (cover.phase === 'hold' && cover.peek && cover.timer <= 0 && soldier.hp >= soldier.maxHp * .4) {
      cover.phase = 'peek';
      cover.timer = 1.15;
      this.pauseBurstTimer = 0;
      this.fireBurstTimer = 0;
    } else if (cover.phase === 'peek' && cover.timer <= 0) {
      cover.phase = 'approach';
      cover.timer = 1.6;
    }
    const peeking = cover.phase === 'peek';
    const goal = peeking ? cover.peek : cover.hold;
    const travel = goal.clone().sub(soldier.position).setY(0);
    if (!at(goal)) travel.normalize();
    else travel.set(0, 0, 0);
    this._move(dt, { x: travel.x, z: travel.z, crouch: cover.phase === 'hold', jump: false, sprint: cover.phase === 'approach' && soldier.position.distanceToSquared(goal) > 25, noSlide: true }, engine);
    if (cover.trench && !this.targetEnemy) {
      this._facePoint(dt, cover.threat);
      return true;
    }
    const aim = this.targetEnemy.getEyeWorldPosition().addScaledVector(this.aimNoise, 0.65 * this._aimSettle());
    aim.y -= 0.35;
    if (peeking && at(goal)) this._lookAndFire(dt, aim, enemyDist, engine);
    else this._facePoint(dt, aim);
    return true;
  }

  _facePoint(dt, point, turnSpeed = 10) {
    const s = this.soldier;
    const direction = point.clone().sub(s.position);
    s.yaw = this._lerpAngle(s.yaw, Math.atan2(direction.x, direction.z), Math.min(1, dt * turnSpeed));
    s.pitch = Math.max(-0.55, Math.min(0.55, Math.atan2(direction.y - s.modelDef.eyeHeight, Math.hypot(direction.x, direction.z))));
  }

  _lookAndFire(dt, aimPos, dist, engine, suppressing = false, targetingDrone = false) {
    const s = this.soldier;
    const turnRate = this.skill.tier === 'major' ? 19 : (targetingDrone || this.skill.tier === 'lion') ? 15 : 10;
    this._facePoint(dt, aimPos, turnRate);
    // Bots use the rifle bayonet in close quarters when holding the standard rifle!
    if (!targetingDrone && !suppressing && this.targetEnemy?.alive && !this.targetEnemy.vehicle &&
        dist < 3.1 && s.onGround && !s.isSwimming && s.bayonetCooldown <= 0) {
      if (s.activeWeaponId !== 'rifle' && s.unlockedWeapons.has('rifle') && (s.reloadTimer > 0 || s.ammo[s.activeWeaponId] === 0)) {
        s.selectWeapon('rifle');
      }
      if (s.activeWeaponId === 'rifle') {
        const dir = this.targetEnemy.position.clone().sub(s.position).setY(0);
        if (dir.lengthSq() > 1e-4 && s.bayonetAttack(engine, dir.normalize())) return;
      }
    }
    const againstTank = !targetingDrone && this.targetEnemy?.vehicle?.type === 'tank';
    const bestInfantryWeapon = () => ['heavy_mg', 'smg', 'shotgun', 'rifle', 'pistol'].find((id) =>
      s.unlockedWeapons.has(id) && (s.ammo[id] > 0 || s.reserveAmmo[WEAPONS[id].ammoType] > 0)) || 'rifle';
    if (againstTank) {
      const armorWeapon = ['bazooka', 'anti_tank_rifle'].find((id) =>
        s.unlockedWeapons.has(id) && (s.ammo[id] > 0 || s.reserveAmmo[WEAPONS[id].ammoType] > 0));
      if (armorWeapon) s.selectWeapon(armorWeapon);
      else if (s.getActiveWeapon().antiArmor) s.selectWeapon(bestInfantryWeapon());
    } else if (s.getActiveWeapon().antiArmor) {
      // Never shoot rockets or AT rifles at regular infantry or drones when an anti-infantry weapon is available!
      s.selectWeapon(bestInfantryWeapon());
    }
    if (this.pauseBurstTimer > 0) {
      this.pauseBurstTimer -= dt;
      return;
    }
    const active = s.getActiveWeapon();
    if (!s.ammo[active.id] && !(s.reserveAmmo[active.ammoType] > 0)) {
      const next = [...s.unlockedWeapons].find(id => s.ammo[id] > 0 || s.reserveAmmo[WEAPONS[id].ammoType] > 0);
      if (!next) return;
      s.selectWeapon(next);
    }
    if (!s.onGround || Math.hypot(s.velocity.x, s.velocity.z) > 5.8) return;
    if (this.fireBurstTimer <= 0) this.fireBurstTimer = (this.skill.tier === 'major' ? 1.05 : this.skill.tier === 'lion' ? 0.85 : 0.72) + Math.random() * 0.55;
    this.fireBurstTimer -= dt;
    if (this.fireBurstTimer <= 0) {
      const supporting = this.peers.some(b => b.soldier.alive && (b.pushing || b.soldier.reloadTimer > 0));
      this.pauseBurstTimer = (supporting ? .12 : .18 + Math.random() * .20) * engine.botDifficulty.burstPause * this.skill.burstPauseScale * (s.energized ? 0.88 : 1) * (1 + this.fatigue * 2);
    }
    if (!s.canShoot()) return;

    const eye = s.getEyeWorldPosition();
    const direction = aimPos.clone().sub(eye);
    const range = direction.length();
    if (range <= 0) return;
    direction.divideScalar(range);
    const obstruction = engine.terrain.traceCover(eye, direction, range, { step: 2, nearStep: .5 });
    if (obstruction && (!suppressing || obstruction.distance < range - 5)) {
      this.pauseBurstTimer = .35;
      return;
    }

    if (suppressing) {
      // Fire at the reported position or its cover only while the lane is clear of teammates.
      const offset = this._friendOffset ??= new THREE.Vector3();
      for (const ally of engine.soldiers) {
        if (ally === s || !ally.alive || ally.team !== s.team) continue;
        offset.copy(ally.position).sub(eye);
        offset.y += ally.getCurrentHeight() * .55;
        const along = offset.dot(direction);
        if (along > 0 && along < range && offset.lengthSq() - along * along < 2.25) return;
      }
    }
    if (againstTank && dist < 16 && s.throwStickyGrenade(direction, engine)) return;
    if (!targetingDrone && this.targetEnemy && dist > 12 && dist < 38 && s.grenades > 0 && engine.elapsed >= this.nextGrenade &&
        !this.peers.some(b => b.nextGrenade > engine.elapsed + 4) &&
        !engine.soldiers.some(ally => ally.alive && ally.team === s.team && ally.position.distanceToSquared(aimPos) < 11 ** 2) &&
        (this.trackTime > 0.9 || engine.soldiers.some(e => e.alive && e !== this.targetEnemy &&
          e.team !== s.team && e.position.distanceToSquared(aimPos) < 8 ** 2))) {
      if (s.throwGrenade(direction, engine)) { this.nextGrenade = engine.elapsed + 6.5; return; }
    }
    const spread = engine.terrain.atmosphere?.isNight ? 0.065 : 0.038;
    const precise = this.sharpshooter && s.activeWeaponId === 'sniper';
    const droneSpread = targetingDrone ? (this.skill.tier === 'major' ? 1.05 : this.skill.tier === 'lion' ? 1.15 : 1.55) : .55;
    s.fireAt(aimPos, engine, precise, spread * engine.botDifficulty.aimError * this.skill.spreadScale * (precise ? .2 : droneSpread) * (1 + this.fatigue * 3));
  }

  _lerpAngle(a, b, t) {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }
}
