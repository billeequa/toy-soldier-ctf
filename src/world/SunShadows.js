import * as THREE from '#three';

// Three compares sixteen unfiltered depth samples for each shadowed pixel.
// The graphics card can filter a comparison itself, so five taps of a real
// depth texture give a softer edge for a third of the work.
const chunk = THREE.ShaderChunk;
chunk.shadowmap_pars_fragment = chunk.shadowmap_pars_fragment
  .replace('uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];', `uniform highp sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		float sunTap( highp sampler2DShadow map, vec2 at, float z ) { return texture( map, vec3( at, z ) ); }
		float getShadow( highp sampler2DShadow map, vec2 mapSize, float intensity, float bias, float radius, vec4 coord ) {
			vec3 at = coord.xyz / coord.w;
			at.z += bias;
			// Past the covered area everything is lit, and the edge fades in.
			vec2 rim = abs( at.xy - .5 );
			float edge = smoothstep( .5, .46, max( rim.x, rim.y ) );
			if ( edge <= 0. || at.z > 1. ) return 1.;
			vec2 texel = radius / mapSize;
			#if defined( SHADOWMAP_TYPE_BASIC )
				float lit = sunTap( map, at.xy, at.z );
			#else
				float lit = ( sunTap( map, at.xy, at.z ) * 2. + sunTap( map, at.xy + texel * vec2( -.9, .4 ), at.z ) + sunTap( map, at.xy + texel * vec2( .4, .9 ), at.z )
					+ sunTap( map, at.xy + texel * vec2( .9, -.4 ), at.z ) + sunTap( map, at.xy + texel * vec2( -.4, -.9 ), at.z ) ) / 6.;
			#endif
			return mix( 1., lit, intensity * edge );
		}`);

/** A render target whose depth can be compared in hardware. */
function depthTarget(size) {
  const target = new THREE.WebGLRenderTarget(size, size, { generateMipmaps: false });
  const depth = target.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  target.color = target.texture;
  return target;
}

/**
 * Draw the sun's shadows into a depth texture. Three reads `map.texture` both
 * to draw the map and to light the scene, so it points at the color buffer
 * while shadows are drawn and at the depth texture afterwards.
 */
export function useDepthShadows(renderer, light) {
  const { shadowMap } = renderer, draw = shadowMap.render;
  shadowMap.render = function (lights, scene, camera) {
    const { shadow } = light;
    if (light.castShadow && shadowMap.enabled) {
      const size = shadow.mapSize.width;
      if (shadow.map && shadow.map.width !== size) { shadow.map.texture = shadow.map.color; shadow.map.dispose(); shadow.map.depthTexture.dispose(); shadow.map = null; }
      if (!shadow.map) { shadow.map = depthTarget(size); shadowMap.needsUpdate = true; }
      shadow.map.texture = shadow.map.color;
    }
    try { draw.call(this, lights, scene, camera); }
    finally { if (shadow.map) shadow.map.texture = shadow.map.depthTexture; }
  };
}
