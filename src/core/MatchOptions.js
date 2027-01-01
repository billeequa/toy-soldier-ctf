import { TIME_OF_DAY_OPTIONS, WEATHER_OPTIONS } from '../world/Atmosphere.js';

export const VEHICLE_CLASSES = Object.freeze(['jeep', 'heli', 'sam', 'tank', 'boat']);
export const MAX_TEAM_SIZE = 32;

export const BOT_DIFFICULTIES = Object.freeze({
  relaxed: { reaction: 1.4, aimError: 1.55, burstPause: 1.35 },
  standard: { reaction: 1, aimError: 1, burstPause: 1 },
  veteran: { reaction: 0.75, aimError: 0.64, burstPause: 0.72 },
});

export const DEFAULT_MATCH_OPTIONS = Object.freeze({
  teamSize: 20,
  difficulty: 'standard',
  tickets: null,
  hardcoreLives: 3,
  timeOfDay: 'auto',
  weather: 'auto',
  vehicles: Object.freeze(Object.fromEntries(VEHICLE_CLASSES.map((kind) => [kind, true]))),
});

function boundedInteger(value, min, max, fallback) {
  if (typeof value !== 'number' && typeof value !== 'string') return fallback;
  if (String(value).trim() === '') return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
}

/**
 * Scales per-team vehicle counts and unlocked vehicle types by teamSize so
 * small matches stay infantry-focused (e.g. 5v5 tanks only, no helis) while
 * large battles scale up to full 2x armor, air, gunboat, and transport pools.
 */
export function getFleetComposition(teamSize, modeId) {
  const n = boundedInteger(teamSize, 1, MAX_TEAM_SIZE, DEFAULT_MATCH_OPTIONS.teamSize);
  if (modeId === 'hardcore') return {
    jeep: 1, tank: n === 32 ? 2 : Number(n >= 6), boat: Number(n >= 12), sam: Number(n >= 24), heli: Number(n >= 24),
  };
  if (n <= 3) return { tank: 1, jeep: 1, boat: 0, sam: 0, heli: 0 };
  if (n <= 6) return { tank: 2, jeep: 0, boat: 0, sam: 0, heli: 0 };
  if (n <= 11) return { tank: 2, jeep: 1, boat: 1, sam: 1, heli: 1 };
  if (n <= 21) return { tank: 2, jeep: 2, boat: 1, sam: 1, heli: 2 };
  return { tank: 2, jeep: 2, boat: 2, sam: 2, heli: 2 };
}

export function normalizeMatchOptions(options) {
  return {
    teamSize: boundedInteger(options?.teamSize, 1, MAX_TEAM_SIZE, DEFAULT_MATCH_OPTIONS.teamSize),
    difficulty: Object.hasOwn(BOT_DIFFICULTIES, options?.difficulty) ? options.difficulty : DEFAULT_MATCH_OPTIONS.difficulty,
    hardcoreLives: boundedInteger(options?.hardcoreLives, 1, 25, DEFAULT_MATCH_OPTIONS.hardcoreLives),
    tickets: boundedInteger(options?.tickets, 25, 500, DEFAULT_MATCH_OPTIONS.tickets),
    timeOfDay: TIME_OF_DAY_OPTIONS.includes(options?.timeOfDay) ? options.timeOfDay : DEFAULT_MATCH_OPTIONS.timeOfDay,
    weather: WEATHER_OPTIONS.includes(options?.weather) ? options.weather : DEFAULT_MATCH_OPTIONS.weather,
    vehicles: Object.fromEntries(VEHICLE_CLASSES.map((kind) => [kind, options?.vehicles?.[kind] !== false])),
  };
}
