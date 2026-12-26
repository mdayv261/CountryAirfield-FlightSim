// Main roads, highways and freeways out to 60 km, laid on the terrain for navigation.
// Data: (c) OpenStreetMap contributors, packed by scripts/build-region.mjs.
import * as THREE from 'three';
import { ROAD_STYLE } from './layout';

export interface Road {
  /** 0 freeway, 1 highway, 2 secondary road, 3 slip lane, 4 connector road, 5 river, 6 race circuit, 7 horse track. */
  cls: number;
  line: Array<[number, number]>;
}

/** Ground height of the drawn surface at (x, z). */
export type Surface = (x: number, z: number) => number;

export function parseRoads(data: ArrayBuffer, unit = 2): Road[] {
  const view = new DataView(data);
  const roads: Road[] = [];
  let o = 4;
  for (let r = 0; r < view.getUint32(0, true); r++) {
    const cls = view.getUint8(o);
    const n = view.getUint16(o + 2, true);
    o += 4;
    const line: Road['line'] = [];
    for (let i = 0; i < n; i++, o += 4) line.push([unit * view.getInt16(o, true), unit * view.getInt16(o + 2, true)]);
    roads.push({ cls, line });
  }
  return roads;
}

let current: Road[] = [];
let index = new Map<string, Array<[number, number, number, number, number]>>();
const BUCKET = 200;

export const getRoads = () => current;
export function setRoads(roads: Road[]): void {
  current = roads;
  index = new Map();
  for (const { cls, line } of roads) {
    for (let k = 1; k < line.length; k++) {
      const [x0, z0] = line[k - 1];
      const [x1, z1] = line[k];
      for (let i = Math.floor((Math.min(x0, x1) - 20) / BUCKET); i <= Math.floor((Math.max(x0, x1) + 20) / BUCKET); i++) {
        for (let j = Math.floor((Math.min(z0, z1) - 20) / BUCKET); j <= Math.floor((Math.max(z0, z1) + 20) / BUCKET); j++) {
          const key = `${i},${j}`;
          if (!index.has(key)) index.set(key, []);
          index.get(key)!.push([x0, z0, x1, z1, ROAD_STYLE.width[cls]]);
        }
      }
    }
  }
}

/** True within `margin` metres of a road's edge (used to keep trees off the roads). */
export function onRoad(x: number, z: number, margin: number): boolean {
  const near = index.get(`${Math.floor(x / BUCKET)},${Math.floor(z / BUCKET)}`) ?? [];
  return near.some(([x0, z0, x1, z1, width]) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - x0 - t * dx, z - z0 - t * dz) < width / 2 + margin;
  });
}

let outer: Road[] = [];
/** Freeways and highways beyond the 60 km square. */
export const getOuterRoads = () => outer;
export const setOuterRoads = (roads: Road[]) => {
  outer = roads;
};

export async function loadRoads(url: string, unit = 2): Promise<Road[]> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status}`);
    return parseRoads(await res.arrayBuffer(), unit);
  } catch (e) {
    console.warn('Roads not loaded:', e);
    return [];
  }
}

/**
 * Add points to a line wherever it crosses a triangle edge of a terrain grid with spacing
 * `cell` (the grid lines and the diagonals), so the road follows the ground without sinking in.
 */
export function splitOnGrid(line: Road['line'], cell: number): Road['line'] {
  const out: Road['line'] = [line[0]];
  for (let k = 1; k < line.length; k++) {
    const [x0, z0] = line[k - 1];
    const [x1, z1] = line[k];
    const cuts: number[] = [];
    for (const [a, b] of [[x0, x1], [z0, z1], [x0 + z0, x1 + z1]]) {
      for (let g = Math.floor(Math.min(a, b) / cell) + 1; g * cell < Math.max(a, b); g++) cuts.push((g * cell - a) / (b - a));
    }
    cuts.sort((p, q) => p - q);
    let last = 0;
    for (const t of cuts) {
      if (t - last < 1e-6 || t > 1 - 1e-6) continue;
      out.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
      last = t;
    }
    out.push([x1, z1]);
  }
  return out;
}

/** Flat-shaded strips of road, positioned relative to (cx, cz). */
export class RoadStrips {
  private readonly positions: number[] = [];
  private readonly colours: number[] = [];
  private readonly index: number[] = [];

  constructor(private readonly cx: number, private readonly cz: number) {}

  /** One straight piece of road from a to b. */
  add(a: [number, number], b: [number, number], cls: number, surface: Surface, lift: number, widen: number): void {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.01) return;
    const half = (ROAD_STYLE.width[cls] * widen) / 2;
    // Unit vector to the right of travel; the ends overlap a little to close the joints.
    const ux = (b[0] - a[0]) / len;
    const uz = (b[1] - a[1]) / len;
    const lap = Math.min(half / 2, len / 2);
    const colour = new THREE.Color(ROAD_STYLE.colour[cls]);
    const first = this.positions.length / 3;
    for (const [px, pz] of [[a[0] - ux * lap, a[1] - uz * lap], [b[0] + ux * lap, b[1] + uz * lap]]) {
      for (const side of [-1, 1]) {
        const x = px - uz * half * side;
        const z = pz + ux * half * side;
        this.positions.push(x - this.cx, surface(x, z) + lift, z - this.cz);
        this.colours.push(colour.r, colour.g, colour.b);
      }
    }
    // Wound so the face points up.
    this.index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
  }

  mesh(material: THREE.Material): THREE.Mesh | null {
    if (!this.index.length) return null;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
    geom.setIndex(this.index);
    geom.computeVertexNormals();
    geom.computeBoundingSphere();
    const mesh = new THREE.Mesh(geom, material);
    mesh.name = 'roads-region';
    mesh.receiveShadow = true;
    return mesh;
  }
}
