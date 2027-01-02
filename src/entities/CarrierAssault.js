import * as THREE from '#three';

// Progress is measured from the team's end toward the opposite hangar.
// Entry and exit points sit on the landings, not over the stair openings.
const lanes = {
  lower: [[12,4,-64], [4,4,-34], [0,4,0], [4,4,34], [12,4,64], [12,9,84]],
  catwalk: [[16,13,-40], [16,13,0], [16,13,40], [16,9,56]],
  flight: [[-20,9,-92], [-20,18,-118], [-6,18,-56], [0,18,0], [-14,18,44], [-20,9,16]],
  exterior: [[26,9,-84], [26,9,-36], [26,9,36], [26,9,84]],
  hangar: [[0,9,-66], [0,9,-38], [0,9,0], [0,9,38], [0,9,66]],
};

// Leave slots 0 and 5 for vehicles and 3 for the field operator. Reverse
// flanks on alternate squads so both stairwells get used on large teams.
const assignments = [null, 'lower', 'catwalk', null, 'flight', null, 'exterior', 'exterior'];

function makeAdvance(bot, slot, engine) {
  const s = bot.soldier, front = s.team === 'blue' ? 1 : -1;
  const squad = Math.floor(slot / 8);
  const lane = slot % 8 === 1 && squad % 2 ? 'hangar' : assignments[slot % 8];
  const side = lane === 'exterior' ? (slot % 8 === 6 ? -1 : 1) : (squad % 2 ? -1 : 1);
  const progress = front * s.position.z;
  // Forward spawns should never march back to a staircase behind their post.
  if (progress > lanes[lane][0][2] + 6) return null;
  const route = lanes[lane].map(([x,y,z]) => new THREE.Vector3(x*side, y, z*front));
  return { lane, route, index: 0, deadline: engine.elapsed + 65 };
}

export const carrierAssault = {
  reserveRunners: true,
  // Close quarters: run by default. Sprint in bursts when carrying the flag,
  // under fire, pushing, or out in the open. All values are in seconds.
  // Longer rests mean less sprinting; `urgency` is taken off the rest when
  // the bot is under fire or has the flag.
  sprint: { burst: 1.9, rest: [3, 7], urgency: 2 },

  // Descend via the lower compartments before taking the short walk down
  // the sloping quay. A water target alone would steer straight at the hull.
  boardingApproach(soldier, vehicle) {
    if (vehicle.type !== 'gunboat' || soldier.isSwimming) return null;
    const { x, z } = vehicle.position;
    if (x < -32 || Math.abs(Math.abs(z) - 104) > 6) return null;
    const quay = new THREE.Vector3(-16, 4, Math.sign(z)*98);
    return soldier.position.distanceToSquared(quay) > 4 ** 2 && soldier.position.y >= 4 ? quay : null;
  },

  gunboatWaypoint(boat, lookAheadZ) {
    // Clear the well before turning parallel to the port side.
    return { x: -84, z: boat.position.x > -48 ? boat.position.z : lookAheadZ };
  },
  reserveInfantry(bot, slot, engine) {
    // Keep the flag sentry on its patrol, even when another slot would flank.
    return Boolean(assignments[slot % 8]) && !(engine.mode.flags && bot.soldier.slot % 5 === 3);
  },

  updateInfantry(bot, dt, engine, slot, reserved, enemyDistance) {
    if (!reserved) return false;
    const { soldier: s, mapState } = bot;
    const { flags } = engine.mode;
    // A stolen or dropped flag needs the ordinary pursuit / escort logic.
    if (flags && (flags.blue.state !== 'home' || flags.red.state !== 'home')) {
      mapState.advance = null;
      return false;
    }
    // Capture and defend the selected post instead of passing it on another deck.
    const front = s.team === 'blue' ? 1 : -1;
    if (engine.selectedModeId === 'conquest' && front * bot.objectivePos.z < 40) return false;
    if (mapState.advance === undefined) mapState.advance = makeAdvance(bot, slot, engine);
    const advance = mapState.advance;
    if (!advance || engine.elapsed > advance.deadline || enemyDistance < Infinity ||
        bot.targetDrone || bot.incoming?.until > engine.elapsed || bot.pursuitTime > 0) return false;

    let goal = advance.route[advance.index];
    if (goal && s.position.distanceToSquared(goal) < 3 ** 2) {
      goal = advance.route[++advance.index];
      bot.pathTimer = 0;
    }
    if (!goal) return false;
    bot._moveToward(dt, goal, engine, true);
    return true;
  },
};
