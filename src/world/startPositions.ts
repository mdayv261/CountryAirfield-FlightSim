// Where you can start at each airfield: parked in front of a hangar, engine running, or on
// the runway at Phillip Island, which has no buildings. Sim axes: +x east, +z south, m.
// Heading: degrees true, 0 = north.

import { simRect } from './layout';
import type { RegionAirfield } from './regionAirfields';
import { regionField, runwaysInUse, taxiPath } from './trafficRoutes';
import { HANGAR_PLOTS } from './tyabb';
import { doorFace, hangarShape, toLines, toPolygon, toSegment } from './hangars';

type Point = [number, number];
export { toPolygon };

export interface Start {
  x: number;
  z: number;
  heading: number;
  /** Hangar door to draw behind the aircraft: centre of the face, and the way it faces. */
  door?: { x: number; z: number; heading: number };
}

/** The airfields in the menu, home first. */
export const START_FIELDS = [
  'Tyabb', 'Moorabbin', 'Tooradin', 'Phillip Island', 'Point Cook', 'Avalon', 'Bacchus Marsh', 'Riddells Creek', 'Kyneton',
  'Koo Wee Rup', 'Essendon',
] as const;
export type StartField = (typeof START_FIELDS)[number];

/** Distance from the hangar door to the aircraft's centre, m (room for the outside camera, 11 m back). */
const IN_FRONT = 14;
/** No building this far straight ahead, m. */
const AHEAD = [10, 20, 30, 40];
/** Clear space needed around the aircraft from any building, m. */
const CLEAR = 7;
/** Keep this far from the other aircraft's parking spots, and from a runway edge, m. */
const FROM_STANDS = 16;
const FROM_RUNWAY = 25;
/** No parked aircraft this close either side of the line straight ahead (no brakes on the Air-Bike). */
const CORRIDOR = 8;

/** Tyabb: the first hangar in the row behind (east of) the clubroom, its doors facing south. */
export function tyabbHangarStart(): Start {
  const r = simRect(HANGAR_PLOTS.find(([x, z]) => x === 196 && z === -262)!);
  const x = r.cx - 15; // the bay nearest the clubroom
  const z = r.cz + r.sizeZ / 2;
  return { x, z: z + IN_FRONT, heading: 180 };
}

/**
 * Every "in front of a hangar" spot, best first: just outside one wall of a building, on or
 * near the apron, clear of other buildings, runways and the other aircraft, nose pointing away.
 */
function hangarCandidates(f: RegionAirfield): Start[] {
  const stands = regionField(f).stands;
  const found: Array<Start & { score: number }> = [];
  for (const b of f.buildings) {
    // In front of a hangar's doors if it has any; otherwise any wall of a building will do.
    const shape = hangarShape(f, b.outline);
    const xs = b.outline.map((p) => p[0]);
    const zs = b.outline.map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    const doors = shape && doorFace(f, b.outline, shape);
    const faces: Array<[number, number, number]> = doors
      ? [[doors.x, doors.z, doors.heading]]
      : [[cx, z0, 0], [x1, cz, 90], [cx, z1, 180], [x0, cz, 270]];
    for (const [x, z, heading] of faces) {
      const rad = (heading * Math.PI) / 180;
      const p: Point = [x + Math.sin(rad) * IN_FRONT, z - Math.cos(rad) * IN_FRONT];
      // Only on the levelled ground: outside it the terrain can cover the apron.
      const { minX, maxX, minZ, maxZ } = f.flat;
      if (p[0] < minX || p[0] > maxX || p[1] < minZ || p[1] > maxZ) continue;
      if (f.buildings.some((o) => toPolygon(p, o.outline) < CLEAR)) continue;
      const ahead = AHEAD.map((d): Point => [p[0] + Math.sin(rad) * d, p[1] - Math.cos(rad) * d]);
      if (ahead.some((q) => f.buildings.some((o) => toPolygon(q, o.outline) < CLEAR))) continue;
      if (stands.some((s) => Math.hypot(p[0] - s[0], p[1] - s[1]) < FROM_STANDS)) continue;
      if (stands.some((s) => toSegment(s, p, ahead[ahead.length - 1]) < CORRIDOR)) continue;
      if (f.runways.some((r) => toLines(p, [r.line]) < r.width / 2 + FROM_RUNWAY)) continue;
      // Prefer a wall facing the apron, then one close to a taxiway.
      const apron = Math.min(1000, ...f.aprons.map((a) => toPolygon(p, a)));
      const score = apron * 3 + Math.min(1000, toLines(p, f.taxiways)) + (doors ? 0 : 1e6);
      found.push({ x: p[0], z: p[1], heading, door: { x, z, heading }, score });
    }
  }
  return found.sort((a, b) => a.score - b.score).map(({ score: _score, ...start }) => start);
}

export const hangarStart = (f: RegionAirfield): Start | null => hangarCandidates(f)[0] ?? null;

/** True if the straight legs of a taxi path miss every building. */
function pathClear(f: RegionAirfield, path: Point[]): boolean {
  return path.slice(1).every((b, k) => {
    const a = path[k];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4) || 1;
    return Array.from({ length: n + 1 }, (_, i): Point => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n])
      .every((p) => f.buildings.every((o) => toPolygon(p, o.outline) > 3));
  });
}

/** Up to four more places for the other aircraft to park, in front of hangars and clear of you. */
export function hangarSpots(f: RegionAirfield): Point[] {
  const field = regionField(f);
  const you = hangarStart(f);
  const spots: Point[] = [];
  for (const c of hangarCandidates(f)) {
    const p: Point = [c.x, c.z];
    if (you && Math.hypot(p[0] - you.x, p[1] - you.z) < 25) continue;
    if ([...field.stands, ...spots].some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 16)) continue;
    const reachable = field.runways.length > 0 && runwaysInUse(field, 0, 0).every((end) => pathClear(f, taxiPath(field, end, p)));
    if (!reachable) continue;
    spots.push(p);
    if (spots.length === 4) break;
  }
  return spots;
}



/** 8 m inside the southern threshold of the first runway, facing along it. */
function southThreshold(f: RegionAirfield): Start {
  const line = f.runways[0].line;
  const [s, n] = [line[0], line[line.length - 1]].sort((a, b) => b[1] - a[1]);
  const len = Math.hypot(n[0] - s[0], n[1] - s[1]);
  const [ux, uz] = [(n[0] - s[0]) / len, (n[1] - s[1]) / len];
  return { x: s[0] + ux * 8, z: s[1] + uz * 8, heading: ((Math.atan2(ux, -uz) * 180) / Math.PI + 360) % 360 };
}

/** Essendon: on the apron, in front of the doors of the hangar nearest the control tower. */
function towerHangarStart(f: RegionAirfield): Start | null {
  if (!f.tower) return null;
  const [tx, tz] = f.tower;
  const doors = f.buildings.flatMap((b) => {
    const shape = hangarShape(f, b.outline);
    const d = shape && doorFace(f, b.outline, shape);
    return d ? [d] : [];
  });
  const starts = doors.map(({ x, z, heading }): Start => {
    const rad = (heading * Math.PI) / 180;
    return { x: x + Math.sin(rad) * IN_FRONT, z: z - Math.cos(rad) * IN_FRONT, heading, door: { x, z, heading } };
  });
  const toTower = (s: Start) => Math.hypot(s.x - tx, s.z - tz);
  const onApron = starts.filter((s) => f.aprons.some((a) => toPolygon([s.x, s.z], a) === 0));
  return onApron.sort((a, b) => toTower(a) - toTower(b))[0] ?? null;
}

/** The start at an airfield other than Tyabb; null if the field did not load. */
export function fieldStart(fields: RegionAirfield[], name: string): Start | null {
  const f = fields.find((a) => a.name === name);
  if (!f) return null;
  return (name === 'Essendon' ? towerHangarStart(f) : null) ?? hangarStart(f) ?? southThreshold(f);
}
