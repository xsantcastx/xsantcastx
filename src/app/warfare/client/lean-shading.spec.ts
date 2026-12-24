import { ShaderChunk } from 'three';
import { leanEdits, leanShading } from './lean-shading';

describe('lean shading', () => {
  it('finds every line it rewrites in this three.js, for phones and for the rest', () => {
    const before = { ...ShaderChunk };
    for (const lite of [true, false]) {
      for (const [chunk, from] of leanEdits(lite)) expect(from.test(before[chunk])).withContext(`${chunk}: ${from}`).toBeTrue();
      leanShading(lite);
      expect(ShaderChunk.shadowmap_pars_fragment.match(/turn \* vec2/g)?.length).toBe(lite ? 3 : 5);
    }
    Object.assign(ShaderChunk, before);
  });

  it('starts over from three.js own source each time', () => {
    const before = { ...ShaderChunk };
    leanShading(true); leanShading(false);
    const once = { ...ShaderChunk };
    expect(once.shadowmap_pars_fragment.match(/turn \* vec2/g)?.length).toBe(5);
    leanShading(false);
    expect({ ...ShaderChunk }).toEqual(once);
    Object.assign(ShaderChunk, before);
  });
});
