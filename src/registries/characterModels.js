import * as THREE from '#three';
import { getCamoUniformTexture } from '../world/Textures.js';

/**
 * REALISTIC FORTNITE-STYLE SOLDIER MODEL & ATHLETIC LOCOMOTION
 * ============================================================
 * Single polished default tactical soldier with realistic running/sprinting,
 * smooth crouching, mid-air jump & parachute canopy, and visible 3rd-person reload.
 * Registry helpers remain intact so you can still port custom models later.
 */

function animateRealisticSoldier(rig, state, dt) {
  const {
    moveRatio,
    onGround,
    inVehicle,
    velY = 0,
    crouchBlend = 0,
    reloadProgress = 0,
    pitch = 0,
    parachuting = false,
  } = state;

  state.smoothMove = state.smoothMove ?? 0;
  const targetMove = inVehicle ? 0 : Math.min(1.2, moveRatio);
  state.smoothMove += (targetMove - state.smoothMove) * (1 - Math.exp(-12 * dt));
  const m = state.smoothMove;

  if (rig.parachuteGroup) {
    rig.parachuteGroup.visible = parachuting;
    if (parachuting) {
      rig.parachuteGroup.rotation.z = Math.sin(state.animPhase * 1.4) * 0.06;
    }
  }

  const crouchDrop = crouchBlend * 0.44;
  const crouchLean = crouchBlend * 0.16;

  if (inVehicle) {
    rig.visual.position.y += (0 - rig.visual.position.y) * Math.min(1, dt * 16);
    rig.visual.rotation.set(0, 0, 0);
    rig.leftLeg.rotation.x *= Math.max(0, 1 - dt * 12);
    rig.rightLeg.rotation.x *= Math.max(0, 1 - dt * 12);
    if (rig.leftKnee) rig.leftKnee.rotation.x *= Math.max(0, 1 - dt * 12);
    if (rig.rightKnee) rig.rightKnee.rotation.x *= Math.max(0, 1 - dt * 12);
    _applyArmsAndReload(rig, pitch, reloadProgress, 0, 0, dt);
    return false;
  }

  let steppedFoot = false;

  if (parachuting) {
    // Relaxed suspended parachute glide pose
    state.animPhase += dt * 2.2;
    rig.visual.position.y += (0 - rig.visual.position.y) * Math.min(1, dt * 10);
    rig.visual.rotation.x += (-0.06 - rig.visual.rotation.x) * Math.min(1, dt * 8);
    rig.visual.rotation.z += (Math.sin(state.animPhase) * 0.04 - rig.visual.rotation.z) * Math.min(1, dt * 8);
    rig.leftLeg.rotation.x += (-0.28 - rig.leftLeg.rotation.x) * Math.min(1, dt * 8);
    rig.rightLeg.rotation.x += (0.12 - rig.rightLeg.rotation.x) * Math.min(1, dt * 8);
    if (rig.leftKnee) rig.leftKnee.rotation.x += (0.45 - rig.leftKnee.rotation.x) * Math.min(1, dt * 8);
    if (rig.rightKnee) rig.rightKnee.rotation.x += (0.35 - rig.rightKnee.rotation.x) * Math.min(1, dt * 8);
    // Hands raised gripping parachute risers!
    rig.leftArm.rotation.x += (-2.55 - rig.leftArm.rotation.x) * Math.min(1, dt * 10);
    rig.leftArm.rotation.z += (-0.28 - rig.leftArm.rotation.z) * Math.min(1, dt * 10);
    rig.rightArm.rotation.x += (-2.55 - rig.rightArm.rotation.x) * Math.min(1, dt * 10);
    rig.rightArm.rotation.z += (0.28 - rig.rightArm.rotation.z) * Math.min(1, dt * 10);
    return false;
  }

  if (!onGround) {
    rig.visual.position.y += (0 - rig.visual.position.y) * Math.min(1, dt * 12);
    rig.visual.rotation.z *= Math.max(0, 1 - dt * 12);
    rig.visual.rotation.x += (0.08 - rig.visual.rotation.x) * Math.min(1, dt * 8);
    rig.leftLeg.rotation.x += (-0.38 - rig.leftLeg.rotation.x) * Math.min(1, dt * 10);
    rig.rightLeg.rotation.x += (0.22 - rig.rightLeg.rotation.x) * Math.min(1, dt * 10);
    if (rig.leftKnee) rig.leftKnee.rotation.x += (0.65 - rig.leftKnee.rotation.x) * Math.min(1, dt * 10);
    if (rig.rightKnee) rig.rightKnee.rotation.x += (0.48 - rig.rightKnee.rotation.x) * Math.min(1, dt * 10);
    _applyArmsAndReload(rig, pitch, reloadProgress, 0, 0, dt);
    return false;
  }

  if (m > 0.04) {
    // Realistic Fortnite-style athletic stride cycle (no goofy pogo hopping!)
    const prevCycle = Math.floor(state.animPhase / Math.PI);
    const strideFreq = 8.4 * (0.72 + m * 0.34) * (1 - crouchBlend * 0.25);
    state.animPhase += dt * strideFreq;
    if (Math.floor(state.animPhase / Math.PI) > prevCycle) steppedFoot = true;

    const s = Math.sin(state.animPhase);
    const c = Math.cos(state.animPhase);

    // Keep stride lift small so the boots read as planted.
    const bob = Math.abs(c) * 0.032 * m * (1 - crouchBlend * 0.6) - crouchDrop;
    rig.visual.position.y += (bob - rig.visual.position.y) * Math.min(1, dt * 22);

    // Clean athletic forward sprint lean, virtually zero side tilt
    const forwardLean = 0.075 * m + crouchLean;
    rig.visual.rotation.x += (forwardLean - rig.visual.rotation.x) * Math.min(1, dt * 14);
    rig.visual.rotation.z += (-s * 0.025 * m - rig.visual.rotation.z) * Math.min(1, dt * 14);
    if (rig.upperBody) {
      rig.upperBody.rotation.y += (s * 0.07 * m - rig.upperBody.rotation.y) * Math.min(1, dt * 14);
    }

    // Realistic hip swing + knee drive (leg bends as it swings forward, extends on push-off)
    const swingAmp = 0.78 * m * (1 - crouchBlend * 0.35);
    const baseHip = -crouchBlend * 0.84;
    const baseKnee = crouchBlend * 1.42;

    rig.leftLeg.rotation.x = baseHip - s * swingAmp;
    rig.rightLeg.rotation.x = baseHip + s * swingAmp;

    // Knee bends strongly during swing-through phase (when leg lifts behind & drives forward)
    const lKneeDrive = Math.max(0, s * 0.95 + c * 0.45) * m;
    const rKneeDrive = Math.max(0, -s * 0.95 - c * 0.45) * m;
    if (rig.leftKnee) rig.leftKnee.rotation.x = baseKnee + lKneeDrive * 0.92;
    if (rig.rightKnee) rig.rightKnee.rotation.x = baseKnee + rKneeDrive * 0.92;

    _applyArmsAndReload(rig, pitch, reloadProgress, s * m, c * m, dt);
  } else {
    state.animPhase += dt * 1.9;
    rig.visual.position.y += (-crouchDrop + Math.sin(state.animPhase) * 0.012 - rig.visual.position.y) * Math.min(1, dt * 14);
    rig.visual.rotation.z *= Math.max(0, 1 - dt * 12);
    rig.visual.rotation.x += (crouchLean - rig.visual.rotation.x) * Math.min(1, dt * 12);
    if (rig.upperBody) rig.upperBody.rotation.y *= Math.max(0, 1 - dt * 12);

    const baseHip = -crouchBlend * 0.85;
    const baseKnee = crouchBlend * 1.44;
    rig.leftLeg.rotation.x += (baseHip - rig.leftLeg.rotation.x) * Math.min(1, dt * 12);
    rig.rightLeg.rotation.x += (baseHip - rig.rightLeg.rotation.x) * Math.min(1, dt * 12);
    if (rig.leftKnee) rig.leftKnee.rotation.x += (baseKnee - rig.leftKnee.rotation.x) * Math.min(1, dt * 12);
    if (rig.rightKnee) rig.rightKnee.rotation.x += (baseKnee - rig.rightKnee.rotation.x) * Math.min(1, dt * 12);

    _applyArmsAndReload(rig, pitch, reloadProgress, 0, 0, dt);
  }

  return steppedFoot;
}

function _applyArmsAndReload(rig, pitch, reloadProgress, strideS, strideC, dt) {
  const t = Math.min(1, dt * 16);
  const isReloading = reloadProgress > 0.001 && reloadProgress < 0.999;

  if (rig.reloadMag) {
    rig.reloadMag.visible = isReloading && reloadProgress > 0.12 && reloadProgress < 0.86;
  }

  if (isReloading) {
    const cant = Math.sin(reloadProgress * Math.PI);
    const rArmX = -Math.PI * 0.36 - cant * 0.24;
    const rArmZ = -cant * 0.44;
    rig.rightArm.rotation.x += (rArmX - rig.rightArm.rotation.x) * t;
    rig.rightArm.rotation.z += (rArmZ - rig.rightArm.rotation.z) * t;
    if (rig.weaponMount) {
      rig.weaponMount.rotation.z += (cant * 0.65 - rig.weaponMount.rotation.z) * t;
    }

    let lArmX = -1.15;
    let lArmZ = 0.52;
    if (reloadProgress < 0.28) {
      lArmX = -1.25;
      lArmZ = 0.56;
    } else if (reloadProgress < 0.58) {
      lArmX = -0.22;
      lArmZ = 0.2;
    } else if (reloadProgress < 0.84) {
      lArmX = -1.32;
      lArmZ = 0.6;
    } else {
      lArmX = -1.44;
      lArmZ = 0.46;
    }
    rig.leftArm.rotation.x += (lArmX - rig.leftArm.rotation.x) * t;
    rig.leftArm.rotation.z += (lArmZ - rig.leftArm.rotation.z) * t;
    return;
  }

  // Smooth Fortnite-style weapon-ready upper body with subtle run sway
  const rAimX = -Math.PI * 0.44 - pitch * 0.6 + strideC * 0.04;
  rig.rightArm.rotation.x += (rAimX - rig.rightArm.rotation.x) * t;
  rig.rightArm.rotation.z += (-0.06 - rig.rightArm.rotation.z) * t;
  if (rig.weaponMount) {
    rig.weaponMount.rotation.z += (0 - rig.weaponMount.rotation.z) * t;
  }

  const lAimX = -Math.PI * 0.36 - pitch * 0.5 + strideS * 0.08;
  rig.leftArm.rotation.x += (lAimX - rig.leftArm.rotation.x) * t;
  rig.leftArm.rotation.z += (0.48 - rig.leftArm.rotation.z) * t;
}

export const MOTION_PROFILES = {
  realistic_tactical: {
    animate(rig, state, dt) {
      return animateRealisticSoldier(rig, state, dt);
    },
  },
};

function buildSoldierRig(teamColors) {
  const root = new THREE.Group();
  const visual = new THREE.Group();
  root.add(visual);

  const camoTex = getCamoUniformTexture();
  const shirtMat = new THREE.MeshStandardMaterial({ color: teamColors.primary, map: camoTex, roughness: 0.93 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x5d5d47, map: camoTex, roughness: 0.94 });
  const accentMat = new THREE.MeshStandardMaterial({ color: teamColors.accent, roughness: 0.9 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: teamColors.dark, map: camoTex, roughness: 0.78 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe3b18a, roughness: 0.56 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x2c221b, roughness: 0.85 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x24201c, roughness: 0.84 });
  const pouchMat = new THREE.MeshStandardMaterial({ color: 0x4b4a3c, roughness: 0.82 });

  // Fortnite-proportioned athletic legs (cargo pants, single right knee pad, combat boots)
  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.135, 0.9, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.3, 8, 12), pantsMat);
    thigh.position.y = -0.21;
    thigh.castShadow = true;
    hip.add(thigh);

    // Side drop-leg cargo pouch / holster
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.15, 0.105), pouchMat);
    cargo.position.set(side * 0.09, -0.22, 0.01);
    hip.add(cargo);

    const knee = new THREE.Group();
    knee.position.set(0, -0.44, 0);
    hip.add(knee);

    // Asymmetric light-military knee pad (signature Fortnite tactical style!)
    if (side > 0) {
      const kneePad = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.042, 6, 10), vestMat);
      kneePad.position.set(0, 0.01, 0.062);
      knee.add(kneePad);
    }

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.28, 8, 12), pantsMat);
    shin.position.y = -0.21;
    shin.castShadow = true;
    knee.add(shin);

    // Lace-up tactical boots
    const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.082, 0.16, 10), bootMat);
    bootShaft.position.set(0, -0.37, 0.01);
    bootShaft.castShadow = true;
    const bootFoot = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.145, 6, 10).rotateX(Math.PI / 2), bootMat);
    bootFoot.position.set(0, -0.41, 0.078);
    bootFoot.castShadow = true;
    knee.add(bootShaft, bootFoot);

    return { hip, knee };
  };

  const legL = makeLeg(-1);
  const legR = makeLeg(1);
  visual.add(legL.hip, legR.hip);

  // Tapered athletic waist + tactical utility belt with canteen
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.188, 0.18, 14), pantsMat);
  pelvis.position.y = 0.92;
  pelvis.scale.set(1.06, 1, 0.76);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.08, 14), bootMat);
  belt.position.y = 0.98;
  belt.scale.set(1.06, 1, 0.78);
  const canteen = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.06, 6, 8), pouchMat);
  canteen.position.set(-0.21, 0.96, -0.05);
  visual.add(pelvis, belt, canteen);

  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.98, 0);
  visual.add(upperBody);

  // Clean athletic Fortnite torso (light combat shirt, NOT bulky armor!)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.185, 0.56, 16), shirtMat);
  torso.position.y = 0.29;
  torso.scale.set(1.08, 1, 0.7);
  torso.castShadow = true;
  upperBody.add(torso);

  // Light tactical chest rig + shoulder straps + 3 slim mag pouches + comms radio
  const rigFront = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.065), vestMat);
  rigFront.position.set(0, 0.24, 0.165);
  for (const sx of [-0.12, 0.12]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.28, 0.34), vestMat);
    strap.position.set(sx, 0.42, 0);
    upperBody.add(strap);
  }
  for (let p = -1; p <= 1; p++) {
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.12, 0.05), pouchMat);
    pouch.position.set(p * 0.095, 0.18, 0.21);
    upperBody.add(pouch);
  }

  // Bandana/scarf neck wrap + slim field pack + whip antenna
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.036, 8, 14).rotateX(Math.PI / 2), accentMat);
  scarf.position.y = 0.56;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.082, 0.13, 10), skinMat);
  neck.position.y = 0.61;
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.13), pouchMat);
  pack.position.set(0, 0.3, -0.23);
  pack.castShadow = true;
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.01, 0.38, 6), bootMat);
  antenna.position.set(-0.1, 0.6, -0.24);
  upperBody.add(rigFront, scarf, neck, pack, antenna);

  // Sculpted Fortnite-style Head: distinct face, eyes, brows, hair, & light patrol helmet with resting goggles!
  const head = new THREE.Group();
  head.position.set(0, 0.77, 0);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 14), skinMat);
  cranium.scale.set(0.92, 1.09, 0.96);
  cranium.castShadow = true;
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.14), skinMat);
  jaw.position.set(0, -0.095, 0.025);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.048, 6).rotateX(Math.PI / 2), skinMat);
  nose.position.set(0, -0.015, 0.155);

  // Expressive eyes & eyebrows
  const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
  for (const sx of [-0.052, 0.052]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.022, 0.02), eyeWhiteMat);
    eye.position.set(sx, 0.015, 0.14);
    const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.018, 0.024), pupilMat);
    pupil.position.set(sx, 0.015, 0.143);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.012, 0.025), hairMat);
    brow.position.set(sx, 0.042, 0.142);
    head.add(eye, pupil, brow);
  }

  // Hair back/sides peeking cleanly under light military helmet
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.158, 12, 10, 0, Math.PI * 2, Math.PI * 0.25, Math.PI * 0.45), hairMat);
  hairBack.position.set(0, 0.01, -0.02);

  // Light tactical field helmet + goggles resting up on helmet brow!
  const helm = new THREE.Mesh(
    new THREE.SphereGeometry(0.182, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
    vestMat
  );
  helm.position.y = 0.045;
  helm.castShadow = true;

  const goggleStrap = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.016, 6, 16).rotateX(Math.PI / 2), bootMat);
  goggleStrap.position.y = 0.085;
  const goggleFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.062, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.2, metalness: 0.75 })
  );
  goggleFrame.position.set(0, 0.095, 0.165);
  const goggleTint = new THREE.Mesh(
    new THREE.BoxGeometry(0.17, 0.042, 0.055),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.15, metalness: 0.5 })
  );
  goggleTint.position.set(0, 0.095, 0.168);

  head.add(cranium, jaw, nose, hairBack, helm, goggleStrap, goggleFrame, goggleTint);
  upperBody.add(head);

  const teamPatch = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.07, 0.018), accentMat);
  teamPatch.position.set(0, 0.34, -0.235);
  upperBody.add(teamPatch);

  // Articulated Arms with rolled-up sleeves, bare forearms & fingerless tactical gloves!
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.295, 0.48, 0);

    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), shirtMat);
    cap.castShadow = true;
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.17, 6, 10), shirtMat);
    upper.position.y = -0.14;
    upper.castShadow = true;
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.04, 10), shirtMat);
    cuff.position.y = -0.23;
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.19, 6, 10), skinMat);
    forearm.position.y = -0.34;
    forearm.castShadow = true;
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.056, 8, 8), bootMat);
    glove.position.y = -0.47;

    const patch = new THREE.Mesh(new THREE.BoxGeometry(0.023, 0.074, 0.098), accentMat);
    patch.position.set(side * 0.068, -0.095, -0.013);
    shoulder.add(cap, upper, cuff, forearm, glove, patch);
    return shoulder;
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  rightArm.rotation.x = -Math.PI * 0.44;
  upperBody.add(leftArm, rightArm);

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
  flagMount.position.set(0, 0.38, -0.36);
  upperBody.add(flagMount);

  // Built-in 3D Tactical Parachute Canopy + Risers (visible automatically on heli bailout!)
  const parachuteGroup = new THREE.Group();
  parachuteGroup.position.set(0, 0.65, -0.1);
  parachuteGroup.visible = false;

  const canopyMat = new THREE.MeshStandardMaterial({
    color: teamColors.primary,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  const canopyStripeMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(2.35, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.46),
    canopyMat
  );
  canopy.scale.set(1.15, 0.72, 0.9);
  canopy.position.y = 3.2;
  canopy.castShadow = true;
  parachuteGroup.add(canopy);

  const stripe = new THREE.Mesh(
    new THREE.SphereGeometry(2.38, 16, 8, -0.3, 0.6, 0, Math.PI * 0.46),
    canopyStripeMat
  );
  stripe.scale.set(1.15, 0.72, 0.9);
  stripe.position.y = 3.2;
  parachuteGroup.add(stripe);

  // Suspension lines from harness to canopy rim
  const lineMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.75 });
  const rimPts = [
    [-2.2, 3.4, -0.9], [-2.2, 3.4, 0.9],
    [2.2, 3.4, -0.9], [2.2, 3.4, 0.9],
    [0, 3.5, -1.7], [0, 3.5, 1.7],
  ];
  for (const [rx, ry, rz] of rimPts) {
    const startX = rx < 0 ? -0.22 : rx > 0 ? 0.22 : 0;
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(startX, 0.15, 0),
      new THREE.Vector3(rx, ry, rz),
    ]);
    parachuteGroup.add(new THREE.Line(geo, lineMat));
  }
  upperBody.add(parachuteGroup);

  return {
    root,
    visual,
    upperBody,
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
    parachuteGroup,
  };
}

export const CHARACTER_MODELS = {
  soldier: {
    id: 'soldier',
    name: 'Tactical Soldier',
    description: 'Field uniform with team patches, grounded locomotion, and a parachute.',
    scale: 1.0,
    radius: 0.56,
    height: 1.9,
    eyeHeight: 1.62,
    moveSpeedMultiplier: 1.0,
    jumpMultiplier: 1.05,
    maxHpMultiplier: 1.0,
    hopSoundPitch: 1.0,
    motionProfile: MOTION_PROFILES.realistic_tactical,
    buildRig: (teamColors) => buildSoldierRig(teamColors),
  },
};

export function registerCharacterModel(def) {
  CHARACTER_MODELS[def.id] = def;
}

export function getCharacterModel(id) {
  return CHARACTER_MODELS[id] || CHARACTER_MODELS.soldier;
}

export function listCharacterModels() {
  return Object.values(CHARACTER_MODELS);
}

export function createExternalModelDefinition({
  id,
  name,
  description = 'Custom external model',
  scale = 1.0,
  radius = 0.56,
  height = 1.9,
  eyeHeight = 1.62,
  moveSpeedMultiplier = 1.0,
  jumpMultiplier = 1.05,
  maxHpMultiplier = 1.0,
  motionProfile = MOTION_PROFILES.realistic_tactical,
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
      const upperBody = dummy();
      const head = dummy();
      const leftArm = dummy();
      const rightArm = dummy();
      const leftLeg = dummy();
      const rightLeg = dummy();
      const leftKnee = dummy();
      const rightKnee = dummy();
      const weaponMount = new THREE.Group();
      weaponMount.position.set(0.32, 1.1, 0.3);
      const flagMount = new THREE.Group();
      flagMount.position.set(0, 1.3, -0.36);
      visual.add(upperBody, head, leftArm, rightArm, leftLeg, rightLeg, weaponMount, flagMount);
      root.scale.setScalar(scale);

      if (typeof loadMeshAsync === 'function') {
        Promise.resolve(loadMeshAsync(teamColors)).then((obj) => {
          if (obj) visual.add(obj);
        });
      }
      return {
        root, visual, upperBody, head, leftArm, rightArm, leftLeg, rightLeg, leftKnee, rightKnee,
        weaponMount, flagMount, reloadMag: null, parachuteGroup: null,
      };
    },
  };
}
