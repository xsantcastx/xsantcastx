/**
 * buildings3d.ts — what stands in a base, built in code on the workbench (tools.ts): six buildings for each side.
 *
 * A piece that moves carries a name (`head`, `spin`, `drill`, `roll`, `float`, `flag`, `lamp`, `beat`) and
 * `animate` below moves it; everything else is melted into one mesh per material by `building`, once per kind, and
 * every copy shares that geometry. Any other place can use them: `building('turret')` is a Group standing on y = 0.
 */
import {
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  type Material,
  type Mesh,
  MeshStandardMaterial,
  type Object3D,
  OctahedronGeometry,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import type { BuildingKind } from '../sim/kit';
import {
  n3, bar, box, cyl, F, glow, horn, lump, M, neck, ngon, plate, put, reseed, rr, scaleUV, slab, tube, uTime, V } from './tools';
import { melt, prop } from './parts';
import { drone } from './machines3d';

const MOVING = new Set(['head', 'spin', 'drill', 'roll', 'float', 'flag', 'lamp', 'beat']);

export const BUILD: Readonly<Record<BuildingKind, (g: Group) => void>> = {
  command(g) {
    box(g, M.conc, 5, 2.1, 4.2);
    box(g, M.dark, 5.3, 0.35, 4.5, 0, 2.1);
    box(g, M.conc, 2.6, 1.7, 2.6, -0.9, 2.4, -0.5);
    box(g, M.dark, 2.9, 0.22, 2.9, -0.9, 4.1, -0.5);
    box(g, M.warm, 1.7, 0.42, 0.06, -0.9, 3.2, 0.82);
    box(g, M.warm, 0.06, 0.42, 1.6, 0.42, 3.2, -0.5);
    box(g, M.black, 1.3, 1.6, 0.1, 0.9, 0.05, 2.1);
    box(g, M.warm, 0.95, 0.07, 0.08, 0.9, 1.75, 2.15);
    for (const x of [-1.9, -0.6]) box(g, M.warm, 0.7, 0.32, 0.06, x, 1.25, 2.12);
    for (const z of [-1.1, 0.4]) box(g, M.warm, 0.06, 0.32, 0.8, 2.52, 1.25, z);
    cyl(g, M.steel, 0.06, 0.09, 4.2, -1.7, 4.3, -1.3, 6);
    for (let i = 0; i < 4; i++) box(g, M.steel, 1.1 - i * 0.22, 0.05, 0.05, -1.7, 5.4 + i * 0.75, -1.3, 0.7);
    put(g, new SphereGeometry(0.12, 8, 6), M.red, -1.7, 8.6, -1.3).name = 'lamp';
    glow(g, 0xff4a2a, 1.8, -1.7, 8.6, -1.3);
    const d = new Group();
    put(d, new SphereGeometry(0.8, 18, 8, 0, 6.3, 0, 1.1), M.steel, 0, 0, 0, Math.PI * 0.72);
    cyl(d, M.steel, 0.05, 0.05, 0.7, 0, 0, 0.25, 6, 1.0);
    d.position.set(1.5, 3.3, -1);
    cyl(g, M.steel, 0.12, 0.2, 0.9, 1.5, 2.45, -1);
    g.add(d);
    d.name = 'spin';
    box(g, M.green, 1.1, 0.7, 0.8, 1.6, 2.45, 1);
    cyl(g, M.steel, 0.2, 0.2, 0.7, 0.6, 2.45, 1.2);
    prop(g, 'sandbags', -1.6, 0, 2.7);
    prop(g, 'sandbags', 2.9, 0, 1.2, Math.PI / 2);
    prop(g, 'crate_wood', 2.8, 0, -1.4, 0.3);
    glow(g, 0xffa850, 4.6, 0.3, 1.8, 2.5, 0.35);
    const f = put(g, new PlaneGeometry(1.5, 0.85, 8, 1), new MeshStandardMaterial({ color: 0xa84a1c, side: DoubleSide, roughness: 0.9 }), 2.95, 5.2, 1.9);
    cyl(g, M.steel, 0.04, 0.05, 5.6, 2.2, 0, 1.9, 6);
    f.name = 'flag';
  },
  crane(g) {
    box(g, M.dark, 3.4, 0.3, 3.4);
    cyl(g, M.black, 1.05, 1.05, 0.12, 0, 0.27, 0, 20);
    for (const [x, z] of [
      [-1.3, -1.3],
      [1.3, -1.3],
      [1.3, 1.3],
      [-1.3, 1.3],
    ])
      bar(g, M.yellow, V(x, 0.3, z), V(x * 0.22, 4.6, z * 0.22), 0.09);
    for (const y of [1.5, 2.8]) {
      const k = 1.3 - ((y - 0.3) / 4.3) * 1.01;
      for (let i = 0; i < 4; i++) {
        const a = [
            [-k, -k],
            [k, -k],
            [k, k],
            [-k, k],
          ],
          p = a[i],
          q = a[(i + 1) % 4];
        bar(g, M.yellow, V(p[0], y, p[1]), V(q[0], y, q[1]), 0.05);
      }
    }
    box(g, M.steel, 0.8, 0.4, 0.8, 0, 4.5);
    const dr = new Group();
    cyl(dr, M.steel, 0.14, 0.14, 4, 0, 0, 0, 8);
    put(dr, new ConeGeometry(0.42, 0.9, 8), M.steel, 0, 0, 0, Math.PI);
    g.add(dr);
    dr.name = 'drill';
    box(g, M.rust, 1.1, 0.8, 0.9, -1, 0.3, 1.15);
    prop(g, 'rubble_heap', 1.5, 0.1, 1.5, 1, 0.8);
    box(g, M.warm, 0.3, 0.12, 0.05, -1, 0.75, 1.62);
  },
  generator(g) {
    box(g, M.dark, 3.6, 0.25, 3);
    box(g, M.green, 2.3, 1.3, 1.3, -0.3, 0.25, -0.5);
    for (let i = 0; i < 6; i++) box(g, M.black, 0.09, 0.8, 0.05, -1.1 + i * 0.3, 0.45, 0.17);
    box(g, M.warm, 0.3, 0.16, 0.05, 0.6, 1.1, 0.17);
    glow(g, 0xffb050, 1.6, 0.6, 1.15, 0.3, 0.7);
    for (const x of [-0.9, 0.3]) cyl(g, M.rust, 0.13, 0.13, 1.5, x, 1.5, -0.7, 10);
    for (const z of [-0.5, 0.5]) {
      cyl(g, M.rust, 0.48, 0.48, 1.4, 1.3, 0.2, z, 16);
    }
    cyl(g, M.wood, 0.08, 0.1, 4.2, -1.4, 0.2, 1.1, 7);
    box(g, M.wood, 1.4, 0.1, 0.1, -1.4, 3.9, 1.1, 0.7);
    prop(g, 'barrel_rust', 0.4, 0.2, 1.1);
  },
  turret(g) {
    prop(g, 'sandbags_curved', 0, 0, 0.35, 0);
    prop(g, 'sandbags_curved', 0, 0, -0.35, Math.PI);
    cyl(g, M.steel, 0.28, 0.45, 1.15, 0, 0, 0, 10);
    const t = new Group();
    t.position.y = 1.15;
    box(t, M.green, 0.75, 0.55, 0.95, 0, 0, -0.08);
    box(t, M.steel, 0.95, 0.75, 0.08, 0, 0.02, 0.45, 0, 0.02);
    for (const x of [-0.17, 0.17]) {
      cyl(t, M.black, 0.06, 0.06, 1.35, x, 0.3, 1.05, 8, Math.PI / 2);
      cyl(t, M.steel, 0.09, 0.09, 0.3, x, 0.3, 1.6, 8, Math.PI / 2);
    }
    box(t, M.rust, 0.3, 0.35, 0.5, 0.55, 0.05, -0.1);
    g.add(t);
    t.name = 'head';
  },
  barracks(g) {
    const arc = new CylinderGeometry(1.55, 1.55, 3.6, 22, 1, true, 0, Math.PI);
    scaleUV(arc, 3);
    arc.rotateZ(Math.PI / 2);
    arc.rotateY(Math.PI / 2);
    const m = put(g, arc, M.green, 0, 0.1, -0.1, 0);
    (m.material as Material).side = DoubleSide;
    for (const z of [-1.88, 1.68]) {
      const c = new CircleGeometry(1.52, 22, 0, Math.PI);
      scaleUV(c, 1);
      put(g, c, M.wood, 0, 0.1, z, 0, z < 0 ? Math.PI : 0);
    }
    box(g, M.black, 0.9, 1.15, 0.06, 0, 0.05, 1.72);
    box(g, M.warm, 0.6, 0.12, 0.06, 0, 1.25, 1.74);
    glow(g, 0xffa850, 2.2, 0, 1.2, 1.9, 0.5);
    prop(g, 'crate_wood', 1.5, 0, 1.9, 0.2, 0.8);
    prop(g, 'ammo_box', -1.2, 0, 2, 0.5);
    prop(g, 'barrel_fire', -1.8, 0, 1.6);
    glow(g, 0xff8030, 2.4, -1.8, 1.1, 1.6, 0.7);
  },
  workshop(g) {
    box(g, M.tin, 3.5, 1.9, 2.8, 0, 0, -0.3);
    for (const s of [-1, 1]) {
      const r = box(g, M.tin, 3.8, 0.1, 1.7, 0, 2.15, -0.3 + s * 0.72);
      r.rotation.x = s * 0.42;
    }
    box(g, M.black, 1.7, 1.35, 0.06, -0.5, 0.05, 1.12);
    box(g, M.warm, 1.5, 0.9, 0.04, -0.5, 0.1, 1.14);
    glow(g, 0xffb060, 3.2, -0.5, 0.8, 1.4, 0.55);
    cyl(g, M.rust, 0.16, 0.18, 1.6, 1.2, 2, -0.8, 10);
    box(g, M.steel, 1.2, 0.08, 0.6, 1.1, 0.75, 1.55);
    prop(g, 'tyre_stack', -1.7, 0, 1.6, 0, 0.9);
    const w = new Group();
    put(w, new TorusGeometry(0.42, 0.12, 6, 12), M.yellow);
    for (let i = 0; i < 4; i++) box(w, M.yellow, 0.16, 1.15, 0.14, 0, -0.57, 0).rotation.z = 0;
    w.position.set(1.15, 1.35, 1.18);
    w.scale.setScalar(0.7);
    g.add(w);
  },
  mother(g) {
    const body = lump(g, F.meat, 1.75, 0, 1.55, 0, 1.05, 0.22);
    body.name = 'beat';
    for (let i = 0; i < 9; i++) {
      const a = i * 0.698 + rr(-0.1, 0.1);
      lump(g, i % 3 ? F.dark : F.pale, rr(0.6, 0.95), Math.cos(a) * 1.9, 0.35, Math.sin(a) * 1.9, 0.7, 0.2, 4);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + 0.2,
        c = Math.cos(a),
        s = Math.sin(a),
        k = i % 2 ? 1 : 1.18;
      tube(g, M.bone, [V(c * 2.2, 0, s * 2.2), V(c * 2.65 * k, 1.7, s * 2.65 * k), V(c * 2 * k, 3.6, s * 2 * k), V(c * 0.55, 4.7 * k, s * 0.55)], 0.2, 26);
    }
    for (let i = 0; i < 7; i++) {
      const a = rr(0, 6.3),
        y = rr(1.2, 2.7);
      const e = lump(g, F.sac, rr(0.25, 0.42), Math.cos(a) * 1.55, y, Math.sin(a) * 1.55, 1.2, 0.08, 3);
      if (i < 2) e.name = 'beat';
    }
    for (let i = 0; i < 10; i++) {
      const a = i * 0.63 + rr(-0.15, 0.15),
        c = Math.cos(a),
        s = Math.sin(a),
        l = rr(3, 4.4),
        w = rr(-0.8, 0.8);
      tube(g, F.dark, [V(c * 1.6, 0.5, s * 1.6), V(c * l * 0.7 - s * w, 0.28, s * l * 0.7 + c * w), V(c * l + s * w, 0.02, s * l - c * w)], 0.3, 20);
    }
    glow(g, 0xff6a20, 7, 0, 2.2, 0, 0.4);
  },
  maw(g) {
    const ring = new TorusGeometry(1.15, 0.5, 14, 36);
    ring.rotateX(Math.PI / 2);
    const p = ring.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const k = 1 + 0.12 * n3(p.getX(i) * 2, p.getY(i) * 2, p.getZ(i) * 2);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    ring.computeVertexNormals();
    put(g, ring, F.meat, 0, 0.45, 0).name = 'beat';
    put(g, new CircleGeometry(1, 24), F.sac, 0, 0.18, 0, -Math.PI / 2);
    for (let i = 0; i < 13; i++) {
      const a = i * 0.483,
        c = Math.cos(a),
        s = Math.sin(a);
      tube(g, M.bone, [V(c * 1.15, 0.8, s * 1.15), V(c * 0.98, 1.25, s * 0.98), V(c * 0.6, 1.45, s * 0.6)], 0.11, 10);
    }
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + 0.3;
      lump(g, F.dark, 0.55, Math.cos(a) * 1.7, 0.15, Math.sin(a) * 1.7, 0.6, 0.2, 3);
    }
    glow(g, 0xff8a28, 3.6, 0, 0.8, 0, 0.55);
  },
  spreader(g) {
    lump(g, F.sac, 0.5, 0, 0.75, 0, 1.15, 0.12, 4).name = 'beat';
    for (let i = 0; i < 6; i++) {
      const a = i * 1.047 + rr(-0.2, 0.2),
        c = Math.cos(a),
        s = Math.sin(a);
      tube(g, F.dark, [V(c * 0.2, 1.05, s * 0.2), V(c * 0.75, 0.95, s * 0.75), V(c * 1.15, 0.02, s * 1.15), V(c * 1.9, 0.02, s * 1.9 + rr(-0.4, 0.4))], 0.17, 20);
    }
    lump(g, F.dark, 0.7, 0, 0.1, 0, 0.5, 0.2, 4);
    glow(g, 0xff9a30, 2.6, 0, 0.9, 0, 0.55);
  },
  spitter(g) {
    lump(g, F.dark, 0.85, 0, 0.15, 0, 0.6, 0.2, 4);
    const t = new Group();
    neck(t, F.meat, [V(0, 0.2, -0.1), V(0, 1.1, -0.45), V(0, 2, -0.25), V(0, 2.35, 0.35)], 0.33);
    const h = lump(t, F.meat, 0.5, 0, 2.35, 0.5, 0.85, 0.12, 4);
    h.scale.z = 1.35;
    put(t, new SphereGeometry(0.24, 10, 8), F.sac, 0, 2.33, 1.05);
    for (const s of [-1, 1]) {
      tube(t, M.bone, [V(s * 0.28, 2.35, 0.8), V(s * 0.45, 2.4, 1.2), V(s * 0.12, 2.3, 1.55)], 0.08, 10);
      horn(t, F.chitin, s * 0.2, 2.6, 0.2, s > 0 ? -0.4 : Math.PI + 0.4, 0.8, 0.2, 0.1);
    }
    for (let i = 0; i < 3; i++) lump(t, F.sac, 0.24, (i - 1) * 0.3, 1.25 + (i % 2) * 0.35, -0.62, 1.1, 0.05, 3);
    g.add(t);
    t.name = 'head';
    glow(t, 0xffa030, 1.6, 0, 2.35, 1.1, 0.6);
  },
  hatchery(g) {
    const spots = [
      [0, 0, 0.72],
      [1.25, 0.3, 0.56],
      [-1.2, 0.35, 0.6],
      [0.45, 1.3, 0.55],
      [-0.6, -1.2, 0.58],
      [0.85, -1.05, 0.5],
      [-0.85, 1.35, 0.44],
      [1.75, -0.6, 0.38],
      [-1.75, -0.6, 0.4],
    ];
    for (const [x, z, r] of spots) {
      const e = lump(g, F.sac, r, x, r * 1.05, z, 1.45, 0.06, 4);
      if (r > 0.57) e.name = 'beat';
      lump(g, F.dark, r * 1.05, x, 0.05, z, 0.5, 0.2, 3);
      for (let i = 0; i < 4; i++) {
        const a = i * 1.57 + x,
          c = Math.cos(a),
          s = Math.sin(a);
        tube(
          g,
          F.dark,
          [V(x + c * r * 1.1, 0, z + s * r * 1.1), V(x + c * r * 1.12, r * 0.9, z + s * r * 1.12), V(x + c * r * 0.75, r * 1.9, z + s * r * 0.75)],
          0.09,
          10,
        );
      }
    }
    glow(g, 0xffa030, 5, 0, 1, 0, 0.35);
  },
  pit(g) {
    for (let i = 0; i < 11; i++) {
      const a = i * 0.571;
      lump(g, i % 2 ? F.dark : F.chitin, 0.72, Math.cos(a) * 1.6, 0.25, Math.sin(a) * 1.6, 0.8, 0.22, 4);
    }
    put(g, new CircleGeometry(1.45, 24), F.sac, 0, 0.12, 0, -Math.PI / 2);
    for (let i = 0; i < 6; i++) horn(g, F.chitin, Math.cos(i * 1.047) * 1.7, 0.3, Math.sin(i * 1.047) * 1.7, i * 1.047, 2.4, 1.6, 0.26);
    lump(g, F.meat, 0.72, 0, 0.35, 0, 0.9, 0.2, 4).name = 'beat';
    glow(g, 0xff6a20, 4, 0, 0.7, 0, 0.5);
  },
  core(g) {
    slab(g, M.hull2, ngon(8, 2.75, 0.39), 0.5);
    slab(g, M.hull, ngon(8, 2.2, 0.39), 0.5, 0.55);
    put(g, new TorusGeometry(1.75, 0.05, 6, 8), M.ice, 0, 1.18, 0, Math.PI / 2, 0, 0.39);
    for (let i = 0; i < 4; i++) {
      const p = new Group();
      p.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
      plate(
        p,
        M.hull,
        [
          [2.5, 0.2],
          [2.95, 0.4],
          [2.6, 3.4],
          [1.5, 4.7],
          [1.25, 4.45],
          [2.05, 3.1],
        ],
        0.5,
      );
      plate(
        p,
        M.hull2,
        [
          [2.55, 0.1],
          [3.3, 0.1],
          [2.9, 1.7],
          [2.6, 1.7],
        ],
        0.8,
      );
      box(p, M.ice, 0.06, 1.5, 0.12, 2.42, 1.4, 0, 0, 0.01).rotation.z = 0.12;
      g.add(p);
    }
    const c = new Group();
    c.position.y = 2.75;
    put(
      c,
      new OctahedronGeometry(0.78, 0),
      new MeshStandardMaterial({ color: 0x9fdcf0, emissive: 0x58c8f0, emissiveIntensity: 1.6, metalness: 0.2, roughness: 0.15, flatShading: true }),
    ).scale.y = 1.35;
    for (let i = 0; i < 2; i++) put(c, new TorusGeometry(1.2 + i * 0.22, 0.045, 6, 40), M.hull, 0, 0, 0, i ? 1.2 : 1.9, i * 0.8);
    g.add(c);
    c.name = 'float';
    glow(g, 0x70d0ff, 6, 0, 2.8, 0, 0.55);
  },
  harvester(g) {
    slab(g, M.hull2, ngon(6, 1.95), 0.35);
    for (const s of [-1, 1]) {
      plate(
        g,
        M.hull,
        [
          [-1.4, 0.3],
          [1.4, 0.3],
          [1.05, 2.3],
          [-0.6, 2.7],
          [-1.25, 1.8],
        ],
        0.28,
        s * 0.95,
      );
    }
    const d = new Group();
    cyl(d, M.hull2, 0.75, 0.75, 1.6, 0, 0, 0, 12, Math.PI / 2);
    for (let i = 0; i < 12; i++)
      for (const z of [-0.5, 0, 0.5]) {
        const a = i * 0.5236 + z;
        put(d, new ConeGeometry(0.1, 0.32, 4), M.steel, Math.cos(a) * 0.84, Math.sin(a) * 0.84, z, 0, 0, a - Math.PI / 2);
      }
    d.position.set(0.1, 1.3, 0);
    g.add(d);
    d.name = 'roll';
    box(g, M.ice, 1.3, 0.06, 0.05, 0, 0.75, 1.13, 0, 0.01);
    prop(g, 'rubble_heap', 1.8, 0.05, 0.5, 0.5, 0.7);
    glow(g, 0x70d0ff, 2, 0, 0.8, 1.3, 0.4);
  },
  relay(g) {
    slab(g, M.hull2, ngon(6, 0.85), 0.3);
    plate(
      g,
      M.hull,
      [
        [-0.32, 0.3],
        [0.32, 0.3],
        [0.13, 3.1],
        [-0.13, 3.1],
      ],
      0.35,
    );
    box(g, M.ice, 0.05, 2, 0.05, 0, 0.7, 0.2, 0, 0.01);
    const r = new Group();
    r.position.y = 3.35;
    put(r, new TorusGeometry(0.55, 0.06, 6, 24), M.hull, 0, 0, 0, 1.1);
    put(r, new OctahedronGeometry(0.2), M.ice);
    g.add(r);
    r.name = 'float';
    glow(g, 0x70d0ff, 2.6, 0, 3.35, 0, 0.7);
  },
  lance(g) {
    slab(g, M.hull2, ngon(6, 0.95), 0.35);
    slab(g, M.hull, ngon(6, 0.6), 0.9, 0.4);
    const t = new Group();
    t.position.y = 1.55;
    plate(
      t,
      M.hull,
      [
        [-0.6, -0.1],
        [0.5, -0.1],
        [0.5, 0.7],
        [-0.3, 0.85],
      ],
      0.3,
      0.32,
      true,
    );
    plate(
      t,
      M.hull,
      [
        [-0.6, -0.1],
        [0.5, -0.1],
        [0.5, 0.7],
        [-0.3, 0.85],
      ],
      0.3,
      -0.32,
      true,
    );
    for (const x of [-0.16, 0.16]) box(t, M.hull2, 0.1, 0.26, 2.1, x, 0.2, 1.1);
    box(t, M.ice, 0.07, 0.07, 2, 0, 0.3, 1.1, 0, 0.01);
    put(t, new OctahedronGeometry(0.24), M.ice, 0, 0.55, -0.45);
    glow(t, 0x70d0ff, 1.8, 0, 0.35, 2.1, 0.7);
    g.add(t);
    t.name = 'head';
  },
  assembler(g) {
    slab(
      g,
      M.hull2,
      [
        [-1.9, -1.6],
        [1.9, -1.6],
        [1.9, 1.6],
        [-1.9, 1.6],
      ],
      0.3,
    );
    for (const s of [-1, 1])
      plate(
        g,
        M.hull,
        [
          [-1.7, 0.3],
          [-1.1, 0.3],
          [-0.9, 2],
          [0.9, 2],
          [1.1, 0.3],
          [1.7, 0.3],
          [1.3, 2.7],
          [-1.3, 2.7],
        ],
        0.35,
        s * 1.1,
      );
    box(g, M.hull2, 2.2, 0.22, 2.2, 0, 2.55);
    box(g, M.ice, 1.7, 0.05, 1.7, 0, 0.36, 0, 0, 0.01);
    const s = drone();
    s.position.y = 0.2;
    g.add(s);
    glow(g, 0x70d0ff, 4, 0, 1, 0, 0.45);
    for (const x of [-0.7, 0.7]) bar(g, M.steel, V(x, 2.6, 0), V(x * 0.55, 1.5, 0.3), 0.06);
  },
  foundry(g) {
    slab(g, M.hull2, ngon(8, 1.95, 0.39), 0.4);
    slab(g, M.hull, ngon(8, 1.5, 0.39), 1.3, 0.45);
    slab(g, M.hull2, ngon(8, 1.05, 0.39), 0.5, 1.85);
    put(g, new CircleGeometry(0.85, 8), M.ice, 0, 2.46, 0, -Math.PI / 2, 0, 0.39);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      box(g, M.ice, 0.5, 0.06, 0.05, Math.sin(a) * 1.49, 1.1, Math.cos(a) * 1.49, a, 0.01);
    }
    for (let i = 0; i < 3; i++) {
      const a = i * 2.09 + 0.5;
      box(g, M.hull, 0.35, 2.9, 0.5, Math.sin(a) * 1.65, 0.3, Math.cos(a) * 1.65, a);
    }
    glow(g, 0x90deff, 4, 0, 2.7, 0, 0.6);
  },
};

const made = new Map<BuildingKind, Group>();
export function building(kind: BuildingKind): Group {
  let g = made.get(kind);
  if (!g) {
    reseed(100 + kind.length * 31);
    const raw = new Group();
    BUILD[kind](raw);
    g = melt(raw, MOVING);
    made.set(kind, g);
  }
  return g.clone();
}

/** Everything that moves by itself. `aim` turns a gun (radians, sim: 0 = +x). */
export function animate(g: Object3D, aim?: number): void {
  const t = uTime.value;
  let i = 0;
  g.traverse(o => {
    switch (o.name) {
      case 'beat': {
        const k = 1 + 0.05 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.6 + i++ * 0.7), 5);
        o.scale.set(k, 2 - k + 0.03, k);
        break;
      }
      case 'spin':
        o.rotation.y = t * 0.5;
        break;
      case 'roll':
        o.rotation.z = -t * 1.8;
        break;
      case 'drill':
        o.position.y = 0.5 + 0.7 * Math.abs(Math.sin(t * 1.4));
        break;
      case 'float':
        o.rotation.y = t * 0.7;
        break;
      case 'lamp':
        o.visible = t % 1.4 < 0.7;
        break;
      case 'flag':
        o.rotation.y = Math.sin(t * 2.2) * 0.25;
        break;
      case 'head':
        o.rotation.y = aim === undefined ? o.rotation.y + Math.sin(t * 0.4 + g.position.x) * 0.004 : Math.PI / 2 - aim;
        break;
    }
  });
}
