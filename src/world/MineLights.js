import * as THREE from '#three';

// Seventy-odd ceiling floodlights, lit in one step. Real lights would cost every
// pixel seventy evaluations; the fixtures hang on a regular grid, so each pixel
// can work out which two are near enough to reach it.
export const MINE_LAMPS = {
  height: 18.5,
  // Rows of fixtures: where they hang, how far apart, where they stop and how
  // far each one reaches. `upTo` is the |x| where the next row takes over.
  rows: [
    { x: [0, 0], gap: 37.5, end: 262.5, reach: 36, upTo: 42.19 },
    { x: [-84.375, 84.375], gap: 37.5, end: 262.5, reach: 36, upTo: 115 },
    { x: [-146, 146], gap: 75, end: 225, reach: 38, upTo: 182 },
    { x: [-221.25, 206.25], gap: 52.5, end: 105, reach: 46, upTo: Infinity },
  ],
};

/** World positions of every fixture. */
export function mineLamps() {
  return MINE_LAMPS.rows.flatMap(({ x, gap, end }) => [...new Set(x)].flatMap(at =>
    Array.from({ length: Math.round(end * 2 / gap) + 1 }, (_, i) => [at, -end + i * gap])));
}

// Every lit material in the scene gets the lamps. The code compiles in only
// when a second hemisphere light exists, and only the mine turns that one on.
const f = n => Number(n).toFixed(3);
const PICK = MINE_LAMPS.rows.map(({ x, gap, end, reach, upTo }) =>
  `${upTo < 1e4 ? `if ( away < ${f(upTo)} ) ` : ''}lampRow = vec4( lampSpot.x < 0. ? ${f(x[0])} : ${f(x[1])}, ${f(gap)}, ${f(end)}, ${f(reach)} );`).join(' else ');
/** How brightly the lamps light the air at a point, for the volumetric pass. */
export const LAMP_AIR = `
  float lampAir(vec3 lampSpot) {
    float away = abs(lampSpot.x), sum = 0.;
    vec4 lampRow;
    ${PICK}
    float lampIndex = floor(lampSpot.z / lampRow.y);
    for (int i = 0; i < 2; i++) {
      float lampZ = (lampIndex + float(i)) * lampRow.y;
      if (abs(lampZ) > lampRow.z + 1.) continue;
      vec3 toLamp = vec3(lampRow.x, ${f(MINE_LAMPS.height)}, lampZ) - lampSpot;
      float d = length(toLamp);
      // Floodlights point down, so their light leaves in a cone.
      sum += smoothstep(.45, .95, toLamp.y / d) * 60. / (d * d + 14.);
    }
    return sum;
  }`;

const LAMP_LIGHT = `
#if ( NUM_HEMI_LIGHTS > 1 ) && defined( RE_Direct )
  {
    // Undo the view rotation: its transpose is its inverse.
    vec3 lampSpot = cameraPosition + geometryPosition * mat3( viewMatrix );
    vec3 lampNormal = geometryNormal * mat3( viewMatrix );
    float away = abs( lampSpot.x );
    vec4 lampRow;
    ${PICK}
    float lampIndex = floor( lampSpot.z / lampRow.y );
    float lampShade = 1.;
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
      if ( receiveShadow ) lampShade = mix( .38, 1., getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, 1.,
        directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] ) );
    #endif
    for ( int i = 0; i < 2; i ++ ) {
      float lampZ = ( lampIndex + float( i ) ) * lampRow.y;
      if ( abs( lampZ ) > lampRow.z + 1. ) continue;
      vec3 toLamp = vec3( lampRow.x, ${f(MINE_LAMPS.height)}, lampZ ) - lampSpot;
      float window = max( 0., 1. - dot( toLamp.xz, toLamp.xz ) / ( lampRow.w * lampRow.w ) );
      if ( window <= 0. ) continue;
      float lampDistance = length( toLamp );
      float strength = window * window * 400. / ( lampDistance * lampDistance + 60. );
      directLight.direction = normalize( ( viewMatrix * vec4( toLamp, 0. ) ).xyz );
      directLight.color = hemisphereLights[ 1 ].skyColor * strength * lampShade;
      directLight.visible = true;
      RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
      // Pale salt throws light back at the walls and the roof.
      lampGlow += min( strength, 1.1 ) * ( .75 - .25 * lampNormal.y );
    }
  }
#endif
`;
const chunk = THREE.ShaderChunk;
chunk.lights_fragment_begin = 'float lampGlow = 0.;\n' + chunk.lights_fragment_begin
  .replace('#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )', LAMP_LIGHT + '#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )')
  .replace('vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', `vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
	#if NUM_HEMI_LIGHTS > 1
		irradiance += hemisphereLights[ 1 ].skyColor * lampGlow * .13;
	#endif`)
  // The second hemisphere light carries the lamp colour; it is not a light itself.
  .replace('irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );', `#if UNROLLED_LOOP_INDEX < 1
				irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );
			#endif`);

/** The switch: add this light to the scene underground, remove it above ground. */
export function mineLampLight() {
  const light = new THREE.HemisphereLight(0xf4f6ff, 0x000000, 2.7);
  light.name = 'mine lamps';
  return light;
}
