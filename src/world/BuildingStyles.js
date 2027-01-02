// How the buildings of each map are built. `wall`, `roof`, `trim` and the rest
// name a finish from Architecture.js and its color. `pitch` is rise over run.
const serif = 'Georgia, serif', stencil = 'Impact, "Arial Narrow", sans-serif';

const clapboard = {
  wall: ['siding', 0xded7c6], inside: ['plaster', 0xc9bfa8], core: ['boards', 0x8b7352], trim: ['boards', 0xe9e4d6], roof: ['shingle', 0x565a5c],
  floor: ['boards', 0x8a6b48], plinth: ['rubble', 0x8e887c], joinery: 0x8b7659, ceiling: ['boards', 0xa39378], pitch: .62, eave: .45, corner: 'board', window: 'sash', shutters: true,
  leaf: 'panel', leafColor: 0x3f4f46, attic: 'sash', gutter: 0xbfc0b6, sign: { ground: '#26342e', ink: '#e6d9b0', font: serif, frame: 0xcfc7b0 },
};
const barn = {
  ...clapboard, wall: ['boards', 0x8e3a2c], upright: true, inside: ['boards', 0x8a7153], ceiling: ['boards', 0x94836a], roof: ['steel', 0x7c8385], pitch: .58,
  leaf: 'barn', leafColor: 0x8e3a2c, attic: 'hay', shutters: false, blind: false, cupola: ['boards', 0x8e3a2c],
};

// Mekong: lime-washed walls gone green at the foot, deep tiled roofs.
const colonial = {
  wall: ['plaster', 0xc9a765], inside: ['plaster', 0xb9b18e], core: ['brick', 0x9a5b41], trim: ['boards', 0x4f5b49], roof: ['pantile', 0x9c5138], floor: ['brick', 0x9b6a50],
  ceiling: ['boards', 0x8f7d60], plinth: ['rubble', 0x8b8a78], joinery: 0x6f5a40, pitch: .52, hip: true, eave: .8, corner: 'none', window: 'sash', shutters: true, shutterColor: 0x3d6660,
  leaf: 'panel', leafColor: 0x3d6660, attic: 'none', gutter: false, sign: { ground: '#5e2a20', ink: '#e8cf8c', font: serif, frame: 0x4b3a29 },
};
const stilted = { ...colonial, wall: ['boards', 0x7d6648], upright: true, inside: ['boards', 0x8c7757], core: ['boards', 0x75603f], trim: ['boards', 0x4d3d2b], roof: ['thatch', 0x9a865a], floor: ['boards', 0x7c6547], shutterColor: 0x5c4a33, leafColor: 0x5c4a33 };

// Alps: squared logs over stone, steep enough to shed snow.
const chalet = {
  wall: ['logs', 0x85603f], inside: ['boards', 0xa3835a], core: ['logs', 0x85603f], trim: ['boards', 0x56402c], roof: ['shingle', 0x5c5750], floor: ['boards', 0x8b6c4a], ceiling: ['boards', 0xa88c66],
  plinth: ['rubble', 0x8d8d8a], gable: ['boards', 0x735237], joinery: 0x8a6a47, pitch: .66, eave: .9, corner: 'none', window: 'sash', shutters: true, shutterColor: 0x3b5a42,
  leaf: 'panel', leafColor: 0x4b3625, attic: 'sash', gutter: false, sign: { ground: '#3d2c1e', ink: '#efdcae', font: serif, frame: 0x6a4f35 },
};

// Redrock: mud brick under plaster, roof poles showing through the walls.
const adobe = {
  wall: ['plaster', 0xc28d61], inside: ['plaster', 0xd6bb92], core: ['brick', 0xa8744f], trim: ['boards', 0x6c4f36], roof: ['plaster', 0xb08660], floor: ['brick', 0xa97a59], ceiling: ['logs', 0x876747],
  plinth: ['rubble', 0xa67e5f], joinery: 0x775a3e, corner: 'none', parapet: .38, vigas: true, window: 'sash', shutters: true, shutterColor: 0x4d7272, leaf: 'panel', leafColor: 0x4d7272,
  sign: { ground: '#d9c08f', ink: '#5b2f1e', font: serif, frame: 0x6c4f36 },
};

// Lagoon: salt-bleached boards, thatch and bright shutters.
const bungalow = {
  wall: ['siding', 0xd8cba6], inside: ['boards', 0xc9b994], core: ['boards', 0x9a8460], trim: ['boards', 0xe4e0cd], roof: ['thatch', 0xa8905d], floor: ['boards', 0xa08861], ceiling: ['boards', 0xb9a47b],
  plinth: ['rubble', 0xb0aa98], joinery: 0x96805b, pitch: .6, hip: true, eave: .85, corner: 'board', window: 'sash', shutters: true, shutterColor: 0x4b7d77, leaf: 'panel', leafColor: 0x4b7d77, attic: 'none', gutter: false,
  sign: { ground: '#1f5f63', ink: '#f4e9c8', font: serif, frame: 0xe4e0cd },
};

// Pacific: poured bunkers, streaked by rain, every opening an embrasure.
const bunker = {
  wall: ['cast', 0x8d8c80], inside: ['cast', 0xa3a294], core: ['cast', 0x77776d], trim: ['cast', 0x7d7d72], roof: ['cast', 0x85857a], floor: ['cast', 0x8b8a7e], ceiling: ['cast', 0x99988b], plinth: ['cast', 0x6f7066],
  joinery: 0x68684c, corner: 'none', window: 'slit', shutters: false, blind: 'vent', skirting: false, leaf: 'steel', leafColor: 0x545b43,
  sign: { ground: '#3c4230', ink: '#dcd6b0', font: stencil, frame: 0x545b43 },
};

// Flanders: brick villages after four years of shelling.
const shelled = {
  wall: ['brick', 0x96563f], inside: ['plaster', 0xb0a78f], core: ['brick', 0x85493a], trim: ['boards', 0x8d8672], roof: ['pantile', 0x7f4937], floor: ['brick', 0x7d6556], ceiling: ['boards', 0x7e705a],
  plinth: ['rubble', 0x86816f], joinery: 0x6a5a46, pitch: .68, eave: .25, corner: 'quoin', quoin: ['cast', 0xa79e89], window: 'sash', shutters: true, shutterColor: 0x4f5f58, leaf: 'panel', leafColor: 0x4f5f58, attic: 'sash', gutter: 0x4b4f50, ruin: .5,
  sign: { ground: '#d8cfb4', ink: '#2b2a26', font: serif, frame: 0x5a4c3a },
};

// Salt mine: sheds bolted together from sheet steel.
const shed = {
  wall: ['steel', 0x76807f], inside: ['plate', 0x8f9488], core: ['plate', 0x5b6263], trim: ['plate', 0x3f474b], roof: ['steel', 0x5f686c], floor: ['cast', 0x86847e], ceiling: ['steel', 0x8a8f8c], plinth: ['cast', 0x77756f],
  joinery: 0x5d6461, pitch: .24, eave: .3, corner: 'board', window: 'sash', shutters: false, blind: 'vent', skirting: false, leaf: 'steel', leafColor: 0xa9782e, attic: 'none', gutter: 0x4a5256,
  sign: { ground: '#c99a2e', ink: '#201d17', font: stencil, frame: 0x3f474b },
};

// Glacier: insulated modules, bright so that they can be found in a whiteout.
const polar = {
  ...shed, wall: ['panel', 0xbf5a2c], inside: ['panel', 0xc9cec9], core: ['panel', 0x8d9698], trim: ['panel', 0xd5dad8], roof: ['steel', 0x9aa5aa], floor: ['panel', 0x737c80], ceiling: ['panel', 0xc2c8c5], plinth: ['cast', 0x858b8c], joinery: 0x8a9294,
  leafColor: 0x35495a, pitch: .3, gutter: false, sign: { ground: '#e6e9e4', ink: '#a33d1b', font: stencil, frame: 0x59656c },
};

// Aral: Soviet harbour offices, plaster falling off the brick.
const harbour = {
  wall: ['plaster', 0xb3a78c], inside: ['plaster', 0x93a394], core: ['brick', 0x98694f], trim: ['boards', 0x8f948a], roof: ['steel', 0x7d5a43], floor: ['boards', 0x7d6b54], ceiling: ['plaster', 0xa9a491], plinth: ['cast', 0x8a8476],
  joinery: 0x7a6a53, pitch: .42, eave: .4, corner: 'quoin', quoin: ['plaster', 0xc4bca4], window: 'sash', shutters: false, leaf: 'panel', leafColor: 0x4c6a72, shutterColor: 0x4c6a72, attic: 'round', gutter: 0x75543f, ruin: .22,
  sign: { ground: '#27474f', ink: '#ddd5bd', font: stencil, frame: 0x8f948a },
};

// The islands are all built from one set: bungalows, tin-roofed stores and bunkers.
const islandStore = { ...bungalow, wall: ['siding', 0xcba588], roof: ['steel', 0x97826e], hip: false, attic: 'round', awning: [0x4b7d77, 0xefe8d2] };
const radioBunker = { ...bunker, mast: 6 };

const dugout = base => ({ ...base, corner: 'none', pitch: 0, parapet: 0, ruin: 0, trim: ['boards', 0x6b583f], roof: ['boards', 0x6a5a45], coping: ['boards', 0x6a5a45], wall: ['logs', 0x7c6750], core: ['logs', 0x7c6750], inside: ['boards', 0x8b7556],
  floor: ['boards', 0x77624a], ceiling: ['boards', 0x94836a], joinery: 0x7d6a4e });
const concrete = base => ({ ...base, ...bunker, sign: base.sign });
const tower = (base, paint, more = {}) => ({ ...base, pitch: 0, ruin: 0, lining: base.wall, tower: paint, plainTower: true, ...more });

export const STYLES = {
  rolling_hills: {
    default: colonial, armory: dugout(colonial),
    gallery: tower(colonial, ['boards', 0x9a3526], { wall: ['rubble', 0x8f9082], lining: ['rubble', 0x8f9082], core: ['rubble', 0x7f8073], floor: ['stone', 0xa09c8b] }),
    'Supply Depot': { ...colonial, wall: ['brick', 0x9f6547], core: ['brick', 0x8d563c], roof: ['steel', 0x7b6350], hip: false, attic: 'round', pitch: .44, leaf: 'barn', leafColor: 0x4b6158, blind: false, shutters: false },
    'Signal Station': { ...colonial, mast: 7 },
    Farmhouse: stilted,
    'West Bluff Post': { ...stilted, roof: ['steel', 0x86796a], hip: false, attic: 'sash' },
    'Ferry Office': { ...colonial, wall: ['plaster', 0xa9b59a] },
  },
  alpine_peaks: {
    default: chalet, armory: dugout(chalet),
    gallery: tower(chalet, ['rubble', 0x858a8c], { wall: ['rubble', 0x8f9496], lining: ['rubble', 0x8f9496], core: ['rubble', 0x7d8284] }),
    'Gate Lodge': { ...chalet, chimney: [-3.8, 2, { finish: 'rubble', color: 0x8d8d8a, size: 1.2 }] },
    'Weather Station': { ...chalet, wall: ['plaster', 0xc9c6ba], core: ['brick', 0x8d5b47], inside: ['plaster', 0xc4beae], roof: ['steel', 0x7b4337], mast: 7.5, corner: 'quoin', quoin: ['cast', 0x95958f] },
    'Glacier Depot': { ...chalet, wall: ['rubble', 0x8d9092], core: ['rubble', 0x7d8082], leaf: 'barn', leafColor: 0x6c4a31, attic: 'hay', shutters: false },
    'Fjord Rescue': { ...chalet, wall: ['siding', 0xa14030], core: ['boards', 0x8b7352], gable: ['siding', 0xa14030], trim: ['boards', 0xdcd8cc], shutterColor: 0xdcd8cc },
  },
  desert_dunes: {
    default: adobe, armory: dugout(adobe), gallery: tower(adobe, ['rubble', 0xc48d60], { lining: ['plaster', 0xc28d61], wall: ['rubble', 0xb98259], core: ['rubble', 0xa8744f] }),
    'Market Hall': { ...adobe, wall: ['plaster', 0xd2aa7c], awning: [0xa8482f, 0xe6d3ab], leafColor: 0x7b4a2c, shutterColor: 0x7b4a2c },
    'Mesa Workshop': { ...adobe, leaf: 'barn', leafColor: 0x775a3e, blind: false, shutters: false },
    'Pump House': { ...adobe, wall: ['rubble', 0xb07f5b], core: ['rubble', 0x9c6e4e], leafColor: 0x5c4a38, shutterColor: 0x5c4a38, mast: 5 },
    'Canyon Lookout': { ...adobe, wall: ['rubble', 0xb27a55], core: ['rubble', 0x9c6e4e] },
  },
  lagoon_islands: {
    default: bungalow, armory: dugout(bungalow), gallery: tower(bungalow, ['plaster', 0xe6dfcd], { wall: ['rubble', 0xb9b3a0], lining: ['plaster', 0xd9d2bd], core: ['rubble', 0xa49d8a] }),
    'Radio Island Office': radioBunker, 'Palm Landing Store': islandStore,
  },
  pacific_island: {
    default: bunker, armory: concrete(bunker), gallery: tower(bunker, ['cast', 0x6f7563]),
    'Command Bunker': radioBunker, 'Ammunition Dump': islandStore,
  },
  flanders_field: {
    default: shelled, armory: dugout(shelled), gallery: tower(shelled, ['rubble', 0x9b9180], { wall: ['rubble', 0x989080], lining: ['rubble', 0x989080], core: ['rubble', 0x867e70], floor: ['stone', 0x8f897a] }),
    'Menin Estaminet': { ...shelled, wall: ['plaster', 0xb9a884], chimney: [-3.4, -2], shutterColor: 0x6c3a2d, leafColor: 0x6c3a2d },
    'Dressing Station': { ...shelled, wall: ['rubble', 0x8f8a7a], core: ['rubble', 0x807b6c], chimney: [3.4, 2] },
    'Brewery Cellars': { ...shelled, chimney: [-4.5, 3, { size: 1.3, top: 3.4 }], leaf: 'barn', leafColor: 0x4d4a3c, shutters: false },
    'Messines Post': { ...shelled, wall: ['rubble', 0x8f8a7a], core: ['rubble', 0x807b6c] },
  },
  salt_mine: {
    default: shed, armory: concrete(shed), gallery: tower(shed, ['brick', 0x8a5646], { wall: ['brick', 0x7c5548], lining: ['plate', 0x59636a], core: ['brick', 0x6b483d] }),
    'West Store Room': { ...shed, wall: ['boards', 0x7d6b54], upright: true, core: ['boards', 0x6f5e49], leafColor: 0x5b4b39, leaf: 'panel' },
    'West Survey Office': { ...shed, wall: ['brick', 0x80584a], core: ['brick', 0x6f4b3f], leaf: 'panel', leafColor: 0x3f5a52 },
    'East Hoist': { ...shed, wall: ['steel', 0x8a6a3e] },
  },
  glacier_outpost: {
    default: polar, armory: concrete(polar), gallery: tower(polar, ['panel', 0xcbd2d2], { wall: ['panel', 0xbf5a2c], lining: ['panel', 0xcbd2d2], floor: ['panel', 0x7e888c] }),
    ice_cave: { wall: ['ice', 0xa9d3ea], inside: ['ice', 0x9fcbe5], core: ['ice', 0x8fbfde], trim: ['ice', 0xb6daec], floor: ['ice', 0xa3c6d8], roof: ['ice', 0xb9dced], plinth: ['ice', 0xa9d3ea], joinery: 0x9fcbe5, cave: true, sign: polar.sign },
    'Satellite Control': { ...polar, wall: ['panel', 0xd4d8d4], trim: ['panel', 0xbf5a2c], mast: 7 },
    'Fjord Landing': { ...polar, wall: ['panel', 0x3f6c86] }, 'Vent Pump House': { ...polar, wall: ['steel', 0xc4933a] },
  },
  sands_of_aral: {
    default: harbour, armory: dugout(harbour), gallery: tower(harbour, ['brick', 0x95705a], { wall: ['plaster', 0xa89b82], lining: ['cast', 0x8f897c], floor: ['cast', 0x8f897c] }),
    'Salt Weigh House': { ...harbour, wall: ['brick', 0x9a7159], core: ['brick', 0x8a624d], leaf: 'barn', leafColor: 0x6b5a49, attic: 'hay', blind: false },
    freighter: { trim: ['plate', 0x4d443c], sign: { ground: '#3a2b24', ink: '#d8cdb0', font: stencil, frame: 0x3a2b24 } },
    'Pier Office': { ...harbour, mast: 6, wall: ['plaster', 0x9db0a8] },
  },
  petra: {
    default: { ...adobe, wall: ['rubble', 0xb06a4c], core: ['rubble', 0x9a5a40], inside: ['plaster', 0xc08a66], roof: ['plaster', 0xa9684b], plinth: ['rubble', 0x99593f], shutterColor: 0x5c4a38, leafColor: 0x5c4a38 },
    armory: dugout(adobe), gallery: tower(adobe, ['rubble', 0xb5694c], { wall: ['rubble', 0xb06a4c], lining: ['rubble', 0xb06a4c], core: ['rubble', 0x9a5a40], floor: ['stone', 0xb87a5a] }),
  },
  maple_hollow: {
    default: clapboard,
    armory: { ...clapboard, wall: ['logs', 0x7c6750], core: ['logs', 0x7c6750], inside: ['boards', 0x8b7556], trim: ['boards', 0x6b583f], floor: ['boards', 0x77624a], plinth: ['rubble', 0x8e887c], roof: ['boards', 0x6a5a45] },
    gallery: { ...clapboard, wall: ['rubble', 0x9a9082], inside: ['rubble', 0x9a9082], core: ['rubble', 0x8a8174], trim: ['boards', 0xd9d2c0], floor: ['boards', 0x85694a], lining: ['boards', 0x7c634a], tower: ['siding', 0xa64a38] },
    'Hollow Sugarhouse': { ...barn, lantern: { size: 2.2, spire: .9 }, wall: ['boards', 0x94674a], cupola: ['boards', 0x94674a], leafColor: 0x7d4f39, roof: ['steel', 0x83755f] },
    'Maple Grange': { ...barn, lantern: { size: 1.5 } },
    'Orchard Barn': { ...barn, lantern: { size: 1.5 }, roof: ['shingle', 0x5d5750] },
    'General Store': { ...clapboard, wall: ['siding', 0xcbb37c], shutterColor: 0x35503f, leafColor: 0x35503f, chimney: [-3.6, 2], awning: [0x8f3a2e, 0xe6dcc2] },
    'Town Hall': { ...clapboard, wall: ['siding', 0xe6e2d6], shutterColor: 0x2c3a3a, leafColor: 0x6d2f26, attic: 'round', lantern: { size: 2, spire: 2.6, clock: true }, roof: ['shingle', 0x4d5458] },
    'Post Office': { ...clapboard, wall: ['brick', 0x9c5440], core: ['brick', 0x8d4b3a], gable: ['siding', 0xdcd7ca], shutterColor: 0x27394a, leafColor: 0x27394a, chimney: [2.9, -2], attic: 'round' },
    'Birch Ridge Cabin': { ...clapboard, wall: ['logs', 0x8b6946], core: ['logs', 0x8b6946], inside: ['logs', 0x957552], gable: ['shingle', 0x77644c], trim: ['boards', 0x5f4b35], shutterColor: 0x6e3b2c, leafColor: 0x5f4b35,
      roof: ['shingle', 0x5a554c], chimney: [-4.6, 2, { finish: 'rubble', color: 0x8e887c, size: 1.3 }], corner: 'none', gutter: false },
  },
};

export function styleOf(terrain, site) {
  const map = STYLES[terrain.mapDef.id];
  // Carved rock is not built from panels.
  if (!map || ['siq', 'treasury'].includes(site.plan)) return null;
  const plan = site.plan === 'shelter' ? 'armory' : site.plan;
  return map[site.name] ?? map[plan] ?? map.default;
}

/** Make the stacked boxes inside a slope or a curve share the health of their roof. */
export function raiseRoof(roof, parts) {
  roof.dependents = parts;
  for (const part of parts) part.raisedOn = roof;
  const top = parts.at(-1);
  if (top) roof.crown = top.baseY + top.height - roof.baseY;
}


// Sheeting, tiles, thatch and boards on rafters stop a bullet but not a shell.
const THIN_ROOFS = new Set(['steel', 'shingle', 'pantile', 'thatch', 'boards']);
// Shelters are heaped with earth, towers are vaulted and ships have armoured decks.
const HEAVY_PLANS = new Set(['armory', 'shelter', 'gallery', 'freighter', 'ice_cave']);
export const hasThinRoof = (site, style) => Boolean(style?.roof) && !HEAVY_PLANS.has(site.plan) && THIN_ROOFS.has(style.roof[0]);
