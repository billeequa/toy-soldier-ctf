import * as THREE from '#three';

const down = new THREE.Vector3(0, -1, 0);
const axis = new THREE.Vector3(), bend = new THREE.Vector3();
const first = new THREE.Vector3(), second = new THREE.Vector3();
const rotation = new THREE.Quaternion();
const target = new THREE.Vector3(), pole = new THREE.Vector3();
const mix = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;
const tau = Math.PI * 2;

// Two rigid links, both authored along local -Y. Project the bend guide
// onto the joint plane, then solve the triangle for the knee or elbow.
function solve(upper, lower, end, guide, a, b) {
  axis.subVectors(end, upper.position);
  const d = clamp(axis.length(), Math.abs(a - b) + 0.001, a + b - 1e-6);
  axis.normalize();
  bend.copy(guide).addScaledVector(axis, -guide.dot(axis)).normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  first.copy(axis).multiplyScalar(along).addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
  second.copy(axis).multiplyScalar(d).sub(first).normalize();
  upper.quaternion.setFromUnitVectors(down, first.normalize());
  rotation.setFromUnitVectors(down, second);
  lower.quaternion.copy(upper.quaternion).invert().multiply(rotation);
}

// Distances in metres. A cycle includes two steps, starting on the right.
const sole = 0.093, thigh = 0.45, shin = 0.435;
const smooth = THREE.MathUtils.smoothstep;
const ankle = () => ({ pos: new THREE.Vector3(), pitch: 0, yaw: 0 });

// Calculate BOTH ground targets before choosing pelvis height. Work in the
// facing frame so turning the belt never drags the boot along with it.
function stride(g, state, side, boot) {
  const phase = (state.animPhase / tau + (side > 0 ? 0.5 : 0)) % 1;
  const { move, crouch, airborne, seated, slide, sprint, forward, right, hz, run, active } = g;
  const lateral = Math.abs(right);
  const speed = move * 7.45;
  const reach = Math.min(0.28 - run * 0.018, speed * 0.30 / Math.max(0.5, hz));
  // During stance the foot sweeps back at ground speed. At high speeds
  // shorten the contact window, leaving a real flight phase between steps.
  const contact = clamp(2 * reach * hz / Math.max(0.01, speed), 0.095, 0.60);
  const swing = clamp((phase - contact) / (1 - contact), 0, 1);
  const push = smooth(phase / contact, 0.55, 1) * (1 - smooth(swing, 0, 0.44));
  const arc = Math.sin(Math.PI * swing);
  // The heel continues back after toe-off. Fetch the foot forward under
  // the knee, reach ahead, then pull back just before striking the ground.
  const drive = phase < contact ? 1 - 2 * phase / contact :
    2 * smooth(swing, 0.14, 0.85) - 1 - Math.sin(tau * swing) * (0.24 + run * 0.39);
  // Strike closer to the hips, then extend behind the body at toe-off.
  const travel = reach * (drive - 0.20 * run * (1 - crouch)) * active;
  const power = run * (1 - crouch) * (1 - lateral * 0.55);
  const recovery = arc * (1 + 0.48 * Math.cos(Math.PI * swing));
  // Keep the heel behind the hip during recovery. The toe pivot should
  // translate the ankle only while the sole is actually in contact.
  const toeContact = 1 - smooth(swing, 0, 0.17);
  const trail = power * active * 0.105 * Math.sin(Math.PI * smooth(swing, 0, 0.59));
  const lift = (0.085 * arc + (0.20 + 0.04 * sprint) * power * recovery) * active;
  const pitch = active * forward * (push * (0.26 + 0.35 * power) +
    (0.27 + 0.65 * power) * recovery * (1 - smooth(swing, 0.35, 0.72)) -
    0.18 * Math.sin(Math.PI * smooth(swing, 0.62, 1)));
  // Roll around the toe or heel instead of rotating the sole through the floor.
  const pivot = pitch > 0 ? 0.193 : -0.077;
  const rollY = pivot * Math.sin(pitch) + sole * (Math.cos(pitch) - 1);
  const rollZ = pivot * (1 - Math.cos(pitch)) + sole * Math.sin(pitch);
  const stance = 0.143 + 0.05 * crouch - 0.036 * run + 0.108 * lateral * active;
  const x = side * stance - clamp(travel * right, -0.16, 0.16);
  const z = mix(side * -0.068 * (1 - active + lateral * active) + (travel - trail) * forward + rollZ * toeContact, side > 0 ? 0.63 : -0.12, slide);
  let ground = 0;
  if (state.ground && seated < 0.01) {
    const { terrain, position, sin, cos } = state.ground;
    const fx = position.x + x * cos + z * sin;
    const fz = position.z - x * sin + z * cos;
    const support = terrain.getFootSupport?.(fx, fz, position.y) ?? terrain.getStandingHeight(fx, fz, position.y);
    ground = clamp(support - position.y, -0.13, 0.29);
  }
  const y = sole + rollY + lift + ground * (1 - arc * 0.5);
  boot.pos.set(x, mix(mix(y, side > 0 ? 0.42 : 0.26, airborne), 0.51, seated),
    mix(mix(z, side > 0 ? 0.36 : -0.29, airborne), 0.52, seated));
  boot.pitch = pitch + airborne * 0.28;
  boot.yaw = side * (0.10 - run * 0.08) - right * 0.35;
}

function leg(rig, side, hip, knee, foot, boot) {
  const g = rig.gait;
  target.copy(boot.pos).sub(rig.visual.position);
  pole.set(side * (0.045 + g.crouch * 0.29) - g.right * 0.35, 0, 1);
  solve(hip, knee, target, pole, thigh, shin);
  foot.quaternion.copy(rotation).invert();
  foot.rotateY(boot.yaw);
  foot.rotateX(boot.pitch);
}

function maxHeight(hip, boot, sway, sitBack) {
  const dx = boot.pos.x - hip.position.x - sway;
  const dz = boot.pos.z - hip.position.z - sitBack;
  return boot.pos.y + Math.sqrt(Math.max(0, (thigh + shin - 0.009) ** 2 - dx * dx - dz * dz)) - hip.position.y;
}

function reachGrip(rig, side, shoulder, elbow, reload, gripZ = .30) {
  const gun = rig.weaponMount;
  target.set(0, side < 0 ? -0.059 : -0.027, side < 0 ? 0.02 : gripZ);
  target.applyQuaternion(gun.quaternion).add(gun.position);
  if (side > 0) {
    const grab = Math.sin(reload * Math.PI);
    target.x += grab * 0.17;
    target.y -= grab * 0.29;
    target.z -= grab * 0.27;
  }
  if (rig.parachuteGroup.visible) target.set(side * 0.31, 0.97, 0.16);
  pole.set(side * 0.78, -1, -0.52);
  solve(shoulder, elbow, target, pole, 0.32, 0.335);
}

export function animateRealisticSoldier(rig, state, dt) {
  const g = rig.gait ??= { move: 0, forward: 0, right: 0, crouch: 0, seated: 0,
    airborne: 0, land: 0, ready: 0, sprint: 0, slide: 0, breath: 0, leftBoot: ankle(), rightBoot: ankle() };
  const approach = (key, value, speed) => g[key] = mix(g[key], value, -Math.expm1(-speed * dt));
  const grounded = state.onGround && !state.inVehicle;
  const slide = approach('slide', grounded && state.sliding ? 1 : 0, 16);
  const move = approach('move', grounded ? Math.min(1.48, state.moveRatio) * (1 - slide) : 0, 16);
  state.smoothMove = move;
  const len = Math.hypot(state.localForward || 0, state.localRight || 0);
  const forward = approach('forward', len > 0.03 ? (state.localForward || 0) / len : 0, 20);
  const right = approach('right', len > 0.03 ? (state.localRight || 0) / len : 0, 20);
  const crouch = g.crouch = state.crouchBlend || 0;
  const air = approach('airborne', !state.onGround && !state.inVehicle ? 1 : 0, 16);
  approach('seated', state.inVehicle ? 1 : 0, 22);
  if (grounded && g.falling) g.land = Math.min(0.13, -g.falling * 0.012);
  g.falling = state.onGround ? 0 : Math.min(0, state.velY);
  g.land *= Math.exp(-dt * 15);
  const sprint = approach('sprint', state.sprinting && grounded ? 1 : 0, 10);
  const ready = approach('ready', state.aiming || state.firing ? 1 : 0, 19);
  const active = g.active = smooth(move, 0, 0.26);
  const run = g.run = smooth(move, 0.23, 0.92);
  const hz = g.hz = Math.sqrt(move) * (1.87 - 0.09 * sprint) * (1 - 0.08 * crouch);
  const lastStep = Math.floor(state.animPhase / Math.PI);
  state.animPhase += dt * tau * hz;
  const stepped = grounded && !state.sliding && Math.floor(state.animPhase / Math.PI) !== lastStep;
  if (!rig.leftFoot) return stepped; // External models may provide their own joints.
  g.breath += dt * 2.6;
  stride(g, state, 1, g.leftBoot);
  stride(g, state, -1, g.rightBoot);
  const { guard = 0, draw = 0, thrust = 0, step = 0, weight = 0, retract = 0, returning } = state.bayonet || {};
  const planted = guard * (1 - air);
  if (planted) {
    const left = g.leftBoot, rightBoot = g.rightBoot;
    const lift = Math.sin(Math.PI * step);
    left.pos.lerp(target.set(.158, sole + (returning ? .032 : .085) * lift, .165 + .78 * step), planted);
    rightBoot.pos.lerp(target.set(-.158, sole + .045 * weight, -.13 + .285 * weight), planted);
    left.pitch = mix(left.pitch, (returning ? -.038 : -.12) * lift, planted);
    rightBoot.pitch = mix(rightBoot.pitch, .32 * weight, planted);
  }
  const cycle = Math.cos(state.animPhase + 0.42) * active * forward * (1 - guard);
  const support = Math.cos(state.animPhase - 0.56) * active * (1 - guard);
  const sway = -support * mix(0.034, 0.016, run);
  const sitBack = -0.117 * crouch + planted * (.505 * weight + .085 * step - .085 * draw);
  const yaw = cycle * (0.063 + 0.11 * run);
  rig.belt.rotation.y = yaw;
  rig.leftLeg.position.x = 0.109 * Math.cos(yaw);
  rig.rightLeg.position.x = -rig.leftLeg.position.x;
  rig.leftLeg.position.z = -0.109 * Math.sin(yaw);
  rig.rightLeg.position.z = -rig.leftLeg.position.z;
  // A soft knee at rest, compression under load, highest in flight.
  const bounce = -Math.cos(2 * state.animPhase - 0.74) * active * (0.012 + 0.017 * run);
  const height = 0.029 - planted * (.014 + .097 * draw + .119 * weight + .045 * retract) - 0.385 * crouch + 0.005 * run + bounce - g.land;
  rig.visual.position.set(sway, Math.min(height,
    maxHeight(rig.leftLeg, g.leftBoot, sway, sitBack),
    maxHeight(rig.rightLeg, g.rightBoot, sway, sitBack)), sitBack);
  leg(rig, 1, rig.leftLeg, rig.leftKnee, rig.leftFoot, g.leftBoot);
  leg(rig, -1, rig.rightLeg, rig.rightKnee, rig.rightFoot, g.rightBoot);

  const lean = mix(.035 + .28 * crouch + (forward < 0 ? .22 : .09) * forward * run +
    .075 * sprint * Math.max(0, forward) - .42 * slide + g.land,
    .095 + .15 * draw + .32 * weight + .085 * retract, guard);
  const swing = cycle * (1 - 0.81 * ready) * (1 - guard);
  const twist = mix(mix(-.16, -.34, ready) - (.12 + .07 * sprint) * swing + .09 * right * move,
    -.63 - .12 * draw - .255 * thrust, guard);
  const chest = rig.upperBody;
  chest.position.y = 0.98 + Math.sin(g.breath) * 0.005;
  chest.rotation.set(lean - state.pitch * .26 * (1 - guard), twist, .19 * right * move * (1 - guard) + 0.045 * support, 'YXZ');
  rig.head.rotation.set(-lean - state.pitch * 0.59, -twist, -chest.rotation.z * 0.8, 'YXZ');
  rig.parachuteGroup.visible = Boolean(state.parachuting);
  const reload = state.reloadProgress || 0;
  const cant = Math.sin(reload * Math.PI);
  const carry = (1 - ready) * (1 - guard) * (0.36 + 0.36 * sprint + 0.09 * air);
  const gun = rig.weaponMount;
  gun.position.set(-0.128 - 0.062 * (1 - ready) + 0.045 * cant + swing * 0.035, 0.432 + ready * 0.098 - carry * 0.125
    - bounce * 0.44 + 0.035 * swing, 0.255 + 0.046 * swing);
  gun.rotation.set(-lean - state.pitch * 0.74 + carry * 0.34 - cant * 0.25 + 0.07 * swing,
    -twist - carry * 0.62 + swing * 0.12, -0.09 - cant * 0.75 + swing * 0.1, 'YXZ');
  // The left hand wraps the vertical foregrip (.43–.485), not the magazine.
  // Turn the shoulders into the drive and keep the rifle level in body space.
  rig.leftArm.position.set(.257, .492, 0);
  rig.rightArm.position.set(-.257, .492, 0);
  if (guard) {
    rotation.copy(chest.quaternion).invert();
    target.set(-.158 - .025 * thrust, .50 - .052 * draw + .021 * thrust - .04 * retract,
      .205 - .19 * draw + .435 * thrust - .14 * retract).applyQuaternion(rotation);
    gun.position.lerp(target, guard);
    gun.quaternion.slerp(rotation, guard);
    target.set(-.01 * thrust, 0, .105 * thrust).applyQuaternion(rotation);
    rig.leftArm.position.add(target);
    rig.rightArm.position.add(target);
    rig.head.quaternion.slerp(rotation, guard);
  }
  const gripZ = state.rifle || guard ? .431 : .30;
  if (state.rifle && !reload && !state.parachuting) {
    // Keep the foregrip within reach even in low carry and sprint poses.
    target.set(0, -.027, gripZ).applyQuaternion(gun.quaternion).add(gun.position).sub(rig.leftArm.position);
    const distance = target.length();
    if (distance > .655) gun.position.addScaledVector(target, .655 / distance - 1);
  }
  rig.reloadMag.visible = reload > 0.15 && reload < 0.85;
  reachGrip(rig, -1, rig.rightArm, rig.rightElbow, reload);
  reachGrip(rig, 1, rig.leftArm, rig.leftElbow, reload, gripZ);
  rig.visual.rotation.x = 0;
  return stepped;
}
