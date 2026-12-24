/**
 * roofs3d.ts: the tops of Ashfall's ruins: broken roofs with their rafters showing, half a floor with the walls of the
 * storey above still standing at the back, bare beams. Without them every building was a floor plan.
 *
 * All of it is one mesh and one draw call. Each building's top goes see-through (a dither, so nothing needs sorting)
 * while you are in it, when it stands between you and the camera, and when somebody you can see is inside: a roof never
 * hides anything the plan of the building would have shown you. The sim knows nothing of roofs.
 */
import { BufferAttribute, BufferGeometry, Color, DataTexture, FloatType, Group, Mesh, MeshStandardMaterial, NearestFilter, RedFormat } from 'three';
import { pitTile, Tile, type WarMap } from '../../sim/map';
import { districtAt } from './districts';
import { arena, hearths, landmarks, rails, streetLamps } from './landmarks';
import { hearts } from './hearts';
import type { Glow } from './light-map';
import { CAP, lit } from './lit';
import { GLOW, GLOWS, hash, PAINT, PAINTS, Pile } from './pile';
import { SURFACE, SURFACE_GLSL, type Surfaces, WOVEN } from './surfaces';

/** Where the walls end (tiles up): the kit's 2.74 m at half a tile a metre. */
const EAVES = 1.36;
/** The mesh is cut into squares this many tiles wide. */
const SQUARE = 12;
/** The camera's slant: a point this many tiles up hides the ground 1.72 times as far behind it. */
const SLANT = 1.72;

export interface Room { x0: number; y0: number; x1: number; y1: number; high: number }

/** Every ruined building as a rectangle of tiles, walls included. Houses have their own roofs. */
function buildings(map: WarMap): Room[] {
  const n = map.size, done = new Uint8Array(n * n), out: Room[] = [];
  const part = (i: number) => { const t = map.tiles[i]; return (t === Tile.Wall || t === Tile.Floor || t === Tile.Crate || t === Tile.Rubble) && !map.houseOf?.[i]; };
  for (let i = 0; i < n * n; i++) {
    if (done[i] || map.tiles[i] !== Tile.Wall || !part(i)) continue;
    const r: Room = { x0: n, y0: n, x1: 0, y1: 0, high: EAVES }, open = [i];
    let count = 0, floor = 0;
    done[i] = 1;
    while (open.length) {
      const k = open.pop()!, x = k % n, y = (k - x) / n;
      count++;
      if (map.tiles[k] !== Tile.Wall) floor++;
      r.x0 = Math.min(r.x0, x); r.x1 = Math.max(r.x1, x); r.y0 = Math.min(r.y0, y); r.y1 = Math.max(r.y1, y);
      for (const j of [k - 1, k + 1, k - n, k + n]) if (j >= 0 && j < n * n && !done[j] && part(j)) { done[j] = 1; open.push(j); }
    }
    const w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1;
    if (floor > 1 && Math.min(w, h) > 2 && Math.max(w, h) < 11 && count > 0.8 * w * h && !pitTile(map, Math.floor(r.x0 + w / 2), Math.floor(r.y0 + h / 2))) out.push(r);
  }
  return out;
}

/** A pitched roof along its longer side, with holes shelled in it. */
function gable(p: Pile, r: Room, layer: number, seed: number): void {
  const longX = r.x1 - r.x0 >= r.y1 - r.y0;
  const u0 = (longX ? r.x0 : r.y0) + 0.18, u1 = (longX ? r.x1 : r.y1) + 0.82, v0 = (longX ? r.y0 : r.x0) + 0.12, v1 = (longX ? r.y1 : r.x1) + 0.88;
  const mid = (v0 + v1) / 2, pitch = Math.min(0.62, 1.5 / (mid - v0)), rise = (mid - v0) * pitch, at = (u: number, v: number, lift = 0) => {
    const y = EAVES + rise - Math.abs(v - mid) * pitch + lift;
    return longX ? [u, y, v] : [v, y, u];
  };
  const S = 0.42, nu = Math.round((u1 - u0) / S), nv = 2 * Math.max(2, Math.round((mid - v0) / S)), su = (u1 - u0) / nu, sv = (v1 - v0) / nv;
  // Two shell holes, one always on the side the camera sees.
  const holes = [0, 1, 2].map(i => ({ u: hash(seed, i, 41) * nu, v: (i === 0 ? 0.55 + 0.4 * hash(seed, i, 42) : hash(seed, i, 42)) * nv, r: 1.6 + 2.6 * hash(seed, i, 43) }));
  const gone = (i: number, j: number) => i < 0 || j < 0 || i >= nu || j >= nv || holes.some(h => Math.hypot(i + 0.5 - h.u, (j + 0.5 - h.v) * 1.1) < h.r + (hash(seed * 31 + i, j, 44) - 0.5) * 1.5) || hash(seed * 17 + i, j, 45) < 0.03;
  const face = (a: number[], b: number[], c: number[], d: number[], l: number) => (longX ? p.quad(a, b, c, d, l) : p.quad(d, c, b, a, l));
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    if (gone(i, j)) continue;
    const a = u0 + i * su, b = a + su, c = v0 + j * sv, d = c + sv, sag = -0.035 * hash(seed + i, j, 46);
    face(at(a, d, sag), at(b, d, sag), at(b, c, sag), at(a, c, sag), layer);
    // Thickness where the camera sees a broken edge.
    if (gone(i, j + 1)) face(at(a, d, sag - 0.07), at(b, d, sag - 0.07), at(b, d, sag), at(a, d, sag), SURFACE.planks);
    if (gone(i + 1, j)) face(at(b, d, sag - 0.07), at(b, c, sag - 0.07), at(b, c, sag), at(b, d, sag), SURFACE.planks);
  }
  for (let u = u0 + 0.25; u < u1; u += 0.62) { p.beam(at(u, v0, -0.14), at(u, mid, -0.14), 0.07, SURFACE.planks); p.beam(at(u, mid, -0.14), at(u, v1, -0.14), 0.07, SURFACE.planks); }
  p.beam(at(u0, mid, -0.1), at(u1, mid, -0.1), 0.1, SURFACE.planks);
  r.high = EAVES + rise;
}

/** Half a floor, and the storey that stood on it: the two back walls, broken down from their corner. */
function storey(p: Pile, r: Room, wall: number, floor: number, seed: number): void {
  const x0 = r.x0 + 0.38, z0 = r.y0 + 0.38, x1 = r.x1 + 0.62, z1 = r.y1 + 0.62, S = 0.5;
  const w = x1 - x0, d = z1 - z0, reach = 0.55 + 0.35 * hash(seed, 1, 51);
  for (let i = 0; i * S < w; i++) for (let j = 0; j * S < d; j++) {
    const far = Math.max((i * S) / w, (j * S) / d) + (hash(seed * 13 + i, j, 52) - 0.5) * 0.3;
    if (far > reach) continue;
    p.box(x0 + i * S, EAVES - 0.02, z0 + j * S, Math.min(x1, x0 + (i + 1) * S), EAVES + 0.07, Math.min(z1, z0 + (j + 1) * S), SURFACE.wall_concrete, floor);
  }
  const tall = 0.95 + 0.55 * hash(seed, 2, 53);
  for (const alongX of [true, false]) {
    const len = alongX ? w : d, C = 0.25;
    for (let i = 0; i * C < len; i++) {
      const s = (i * C) / len, top = tall * (1 - Math.max(0, s - 0.35) * 1.35) + (hash(seed * 7 + i, alongX ? 1 : 2, 54) - 0.5) * 0.3;
      if (top < 0.12) continue;
      const slab = (y0: number, y1: number) => { if (y1 - y0 > 0.02) alongX ? p.box(x0 + i * C, EAVES + y0, z0 - 0.1, x0 + (i + 1) * C, EAVES + y1, z0 + 0.1, wall) : p.box(x0 - 0.1, EAVES + y0, z0 + i * C, x0 + 0.1, EAVES + y1, z0 + (i + 1) * C, wall); };
      // A window every two tiles.
      const inWindow = i % 8 === 4 || i % 8 === 5;
      if (inWindow) { slab(0, 0.34); slab(0.98, top); if (top > 1.12 && hash(seed, i >> 3, alongX ? 57 : 58) < 0.45) alongX ? p.box(x0 + i * C, EAVES + 0.34, z0 - 0.09, x0 + (i + 1) * C, EAVES + 0.98, z0 - 0.02, GLOW.warm) : p.box(x0 - 0.09, EAVES + 0.34, z0 + i * C, x0 - 0.02, EAVES + 0.98, z0 + (i + 1) * C, GLOW.warm); } else slab(0, top);
    }
  }
  for (let u = 0.4; u < d; u += 0.8) p.beam([x0, EAVES - 0.1, z0 + u], [x0 + w * (0.5 + 0.5 * hash(seed, Math.round(u * 10), 55)), EAVES - 0.1 - 0.12 * hash(seed, Math.round(u * 10), 56), z0 + u], 0.09, SURFACE.planks);
  r.high = EAVES + tall;
}

/** Only the beams are left. */
function rafters(p: Pile, r: Room, seed: number): void {
  const x0 = r.x0 + 0.4, x1 = r.x1 + 0.6;
  for (let z = r.y0 + 0.7; z < r.y1 + 0.4; z += 0.7) {
    const k = hash(seed, Math.round(z * 10), 61);
    if (k < 0.2) continue;
    // Some have come down at one end.
    if (k < 0.45) p.beam([x0, EAVES, z], [x0 + (x1 - x0) * 0.75, 0.05, z + 0.3], 0.1, SURFACE.planks);
    else p.beam([x0, EAVES, z], [x1, EAVES, z + (k - 0.7) * 0.2], 0.1, SURFACE.planks);
  }
}

export interface Roofs {
  mesh: Group;
  /** What shines up there, for the baked light. */
  glows: Glow[];
  /** `px, py` you (tiles); `others`: x, y pairs (tiles) of everyone you can see. */
  update(px: number, py: number, others: readonly number[], dt: number): void;
}

export function buildRoofs(map: WarMap, sf: Surfaces): Roofs {
  const list = buildings(map), walkIn = list.length, p = new Pile(), glows: Glow[] = [];
  list.forEach((r, i) => {
    p.room = i;
    const d = districtAt((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2), k = hash(r.x0, r.y0, 31), seed = r.x0 * 101 + r.y0;
    const wall = d.wall === 'concrete' ? SURFACE.wall_concrete : SURFACE[d.wall], floor = d.wall === 'concrete' ? SURFACE.concrete : SURFACE.planks;
    const small = Math.min(r.x1 - r.x0, r.y1 - r.y0) < 2;
    if (small || k < 0.14) rafters(p, r, seed);
    else if (k < (d.wall === 'concrete' ? 0.62 : 0.5)) storey(p, r, wall, floor, seed);
    else { if (d.id === 'base') p.paint = PAINT.army; gable(p, r, SURFACE[d.roof], seed); p.paint = PAINT.none; }
  });
  landmarks(map, list, p, glows);
  streetLamps(map, list, p, glows);
  hearths(map, list, walkIn, p, glows);
  rails(map, list, p);
  arena(map, list, p, glows);
  hearts(map, list, p, glows);
  const left = new Float32Array(Math.max(1, list.length)).fill(1);
  const fade = new DataTexture(left, left.length, 1, RedFormat, FloatType);
  fade.minFilter = fade.magFilter = NearestFilter;
  fade.needsUpdate = true;
  const mat = new MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  lit(mat, 'roof', s => {
    Object.assign(s.uniforms, { sfColor: sf.color, sfForm: sf.form, sfNoise: sf.noise, rfFade: { value: fade }, rfPaints: { value: PAINTS.map(c => new Color(c)) }, rfGlows: { value: GLOWS.map(c => new Color(c)) } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 tag; uniform sampler2D rfFade; flat varying int rfLayer, rfPaint; flat varying float rfLeft, rfWay;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nrfLayer = int(tag.x + 0.5); rfPaint = int(tag.z + 0.5); rfWay = tag.w; rfLeft = texelFetch(rfFade, ivec2(int(tag.y + 0.5), 0), 0).r;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${SURFACE_GLSL}\nflat varying int rfLayer, rfPaint; flat varying float rfLeft, rfWay; uniform vec3 rfPaints[${PAINTS.length}], rfGlows[${GLOWS.length}]; vec3 rfN; float rfRough;`)
      .replace('#include <map_fragment>', /* glsl */ `
        ${WOVEN('rfLeft')}
        int rfId = rfLayer < 100 ? rfLayer : 0;
        vec3 at = wlWorld(), face = normalize((wlCam * vec4(normalize(vNormal), 0.0)).xyz);
        // Painted by the flat of the face, so round things take whole bricks; lit by its curve.
        float way = (rfWay - 1.0) / 65534.0 * 6.2831853 - 3.1415927;
        vec3 side = rfWay > 0.5 ? vec3(cos(way), 0.0, sin(way)) : face;
        vec3 T = abs(side.y) > 0.98 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), side)), B = cross(side, T);
        vec2 p = vec2(dot(T, at), -dot(B, at));
        float k = 1.0 / SF_SPAN[rfId]; vec3 uv = vec3(p * k, float(rfId)); vec2 ux = dFdx(p) * k, uy = dFdy(p) * k;
        vec4 form = ${sf.lite ? 'vec4(0.5, 0.5, 0.6, 1.0)' : 'textureGrad(sfForm, uv, ux, uy)'}, n1 = texture2D(sfNoise, at.xz / 13.0), n2 = ${sf.lite ? 'n1.gbar' : 'texture2D(sfNoise, at.xz / 4.3)'};
        vec3 col = textureGrad(sfColor, uv, ux, uy).rgb * (0.6 + 0.75 * n1.g) * (0.75 + 0.35 * form.b);
        // Soot in patches, moss where the wet sits.
        col = mix(col, col * vec3(0.4, 0.37, 0.34), smoothstep(0.5, 0.75, n1.b * 0.6 + n2.r * 0.4));
        col = mix(col, vec3(0.05, 0.062, 0.028) * (0.6 + n2.b), smoothstep(0.52, 0.85, n2.g * 0.5 + n1.r * 0.5) * smoothstep(0.4, 0.9, face.y) * 0.45);
        col *= rfPaints[rfPaint];
        if (face.y > 0.5) col = mix(col, vec3(dot(col, vec3(0.45, 0.45, 0.1)) * 1.4), 0.5 * wlK.y); // as in skin.ts: colour goes by moonlight
        diffuseColor.rgb = col;
        rfRough = SF_ROUGH[rfId];
        vec2 slope = (form.rg * 2.0 - 1.0) * SF_RELIEF[rfId];
        rfN = normalize(face + T * slope.x + B * slope.y);`)
      .replace('#include <emissivemap_fragment>', 'if (rfLayer >= 100) { totalEmissiveRadiance = rfGlows[rfLayer - 100] * (0.22 + 1.6 * wlK.y); diffuseColor.rgb = vec3(0.02); }')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + CAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rfRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(rfN, 0.0)).xyz);');
  });
  // In squares of the map, so only the ones on screen are drawn.
  const squares = new Map<number, number[]>(), mesh = new Group();
  for (let k = 0; k < p.pos.length / 18; k++) {
    const r = list[p.tag[k * 24 + 1]], key = Math.floor((r.x0 + r.x1 + 1) / 2 / SQUARE) * 100 + Math.floor((r.y0 + r.y1 + 1) / 2 / SQUARE);
    if (!squares.has(key)) squares.set(key, []);
    squares.get(key)!.push(k);
  }
  for (const faces of squares.values()) {
    const pick = (from: number[], each: number) => { const out: number[] = []; for (const k of faces) for (let i = 0; i < each; i++) out.push(from[k * each + i]); return out; };
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pick(p.pos, 18)), 3));
    geo.setAttribute('normal', new BufferAttribute(new Float32Array(pick(p.nor, 18)), 3));
    geo.setAttribute('tag', new BufferAttribute(new Uint16Array(pick(p.tag, 24)), 4));
    const part = new Mesh(geo, mat);
    part.castShadow = part.receiveShadow = true;
    part.renderOrder = -1; // before the walls and floors under it
    mesh.add(part);
  }
  mesh.name = 'ruin-roofs';

  /** Is a point (tiles) in this room, or hidden behind its top? The camera looks from +x, +y. */
  const hides = (r: Room, x: number, y: number): boolean => {
    const back = r.high * SLANT * Math.SQRT1_2;
    // Slide the point toward the camera, as far as the top reaches, and see if it passes under the room.
    for (let k = 0; k <= 1; k += 0.2) { const q = back * k; if (x + q > r.x0 && x + q < r.x1 + 1 && y + q > r.y0 && y + q < r.y1 + 1) return true; }
    return false;
  };
  return {
    mesh, glows,
    update(px, py, others, dt): void {
      let changed = false;
      list.forEach((r, i) => {
        let want = 1;
        if (hides(r, px, py) || (i < walkIn && px > r.x0 - 1 && px < r.x1 + 2 && py > r.y0 - 1 && py < r.y1 + 2)) want = px > r.x0 && px < r.x1 + 1 && py > r.y0 && py < r.y1 + 1 ? 0 : 0.1;
        else for (let k = 0; k < others.length; k += 2) if (hides(r, others[k], others[k + 1])) { want = 0.1; break; }
        if (left[i] === want) return;
        const step = dt * 4;
        left[i] = Math.abs(want - left[i]) <= step ? want : left[i] + Math.sign(want - left[i]) * step;
        changed = true;
      });
      if (changed) fade.needsUpdate = true;
    },
  };
}
