// Where the AI traffic flies. Pure geometry: runway choice, circuit direction, and the
// routes for circuits, taxiing, departures and arrivals. No drawing here.
//
// Circuit joins follow CASA AC 91-10: onto downwind at about 45 degrees, crosswind at
// midfield, a straight-in approach established at least 3 NM out, or overhead at 500 ft
// above circuit height, descending on the non-circuit side. Circuit directions come from
// each field's ERSA entry where one is published, otherwise left-hand.

import * as THREE from 'three';
import type { RegionAirfield } from './regionAirfields';

export type XZ = [number, number];
export type Join = 'downwind' | 'crosswind' | 'straight' | 'overhead';
export type Tag = 'stand' | 'taxi' | 'hold' | 'runway' | 'air' | 'final';
export type Kind = 'airbike' | 'decathlon' | 'gyro';

/** A point on a route: h is height above the field, m; v is speed, m/s; tag applies from here on. */
export interface Waypoint { x: number; z: number; h: number; v: number; tag: Tag }

export interface Strip { ref: string; a: XZ; b: XZ }

export interface Field {
  name: string;
  runways: Strip[];
  /** Where the two visiting/departing aircraft park. */
  stands: XZ[];
  taxiways: XZ[][];
  /** Every place an aircraft can park: the stands, then others (hangar fronts). */
  spots?: XZ[];
  /** At Tyabb, the clear east-west lane (z) each spot taxis along to the parallel taxiway. */
  lanes?: number[];
}

/** One landing direction of a runway. */
export interface RunwayEnd {
  number: string;
  threshold: XZ;
  /** Unit vector in the landing direction. */
  dir: XZ;
  length: number;
  side: 'left' | 'right';
}

/** Speeds in m/s, sizes in m. */
export interface Performance { taxi: number; lift: number; climb: number; cruise: number; base: number; approach: number; height: number; width: number; final: number }

export const PERFORMANCE: Record<Kind, Performance> = {
  airbike: { taxi: 4, lift: 17, climb: 21, cruise: 26, base: 23, approach: 20, height: 152, width: 650, final: 750 },
  gyro: { taxi: 4, lift: 18, climb: 24, cruise: 30, base: 27, approach: 23, height: 152, width: 700, final: 800 },
  decathlon: { taxi: 5, lift: 29, climb: 36, cruise: 46, base: 39, approach: 32, height: 305, width: 1100, final: 1300 },
};

/** Straight-in approaches are established at least this far out (3 NM), m. */
export const STRAIGHT_IN_M = 5556;
const OVERHEAD_EXTRA_M = 152; // 500 ft above circuit height
const GLIDE = 0.07; // about 4 degrees
const TOUCHDOWN_M = 100;
/** Light aircraft use no more of a long runway than this, so the circuit stays circuit-sized, m. */
const USED_RUNWAY_M = 1000;
const used = (end: RunwayEnd) => Math.min(end.length, USED_RUNWAY_M);

interface Rules {
  /** Runway numbers that are flown right-hand. */
  right: string[];
  /** Used when the wind is calm. */
  preferred: string;
  joins: Join[];
  /** Arrivals come in from the quarter on the circuit side of their runway (NW, NE, SW or SE). */
  fromQuadrant?: boolean;
  /** Circuit height for every type, where the field sets one, m. */
  height?: number;
}

const ALL: Join[] = ['downwind', 'crosswind', 'straight', 'overhead'];

export const RULES: Record<string, Rules> = {
  // Mike: the Tyabb circuit is east of the field; crosswind and overhead joins are allowed, long finals are not; 08/26 is for emergencies.
  Tyabb: { right: ['35'], preferred: '35', joins: ['downwind', 'crosswind', 'overhead'] },
  Tooradin: { right: ['04', '32'], preferred: '04', joins: ALL },
  Kyneton: { right: ['18', '27'], preferred: '36', joins: ['downwind', 'crosswind', 'overhead'], height: 305 },
  'Point Cook': { right: ['04', '08', '35'], preferred: '35', joins: ['downwind', 'crosswind', 'overhead'], height: 300 },
  // Mike: 35L takes arrivals from the SW, 35R from the SE, 17R from the NW, 17L from the NE.
  Moorabbin: { right: ['17R', '13R', '35R', '31R'], preferred: '17L', joins: ['straight', 'downwind'], fromQuadrant: true },
  Avalon: { right: ['36'], preferred: '36', joins: ALL },
  'Bacchus Marsh': { right: [], preferred: '19', joins: ['downwind', 'crosswind', 'overhead'] },
  'Riddells Creek': { right: [], preferred: '15', joins: ALL },
  'Phillip Island': { right: [], preferred: '35', joins: ALL },
};
const DEFAULT_RULES: Rules = { right: [], preferred: '', joins: ALL };
export const rulesFor = (name: string) => RULES[name] ?? DEFAULT_RULES;

const dist = (a: XZ, b: XZ) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Runways given in several mapped pieces become one strip, end to end. */
export function mergeRunways(runways: ReadonlyArray<{ ref: string; line: XZ[] }>): Strip[] {
  const byRef = new Map<string, XZ[]>();
  for (const r of runways) byRef.set(r.ref, [...(byRef.get(r.ref) ?? []), ...r.line]);
  return [...byRef].map(([ref, points]) => {
    let a = points[0];
    let b = points[1];
    for (const p of points) for (const q of points) if (dist(p, q) > dist(a, b)) [a, b] = [p, q];
    return { ref, a, b };
  });
}

/** A field from the region map. */
export function regionField(f: RegionAirfield): Field {
  const runways = mergeRunways(f.runways);
  const apron = f.aprons[0];
  let stand: XZ;
  if (apron) stand = [apron.reduce((s, p) => s + p[0], 0) / apron.length, apron.reduce((s, p) => s + p[1], 0) / apron.length];
  else {
    // No mapped apron: park 50 m beside the middle of the first runway.
    const { a, b } = runways[0];
    const n = dist(a, b);
    stand = [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / n) * 50, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / n) * 50];
  }
  return { name: f.name, runways, stands: f.stands ?? [0, 1, 2, 3].map((i): XZ => [stand[0] + 14 * i, stand[1] + 14 * i]), taxiways: f.taxiways };
}

/** Both landing directions of a strip, with the numbers painted on each end. */
function ends(field: Field, s: Strip): RunwayEnd[] {
  const rules = rulesFor(field.name);
  const length = dist(s.a, s.b);
  const d: XZ = [(s.b[0] - s.a[0]) / length, (s.b[1] - s.a[1]) / length];
  const bearing = (Math.atan2(d[0], -d[1]) * 180) / Math.PI;
  const off = (n: string, deg: number) => Math.abs(((((parseInt(n, 10) * 10 - deg) % 360) + 540) % 360) - 180);
  const [first, second] = s.ref.split('/');
  const aName = off(first, bearing) <= off(second, bearing) ? first : second;
  const bName = aName === first ? second : first;
  const side = (n: string) => (rules.right.includes(n) ? 'right' : 'left') as 'left' | 'right';
  return [
    { number: aName, threshold: s.a, dir: d, length, side: side(aName) },
    { number: bName, threshold: s.b, dir: [-d[0], -d[1]], length, side: side(bName) },
  ];
}

/** Headwind along a landing direction, in the units of the wind speed. */
const headwind = (end: RunwayEnd, windFromDeg: number, wind: number) =>
  wind * (end.dir[0] * Math.sin((windFromDeg * Math.PI) / 180) - end.dir[1] * Math.cos((windFromDeg * Math.PI) / 180));

/**
 * The runways in use: most into wind, or the preferred one when nearly calm. Moorabbin
 * gives both of its parallel runways, which are flown on opposite sides.
 */
export function runwaysInUse(field: Field, windFromDeg: number, windKt: number): RunwayEnd[] {
  const rules = rulesFor(field.name);
  // Point Cook, Moorabbin: skip the short crossing strip and the grass where there is a choice.
  const usable = field.name === 'Moorabbin' ? field.runways.filter((r) => r.ref !== '04/22') : field.runways;
  const all = usable.flatMap((s) => ends(field, s));
  const calm = windKt <= 5;
  const score = (e: RunwayEnd) => (calm ? 0 : headwind(e, windFromDeg, windKt)) + (e.number === rules.preferred ? 1.5 : 0) + e.length / 1e5;
  const best = all.reduce((b, e) => (score(e) > score(b) ? e : b));
  if (field.name !== 'Moorabbin') return [best];
  const pair = best.number.replace(/[LR]$/, '') + (best.number.endsWith('L') ? 'R' : 'L');
  return [best, ...all.filter((e) => e.number === pair)];
}

/** A point `u` metres along the landing direction from the threshold and `w` metres towards the circuit side. */
export function inCircuit(end: RunwayEnd, u: number, w: number): XZ {
  const [dx, dz] = end.dir;
  const k = end.side === 'right' ? 1 : -1;
  return [end.threshold[0] + dx * u - dz * w * k, end.threshold[1] + dz * u + dx * w * k];
}

const point = (end: RunwayEnd, u: number, w: number, h: number, v: number, tag: Tag): Waypoint => {
  const [x, z] = inCircuit(end, u, w);
  return { x, z, h, v, tag };
};

/** Downwind, base and final, down to the flare. */
function downwindToFlare(end: RunwayEnd, p: Performance, H: number): Waypoint[] {
  const E = p.final;
  const at = (u: number, w: number, h: number, v: number, tag: Tag = 'air') => point(end, u, w, h, v, tag);
  return [
    at(0, p.width, H, p.cruise),
    at(-E * 0.7, p.width, H * 0.8, p.base),
    at(-E, p.width * 0.5, H * 0.55, p.base),
    at(-E * 0.75, 0, (E * 0.75 + TOUCHDOWN_M) * GLIDE, p.approach, 'final'),
    at(-E * 0.35, 0, (E * 0.35 + TOUCHDOWN_M) * GLIDE, p.approach, 'final'),
    at(0, 0, 8, p.approach, 'final'),
  ];
}

/** Lift off and climb straight ahead. */
function climbOut(end: RunwayEnd, p: Performance): Waypoint[] {
  const L = used(end);
  return [
    point(end, L * 0.65, 0, 0, p.lift, 'runway'),
    point(end, L * 0.85, 0, 8, p.climb, 'air'),
    point(end, L + 250, 0, 55, p.climb, 'air'),
  ];
}

/** A closed touch-and-go circuit, starting on final. */
export function circuitRoute(end: RunwayEnd, p: Performance, H: number): Waypoint[] {
  const L = used(end);
  const at = (u: number, w: number, h: number, v: number, tag: Tag = 'air') => point(end, u, w, h, v, tag);
  const down = downwindToFlare(end, p, H);
  return [
    ...down.slice(3),
    at(TOUCHDOWN_M, 0, 0, p.approach, 'runway'),
    at(L * 0.4, 0, 0, p.lift * 0.85, 'runway'),
    ...climbOut(end, p),
    at(L + 700, p.width * 0.35, H * 0.65, p.climb),
    at(L + 500, p.width, H * 0.92, p.cruise),
    at(L * 0.5, p.width, H, p.cruise),
    ...down.slice(0, 3),
  ];
}

/** From far out, along an inbound radial, into the circuit and down to the flare. */
export function arrivalRoute(join: Join, end: RunwayEnd, p: Performance, H: number, fromQuadrant = false): Waypoint[] {
  const L = used(end);
  const at = (u: number, w: number, h: number, v: number, tag: Tag = 'air') => point(end, u, w, h, v, tag);
  const downwind = downwindToFlare(end, p, H);
  const mid = L * 0.5;
  switch (join) {
    case 'downwind': // 45 degrees onto mid-downwind, from the circuit side
      return [
        ...(fromQuadrant ? [at(-5000, p.width + 5000, H + 200, p.cruise)] : []),at(mid + 4000, p.width + 4000, H + 150, p.cruise), at(mid + 800, p.width + 800, H, p.cruise), at(mid * 0.7, p.width, H, p.cruise), ...downwind];
    case 'crosswind': // over midfield from the other side
      return [at(mid, -4500, H + 150, p.cruise), at(mid, -1000, H, p.cruise), at(mid, 0, H, p.cruise), at(mid * 0.8, p.width * 0.8, H, p.cruise), ...downwind];
    case 'overhead': // overfly 500 ft high, let down on the dead side, then join crosswind
      return [
        at(mid, p.width + 4000, H + OVERHEAD_EXTRA_M, p.cruise),
        at(mid, 0, H + OVERHEAD_EXTRA_M, p.cruise),
        at(mid + 200, -900, H + 110, p.cruise),
        at(mid + 1100, -1100, H + 50, p.cruise),
        at(mid + 700, -450, H, p.cruise),
        at(mid * 0.9, 0, H, p.cruise),
        at(mid * 0.6, p.width * 0.8, H, p.cruise),
        ...downwind,
      ];
    case 'straight': { // long final, lined up from beyond 3 NM
      const h = (u: number) => Math.min(H, (u + TOUCHDOWN_M) * GLIDE);
      return [
        ...(fromQuadrant
          ? [at(-STRAIGHT_IN_M - 4500, 5000, H + 150, p.cruise), at(-STRAIGHT_IN_M - 1200, 900, H + 50, p.cruise)]
          : [at(-STRAIGHT_IN_M - 2500, 900, H + 100, p.cruise)]),
        at(-STRAIGHT_IN_M - 300, 0, H, p.base, 'air'),
        at(-3000, 0, h(3000), p.base),
        at(-1200, 0, h(1200), p.approach),
        at(-p.final * 0.4, 0, h(p.final * 0.4), p.approach, 'final'),
        at(0, 0, 8, p.approach, 'final'),
      ];
    }
  }
}

/** Shortest way along the mapped taxiways between two places, or null if they do not connect. */
export function alongTaxiways(taxiways: XZ[][], from: XZ, to: XZ): XZ[] | null {
  const nodes: XZ[] = [];
  const links: number[][] = [];
  const node = (p: XZ) => {
    let i = nodes.findIndex((q) => dist(p, q) < 8);
    if (i < 0) {
      i = nodes.push(p) - 1;
      links.push([]);
    }
    return i;
  };
  for (const line of taxiways) {
    let last = -1;
    for (const p of line) {
      const i = node(p);
      if (last >= 0 && last !== i) {
        links[last].push(i);
        links[i].push(last);
      }
      last = i;
    }
  }
  if (!nodes.length) return null;
  const nearest = (p: XZ) => nodes.reduce((best, q, i) => (dist(p, q) < dist(p, nodes[best]) ? i : best), 0);
  const start = nearest(from);
  const goal = nearest(to);
  if (dist(nodes[start], from) > 200 || dist(nodes[goal], to) > 200) return null;
  const cost = nodes.map(() => Infinity);
  const back = nodes.map(() => -1);
  const open = new Set([start]);
  cost[start] = 0;
  while (open.size) {
    let i = -1;
    for (const j of open) if (i < 0 || cost[j] < cost[i]) i = j;
    open.delete(i);
    if (i === goal) break;
    for (const j of links[i]) {
      const c = cost[i] + dist(nodes[i], nodes[j]);
      if (c < cost[j]) {
        cost[j] = c;
        back[j] = i;
        open.add(j);
      }
    }
  }
  if (cost[goal] === Infinity) return null;
  const path: XZ[] = [];
  for (let i = goal; i >= 0; i = back[i]) path.unshift(nodes[i]);
  return path;
}

function tyabbLane(field: Field, stand: XZ): number {
  const i = field.spots?.findIndex((q) => q[0] === stand[0] && q[1] === stand[1]) ?? -1;
  return field.lanes?.[i] ?? stand[1];
}

/** Ground path from a stand to the holding point beside a runway's threshold. */
export function taxiPath(field: Field, end: RunwayEnd, stand: XZ): XZ[] {
  // Which side of the runway the stand is on.
  const [dx, dz] = end.dir;
  const k = end.side === 'right' ? 1 : -1;
  const w = Math.sign((-dz * (stand[0] - end.threshold[0]) + dx * (stand[1] - end.threshold[1])) * k) || 1;
  if (field.name === 'Tyabb') {
    // The parallel taxiway east of 17/35.
    const x = 50;
    const hold: XZ = [28, end.threshold[1]];
    const lane = tyabbLane(field, stand);
    const out: XZ[] = lane === stand[1] ? [stand] : [stand, [stand[0], lane]];
    return [...out, [x, lane], [x, end.threshold[1]], hold];
  }
  const hold = inCircuit(end, 20, w * 35);
  const mapped = alongTaxiways(field.taxiways, stand, hold);
  if (mapped) return [stand, ...mapped, hold];
  const u = (stand[0] - end.threshold[0]) * dx + (stand[1] - end.threshold[1]) * dz;
  return [stand, inCircuit(end, u, w * 35), hold];
}

/** Ground path from where a visitor turns off the runway back to its stand. */
export function taxiBack(field: Field, off: XZ, stand: XZ): XZ[] {
  if (field.name === 'Tyabb') {
    const lane = tyabbLane(field, stand);
    const back: XZ[] = [[50, off[1]], [50, lane], [stand[0], lane]];
    return lane === stand[1] ? back.slice(0, 2).concat([stand]) : [...back, stand];
  }
  const mapped = alongTaxiways(field.taxiways, off, stand);
  return mapped ? [...mapped, stand] : [stand];
}

const ground = (p: XZ, v: number, tag: Tag): Waypoint => ({ x: p[0], z: p[1], h: 0, v, tag });

/** Straight transit, at a safe distance from the field, from the end of a departure to the start of an arrival. */
function transit(centre: XZ, from: Waypoint, to: Waypoint, h: number, v: number): Waypoint[] {
  const a0 = Math.atan2(from.z - centre[1], from.x - centre[0]);
  const a1 = Math.atan2(to.z - centre[1], to.x - centre[0]);
  const turn = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
  const radius = Math.max(4500, Math.hypot(to.x - centre[0], to.z - centre[1]) + 300);
  const steps = Math.max(1, Math.ceil(Math.abs(turn) / 0.7));
  return Array.from({ length: steps }, (_, i) => {
    const a = a0 + (turn * (i + 0.5)) / steps;
    return { x: centre[0] + radius * Math.cos(a), z: centre[1] + radius * Math.sin(a), h, v, tag: 'air' as Tag };
  });
}

/**
 * The whole trip of a visiting aircraft, as one closed route: taxi out, hold, take off,
 * depart, come back along an inbound radial, join, land and taxi in.
 */
export function tourRoute(field: Field, end: RunwayEnd, p: Performance, H: number, stand: XZ, join: Join, park: XZ = stand): Waypoint[] {
  const L = used(end);
  const out = taxiPath(field, end, stand);
  const hold = out[out.length - 1];
  const at = (u: number, w: number, h: number, v: number, tag: Tag = 'air') => point(end, u, w, h, v, tag);
  const departure = [at(L + 1500, 0, H * 0.9, p.cruise), at(L + 3000, p.width * 1.2, H + 120, p.cruise), at(L + 3800, p.width * 2.5, H + 200, p.cruise)];
  const arrival = arrivalRoute(join, end, p, H, rulesFor(field.name).fromQuadrant);
  const off = at(L * 0.75, 0, 0, p.taxi, 'taxi');
  return [
    ground(stand, p.taxi, 'stand'),
    ...out.slice(1, -1).map((q) => ground(q, p.taxi, 'taxi')),
    ground(hold, p.taxi, 'hold'),
    at(8, 0, 0, p.taxi, 'runway'),
    at(60, 0, 0, p.taxi * 1.5, 'runway'),
    at(L * 0.35, 0, 0, p.lift * 0.8, 'runway'),
    ...climbOut(end, p),
    ...departure,
    ...transit(inCircuit(end, L / 2, 0), departure[departure.length - 1], arrival[0], H + 250, p.cruise),
    ...arrival,
    at(TOUCHDOWN_M, 0, 0, p.approach, 'runway'),
    at(L * 0.45, 0, 0, p.approach * 0.45, 'runway'),
    off,
    ...taxiBack(field, [off.x, off.z], park).map((q) => ground(q, p.taxi, 'taxi')),
  ];
}

/** Circuit practice as one trip: taxi out, `laps` circuits with touch-and-goes between, land and park. */
export function circuitTrip(field: Field, end: RunwayEnd, p: Performance, H: number, stand: XZ, park: XZ, laps: number): Waypoint[] {
  const L = used(end);
  const out = taxiPath(field, end, stand);
  const at = (u: number, w: number, h: number, v: number, tag: Tag = 'air') => point(end, u, w, h, v, tag);
  const route: Waypoint[] = [
    ground(stand, p.taxi, 'stand'),
    ...out.slice(1, -1).map((q) => ground(q, p.taxi, 'taxi')),
    ground(out[out.length - 1], p.taxi, 'hold'),
    at(8, 0, 0, p.taxi, 'runway'),
    at(60, 0, 0, p.taxi * 1.5, 'runway'),
    at(L * 0.35, 0, 0, p.lift * 0.8, 'runway'),
  ];
  for (let lap = 0; lap < laps; lap++) {
    route.push(
      ...climbOut(end, p),
      at(L + 700, p.width * 0.35, H * 0.65, p.climb),
      at(L + 500, p.width, H * 0.92, p.cruise),
      at(L * 0.5, p.width, H, p.cruise),
      ...downwindToFlare(end, p, H),
      at(TOUCHDOWN_M, 0, 0, p.approach, 'runway'),
    );
    if (lap < laps - 1) route.push(at(L * 0.4, 0, 0, p.lift * 0.85, 'runway'));
  }
  const off = at(L * 0.75, 0, 0, p.taxi, 'taxi');
  route.push(at(L * 0.45, 0, 0, p.approach * 0.45, 'runway'), off, ...taxiBack(field, [off.x, off.z], park).map((q) => ground(q, p.taxi, 'taxi')));
  return route;
}

export interface Sample { x: number; z: number; h: number; v: number; tag: Tag; s: number }

const SPACING_M = 15;

/** Turn waypoints into closely spaced samples: smooth in the air, straight on the ground. */
export function sampleRoute(route: Waypoint[], closed = true): Sample[] {
  const n = route.length;
  const curve = new THREE.CatmullRomCurve3(route.map((w) => new THREE.Vector3(w.x, w.h, w.z)), true, 'centripetal');
  const out: Sample[] = [];
  const p = new THREE.Vector3();
  let s = 0;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = route[i];
    const b = route[(i + 1) % n];
    const straight = a.h === 0 && b.h === 0;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / SPACING_M));
    for (let k = 0; k < steps; k++) {
      const f = k / steps;
      if (straight) p.set(a.x + (b.x - a.x) * f, 0, a.z + (b.z - a.z) * f);
      else curve.getPoint((i + f) / n, p);
      const last = out[out.length - 1];
      if (last) s += Math.hypot(p.x - last.x, p.z - last.z);
      out.push({ x: p.x, z: p.z, h: Math.max(0, p.y), v: a.v + (b.v - a.v) * f, tag: a.tag, s });
    }
  }
  // Close the loop (or finish on the last waypoint), so the length includes the last step.
  const last = out[out.length - 1];
  const end = closed ? out[0] : { ...route[n - 1], h: Math.max(0, route[n - 1].h) };
  const total = s + Math.hypot(end.x - last.x, end.z - last.z);
  out.push({ x: end.x, z: end.z, h: end.h, v: end.v, tag: end.tag, s: total });
  return out;
}
