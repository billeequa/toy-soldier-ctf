import { TIME_OF_DAY_OPTIONS, WEATHER_OPTIONS } from '../world/Atmosphere.js';

export const VEHICLE_CLASSES = Object.freeze(['jeep', 'heli', 'sam', 'tank', 'boat']);

export const BOT_DIFFICULTIES = Object.freeze({
  relaxed: { reaction: 1.4, aimError: 1.55, burstPause: 1.35 },
  standard: { reaction: 1, aimError: 1, burstPause: 1 },
  veteran: { reaction: 0.75, aimError: 0.64, burstPause: 0.72 },
});

export const DEFAULT_MATCH_OPTIONS = Object.freeze({
  teamSize: 5,
  difficulty: 'standard',
  tickets: null,
  timeOfDay: 'auto',
  weather: 'dynamic',
  vehicles: Object.freeze(Object.fromEntries(VEHICLE_CLASSES.map((kind) => [kind, true]))),
});

function boundedInteger(value, min, max, fallback) {
  if (typeof value !== 'number' && typeof value !== 'string') return fallback;
  if (String(value).trim() === '') return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
}

export function normalizeMatchOptions(options) {
  return {
    teamSize: boundedInteger(options?.teamSize, 1, 20, DEFAULT_MATCH_OPTIONS.teamSize),
    difficulty: Object.hasOwn(BOT_DIFFICULTIES, options?.difficulty) ? options.difficulty : DEFAULT_MATCH_OPTIONS.difficulty,
    tickets: boundedInteger(options?.tickets, 25, 500, DEFAULT_MATCH_OPTIONS.tickets),
    timeOfDay: TIME_OF_DAY_OPTIONS.includes(options?.timeOfDay) ? options.timeOfDay : DEFAULT_MATCH_OPTIONS.timeOfDay,
    weather: WEATHER_OPTIONS.includes(options?.weather) ? options.weather : DEFAULT_MATCH_OPTIONS.weather,
    vehicles: Object.fromEntries(VEHICLE_CLASSES.map((kind) => [kind, options?.vehicles?.[kind] !== false])),
  };
}
