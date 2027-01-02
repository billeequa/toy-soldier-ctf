import * as THREE from '#three';
import { combine } from '../world/RigidParts.js';
import { bevelBox, sideCut } from '../world/Shapes.js';

// Small arms, drawn as side silhouettes with chamfered edges. The bore sits at
// y = .06 and the firing hand at the origin, which is where the arms reach.
const BLACK = 0x23272b, STEEL = 0x3b4248, BRIGHT = 0x8b949a, RUBBER = 0x191b1d, BRASS = 0xb8904a;

export class Bench {
  constructor() { this.metal = []; this.matte = []; this.lens = []; }
  put(layer, color, geometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const mesh = new THREE.Mesh(geometry, { color: new THREE.Color(color) });
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    this[layer].push(mesh);
    return mesh;
  }
  // `finish` is 'metal' or 'matte'.
  box(finish, color, x, y, z, w, h, d, rx = 0, rz = 0, bevel) { return this.put(finish, color, Math.min(w, h, d) < .0125 ? new THREE.BoxGeometry(w, h, d) : bevelBox(w, h, d, bevel), x, y, z, rx, 0, rz); }
  cut(finish, color, width, points, bevel = .006) { return this.put(finish, color, sideCut(points, width, bevel)); }
  rod(finish, color, r, from, to, y = .06, { r2 = r, sides = 14, x = 0 } = {}) {
    return this.put(finish, color, new THREE.CylinderGeometry(r2, r, to - from, sides).rotateX(Math.PI / 2), x, y, (from + to) / 2);
  }
  ring(finish, color, r, tube, z, y = .06) { return this.put(finish, color, new THREE.TorusGeometry(r, tube, 8, 18), 0, y, z); }

  // ---- parts shared between guns ----
  grip(color = BLACK, z = .02) {
    this.cut('matte', color, .046, [[z - .045, -.012], [z + .042, -.012], [z + .022, -.075], [z + .004, -.148], [z - .062, -.142], [z - .05, -.06]], .011);
    for (let i = 0; i < 4; i++) this.box('matte', RUBBER, 0, -.05 - i * .024, z - .006 - i * .004, .049, .007, .056, -.2);
  }
  trigger(z = .085) {
    this.box('metal', STEEL, 0, -.066, z, .014, .007, .085);
    this.box('metal', STEEL, 0, -.042, z + .042, .014, .05, .007);
    this.box('metal', BRIGHT, 0, -.036, z - .008, .009, .04, .01, .3);
  }
  rail(from, to, y = .118) {
    this.box('metal', BLACK, 0, y, (from + to) / 2, .03, .012, to - from, 0, 0, .003);
    for (let z = from + .012; z < to; z += .021) this.box('metal', BLACK, 0, y + .009, z, .036, .009, .011, 0, 0, .002);
  }
  // Rounded-hexagon handguard with two rows of lightening slots a side.
  guard(finish, color, from, to, r = .043, y = .06) {
    this.put(finish, color, new THREE.CylinderGeometry(r, r, to - from, 8).rotateY(Math.PI / 8).rotateX(Math.PI / 2), 0, y, (from + to) / 2);
    for (const s of [-1, 1]) for (let z = from + .035; z < to - .03; z += .056) this.box('matte', RUBBER, s * r * .91, y, z, .008, .015, .036, 0, 0, .003);
    this.ring(finish, color, r * .9, .008, to, y);
  }
  mag(color, z, length, { lean = .16, curve = .05, width = .036, depth = .074 } = {}) {
    const points = [], steps = 5;
    for (let i = 0; i <= steps; i++) { const t = i / steps; points.push([z + depth / 2 + lean * length * t + curve * t * t * length, -.02 - length * t]); }
    for (let i = steps; i >= 0; i--) { const t = i / steps; points.push([z - depth / 2 + lean * length * t + curve * t * t * length, -.02 - length * t - (i === steps ? .012 : 0)]); }
    this.cut('matte', color, width, points, .005);
    for (const t of [.35, .55, .75]) this.box('matte', RUBBER, 0, -.02 - length * t, z + lean * length * t + curve * t * t * length, width + .003, .005, depth * .8, -lean);
    this.box('matte', RUBBER, 0, -.028 - length, z + (lean + curve) * length, width + .009, .016, depth + .012, -lean - curve);
  }
  redDot(z, y = .13) {
    this.box('metal', BLACK, 0, y + .006, z, .036, .016, .07);
    for (const s of [-1, 1]) this.box('metal', BLACK, s * .022, y + .036, z + .012, .005, .052, .036);
    this.box('metal', BLACK, 0, y + .062, z + .012, .049, .006, .038);
    this.box('lens', 0x7fd3ff, 0, y + .036, z + .02, .037, .042, .003, .12, 0, .001);
    this.box('metal', STEEL, .026, y + .008, z - .014, .012, .014, .016);
  }
  ironSights(rear, front) {
    this.box('metal', BLACK, 0, .136, rear, .03, .026, .016);
    this.box('metal', BLACK, 0, .136, front, .012, .03, .012);
  }
  scope(from, to, y = .178) {
    const length = to - from, eye = from + length * .26, bell = to - length * .22;
    this.rod('metal', BLACK, .022, from, to, y, { sides: 18 });
    this.rod('metal', BLACK, .031, from, eye, y, { r2: .026, sides: 18 });
    this.rod('metal', BLACK, .026, bell - .05, bell, y, { r2: .037, sides: 18 });
    this.rod('metal', BLACK, .037, bell, to, y, { sides: 18 });
    this.rod('lens', 0x7fd3ff, .033, to - .004, to + .002, y, { sides: 18 });
    this.rod('lens', 0x7fd3ff, .026, from - .002, from + .003, y, { sides: 18 });
    const mid = (eye + bell) / 2 - .02;
    this.put('metal', STEEL, new THREE.CylinderGeometry(.017, .017, .034, 14), 0, y + .034, mid);
    this.put('metal', STEEL, new THREE.CylinderGeometry(.017, .017, .034, 14).rotateZ(Math.PI / 2), .034, y, mid);
    for (const z of [eye + .012, bell - .065]) { this.ring('metal', STEEL, .024, .007, z, y); this.box('metal', STEEL, 0, (y + .118) / 2, z, .024, y - .13, .018); }
  }
  brake(z, r = .024, color = STEEL) {
    this.rod('metal', color, r, z - .075, z, .06);
    for (const dz of [.022, .046]) for (const s of [-1, 1]) this.box('matte', 0x0c0d0e, s * r * .86, .06, z - dz, .009, .017, .011, 0, 0, .002);
    this.rod('matte', 0x050505, r * .52, z - .004, z + .001);
  }
}

const GUNS = {
  rifle(b) {
    const tan = 0x8d7d5f;
    b.cut('metal', STEEL, .052, [[-.075, .1], [.27, .1], [.27, .03], [.2, .018], [.2, -.03], [.128, -.03], [.112, -.012], [-.05, -.012], [-.075, .03]]);
    b.rail(-.06, .3); b.guard('matte', tan, .27, .56); b.rail(.3, .55, .11);
    b.rod('metal', BLACK, .017, -.2, -.07, .066);
    b.cut('matte', tan, .043, [[-.34, .104], [-.14, .096], [-.14, .045], [-.21, .03], [-.31, -.06], [-.34, -.06]], .009);
    b.box('matte', RUBBER, 0, .022, -.343, .046, .17, .018);
    b.rod('metal', BLACK, .0125, .55, .8); b.box('metal', BLACK, 0, .07, .6, .03, .05, .03); b.brake(.85);
    b.box('metal', BRIGHT, -.028, .07, .1, .004, .026, .075); b.box('metal', BLACK, 0, .112, -.066, .05, .012, .03); b.box('metal', BLACK, .03, .045, .03, .01, .012, .022);
    b.grip(tan); b.trigger(); b.mag(0x4b4538, .164, .185); b.redDot(.09);
    b.cut('matte', tan, .034, [[.43, .02], [.485, .02], [.47, -.085], [.43, -.085]], .009);
    // Fixed steel bayonet beneath the standard rifle barrel (melee [V])
    b.box('metal', BLACK, 0, .034, .74, .016, .034, .048);
    b.box('metal', STEEL, 0, .014, .765, .026, .052, .011);
    b.cut('metal', BRIGHT, .007, [[.77, .03], [1.02, .026], [1.08, .015], [1.02, .003], [.77, .003]], .002);
  },
  pistol(b) {
    b.box('metal', STEEL, 0, .075, .09, .045, .055, .24);
    b.grip(BLACK); b.trigger();
    b.rod('metal', BLACK, .016, .16, .22, .075);
  },
  smg(b) {
    const shell = 0x3d4a4a;
    b.cut('matte', shell, .056, [[-.07, .108], [.3, .108], [.33, .08], [.33, .012], [.2, .006], [.185, -.03], [.115, -.03], [.1, -.012], [-.055, -.012], [-.07, .02]], .009);
    b.rail(-.05, .3); b.guard('matte', BLACK, .32, .48, .038); b.rod('metal', BLACK, .026, .47, .72, .06, { sides: 18 }); b.ring('metal', STEEL, .026, .004, .52); b.ring('metal', STEEL, .026, .004, .7);
    b.rod('matte', 0x050505, .009, .717, .722);
    for (const x of [-.02, .02]) b.rod('metal', STEEL, .006, -.27, -.06, .075, { x });
    b.cut('matte', BLACK, .04, [[-.295, .1], [-.265, .1], [-.265, -.03], [-.295, -.05]], .007);
    b.box('metal', BRIGHT, -.03, .075, .12, .004, .022, .06); b.box('metal', BLACK, .034, .09, .22, .02, .014, .026);
    b.grip(BLACK); b.trigger(); b.mag(BLACK, .15, .21, { lean: .04, curve: 0, width: .03, depth: .05 }); b.redDot(.08);
    b.cut('matte', BLACK, .032, [[.4, .022], [.445, .022], [.436, -.07], [.4, -.07]], .009);
  },
  shotgun(b) {
    const wood = 0x7a4526;
    b.cut('metal', STEEL, .056, [[-.07, .098], [.24, .1], [.27, .08], [.27, .01], [.06, -.018], [-.06, -.012], [-.08, .04]], .009);
    b.rod('metal', STEEL, .019, .24, .85, .078, { sides: 16 }); b.rod('metal', BLACK, .017, .24, .76, .034, { sides: 14 });
    b.rod('matte', 0x050505, .0145, .848, .852, .078); b.ring('metal', BLACK, .021, .006, .755, .078); b.box('metal', BLACK, 0, .056, .752, .02, .05, .018);
    b.put('metal', BRASS, new THREE.SphereGeometry(.006, 8, 6), 0, .103, .835);
    b.guard('matte', wood, .36, .58, .037, .036); for (let z = .385; z < .57; z += .024) b.ring('matte', 0x5b3019, .037, .004, z, .036);
    b.cut('matte', wood, .046, [[-.36, .07], [-.12, .066], [-.055, .076], [-.045, .01], [-.085, -.03], [-.14, -.01], [-.36, -.07]], .014);
    b.box('matte', RUBBER, 0, 0, -.365, .048, .148, .024); b.trigger(.05);
    b.box('metal', BRIGHT, -.03, .062, .1, .004, .03, .085); b.box('matte', BLACK, .033, .05, .1, .014, .05, .17);
    for (let i = 0; i < 5; i++) { b.put('matte', 0xa8322a, new THREE.CylinderGeometry(.0105, .0105, .05, 10), .046, .056, .034 + i * .033); b.put('metal', BRASS, new THREE.CylinderGeometry(.0115, .0115, .014, 10), .046, .026, .034 + i * .033); }
  },
  sniper(b) {
    const green = 0x515c42;
    b.cut('matte', green, .054, [[-.1, .062], [.52, .056], [.55, .04], [.55, .008], [.3, -.004], [.2, -.03], [.12, -.03], [.1, -.012], [-.04, -.012], [-.1, .02]], .011);
    b.cut('matte', green, .044, [[-.36, .085], [-.1, .068], [-.05, .02], [-.12, -.012], [-.2, -.012], [-.27, -.075], [-.36, -.08]], .011);
    b.box('matte', BLACK, 0, .1, -.23, .042, .028, .15, .03); b.box('matte', RUBBER, 0, 0, -.366, .046, .172, .022);
    b.rod('metal', STEEL, .026, -.07, .24, .075, { sides: 16 }); b.rail(-.05, .23, .108);
    b.rod('metal', BLACK, .021, .24, 1.32, .06, { r2: .015, sides: 14 }); b.brake(1.38, .025, BLACK);
    b.put('metal', BRIGHT, new THREE.CylinderGeometry(.007, .007, .06, 8), -.05, .06, .0, 0, 0, Math.PI / 2 - .5); b.put('metal', BLACK, new THREE.SphereGeometry(.014, 10, 8), -.077, .045, 0);
    b.grip(green, .005); b.trigger(.075); b.mag(BLACK, .16, .1, { lean: 0, curve: 0, width: .036, depth: .085 }); b.scope(-.06, .34);
    for (const s of [-1, 1]) { b.rod('metal', BLACK, .008, .32, .53, .004, { x: s * .03 }); b.box('matte', RUBBER, s * .03, .004, .31, .02, .02, .03); }
  },
  grenade_launcher(b) {
    b.cut('matte', 0x47503c, .056, [[-.06, .1], [.11, .1], [.11, -.012], [-.05, -.012], [-.06, .02]], .009);
    b.put('metal', STEEL, new THREE.CylinderGeometry(.108, .108, .2, 24).rotateX(Math.PI / 2), 0, .03, .215);
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + .5; b.put('matte', BLACK, new THREE.CylinderGeometry(.034, .034, .206, 14).rotateX(Math.PI / 2), Math.cos(a) * .067, .03 + Math.sin(a) * .067, .215); b.put('metal', 0xd19a3c, new THREE.CylinderGeometry(.027, .027, .21, 14).rotateX(Math.PI / 2), Math.cos(a) * .067, .03 + Math.sin(a) * .067, .215); }
    b.rod('metal', BLACK, .036, .31, .85, .06, { sides: 20 }); b.rod('matte', 0x050505, .027, .847, .852); b.ring('metal', STEEL, .037, .008, .84); b.guard('matte', 0x47503c, .34, .6, .047);
    b.box('metal', STEEL, 0, .105, .21, .03, .018, .28); b.rail(.08, .34, .14); b.redDot(.17, .152); b.grip(BLACK); b.trigger();
    b.rod('metal', BLACK, .016, -.22, -.05, .066); b.cut('matte', BLACK, .044, [[-.33, .1], [-.16, .096], [-.16, .04], [-.3, -.055], [-.33, -.055]], .01); b.box('matte', RUBBER, 0, .02, -.335, .048, .165, .02);
    b.cut('matte', BLACK, .034, [[.45, .015], [.5, .015], [.485, -.09], [.45, -.09]], .009);
  },
  anti_tank_rifle(b) {
    const wood = 0x6d4c2e;
    b.cut('metal', 0x5b5647, .066, [[-.12, .106], [.36, .106], [.4, .08], [.4, .012], [.1, -.02], [-.06, -.012], [-.12, .03]], .01);
    b.rod('metal', STEEL, .036, .38, .62, .06, { r2: .028, sides: 18 }); b.rod('metal', STEEL, .026, .6, 1.42, .06, { r2: .02, sides: 16 });
    for (let z = .42; z < .6; z += .03) b.ring('metal', BLACK, .036, .005, z);
    b.cut('metal', BLACK, .1, [[1.4, .09], [1.57, .104], [1.57, .016], [1.4, .03]], .01); for (const z of [1.45, 1.51]) b.box('matte', 0x090a0a, 0, .06, z, .104, .044, .022);
    b.cut('matte', wood, .05, [[.22, .012], [.62, .024], [.62, -.026], [.24, -.045]], .014); b.cut('matte', wood, .05, [[-.36, .08], [-.12, .084], [-.1, -.004], [-.2, -.018], [-.36, -.075]], .015);
    b.box('matte', RUBBER, 0, .002, -.37, .056, .165, .034); b.box('matte', 0x5a4634, 0, .1, -.24, .05, .03, .14);
    b.grip(wood); b.trigger(); b.mag(BLACK, .23, .13, { lean: .02, curve: 0, width: .046, depth: .12 }); b.scope(-.05, .26, .182); b.rail(-.08, .28, .112);
    b.put('metal', BRIGHT, new THREE.CylinderGeometry(.009, .009, .07, 8), -.062, .07, -.03, 0, 0, Math.PI / 2 - .4); b.put('metal', BLACK, new THREE.SphereGeometry(.018, 10, 8), -.094, .054, -.03);
    for (const s of [-1, 1]) b.rod('metal', BLACK, .009, .7, .98, .015, { x: s * .035 });
  },
  heavy_mg(b) {
    b.cut('metal', STEEL, .082, [[-.1, .124], [.34, .124], [.36, .09], [.36, .0], [.1, -.02], [-.06, -.012], [-.1, .02]], .009);
    b.box('metal', BLACK, 0, .13, .09, .074, .022, .28); b.box('metal', BRIGHT, -.044, .055, .16, .006, .036, .1); b.rail(-.08, .06, .146);
    b.rod('metal', BLACK, .031, .35, .8, .06, { sides: 16 }); for (let i = 0; i < 6; i++) for (let z = .4; z < .78; z += .075) b.put('matte', 0x0b0c0d, bevelBox(.012, .012, .036, .003), Math.cos(i * 1.047) * .029, .06 + Math.sin(i * 1.047) * .029, z);
    b.rod('metal', STEEL, .017, .78, 1.06); b.rod('metal', STEEL, .026, 1.06, 1.18, .06, { r2: .034 }); b.rod('matte', 0x050505, .02, 1.177, 1.182); b.rod('metal', STEEL, .011, .36, .86, .012);
    b.box('metal', BLACK, 0, .128, .76, .014, .05, .014); b.box('metal', STEEL, 0, .17, .42, .02, .018, .17); for (const z of [.35, .49]) b.box('metal', STEEL, 0, .135, z, .014, .07, .014);
    b.cut('matte', BLACK, .05, [[-.36, .1], [-.1, .11], [-.1, .0], [-.2, -.012], [-.33, -.07], [-.36, -.07]], .012); b.box('matte', RUBBER, 0, .014, -.366, .054, .175, .022);
    b.grip(BLACK); b.trigger(); b.box('matte', 0x5a6046, -.1, -.085, .2, .13, .16, .2, 0, 0, .012); b.box('matte', 0x474d37, -.1, .0, .2, .134, .016, .204); b.box('metal', BLACK, -.1, -.08, .303, .05, .02, .008);
    for (let i = 0; i < 9; i++) { const t = i / 8, a = t * 1.7; b.put('metal', BRASS, new THREE.CylinderGeometry(.0065, .0065, .07, 8).rotateX(Math.PI / 2), -.1 + Math.sin(a) * .06, .01 + t * .072, .2); }
  },
  bazooka(b) {
    const olive = 0x5d6640, dark = 0x454d31;
    b.put('matte', olive, new THREE.CylinderGeometry(.079, .079, 1.5, 24).rotateX(Math.PI / 2), 0, .095, .4);
    b.put('metal', BLACK, new THREE.CylinderGeometry(.08, .118, .17, 24, 1).rotateX(Math.PI / 2), 0, .095, -.42); b.put('matte', 0x080808, new THREE.CircleGeometry(.1, 22).rotateY(Math.PI), 0, .095, -.506);
    b.put('metal', BLACK, new THREE.CylinderGeometry(.09, .083, .07, 24).rotateX(Math.PI / 2), 0, .095, 1.13); b.put('matte', 0x080808, new THREE.CircleGeometry(.074, 22), 0, .095, 1.167);
    for (const z of [-.3, .02, .5, .86]) b.put('matte', dark, new THREE.CylinderGeometry(.086, .086, .045, 24).rotateX(Math.PI / 2), 0, .095, z);
    b.put('matte', 0xd9b23c, new THREE.CylinderGeometry(.0805, .0805, .03, 24).rotateX(Math.PI / 2), 0, .095, .98);
    b.cut('matte', BLACK, .06, [[-.16, .02], [.06, .02], [.05, -.03], [-.12, -.055]], .014); b.cut('matte', BLACK, .046, [[.24, .02], [.34, .02], [.32, -.14], [.25, -.14]], .011); b.cut('matte', BLACK, .042, [[.0, .02], [.08, .02], [.06, -.11], [0, -.11]], .011);
    b.box('metal', STEEL, 0, -.036, .13, .014, .007, .1); b.box('metal', BRIGHT, 0, -.012, .115, .01, .04, .01, .3);
    b.box('metal', BLACK, .112, .15, .34, .05, .07, .17); b.rod('metal', BLACK, .026, .22, .27, .152, { x: .112 }); b.rod('lens', 0x7fd3ff, .02, .218, .222, .152, { x: .112 }); b.box('lens', 0x7fd3ff, .112, .154, .427, .036, .044, .004, 0, 0, .001); b.box('metal', STEEL, .08, .12, .34, .03, .02, .1);
  },
  manpads(b) {
    const olive = 0x5b6742;
    b.put('matte', olive, new THREE.CylinderGeometry(.074, .074, 1.5, 24).rotateX(Math.PI / 2), 0, .135, .27);
    b.put('matte', 0xe0b53e, new THREE.CylinderGeometry(.0755, .0755, .05, 24).rotateX(Math.PI / 2), 0, .135, .78);
    for (const [z, l] of [[-.46, .09], [-.18, .05], [.49, .06], [1.0, .1]]) b.put('matte', BLACK, new THREE.CylinderGeometry(.088, .088, l, 24).rotateX(Math.PI / 2), 0, .135, z);
    b.put('lens', 0x7fb6d8, new THREE.SphereGeometry(.064, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), 0, .135, 1.035); b.put('matte', 0x080808, new THREE.CircleGeometry(.07, 20).rotateY(Math.PI), 0, .135, -.506);
    b.cut('matte', BLACK, .06, [[.1, .07], [.46, .07], [.43, .02], [.16, .02]], .012); b.cut('matte', BLACK, .046, [[.17, .03], [.26, .03], [.235, -.12], [.16, -.12]], .011); b.trigger(.28);
    b.put('metal', STEEL, new THREE.CylinderGeometry(.036, .036, .13, 16), 0, .0, .42); b.put('metal', BRASS, new THREE.SphereGeometry(.036, 14, 8), 0, -.066, .42);
    b.cut('matte', BLACK, .06, [[.16, .2], [.46, .2], [.46, .11], [.2, .11]], .01).position.x = .115; b.rod('metal', BLACK, .034, .1, .17, .155, { x: .115 }); b.rod('lens', 0x7fd3ff, .026, .098, .102, .155, { x: .115 }); b.box('lens', 0x7fd3ff, .115, .155, .463, .044, .05, .004, 0, 0, .001);
    for (const x of [-.05, 0, .05]) { b.rod('metal', STEEL, .005, .94, 1.2, .245, { x }); } b.box('metal', STEEL, 0, .245, 1.06, .13, .006, .01); b.box('metal', STEEL, 0, .245, 1.18, .13, .006, .01);
  },
};

// Baked once per weapon. Every soldier gets a copy because they dispose theirs.
const baked = new Map();
const FINISH = {
  metal: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .36, metalness: .72, envMapIntensity: 1.3 }),
  matte: () => new THREE.MeshStandardMaterial({ userData: { surface: 'polymer' }, vertexColors: true, roughness: .7, metalness: .08 }),
  lens: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .08, metalness: .6, emissive: 0x0b3a55, emissiveIntensity: .5 }),
};

export function weaponModel(id) {
  const name = GUNS[id] ? id : 'rifle';
  if (!baked.has(name)) {
    const bench = new Bench();
    GUNS[name](bench);
    baked.set(name, ['metal', 'matte', 'lens'].filter(layer => bench[layer].length).map(layer => {
      const mesh = combine(bench[layer], { vertexColors: true });
      for (const part of bench[layer]) part.geometry.dispose();
      return [layer, mesh.geometry];
    }));
  }
  const group = new THREE.Group();
  for (const [layer, geometry] of baked.get(name)) {
    const mesh = new THREE.Mesh(geometry.clone(), FINISH[layer]());
    mesh.castShadow = layer !== 'lens';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (name === 'heavy_mg') {
    // Folds along the barrel until the gunner settles.
    const bench = new Bench(), bipod = new THREE.Group();
    for (const side of [-1, 1]) {
      bench.box('metal', BLACK, side * .067, -.18, 0, .02, .38, .026, 0, side * .34);
      bench.box('metal', BLACK, side * .134, -.37, 0, .06, .014, .05);
    }
    bipod.name = 'Bipod';
    bipod.position.set(0, .035, .98);
    bipod.rotation.x = -Math.PI / 2;
    bipod.add(combine(bench.metal, FINISH.metal()));
    group.add(bipod);
  }
  return group;
}
