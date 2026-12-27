// Where things go on an aircraft model, worked out from the aircraft's data: its dimensions and
// the undercarriage the physics uses, so a parked aircraft touches the grass where it should.

import { Group, type Material, type Mesh, type BoxGeometry } from 'three';
import type { AircraftData, GaugeData, FreeGaugeData } from '../../schema';
import type { RudderOutline, TailplaneOutline, VintageCockpit, VintageData, VintageShape } from '../../vintageSchema';
import { GRAVITY } from '../../../core/constants';
import type { RudderCables } from './rudderCables';
import { strut, hinged, nose, planform, profile, cockpitOnly, type Cut, type P3, type Station } from './parts';

/** A gun: its muzzle in model axes. */
export interface Mount { x: number; y: number; z: number }

/** What the model builders need of an aircraft, in model axes (x forward, y up, z right). */
export interface Ww1Aircraft {
  data: AircraftData;
  length: number;
  height: number;
  visual: VintageShape;
  wingStack: VintageData['wingStack'];
  gunType: VintageData['guns']['type'];
  mounts: Mount[];
  cockpit: VintageCockpit;
  eye: Mount;
}

/** Everything a builder returns; the moving parts are inside `group` too. */
export interface BuiltModel {
  group: Group;
  controls: Controls;
  stations: Station[];
  /** Drawn narrower in the cockpit view on types with cockpit.upperWingChord. */
  upperWing?: Group;
  /** Cables to the rudder's control horns, on types that have them. */
  rudderCables?: RudderCables;
}
export interface Controls { ailerons: Group[]; elevators: Group[]; rudder: Group | null }

/** A wing as drawn: mid-chord position and height at the root, span, chord and dihedral. */
export interface WingPlan { x: number; y: number; span: number; chord: number; dihedral: number }

export function ww1Aircraft(data: AircraftData): Ww1Aircraft {
  const v = data.vintage;
  if (!v) throw new Error(`${data.id} has no vintage section`);
  const [x, y, z] = v.eye_m;
  return {
    data, length: v.length_m, height: v.height_m, visual: v.shape, wingStack: v.wingStack,
    gunType: v.guns.type, mounts: v.guns.muzzles_m.map(([mx, my, mz]) => ({ x: mx, y: my, z: mz })),
    cockpit: v.cockpit, eye: { x, y, z },
  };
}

/** The instrument board's dials, and those mounted by themselves. */
export const boardGauges = (ac: Ww1Aircraft): GaugeData[] => ac.data.panel?.gauges ?? [];
export const freeGauges = (ac: Ww1Aircraft): FreeGaugeData[] => ac.data.panel?.freeGauges ?? [];

// Where the fuselage is split round the cockpit (see fuselageSplit): from the back of the opening
// to just ahead of the instrument board, so the cut end of the fuselage ahead is behind the board.
export const cockpitSpan = (ac: Ww1Aircraft): [number, number] => [ac.cockpit.opening.back, ac.cockpit.panel.x + 0.03];

export function anchors(ac: Ww1Aircraft) {
  const L = ac.length;
  const noseX = ac.visual.noseX_m ?? 0.36 * L;
  const { legs } = ac.data.gear;
  const [main, , tail] = legs;
  const mainX = -main.position_m[2];
  const tailX = -tail.position_m[2];
  // The data gives the wheels fully extended; draw them where they sit parked, with the springs
  // squashed by the aircraft's weight (shared between axle and skid by their distance from the CG).
  const W = ac.data.mass.maxKg * GRAVITY;
  const tailShare = mainX / (mainX - tailX);
  const mainY = main.position_m[1] + ((1 - tailShare) * W) / 2 / main.spring_N_per_m;
  return {
    L,
    noseX, // front of the cowling
    propX: noseX + 0.05, // propeller plane
    tailEnd: -0.65 * L, // rear of the fuselage
    contactY: mainY,
    mainX,
    tailX,
    tailY: tail.position_m[1] + (tailShare * W) / tail.spring_N_per_m,
    wheelR: main.tyreRadius_m!,
    track: 2 * Math.abs(main.position_m[0]),
    // The top of the upper wing is the documented overall height above the ground; a monoplane's
    // wing, below the top of its pylon or rudder, is at visual.wingHeight instead.
    upperY: main.position_m[1] + (ac.visual.wingHeight ?? ac.height - 0.1),
  };
}

// Mid-chord position, height at the root, span and chord of each wing, top
// wing first, from the wing stack (spans and gaps) and the visual proportions.
export function wingPlan(ac: Ww1Aircraft): WingPlan[] {
  const v = ac.visual;
  const a = anchors(ac);
  const n = ac.wingStack.length;
  const topX = 0.12 + (v.stagger * (n - 1)) / 2;
  return ac.wingStack.map((w, i) => {
    const dihedral = i === n - 1 ? v.lowerDihedral ?? 0 : 0;
    const gap = ac.wingStack[0].height - w.height; // mean gap below the top wing
    return {
      span: w.span,
      chord: i === n - 1 && v.lowerChord ? v.lowerChord : v.chord,
      dihedral,
      x: topX - i * v.stagger,
      y: a.upperY - gap - (w.span / 4) * Math.tan(dihedral),
    };
  });
}

// Height of a wing's centre line at spanwise position z.
export const wingY = (w: WingPlan, z: number) => w.y + Math.abs(z) * Math.tan(w.dihedral);

// Hinged control surfaces (ailerons or elevators), one each side, fitted into
// the cut-out of a wing (see wing()'s `cuts`). plan: { x, y, span, chord, dihedral };
// cut: { from, to, depth }. The new group objects are added to `group` and to `list`.
export function addSurfaces(group: Group, list: Group[], plan: WingPlan, cut: Cut, thickness: number, colors: number[] | null, material: Material, part: string): void {
  const half = plan.span / 2;
  const zMid = ((cut.from + cut.to) / 2) * half;
  for (const side of [-1, 1]) {
    const pivot = hinged({
      span: (cut.to - cut.from) * half,
      chord: plan.chord * cut.depth,
      thickness: thickness * 0.85,
      hingeX: plan.x - plan.chord / 2 + plan.chord * cut.depth, // the surface is the rear `depth` of the chord
      y: wingY(plan, zMid),
      z: side * zMid,
      colors, material, part, side,
    });
    pivot.children[0].rotation.x = -side * plan.dihedral; // the surface slopes with its wing
    group.add(pivot);
    list.push(pivot);
  }
}

// A flat tailplane and its two elevators, drawn to their true outline (the data's `tailplane`).
export function addTailplane(group: Group, list: Group[], t: TailplaneOutline, color: number): void {
  const tilt = (t.incidence_deg * Math.PI) / 180;
  const [hingeX, hingeY] = t.hinge_m;
  const mirrored = [...t.fixed_m].reverse().filter(([z]) => z > 0).map(([z, x]): [number, number] => [-z, x]);
  const fixed = planform([...t.fixed_m, ...mirrored], t.thickness_m, color);
  fixed.position.set(hingeX, hingeY, 0);
  fixed.rotation.z = tilt;
  fixed.userData.part = 'tail';
  group.add(fixed);
  // The elevators stop `gap` short of the fixed part: behind its hinge edge, and outboard of its tip.
  const tip = Math.max(...t.fixed_m.map(([z]) => z));
  const clear = ([z, x]: [number, number]): [number, number] => [z === tip ? z + t.gap_m : z, x === 0 ? -t.gap_m : x];
  for (const side of [-1, 1]) {
    const pivot = new Group();
    pivot.position.set(hingeX, hingeY, 0);
    pivot.userData = { part: 'elevator', side };
    const surface = planform(t.elevator_m.map(clear).map(([z, x]): [number, number] => [side * z, x]), t.thickness_m, color);
    surface.rotation.z = tilt; // in line with the fixed part when the stick is central
    pivot.add(surface);
    group.add(pivot);
    list.push(pivot);
  }
}

// A rudder with no fixed fin, drawn to its true outline (the data's `rudder`) and turning about its
// hinge, so any balance area ahead of the hinge swings the opposite way.
export function addRudder(group: Group, r: RudderOutline, material: Material): Group {
  const rudder = new Group();
  rudder.position.set(r.hingeX_m, 0, 0);
  rudder.userData.part = 'rudder';
  rudder.add(profile(r.outline_m, r.thickness_m, material));
  group.add(rudder);
  return rudder;
}

// A pair of interplane struts (front and rear) between two wings at spanwise
// position z (both sides). Returns meshes.
export function strutBay(upper: WingPlan, lower: WingPlan, z: number, material: Material, { spread = 0.25, chordwise = 0.1, thin = 0.05 } = {}): Array<Mesh<BoxGeometry>> {
  const out: Array<Mesh<BoxGeometry>> = [];
  for (const s of [-1, 1]) {
    for (const f of [spread, -spread]) {
      const m = strut(
        [lower.x + lower.chord * f, wingY(lower, z) + 0.03, s * z],
        [upper.x + upper.chord * f, wingY(upper, z) - 0.03, s * z],
        chordwise, thin, material,
      );
      m.userData.part = 'interplane';
      m.userData.z = z;
      out.push(m);
    }
  }
  return out;
}

// Where the cockpit view draws the upper wing (cockpit.upperWingChord, upperWingRear and
// upperWingThickness): a point at (x, y) on the true wing is drawn at (x * scale + shift, y * scaleY + shiftY).
export function cockpitWing(upper: WingPlan, cockpit: Ww1Aircraft['cockpit']): { scale: number; shift: number; scaleY: number; shiftY: number } {
  const scale = cockpit.upperWingChord ?? 1;
  const scaleY = cockpit.upperWingThickness ?? 1;
  const trailing = upper.x - upper.chord / 2;
  return { scale, shift: trailing * (1 - scale) + upper.chord * (cockpit.upperWingRear ?? 0), scaleY, shiftY: upper.y * (1 - scaleY) };
}

// For an aircraft whose upper wing the cockpit view draws narrower, each strut up to that wing gets
// a twin shown only in the cockpit view, whose top end moves with the narrowed wing and goes up into
// it (to its centre line); the original is hidden there. struts: meshes made by strut(); returns the
// twins (add them to the model).
export function cockpitStrutTwins(struts: Array<Mesh<BoxGeometry>>, upper: WingPlan, cockpit: Ww1Aircraft['cockpit'], material: Material): Mesh[] {
  const { scale, shift } = cockpitWing(upper, cockpit);
  return struts.map((m) => {
    nose(m);
    const [a, b] = m.userData.ends as [P3, P3];
    const [low, high] = a[1] < b[1] ? [a, b] : [b, a];
    const top: P3 = [high[0] * scale + shift, wingY(upper, high[2]), high[2]];
    const p = m.geometry.parameters;
    const twin = cockpitOnly(strut(low, top, p.height, p.depth, material));
    twin.userData.part = 'cockpitStrut';
    return twin;
  });
}

// A single strut each side at x (between the wings' mid-chords by default).
export function singleStrut(upper: WingPlan, lower: WingPlan, z: number, material: Material, { chordwise = 0.12, thin = 0.05 } = {}): Mesh[] {
  return [-1, 1].map((s) => strut(
    [lower.x, wingY(lower, z) + 0.03, s * z],
    [upper.x, wingY(upper, z) - 0.03, s * z],
    chordwise, thin, material,
  ));
}

/**
 * The tailskid from its side outline (shape.tailskid), its lowest point where the physics has it
 * touch the ground. `brace_m` is a thin post from the skid up to the end of the fuselage.
 */
export function tailskid(ac: Ww1Aircraft, a: ReturnType<typeof anchors>, material: Material): Mesh {
  const { outline_m, thickness_m, brace_m } = ac.visual.tailskid;
  const skid = profile(outline_m, thickness_m, material);
  if (brace_m) skid.add(strut([...brace_m[0], 0], [...brace_m[1], 0], 0.03, 0.03, material));
  skid.position.set(a.tailX, a.tailY, 0);
  skid.userData.part = 'skid';
  return skid;
}
