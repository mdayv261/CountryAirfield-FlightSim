// One style of hangar for every airfield: walls, a pitched roof with the ridge along the long
// side, and four main doors on one face. Sim axes: +x east, +z south, m.

import * as THREE from 'three';
import { HANGAR } from './layout';
import { prismGeometry, type ColouredMeshBuilder } from './meshBuilder';
import type { RegionAirfield } from './regionAirfields';

type Point = [number, number];

export const DOORS = 4;
/** Footprints smaller than this, or too irregular, stay as plain buildings. */
const MIN_LENGTH = 12;
const MIN_WIDTH = 10;
const MIN_FILL = 0.75;
/** A hangar stands this close to an apron or taxiway (or to a runway if there is neither). */
const NEAR_APRON = 60;
const NEAR_RUNWAY = 150;

/** A rectangle on the ground; `angle` turns its long side from +x towards +z. */
export interface Shape { cx: number; cz: number; length: number; width: number; angle: number }

/** The face the doors are on: its middle, the compass heading out of it, and its width. */
export interface Face { x: number; z: number; heading: number; span: number }

export function toSegment([x, z]: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
}

function inside([x, z]: Point, poly: Point[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

/** Distance from a point to a polygon (0 inside it). */
export function toPolygon(p: Point, poly: Point[]): number {
  return inside(p, poly) ? 0 : Math.min(...poly.map((a, i) => toSegment(p, a, poly[(i + 1) % poly.length])));
}

export const toLines = (p: Point, lines: Point[][]) =>
  Math.min(Infinity, ...lines.flatMap((l) => l.slice(1).map((b, k) => toSegment(p, l[k], b))));

/** The rectangle of a mapped building, lined up with its longest wall. */
function rectangle(outline: Point[]): Shape & { fill: number } {
  let best = 0;
  let angle = 0;
  let area = 0;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (n > best) [best, angle] = [n, Math.atan2(b[1] - a[1], b[0] - a[0])];
    area += a[0] * b[1] - b[0] * a[1];
  });
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const us = outline.map(([x, z]) => x * c + z * s);
  const vs = outline.map(([x, z]) => z * c - x * s);
  const u = (Math.min(...us) + Math.max(...us)) / 2;
  const v = (Math.min(...vs) + Math.max(...vs)) / 2;
  let length = Math.max(...us) - Math.min(...us);
  let width = Math.max(...vs) - Math.min(...vs);
  const fill = Math.abs(area) / 2 / (length * width || 1);
  if (width > length) [length, width, angle] = [width, length, angle + Math.PI / 2];
  return { cx: u * c - v * s, cz: u * s + v * c, length, width, angle, fill };
}

/** The hangar standing on a mapped building, or null if it is an office, shed or odd shape. */
export function hangarShape(f: RegionAirfield, outline: Point[]): Shape | null {
  const r = rectangle(outline);
  if (r.fill < MIN_FILL || r.length < MIN_LENGTH - 0.5 || r.width < MIN_WIDTH - 0.5) return null;
  const paved = [...f.taxiways, ...f.aprons.map((a) => [...a, a[0]])];
  const corners: Point[] = [[r.cx, r.cz], ...outline];
  const near = paved.length
    ? corners.some((p) => toLines(p, paved) < NEAR_APRON)
    : corners.some((p) => toLines(p, f.runways.map((q) => q.line)) < NEAR_RUNWAY);
  return near ? r : null;
}

/**
 * Doors go on the long side (any side if nearly square) facing the apron, not another wall.
 * At Essendon the row along the apron opens onto it from the end walls, so any side will do there.
 */
export function doorFace(f: RegionAirfield, outline: Point[], r: Shape): Face {
  const [c, s] = [Math.cos(r.angle), Math.sin(r.angle)];
  const side = (nx: number, nz: number, depth: number, span: number) => ({
    x: r.cx + (nx * depth) / 2, z: r.cz + (nz * depth) / 2, span,
    heading: ((Math.atan2(nx, -nz) * 180) / Math.PI + 360) % 360, out: [nx, nz],
  });
  const faces = [side(-s, c, r.width, r.length), side(s, -c, r.width, r.length)];
  if (r.length / r.width < 1.25 || f.name === 'Essendon') faces.push(side(c, s, r.length, r.width), side(-c, -s, r.length, r.width));
  const paved = [...f.taxiways, ...f.aprons.map((a) => [...a, a[0]])];
  const lines = paved.length ? paved : f.runways.map((q) => q.line);
  const scored = faces.map((face) => {
    const ahead: Point = [face.x + face.out[0] * 12, face.z + face.out[1] * 12];
    // Room to stand in front: clear of other walls and well back from the runways.
    const blocked = f.buildings.some((o) => o.outline !== outline && toPolygon(ahead, o.outline) < 4)
      || f.runways.some((q) => toLines([face.x + face.out[0] * 14, face.z + face.out[1] * 14], [q.line]) < q.width / 2 + 25);
    const apron = f.aprons.some((a) => toPolygon(ahead, a) === 0) ? 0 : toLines(ahead, lines);
    return { face, score: (blocked ? 1e6 : 0) + apron };
  });
  const { out: _out, ...face } = scored.reduce((b, q) => (q.score < b.score ? q : b)).face;
  return face;
}

/** Add one hangar standing at height y. `face` picks which wall gets the doors. */
export function addHangarMesh(b: ColouredMeshBuilder, r: Shape, y: number, wall: number, face: Face, k: number): void {
  const turn = new THREE.Matrix4().makeRotationY(-r.angle).setPosition(r.cx, y, r.cz);
  const at = (x: number, h: number, z: number) => turn.clone().multiply(new THREE.Matrix4().makeTranslation(x, h, z));
  b.add(new THREE.BoxGeometry(r.length, wall, r.width), HANGAR.walls[k % HANGAR.walls.length], at(0, wall / 2, 0));
  b.add(prismGeometry(r.length + 0.5, r.width + 0.5, HANGAR.ridgeRise), HANGAR.roofs[k % HANGAR.roofs.length], at(0, wall, 0));
  const bay = face.span / DOORS;
  const rad = (face.heading * Math.PI) / 180;
  const doors = new THREE.Matrix4().makeRotationY(-rad).setPosition(face.x, y, face.z);
  for (let i = 0; i < DOORS; i++) {
    const m = doors.clone().multiply(new THREE.Matrix4().makeTranslation(-face.span / 2 + bay * (i + 0.5), wall * 0.42, -0.05));
    b.add(new THREE.BoxGeometry(bay * 0.82, wall * 0.84, 0.2), HANGAR.door, m);
  }
}
