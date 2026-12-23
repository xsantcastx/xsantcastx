/**
 * figure-light.ts — makes fighters stand off the street. Isometric action games light their characters apart from the
 * ground (Diablo III's "baked stage lighting", GDC 2012): the ground is kept dim, and every body gets a bright edge
 * on the side away from the lens and a floor under its own darkness, so its outline reads at any hour.
 *
 * Done inside the models' own material, so it costs no light and no extra draw.
 */
import { Color, type MeshStandardMaterial } from 'three';

export type Cast = 'soldier' | 'undead' | 'boss';
interface Look { rim: { value: Color }; lift: { value: number }; gain: { value: number } }

/** Steel for the living, a sick cold green for the dead, embers for those who rule them. */
const NIGHT: Readonly<Record<Cast, number>> = { soldier: 0x9fb8e8, undead: 0x86b59a, boss: 0xff7a30 };
const DAY: Readonly<Record<Cast, number>> = { soldier: 0xffdcae, undead: 0xcfd8b4, boss: 0xffa860 };
const LOOKS: Record<Cast, Look> = {
  soldier: { rim: { value: new Color() }, lift: { value: 0 }, gain: { value: 1 } },
  undead: { rim: { value: new Color() }, lift: { value: 0 }, gain: { value: 1 } },
  boss: { rim: { value: new Color() }, lift: { value: 0 }, gain: { value: 1 } },
};
const done = new WeakSet<MeshStandardMaterial>();

/** Give a figure's material its edge light. `gain` brightens its own colours, which were painted for a studio light. */
export function edgeLit(mat: MeshStandardMaterial, cast: Cast): void {
  if (done.has(mat)) return;
  done.add(mat);
  const look = LOOKS[cast];
  mat.onBeforeCompile = s => {
    s.uniforms['rimColor'] = look.rim; s.uniforms['selfLift'] = look.lift; s.uniforms['selfGain'] = look.gain;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 rimColor; uniform float selfLift, selfGain;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= selfGain;')
      // View space: x right, y up, z to the lens. The edge is strongest up and to the left, where the moon hangs.
      .replace('#include <opaque_fragment>', `
        // The shape's own normal, not the bumps painted on it: those sparkle at this size.
        vec3 shape = normalize(vNormal);
        float edge = 1.0 - clamp(shape.z, 0.0, 1.0);
        edge = edge * edge * (1.6 - 0.6 * edge) * (0.3 + 0.7 * smoothstep(-0.2, 0.9, dot(shape, vec3(-0.6, 0.8, 0.0))));
        // Bare steel under a lamp throws single white pixels: hold it to what the eye would see. Eyes may still burn.
        outgoingLight = min(outgoingLight - totalEmissiveRadiance, vec3(1.3)) + totalEmissiveRadiance;
        outgoingLight += rimColor * edge * (0.12 + diffuseColor.rgb * 2.4) + diffuseColor.rgb * selfLift * (0.55 + 0.45 * shape.y);
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'wf-edge';
}

/** Once a frame: the edge follows the hour. `day` 0 (night) … 1. */
export function setEdgeLight(day: number): void {
  for (const cast of Object.keys(LOOKS) as Cast[]) {
    const l = LOOKS[cast];
    l.rim.value.setHex(NIGHT[cast]).lerp(tmp.setHex(DAY[cast]), day).multiplyScalar(cast === 'boss' ? 1.7 : cast === 'undead' ? 2.8 - 1.3 * day : 1.9 - 0.4 * day);
    l.lift.value = cast === 'soldier' ? 0.22 + 0.12 * day : 0.65 - 0.2 * day;
    l.gain.value = cast === 'undead' ? 1.6 : 1.25;
  }
}
const tmp = new Color();
