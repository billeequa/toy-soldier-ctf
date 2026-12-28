import * as THREE from 'three';

/**
 * PLUGGABLE CHARACTER MODEL & MOTION PROFILE REGISTRY
 * ====================================================
 * Stylized rounded miniature soldiers (NO blocky cubes, NO circular stands):
 * articulated legs with knees & boots, smooth vertical up-and-down hopping,
 * and distinct slightly exaggerated jump arcs per model.
 */

function smoothHopAnimate(rig, state, dt, cfg) {
  const { moveRatio, onGround, inVehicle, velY = 0 } = state;

  // Smooth blend so starting/stopping movement never snaps
  state.smoothMove = state.smoothMove ?? 0;
  const targetMove = inVehicle ? 0 : Math.min(1.15, moveRatio);
  state.smoothMove += (targetMove - state.smoothMove) * Math.min(1, dt * 11);
  const m = state.smoothMove;

  if (inVehicle) {
    rig.visual.position.y += (0 - rig.visual.position.y) * Math.min(1, dt * 14);
    rig.visual.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 14));
    rig.visual.rotation.set(0, 0, 0);
    rig.leftLeg.rotation.x *= Math.max(0, 1 - dt * 12);
    rig.rightLeg.rotation.x *= Math.max(0, 1 - dt * 12);
    if (rig.leftKnee) rig.leftKnee.rotation.x *= Math.max(0, 1 - dt * 12);
    if (rig.rightKnee) rig.rightKnee.rotation.x *= Math.max(0, 1 - dt * 12);
    return false;
  }

  let landedHop = false;

  if (!onGround) {
    // Exaggerated mid-air jump pose: vertical stretch going up, knees tucked cleanly
    rig.visual.position.y += (0 - rig.visual.position.y) * Math.min(1, dt * 10);
    const airStretch = Math.max(-0.1, Math.min(0.16, velY * 0.011));
    const sx = 1 - airStretch * 0.42;
    const sy = 1 + airStretch;
    rig.visual.scale.lerp(new THREE.Vector3(sx, sy, sx), Math.min(1, dt * 12));
    rig.visual.rotation.z *= Math.max(0, 1 - dt * 12);
    rig.visual.rotation.x += (0.08 - rig.visual.rotation.x) * Math.min(1, dt * 8);

    // Tuck knees slightly in mid-air
    rig.leftLeg.rotation.x += (-0.52 - rig.leftLeg.rotation.x) * Math.min(1, dt * 10);
    rig.rightLeg.rotation.x += (0.28 - rig.rightLeg.rotation.x) * Math.min(1, dt * 10);
    if (rig.leftKnee) rig.leftKnee.rotation.x += (0.85 - rig.leftKnee.rotation.x) * Math.min(1, dt * 10);
    if (rig.rightKnee) rig.rightKnee.rotation.x += (0.65 - rig.rightKnee.rotation.x) * Math.min(1, dt * 10);
    return false;
  }

  if (m > 0.04) {
    const prevCycle = Math.floor(state.animPhase / Math.PI);
    state.animPhase += dt * cfg.hopFreq * (0.78 + m * 0.36);
    const curCycle = Math.floor(state.animPhase / Math.PI);
    if (curCycle > prevCycle) landedHop = true;

    // Pure smooth up-and-down vertical hop arc (minimal side-to-side!)
    const s = Math.sin(state.animPhase);
    const hopArc = Math.abs(s);
    const smoothArc = Math.pow(hopArc, 0.82);
    const targetY = smoothArc * cfg.hopHeight * m;
    rig.visual.position.y += (targetY - rig.visual.position.y) * Math.min(1, dt * 22);

    // Crisp vertical squash on push-off, gentle stretch at apex
    const stretch = (smoothArc - 0.36) * cfg.squashAmount * m;
    const sx = 1 - stretch * 0.4;
    const sy = 1 + stretch;
    rig.visual.scale.lerp(new THREE.Vector3(sx, sy, sx), Math.min(1, dt * 18));

    // Nearly zero side-to-side sway; gentle forward athletic lean
    rig.visual.rotation.z += (s * cfg.tiltAmount * m - rig.visual.rotation.z) * Math.min(1, dt * 14);
    rig.visual.rotation.x += (0.1 * m - rig.visual.rotation.x) * Math.min(1, dt * 12);

    // Articulated leg stride + knee bend on lift
    const stride = s * m;
    rig.leftLeg.rotation.x = stride * cfg.legSwing;
    rig.rightLeg.rotation.x = -stride * cfg.legSwing;
    if (rig.leftKnee) {
      rig.leftKnee.rotation.x = Math.max(0, -stride) * 0.85 + smoothArc * 0.28 * m;
    }
    if (rig.rightKnee) {
      rig.rightKnee.rotation.x = Math.max(0, stride) * 0.85 + smoothArc * 0.28 * m;
    }
    rig.leftArm.rotation.x = -stride * cfg.armSwing;
  } else {
    // Calm idle breathing
    state.animPhase += dt * 2.2;
    rig.visual.position.y += (0 - rig.visual.position.y) * Math.min(1, dt * 14);
    const breath = Math.sin(state.animPhase) * 0.018;
    rig.visual.scale.lerp(new THREE.Vector3(1 - breath * 0.4, 1 + breath, 1 - breath * 0.4), Math.min(1, dt * 10));
    rig.visual.rotation.z *= Math.max(0, 1 - dt * 12);
    rig.visual.rotation.x *= Math.max(0, 1 - dt * 12);
    rig.leftLeg.rotation.x *= Math.max(0, 1 - dt * 12);
    rig.rightLeg.rotation.x *= Math.max(0, 1 - dt * 12);
    if (rig.leftKnee) rig.leftKnee.rotation.x *= Math.max(0, 1 - dt * 12);
    if (rig.rightKnee) rig.rightKnee.rotation.x *= Math.max(0, 1 - dt * 12);
    rig.leftArm.rotation.x *= Math.max(0, 1 - dt * 12);
  }
  return landedHop;
}

export const MOTION_PROFILES = {
  vertical_hop: {
    hopHeight: 0.56,
    hopFreq: 7.0,
    squashAmount: 0.16,
    tiltAmount: 0.025, // very minimal side-to-side, clean vertical bounce
    armSwing: 0.65,
    legSwing: 0.82,
    animate(rig, state, dt) {
      return smoothHopAnimate(rig, state, dt, this);
    },
  },

  heavy_bound: {
    hopHeight: 0.34,
    hopFreq: 5.4,
    squashAmount: 0.14,
    tiltAmount: 0.035,
    armSwing: 0.48,
    legSwing: 0.64,
    animate(rig, state, dt) {
      return smoothHopAnimate(rig, state, dt, this);
    },
  },

  spring_hop: {
    hopHeight: 0.78,
    hopFreq: 8.8,
    squashAmount: 0.22,
    tiltAmount: 0.02,
    armSwing: 0.85,
    legSwing: 0.95,
    animate(rig, state, dt) {
      return smoothHopAnimate(rig, state, dt, this);
    },
  },
};

function buildStylizedSoldierRig(teamColors, options = {}) {
  const {
    scale = 1.0,
    build = 1.0, // shoulder/torso fullness
    helmetStyle = 'trooper',
  } = options;

  const root = new THREE.Group();
  const visual = new THREE.Group();
  root.add(visual);

  const uniformMat = new THREE.MeshStandardMaterial({
    color: teamColors.primary,
    roughness: 0.52,
    metalness: 0.06,
  });
  const armorMat = new THREE.MeshStandardMaterial({
    color: teamColors.dark,
    roughness: 0.42,
    metalness: 0.18,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: teamColors.accent,
    roughness: 0.4,
    metalness: 0.12,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xf1c29b,
    roughness: 0.58,
  });
  const gearMat = new THREE.MeshStandardMaterial({
    color: 0x262f3a,
    roughness: 0.65,
    metalness: 0.25,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x1e242b,
    roughness: 0.75,
  });

  // Articulated two-segment rounded legs with boots (NO base disc!)
  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.16 * build, 0.76, 0);

    // Rounded thigh
    const thigh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.105 * build, 0.22, 6, 10),
      armorMat
    );
    thigh.position.y = -0.18;
    thigh.castShadow = true;
    hip.add(thigh);

    // Knee joint
    const knee = new THREE.Group();
    knee.position.set(0, -0.36, 0);
    hip.add(knee);

    // Knee pad
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.085 * build, 8, 8), gearMat);
    pad.position.set(0, 0.01, 0.07 * build);
    knee.add(pad);

    // Shin
    const shin = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.085 * build, 0.2, 6, 10),
      uniformMat
    );
    shin.position.y = -0.18;
    shin.castShadow = true;
    knee.add(shin);

    // Rounded combat boot (foot extends slightly forward +Z)
    const bootAnkle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085 * build, 0.095 * build, 0.12, 10),
      bootMat
    );
    bootAnkle.position.set(0, -0.32, 0.01);
    bootAnkle.castShadow = true;
    knee.add(bootAnkle);

    const bootToe = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.078 * build, 0.12, 6, 10),
      bootMat
    );
    bootToe.rotation.x = Math.PI / 2;
    bootToe.position.set(0, -0.35, 0.075);
    bootToe.castShadow = true;
    knee.add(bootToe);

    return { hip, knee };
  };

  const legL = makeLeg(-1);
  const legR = makeLeg(1);
  visual.add(legL.hip, legR.hip);

  // Pelvis / Waist belt
  const pelvis = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24 * build, 0.22 * build, 0.2, 12),
    gearMat
  );
  pelvis.position.y = 0.78;
  pelvis.castShadow = true;
  visual.add(pelvis);

  // Tapered athletic torso (organic cylinder + rounded chest armor, not a box!)
  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.31 * build, 0.22 * build, 0.56, 14),
    uniformMat
  );
  torso.position.y = 1.12;
  torso.scale.set(1.05, 1, 0.76);
  torso.castShadow = true;
  visual.add(torso);

  // Sculpted chest plate / tactical vest
  const vest = new THREE.Mesh(
    new THREE.CylinderGeometry(0.325 * build, 0.255 * build, 0.36, 12),
    armorMat
  );
  vest.position.y = 1.16;
  vest.scale.set(1.04, 1, 0.8);
  vest.castShadow = true;
  visual.add(vest);

  // Rounded collar + neck
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.16 * build, 0.045, 8, 14), gearMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.4;
  visual.add(collar);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.14, 10), skinMat);
  neck.position.y = 1.46;
  visual.add(neck);

  // Sleek rounded tactical backpack
  const pack = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.16 * build, 0.22, 6, 10),
    gearMat
  );
  pack.position.set(0, 1.16, -0.25 * build);
  pack.scale.set(1.2, 1, 0.65);
  pack.castShadow = true;
  visual.add(pack);

  // Rounded Head + Helmet/Goggles
  const head = new THREE.Group();
  head.position.set(0, 1.66, 0);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), skinMat);
  skull.scale.set(0.96, 1.05, 0.98);
  skull.castShadow = true;
  head.add(skull);

  if (helmetStyle === 'heavy') {
    // Sleek full-face rounded juggernaut helmet + glowing visor
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.255, 14, 12), armorMat);
    shell.position.y = 0.03;
    shell.castShadow = true;
    head.add(shell);
    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.245, 0.245, 0.1, 14, 1, true, -0.85, 1.7),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
    );
    visor.position.set(0, 0.03, 0.02);
    head.add(visor);
  } else if (helmetStyle === 'scout') {
    // Sleek recon cap + wraparound tactical goggles
    const beret = new THREE.Mesh(
      new THREE.SphereGeometry(0.23, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      armorMat
    );
    beret.position.set(0.03, 0.05, -0.01);
    beret.rotation.z = -0.18;
    beret.castShadow = true;
    head.add(beret);

    const goggles = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.055, 0.18, 6, 8),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.2, metalness: 0.5 })
    );
    goggles.rotation.z = Math.PI / 2;
    goggles.position.set(0, 0.04, 0.18);
    head.add(goggles);
  } else {
    // Classic rounded combat helmet + sleek tactical visor goggles
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.245, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6),
      armorMat
    );
    dome.position.y = 0.04;
    dome.castShadow = true;
    head.add(dome);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.028, 8, 16), gearMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.04;
    head.add(rim);

    const goggles = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.05, 0.17, 6, 8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.25, metalness: 0.6 })
    );
    goggles.rotation.z = Math.PI / 2;
    goggles.position.set(0, 0.02, 0.185);
    head.add(goggles);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.04, 0.22),
      accentMat
    );
    stripe.position.set(0, 0.26, 0);
    head.add(stripe);
  }
  visual.add(head);

  // Rounded Arms with shoulder pauldrons & gloved hands
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.36 * build, 1.32, 0);

    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.115 * build, 10, 10), armorMat);
    pauldron.castShadow = true;
    shoulder.add(pauldron);

    const armTube = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.078 * build, 0.32, 6, 10),
      uniformMat
    );
    armTube.position.y = -0.22;
    armTube.castShadow = true;
    shoulder.add(armTube);

    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.075 * build, 8, 8), gearMat);
    glove.position.y = -0.43;
    shoulder.add(glove);

    return shoulder;
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  rightArm.rotation.x = -Math.PI * 0.42;
  visual.add(leftArm, rightArm);

  // Weapon mount attached to right hand
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0, -0.44, 0.12);
  weaponMount.rotation.x = Math.PI * 0.42;
  rightArm.add(weaponMount);

  // Flag mount attached to back
  const flagMount = new THREE.Group();
  flagMount.position.set(0, 1.25, -0.38 * build);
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
  };
}

export const CHARACTER_MODELS = {
  toy_soldier: {
    id: 'toy_soldier',
    name: 'Ranger Trooper',
    description: '1.0x agile soldier — smooth vertical hopping & crisp exaggerated jump.',
    scale: 1.0,
    radius: 0.62,
    height: 1.92,
    eyeHeight: 1.58,
    moveSpeedMultiplier: 1.0,
    jumpMultiplier: 1.24, // slightly exaggerated jump
    maxHpMultiplier: 1.0,
    hopSoundPitch: 1.0,
    motionProfile: MOTION_PROFILES.vertical_hop,
    buildRig: (teamColors) => buildStylizedSoldierRig(teamColors, { scale: 1.0, build: 1.0, helmetStyle: 'trooper' }),
  },

  heavy_trooper: {
    id: 'heavy_trooper',
    name: 'Heavy Vanguard',
    description: '1.38x armored juggernaut (+40% HP) — punchy heavy bounds & high-impact leap.',
    scale: 1.38,
    radius: 0.88,
    height: 2.62,
    eyeHeight: 2.15,
    moveSpeedMultiplier: 0.85,
    jumpMultiplier: 1.12,
    maxHpMultiplier: 1.4,
    hopSoundPitch: 0.68,
    motionProfile: MOTION_PROFILES.heavy_bound,
    buildRig: (teamColors) => buildStylizedSoldierRig(teamColors, { scale: 1.38, build: 1.18, helmetStyle: 'heavy' }),
  },

  tiny_scout: {
    id: 'tiny_scout',
    name: 'Recon Scout',
    description: '0.78x nimble scout (+22% speed) — lively vertical bounces & huge spring jump.',
    scale: 0.78,
    radius: 0.48,
    height: 1.5,
    eyeHeight: 1.22,
    moveSpeedMultiplier: 1.22,
    jumpMultiplier: 1.48,
    maxHpMultiplier: 0.85,
    hopSoundPitch: 1.38,
    motionProfile: MOTION_PROFILES.spring_hop,
    buildRig: (teamColors) => buildStylizedSoldierRig(teamColors, { scale: 0.78, build: 0.92, helmetStyle: 'scout' }),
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

/**
 * Helper adapter for porting external .GLB/.GLTF models later.
 */
export function createExternalModelDefinition({
  id,
  name,
  description = 'Custom external model',
  scale = 1.0,
  radius = 0.62,
  height = 1.92,
  eyeHeight = 1.58,
  moveSpeedMultiplier = 1.0,
  jumpMultiplier = 1.24,
  maxHpMultiplier = 1.0,
  motionProfile = MOTION_PROFILES.vertical_hop,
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
      weaponMount.position.set(0.36, 1.05, 0.32);
      const flagMount = new THREE.Group();
      flagMount.position.set(0, 1.25, -0.38);
      visual.add(head, leftArm, rightArm, leftLeg, rightLeg, weaponMount, flagMount);
      root.scale.setScalar(scale);

      if (typeof loadMeshAsync === 'function') {
        Promise.resolve(loadMeshAsync(teamColors)).then((obj) => {
          if (obj) visual.add(obj);
        });
      }
      return { root, visual, head, leftArm, rightArm, leftLeg, rightLeg, leftKnee, rightKnee, weaponMount, flagMount };
    },
  };
}
