// Human skin material for the Dhegdheer characters.
// Swaps the glTF body material for a MeshPhysicalMaterial with:
//  - sheen (soft peach fuzz at grazing angles)
//  - wrap lighting with a red tint at the light/shadow edge (cheap subsurface scattering)
// The body textures (albedo / roughness / normal) come from tools/make_skins.py.
import * as THREE from 'three';

const SSS_LINE = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
const SSS_CODE = `
	float skinWrap = saturate( ( dot( geometryNormal, directLight.direction ) + SKIN_WRAP ) / ( 1.0 + SKIN_WRAP ) );
	vec3 skinScatter = max( skinWrap - dotNL, 0.0 ) * SKIN_TINT * directLight.color;
	reflectedLight.directDiffuse += ( irradiance + skinScatter ) * BRDF_Lambert( material.diffuseColor );`;

function patchSSS(shader, wrap, tint) {
  const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
  if (!chunk.includes(SSS_LINE)) return; // three.js changed: fall back to plain physical skin
  const t = new THREE.Color(tint);
  const defs = `#define SKIN_WRAP ${wrap.toFixed(3)}\n#define SKIN_TINT vec3(${t.r.toFixed(3)}, ${t.g.toFixed(3)}, ${t.b.toFixed(3)})\n`;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <lights_physical_pars_fragment>', defs + chunk.replace(SSS_LINE, SSS_CODE));
}

/**
 * @param {THREE.Material} src  the glTF body material (MeshStandardMaterial)
 * @param {object} o  { sheen, sheenColor, wrap, tint, normalScale }
 */
export function skinMaterial(src, o = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    name: src.name,
    map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap, metalnessMap: null,
    color: src.color.clone(), roughness: 1, metalness: 0, side: src.side,
    sheen: o.sheen ?? 0.35, sheenRoughness: 0.55, sheenColor: new THREE.Color(o.sheenColor ?? '#b86048'),
    specularIntensity: 0.6,
  });
  if (src.normalMap) m.normalScale.copy(src.normalScale).multiplyScalar(o.normalScale ?? 1);
  const wrap = o.wrap ?? 0.45, tint = o.tint ?? '#e0482a';
  m.onBeforeCompile = sh => patchSSS(sh, wrap, tint);
  m.customProgramCacheKey = () => `skin-${wrap}-${tint}`;
  return m;
}

/** Replace the body material of a character set up by game.js (ch.body = biggest SkinnedMesh). */
export function humanize(ch, o) {
  if (!ch?.body) return;
  ch.body.material = skinMaterial(ch.body.material, o);
}

// Per-character tuning used by game.js and viewer.html
export const SKIN = {
  boy: { sheen: 0.3, sheenColor: '#b8664c', wrap: 0.45, tint: '#e04a2c', normalScale: 0.8 },
  mom: { sheen: 0.35, sheenColor: '#b45e46', wrap: 0.45, tint: '#dc4428', normalScale: 0.8 },
  hag: { sheen: 0.18, sheenColor: '#8a6a5c', wrap: 0.35, tint: '#b84030', normalScale: 1.0 },
};
