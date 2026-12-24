/**
 * lean-shading.ts: the same light for less work a pixel. Nearly all the time a phone spends on a frame goes into the
 * lit pixels, and three.js works out every light in full for every one of them, even a light that is off, out of reach
 * or behind the surface.
 *
 * Everywhere: a light that adds nothing here is left out, and the soft shadow turns its ring of samples once instead of
 * working out each sample's own sine and cosine. The picture is the same. With `lite` (phones, and computers without a
 * graphics card) shadows take three samples instead of five. Do not drop the small lights' glint to save more: it saves
 * next to nothing, and the fires go out in every puddle.
 *
 * three.js keeps its shader source in `ShaderChunk`; this rewrites parts of it before the first material is built.
 */
import { ShaderChunk } from 'three';

type Chunk = 'lights_physical_pars_fragment' | 'lights_fragment_begin' | 'shadowmap_pars_fragment';

/** The chunks as three.js ships them: a second visit to the game starts from these again. */
const original: Partial<Record<Chunk, string>> = {};

/** Offsets of a sunflower ring of `n` samples, as three.js spreads them. */
function ring(n: number): string[] {
  return Array.from({ length: n }, (_, i) => {
    const r = Math.sqrt((i + 0.5) / n), a = i * 2.399963229728653;
    return `vec2(${(Math.cos(a) * r).toFixed(6)}, ${(Math.sin(a) * r).toFixed(6)})`;
  });
}

const FACING = 'directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0';

/** Every edit: which chunk, what it finds there, what it puts instead. A three.js update that moves one fails the spec. */
export function leanEdits(lite: boolean): readonly (readonly [Chunk, RegExp, string])[] {
  const taps = ring(lite ? 3 : 5);
  return [
    ['lights_physical_pars_fragment', /(vec3 irradiance = dotNL \* directLight\.color;)/, '$1\n\tif ( irradiance == vec3( 0.0 ) ) return;'],
    ['lights_fragment_begin', /directLight\.visible && receiveShadow \) \? getShadow\( directional/, `${FACING} ) ? getShadow( directional`],
    ['lights_fragment_begin', /directLight\.visible && receiveShadow \) \? getShadow\( spot/, `${FACING} ) ? getShadow( spot`],
    ['shadowmap_pars_fragment', /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5, phi \)[\s\S]*?\) \* 0\.2;/,
      `float turnS = sin( phi ), turnC = cos( phi );
				mat2 turn = mat2( turnC, turnS, - turnS, turnC );
				shadow = ( ${taps.map(t => `texture( shadowMap, vec3( shadowCoord.xy + turn * ${t} * radius, shadowCoord.z ) )`).join(' + ')} ) * ${(1 / taps.length).toFixed(6)};`],
  ];
}

/** Call before any material is drawn. */
export function leanShading(lite: boolean): void {
  for (const [chunk] of leanEdits(lite)) original[chunk] ??= ShaderChunk[chunk];
  for (const chunk of Object.keys(original) as Chunk[]) ShaderChunk[chunk] = original[chunk]!;
  for (const [chunk, from, to] of leanEdits(lite)) ShaderChunk[chunk] = ShaderChunk[chunk].replace(from, to);
}
