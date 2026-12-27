// Building blocks for the low-poly aircraft models: lofted fuselages and
// wings, struts, wheels, propellers, fins. Everything is plain geometry built
// in code (no files, no canvas), so it also works in the automated tests.
// Body axes: +X nose, +Y up, +Z right wing.

import {
  BufferGeometry, Color, Float32BufferAttribute, Mesh, BoxGeometry, CylinderGeometry, ConeGeometry,
  Group, Shape, ExtrudeGeometry, MeshLambertMaterial, Vector3, Quaternion, DoubleSide,
  type Material, type MeshLambertMaterialParameters, Matrix4,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type P3 = [number, number, number];
export type Ring = P3[];
/** A fuselage station: width, height and centre height at x; p is its squareness (2 = oval). */
export interface Station { x: number; w: number; h: number; y: number; p?: number }
/** A trailing-edge cut-out: from and to as fractions of the half span, depth of the chord. */
export interface Cut { from: number; to: number; depth: number }

export const lambert = (color: number, extra: MeshLambertMaterialParameters = {}) => new MeshLambertMaterial({ color, flatShading: true, ...extra });
export const vertexColoured = () => new MeshLambertMaterial({ vertexColors: true, flatShading: true, side: DoubleSide });

const signedPow = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p;
const hex = (c: number): P3 => new Color(c).toArray() as P3; // in the renderer's linear colours, to match plain materials

// A tube through a list of rings (each ring a list of [x, y, z] points, the
// same count in every ring), optionally closed at the ends. Flat-shaded.
// `colors`: optional list of colours, one per ring point, for vertex colouring; with `faceColors`
// each colour fills the whole face from that ring point to the next (no blending between them).
export function loft(
  rings: Ring[],
  { capStart = true, capEnd = true, colors = null, faceColors = false }: { capStart?: boolean; capEnd?: boolean; colors?: number[] | null; faceColors?: boolean } = {},
): BufferGeometry {
  const positions: number[] = [];
  const shades: number[] = [];
  const n = rings[0].length;
  const push = (p: P3, j: number) => {
    positions.push(...p);
    if (colors) shades.push(...hex(colors[j % colors.length]));
  };
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      const a = rings[i][j];
      const b = rings[i][k];
      const c = rings[i + 1][k];
      const d = rings[i + 1][j];
      const kc = faceColors ? j : k; // the face's own colour, or a blend from point to point
      push(a, j); push(b, kc); push(c, kc);
      push(a, j); push(c, kc); push(d, j);
    }
  }
  const cap = (ring: Ring, flip: boolean) => {
    const centre = [0, 1, 2].map((a) => ring.reduce((s, p) => s + p[a], 0) / n) as P3;
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      const [p, q] = flip ? [ring[k], ring[j]] : [ring[j], ring[k]];
      push(p, j); push(q, k); push(centre, j);
    }
  };
  if (capStart) cap(rings[0], false);
  if (capEnd) cap(rings[rings.length - 1], true);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  if (colors) g.setAttribute('color', new Float32BufferAttribute(shades, 3));
  g.computeVertexNormals();
  return g;
}

// ---- Fuselage ---------------------------------------------------------------

// Stations: { x, w (width), h (height), y (centre height), p (squareness, 2 = oval) }.
export function fuselageRing(s: Station, segments = 8): Ring {
  const ring: Ring = [];
  const p = s.p ?? 2.6;
  for (let j = 0; j < segments; j++) {
    const t = (j / segments) * Math.PI * 2;
    ring.push([s.x, (s.y ?? 0) + (s.h / 2) * signedPow(Math.sin(t), 2 / p), (s.w / 2) * signedPow(Math.cos(t), 2 / p)]);
  }
  return ring;
}

export function fuselage(stations: Station[], material: Material, segments = 8, capEnd = true): Mesh {
  const sorted = [...stations].sort((a, b) => b.x - a.x); // nose to tail
  return new Mesh(loft(sorted.map((s) => fuselageRing(s, segments)), { capEnd }), material);
}

// The end of a fuselage with its middle left open, `halfWidth` each side, for the pilot's feet.
function openEnd(ring: Ring, halfWidth: number, material: Material): Mesh {
  const positions: number[] = [];
  const edge = ([x, y, z]: P3): P3 => [x, y, Math.max(-halfWidth, Math.min(halfWidth, z))];
  ring.forEach((p, j) => {
    const q = ring[(j + 1) % ring.length];
    positions.push(...p, ...q, ...edge(p), ...q, ...edge(q), ...edge(p));
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return new Mesh(g, material);
}

// The fuselage in three lofts, split at the back and front of the cockpit opening ([back, front]):
// the part behind, the cockpit section (tagged as nose: hidden in the cockpit view, where the
// cockpit draws its own walls, rim and decking) and the part ahead. With `footwell` (a half width)
// the part ahead is open at the back, so the pilot can see under the instrument board.
export function fuselageSplit(stations: Station[], [back, front]: [number, number], material: Material, segments = 8, footwell = 0): Group {
  const at = (x: number): Station => ({ ...stations[0], x, ...fuselageAt(stations, x) });
  const ahead = [...stations.filter((s) => s.x > front), at(front)];
  const section = [at(front), ...stations.filter((s) => s.x < front && s.x > back), at(back)];
  const rear = [at(back), ...stations.filter((s) => s.x < back)];
  const g = new Group();
  g.add(fuselage(ahead, material, segments, footwell === 0));
  if (footwell > 0) g.add(openEnd(fuselageRing(at(front), segments), footwell, material));
  g.add(nose(fuselage(section, material, segments)));
  g.add(fuselage(rear, material, segments));
  return g;
}

// Width, height and centre of the fuselage at x, interpolated between stations
// (used to place markings on its sides).
export function fuselageAt(stations: Station[], x: number): { w: number; h: number; y: number } {
  const s = [...stations].sort((a, b) => b.x - a.x);
  for (let i = 0; i < s.length - 1; i++) {
    if (x <= s[i].x && x >= s[i + 1].x) {
      const t = (s[i].x - x) / (s[i].x - s[i + 1].x || 1);
      const lerp = (key: 'w' | 'h' | 'y') => s[i][key] + (s[i + 1][key] - s[i][key]) * t;
      return { w: lerp('w'), h: lerp('h'), y: lerp('y') };
    }
  }
  return { w: s[0].w, h: s[0].h, y: s[0].y };
}

// ---- Wings ------------------------------------------------------------------

// Spanwise stations (fraction of the half-span) and the chord left there, so
// the tip rounds off. `square` keeps nearly the full chord to the tip.
const TIPS: Record<'round' | 'square', Array<[number, number]>> = {
  round: [[1, 0.28], [0.96, 0.62], [0.9, 0.86]],
  square: [[1, 0.9], [0.97, 1]],
};

/**
 * Doped fabric lets daylight through, so a wing seen from below glows instead of sitting in black
 * shadow. The renderer has no such effect: its undersides are painted this much brighter.
 */
const FABRIC_GLOW = 2;

/** A wing's section, [x, y] points round it: leading edge, upper surface, trailing edge, underside. */
export const wingSection = (mid: number, cy: number, ch: number, t: number): Array<[number, number]> => [
  [mid + ch * 0.5, cy],
  [mid + ch * 0.25, cy + t * 0.5],
  [mid - ch * 0.25, cy + t * 0.35],
  [mid - ch * 0.5, cy],
  [mid - ch * 0.25, cy - t * 0.3],
  [mid + ch * 0.25, cy - t * 0.45],
];

/** Brighten the underside of a loft (see FABRIC_GLOW): `bays` lengths of a section with `n` faces. */
export function glowUnderside(g: BufferGeometry, bays: number, n: number, under: (face: number) => boolean): void {
  const shade = g.getAttribute('color');
  for (let i = 0; i < bays * n * 6; i++) { // six vertices to each face, in order round the section
    if (under(Math.floor(i / 6) % n)) shade.setXYZ(i, shade.getX(i) * FABRIC_GLOW, shade.getY(i) * FABRIC_GLOW, shade.getZ(i) * FABRIC_GLOW);
  }
}

export interface WingSpec {
  span: number;
  chord: number;
  thickness?: number;
  dihedral?: number;
  tip?: 'round' | 'square';
  x?: number;
  y?: number;
  colors?: number[] | null;
  material: Material;
  part?: string;
  cuts?: Cut[];
  rootGap?: number;
}
// A wing centred on the aircraft: span, chord and thickness in metres, centred
// at (x, y) (mid-chord at the root), with dihedral (radians) and a rounded or
// square tip. `colors` colours the six faces round the section: the first three the upper
// surface (leading edge to trailing edge), the last three the underside.
// `rootGap` (metres each side of the centre line) leaves out the middle, for a wing
// whose two panels attach to the sides of the fuselage.
export function wing({ span, chord, thickness = 0.07, dihedral = 0, tip = 'round', x = 0, y = 0, colors = null, material, part = 'wing', cuts = [], rootGap = 0 }: WingSpec): Mesh {
  const half = span / 2;
  // Trailing-edge cut-outs for hinged surfaces: { from, to (fractions of the
  // half-span), depth (fraction of the chord removed) }. Each side of the
  // wing is cut the same way.
  const depthAt = (f: number) => cuts.reduce((d, c) => (f > c.from && f < c.to ? Math.max(d, c.depth) : d), 0);
  // Stations from the root outward: [fraction of half-span, chord left, cut depth].
  const fractions = [...new Set([rootGap / half, 0.3, 0.6, ...TIPS[tip].map(([f]) => f), ...cuts.flatMap((c) => [c.from, c.to])])].filter((f) => f >= rootGap / half).sort((a, b) => a - b);
  const chordAt = (f: number) => {
    const tips: Array<[number, number]> = [[0.6, 1], ...[...TIPS[tip]].reverse()];
    for (let i = 0; i < tips.length - 1; i++) {
      if (f >= tips[i][0] && f <= tips[i + 1][0]) {
        const t = (f - tips[i][0]) / (tips[i + 1][0] - tips[i][0] || 1);
        return tips[i][1] + (tips[i + 1][1] - tips[i][1]) * t;
      }
    }
    return 1;
  };
  const side: Array<[number, number, number]> = [];
  for (const f of fractions) {
    const before = depthAt(f - 1e-6);
    const after = depthAt(f + 1e-6);
    side.push([f, chordAt(f), before]);
    if (after !== before) side.push([f, chordAt(f), after]);
  }
  // Mirror to the other wing: reversed order, so each step in a cut is met in the right order.
  const left = [...side].reverse().map(([f, c, d]): [number, number, number] => [-f, c, d]);
  const panels = rootGap > 0 ? [left, side] : [[...left.slice(0, -1), ...side]];
  const ring = ([f, c, cut]: [number, number, number]): Ring => {
    const z = f * half;
    const full = chord * c;
    const ch = full * (1 - cut); // chord left after the cut
    const mid = x + (full * cut) / 2; // the leading edge stays put
    const cy = y + Math.abs(z) * Math.tan(dihedral);
    return wingSection(mid, cy, ch, thickness).map(([px, py]): P3 => [px, py, z]);
  };
  const plain = (material as MeshLambertMaterial).color.getHex();
  const faces = colors ?? new Array<number>(6).fill(plain);
  const geometry = mergeGeometries(panels.map((stations) => {
    const panel = loft(stations.map(ring), { colors: faces, faceColors: true });
    glowUnderside(panel, stations.length - 1, 6, (face) => face >= 3); // the last three faces are the underside
    return panel;
  }));
  const mesh = new Mesh(geometry, colors ? material : vertexColoured());
  mesh.userData = { part, span, chord }; // for the tests
  return mesh;
}

// A hinged control surface (aileron, elevator): a small wing section whose
// group origin is on the hinge line (the leading edge of the surface), so
// rotating the group about Z swings the trailing edge up or down.
// span and chord are the surface's own; (hingeX, y, z) is the middle of the hinge.
export function hinged({ span, chord, thickness, hingeX, y, z, colors, material, part, side = 1 }: {
  span: number; chord: number; thickness: number; hingeX: number; y: number; z: number;
  colors: number[] | null; material: Material; part: string; side?: number;
}): Group {
  const pivot = new Group();
  pivot.position.set(hingeX, y, z);
  pivot.add(wing({ span, chord, thickness, tip: 'square', x: -chord / 2, y: 0, colors, material, part }));
  pivot.userData = { part, side };
  return pivot;
}

// Clip a polygon of [x, y] points to one side of the vertical line x = hingeX.
export function clipPolygon(points: Array<[number, number]>, hingeX: number, keepFront: boolean): Array<[number, number]> {
  const inside = (p: [number, number]) => (keepFront ? p[0] >= hingeX : p[0] <= hingeX);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (inside(a)) out.push(a);
    if (inside(a) !== inside(b)) {
      const t = (hingeX - a[0]) / (b[0] - a[0]);
      out.push([hingeX, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

// A fin and rudder from one side-profile outline, split at x = hingeX: the
// fixed fin ahead of it and the rudder behind, as a group hinged about the
// vertical line through (hingeX, 0). With no fin (the Nieuport 11) pass a hingeX at
// or ahead of the front of the outline.
export function finAndRudder(points: Array<[number, number]>, hingeX: number, thickness: number, finMaterial: Material, rudderMaterial: Material): { fin: Mesh | null; rudder: Group } {
  const frontPart = clipPolygon(points, hingeX, true);
  const rearPart = clipPolygon(points, hingeX, false);
  const fin = frontPart.length >= 3 ? profile(frontPart, thickness, finMaterial) : null;
  if (fin) fin.userData.part = 'fin';
  const rudder = new Group();
  rudder.position.set(hingeX, 0, 0);
  rudder.add(profile(rearPart.map(([x, y]): [number, number] => [x - hingeX, y]), thickness, rudderMaterial));
  rudder.userData.part = 'rudder';
  return { fin, rudder };
}

// A flat side-profile shape (points in x, y) extruded across the aircraft:
// fins, rudders, decking. `thickness` is its width in z.
export function profile(points: Array<[number, number]>, thickness: number, material: Material, z = 0): Mesh {
  const shape = new Shape();
  points.forEach(([px, py], i) => (i === 0 ? shape.moveTo(px, py) : shape.lineTo(px, py)));
  const g = new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, z - thickness / 2);
  return new Mesh(g, material);
}

// A flat surface seen from above: points are [z, x], extruded to `thickness` about y = 0.
// The underside is brightened like a wing's (see FABRIC_GLOW).
export function planform(points: Array<[number, number]>, thickness: number, color: number): Mesh {
  const shape = new Shape();
  points.forEach(([z, x], i) => (i === 0 ? shape.moveTo(z, x) : shape.lineTo(z, x)));
  const g = new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }).toNonIndexed();
  g.translate(0, 0, -thickness / 2);
  // The shape's own axes (z, x, thickness) become the model's x forward, y up, z right.
  g.applyMatrix4(new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0)));
  const normal = g.getAttribute('normal');
  const c = new Color(color);
  const shades: number[] = [];
  for (let i = 0; i < normal.count; i++) {
    const k = normal.getY(i) < -0.5 ? FABRIC_GLOW : 1;
    shades.push(c.r * k, c.g * k, c.b * k);
  }
  g.setAttribute('color', new Float32BufferAttribute(shades, 3));
  return new Mesh(g, vertexColoured());
}

// ---- Struts, wheels, propeller ---------------------------------------------

// A thin member between two points. `chordwise` is its fore-aft size and
// `thin` its other size, both in metres.
export function strut(a: P3, b: P3, chordwise: number, thin: number, material: Material): Mesh<BoxGeometry> {
  const from = new Vector3(...a);
  const to = new Vector3(...b);
  const dir = to.clone().sub(from);
  const m = new Mesh(new BoxGeometry(dir.length(), chordwise, thin), material);
  m.userData.ends = [a, b];
  m.position.copy(from).add(to).multiplyScalar(0.5);
  m.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), dir.normalize()));
  return m;
}

// A bracing wire (or cable) between two points: a very thin strut, cheap in triangles.
export function wire(a: P3, b: P3, material: Material): Mesh {
  const m = strut(a, b, 0.006, 0.006, material);
  m.userData.part = 'wire';
  return m;
}

export function box(w: number, h: number, d: number, material: Material, x = 0, y = 0, z = 0) {
  const m = new Mesh(new BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  return m;
}

// A cylinder (or cone frustum) along the X axis, wide end at `rFront`.
export function cylinderX(rFront: number, rRear: number, length: number, material: Material, x: number, y = 0, z = 0, segments = 16) {
  const g = new CylinderGeometry(rRear, rFront, length, segments); // top (+Y) is the front
  g.rotateZ(-Math.PI / 2);
  const m = new Mesh(g, material);
  m.position.set(x, y, z);
  return m;
}

export function cone(radius: number, length: number, material: Material, x: number, segments = 16) {
  const g = new ConeGeometry(radius, length, segments);
  g.rotateZ(-Math.PI / 2);
  const m = new Mesh(g, material);
  m.position.set(x, 0, 0);
  return m;
}

// A wheel with its axle along Z.
export function wheel(radius: number, width: number, material: Material, x: number, y: number, z: number): Mesh {
  const g = new CylinderGeometry(radius, radius, width, 12);
  g.rotateX(Math.PI / 2);
  const m = new Mesh(g, material);
  m.position.set(x, y, z);
  m.userData = { part: 'wheel', radius };
  return m;
}

// Mark a mesh as part of the nose: hidden in the cockpit view, where the
// cockpit draws its own decking and guns in front of the pilot.
export function nose<T extends Mesh>(mesh: T): T {
  mesh.userData.cockpitHide = true;
  return mesh;
}

// Mark a mesh as shown only in the cockpit view (hidden outside).
export function cockpitOnly<T extends Mesh>(mesh: T): T {
  mesh.userData.cockpitOnly = true;
  mesh.visible = false;
  return mesh;
}
