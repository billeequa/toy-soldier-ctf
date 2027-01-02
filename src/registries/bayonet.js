// Timing and reach of the rifle bayonet, shared by the simulation and the pose.
// Seconds count from the key press; distances are between soldier centres.
export const BAYONET = {
  duration: .5,
  cooldown: .65,
  stepFrom: .07, stepTo: .27, stepSpeed: 6.2, // the lunge itself carries the body about 1.4 m
  strikeFrom: .12, strikeTo: .28,             // the point only wounds while it is driven forward
  bladeReach: 2.25,                           // full thrust, from the hips to inside a target's chest
  halfWidth: .45,                             // how far off the line of the blade a body still gets hit
  height: 1.5,
  damage: 125,
};

const ramp = (x, from, to) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** guard: rifle levelled at the target. draw: pulled back. thrust: driven forward. */
export function bayonetPose(remaining) {
  if (!(remaining > 0)) return null;
  const t = BAYONET.duration - remaining;
  return {
    guard: ramp(t, 0, .08) * (1 - ramp(t, .36, .5)),
    draw: ramp(t, 0, .07) * (1 - ramp(t, .07, .13)),
    thrust: ramp(t, .07, .15) * (1 - ramp(t, .28, .46)),
  };
}

/** Seconds of the lunge step that fall within the frame that just ended. */
export function bayonetStepTime(remaining, dt) {
  const end = BAYONET.duration - remaining;
  return Math.max(0, Math.min(end, BAYONET.stepTo) - Math.max(end - dt, BAYONET.stepFrom));
}

/**
 * Direction of a player's lunge. The camera looks past the right shoulder, so the
 * crosshair's line runs beside the soldier. Cross it at the enemy it covers.
 */
export function bayonetAim(soldier, soldiers, camera, forward) {
  const length = Math.hypot(forward.x, forward.z) || 1;
  const fx = forward.x / length, fz = forward.z / length;
  const ahead = (soldier.position.x - camera.x) * fx + (soldier.position.z - camera.z) * fz;
  let depth = 2.6, nearest = 4.5;
  for (const other of soldiers) {
    if (!other.alive || other.team === soldier.team || other.vehicle) continue;
    const x = other.position.x - camera.x, z = other.position.z - camera.z;
    const along = x * fx + z * fz - ahead;
    if (along < .3 || along > nearest || Math.abs(x * fz - z * fx) > BAYONET.halfWidth) continue;
    depth = nearest = along;
  }
  return {
    x: camera.x + fx * (ahead + depth) - soldier.position.x,
    z: camera.z + fz * (ahead + depth) - soldier.position.z,
  };
}
