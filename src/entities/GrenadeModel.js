import * as THREE from '#three';
import { batchRigidParts } from '../world/RigidParts.js';

// Unit-radius models are also used for the held item on the soldier rig.
export function grenadeModel(sticky = false) {
  const group = new THREE.Group();
  group.name = sticky ? 'Magnetic grenade' : 'Fragmentation grenade';
  const enamel = new THREE.MeshStandardMaterial({ color: sticky ? 0xc78932 : 0x607440, roughness: .74 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2b3033, metalness: .7 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xabb0ae, metalness: .8 });
  const band = new THREE.MeshStandardMaterial({ color: 0xffcf4a });
  const add = (geo, mat, x, y, z) => {
    const part = new THREE.Mesh(geo, mat);
    part.position.set(x, y, z);
    group.add(part);
    return part;
  };
  const cylinder = (radius, height, y, mat) =>
    add(new THREE.CylinderGeometry(radius, radius, height, 16), mat, 0, y, 0);
  if (sticky) {
    cylinder(.91, .22, -.32, iron);
    cylinder(.82, .54, .02, enamel);
    cylinder(.85, .08, .16, band);
    cylinder(.59, .12, .33, iron);
    for (const x of [-.55, .55]) for (const z of [-.55, .55]) {
      add(new THREE.CylinderGeometry(.18, .18, .36, 8), steel, x, -.25, z);
    }
  } else {
    add(new THREE.SphereGeometry(.86, 16, 12), iron, 0, 0, 0).scale.y = 1.13;
    for (let j = -2; j <= 2; j++) {
      const radius = Math.sqrt(1 - (j * .35) ** 2);
      for (let i = 0; i < 10; i++) {
        const angle = i * Math.PI / 5;
        const tile = add(new THREE.BoxGeometry(radius * .49, .32, .16), enamel,
          Math.sin(angle) * radius * .85, j * .35, Math.cos(angle) * radius * .85);
        tile.rotation.set(-j * .32, angle, 0, 'YXZ');
      }
    }
    cylinder(.55, .1, .87, band);
  }
  const top = sticky ? .42 : .94;
  cylinder(.32, .34, top + .14, iron);
  add(new THREE.BoxGeometry(.95, .13, .24), steel, .24, top + .36, 0);
  add(new THREE.BoxGeometry(.14, top + .4, .24), steel, .88, top * .5 + .17, 0).rotation.z = .30;
  add(new THREE.TorusGeometry(.275, .046, 6, 16), steel, -.42, top + .1, .29);
  batchRigidParts(group);
  return group;
}
