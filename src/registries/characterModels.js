import * as THREE from '#three';
import { getCamoUniformTexture, getSoldierFaceTexture } from '../world/Textures.js';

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
    localForward = 0,
    localRight = 0,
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
    // Hands raised gripping parachute risers! (rightArm = -X, leftArm = +X)
    rig.leftArm.rotation.x += (-2.55 - rig.leftArm.rotation.x) * Math.min(1, dt * 10);
    rig.leftArm.rotation.z += (0.28 - rig.leftArm.rotation.z) * Math.min(1, dt * 10);
    rig.rightArm.rotation.x += (-2.55 - rig.rightArm.rotation.x) * Math.min(1, dt * 10);
    rig.rightArm.rotation.z += (-0.28 - rig.rightArm.rotation.z) * Math.min(1, dt * 10);
    return false;
  }

  if (!onGround) {
    rig.visual.position.y += (0 - rig.visual.position.y) * Math.min(1, dt * 12);
    rig.visual.rotation.z += (localRight * 0.16 - rig.visual.rotation.z) * Math.min(1, dt * 10);
    rig.visual.rotation.x += (localForward * 0.16 + 0.05 - rig.visual.rotation.x) * Math.min(1, dt * 10);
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

    // Lean noticeably in the exact direction the character is running/strafing!
    const forwardLean = localForward * 0.22 + crouchLean;
    const lateralLean = localRight * 0.20 - s * 0.02 * m;
    rig.visual.rotation.x += (forwardLean - rig.visual.rotation.x) * Math.min(1, dt * 13);
    rig.visual.rotation.z += (lateralLean - rig.visual.rotation.z) * Math.min(1, dt * 13);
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
    // Right-handed reload: right hand (-X) cants weapon inward (+Z), left hand (+X) strips & inserts mag (-Z)!
    const cant = Math.sin(reloadProgress * Math.PI);
    const rArmX = -Math.PI * 0.36 - cant * 0.24;
    const rArmZ = cant * 0.44;
    rig.rightArm.rotation.x += (rArmX - rig.rightArm.rotation.x) * t;
    rig.rightArm.rotation.z += (rArmZ - rig.rightArm.rotation.z) * t;
    if (rig.weaponMount) {
      rig.weaponMount.rotation.z += (-cant * 0.65 - rig.weaponMount.rotation.z) * t;
    }

    let lArmX = -1.15;
    let lArmZ = -0.52;
    if (reloadProgress < 0.28) {
      lArmX = -1.25;
      lArmZ = -0.56;
    } else if (reloadProgress < 0.58) {
      lArmX = -0.22;
      lArmZ = -0.2;
    } else if (reloadProgress < 0.84) {
      lArmX = -1.32;
      lArmZ = -0.6;
    } else {
      lArmX = -1.44;
      lArmZ = -0.46;
    }
    rig.leftArm.rotation.x += (lArmX - rig.leftArm.rotation.x) * t;
    rig.leftArm.rotation.z += (lArmZ - rig.leftArm.rotation.z) * t;
    return;
  }

  // Smooth right-handed CoD/Fortnite weapon-ready stance:
  // rightArm (-X) grips stock/trigger straight forward, leftArm (+X) reaches across (-Z) to foregrip!
  const rAimX = -Math.PI * 0.44 - pitch * 0.6 + strideC * 0.04;
  rig.rightArm.rotation.x += (rAimX - rig.rightArm.rotation.x) * t;
  rig.rightArm.rotation.z += (0.06 - rig.rightArm.rotation.z) * t;
  if (rig.weaponMount) {
    rig.weaponMount.rotation.z += (0 - rig.weaponMount.rotation.z) * t;
  }

  const lAimX = -Math.PI * 0.36 - pitch * 0.5 + strideS * 0.08;
  rig.leftArm.rotation.x += (lAimX - rig.leftArm.rotation.x) * t;
  rig.leftArm.rotation.z += (-0.48 - rig.leftArm.rotation.z) * t;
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
  const shirtMat = new THREE.MeshStandardMaterial({ color: teamColors.primary, map: camoTex, roughness: 0.78, metalness: 0.06 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x3a3e36, map: camoTex, roughness: 0.82, metalness: 0.14 });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0x282c2a, roughness: 0.62, metalness: 0.32 });
  const accentMat = new THREE.MeshStandardMaterial({ color: teamColors.accent, roughness: 0.45, metalness: 0.25 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: teamColors.dark, map: camoTex, roughness: 0.82 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe0ac84, roughness: 0.54 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x231b15, roughness: 0.82 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x1d1a17, roughness: 0.72, metalness: 0.15 });
  const gunmetalMat = new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.38, metalness: 0.72 });
  const pouchMat = new THREE.MeshStandardMaterial({ color: 0x4b473a, map: camoTex, roughness: 0.84 });

  // CoD / Fortnite heroic tactical legs: sculpted cargo trousers, dual molded kneepads, drop-leg holster, rugged combat boots
  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.14, 0.9, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.092, 0.3, 8, 12), pantsMat);
    thigh.position.y = -0.21;
    thigh.castShadow = true;
    hip.add(thigh);

    // Tactical drop-leg pistol holster (right) & dump pouch (left) with thigh straps
    const thighStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.097, 0.094, 0.045, 10), bootMat);
    thighStrap.position.y = -0.22;
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.16, 0.11), side > 0 ? plateMat : pouchMat);
    cargo.position.set(side * 0.095, -0.22, 0.01);
    hip.add(thighStrap, cargo);

    const knee = new THREE.Group();
    knee.position.set(0, -0.44, 0);
    hip.add(knee);

    // Molded ballistic kneepads + rear straps on both knees
    const kneePad = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.048, 6, 10), plateMat);
    kneePad.position.set(0, 0.01, 0.068);
    const kneeStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.04, 10), bootMat);
    kneeStrap.position.set(0, 0.01, 0);
    knee.add(kneePad, kneeStrap);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.28, 8, 12), pantsMat);
    shin.position.y = -0.21;
    shin.castShadow = true;
    knee.add(shin);

    // Rugged combat boot with reinforced toe cap & thick lugged sole
    const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.086, 0.17, 10), bootMat);
    bootShaft.position.set(0, -0.36, 0.01);
    bootShaft.castShadow = true;
    const bootFoot = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.15, 6, 10).rotateX(Math.PI / 2), bootMat);
    bootFoot.position.set(0, -0.405, 0.08);
    bootFoot.castShadow = true;
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.038, 0.27), plateMat);
    sole.position.set(0, -0.445, 0.075);
    knee.add(bootShaft, bootFoot, sole);

    return { hip, knee };
  };

  const legL = makeLeg(-1);
  const legR = makeLeg(1);
  visual.add(legL.hip, legR.hip);

  // Tapered heroic waist + heavy battle belt with buckle, canteen & frag grenade
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.19, 0.18, 14), pantsMat);
  pelvis.position.y = 0.92;
  pelvis.scale.set(1.08, 1, 0.78);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.085, 14), bootMat);
  belt.position.y = 0.985;
  belt.scale.set(1.08, 1, 0.8);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.065, 0.04), gunmetalMat);
  buckle.position.set(0, 0.985, 0.17);
  const canteen = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.065, 6, 8), pouchMat);
  canteen.position.set(-0.22, 0.96, -0.05);
  const hipGrenade = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), vestMat);
  hipGrenade.position.set(0.215, 0.96, 0.06);
  visual.add(pelvis, belt, buckle, canteen, hipGrenade);

  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.98, 0);
  visual.add(upperBody);

  // Broad-shouldered CoD / Fortnite tactical torso
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.275, 0.19, 0.58, 16), shirtMat);
  torso.position.y = 0.30;
  torso.scale.set(1.1, 1, 0.72);
  torso.castShadow = true;
  upperBody.add(torso);

  // Sculpted modular plate carrier (front & back ballistic plates + admin panel + 3 angled rifle mags + shoulder radio)
  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.34, 0.075), vestMat);
  frontPlate.position.set(0, 0.30, 0.165);
  frontPlate.castShadow = true;
  const chestAdmin = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.09, 0.04), plateMat);
  chestAdmin.position.set(0, 0.39, 0.21);
  const chestPatch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.045, 0.015), accentMat);
  chestPatch.position.set(0, 0.39, 0.232);
  const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.35, 0.07), vestMat);
  backPlate.position.set(0, 0.30, -0.165);
  upperBody.add(frontPlate, chestAdmin, chestPatch, backPlate);

  for (const sx of [-0.135, 0.135]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.29, 0.36), vestMat);
    strap.position.set(sx, 0.44, 0);
    upperBody.add(strap);
  }
  for (let p = -1; p <= 1; p++) {
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.145, 0.058), pouchMat);
    pouch.position.set(p * 0.10, 0.20, 0.215);
    const magTop = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.04, 0.045), gunmetalMat);
    magTop.position.set(p * 0.10, 0.28, 0.215);
    upperBody.add(pouch, magTop);
  }

  // Shoulder comms PTT handset + tactical shemagh scarf + assault pack with rolled bedroll + tall whip antenna
  const radioPTT = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.09, 0.045), gunmetalMat);
  radioPTT.position.set(-0.15, 0.44, 0.18);
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.042, 8, 16).rotateX(Math.PI / 2), accentMat);
  scarf.position.y = 0.575;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.13, 10), skinMat);
  neck.position.y = 0.625;
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.15), pouchMat);
  pack.position.set(0, 0.31, -0.245);
  pack.castShadow = true;
  const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.30, 10).rotateZ(Math.PI / 2), vestMat);
  bedroll.position.set(0, 0.51, -0.25);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.011, 0.44, 6), gunmetalMat);
  antenna.position.set(-0.11, 0.66, -0.25);
  upperBody.add(radioPTT, scarf, neck, pack, bedroll, antenna);

  // CoD / Fortnite Operator Head: smooth textured face with tactical half-mask, FAST helmet, flipped-up dual NVGs & comms headset!
  const head = new THREE.Group();
  head.position.set(0, 0.785, 0);

  const faceMat = new THREE.MeshStandardMaterial({ map: getSoldierFaceTexture(), roughness: 0.62, metalness: 0.04 });
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.155, 22, 18), faceMat);
  cranium.scale.set(0.91, 1.12, 0.98);
  cranium.castShadow = true;

  // High-cut FAST ballistic helmet + NVG mount + dual flipped-up night-vision tubes + side rails + comms ear-pro!
  const helm = new THREE.Mesh(
    new THREE.SphereGeometry(0.184, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
    vestMat
  );
  helm.scale.set(0.96, 1.02, 1.06);
  helm.position.set(0, 0.048, -0.01);
  helm.castShadow = true;

  const nvgMount = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.068, 0.042), gunmetalMat);
  nvgMount.position.set(0, 0.148, 0.175);
  // Flipped-up dual tactical NVG optics on brow
  const nvgLensMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.1, metalness: 0.85, emissive: 0x075985, emissiveIntensity: 0.35 });
  for (const sx of [-0.044, 0.044]) {
    const nvgTube = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.11, 10).rotateX(Math.PI * 0.35), gunmetalMat);
    nvgTube.position.set(sx, 0.215, 0.17);
    const nvgLens = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.014, 10).rotateX(Math.PI * 0.35), nvgLensMat);
    nvgLens.position.set(sx, 0.24, 0.205);
    head.add(nvgTube, nvgLens);
  }
  const helmStripe = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.014, 0.15), accentMat);
  helmStripe.position.set(0, 0.232, -0.015);

  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.036, 0.16), gunmetalMat);
    rail.position.set(side * 0.176, 0.082, 0.005);
    const earCup = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.044, 12).rotateZ(Math.PI / 2), plateMat);
    earCup.position.set(side * 0.162, -0.008, -0.01);
    head.add(rail, earCup);
  }
  // Curved tactical boom microphone on left cheek
  const boomMic = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.15, 6).rotateX(Math.PI / 2), gunmetalMat);
  boomMic.position.set(0.115, -0.058, 0.09);
  boomMic.rotation.y = -0.45;

  const goggleStrap = new THREE.Mesh(new THREE.TorusGeometry(0.178, 0.015, 6, 18).rotateX(Math.PI / 2), bootMat);
  goggleStrap.position.y = 0.092;
  const goggleFrame = new THREE.Mesh(new THREE.BoxGeometry(0.195, 0.058, 0.048), gunmetalMat);
  goggleFrame.position.set(0, 0.098, 0.168);
  const goggleTint = new THREE.Mesh(
    new THREE.BoxGeometry(0.168, 0.04, 0.054),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.1, metalness: 0.85, emissive: 0x451a03, emissiveIntensity: 0.2 })
  );
  goggleTint.position.set(0, 0.098, 0.172);

  head.add(cranium, helm, nvgMount, helmStripe, boomMic, goggleStrap, goggleFrame, goggleTint);
  upperBody.add(head);

  const teamPatch = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.075, 0.02), accentMat);
  teamPatch.position.set(0, 0.34, -0.325);
  upperBody.add(teamPatch);

  // Muscular articulated arms with tactical shoulder pads, rolled sleeves, watch/wristpad & armored gloves
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.305, 0.49, 0);

    const pad = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.08, 6, 10), vestMat);
    pad.position.set(side * 0.035, -0.055, 0);
    pad.scale.set(0.65, 1.0, 1.1);
    pad.rotation.z = side * -0.18;
    pad.castShadow = true;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10), shirtMat);
    cap.castShadow = true;
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.066, 0.17, 8, 10), shirtMat);
    upper.position.y = -0.14;
    upper.castShadow = true;
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.071, 0.071, 0.045, 10), shirtMat);
    cuff.position.y = -0.23;
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.19, 8, 10), skinMat);
    forearm.position.y = -0.34;
    forearm.castShadow = true;
    const wristGuard = new THREE.Mesh(new THREE.CylinderGeometry(0.061, 0.057, 0.065, 10), plateMat);
    wristGuard.position.y = -0.41;
    const glove = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.045, 6, 10), bootMat);
    glove.position.y = -0.475;

    const patch = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.072, 0.098), accentMat);
    patch.position.set(side * 0.078, -0.055, 0);
    shoulder.add(pad, cap, upper, cuff, forearm, wristGuard, glove, patch);
    return shoulder;
  };

  // RIGHT-HANDED SOLDIER! Facing +Z means -X is the soldier's RIGHT arm and +X is the soldier's LEFT arm!
  const rightArm = makeArm(-1);
  const leftArm = makeArm(1);
  rightArm.rotation.x = -Math.PI * 0.44;
  upperBody.add(leftArm, rightArm);

  const reloadMag = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.17, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.7 })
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
