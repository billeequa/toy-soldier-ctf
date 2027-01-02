import { batchRigidParts } from '../world/RigidParts.js';
import * as THREE from '#three';
import { bevelBox } from '../world/Shapes.js';
import { getCamoUniformTexture, getSoldierFaceTexture } from '../world/Textures.js';

import { animateRealisticSoldier } from './locomotion.js';

// Sweep fitted cloth profiles around the long axis, including folds at cuffs.
function fitted(profile, depth = 1) {
  const shape = new THREE.LatheGeometry(profile.map(([y, r]) => new THREE.Vector2(r, y)), 12);
  return shape.scale(1, 1, depth);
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
  const shirtMat = new THREE.MeshStandardMaterial({ color: teamColors.primary, map: camoTex, roughness: 0.78, metalness: 0.06, userData: { surface: 'cloth' } });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x53574a, map: camoTex, roughness: 0.82, metalness: 0.14, userData: { surface: 'cloth' } });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0x282c2a, roughness: 0.62, metalness: 0.32, userData: { surface: 'polymer' } });
  const accentMat = new THREE.MeshStandardMaterial({ color: teamColors.accent, roughness: 0.45, metalness: 0.25, userData: { surface: 'polymer' } });
  const pantsMat = new THREE.MeshStandardMaterial({ color: teamColors.dark, map: camoTex, roughness: 0.82, userData: { surface: 'cloth' } });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe0ac84, roughness: 0.54, userData: { surface: 'none' } });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x231b15, roughness: 0.82, userData: { surface: 'cloth' } });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x1d1a17, roughness: 0.72, metalness: 0.15, userData: { surface: 'leather' } });
  const gunmetalMat = new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.38, metalness: 0.72 });
  const pouchMat = new THREE.MeshStandardMaterial({ color: 0x72644c, map: camoTex, roughness: 0.84, userData: { surface: 'cloth' } });

  // Leg lengths match the two-link solver in locomotion.js.
  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.109, 0.94, 0);

    const thigh = new THREE.Mesh(fitted([[-0.46, 0.052], [-0.39, 0.08], [-0.34, 0.096],
      [-0.31, 0.09], [-0.2, 0.109], [-0.08, 0.116], [0.045, 0.098]], 1.11), pantsMat);
    thigh.castShadow = true;
    hip.add(thigh);

    // Tactical drop-leg pistol holster (right) & dump pouch (left) with thigh straps
    const thighStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.116, 0.11, 0.045, 10), bootMat);
    thighStrap.position.y = -0.22;
    const cargo = new THREE.Mesh(bevelBox(0.058, 0.16, 0.11), side > 0 ? plateMat : pouchMat);
    cargo.position.set(side * 0.109, -0.22, 0.01);
    hip.add(thighStrap, cargo);

    const knee = new THREE.Group();
    knee.position.set(0, -0.45, 0);
    hip.add(knee);

    // Molded ballistic kneepads + rear straps on both knees
    const kneePad = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.048, 6, 10), plateMat);
    kneePad.position.set(0, 0.01, 0.068);
    const kneeStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.04, 10), bootMat);
    kneeStrap.position.set(0, 0.01, 0);
    knee.add(kneePad, kneeStrap);

    const shin = new THREE.Mesh(fitted([[-0.39, 0.071], [-0.32, 0.074], [-0.3, 0.087], [-0.26, 0.079],
      [-0.17, 0.096], [-0.09, 0.089], [0.016, 0.079]], 1.04), pantsMat);
    shin.castShadow = true;
    knee.add(shin);

    // Rugged combat boot with reinforced toe cap & thick lugged sole
    const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.086, 0.17, 10), bootMat);
    bootShaft.position.set(0, -0.372, 0.01);
    const foot = new THREE.Group();
    foot.position.y = -0.435;
    knee.add(bootShaft, foot);
    bootShaft.castShadow = true;
    const bootFoot = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.15, 6, 10).rotateX(Math.PI / 2), bootMat);
    bootFoot.position.set(0, -0.008, 0.063);
    bootFoot.castShadow = true;
    const sole = new THREE.Mesh(bevelBox(0.145, 0.038, 0.27), plateMat);
    sole.position.set(0, -0.074, 0.058);
    // Toe cap, heel block, laces and a cuff above the ankle.
    const toe = new THREE.Mesh(new THREE.SphereGeometry(.07, 10, 5), plateMat);
    toe.scale.set(1, .62, .8);
    toe.position.set(0, -.03, .142);
    const heel = new THREE.Mesh(bevelBox(.135, .05, .09, .012), plateMat);
    heel.position.set(0, -.058, -.03);
    for (let i = 0; i < 4; i++) {
      const lace = new THREE.Mesh(bevelBox(.07, .011, .014), pouchMat);
      lace.position.set(0, .062 - i * .02, .055 + i * .024);
      lace.rotation.x = .75;
      foot.add(lace);
    }
    const ankle = new THREE.Mesh(new THREE.TorusGeometry(.08, .011, 4, 12).rotateX(Math.PI / 2), plateMat);
    ankle.position.set(0, -.292, .01);
    knee.add(ankle);
    foot.add(bootFoot, sole, toe, heel);

    return { hip, knee, foot };
  };

  const legL = makeLeg(1);
  const legR = makeLeg(-1);
  visual.add(legL.hip, legR.hip);

  // Tapered heroic waist + heavy battle belt with buckle, canteen & frag grenade
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.19, 0.18, 14), pantsMat);
  pelvis.position.y = 0.92;
  pelvis.scale.set(1.08, 1, 0.78);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.085, 14), bootMat);
  belt.position.y = 0.985;
  belt.scale.set(1.08, 1, 0.8);
  const buckle = new THREE.Mesh(bevelBox(0.08, 0.065, 0.04), gunmetalMat);
  buckle.position.set(0, 0.985, 0.17);
  const canteen = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.065, 6, 8), pouchMat);
  canteen.position.set(-0.22, 0.96, -0.05);
  const hipGrenade = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), vestMat);
  hipGrenade.position.set(0.215, 0.96, 0.06);
  const waist = new THREE.Group();
  waist.add(pelvis, belt, buckle, canteen, hipGrenade);
  visual.add(waist);

  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.98, 0);
  visual.add(upperBody);

  // Taper the rib cage into the belt and round over the shoulders.
  upperBody.scale.set(0.94, 0.865, 0.94);
  const torso = new THREE.Mesh(fitted([[-0.055, 0.171], [0.06, 0.19], [0.16, 0.18],
    [0.34, 0.242], [0.47, 0.263], [0.52, 0.246], [0.57, 0.183], [0.607, 0.092]], 0.69), shirtMat);
  torso.castShadow = true;
  upperBody.add(torso);

  // Sculpted modular plate carrier (front & back ballistic plates + admin panel + 3 angled rifle mags + shoulder radio)
  const frontPlate = new THREE.Mesh(bevelBox(0.35, 0.34, 0.075), vestMat);
  frontPlate.position.set(0, 0.30, 0.165);
  frontPlate.castShadow = true;
  const chestAdmin = new THREE.Mesh(bevelBox(0.21, 0.09, 0.04), plateMat);
  chestAdmin.position.set(0, 0.39, 0.21);
  const chestPatch = new THREE.Mesh(bevelBox(0.12, 0.045, 0.015), accentMat);
  chestPatch.position.set(0, 0.39, 0.232);
  const backPlate = new THREE.Mesh(bevelBox(0.34, 0.35, 0.07), vestMat);
  backPlate.position.set(0, 0.30, -0.165);
  upperBody.add(frontPlate, chestAdmin, chestPatch, backPlate);

  for (let row = 0; row < 3; row++) {
    const loops = new THREE.Mesh(bevelBox(.33, .016, .012), bootMat);
    loops.position.set(0, .16 + row * .052, .203);
    upperBody.add(loops);
  }
  for (const side of [-1, 1]) {
    const cummerbund = new THREE.Mesh(bevelBox(.03, .19, .25, .012), vestMat);
    cummerbund.position.set(side * .193, .235, 0);
    const utility = new THREE.Mesh(bevelBox(.055, .13, .105, .016), pouchMat);
    utility.position.set(side * .222, .215, side > 0 ? .02 : -.02);
    const flap = new THREE.Mesh(bevelBox(.062, .035, .112, .01), vestMat);
    flap.position.set(side * .223, .27, side > 0 ? .02 : -.02);
    upperBody.add(cummerbund, utility, flap);
  }
  const collar = new THREE.Mesh(new THREE.TorusGeometry(.1, .03, 6, 14).rotateX(Math.PI / 2), shirtMat);
  collar.position.y = .585;
  upperBody.add(collar);

  for (const sx of [-0.135, 0.135]) {
    const strap = new THREE.Mesh(bevelBox(0.068, 0.29, 0.36), vestMat);
    strap.position.set(sx, 0.44, 0);
    upperBody.add(strap);
  }
  for (let p = -1; p <= 1; p++) {
    const pouch = new THREE.Mesh(bevelBox(0.082, 0.145, 0.058), pouchMat);
    pouch.position.set(p * 0.10, 0.20, 0.215);
    const magTop = new THREE.Mesh(bevelBox(0.055, 0.04, 0.045), gunmetalMat);
    magTop.position.set(p * 0.10, 0.28, 0.215);
    upperBody.add(pouch, magTop);
  }

  // Shoulder comms PTT handset + tactical shemagh scarf + assault pack with rolled bedroll + tall whip antenna
  const radioPTT = new THREE.Mesh(bevelBox(0.055, 0.09, 0.045), gunmetalMat);
  radioPTT.position.set(-0.15, 0.44, 0.18);
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.052, 8, 16).rotateX(Math.PI / 2), vestMat);
  scarf.position.y = 0.59;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.13, 10), skinMat);
  neck.position.y = 0.625;
  const pack = new THREE.Mesh(bevelBox(0.304, 0.36, 0.15), pouchMat);
  pack.position.set(0, 0.31, -0.245);
  pack.castShadow = true;
  const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.30, 10).rotateZ(Math.PI / 2), vestMat);
  bedroll.position.set(0, 0.51, -0.25);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.011, 0.44, 6), gunmetalMat);
  antenna.position.set(-0.11, 0.66, -0.25);
  upperBody.add(radioPTT, scarf, neck, pack, bedroll, antenna);

  // Helmet, headset and face turn independently of the chest.
  const head = new THREE.Group();
  head.position.set(0, 0.761, 0.036);
  head.scale.set(0.92, 0.99, 0.98);

  const faceMat = new THREE.MeshStandardMaterial({ map: getSoldierFaceTexture(), roughness: 0.62, metalness: 0.04, userData: { surface: 'none' } });
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.155, 22, 18), faceMat);
  cranium.scale.set(0.91, 1.12, 0.98);
  cranium.castShadow = true;

  // High-cut FAST ballistic helmet + NVG mount + dual flipped-up night-vision tubes + side rails + comms ear-pro!
  const helm = new THREE.Mesh(
    new THREE.SphereGeometry(0.181, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
    vestMat
  );
  helm.scale.set(0.96, 1.02, 1.06);
  helm.position.set(0, 0.055, -0.01);
  helm.castShadow = true;

  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.154, 14, 10, Math.PI, Math.PI, 0.4, 1.64), hairMat);
  hair.scale.set(0.95, 1.1, 1.02);
  const mask = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), plateMat);
  mask.scale.set(0.84, 0.59, 0.77);
  mask.position.set(0, -0.074, 0.062);
  head.add(hair, mask);
  const nvgMount = new THREE.Mesh(bevelBox(0.066, 0.068, 0.042), gunmetalMat);
  nvgMount.position.set(0, 0.148, 0.175);
  // Flipped-up dual tactical NVG optics on brow
  const nvgLensMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.1, metalness: 0.85 });
  for (const sx of [-0.044, 0.044]) {
    const nvgTube = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.11, 10).rotateX(Math.PI * 0.35), gunmetalMat);
    nvgTube.position.set(sx, 0.215, 0.17);
    const nvgLens = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.014, 10).rotateX(Math.PI * 0.35), nvgLensMat);
    nvgLens.position.set(sx, 0.24, 0.205);
    head.add(nvgTube, nvgLens);
  }
  const helmStripe = new THREE.Mesh(bevelBox(0.052, 0.014, 0.15), accentMat);
  helmStripe.position.set(0, 0.232, -0.015);

  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(bevelBox(0.022, 0.036, 0.16), gunmetalMat);
    rail.position.set(side * 0.176, 0.082, 0.005);
    const earCup = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.044, 12).rotateZ(Math.PI / 2), plateMat);
    earCup.position.set(side * 0.162, -0.008, -0.01);
    head.add(rail, earCup);
  }
  // Curved tactical boom microphone on left cheek
  const boomMic = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.15, 6).rotateX(Math.PI / 2), gunmetalMat);
  boomMic.position.set(0.115, -0.058, 0.09);
  boomMic.rotation.y = -0.45;

  const goggleStrap = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.018, 6, 18).rotateX(Math.PI / 2), bootMat);
  goggleStrap.position.y = 0.01;
  // A wrap-round visor: one curved smoked lens in a slightly larger frame.
  const wrap = (r, from, to, spread) => new THREE.SphereGeometry(r, 12, 4, Math.PI / 2 - spread, spread * 2, from, to - from).scale(.94, 1, 1);
  const goggleFrame = new THREE.Mesh(wrap(.176, 1.2, 1.82, 1.12), plateMat);
  goggleFrame.position.set(0, .018, .004);
  const goggleTint = new THREE.Mesh(wrap(.181, 1.29, 1.72, .98),
    new THREE.MeshStandardMaterial({ color: 0x33454f, roughness: .08, metalness: .82, emissive: 0x1c1206, emissiveIntensity: .5, envMapIntensity: 1.8 }));
  goggleTint.position.copy(goggleFrame.position);
  const nose = new THREE.Mesh(bevelBox(.034, .05, .03, .01), plateMat);
  nose.position.set(0, -.022, .176);
  // Chin strap from the helmet to a cup under the jaw.
  for (const side of [-1, 1]) {
    const strap = new THREE.Mesh(bevelBox(.012, .16, .022), bootMat);
    strap.position.set(side * .138, -.075, .035);
    strap.rotation.set(.5, 0, side * -.28);
    head.add(strap);
  }
  const chin = new THREE.Mesh(bevelBox(.1, .03, .05, .012), bootMat);
  chin.position.set(0, -.155, .085);
  // Helmet cover: brim, seams and a strip of loop fabric.
  const brim = new THREE.Mesh(new THREE.TorusGeometry(.176, .0085, 4, 20).rotateX(Math.PI / 2 + .03), plateMat);
  brim.scale.set(.96, 1, 1.06);
  brim.position.set(0, .03, -.01);
  const ridge = new THREE.Mesh(new THREE.TorusGeometry(.184, .006, 4, 12, Math.PI * .8).rotateY(Math.PI / 2).rotateX(-.3), plateMat);
  ridge.scale.set(1, 1.02, 1.05);
  ridge.position.set(0, .052, -.01);
  head.add(nose, chin, brim, ridge);

  head.add(cranium, helm, nvgMount, helmStripe, boomMic, goggleStrap, goggleFrame, goggleTint);
  upperBody.add(head);

  const teamPatch = new THREE.Mesh(bevelBox(0.184, 0.096, 0.02), accentMat);
  teamPatch.position.set(0, 0.34, -0.325);
  upperBody.add(teamPatch);
  // Leave the patch clear for the soldier’s current rank.
  const web = (group, mat, x, y, z, w, h, d, roll = 0) => {
    const part = new THREE.Mesh(bevelBox(w, h, d), mat);
    part.position.set(x, y, z);
    part.rotation.z = roll;
    group.add(part);
  };
  for (const side of [-1, 1]) {
    web(upperBody, bootMat, side * 0.103, 0.32, -0.32, 0.031, 0.4, 0.022);
    web(upperBody, gunmetalMat, side * 0.103, 0.25, -0.333, 0.046, 0.04, 0.018);
    const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.059, 0.059, 0.033, 12).rotateZ(Math.PI / 2), bootMat);
    tie.position.set(side * 0.103, 0.51, -0.25);
    upperBody.add(tie);
    web(head, gunmetalMat, side * 0.109, 0.016, 0.108, 0.052, 0.076, 0.069);
    web(head, accentMat, side * 0.045, 0.115, -0.192, 0.051, 0.024, 0.012);
  }
  web(head, plateMat, 0, 0.068, -0.2, 0.128, 0.058, 0.052);
  web(upperBody, pouchMat, 0, 0.196, -0.338, 0.157, 0.111, 0.055);
  web(upperBody, vestMat, 0, 0.233, -0.37, 0.166, 0.048, 0.015);

  // Muscular articulated arms with tactical shoulder pads, rolled sleeves, watch/wristpad & armored gloves
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.257, 0.492, 0);
    const elbow = new THREE.Group();
    elbow.position.y = -0.32;
    shoulder.add(elbow);

    const pad = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.08, 6, 10), vestMat);
    pad.position.set(side * 0.035, -0.055, 0);
    pad.scale.set(0.65, 1.0, 1.1);
    pad.rotation.z = side * -0.18;
    pad.castShadow = true;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.101, 12, 10), shirtMat);
    cap.castShadow = true;
    const upper = new THREE.Mesh(fitted([[-.262, .074], [-.25, .088], [-.225, .084], [-.2, .09], [-.165, .08], [-.12, .091], [-.06, .088], [0, .092], [.045, .07]], 1.02), shirtMat);
    upper.castShadow = true;
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.093, 0.093, 0.03, 14), accentMat);
    cuff.position.y = -0.2;
    const elbowPad = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 7), vestMat);
    const forearm = new THREE.Mesh(fitted([[-0.31, 0.048], [-0.18, 0.055], [-0.09, 0.069],
      [-0.035, 0.071], [0.025, 0.063]]), skinMat);
    forearm.castShadow = true;
    const wristGuard = new THREE.Mesh(new THREE.CylinderGeometry(0.061, 0.057, 0.065, 10), plateMat);
    wristGuard.position.y = -0.242;
    const glove = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.045, 6, 10), bootMat);
    glove.position.y = -0.325;
    glove.scale.set(.82, 1, 1.12);
    // Curled fingers and a thumb, so the hands close round what they hold.
    for (let i = 0; i < 4; i++) {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(.0135, .036, 1, 6), bootMat);
      finger.position.set(-side * .012, -.392 + Math.abs(i - 1.4) * .005, .036 - i * .025);
      finger.rotation.z = -side * .5;
      const tip = new THREE.Mesh(new THREE.CapsuleGeometry(.0125, .022, 1, 6), bootMat);
      tip.position.set(-side * .041, -.4 + Math.abs(i - 1.4) * .005, .036 - i * .025);
      tip.rotation.z = -side * 1.35;
      elbow.add(finger, tip);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(.0145, .034, 1, 6), bootMat);
    thumb.position.set(-side * .03, -.348, .058);
    thumb.rotation.set(-.6, 0, -side * .5);
    const knuckles = new THREE.Mesh(bevelBox(.022, .03, .09, .008), plateMat);
    knuckles.position.set(side * .034, -.355, 0);
    elbow.add(thumb, knuckles);

    const patch = new THREE.Mesh(bevelBox(0.022, 0.072, 0.098), accentMat);
    patch.position.set(side * 0.078, -0.055, 0);
    shoulder.add(pad, cap, upper, cuff, patch);
    elbow.add(elbowPad, forearm, wristGuard, glove);
    shoulder.elbow = elbow;
    return shoulder;
  };

  // RIGHT-HANDED SOLDIER! Facing +Z means -X is the soldier's RIGHT arm and +X is the soldier's LEFT arm!
  const rightArm = makeArm(-1);
  const leftArm = makeArm(1);
  rightArm.rotation.x = -Math.PI * 0.44;
  upperBody.add(leftArm, rightArm);

  const reloadMag = new THREE.Mesh(
    bevelBox(0.05, 0.17, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.7 })
  );
  reloadMag.position.set(0, -0.365, 0.06);
  reloadMag.visible = false;
  leftArm.elbow.add(reloadMag);

  const weaponMount = new THREE.Group();
  weaponMount.position.set(-0.118, 0.46, 0.26);
  upperBody.add(weaponMount);

  const flagMount = new THREE.Group();
  flagMount.position.set(0, 0.38, -0.36);
  upperBody.add(flagMount);

  // Built-in 3D Tactical Parachute Canopy + Risers (visible automatically on heli bailout!)
  const parachuteGroup = new THREE.Group();
  parachuteGroup.position.set(0, 0.65, -0.1);
  parachuteGroup.visible = false;

  const canopyMat = new THREE.MeshStandardMaterial({
    userData: { surface: 'cloth' },
    color: teamColors.primary,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  const canopyStripeMat = new THREE.MeshStandardMaterial({
    userData: { surface: 'cloth' },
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
  batchRigidParts(visual, new Set([reloadMag]));

  return {
    root,
    visual,
    upperBody,
    head,
    leftArm,
    rightArm,
    belt: waist,
    leftLeg: legL.hip,
    rightLeg: legR.hip,
    leftKnee: legL.knee,
    rightKnee: legR.knee,
    leftFoot: legL.foot,
    rightFoot: legR.foot,
    leftElbow: leftArm.elbow,
    rightElbow: rightArm.elbow,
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
