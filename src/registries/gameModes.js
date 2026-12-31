import { ConquestMode } from '../modes/Conquest.js';
import { CaptureTheFlagMode } from '../modes/CaptureTheFlag.js';
import { HardcoreMode } from '../modes/Hardcore.js';
import { TeamDeathmatchMode } from '../modes/TeamDeathmatch.js';

/**
 * PLUGGABLE GAME MODE REGISTRY
 * ============================
 * Add any new BaseMode subclass here and it automatically appears
 * in the main menu selector.
 */
export const GAME_MODES = {
  ctf: {
    id: 'ctf',
    name: 'Capture the Flag',
    description: 'Steal the enemy flag across the rolling hills and return it home.',
    create: (engine) => new CaptureTheFlagMode(engine, { capturesToWin: 3 }),
  },
  conquest: {
    id: 'conquest',
    name: 'Conquest',
    description: 'Capture and hold three objectives, deploy from friendly positions, and deplete enemy tickets.',
    create: (engine) => new ConquestMode(engine),
  },
  hardcore: {
    id: 'hardcore',
    name: 'Hardcore',
    description: 'Limited lives and a one-time vehicle pool. Drone operators patrol the field. Eliminate the opposing team to win.',
    create: (engine) => new HardcoreMode(engine),
  },
  tdm: {
    id: 'tdm',
    name: 'Team Deathmatch',
    description: 'Pure hill warfare — first team to hit the elimination target wins.',
    create: (engine) => new TeamDeathmatchMode(engine),
  },
};

export function registerGameMode(def) {
  GAME_MODES[def.id] = def;
}

export function getGameMode(id) {
  return GAME_MODES[id] || GAME_MODES.ctf;
}

export function listGameModes() {
  return Object.values(GAME_MODES);
}
