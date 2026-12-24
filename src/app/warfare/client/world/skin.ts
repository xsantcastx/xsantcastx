/**
 * skin.ts: puts the scanned brick, plaster and concrete (surfaces.ts) on the Forge's wall pieces.
 *
 * The kit's own pictures are small and flat (their normal maps are blank), and every copy of a piece is the same. Here a
 * wall is painted by where it stands: courses run on from one piece to the next, soot and damp climb from its foot, moss
 * and dust lie along its top. What the kit painted grey (sills, lintels, copings) stays stone.
 */
import type { MeshStandardMaterial } from 'three';
import { CAP, lit } from './lit';
import { SURFACE, SURFACE_GLSL, WOVEN, type Surface, type Surfaces } from './surfaces';

/** `trim`: this piece has stone sills and copings to keep apart from its wall. */
export function skinWall(mat: MeshStandardMaterial, sf: Surfaces, wall: Surface, trim: boolean, roof: Surface = wall): void {
  const layer = { value: SURFACE[wall] }, tiles = { value: SURFACE[roof] };
  mat.normalMap = null;
  mat.metalness = 0;
  mat.metalnessMap = null;
  lit(mat, trim ? 'wall-trim' : 'wall', s => {
    Object.assign(s.uniforms, { sfColor: sf.color, sfForm: sf.form, sfNoise: sf.noise, wsLayer: layer, wsRoof: tiles });
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${SURFACE_GLSL}\nuniform int wsLayer, wsRoof; float wsRough; vec3 wsN;`)
      // The surface normal is wanted before three.js works it out.
      .replace('#include <map_fragment>', /* glsl */ `
        ${WOVEN('opacity')}
        vec4 baked = texture2D(map, vMapUv);
        vec3 wsAt = wlWorld(), face = normalize((wlCam * vec4(normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0), 0.0)).xyz), aface = abs(face);
        // Each face is painted from the side it looks to.
        vec3 T = aface.y > 0.97 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), face)), B = cross(face, T);
        vec2 p = vec2(dot(T, wsAt), -dot(B, wsAt));
        float peak = max(baked.r, max(baked.g, baked.b)), chroma = (peak - min(baked.r, min(baked.g, baked.b))) / max(peak, 0.001);
        float isWall = ${trim ? 'smoothstep(0.3, 0.45, chroma) * (1.0 - step(0.6, aface.y))' : '1.0 - step(0.6, aface.y)'};
        int id = face.y > 0.2 && face.y < 0.97 && wsAt.y > 1.2 ? wsRoof : isWall > 0.5 ? wsLayer : ${SURFACE.wall_concrete};
        float k = 1.0 / SF_SPAN[id];
        vec3 uv = vec3(p * k, float(id)); vec2 ux = dFdx(p) * k, uy = dFdy(p) * k;
        vec3 col = textureGrad(sfColor, uv, ux, uy).rgb;
        vec4 form = ${sf.lite ? 'vec4(0.5, 0.5, 0.6, 1.0)' : 'textureGrad(sfForm, uv, ux, uy)'};
        vec4 n1 = texture2D(sfNoise, (wsAt.xz + wsAt.y) / 11.0), n2 = ${sf.lite ? 'n1.gbar' : 'texture2D(sfNoise, p / 3.7)'};
        // By moonlight colour goes and shape stays: blue light on orange tiles is black, which is not what an eye sees.
        if (id == wsRoof && face.y > 0.2) col = mix(col, vec3(dot(col, vec3(0.45, 0.45, 0.1)) * 1.5), 0.65 * wlK.y);
        // The kit's own shade in the corners and under the sills is kept.
        col *= mix(1.0, clamp(peak * 2.6, 0.45, 1.35), 0.7) * (0.68 + 0.64 * n1.g);
        // Damp and soot from the ground up, black runs from the top down, moss and dust along it.
        float foot = 1.0 - smoothstep(0.0, 0.75, wsAt.y + (n2.g - 0.5) * 0.7);
        col = mix(col, col * vec3(0.34, 0.33, 0.3), foot * 0.85);
        ${sf.lite ? '' : 'col *= 1.0 - 0.45 * smoothstep(0.52, 0.8, texture2D(sfNoise, vec2((p.x + 3.0) / 1.9, p.y / 14.0)).b) * smoothstep(0.3, 1.3, wsAt.y);'}
        float up = smoothstep(0.5, 0.9, face.y);
        col = mix(col, vec3(0.055, 0.066, 0.032) * (0.6 + n2.b), up * smoothstep(0.45, 0.8, n1.b * 0.6 + n2.r * 0.4) * 0.6);
        diffuseColor.rgb = col;
        wsRough = mix(SF_ROUGH[id], 0.55, foot * 0.4);
        vec2 slope = (form.rg * 2.0 - 1.0) * SF_RELIEF[id];
        wsN = normalize(face + T * slope.x + B * slope.y);`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + CAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = wsRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(wsN, 0.0)).xyz);');
  });
}
