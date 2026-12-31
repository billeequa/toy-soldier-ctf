import * as THREE from '#three';

export const TIME_OF_DAY_OPTIONS = Object.freeze(['auto', 'dawn', 'day', 'dusk', 'night']);
export const WEATHER_OPTIONS = Object.freeze(['auto', 'overcast', 'dynamic', 'clear', 'storm', 'extreme']);

const WEATHER_KIND_BY_GROUND = {
  loam: 'rain',
  mud: 'rain',
  coral: 'rain',
  snow: 'snow',
  sand: 'sand',
};

function mixHex(hexA, hexB, t) {
  return new THREE.Color(hexA).lerp(new THREE.Color(hexB), t).getHex();
}

function mixCss(cssA, cssB, t) {
  return '#' + new THREE.Color(cssA).lerp(new THREE.Color(cssB), t).getHexString();
}

/**
 * Computes effective sky, fog, sun, ambient, and storm-precipitation parameters
 * for any combination of map, Time of Day (`auto|dawn|day|dusk|night`),
 * and Weather Intensity (`dynamic|clear|storm|extreme`).
 */
export function resolveAtmosphere(mapDef, timeOfDay = 'auto', weather = 'auto') {
  if (weather === 'auto') weather = mapDef.defaultWeather ?? 'dynamic';
  // No sky, night or storm reaches an underground map.
  if (mapDef.underground) { timeOfDay = 'auto'; weather = 'clear'; }
  if (mapDef.clearWeather) weather = 'clear';
  const basePos = mapDef.light?.position ?? [115, 130, 75];
  let skyTop = mapDef.skyTop || '#3889bd';
  let skyHorizon = mapDef.skyHorizon || '#c6e1e9';
  let fogColor = mapDef.fogColor ?? 0xbfdde1;
  let fogNear = mapDef.fogNear ?? 155;
  let fogFar = mapDef.fogFar ?? 415;
  let hemiSky = mapDef.hemiSky ?? 0xd4eafa;
  let hemiGround = mapDef.hemiGround ?? 0x7c8557;
  let hemiIntensity = mapDef.light?.fill ?? 0.95;
  let sunColor = mapDef.sunColor ?? 0xfff1ce;
  let sunIntensity = mapDef.sunIntensity ?? 1.7;
  let sunPosition = [...basePos];
  let rimIntensity = mapDef.light?.rim ?? 0.48;
  let cloudDensity = mapDef.light?.cloud ?? 0.65;
  let exposure = 1.15;
  let isNight = false;

  if (timeOfDay === 'dawn') {
    skyTop = '#223c69';
    skyHorizon = '#f2a472';
    fogColor = 0xd69f82;
    hemiSky = 0xffcfb0;
    hemiGround = mixHex(hemiGround, 0x4b3d4a, 0.45);
    hemiIntensity = 0.92;
    sunColor = 0xffad6e;
    sunIntensity = 1.42;
    sunPosition = [168, 46, -110];
    rimIntensity = 0.46;
    cloudDensity = Math.max(cloudDensity, 0.78);
    exposure = 1.1;
  } else if (timeOfDay === 'day') {
    skyTop = '#287ec4';
    skyHorizon = '#c7eaf5';
    fogColor = mixHex(fogColor, 0xcce8f2, 0.35);
    hemiSky = 0xdef2ff;
    hemiIntensity = 1.08;
    sunColor = 0xfff7df;
    sunIntensity = 1.85;
    sunPosition = [95, 175, 65];
    rimIntensity = 0.52;
    exposure = 1.18;
  } else if (timeOfDay === 'dusk') {
    skyTop = '#261e45';
    skyHorizon = '#e67845';
    fogColor = 0xbd7760;
    fogNear = Math.round(fogNear * 0.88);
    fogFar = Math.round(fogFar * 0.9);
    hemiSky = 0xf49d72;
    hemiGround = mixHex(hemiGround, 0x3b2c38, 0.55);
    hemiIntensity = 0.84;
    sunColor = 0xff8142;
    sunIntensity = 1.46;
    sunPosition = [-172, 34, 96];
    rimIntensity = 0.42;
    cloudDensity = Math.max(cloudDensity, 0.84);
    exposure = 1.08;
  } else if (timeOfDay === 'night') {
    isNight = true;
    skyTop = '#070e1d';
    skyHorizon = '#182840';
    fogColor = 0x0f1a2c;
    fogNear = Math.round(fogNear * 0.55);
    fogFar = Math.round(fogFar * 0.64);
    hemiSky = 0x4c6e9e;
    hemiGround = 0x16202b;
    hemiIntensity = 0.78;
    sunColor = 0xa8ccff; // cool bright moonlight so soldiers & vehicles stay readable!
    sunIntensity = 0.82;
    sunPosition = [-110, 128, -85];
    rimIntensity = 0.36;
    cloudDensity = Math.max(cloudDensity, 0.72);
    exposure = 1.04;
  }

  const weatherKind = weather === 'clear' ? 'clear' : weather === 'overcast' ? 'rain' : (WEATHER_KIND_BY_GROUND[mapDef.groundStyle] ?? 'rain');
  const baseIntensity =
    weather === 'clear' ? 0
      : weather === 'overcast' ? 1.5 : weather === 'storm' ? 1.15
        : weather === 'extreme' ? 1.65
          : 0.82; // dynamic active combat weather!

  // Brooding storm clouds, darker skies, and tighter storm fog!
  if (baseIntensity > 0) {
    const stormShade = weather === 'overcast' ? .92 : weather === 'extreme' ? 0.64 : weather === 'storm' ? 0.44 : 0.22;
    const stormFogHex =
      weatherKind === 'sand'
        ? (isNight ? 0x2a2118 : 0xc79566)
        : weatherKind === 'snow'
          ? (isNight ? 0x192536 : 0xb2c8db)
          : (isNight ? 0x0b121e : 0x5c6f7e);

    skyTop = mixCss(skyTop, isNight ? '#050810' : weatherKind === 'sand' ? '#8c623d' : '#2e3c4c', stormShade);
    skyHorizon = mixCss(skyHorizon, '#' + new THREE.Color(stormFogHex).getHexString(), stormShade * 0.92);
    fogColor = mixHex(fogColor, stormFogHex, stormShade * 0.88);
    fogNear = Math.round(fogNear * (weather === 'extreme' ? 0.44 : weather === 'storm' ? 0.62 : 0.82));
    fogFar = Math.round(fogFar * (weather === 'extreme' ? 0.56 : weather === 'storm' ? 0.74 : 0.9));
    sunIntensity *= (1 - stormShade * 0.45);
    hemiIntensity *= (1 - stormShade * 0.22);
    cloudDensity = Math.min(1.4, cloudDensity + stormShade * 0.9);
  }

  if (weather === 'overcast') {
    sunIntensity *= .38;
    rimIntensity *= .45;
    fogNear *= .75;
  }

  return {
    timeOfDay,
    weather,
    weatherKind,
    weatherIntensity: baseIntensity,
    dynamicPulse: weather === 'dynamic',
    hasLightning: weatherKind !== 'clear' && (weather === 'storm' || weather === 'extreme' || weather === 'dynamic'),
    isNight,
    skyTop,
    skyHorizon,
    fogColor,
    fogNear,
    fogFar,
    hemiSky,
    hemiGround,
    hemiIntensity,
    sunColor,
    sunIntensity,
    sunPosition,
    rimIntensity,
    cloudDensity,
    exposure,
  };
}
