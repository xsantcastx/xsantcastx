/**
 * land3d.ts — the ground of the Frontier: mud, burnt patches and the roads between plots; what a side lays over its own
 * plot (packed gravel, living rot, or lit plates) growing around every building; and the ruins outside.
 */
import { Group, Mesh, MeshStandardMaterial, PlaneGeometry, Vector3 } from 'three';
import { type Building, type Land, LAND_EDGE } from '../sim/frontier';
import { BUILDINGS, HALF, type Side } from '../sim/kit';
import { melt, type Prop, prop } from './parts';
import { box, F, glow, horn, lump, M, NOISE, plate, reseed, rr, tools, uTime } from './tools';

const WORLD_XY = '#include <begin_vertex>\nvP=(modelMatrix*vec4(position,1.)).xyz;';
const flat = (size: number, repeat: number): PlaneGeometry => {
  const g = new PlaneGeometry(size, size).rotateX(-Math.PI / 2) as PlaneGeometry, uv = g.getAttribute('uv'), p = g.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / repeat, p.getZ(i) / repeat);
  return g;
};

export function ground(): Mesh {
  const m = new MeshStandardMaterial({ map: tools.tex.mud, normalMap: tools.bump.mud, roughness: 0.92 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { tG: { value: tools.tex.gravel }, tA: { value: tools.tex.asphalt }, tU: { value: tools.tex.burnt } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', WORLD_XY);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vP;uniform sampler2D tG,tA,tU;${NOISE}`)
      .replace('#include <color_fragment>', `
        vec2 p=vP.xz;float big=fbm(vec3(p*.13,2.)),mid=n3(vec3(p*.7,5.));
        vec3 c=diffuseColor.rgb*(.8+.65*big);
        vec3 gr=texture2D(tG,p/5.6).rgb,bu=texture2D(tU,p/7.).rgb*1.3;
        c=mix(c,gr,smoothstep(.45,.62,big+.1*mid));
        c=mix(c,bu,smoothstep(.56,.7,fbm(vec3(p*.09,9.)))*.8);
        // Six spokes from the middle plot and one ring through the others.
        float a=mod(atan(p.y,p.x),1.0471976)-.5235988,r=length(p);
        float road=min(abs(abs(a)-.5235988)*r,abs(r-50.))+.5*mid;
        c=mix(c,texture2D(tA,p/8.).rgb*1.1,smoothstep(2.9,2.4,road));
        // Night closes in where the land ends.
        diffuseColor.rgb=c*vec3(.7,.67,.68)*(1.-.93*smoothstep(${LAND_EDGE.toFixed(1)},${(LAND_EDGE + 26).toFixed(1)},r));`);
  };
  const g = new Mesh(flat(LAND_EDGE * 2 + 260, 6.4), m);
  g.receiveShadow = true;
  return g;
}

const BLOBS = 20;
/** What a side lays over its plot. `grow` is told which buildings stand, and how far each has come. */
export class Patch {
  readonly mesh: Mesh;
  private readonly at = Array.from({ length: BLOBS }, () => new Vector3());

  constructor(readonly side: Side, land: Land) {
    const m = new MeshStandardMaterial({ map: tools.tex.gravel, roughness: 0.9, transparent: true, depthWrite: false });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, { uB: { value: this.at }, uT: uTime, tH: { value: side === 'machine' ? tools.tex.tiles : tools.tex.burnt } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', WORLD_XY);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vP;uniform vec3 uB[${BLOBS}];uniform float uT;uniform sampler2D tH;${NOISE}
          float spread(vec2 p){float d=-9.;for(int i=0;i<${BLOBS};i++)if(uB[i].z>0.)d=max(d,uB[i].z-length(p-uB[i].xy));return d;}`)
        .replace('#include <color_fragment>', `
          vec2 p=vP.xz;float sp=spread(p);
          if(sp<-1.6)discard;
          sp+=1.5*(fbm(vec3(p*.55,1.))-.5);float mid=n3(vec3(p*.7,5.)),wet=0.,em=0.;vec3 c;float k;
          ${LAID[side]}
          diffuseColor=vec4(c,k);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.93,.36+.3*mid,wet);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance+=${side === 'machine' ? 'vec3(.35,.8,1.)' : 'vec3(1.,.28,.08)'}*em;`);
    };
    m.customProgramCacheKey = () => `patch:${side}`;
    this.mesh = new Mesh(flat(HALF * 2 + 16, 5.6), m);
    this.mesh.position.set(land.x, 0.03, land.y);
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 1;
  }

  grow(list: readonly Building[], time: number): void {
    this.at.forEach((v, i) => {
      const b = list[i];
      if (!b || b.hp <= 0) { v.z = 0; return; }
      const d = BUILDINGS[b.kind], up = Math.min(1, Math.max(0, 1 - (b.doneAt - time) / Math.max(0.1, d.time)) + 0.15);
      v.set(b.x, b.y, (this.side === 'hive' ? (b.kind === 'spreader' ? 8 : d.size === 3 ? 8.5 : 5) : this.side === 'machine' ? (b.kind === 'relay' ? 4.6 : d.size + 1.6) : d.size + 1.6) * up);
    });
  }
}
/** Fragment shader per side: the colour, how much covers the ground, how wet it is, and what light is in it. */
const LAID: Readonly<Record<Side, string>> = {
  human: 'k=smoothstep(-.1,.6,sp)*.7;c=mix(texture2D(map,p/5.6).rgb*1.05,texture2D(tH,p/6.).rgb,.25);',
  hive: `k=smoothstep(-.15,.35,sp);float v=vein(vec3(p*.55,3.)),fl=fbm(vec3(p*1.1,4.));
    c=mix(vec3(.028,.008,.012),vec3(.135,.036,.034),fl*fl*1.5);c=mix(c,vec3(.2,.042,.026),v*.6);wet=k;
    em=k*v*v*(.03+.30*pow(.5+.5*sin(uT*2.6-length(p)*.35),6.))*smoothstep(-.2,1.2,sp);`,
  machine: `k=smoothstep(0.,.05,sp);vec2 q=p/2.;vec2 e=abs(fract(q)-.5);float line=smoothstep(.485,.497,max(e.x,e.y));
    c=texture2D(tH,p/4.).rgb*vec3(.68,.79,.9)*(.8+.4*h3(vec3(floor(q),1.)));c=mix(c,vec3(.02),line);wet=k*.55;
    em=k*line*smoothstep(.75,.95,sin(length(floor(q))*1.7-uT*1.6))*.9;`,
};

/** The corners of a plot, in its side's own manner. The sides stay open: raids come from anywhere. */
export function corners(side: Side, land: Land): Group {
  const g = new Group(), e = HALF + 0.4;
  reseed(21 + land.id);
  for (let i = -HALF + 1; i < HALF; i += 2) {
    if (Math.abs(i) < HALF - 7) continue;
    for (const [x, z, turn] of [[i, -e, 0], [i, e, 0], [-e, i, Math.PI / 2], [e, i, Math.PI / 2]]) {
      if (side === 'human') prop(g, rr(0, 1) < 0.3 ? 'sandbags' : 'jersey_barrier', x, 0, z, turn);
      else if (side === 'hive') {
        if (rr(0, 1) < 0.7) horn(g, rr(0, 1) < 0.4 ? M.bone : F.chitin, x + rr(-0.5, 0.5), 0, z + rr(-0.5, 0.5), Math.atan2(z, x), rr(1.1, 2.6), rr(-0.4, 1), 0.2);
        lump(g, F.dark, rr(0.4, 0.8), x + rr(-0.6, 0.6), 0.05, z + rr(-0.5, 0.5), 0.6, 0.2, 2);
      } else if ((i + 1) % 4 === 0) {
        const p = new Group();
        plate(p, M.hull, [[-0.3, 0], [0.3, 0], [0.18, 1.5], [-0.18, 1.5]], 0.45);
        box(p, M.ice, 0.08, 0.08, 0.5, 0, 1.2, 0, 0, 0.01);
        p.position.set(x, 0, z);
        p.rotation.y = turn;
        g.add(p);
      }
    }
  }
  if (side === 'human') for (const x of [-e + 1.4, e - 1.4]) { prop(g, 'barrel_fire', x, 0, e - 1.4); glow(g, 0xff8030, 3, x, 1.1, e - 1.4, 0.7); }
  const out = melt(g);
  out.position.set(land.x, 0, land.y);
  return out;
}

/** What is left of whoever lived here before: outside every plot and off the roads, melted by the sixth of the land it lies in. */
export function ruins(lands: readonly Land[]): Group {
  const sectors = Array.from({ length: 7 }, () => new Group()), out = new Group(), edge = LAND_EDGE + 8;
  reseed(11);
  const spot = (): [number, number] => {
    for (;;) {
      const x = rr(-edge, edge), z = rr(-edge, edge), a = Math.abs((((Math.atan2(z, x) % 1.0471976) + 1.0471976) % 1.0471976) - 0.5235988), r = Math.hypot(x, z);
      if (lands.some(l => Math.max(Math.abs(x - l.x), Math.abs(z - l.y)) < HALF + 1.8) || Math.min(Math.abs(a - 0.5235988) * r, Math.abs(r - 50)) < 4) continue;
      return [x, z];
    }
  };
  const list: [Prop, number, number, number][] = [['tree_burnt', 60, 0.8, 1.4], ['rubble_heap', 34, 0.8, 1.7], ['debris_concrete', 44, 0.8, 1.6], ['car_wreck_burnt', 9, 1, 1], ['tyre_stack', 10, 1, 1], ['lamp_street', 8, 1, 1]];
  for (const [n, count, a, b] of list) for (let i = 0; i < (tools.lite ? count / 2 : count); i++) {
    const [x, z] = spot();
    prop(sectors[Math.hypot(x, z) < 26 ? 6 : Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 6) % 6], n, x, 0, z, rr(0, 6.3), rr(a, b));
  }
  for (const s of sectors) out.add(melt(s));
  return out;
}
