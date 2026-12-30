// Oriented hulls, independent of the larger targeting spheres and gun barrels.
// Half width, half length, height, inverse mass.
const hull = {
  tank: [1.84, 3.47, 2.75, .16],
  jeep: [1.12, 2.65, 2.24, 1],
  aa_truck: [1.12, 2.65, 2.35, .85],
  gunboat: [1.65, 4.3, 2.2, .4],
  helicopter: [1.45, 3.65, 2.65, .52],
};

// Three overlapping discs approximate the hull against static scenery.
export function resolveChassis(v, terrain) {
  const [width, length, height] = hull[v.type];
  const radius = width + .08;
  const sx = Math.sin(v.yaw) * (length - radius), sz = Math.cos(v.yaw) * (length - radius);
  const p = v.position;
  const probe = v.contactProbe ??= p.clone();
  for (let end = -1; end <= 1; end++) {
    probe.set(p.x + sx * end, p.y, p.z + sz * end);
    terrain.resolveObstacleCollision(probe, radius, p.y + .18, height - .18);
    p.x = probe.x - sx * end;
    p.z = probe.z - sz * end;
  }
}

function move(v, nx, nz, amount, terrain) {
  const p = v.position;
  p.x += nx * amount;
  p.z += nz * amount;
  terrain.clampToWorld(p, 6);
  if (v.type !== 'helicopter' && v.type !== 'gunboat') {
    resolveChassis(v, terrain);
    const floorY = terrain.getHeight(p.x, p.z) + .05;
    if (!v.floating && p.y < floorY) p.y = floorY;
  }
  const inward = v.velocity.x * nx + v.velocity.z * nz;
  if (inward < 0) {
    v.velocity.x -= inward * nx;
    v.velocity.z -= inward * nz;
  }
  const forward = Math.sin(v.yaw) * nx + Math.cos(v.yaw) * nz;
  if (v.speed * forward < 0) v.speed *= 1 - Math.abs(forward);
  v.mesh.position.copy(p);
}

function separate(a, b, terrain) {
  const A = hull[a.type], B = hull[b.type];
  if (!A || !B || !b.alive) return;
  const dx = b.position.x - a.position.x, dz = b.position.z - a.position.z;
  const dy = b.position.y - a.position.y;
  if (dx * dx + dz * dz > 100 || dy >= A[2] || dy <= -B[2]) return;
  const sa = Math.sin(a.yaw), ca = Math.cos(a.yaw);
  const sb = Math.sin(b.yaw), cb = Math.cos(b.yaw);
  let depth = Infinity, nx = 0, nz = 0;
  for (let axis = 0; axis < 4; axis++) {
    const x = axis === 0 ? ca : axis === 1 ? sa : axis === 2 ? cb : sb;
    const z = axis === 0 ? -sa : axis === 1 ? ca : axis === 2 ? -sb : cb;
    const distance = dx * x + dz * z;
    const overlap = A[0] * Math.abs(ca*x - sa*z) + A[1] * Math.abs(sa*x + ca*z)
      + B[0] * Math.abs(cb*x - sb*z) + B[1] * Math.abs(sb*x + cb*z) - Math.abs(distance);
    if (overlap <= .0001) return;
    if (overlap < depth) {
      depth = overlap;
      nx = distance < 0 ? -x : x;
      nz = distance < 0 ? -z : z;
    }
  }
  const share = A[3] / (A[3] + B[3]);
  move(a, -nx, -nz, depth * share, terrain);
  move(b, nx, nz, depth * (1 - share), terrain);
  return true;
}

export function resolveVehicleContacts(vehicles, terrain) {
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (let i = 0; i < vehicles.length; i++) {
      if (!vehicles[i].alive) continue;
      for (let j = i + 1; j < vehicles.length; j++) {
        if (separate(vehicles[i], vehicles[j], terrain)) changed = true;
      }
    }
    if (!changed) break;
  }
}
