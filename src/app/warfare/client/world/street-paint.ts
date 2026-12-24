/**
 * street-paint.ts: what people painted on Ashfall's streets, and what was spilt on them: crossings, lane lines, parking
 * bays, dock hatching, the base's helipad, hopscotch, skid marks. It says what a district was for, and it breaks up wide
 * bare paving. One flat mesh, one picture, one draw call; nothing here can be bumped into.
 */
import { BufferAttribute, BufferGeometry, CanvasTexture, Mesh, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { pitTile, Tile, tileAt, type WarMap } from '../../sim/map';
import { MAP_TILES } from '../../sim/rules';
import { districtAt, homesOf } from './districts';
import { lit } from './lit';
import { hash } from './pile';
import type { Surfaces } from './surfaces';

/** The picture is four by four of these, in this order. */
const MARKS = ['zebra', 'dash', 'helipad', 'cross', 'hatch', 'bays', 'trefoil', 'hopscotch', 'arrow', 'slow', 'skid', 'oil', 'outline', 'stop', 'haven', 'keepout'] as const;
export type Mark = (typeof MARKS)[number];
/** Tiles across (along the street) and deep. */
const SIZE: Readonly<Record<Mark, readonly [number, number]>> = {
  zebra: [1.3, 2.7], dash: [1.1, 0.16], helipad: [3, 3], cross: [2, 2], hatch: [2.6, 2.6], bays: [3, 2.8], trefoil: [2.2, 2.2], hopscotch: [2.6, 1.1],
  arrow: [1.7, 0.8], slow: [2.2, 1.1], skid: [3.4, 1.4], oil: [1.3, 1.3], outline: [1.5, 1.5], stop: [2.2, 1.1], haven: [2.6, 1.3], keepout: [2.8, 1.4],
};
/** What lies in the middle of a street, by district. */
const SAYS: Readonly<Record<string, readonly Mark[]>> = {
  haven: ['oil'], hive: ['outline', 'skid', 'oil'], docks: ['hatch', 'arrow', 'oil', 'slow'], core: ['hatch', 'arrow', 'keepout'], plant: ['trefoil', 'keepout', 'skid', 'hatch'], rail: ['oil', 'stop'], woods: ['skid', 'outline'],
  base: ['hatch', 'stop', 'keepout', 'arrow'], suburbs: ['hopscotch', 'slow', 'skid', 'oil'], mall: ['bays', 'arrow', 'bays', 'outline'], hospital: ['cross', 'slow', 'outline', 'cross'],
};
/** What stands at the crossing a district is named for, under its flag. */
const HOME: Readonly<Record<string, Mark>> = { base: 'helipad', hospital: 'cross', plant: 'trefoil', docks: 'hatch' };
/** Smooth streets were painted; cobbles and ballast never had lane lines. */
const LINED = ['asphalt', 'concrete'];

export interface Laid { mark: Mark; x: number; z: number; /** Along x, or turned to run along z. */ turned: boolean }

/** Every mark on the map: only ever on a street. */
export function planPaint(map: WarMap): Laid[] {
  const out: Laid[] = [], mid = MAP_TILES / 2;
  const lay = (mark: Mark, x: number, z: number, turned: boolean) => {
    const [w, h] = SIZE[mark], hw = (turned ? h : w) / 2 - 0.05, hh = (turned ? w : h) / 2 - 0.05;
    for (const [dx, dz] of [[0, 0], [-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) if (tileAt(map, Math.floor(x + dx), Math.floor(z + dz)) !== Tile.Road || pitTile(map, Math.floor(x + dx), Math.floor(z + dz))) return;
    out.push({ mark, x, z, turned });
  };
  for (let by = 0; by < map.size; by += 12) for (let bx = 0; bx < map.size; bx += 12) {
    const cx = bx + 1.5, cz = by + 1.5, here = districtAt(cx, cz).id;
    const named = HOME[here] && homesOf().some(h => h.id === here && Math.hypot(h.x - cx, h.y - cz) < 4);
    if (named) lay(HOME[here], cx, cz, false);
    for (const turned of [false, true]) {
      // From this crossing to the next, `s` tiles along.
      const at = (s: number): [number, number] => turned ? [cx, cz + s] : [cx + s, cz], salt = turned ? 200 : 210;
      const [mx, mz] = at(6), d = districtAt(mx, mz), says = SAYS[d.id], k = hash(bx, by, salt);
      if (LINED.includes(d.road)) {
        if (!named && hash(bx, by, salt + 1) < 0.7) lay('zebra', ...at(2.5), turned);
        for (const s of [3.7, 8.5, 9.9]) lay('dash', ...at(s), turned);
      }
      if (d.id === 'rail' && !turned) continue; // the tracks run there
      const near = Math.hypot(mx - mid, mz - mid);
      if (!map.battle && near > 10 && near < 17) lay('haven', ...at(6.2), turned);
      else if (k < 0.85) lay(says[Math.floor((k / 0.85) * says.length)], ...at(6.2), turned);
    }
  }
  return out;
}

const WHITE = '#b9b5a6', YELLOW = '#b98a24', CHALK = '#a9b6bd', RED = '#8e2a1c';

/** Each is drawn in a square of 100 by 100. */
const DRAW: Readonly<Record<Mark, (g: CanvasRenderingContext2D) => void>> = {
  zebra: g => { g.fillStyle = WHITE; for (let i = 0; i < 6; i++) g.fillRect(4, 4 + i * 16, 92, 9); },
  dash: g => { g.fillStyle = WHITE; g.fillRect(4, 20, 92, 60); },
  helipad: g => { g.strokeStyle = YELLOW; g.lineWidth = 5; ring(g, 44); g.fillStyle = WHITE; g.fillRect(30, 24, 11, 52); g.fillRect(59, 24, 11, 52); g.fillRect(40, 45, 20, 10); },
  cross: g => { g.strokeStyle = WHITE; g.lineWidth = 5; g.strokeRect(6, 6, 88, 88); g.fillStyle = RED; g.fillRect(39, 18, 22, 64); g.fillRect(18, 39, 64, 22); },
  hatch: g => { g.save(); g.beginPath(); g.rect(5, 5, 90, 90); g.clip(); g.strokeStyle = YELLOW; g.lineWidth = 7; for (let i = -100; i < 100; i += 22) line(g, i, 100, i + 100, 0); g.restore(); g.lineWidth = 5; g.strokeStyle = YELLOW; g.strokeRect(5, 5, 90, 90); },
  bays: g => { g.strokeStyle = WHITE; g.lineWidth = 3; for (let i = 0; i < 4; i++) { line(g, 5 + i * 30, 2, 5 + i * 30, 38); line(g, 5 + i * 30, 62, 5 + i * 30, 98); } },
  trefoil: g => { g.fillStyle = YELLOW; g.beginPath(); g.arc(50, 50, 46, 0, 7); g.fill(); g.fillStyle = '#0c0b09'; for (let i = 0; i < 3; i++) { const a = Math.PI / 6 + i * 2.0944; g.beginPath(); g.arc(50, 50, 38, a, a + 1.0472); g.arc(50, 50, 13, a + 1.0472, a, true); g.fill(); } g.beginPath(); g.arc(50, 50, 8, 0, 7); g.fill(); },
  hopscotch: g => { g.strokeStyle = CHALK; g.lineWidth = 2.5; const w = 13.5; [1, 1, 2, 1, 2, 1, 1].reduce((x, n) => { for (let i = 0; i < n; i++) g.strokeRect(x, 50 + (i - n / 2) * 34, w, 34); return x + w; }, 3); },
  arrow: g => { g.fillStyle = WHITE; g.fillRect(4, 38, 56, 24); g.beginPath(); g.moveTo(58, 10); g.lineTo(97, 50); g.lineTo(58, 90); g.fill(); },
  slow: g => word(g, 'SLOW', WHITE),
  skid: g => { g.strokeStyle = 'rgba(8,7,7,0.75)'; g.lineWidth = 9; for (const o of [0, 44]) { g.beginPath(); g.moveTo(2, 14 + o); g.bezierCurveTo(40, 10 + o, 60, 26 + o, 98, 44 + o); g.stroke(); } },
  oil: g => { for (let i = 0; i < 26; i++) { const a = i * 2.4, r = Math.sqrt(i) * 6; g.fillStyle = 'rgba(6,6,7,0.4)'; g.beginPath(); g.ellipse(50 + Math.cos(a) * r, 50 + Math.sin(a) * r, 15 - i * 0.35, 11 - i * 0.25, a, 0, 7); g.fill(); } },
  outline: g => { g.strokeStyle = CHALK; g.lineWidth = 3.5; g.lineJoin = g.lineCap = 'round'; g.beginPath(); g.arc(50, 17, 9, 0.9, 2.2, true); for (const [x, y] of [[40, 30], [18, 22], [12, 28], [36, 44], [37, 60], [22, 90], [32, 94], [50, 68], [70, 92], [80, 86], [62, 58], [62, 42], [88, 52], [90, 44], [60, 28]]) g.lineTo(x, y); g.closePath(); g.stroke(); },
  stop: g => word(g, 'STOP', WHITE),
  haven: g => { word(g, 'HAVEN', '#a8621c', 0.7); },
  keepout: g => word(g, 'KEEP OUT', RED, 0.8),
};
function ring(g: CanvasRenderingContext2D, r: number): void { g.beginPath(); g.arc(50, 50, r, 0, 7); g.stroke(); }
function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
/** Tall stencilled letters that fill the square. */
function word(g: CanvasRenderingContext2D, text: string, color: string, tall = 1): void {
  g.save(); g.fillStyle = color; g.font = 'bold 60px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.translate(50, 53); g.scale(92 / g.measureText(text).width, 1.75 * tall); g.fillText(text, 0, 0); g.restore();
}

function picture(cell: number): CanvasTexture {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = c.height = cell * 4;
  MARKS.forEach((m, i) => { g.save(); g.translate((i % 4) * cell, Math.floor(i / 4) * cell); g.scale(cell / 100, cell / 100); g.beginPath(); g.rect(1, 1, 98, 98); g.clip(); DRAW[m](g); g.restore(); });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildPaint(map: WarMap, sf: Surfaces): Mesh<BufferGeometry, MeshStandardMaterial> {
  const laid = planPaint(map), pos: number[] = [], nor: number[] = [], uv: number[] = [];
  for (const { mark, x, z, turned } of laid) {
    const [w, h] = SIZE[mark], i = MARKS.indexOf(mark), u0 = (i % 4) / 4, v0 = 1 - Math.floor(i / 4) / 4;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { // a along the street, b away from the camera
      const s = (a - 0.5) * w, t = (b - 0.5) * h;
      pos.push(turned ? x - t : x + s, 0.012, turned ? z - s : z - t);
      nor.push(0, 1, 0);
      uv.push(u0 + a / 4, v0 - (1 - b) / 4);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  const mat = new MeshStandardMaterial({ map: picture(sf.lite ? 128 : 256), transparent: true, depthWrite: false, roughness: 0.8, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  lit(mat, 'paint', s => {
    s.uniforms['sfNoise'] = sf.noise;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D sfNoise;')
      // Worn through by feet and wheels, in patches and in grains.
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec4 worn = texture2D(sfNoise, wlWorld().xz / 3.1);
        diffuseColor.a *= 0.82 * smoothstep(0.26, 0.6, worn.g * 0.5 + worn.a * 0.5);`);
  });
  const mesh = new Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  mesh.name = 'street-paint';
  return mesh;
}
