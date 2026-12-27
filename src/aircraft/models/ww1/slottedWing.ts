// An upper wing with two openings over the guns that show the sky (the Camel's).

import { Mesh, type BufferGeometry, type Material } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { WingPlan } from './layout';
import { clipPolygon, glowUnderside, loft, wing, wingSection, type Cut, type P3 } from './parts';

/** Two openings right through a wing, one each side: centred `z_m` out, `length_m` front to back. */
export interface WingSlots { length_m: number; width_m: number; z_m: number }

/**
 * plan: the wing as drawn (flat in the middle); slotX: the slots' middle, front to back.
 * edge: the colour of the slots' inside faces. colors as for wing().
 */
export function slottedWing(plan: WingPlan, thickness: number, slots: WingSlots, { slotX, cuts, tip, colors, edge, material }: {
  slotX: number; cuts: Cut[]; tip: 'round' | 'square'; colors: number[]; edge: number; material: Material;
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
  const front = clipPolygon(section, slotX + slots.length_m / 2, true);
  const rear = clipPolygon(section, slotX - slots.length_m / 2, false);
  const parts = [
    wing({ ...plan, thickness, tip, colors, material, cuts, rootGap: outer }).geometry, // outboard of the slots
    piece(section, -inner, inner), // the rib between them
    ...[front, rear].flatMap((bar) => [piece(bar, -outer, -inner), piece(bar, inner, outer)]), // left to right, as every loft here
  ];
  const mesh = new Mesh(mergeGeometries(parts), material);
  mesh.userData = { part: 'wing', span: plan.span, chord: plan.chord }; // as wing()'s
  return mesh;
}

/**
 * A narrow binding strip round each slot, a little proud of the fabric, so that the slots can be made
 * out from a distance (behind them there is mostly fuselage of the wing's own colour).
 */
export function slotTrim(plan: WingPlan, thickness: number, slots: WingSlots, slotX: number, material: Material): Mesh {
  const PROUD = 0.008; // added to the wing's thickness
  const WIDE = 0.025;
  const section = wingSection(plan.x, plan.y, plan.chord, thickness + PROUD);
  const inner = slots.z_m - slots.width_m / 2;
  const outer = slots.z_m + slots.width_m / 2;
  const [rear, front] = [slotX - slots.length_m / 2, slotX + slots.length_m / 2];
  const strip = (x0: number, x1: number, z0: number, z1: number): BufferGeometry => {
    const outline = clipPolygon(clipPolygon(section, x0, true), x1, false);
    const ring = (z: number) => outline.map(([x, y]): P3 => [x, y, z]);
    return loft([ring(z0), ring(z1)]);
  };
  const parts = [-1, 1].flatMap((s) => {
    const [z0, z1] = s < 0 ? [-outer, -inner] : [inner, outer];
    return [
      strip(rear - WIDE, rear, z0 - WIDE, z1 + WIDE), strip(front, front + WIDE, z0 - WIDE, z1 + WIDE),
      strip(rear, front, z0 - WIDE, z0), strip(rear, front, z1, z1 + WIDE),
    ];
  });
  const mesh = new Mesh(mergeGeometries(parts), material);
  mesh.userData.part = 'slotTrim';
  return mesh;
}
