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
  const d = clamp(axis.length(), Math.abs(a - b) + 0.001, a + b - 0.001);
  axis.normalize();
  bend.copy(guide).addScaledVector(axis, -guide.dot(axis)).normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  first.copy(axis).multiplyScalar(along).addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
  second.copy(axis).multiplyScalar(d).sub(first).normalize();
  upper.quaternion.setFromUnitVectors(down, first.normalize());
  rotation.setFromUnitVectors(down, second);
  lower.quaternion.copy(upper.quaternion).invert().multiply(rotation);
}

function stride(rig, state, side, hip, knee, foot) {
  const phase = (state.animPhase / tau + (side > 0 ? 0.5 : 0)) % 1;
  const { move, crouch, airborne, seated, slide, sprint, forward, right, hz } = rig.gait;
  // Walk and shuffle with time on both feet. As speed rises, shorten contact
  // and recover the trailing boot close to the ground.
  const run = THREE.MathUtils.smoothstep(move, 0.23, 1.14);
  const contact = mix(0.59, 0.33 - 0.065 * sprint, run) + 0.045 * crouch;
  const swing = clamp((phase - contact) / (1 - contact), 0, 1);
  const active = THREE.MathUtils.smoothstep(move, 0, 0.30);
  const reach = Math.min(0.47, move * 7.45 * contact / (2 * Math.max(0.5, hz))) * active * (1 - crouch * 0.16);
  // Ease the toe back under the hips early in swing, then extend into contact.
  const recovery = swing * swing * (3 - 2 * swing);
  const drive = phase < contact ? 1 - 2 * phase / contact : 2 * recovery - 1;
  const lift = Math.sin(Math.PI * swing) ** 2 * active;
  const travel = reach * drive;
  const tuck = airborne * (side > 0 ? 0.32 : 0.16);
  // A lateral shuffle opens and closes the stance without crossing the boots.
  const x = side * (0.143 + crouch * 0.042 + 0.078 * Math.abs(right) * active) -
    clamp(travel * right * 0.61, -0.16, 0.16);
  const z = mix(side * -0.075 * (1 - active) + travel * forward, side > 0 ? 0.43 : -0.16, slide);
  target.set(x, 0.093 - rig.visual.position.y + lift * (0.095 + 0.12 * run + 0.045 * sprint),
    z - rig.visual.position.z);
  if (state.ground && seated < 0.01) {
    const { terrain, position, sin, cos } = state.ground;
    const fx = position.x + x * cos + z * sin;
    const fz = position.z - x * sin + z * cos;
    const rise = terrain.getStandingHeight(fx, fz, position.y) - position.y;
    target.y += clamp(rise, -0.13, 0.29) * (1 - lift * 0.45);
  }
  target.y = mix(target.y, 0.1 + tuck, airborne);
  target.z = mix(target.z, side > 0 ? 0.36 : -0.29, airborne);
  target.y = mix(target.y, 0.51, seated);
  target.z = mix(target.z, 0.52, seated);
  pole.set(side * (0.07 + crouch * 0.24) - right * 0.30, 0, 1);
  solve(hip, knee, target, pole, 0.45, 0.435);
  // Keep the sole level during contact. Lift the heel early in swing and
  // bring the toes up as the boot approaches its next contact.
  foot.quaternion.copy(rotation).invert();
  foot.rotateY(side * 0.095 - right * 0.32);
  foot.rotateX(Math.sin(2 * Math.PI * swing) * lift * 0.43 + airborne * 0.28);
}

function reachGrip(rig, side, shoulder, elbow, reload) {
  const gun = rig.weaponMount;
  target.set(0, side < 0 ? -0.059 : -0.027, side < 0 ? 0.02 : 0.30);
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
    airborne: 0, land: 0, ready: 0, sprint: 0, slide: 0, breath: 0 };
  const approach = (key, value, speed) => g[key] = mix(g[key], value, -Math.expm1(-speed * dt));
  const grounded = state.onGround && !state.inVehicle;
  const slide = approach('slide', grounded && state.sliding ? 1 : 0, 16);
  const move = approach('move', grounded ? Math.min(1.48, state.moveRatio) * (1 - slide) : 0, 16);
  state.smoothMove = move;
  const len = Math.hypot(state.localForward || 0, state.localRight || 0);
  const forward = approach('forward', len > 0.03 ? state.localForward / len : 0, 20);
  const right = approach('right', len > 0.03 ? state.localRight / len : 0, 20);
  const crouch = g.crouch = state.crouchBlend || 0;
  const air = approach('airborne', !state.onGround && !state.inVehicle ? 1 : 0, 16);
  const seated = approach('seated', state.inVehicle ? 1 : 0, 22);
  if (grounded && g.falling) g.land = Math.min(0.13, -g.falling * 0.012);
  g.falling = state.onGround ? 0 : Math.min(0, state.velY);
  g.land *= Math.exp(-dt * 15);
  const sprint = approach('sprint', state.sprinting && grounded ? 1 : 0, 10);
  const ready = approach('ready', state.aiming || state.firing ? 1 : 0, 19);
  const hz = g.hz = Math.min(2.72, Math.sqrt(move) * (1.53 + 0.78 * Math.min(1, move))) * (1 - 0.09 * crouch);
  const lastStep = Math.floor(state.animPhase / Math.PI);
  state.animPhase += dt * tau * hz;
  const stepped = grounded && Math.floor(state.animPhase / Math.PI) !== lastStep;
  if (!rig.leftFoot) return stepped; // External models may provide their own joints.
  g.breath += dt * 2.6;
  const cycle = Math.sin(state.animPhase) * move;
  const bounce = Math.cos(2 * state.animPhase) * Math.min(1, move) * 0.023;
  rig.visual.position.set(0, -0.33 * crouch - 0.105 * Math.min(1, move) - bounce - g.land, -0.11 * crouch);
  stride(rig, state, 1, rig.leftLeg, rig.leftKnee, rig.leftFoot);
  stride(rig, state, -1, rig.rightLeg, rig.rightKnee, rig.rightFoot);

  const lean = 0.07 + 0.17 * crouch + 0.115 * forward * move + 0.075 * sprint - 0.29 * slide + g.land;
  const twist = mix(-0.24, -0.37, ready) + 0.071 * cycle + 0.077 * right * move;
  const chest = rig.upperBody;
  chest.position.y = 0.98 + Math.sin(g.breath) * 0.005;
  chest.rotation.set(lean - state.pitch * 0.26, twist, 0.09 * right * move + 0.028 * cycle, 'YXZ');
  rig.head.rotation.set(-lean - state.pitch * 0.59, -twist, -chest.rotation.z * 0.64, 'YXZ');
  rig.parachuteGroup.visible = Boolean(state.parachuting);
  const reload = state.reloadProgress || 0;
  const cant = Math.sin(reload * Math.PI);
  const carry = (1 - ready) * (0.36 + 0.4 * sprint + 0.09 * air);
  const gun = rig.weaponMount;
  gun.position.set(-0.128 + 0.045 * cant, 0.423 + ready * 0.107 - carry * 0.18 + bounce * 0.32, 0.249 + 0.02 * cycle);
  gun.rotation.set(-lean - state.pitch * 0.74 + carry * 0.66 - cant * 0.25,
    -twist + carry * 0.52, -0.09 - cant * 0.75 + cycle * 0.05, 'YXZ');
  rig.reloadMag.visible = reload > 0.15 && reload < 0.85;
  reachGrip(rig, -1, rig.rightArm, rig.rightElbow, reload);
  reachGrip(rig, 1, rig.leftArm, rig.leftElbow, reload);
  return stepped;
}
