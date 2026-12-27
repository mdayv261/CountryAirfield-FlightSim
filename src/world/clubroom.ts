// The Tyabb clubroom, built at every airfield: two storeys, pitched roof and a veranda
// facing the runway. This file also picks where it stands at the other airfields. m.

import * as THREE from 'three';
import { toLines, toPolygon } from './hangars';
import { CLUBHOUSE } from './layout';
import { prismGeometry, type ColouredMeshBuilder } from './meshBuilder';
import type { RegionAirfield } from './regionAirfields';
import { hangarSpots, hangarStart } from './startPositions';
import { regionField, runwaysInUse, taxiPath } from './trafficRoutes';

type Point = [number, number];

/** Where a clubroom stands; `angle` turns the veranda from west, anticlockwise seen from above (rad). */
export interface Site { x: number; z: number; angle: number }

const SIZE = { depth: CLUBHOUSE.plot.sizeX, length: CLUBHOUSE.plot.sizeZ };

/** Height of the roof ridge above the ground, where the windsock pole stands. */
export const RIDGE_HEIGHT = CLUBHOUSE.storeyHeight * CLUBHOUSE.storeys + CLUBHOUSE.roofRise;

/** Add a clubroom. `place` moves it from the origin; its veranda then faces local -x. */
export function addClubroomMesh(b: ColouredMeshBuilder, place: THREE.Matrix4): void {
  const c = CLUBHOUSE;
  const wall = c.storeyHeight * c.storeys;
  const west = -SIZE.depth / 2;
  const at = (x: number, y: number, z: number) => place.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z));
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, colour: number) =>
    b.add(new THREE.BoxGeometry(sx, sy, sz), colour, at(x, y, z));
  box(0, wall / 2, 0, SIZE.depth, wall, SIZE.length, c.walls);
  b.add(prismGeometry(SIZE.length + 0.5, SIZE.depth + 0.5, c.roofRise).rotateY(Math.PI / 2), c.roof, at(0, wall, 0));
  for (let dz = -10; dz <= 10; dz += 4) {
    box(west - 0.05, 1.5, dz, 0.1, 1.3, 2.2, c.window);
    box(west - 0.05, c.storeyHeight + 1.6, dz, 0.1, 1.4, 2.8, c.window);
  }
  const vx = west - c.verandaDepth / 2;
  box(vx, 0.15, 0, c.verandaDepth, 0.3, SIZE.length, c.deck);
  for (let k = 0; k < c.verandaPosts; k++) {
    const z = -SIZE.length / 2 + 0.15 + (k * (SIZE.length - 0.3)) / (c.verandaPosts - 1);
    box(west - c.verandaDepth + 0.15, c.storeyHeight / 2, z, 0.15, c.storeyHeight, 0.15, c.trim);
  }
  box(vx, c.storeyHeight, 0, c.verandaDepth, 0.15, SIZE.length + 0.3, c.roof);
}

/** Points covering the building and veranda at a site. */
export function sitePoints(s: Site): Point[] {
  const [cos, sin] = [Math.cos(s.angle), Math.sin(s.angle)];
  const out: Point[] = [];
  const [x0, x1] = [-SIZE.depth / 2 - CLUBHOUSE.verandaDepth, SIZE.depth / 2];
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 6; j++) {
      const x = x0 + ((x1 - x0) * i) / 4;
      const z = SIZE.length * (j / 6 - 0.5);
      out.push([s.x + x * cos + z * sin, s.z - x * sin + z * cos]);
    }
  }
  return out;
}

/** Square to the nearest runway, veranda towards it. */
function facingRunway(strips: Point[][], x: number, z: number): number {
  let best = { d: Infinity, angle: 0 };
  for (const [p, q] of strips) {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const [ux, uz] = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
    const side = (x - p[0]) * -uz + (z - p[1]) * ux;
    const [tx, tz] = side > 0 ? [uz, -ux] : [-uz, ux]; // towards the runway
    const d = toLines([x, z], [[p, q]]);
    if (d < best.d) best = { d, angle: Math.atan2(tz, -tx) };
  }
  return best.angle;
}

/** Mike's choice: the clubroom takes the place of these mapped buildings (a point inside each). */
const CLUB_BUILDINGS: Record<string, Point[]> = {
  Moorabbin: [[-7846, -32134]], // just north of the control tower
  'Riddells Creek': [[-41039, -87108], [-41036, -87148]], // the two blocks become one
};

/** Swap chosen mapped buildings for one clubroom; other fields are returned unchanged. */
export function replaceWithClubroom(f: RegionAirfield): RegionAirfield {
  const old = (CLUB_BUILDINGS[f.name] ?? []).flatMap((at) => f.buildings.filter((b) => toPolygon(at, b.outline) === 0));
  if (!old.length) return f;
  const points = old.flatMap((b) => b.outline);
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const z = (Math.min(...zs) + Math.max(...zs)) / 2;
  const angle = facingRunway(f.runways.map((r): Point[] => [r.line[0], r.line[r.line.length - 1]]), x, z);
  return { ...f, buildings: f.buildings.filter((b) => !old.includes(b)), clubroom: { x, z, angle } };
}

/** The nearest clear ground to your starting hangar, with the veranda facing the runway. */
export function clubroomSite(f: RegionAirfield): Site | null {
  const you = hangarStart(f);
  if (!you?.door) return null;
  const field = regionField(f);
  const rad = (you.heading * Math.PI) / 180;
  // Your taxi corridor, the other aircraft's parking places and their ways to the runway.
  const corridor: Point[] = [[you.x, you.z], [you.x + Math.sin(rad) * 45, you.z - Math.cos(rad) * 45]];
  const spots: Point[] = [...field.stands, ...hangarSpots(f)];
  const paths = runwaysInUse(field, 0, 0).flatMap((end) => spots.map((p) => taxiPath(field, end, p)));
  const strips = field.runways.map((r): Point[] => [r.a, r.b]);

  const clear = (points: Point[]) => {
    const { minX, maxX, minZ, maxZ } = f.flat;
    return points.every((p) =>
      p[0] > minX && p[0] < maxX && p[1] > minZ && p[1] < maxZ &&
      f.buildings.every((b) => toPolygon(p, b.outline) > 6) &&
      f.aprons.every((a) => toPolygon(p, a) > 2) &&
      f.runways.every((r) => toLines(p, [r.line]) > r.width / 2 + 30) &&
      toLines(p, f.taxiways) > 10 &&
      toLines(p, [corridor]) > 12 &&
      toLines(p, paths) > 10 &&
      spots.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 14) &&
      Math.hypot(p[0] - you.x, p[1] - you.z) > 20);
  };

  for (let ring = 30; ring <= 300; ring += 10) {
    for (let k = 0; k < 36; k++) {
      const a = (k * Math.PI) / 18;
      const x = you.door.x + Math.sin(a) * ring;
      const z = you.door.z - Math.cos(a) * ring;
      const site = { x, z, angle: facingRunway(strips, x, z) };
      if (clear(sitePoints(site))) return site;
    }
  }
  return null;
}
