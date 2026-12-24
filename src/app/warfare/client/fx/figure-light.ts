/**
 * figure-light.ts — makes fighters stand off the street, and off each other. Isometric action games light their
 * characters apart from the ground (Diablo III's "baked stage lighting", GDC 2012): the ground is kept dim, and every
 * body gets a bright edge on the side away from the lens and a floor under its own darkness, so its outline reads at any
 * hour. Bodies are brightest at the head and shoulders and fall off to the boots (Dota 2's character art guide), so the
 * eye goes to who somebody is; it also lets a corpse sink back into the street while the standing stay bright.
 *
 * The dead are dressed here too, the way Left 4 Dead 2 made a crowd out of a few bodies (Vlachos, "Shading a Bigger,
 * Better Sequel", GDC 2010): one texture gives the folds, dirt and blood, an outfit gives the colour of skin, top and
 * trousers. Which part a point belongs to comes from the bones that carry it (`zones`).
 *
 * Done inside the models' own material, so it costs no light and no extra draw.
 */
import { BufferAttribute, type BufferGeometry, Color, type MeshStandardMaterial, type SkinnedMesh } from 'three';

export type Cast = 'soldier' | 'you' | 'undead' | 'runner' | 'bloater' | 'boss';
interface Look { rim: { value: Color }; lift: { value: number }; gain: { value: number } }

/**
 * What one of the dead has on: skin, top, trousers. A player's own zombie adds the colour of its eyes, how bloody it is
 * (0 clean, 1 as the common dead, 2 soaked) and the light under its skin.
 */
export interface Outfit { skin: number; top: number; legs: number; eyes?: number; gore?: number; glow?: number }

/**
 * The edge says who it is before the eye finds a face: steel for the living, warm for you, bone for the common dead, raw
 * red for those that run, sick yellow for those that burst, embers for those who rule them.
 */
const NIGHT: Readonly<Record<Cast, number>> = { soldier: 0x9fb8e8, you: 0xffc890, undead: 0xb4bcc4, runner: 0xff6a4a, bloater: 0xb8b458, boss: 0xff7a30 };
const DAY: Readonly<Record<Cast, number>> = { soldier: 0xffdcae, you: 0xffe2b8, undead: 0xdcd8c8, runner: 0xff9a78, bloater: 0xd8dc70, boss: 0xffa860 };
/** Edge strength at night and by day, the light of its own at night and by day, and how far its paint is brightened. */
const FORCE: Readonly<Record<Cast, readonly [number, number, number, number, number]>> = {
  soldier: [1.9, 1.5, 0.22, 0.34, 1.25], you: [2.5, 1.9, 0.5, 0.45, 1.45], undead: [1.9, 1.3, 0.5, 0.35, 1], runner: [2.2, 1.3, 0.5, 0.35, 1], bloater: [1.3, 0.9, 0.4, 0.3, 1], boss: [1.7, 1.7, 0.7, 0.45, 1.25],
};
const CASTS = Object.keys(NIGHT) as Cast[];
const LOOKS = Object.fromEntries(CASTS.map(c => [c, { rim: { value: new Color() }, lift: { value: 0 }, gain: { value: 1 } }])) as Record<Cast, Look>;
/** Seconds, for whatever pulses. */
const BEAT = { value: 0 };
const done = new WeakSet<MeshStandardMaterial>();

/** Which part of the body each bone carries. */
const SKIN = /^(neck|head|forearm|hand)/, TOP = /^(spine|chest|shoulder|upper_arm|gun|weapon)/, LEGS = /^(hips|thigh|shin)/;

/** Mark every point of a body with what it is: skin, top or trousers (boots are none of them). Once per geometry. */
export function zones(mesh: SkinnedMesh): void {
  const g: BufferGeometry = mesh.geometry;
  if (g.getAttribute('zone')) return;
  const of = mesh.skeleton.bones.map(b => (SKIN.test(b.name) ? 0 : TOP.test(b.name) ? 1 : LEGS.test(b.name) ? 2 : 3));
  const at = g.getAttribute('skinIndex'), w = g.getAttribute('skinWeight'), out = new Uint8Array(at.count * 4);
  for (let i = 0; i < at.count; i++) {
    const sum = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) sum[of[at.getComponent(i, k)] ?? 3] += w.getComponent(i, k);
    for (let k = 0; k < 4; k++) out[i * 4 + k] = Math.round(Math.min(1, sum[k]) * 255);
  }
  g.setAttribute('zone', new BufferAttribute(out, 4, true));
}

/**
 * Give a figure's material its edge light. `outfit` dresses one of the dead (its mesh needs `zones`); `struck` is the
 * copy worn for the instant a bullet lands: the whole body flares.
 */
export function edgeLit(mat: MeshStandardMaterial, cast: Cast, outfit?: Outfit, struck = false): void {
  if (done.has(mat)) return;
  done.add(mat);
  const look = LOOKS[cast], hit = { value: struck ? 1 : 0 };
  const own = !!outfit && (outfit.eyes !== undefined || outfit.glow !== undefined);
  const dress = outfit && { zoneSkin: { value: new Color(outfit.skin) }, zoneTop: { value: new Color(outfit.top) }, zoneLegs: { value: new Color(outfit.legs) }, filth: { value: outfit.skin === outfit.top || cast === 'bloater' ? 0.35 : 1 }, goreAt: { value: [1.6, 0.72, 0.2][outfit.gore ?? 1] }, eyeColor: { value: new Color(outfit.eyes ?? 0xffffff) }, glowColor: { value: new Color(outfit.glow ?? 0) }, beat: BEAT };
  mat.onBeforeCompile = s => {
    s.uniforms['rimColor'] = look.rim; s.uniforms['selfLift'] = look.lift; s.uniforms['selfGain'] = look.gain; s.uniforms['struck'] = hit;
    if (dress) Object.assign(s.uniforms, dress);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying float vTall;${dress ? '\nattribute vec4 zone; varying vec4 vZone; varying vec3 vRest;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvTall = (modelMatrix * vec4(transformed, 1.0)).y;${dress ? '\nvZone = zone; vRest = position;' : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 rimColor; uniform float selfLift, selfGain, struck; varying float vTall;${dress ? '\nuniform vec3 zoneSkin, zoneTop, zoneLegs; uniform float filth, goreAt, beat; uniform vec3 eyeColor, glowColor; float veins; varying vec4 vZone; varying vec3 vRest;' : ''}`)
      .replace('#include <map_fragment>', `#include <map_fragment>${dress ? `
        {
          vec3 was = diffuseColor.rgb;
          float light = dot(was, vec3(0.3, 0.55, 0.15));
          // Blood is far redder than any cloth: it stays.
          float blood = smoothstep(6.0, 12.0, was.r / (max(was.g, was.b) + 0.002)) * smoothstep(0.02, 0.07, was.r);
          // Torn edges: the cloth gives way where its own dirt is darkest.
          vec4 z = vZone + (light * 6.0 - 0.2) * 0.35 * vec4(1.0, -1.0, 0.0, 0.0);
          vec3 cloth = z.x > max(z.y, z.z) && z.x > z.w ? zoneSkin : z.y > max(z.z, z.w) ? zoneTop : z.z > z.w ? zoneLegs : vec3(0.02, 0.018, 0.016);
          // How they died: gore and filth in patches, elsewhere on every outfit.
          vec3 q = vRest * 17.0 + zoneTop * 40.0;
          float patchy = sin(q.x + 1.7 * sin(q.z * 1.3)) * sin(q.y * 1.1 + 1.9 * sin(q.x * 0.8)) + 0.45 * sin(q.z * 3.1 + q.x * 2.3) * sin(q.y * 3.7);
          blood = max(blood, smoothstep(goreAt, goreAt + 0.33, patchy - 0.14 * (1.0 - filth) + (light - 0.04) * 6.0) * step(z.w, 0.5));
          cloth *= 1.0 - 0.55 * filth * smoothstep(0.1, -0.7, patchy);
          cloth = mix(vec3(dot(cloth, vec3(0.3, 0.55, 0.15))), cloth, 0.8);
          ${own ? 'veins = pow(1.0 - min(1.0, abs(patchy) * 4.4), 3.6) * step(z.w, 0.5) * smoothstep(-0.5, 0.7, sin(vRest.x * 9.0 + 2.0 * sin(vRest.y * 6.0)) + 0.4 * sin(vRest.z * 13.0 + 1.0)) * smoothstep(0.25, 0.85, vRest.y);' : ''}
          float fold = clamp(pow(light / 0.045, 0.85), 0.2, 1.8);
          diffuseColor.rgb = mix(cloth * fold * 0.36, vec3(0.055, 0.004, 0.003), blood * 0.9);
        }` : ''}\ndiffuseColor.rgb *= selfGain * mix(0.55, 1.25, smoothstep(0.05, 1.35, vTall));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>${own ? `
        totalEmissiveRadiance = eyeColor * max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b)) * 1.3
          + glowColor * veins * (1.8 + 0.8 * sin(beat * 2.6 - vTall * 3.0));` : ''}`)
      // View space: x right, y up, z to the lens. The edge is strongest up and to the left, where the moon hangs.
      .replace('#include <opaque_fragment>', `
        // The shape's own normal, not the bumps painted on it: those sparkle at this size.
        vec3 shape = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
        float edge = 1.0 - clamp(shape.z, 0.0, 1.0);
        edge = edge * edge * (1.6 - 0.6 * edge) * (0.3 + 0.7 * smoothstep(-0.2, 0.9, dot(shape, vec3(-0.6, 0.8, 0.0))));
        edge *= mix(0.35, 1.0, smoothstep(0.1, 0.9, vTall));
        // Bare steel under a lamp throws single white pixels: hold it to what the eye would see. Eyes may still burn.
        outgoingLight = min(outgoingLight - totalEmissiveRadiance, vec3(1.3)) + totalEmissiveRadiance;
        outgoingLight += rimColor * edge * (0.12 + diffuseColor.rgb * 2.4) + diffuseColor.rgb * selfLift * (0.55 + 0.45 * shape.y);
        outgoingLight += struck * vec3(1.0, 0.36, 0.2) * (0.08 + 0.55 * (1.0 - shape.z));
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => (own ? 'wf-edge-own' : dress ? 'wf-edge-dressed' : 'wf-edge');
}

/** Once a frame: the edge follows the hour. `day` 0 (night) … 1. */
export function setEdgeLight(day: number): void {
  BEAT.value = (performance.now() / 1000) % 1000;
  for (const cast of CASTS) {
    const l = LOOKS[cast], [n, d, liftN, liftD, gain] = FORCE[cast];
    l.rim.value.setHex(NIGHT[cast]).lerp(tmp.setHex(DAY[cast]), day).multiplyScalar(n + (d - n) * day);
    l.lift.value = liftN + (liftD - liftN) * day;
    l.gain.value = gain;
  }
}
const tmp = new Color();
