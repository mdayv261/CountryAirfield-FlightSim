// The cockpit's materials, with the code-made textures from textures.ts. This sim has no
// reflected sky, so metals get a plain highlight (Phong) rather than a mirror finish. Outside a
// browser (the tests) they are plain colours.

import { Color, DoubleSide, MeshLambertMaterial, MeshPhongMaterial } from 'three';
import type { VintageCockpit } from '../../../vintageSchema';
import { patternTextures, type PatternName, type PatternOptions } from './textures';

type Finish = { pattern?: PatternName; options?: PatternOptions; bump?: number; vertexColors?: boolean };

function parts(colour: number, { pattern, options = {}, bump = 0.5, vertexColors = false }: Finish) {
  const tex = pattern ? patternTextures(pattern, options) : null;
  return { color: tex ? 0xffffff : colour, map: tex?.map ?? null, bumpMap: tex?.bumpMap ?? null, bumpScale: bump, vertexColors };
}
const matt = (colour: number, f: Finish = {}) => new MeshLambertMaterial(parts(colour, f));
const shiny = (colour: number, shininess: number, f: Finish = {}) =>
  new MeshPhongMaterial({ ...parts(colour, f), specular: new Color(colour).lerp(new Color(0xffffff), 0.4), shininess });

/** '#rrggbb' as a number. */
const n = (hex: string) => new Color(hex).getHex();

export function cockpitMaterials(style: VintageCockpit['style']) {
  const leather = n(style.leather);
  const wall = n(style.wallColour);
  const frame = n(style.frameColour ?? '#9aa3a8');
  // 'bare': plain sheet metal in the finish of the aircraft's model, so that it runs into the cowling (the Nieuport).
  const deck = style.deckingPattern === 'bare' ? {} : { pattern: style.deckingPattern ?? 'linen', options: { colour: n(style.decking) } };
  return {
    leather: matt(leather, { pattern: 'leather', options: { colour: leather }, bump: 1 }),
    plywood: matt(n(style.plywood[0]), { pattern: 'plywood', options: { light: n(style.plywood[0]), dark: n(style.plywood[1]) } }),
    walls: style.walls === 'plywood'
      ? matt(wall, { pattern: 'plywood', vertexColors: true })
      : matt(wall, { pattern: 'linen', options: { colour: wall }, vertexColors: true }),
    frame: style.frame === 'tube'
      ? matt(frame, { pattern: 'paint', options: { colour: frame }, vertexColors: true })
      : matt(0x8a5a30, { pattern: 'wood', vertexColors: true }),
    floor: matt(0x5a3d22, { pattern: 'plywood', options: { light: 0x6a4a2a, dark: 0x3e2a16 }, vertexColors: true }),
    decking: style.deckingGloss ? shiny(n(style.decking), 40, deck) : matt(n(style.decking), deck),
    paintedSteel: matt(frame, { pattern: 'paint', options: { colour: frame } }),
    gunmetal: shiny(0x2b2d30, 45, { pattern: 'gunmetal' }),
    louvred: shiny(0x2b2d30, 45, { pattern: 'louvred', bump: 1 }),
    perforated: shiny(0x2b2d30, 45, { pattern: 'perforated', bump: 1 }),
    bezel: shiny(n(style.bezel), 60),
    brass: shiny(0xb08a3e, 60),
    steel: shiny(0x9a9ea3, 60),
    black: matt(0x151515),
    grip: matt(0x7a4a24, { pattern: 'wood', options: { light: 0x8c5a2e, dark: 0x4e2e14, seed: 11 } }),
    glass: new MeshLambertMaterial({ color: 0xdfe8ee, transparent: true, opacity: 0.14, depthWrite: false, side: DoubleSide }),
  };
}
export type CockpitMaterials = ReturnType<typeof cockpitMaterials>;
