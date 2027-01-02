import * as THREE from '#three';
import { combine } from './RigidParts.js';
import { Kit } from './MapDressing.js';
import { bevelBox } from './Shapes.js';

// Ground staff: hangar mechanics and gun crews. They are scenery with jobs, so
// the rig is driven by where hands and feet should be, not by key frames.
const UPPER = .3, FORE = .33, THIGH = .44, SHIN = .43, HIP = .93, ANKLE = .085;
const SHOULDER = .235, V = THREE.Vector3;

const lathe = (points, depth = 1, sides = 12) => new THREE.LatheGeometry(points.map(([y, r]) => new THREE.Vector2(r, y)), sides).scale(1, 1, depth);
const materials = {
  paint: new THREE.MeshStandardMaterial({ userData: { surface: 'polymer' }, vertexColors: true, roughness: .84 }),
  metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .4, metalness: .62 }),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
};

const LOOKS = {
  mechanic: {
    blue: { cloth: 0x3c5a78, dark: 0x2c4359, vest: 0xf07c1e },
    red: { cloth: 0x84483a, dark: 0x63352b, vest: 0xf2c21c },
  },
  gunner: {
    blue: { cloth: 0x666c48, dark: 0x51573a, vest: 0x4b86c4 },
    red: { cloth: 0x7a6d4c, dark: 0x5e543a, vest: 0xc4513f },
  },
};
const SKIN = [0xd9a47c, 0xa87150, 0xe5b592, 0x7d5138];
const BOOT = 0x2a2320, GLOVE = 0x8c6a3e, STRAP = 0x3f3b2c, SILVER = 0xd9dfe0, BLACK = 0x1d2022;

const body = new THREE.MeshStandardMaterial({ userData: { surface: 'cloth' }, vertexColors: true, roughness: .76, metalness: .04 });
const JOINTS = ['hips', 'torso', 'head', ...['right', 'left'].flatMap(s => ['Upper', 'Fore', 'Thigh', 'Shin', 'Foot'].map(n => s + n))];
const bound = new THREE.Sphere(new V(0, .9, 0), 1.4);

const cache = new Map();
/** One geometry per look: every vertex belongs to exactly one joint, so a figure is a single draw call. */
function template(role, team, face) {
  const key = role + team + face;
  if (cache.has(key)) return cache.get(key);
  const { cloth, dark, vest } = LOOKS[role][team], mech = role === 'mechanic', skin = SKIN[face % 4];
  const bake = draw => {
    const k = new Kit();
    k.soft = (color, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const m = k.mesh(color, bevelBox(w, h, d, Math.min(w, h, d) * .24), x, y, z);
      m.rotation.set(rx, ry, rz);
      return m;
    };
    draw(k);
    const all = [...k.paint, ...k.metal], { geometry } = combine(all, body);
    for (const p of all) p.geometry.dispose();
    return geometry;
  };
  const parts = {};

  parts.hips = bake(k => {
    k.mesh(dark, lathe([[-.11, .13], [-.04, .165], [.05, .168], [.12, .155]], .74));
    k.mesh(BOOT, lathe([[.045, .172], [.05, .178], [.09, .176], [.095, .168]], .76));
    k.on('metal', () => k.soft(0xb39a5c, .06, .045, .02, 0, .07, .134));
    if (mech) {
      // Tool roll on the right hip, rag in the left pocket.
      k.soft(0x7a5632, .055, .17, .13, -.17, -.02, .01);
      k.on('metal', () => { for (const [z, h] of [[-.035, .2], [0, .23], [.035, .18]]) k.soft(SILVER, .018, h, .018, -.175, .04, z); });
      k.soft(0xb23a2e, .03, .16, .07, .163, -.05, -.05, 0, 0, .12);
    } else {
      for (const s of [-1, 1]) k.soft(0x6f6547, .07, .12, .12, s * .165, .02, .03);
      k.mesh(0x59613f, new THREE.CapsuleGeometry(.05, .09, 4, 9), -.12, .0, -.13);
    }
  });

  parts.torso = bake(k => {
    k.mesh(cloth, lathe([[.0, .158], [.1, .166], [.24, .196], [.37, .212], [.44, .19], [.49, .13], [.515, .078]], .7, 14));
    k.mesh(skin, new THREE.CylinderGeometry(.056, .068, .11, 10), 0, .525, .004);
    const collar = k.mesh(cloth, new THREE.TorusGeometry(.078, .022, 5, 12).rotateX(Math.PI / 2 - .2), 0, .498, .008);
    collar.scale.z = .95;
    if (mech) {
      // High-visibility vest: open front, two reflective hoops and braces.
      k.mesh(vest, lathe([[.06, .176], [.24, .206], [.37, .22], [.43, .2]], .72, 14));
      for (const y of [.13, .22]) k.mesh(SILVER, lathe([[y, .184 + (y - .06) * .13], [y + .038, .19 + (y - .06) * .13]], .725, 14));
      for (const s of [-1, 1]) k.soft(SILVER, .036, .3, .02, s * .1, .335, .143, -.13, 0, 0);
      k.soft(cloth, .032, .4, .02, 0, .23, .146, -.06);
      k.soft(0xf4f4ee, .07, .045, .012, .095, .285, .162, -.1);
      k.soft(BLACK, .05, .09, .03, -.1, .3, .16, -.1);
    } else {
      // Webbing yoke, flak vest and a phone set on the back.
      k.mesh(0x5b5f42, lathe([[.05, .172], [.2, .2], [.37, .22], [.43, .196]], .73, 14));
      for (const s of [-1, 1]) {
        k.soft(STRAP, .042, .4, .02, s * .1, .25, .152, -.1);
        k.soft(STRAP, .042, .42, .02, s * .1, .25, -.15, .1);
        k.soft(0x6f6547, .085, .1, .055, s * .1, .13, .165);
      }
      k.soft(vest, .1, .06, .012, .1, .345, .166, -.12);
      k.soft(0x4b5039, .2, .24, .09, 0, .26, -.19);
    }
  });

  parts.head = bake(k => {
    k.mesh(skin, new THREE.SphereGeometry(.105, 16, 12), 0, .1, 0).scale.set(.88, 1.16, 1);
    k.mesh(skin, new THREE.SphereGeometry(.07, 12, 8), 0, .035, .032).scale.set(.92, .8, .95);
    k.mesh(skin, new THREE.ConeGeometry(.018, .05, 6), 0, .092, .107).rotation.x = -.35;
    for (const s of [-1, 1]) {
      k.mesh(0xf4f2ec, new THREE.SphereGeometry(.0155, 8, 6), s * .036, .116, .089).scale.z = .5;
      k.mesh(0x2a211b, new THREE.SphereGeometry(.0082, 6, 5), s * .035, .115, .0965).scale.z = .5;
      k.soft(0x35261c, .036, .009, .012, s * .037, .139, .095, 0, 0, s * -.12);
      k.mesh(skin, new THREE.SphereGeometry(.022, 7, 6), s * .094, .1, -.004).scale.set(.45, 1, .75);
    }
    k.soft(0x8d5140, .04, .008, .01, 0, .044, .099);
    if (face % 3 === 1) k.soft(0x3a2a1e, .066, .016, .018, 0, .062, .1);
    if (face % 3 === 2) k.mesh(0x4a3527, new THREE.SphereGeometry(.076, 12, 8, 0, 7, 1.5, 1.5), 0, .042, .03).scale.set(.93, .9, 1);
    k.mesh(face % 2 ? 0x2b211a : 0x5a4029, new THREE.SphereGeometry(.108, 14, 8, Math.PI * .86, Math.PI * 1.28, .5, 1.35), 0, .108, -.006).scale.set(.92, 1.12, 1);
    if (mech) {
      // Ball cap under a pair of ear defenders.
      k.mesh(dark, new THREE.SphereGeometry(.115, 16, 7, 0, 7, 0, 1.42), 0, .125, -.004).scale.set(.93, 1.02, 1.04);
      const peak = k.mesh(dark, new THREE.CylinderGeometry(.094, .1, .012, 14, 1, false, -1.25, 2.5), 0, .142, .05);
      peak.rotation.x = .16;
      peak.scale.z = 1.25;
      k.soft(0xf2efe4, .05, .03, .012, 0, .178, .103, -.42);
      const band = k.mesh(BLACK, new THREE.TorusGeometry(.128, .009, 5, 16, Math.PI), 0, .128, -.01);
      band.scale.y = 1.04;
      for (const s of [-1, 1]) {
        k.mesh(vest, new THREE.CylinderGeometry(.044, .048, .04, 12).rotateZ(Math.PI / 2), s * .118, .1, -.008);
        k.mesh(BLACK, new THREE.TorusGeometry(.036, .012, 5, 12).rotateY(Math.PI / 2), s * .1, .1, -.008);
      }
    } else {
      // Steel helmet with a cover band, chin strap and goggles pushed up.
      k.mesh(0x5a6040, new THREE.SphereGeometry(.14, 18, 9, 0, 7, 0, 1.62), 0, .125, -.008).scale.set(.95, .98, 1.1);
      k.mesh(0x4c5236, new THREE.TorusGeometry(.139, .009, 5, 20).rotateX(Math.PI / 2 + .05), 0, .118, -.008).scale.set(.97, 1, 1.12);
      k.mesh(vest, new THREE.TorusGeometry(.1365, .008, 4, 20).rotateX(Math.PI / 2 + .05), 0, .15, -.008).scale.set(.95, 1, 1.1);
      for (const s of [-1, 1]) {
        k.soft(STRAP, .01, .14, .016, s * .086, .045, .03, .42, 0, s * .16);
        k.mesh(BLACK, new THREE.CylinderGeometry(.027, .027, .022, 12).rotateX(Math.PI / 2 - .35), s * .036, .206, .124);
        k.on('metal', () => k.mesh(0x5a7f8c, new THREE.CylinderGeometry(.021, .021, .026, 12).rotateX(Math.PI / 2 - .35), s * .036, .207, .126));
      }
      k.soft(BLACK, .03, .016, .018, 0, .208, .128, -.35);
    }
  });

  for (const s of [-1, 1]) {
    const side = s < 0 ? 'right' : 'left';
    parts[side + 'Upper'] = bake(k => {
      k.mesh(cloth, new THREE.SphereGeometry(.078, 12, 9), 0, -.01, 0);
      k.mesh(cloth, lathe([[-.3, .054], [-.26, .066], [-.2, .06], [-.12, .069], [-.03, .073]]));
      if (!mech) k.mesh(vest, new THREE.CylinderGeometry(.074, .072, .05, 12), 0, -.13, 0);
    });
    parts[side + 'Fore'] = bake(k => {
      k.mesh(cloth, new THREE.SphereGeometry(.058, 10, 7));
      // Sleeves rolled to the elbow, forearm bare to the glove.
      k.mesh(cloth, new THREE.CylinderGeometry(.06, .062, .06, 12), 0, -.055, 0);
      k.mesh(skin, lathe([[-.25, .036], [-.17, .045], [-.08, .05], [-.03, .045]]));
      k.mesh(GLOVE, new THREE.CylinderGeometry(.046, .04, .06, 10), 0, -.245, 0);
      k.soft(GLOVE, .05, .09, .085, 0, -.305, .004);
      for (let i = 0; i < 4; i++) {
        k.soft(GLOVE, .021, .05, .019, -s * .008, -.362, .034 - i * .0205, 0, 0, -s * .5);
        k.soft(GLOVE, .019, .034, .018, -s * .032, -.385, .034 - i * .0205, 0, 0, -s * 1.3);
      }
      k.soft(GLOVE, .021, .055, .022, -s * .026, -.325, .052, -.5, 0, -s * .5);
      if (s > 0) k.on('metal', () => k.mesh(BLACK, new THREE.CylinderGeometry(.043, .043, .022, 12), 0, -.21, 0));
    });
    parts[side + 'Thigh'] = bake(k => {
      k.mesh(mech ? cloth : dark, lathe([[-.45, .062], [-.4, .076], [-.3, .078], [-.16, .096], [-.04, .1], [.05, .09]], 1.06));
      k.soft(mech ? dark : cloth, .036, .15, .12, s * .083, -.2, .01, 0, 0, s * .05);
    });
    parts[side + 'Shin'] = bake(k => {
      k.mesh(mech ? cloth : dark, lathe([[-.34, .068], [-.29, .076], [-.2, .074], [-.1, .072], [0, .066]], 1.06));
      k.soft(mech ? BLACK : STRAP, .1, .13, .045, 0, -.005, .058);
      k.mesh(BOOT, lathe([[-.42, .062], [-.36, .06], [-.3, .064], [-.29, .056]], 1.1));
    });
    parts[side + 'Foot'] = bake(k => {
      k.mesh(BOOT, new THREE.CapsuleGeometry(.05, .13, 5, 10).rotateX(Math.PI / 2), 0, -.022, .05).scale.set(1, .92, 1);
      k.soft(BLACK, .108, .032, .275, 0, -.068, .042);
      for (let i = 0; i < 3; i++) k.soft(STRAP, .05, .008, .012, 0, .026 - i * .012, .03 + i * .024, .6);
    });
  }
  const merged = new THREE.BufferGeometry(), index = [], joints = [];
  const data = { position: [], normal: [], color: [] };
  JOINTS.forEach((name, joint) => {
    const g = parts[name], start = data.position.length / 3;
    for (const key in data) for (const v of g.attributes[key].array) data[key].push(v);
    for (const i of g.index.array) index.push(start + i);
    for (let i = 0; i < g.attributes.position.count; i++) joints.push(joint, 0, 0, 0);
    g.dispose();
  });
  for (const key in data) merged.setAttribute(key, new THREE.Float32BufferAttribute(data[key], 3));
  merged.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  merged.setAttribute('skinWeight', new THREE.Float32BufferAttribute(joints.map((_, i) => i % 4 ? 0 : 1), 4));
  merged.setIndex(index);
  cache.set(key, merged);
  return merged;
}

const dir = new V(), pole = new V(), upper = new V(), fore = new V(), ax = new V(), ay = new V(), az = new V(), basis = new THREE.Matrix4();
/** Two-bone reach. `hint` is where the middle joint should point. */
function reach(root, middle, target, a, b, hint, knee) {
  dir.copy(target).sub(root.position);
  const length = THREE.MathUtils.clamp(dir.length(), Math.abs(a - b) + .02, a + b - .004);
  dir.normalize();
  pole.copy(hint).addScaledVector(dir, -hint.dot(dir)).normalize();
  const angle = Math.acos(THREE.MathUtils.clamp((a * a + length * length - b * b) / (2 * a * length), -1, 1));
  upper.copy(dir).multiplyScalar(Math.cos(angle)).addScaledVector(pole, Math.sin(angle));
  fore.copy(dir).multiplyScalar(length).addScaledVector(upper, -a).normalize();
  ay.copy(upper).negate();
  az.copy(pole).multiplyScalar(knee ? 1 : -1);
  az.addScaledVector(ay, -az.dot(ay)).normalize();
  ax.crossVectors(ay, az);
  root.quaternion.setFromRotationMatrix(basis.makeBasis(ax, ay, az));
  middle.rotation.x = (knee ? 1 : -1) * Math.acos(THREE.MathUtils.clamp(upper.dot(fore), -1, 1));
}

const KNEE = new V(0, 0, 1), foot = new V(), hand = new V(), elbow = new V();

export class CrewFigure {
  constructor(role, team, face = 0) {
    this.root = new THREE.Group();
    const bones = {};
    const mount = (name, parent) => { bones[name] = new THREE.Bone(); parent.add(bones[name]); return bones[name]; };
    this.hips = mount('hips', this.root);
    this.torso = mount('torso', this.hips);
    this.torso.position.y = .09;
    this.head = mount('head', this.torso);
    this.head.position.y = .545;
    this.arms = [];
    this.legs = [];
    for (const [i, side] of ['right', 'left'].entries()) {
      const s = i ? 1 : -1;
      const arm = mount(side + 'Upper', this.torso), forearm = mount(side + 'Fore', arm);
      arm.position.set(s * SHOULDER, .42, 0);
      forearm.position.y = -UPPER;
      this.arms.push({ arm, forearm, s, at: new V(s * .27, -.12, .05) });
      const thigh = mount(side + 'Thigh', this.root), shin = mount(side + 'Shin', thigh), boot = mount(side + 'Foot', shin);
      shin.position.y = -THIGH;
      boot.position.y = -SHIN;
      this.legs.push({ thigh, shin, boot, s, at: new V(s * .11, ANKLE, 0) });
    }
    // Vertices are stored in joint space, so the inverse bind matrices are identities.
    const skeleton = new THREE.Skeleton(JOINTS.map(name => bones[name]), JOINTS.map(() => new THREE.Matrix4()));
    this.mesh = new THREE.SkinnedMesh(template(role, team, face), body);
    this.mesh.bind(skeleton, new THREE.Matrix4());
    this.mesh.boundingSphere = bound.clone();
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.root.add(this.mesh);
    this.state = { height: HIP, lean: 0, twist: 0, nod: 0, look: 0, shift: 0 };
    this.stride = 0;
  }

  /** Attach something to a hand (0 right, 1 left), in the forearm's frame. */
  hold(index, object) {
    object.position.y -= .33;
    this.arms[index].forearm.add(object);
    return object;
  }

  /**
   * Ease toward a pose. Hands are in torso space, about .6 m of reach from the
   * shoulders; feet are [x, z] on the ground, or walking when `pace` is given.
   */
  pose(dt, { height = HIP, lean = 0, twist = 0, nod = 0, look = 0, shift = 0, hands = [], feet = [[-.11, 0], [.11, .02]], pace = 0, speed = 9 }) {
    const blend = -Math.expm1(-speed * dt), s = this.state, goal = { height, lean, twist, nod, look, shift };
    for (const name in goal) s[name] += (goal[name] - s[name]) * blend;
    this.stride += dt * pace * 2.9;
    const bob = pace ? Math.abs(Math.cos(this.stride)) * .028 - .02 : 0;
    this.hips.position.set(s.shift, s.height + bob, 0);
    this.hips.rotation.set(0, pace ? Math.sin(this.stride) * .07 : 0, 0);
    this.torso.rotation.set(s.lean, s.twist - this.hips.rotation.y * 1.7, 0);
    this.head.rotation.set(s.nod - s.lean * .55, s.look, 0, 'YXZ');
    for (const leg of this.legs) {
      const phase = this.stride + (leg.s > 0 ? Math.PI : 0), [x, z, lift = 0] = feet[leg.s > 0 ? 1 : 0];
      if (pace) foot.set(leg.s * .1, ANKLE + Math.max(0, Math.cos(phase)) * .11, Math.sin(phase) * Math.min(.36, .13 + pace * .14));
      else foot.set(x, ANKLE + lift, z);
      leg.at.lerp(foot, pace ? -Math.expm1(-22 * dt) : blend);
      leg.thigh.position.set(leg.s * .095 + s.shift, s.height - .02 + bob, 0);
      reach(leg.thigh, leg.shin, leg.at, THIGH, SHIN, KNEE, true);
      // Keep the sole flat whatever the leg is doing.
      leg.boot.quaternion.copy(leg.thigh.quaternion).multiply(leg.shin.quaternion).invert();
      if (lift > .05) leg.boot.rotateX(.9);
    }
    for (const { arm, forearm, s: side, at } of this.arms) {
      const target = hands[side > 0 ? 1 : 0];
      if (target) hand.set(...target);
      else hand.set(side * .285, -.1, .06 + (pace ? Math.sin(this.stride + (side > 0 ? 0 : Math.PI)) * .2 : 0));
      at.lerp(hand, blend);
      elbow.set(side * .55, -.75, -.5);
      reach(arm, forearm, at, UPPER, FORE, elbow, false);
    }
  }

  turn(yaw, dt, rate = 8) {
    const { rotation } = this.root, off = Math.atan2(Math.sin(yaw - rotation.y), Math.cos(yaw - rotation.y));
    rotation.y += off * -Math.expm1(-rate * dt);
    return Math.abs(off);
  }

  /** Walk toward a point. Returns true once there. */
  walk(x, z, dt, pose = {}, speed = 1.7) {
    const { position } = this.root, dx = x - position.x, dz = z - position.z, left = Math.hypot(dx, dz);
    if (left < .04) return true;
    const step = Math.min(left, speed * dt);
    position.x += dx / left * step;
    position.z += dz / left * step;
    this.turn(Math.atan2(dx, dz), dt, 10);
    this.pose(dt, { lean: .06, ...pose, pace: speed });
    return false;
  }
}

// ---- things they hold ------------------------------------------------------
const prop = draw => {
  const k = new Kit(), group = new THREE.Group();
  draw(k);
  for (const l of ['paint', 'metal', 'glow']) if (k[l].length) group.add(combine(k[l], materials[l]));
  return group;
};
export const spanner = () => prop(k => k.on('metal', () => {
  k.box(SILVER, 0, 0, .07, .024, .012, .26);
  for (const z of [-.07, .21]) { k.mesh(SILVER, new THREE.TorusGeometry(.024, .011, 5, 10, 4.6).rotateX(Math.PI / 2), 0, 0, z); }
}));
export const tablet = () => prop(k => {
  k.box(BLACK, -.02, -.02, .1, .2, .015, .27);
  k.on('glow', () => { k.box(0x1f6f8c, -.02, -.01, .1, .17, .004, .23); for (let i = 0; i < 4; i++) k.box(0x8fe6ff, -.03, -.007, .03 + i * .045, .1 - i * .014, .002, .012); });
});
export const handset = () => prop(k => { k.box(BLACK, 0, 0, .05, .035, .035, .2); for (const z of [-.04, .14]) k.drum(BLACK, -.012, .012, z, .03, .045); });
export const heavyShell = () => prop(k => {
  k.drum(0x6b7045, 0, 0, 0, .105, .52, .105, 16);
  k.drum(0xc3a24a, 0, -.2, 0, .111, .05, .111, 16);
  k.mesh(0x6b7045, new THREE.ConeGeometry(.105, .3, 16), 0, .41, 0);
  k.on('metal', () => k.mesh(0xb8b9ad, new THREE.ConeGeometry(.04, .09, 10), 0, .55, 0));
  k.drum(0xd8c25a, 0, .16, 0, .107, .03, .107, 16);
});

// ---- gun crew --------------------------------------------------------------

/**
 * Three gunners who work the breech in time with the reload. Everything is in
 * the gun's own frame, so they shuffle round with the trails as it traverses.
 */
export class GunCrew {
  constructor(team, gun, ground) {
    this.ground = ground;
    this.root = new THREE.Group();
    gun.root.add(this.root);
    this.gun = gun;
    this.chief = new CrewFigure('gunner', team, team === 'blue' ? 0 : 3);
    this.layer = new CrewFigure('gunner', team, team === 'blue' ? 1 : 2);
    this.loader = new CrewFigure('gunner', team, team === 'blue' ? 2 : 1);
    this.chief.root.position.set(-2.5, 0, -2.7);
    this.layer.root.position.set(-1.28, 0, -.62);
    this.loader.root.position.set(2.75, 0, -1.1);
    for (const c of [this.chief, this.layer, this.loader]) this.root.add(c.root);
    this.chief.hold(1, handset()).rotation.x = 1.4;
    this.shell = heavyShell();
    this.root.add(this.shell);
    this.shell.visible = false;
    this.time = 0;
    this.yaw = gun.root.rotation.y;
    this.settle(1);
  }

  settle(dt) { this.update(dt, 0, 6.5, false); }

  /** `cooldown` counts down from `reload` after each round. */
  update(dt, cooldown, reload, manned) {
    this.time += dt;
    const t = this.time, since = cooldown > 0 ? reload - cooldown : 99, { chief, layer, loader, shell } = this;
    const swing = Math.abs(Math.atan2(Math.sin(this.gun.root.rotation.y - this.yaw), Math.cos(this.gun.root.rotation.y - this.yaw))) / Math.max(dt, .001);
    this.yaw = this.gun.root.rotation.y;
    // The pit is not perfectly level: stand on the soil, not on the gun's plane.
    if (this.ground) for (const { root } of [chief, layer, loader]) {
      const { x, y, z } = this.gun.root.position, c = Math.cos(this.yaw), n = Math.sin(this.yaw), p = root.position;
      p.y = this.ground(x + p.x * c + p.z * n, z - p.x * n + p.z * c) - y;
    }
    const pace = swing > .06 ? .8 : 0;
    if (since < .85) {
      // Turned away, hands over ears, mouth open.
      const brace = { height: .8, lean: .3, nod: .25, hands: [[-.13, .64, .06], [.13, .64, .06]], feet: [[-.16, -.08], [.16, .12]], speed: 16 };
      for (const c of [chief, layer, loader]) c.pose(dt, brace);
      shell.visible = false;
      return;
    }
    // Chief: on the phone to the spotter, arm up once the gun is laid.
    chief.turn(manned ? .35 : .9, dt, 4);
    chief.pose(dt, { pace, hands: [cooldown <= 0 && manned ? [-.34, .95, .1] : since < 5 ? [-.38, .12 + Math.sin(t * 2.1) * .05, .34] : [-.2, .02, .14], [.155, .55, .06]],
      look: Math.sin(t * .5) * .35, nod: .04, lean: .02 });
    // Layer: eye at the sight, hands on the wheels.
    const wheel = pace ? t * 9 : cooldown > 0 ? t * 5 : t * .6;
    layer.turn(.52, dt, 5);
    layer.pose(dt, { height: .88, lean: .16, nod: .1, look: .12, twist: .15, feet: [[-.17, -.12], [.14, .14]],
      hands: [[-.1 + Math.cos(wheel) * .07, .2 + Math.sin(wheel) * .07, .46], [.24, .26 + Math.sin(wheel * .7) * .04, .42]] });
    this.load(dt, since, t);
  }

  load(dt, since, t) {
    const { loader, shell } = this, stack = [2.75, -1.1], breech = [.62, -2.1];
    const cradle = [[-.13, .02, .34], [.13, .14, .34]];
    const carry = (visible, y = 1.06, ahead = .36) => {
      shell.visible = visible;
      if (!visible) return;
      const { position, rotation } = loader.root;
      shell.position.set(position.x + Math.sin(rotation.y) * ahead, y, position.z + Math.cos(rotation.y) * ahead);
      shell.rotation.set(0, rotation.y + Math.PI / 2, Math.PI / 2 - .12, 'YXZ');
    };
    if (since < 1.4) {
      loader.turn(1.2, dt, 9);
      loader.pose(dt, { height: .7, lean: .75, nod: -.1, hands: [[-.13, -.05, .5], [.13, .05, .5]], feet: [[-.15, -.12], [.15, .16]] });
      carry(false);
    } else if (since < 2.5) {
      if (loader.walk(...breech, dt, { lean: -.05, hands: cradle }, 2.5)) { loader.turn(-.55, dt, 12); loader.pose(dt, { hands: cradle }); }
      carry(true);
    } else if (since < 3.5) {
      // On the tray, then rammed home with the whole body.
      const push = since < 2.95 ? 0 : THREE.MathUtils.smoothstep(since, 2.95, 3.36);
      loader.turn(-.55, dt, 12);
      loader.pose(dt, { height: .7 - push * .06, lean: .5 + push * .32, hands: [[-.09, .03, .42 + push * .2], [.07, .06, .4 + push * .16]], feet: [[-.14, -.34], [.14, .2]], speed: 13 });
      carry(since < 3.3, .84, .5 + push * .5);
    } else if (since < 4.5) {
      loader.pose(dt, { height: .72, lean: .55, hands: [[-.1, .05, .45], [.12, .02 + Math.sin(t * 6) * .03, .4]], feet: [[-.14, -.3], [.14, .2]] });
      carry(false);
    } else if (since < 5.1) {
      // Swing the block shut.
      const pull = THREE.MathUtils.smoothstep(since, 4.5, 4.65);
      loader.pose(dt, { height: .82, lean: .2, twist: -.3 + pull * .7, hands: [[-.34 + pull * .42, .2, .4], null], feet: [[-.16, -.2], [.16, .16]], speed: 16 });
    } else {
      carry(false);
      if (since > 5.3 && !loader.walk(...stack, dt, {}, 2.4)) return;
      loader.turn(since > 90 ? -.6 : 1.2, dt, 5);
      loader.pose(dt, { hands: [[-.2, .0, .06], [.2, .0, .06]], look: Math.sin(t * .43 + 2) * .4, nod: .03, lean: -.03, shift: Math.sin(t * .35) * .025 });
    }
  }
}
