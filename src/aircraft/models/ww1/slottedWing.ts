// The upper wing as the cockpit view draws it on a type with slots over the guns (the Camel):
// narrower and thinner than the true wing, with two openings that show the sky.

import { Mesh, type BufferGeometry, type Material } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { WingPlan } from './layout';
import { clipPolygon, cockpitOnly, glowUnderside, loft, wing, wingSection, type Cut, type P3 } from './parts';

/** Two openings right through a wing, one each side: centred `z_m` out, `length_m` front to back. */
export interface WingSlots { length_m: number; width_m: number; z_m: number }

/**
 * plan: the wing as drawn (its narrowed chord, flat in the middle); slots centred front to back.
 * edge: the colour of the slots' inside faces. colors as for wing().
 */
export function slottedWing(plan: WingPlan, thickness: number, slots: WingSlots, { cuts, tip, colors, edge, material }: {
  cuts: Cut[]; tip: 'round' | 'square'; colors: number[]; edge: number; material: Material;
}): Mesh {
  const inner = slots.z_m - slots.width_m / 2;
  const outer = slots.z_m + slots.width_m / 2;
  const section = wingSection(plan.x, plan.y, plan.chord, thickness);
  // A length of wing between two spanwise positions, from part of the section. Each face takes the
  // colour of the upper surface, the underside or (where the slot cuts it) the edge.
  const piece = (outline: Array<[number, number]>, z0: number, z1: number): BufferGeometry => {
    const kind = outline.map(([x, y], j) => {
      const [nx, ny] = outline[(j + 1) % outline.length];
      return Math.abs(x - nx) < 1e-9 ? 'edge' : (y + ny) / 2 > plan.y ? 'top' : 'under';
    });
    const faces = kind.map((k) => (k === 'edge' ? edge : k === 'top' ? colors[0] : colors[colors.length - 1]));
    const ring = (z: number) => outline.map(([x, y]): P3 => [x, y, z]);
    const g = loft([ring(z0), ring(z1)], { colors: faces, faceColors: true });
    glowUnderside(g, 1, outline.length, (j) => kind[j] === 'under');
    return g;
  };
  const front = clipPolygon(section, plan.x + slots.length_m / 2, true);
  const rear = clipPolygon(section, plan.x - slots.length_m / 2, false);
  const parts = [
    wing({ ...plan, thickness, tip, colors, material, cuts, rootGap: outer }).geometry, // outboard of the slots
    piece(section, -inner, inner), // the rib between them
    ...[-1, 1].flatMap((s) => [front, rear].map((bar) => piece(bar, s * inner, s * outer))),
  ];
  const mesh = cockpitOnly(new Mesh(mergeGeometries(parts), material));
  mesh.userData.part = 'cockpitWing';
  return mesh;
}
