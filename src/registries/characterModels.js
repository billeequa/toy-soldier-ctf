import * as THREE from 'three';

/**
 * REALISTIC FORTNITE-STYLE CHARACTER MODELS & MOTION PROFILES
 * ===========================================================
 * - Athletic stylized human proportions (tapered chest, tactical vest & pouches,
 *   sculpted head/helmet/comms headset, articulated elbows & knees, combat boots)
 * - Reduced, smoother vertical hop-stride (no excessive bouncing or waddling)
 * - Full Crouch stance (Ctrl) & Visible 3rd-Person Reload Animation (mag swap!)
 */

function animateSoldier(rig, state, dt, cfg) {
  const {
    moveRatio,
    onGround,
    inVehicle,
    velY = 0,
    crouchBlend = 0,
    reloadProgress = 0, // 0 when not reloading, 0..1 during reload
    pitch = 0,
  } = state;

  state.smoothMove = state.smoothMove ?? 0;
  const targetMove = inVehicle ? 0 : Math.min(1.15, moveRatio);
  state.smoothMove += (targetMove - state.smoothMove) * (1 - Math.exp(-11 * dt));
  const m = state.smoothMove;

  // Crouch offsets (lowers hips smoothly & bends knees)
  const crouchDrop = crouchBlend * 0.44;
  const crouchLean = crouchBlend * 0.18;

  if (inVehicle) {
    rig.visual.position.y += (0 - rig.visual.position.y) * Math.min(1, dt * 14);
    rig.visual.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 14));
    rig.visual.rotation.set(0, 0, 0);
    rig.leftLeg.rotation.x *= Math.max(0, 1 - dt * 12);
    rig.rightLeg.rotation.x *= Math.max(0, 1 - dt * 12);
    if (rig.leftKnee) rig.leftKnee.rotation.x *= Math.max(0, 1 - dt * 12);
    if (rig.rightKnee) rig.rightKnee.rotation.x *= Math.max(0, 1 - dt * 12);
    _applyArmsAndReload(rig, pitch, reloadProgress, 0, dt);
    return false;
  }

  let landedHop = false;

  if (!onGround) {
    rig.visual.position.y += (0 - rig.visual.position.y) * Math.min(1, dt * 12);
    const airStretch = Math.max(-0.06, Math.min(0.1, velY * 0.007));
    rig.visual.scale.lerp(new THREE.Vector3(1 - airStretch * 0.35, 1 + airStretch, 1 - airStretch * 0.35), Math.min(1, dt * 12));
    rig.visual.rotation.z *= Math.max(0, 1 - dt * 12);
    rig.visual.rotation.x += (0.09 - rig.visual.rotation.x) * Math.min(1, dt * 8);

    rig.leftLeg.rotation.x += (-0.42 - rig.leftLeg.rotation.x) * Math.min(1, dt * 10);
    rig.rightLeg.rotation.x += (0.24 - rig.rightLeg.rotation.x) * Math.min(1, dt * 10);
    if (rig.leftKnee) rig.leftKnee.rotation.x += (0.72 - rig.leftKnee.rotation.x) * Math.min(1, dt * 10);
    if (rig.rightKnee) rig.rightKnee.rotation.x += (0.55 - rig.rightKnee.rotation.x) * Math.min(1, dt * 10);
    _applyArmsAndReload(rig, pitch, reloadProgress, 0, dt);
    return false;
  }

  if (m > 0.04) {
    const prevCycle = Math.floor(state.animPhase / Math.PI);
    state.animPhase += dt * cfg.hopFreq * (0.8 + m * 0.32) * (1 - crouchBlend * 0.25);
    const curCycle = Math.floor(state.animPhase / Math.PI);
    if (curCycle > prevCycle) landedHop = true;

    const s = Math.sin(state.animPhase);
    const hopArc = Math.pow(Math.abs(s), 0.9);
    // Toned-down, crisp vertical hop-stride (even flatter when crouched!)
    const targetY = hopArc * cfg.hopHeight * m * (1 - crouchBlend * 0.7) - crouchDrop;
    rig.visual.position.y += (targetY - rig.visual.position.y) * Math.min(1, dt * 20);

    const stretch = (hopArc - 0.35) * cfg.squashAmount * m * (1 - crouchBlend * 0.6);
    rig.visual.scale.lerp(new THREE.Vector3(1 - stretch * 0.35, 1 + stretch, 1 - stretch * 0.35), Math.min(1, dt * 16));

    rig.visual.rotation.z += (s * cfg.tiltAmount * m - rig.visual.rotation.z) * Math.min(1, dt * 14);
    rig.visual.rotation.x += (0.09 * m + crouchLean - rig.visual.rotation.x) * Math.min(1, dt * 12);

    const stride = s * m * (1 - crouchBlend * 0.35);
    const baseHipBend = -crouchBlend * 0.82;
    const baseKneeBend = crouchBlend * 1.38;
    rig.leftLeg.rotation.x = baseHipBend + stride * cfg.legSwing;
    rig.rightLeg.rotation.x = baseHipBend - stride * cfg.legSwing;
    if (rig.leftKnee) rig.leftKnee.rotation.x = baseKneeBend + Math.max(0, -stride) * 0.78;
    if (rig.rightKnee) rig.rightKnee.rotation.x = baseKneeBend + Math.max(0, stride) * 0.78;

    _applyArmsAndReload(rig, pitch, reloadProgress, stride, dt);
  } else {
    state.animPhase += dt * 2.0;
    const breath = Math.sin(state.animPhase) * 0.012;
    rig.visual.position.y += (-crouchDrop - rig.visual.position.y) * Math.min(1, dt * 14);
    rig.visual.scale.lerp(new THREE.Vector3(1 - breath * 0.3, 1 + breath, 1 - breath * 0.3), Math.min(1, dt * 10));
    rig.visual.rotation.z *= Math.max(0, 1 - dt * 12);
    rig.visual.rotation.x += (crouchLean - rig.visual.rotation.x) * Math.min(1, dt * 12);

    const baseHipBend = -crouchBlend * 0.85;
    const baseKneeBend = crouchBlend * 1.42;
    rig.leftLeg.rotation.x += (baseHipBend - rig.leftLeg.rotation.x) * Math.min(1, dt * 12);
    rig.rightLeg.rotation.x += (baseHipBend - rig.rightLeg.rotation.x) * Math.min(1, dt * 12);
    if (rig.leftKnee) rig.leftKnee.rotation.x += (baseKneeBend - rig.leftKnee.rotation.x) * Math.min(1, dt * 12);
    if (rig.rightKnee) rig.rightKnee.rotation.x += (baseKneeBend - rig.rightKnee.rotation.x) * Math.min(1, dt * 12);

    _applyArmsAndReload(rig, pitch, reloadProgress, 0, dt);
  }

  return landedHop;
}

/**
 * Two-handed tactical rifle grip + clearly visible 3rd-person magazine reload animation!
 */
function _applyArmsAndReload(rig, pitch, reloadProgress, stride, dt) {
  const t = Math.min(1, dt * 16);
  const isReloading = reloadProgress > 0.001 && reloadProgress < 0.999;

  if (rig.reloadMag) {
    rig.reloadMag.visible = isReloading && reloadProgress > 0.12 && reloadProgress < 0.86;
  }

  if (isReloading) {
    // Stage 1 (0..0.3): tilt gun sideways & reach left hand to mag well
    // Stage 2 (0.3..0.6): drop left arm to belt pouch to grab fresh mag
    // Stage 3 (0.6..0.85): push fresh mag solidly up into gun
    // Stage 4 (0.85..1.0): rack bolt / return to ready!
    const cant = Math.sin(reloadProgress * Math.PI);
    const rArmX = -Math.PI * 0.36 - cant * 0.25;
    const rArmZ = -cant * 0.45;
    rig.rightArm.rotation.x += (rArmX - rig.rightArm.rotation.x) * t;
    rig.rightArm.rotation.z += (rArmZ - rig.rightArm.rotation.z) * t;
    if (rig.weaponMount) {
      rig.weaponMount.rotation.z += (cant * 0.68 - rig.weaponMount.rotation.z) * t;
    }

    let lArmX = -1.1;
    let lArmZ = 0.52;
    if (reloadProgress < 0.28) {
      lArmX = -1.25;
      lArmZ = 0.58;
    } else if (reloadProgress < 0.58) {
      // Reach down to tactical belt pouch for new magazine
      lArmX = -0.25;
      lArmZ = 0.22;
    } else if (reloadProgress < 0.84) {
      // Shove fresh magazine upward into rifle!
      lArmX = -1.32;
      lArmZ = 0.62;
    } else {
      // Bolt rack tap
      lArmX = -1.45;
      lArmZ = 0.48;
    }
    rig.leftArm.rotation.x += (lArmX - rig.leftArm.rotation.x) * t;
    rig.leftArm.rotation.z += (lArmZ - rig.leftArm.rotation.z) * t;
    return;
  }

  // Normal Fortnite-style ready two-handed stance
  const rAimX = -Math.PI * 0.44 - pitch * 0.62;
  rig.rightArm.rotation.x += (rAimX - rig.rightArm.rotation.x) * t;
  rig.rightArm.rotation.z += (-0.06 - rig.rightArm.rotation.z) * t;
  if (rig.weaponMount) {
    rig.weaponMount.rotation.z += (0 - rig.weaponMount.rotation.z) * t;
  }

  // Left arm reaches across to support weapon foregrip (swings gently while running)
  const lAimX = -Math.PI * 0.36 - pitch * 0.5 + stride * 0.14;
  rig.leftArm.rotation.x += (lAimX - rig.leftArm.rotation.x) * t;
  rig.leftArm.rotation.z += (0.48 - rig.leftArm.rotation.z) * t;
}

export const MOTION_PROFILES = {
  tactical_hop: {
    hopHeight: 0.24, // toned-down, crisp, less bouncy!
    hopFreq: 6.4,
    squashAmount: 0.08,
    tiltAmount: 0.015,
    legSwing: 0.72,
    animate(rig, state, dt) {
      return animateSoldier(rig, state, dt, this);
    },
  },

  heavy_stride: {
    hopHeight: 0.14,
    hopFreq: 5.2,
    squashAmount: 0.07,
    tiltAmount: 0.02,
    legSwing: 0.58,
    animate(rig, state, dt) {
      return animateSoldier(rig, state, dt, this);
    },
  },

  agile_bound: {
    hopHeight: 0.34,
    hopFreq: 7.4,
    squashAmount: 0.11,
    tiltAmount: 0.015,
    legSwing: 0.84,
    animate(rig, state, dt) {
      return animateSoldier(rig, state, dt, this);
    },
  },
};

function buildRealisticStylizedRig(teamColors, options = {}) {
  const { scale = 1.0, build = 1.0, helmetStyle = 'tactical' } = options;

  const root = new THREE.Group();
  const visual = new THREE.Group();
  root.add(visual);

  const jacketMat = new THREE.MeshStandardMaterial({ color: teamColors.primary, roughness: 0.62, metalness: 0.05 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x262e38, roughness: 0.58, metalness: 0.18 });
  const accentMat = new THREE.MeshStandardMaterial({ color: teamColors.accent, roughness: 0.45, metalness: 0.15 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: teamColors.dark, roughness: 0.72 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe6b58f, roughness: 0.56 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x1b2026, roughness: 0.78 });
  const pouchMat = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.7 });

  // Realistic athletic legs with knee pads, cargo pockets, and contoured combat boots
  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.145 * build, 0.86, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.095 * build, 0.28, 8, 12), pantsMat);
    thigh.position.y = -0.2;
    thigh.castShadow = true;
    hip.add(thigh);

    // Thigh tactical holster/pouch
    const holster = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.1), pouchMat);
    holster.position.set(side * 0.1 * build, -0.2, 0.01);
    hip.add(holster);

    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0);
    hip.add(knee);

    const kneePad = new THREE.Mesh(new THREE.CapsuleGeometry(0.065 * build, 0.05, 6, 10), vestMat);
    kneePad.position.set(0, 0.01, 0.065 * build);
    knee.add(kneePad);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.078 * build, 0.26, 8, 12), pantsMat);
    shin.position.y = -0.2;
    shin.castShadow = true;
    knee.add(shin);

    // Sculpted combat boot + sole
    const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.076 * build, 0.084 * build, 0.15, 10), bootMat);
    bootShaft.position.set(0, -0.36, 0.01);
    bootShaft.castShadow = true;
    const bootFoot = new THREE.Mesh(new THREE.CapsuleGeometry(0.068 * build, 0.14, 6, 10).rotateX(Math.PI / 2), bootMat);
    bootFoot.position.set(0, -0.4, 0.075);
    bootFoot.castShadow = true;
    knee.add(bootShaft, bootFoot);

    return { hip, knee };
  };

  const legL = makeLeg(-1);
  const legR = makeLeg(1);
  visual.add(legL.hip, legR.hip);

  // Utility belt with front buckle & side mag pouches
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.21 * build, 0.2 * build, 0.18, 14), pantsMat);
  pelvis.position.y = 0.88;
  pelvis.scale.set(1.06, 1, 0.78);
  visual.add(pelvis);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.225 * build, 0.225 * build, 0.09, 14), vestMat);
  belt.position.y = 0.94;
  belt.scale.set(1.06, 1, 0.8);
  visual.add(belt);

  // Athletic tapered upper torso (Fortnite-style clean human proportions)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.275 * build, 0.2 * build, 0.56, 16), jacketMat);
  torso.position.y = 1.24;
  torso.scale.set(1.08, 1, 0.72);
  torso.castShadow = true;
  visual.add(torso);

  // Detailed tactical plate carrier vest + 3 front magazine pouches + radio antenna!
  const plateFront = new THREE.Mesh(new THREE.BoxGeometry(0.38 * build, 0.38, 0.09), vestMat);
  plateFront.position.set(0, 1.24, 0.18 * build);
  plateFront.castShadow = true;
  const plateBack = new THREE.Mesh(new THREE.BoxGeometry(0.36 * build, 0.38, 0.09), vestMat);
  plateBack.position.set(0, 1.24, -0.18 * build);
  visual.add(plateFront, plateBack);

  for (let p = -1; p <= 1; p++) {
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.09 * build, 0.13, 0.06), pouchMat);
    pouch.position.set(p * 0.11 * build, 1.12, 0.24 * build);
    visual.add(pouch);
  }

  // Team shoulder patches / collar + backpack with comms antenna
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.14 * build, 0.038, 8, 14).rotateX(Math.PI / 2), vestMat);
  collar.position.y = 1.52;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.13, 10), skinMat);
  neck.position.y = 1.56;
  visual.add(collar, neck);

  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.3 * build, 0.38, 0.16), pouchMat);
  pack.position.set(0, 1.26, -0.27 * build);
  pack.castShadow = true;
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.42, 6), vestMat);
  antenna.position.set(-0.12 * build, 1.58, -0.28 * build);
  visual.add(pack, antenna);

  // Realistic sculpted Head + Tactical Helmet + Comms Headset / Visor
  const head = new THREE.Group();
  head.position.set(0, 1.72, 0);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.165, 16, 14), skinMat);
  cranium.scale.set(0.92, 1.08, 0.96);
  cranium.castShadow = true;
  head.add(cranium);

  // Subtle nose & tactical sunglasses/goggles
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.055, 6).rotateX(Math.PI / 2), skinMat);
  nose.position.set(0, -0.01, 0.165);
  head.add(nose);

  if (helmetStyle === 'heavy') {
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.205, 16, 14), vestMat);
    helm.position.y = 0.025;
    helm.castShadow = true;
    const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.155, 0.11, 14), vestMat);
    jaw.position.set(0, -0.08, 0.02);
    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.195, 0.195, 0.085, 16, 1, true, -0.9, 1.8),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.4, roughness: 0.15, metalness: 0.7, side: THREE.DoubleSide })
    );
    visor.position.set(0, 0.02, 0.015);
    head.add(helm, jaw, visor);
  } else if (helmetStyle === 'scout') {
    const capDome = new THREE.Mesh(new THREE.SphereGeometry(0.175, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.54), pantsMat);
    capDome.position.y = 0.04;
    const capBill = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.02, 12, 1, false, -0.9, 1.8), pantsMat);
    capBill.position.set(0, 0.05, 0.08);
    const shades = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.052, 0.06), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.8 }));
    shades.position.set(0, 0.02, 0.14);
    head.add(capDome, capBill, shades);
  } else {
    // Modern Ops-Core tactical helmet + earpro headset + NVG mount + ballistic eyewear
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.195, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), vestMat);
    helm.position.y = 0.035;
    helm.castShadow = true;
    const nvgMount = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.06, 0.045), accentMat);
    nvgMount.position.set(0, 0.11, 0.18);
    const shades = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 0.06), new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.15, metalness: 0.85 }));
    shades.position.set(0, 0.015, 0.145);
    head.add(helm, nvgMount, shades);

    // Tactical comms ear cups
    for (const sx of [-0.175, 0.175]) {
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.045, 10).rotateZ(Math.PI / 2), pouchMat);
      ear.position.set(sx, 0.0, 0);
      head.add(ear);
    }
  }
  visual.add(head);

  // Articulated Arms with shoulder guards, sleeves, forearms, gloves
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.32 * build, 1.44, 0);

    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.095 * build, 10, 10), jacketMat);
    cap.castShadow = true;
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.068 * build, 0.18, 6, 10), jacketMat);
    upper.position.y = -0.14;
    upper.castShadow = true;
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.058 * build, 0.18, 6, 10), skinMat);
    forearm.position.y = -0.34;
    forearm.castShadow = true;
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.062 * build, 8, 8), vestMat);
    glove.position.y = -0.47;

    shoulder.add(cap, upper, forearm, glove);
    return shoulder;
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  rightArm.rotation.x = -Math.PI * 0.44;
  visual.add(leftArm, rightArm);

  // Visible magazine held by left hand during reload animation!
  const reloadMag = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.17, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.6 })
  );
  reloadMag.position.set(0, -0.48, 0.06);
  reloadMag.visible = false;
  leftArm.add(reloadMag);

  const weaponMount = new THREE.Group();
  weaponMount.position.set(0, -0.48, 0.12);
  weaponMount.rotation.x = Math.PI * 0.44;
  rightArm.add(weaponMount);

  const flagMount = new THREE.Group();
  flagMount.position.set(0, 1.32, -0.38 * build);
  visual.add(flagMount);

  root.scale.setScalar(scale);

  return {
    root,
    visual,
    head,
    leftArm,
    rightArm,
    leftLeg: legL.hip,
    rightLeg: legR.hip,
    leftKnee: legL.knee,
    rightKnee: legR.knee,
    weaponMount,
    flagMount,
    reloadMag,
  };
}

export const CHARACTER_MODELS = {
  toy_soldier: {
    id: 'toy_soldier',
    name: 'Ranger Trooper',
    description: '1.0x tactical soldier — smooth athletic stride & crisp jump.',
    scale: 1.0,
    radius: 0.58,
    height: 1.9,
    eyeHeight: 1.62,
    moveSpeedMultiplier: 1.0,
    jumpMultiplier: 1.15,
    maxHpMultiplier: 1.0,
    hopSoundPitch: 1.0,
    motionProfile: MOTION_PROFILES.tactical_hop,
    buildRig: (teamColors) => buildRealisticStylizedRig(teamColors, { scale: 1.0, build: 1.0, helmetStyle: 'tactical' }),
  },

  heavy_trooper: {
    id: 'heavy_trooper',
    name: 'Heavy Vanguard',
    description: '1.32x armored specialist (+40% HP) — steady stride & heavy leap.',
    scale: 1.32,
    radius: 0.8,
    height: 2.48,
    eyeHeight: 2.1,
    moveSpeedMultiplier: 0.86,
    jumpMultiplier: 1.06,
    maxHpMultiplier: 1.4,
    hopSoundPitch: 0.72,
    motionProfile: MOTION_PROFILES.heavy_stride,
    buildRig: (teamColors) => buildRealisticStylizedRig(teamColors, { scale: 1.32, build: 1.16, helmetStyle: 'heavy' }),
  },

  tiny_scout: {
    id: 'tiny_scout',
    name: 'Recon Scout',
    description: '0.84x agile recon (+18% speed) — nimble bounds & high jump.',
    scale: 0.84,
    radius: 0.48,
    height: 1.6,
    eyeHeight: 1.35,
    moveSpeedMultiplier: 1.18,
    jumpMultiplier: 1.32,
    maxHpMultiplier: 0.85,
    hopSoundPitch: 1.28,
    motionProfile: MOTION_PROFILES.agile_bound,
    buildRig: (teamColors) => buildRealisticStylizedRig(teamColors, { scale: 0.84, build: 0.92, helmetStyle: 'scout' }),
  },
};

export function registerCharacterModel(def) {
  CHARACTER_MODELS[def.id] = def;
}

export function getCharacterModel(id) {
  return CHARACTER_MODELS[id] || CHARACTER_MODELS.toy_soldier;
}

export function listCharacterModels() {
  return Object.values(CHARACTER_MODELS);
}

export function createExternalModelDefinition({
  id,
  name,
  description = 'Custom external model',
  scale = 1.0,
  radius = 0.58,
  height = 1.9,
  eyeHeight = 1.62,
  moveSpeedMultiplier = 1.0,
  jumpMultiplier = 1.15,
  maxHpMultiplier = 1.0,
  motionProfile = MOTION_PROFILES.tactical_hop,
  loadMeshAsync,
}) {
  return {
    id,
    name,
    description,
    scale,
    radius,
    height,
    eyeHeight,
    moveSpeedMultiplier,
    jumpMultiplier,
    maxHpMultiplier,
    hopSoundPitch: 1.0 / Math.max(0.5, scale),
    motionProfile,
    buildRig(teamColors) {
      const root = new THREE.Group();
      const visual = new THREE.Group();
      root.add(visual);
      const dummy = () => new THREE.Group();
      const head = dummy();
      const leftArm = dummy();
      const rightArm = dummy();
      const leftLeg = dummy();
      const rightLeg = dummy();
      const leftKnee = dummy();
      const rightKnee = dummy();
      const weaponMount = new THREE.Group();
      weaponMount.position.set(0.34, 1.1, 0.3);
      const flagMount = new THREE.Group();
      flagMount.position.set(0, 1.3, -0.38);
      visual.add(head, leftArm, rightArm, leftLeg, rightLeg, weaponMount, flagMount);
      root.scale.setScalar(scale);

      if (typeof loadMeshAsync === 'function') {
        Promise.resolve(loadMeshAsync(teamColors)).then((obj) => {
          if (obj) visual.add(obj);
        });
      }
      return { root, visual, head, leftArm, rightArm, leftLeg, rightLeg, leftKnee, rightKnee, weaponMount, flagMount, reloadMag: null };
    },
  };
}
