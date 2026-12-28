// CPU-only match runner for development and capacity checks, with no sockets.
import { parseArgs } from 'node:util';
import { MatchSimulation } from '../src/core/MatchSimulation.js';
import { GAME_MODES } from '../src/registries/gameModes.js';
import { listMaps } from '../src/registries/maps.js';

const { values } = parseArgs({ options: {
  map: { type: 'string', default: 'rolling_hills' },
  mode: { type: 'string', default: 'conquest' },
  'team-size': { type: 'string', default: '10' },
  seconds: { type: 'string', default: '60' },
} });
const seconds = Number(values.seconds);
const teamSize = Number(values['team-size']);
if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 3600 ||
    !Number.isInteger(teamSize) || teamSize < 1 || teamSize > 20 ||
    !Object.hasOwn(GAME_MODES, values.mode) || !listMaps().some(map => map.id === values.map)) {
  throw new Error('Use a registered map/mode, team size 1–20 and 0–3600 simulation seconds.');
}
const sim = new MatchSimulation();
try {
  sim.startMatch({ mapId: values.map, modeId: values.mode, teamSize });
  if (sim.deployment) sim.deployPlayer();
  const before = performance.now();
  for (let n = 0; n < Math.ceil(seconds * 30) && !sim.matchEnded; n++) sim.step(1 / 30);
  const wallSeconds = (performance.now() - before) / 1000;
  console.log(JSON.stringify({
    map: sim.selectedMapId, mode: sim.selectedModeId, soldiers: sim.soldiers.length,
    bots: sim.bots.length, vehicles: sim.vehicles.length, tickRate: 30, ticks: sim.tick,
    simulationSeconds: Number(sim.elapsed.toFixed(3)),
    wallSeconds: Number(wallSeconds.toFixed(3)),
    meanTickMs: Number((wallSeconds * 1000 / sim.tick).toFixed(3)),
    scores: sim.mode.scores, winner: sim.winnerTeam,
  }, null, 2));
} finally {
  sim.dispose();
}
