// How the buildings of each map are built. `wall`, `roof`, `trim` and the rest
// name a finish from Architecture.js and its color. `pitch` is rise over run.
const serif = 'Georgia, serif';

const clapboard = {
  wall: ['siding', 0xded7c6], inside: ['plaster', 0xc9bfa8], core: ['boards', 0x8b7352], trim: ['boards', 0xe9e4d6], roof: ['shingle', 0x565a5c],
  floor: ['boards', 0x8a6b48], plinth: ['rubble', 0x8e887c], joinery: 0x8b7659, ceiling: ['boards', 0xa39378], pitch: .62, eave: .45, corner: 'board', window: 'sash', shutters: true,
  leaf: 'panel', leafColor: 0x3f4f46, attic: 'sash', gutter: 0xbfc0b6, sign: { ground: '#26342e', ink: '#e6d9b0', font: serif, frame: 0xcfc7b0 },
};
const barn = {
  ...clapboard, wall: ['boards', 0x8e3a2c], upright: true, inside: ['boards', 0x8a7153], ceiling: ['boards', 0x94836a], roof: ['steel', 0x7c8385], pitch: .58,
  leaf: 'barn', leafColor: 0x8e3a2c, attic: 'hay', shutters: false, blind: false, cupola: ['boards', 0x8e3a2c],
};

export const STYLES = {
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
  if (!map) return null;
  const plan = site.plan === 'shelter' ? 'armory' : site.plan;
  return map[site.name] ?? map[plan] ?? map.default;
}
