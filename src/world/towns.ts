// Towns, HMAS Cerberus and tall landmarks, for finding your way from the air.
// Built-up areas: (c) OpenStreetMap contributors, packed by scripts/build-region.mjs.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise';
import { getRegion, lonLatToSim, WIDE } from './region';
import { getAirfields } from './regionAirfields';
import { onRoad } from './roads';

export interface Places {
  cerberus: Array<[number, number]>;
  westHead: [number, number];
  malls?: Array<Array<[number, number]>>;
  bridges?: Array<{ name: string; height: number; ends: [[number, number], [number, number]] }>;
}

let urbanCells: Uint8Array | null = null;
let places: Places | null = null;
const N = Math.round((2 * WIDE.half) / WIDE.cell) + 1;

export function setTowns(urban: Uint8Array | null, p: Places | null): void {
  urbanCells = urban && urban.length === N * N ? urban : null;
  places = p;
}

export async function loadTowns(base: string): Promise<void> {
  try {
    const [u, p] = await Promise.all([fetch(`${base}urban.bin`), fetch(`${base}places.json`)]);
    if (!u.ok || !p.ok) throw new Error('missing');
    setTowns(new Uint8Array(await u.arrayBuffer()), (await p.json()) as Places);
  } catch (e) {
    console.warn('Towns not loaded:', e);
  }
}

/** 0 open country, 1 houses, 2 shops and industry. */
export function urbanAt(x: number, z: number): number {
  const i = Math.round((x + WIDE.half) / WIDE.cell);
  const j = Math.round((z + WIDE.half) / WIDE.cell);
  return urbanCells && i >= 0 && j >= 0 && i < N && j < N ? urbanCells[j * N + i] : 0;
}

/** The made-up township beside the aerodrome already covers this square, m. */
const TYABB = 1500;
/** Houses are only drawn within this distance, m; further out the ground colour shows the town. */
const HOUSE_RANGE = 6000;
const BLOCK = 3000;

export interface House {
  x: number;
  z: number;
  width: number;
  length: number;
  height: number;
  yaw: number;
  colour: number;
}

const ROOFS = [0xa4503c, 0x8c8f93, 0x6f7378, 0xb9a58a, 0xd5d2ca];
const SHEDS = [0xc9cbcd, 0xaeb4b8, 0x8f9aa3];

/** Buildings for one built-up cell: four houses, or two sheds, clear of roads and water. */
export function housesInCell(i: number, j: number): House[] {
  const kind = urbanCells?.[j * N + i] ?? 0;
  if (!kind) return [];
  const rng = mulberry32(j * N + i);
  const cx = i * WIDE.cell - WIDE.half;
  const cz = j * WIDE.cell - WIDE.half;
  const spots = kind === 1 ? [[-25, -25], [25, -25], [-25, 25], [25, 25]] : [[-22, 0], [22, 0]];
  const out: House[] = [];
  for (const [ox, oz] of spots) {
    const x = cx + ox + (rng() - 0.5) * 18;
    const z = cz + oz + (rng() - 0.5) * 18;
    const house: House = kind === 1
      ? { x, z, width: 9 + rng() * 4, length: 12 + rng() * 7, height: 3 + rng() * 2, yaw: Math.floor(rng() * 4) * (Math.PI / 2), colour: ROOFS[Math.floor(rng() * ROOFS.length)] }
      : { x, z, width: 18 + rng() * 12, length: 28 + rng() * 25, height: 5 + rng() * 4, yaw: Math.floor(rng() * 2) * (Math.PI / 2), colour: SHEDS[Math.floor(rng() * SHEDS.length)] };
    if (Math.max(Math.abs(x), Math.abs(z)) < TYABB || onRoad(x, z, house.length / 2) || getRegion()?.water(x, z)) continue;
    if (getAirfields().some((f) => x > f.flat.minX && x < f.flat.maxX && z > f.flat.minZ && z < f.flat.maxZ)) continue;
    out.push(house);
  }
  return out;
}

/** A unit house: walls 0..1 high with a hipped roof above; the instance colour tints both. */
function houseGeometry(): THREE.BufferGeometry {
  const walls = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
  const roof = new THREE.ConeGeometry(Math.SQRT1_2, 0.6, 4).rotateY(Math.PI / 4).translate(0, 1.3, 0).toNonIndexed();
  const shade = (g: THREE.BufferGeometry, v: number) =>
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count * 3).fill(v), 3));
  shade(walls, 1);
  shade(roof, 0.75);
  return mergeGeometries([walls, roof])!;
}

function houseMesh(houses: House[], geometry: THREE.BufferGeometry, material: THREE.Material, cx: number, cz: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, houses.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const colour = new THREE.Color();
  houses.forEach((h, k) => {
    const y = getRegion()!.height(h.x, h.z) - 0.3;
    q.setFromAxisAngle(up, h.yaw);
    m.compose(new THREE.Vector3(h.x - cx, y, h.z - cz), q, new THREE.Vector3(h.width, h.height, h.length));
    mesh.setMatrixAt(k, m);
    mesh.setColorAt(k, colour.setHex(h.colour));
  });
  mesh.computeBoundingSphere();
  return mesh;
}

/** A red-and-white lattice mast (drawn as a slim tapered tower). */
function mast(x: number, z: number, height: number): THREE.Group {
  const group = new THREE.Group();
  const bands = 7;
  for (let k = 0; k < bands; k++) {
    const r = (t: number) => height * 0.035 * (1 - 0.75 * t);
    const piece = new THREE.Mesh(
      new THREE.CylinderGeometry(r((k + 1) / bands), r(k / bands), height / bands, 4),
      new THREE.MeshLambertMaterial({ color: k % 2 ? 0xf2f2f2 : 0xc23b2e }),
    );
    piece.position.y = (k + 0.5) * (height / bands);
    group.add(piece);
  }
  group.position.set(x, getRegion()!.height(x, z), z);
  return group;
}

function inside(outline: Array<[number, number]>, x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ax, az] = outline[i];
    const [bx, bz] = outline[j];
    if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) hit = !hit;
  }
  return hit;
}

/** HMAS Cerberus: rows of red-brick barracks around a sealed parade ground. */
export function cerberusBlocks(outline: Array<[number, number]>): { houses: House[]; parade: [number, number] } {
  const cx = outline.reduce((s, p) => s + p[0], 0) / outline.length;
  const cz = outline.reduce((s, p) => s + p[1], 0) / outline.length;
  const houses: House[] = [];
  for (let row = -4; row <= 4; row++) {
    for (let col = -5; col <= 5; col++) {
      if (Math.abs(row) <= 1 && Math.abs(col) <= 1) continue; // parade ground
      const x = cx + col * 75;
      const z = cz + row * 60;
      if (!inside(outline, x, z) || getRegion()?.water(x, z) || onRoad(x, z, 25)) continue;
      houses.push({ x, z, width: 14, length: 55, height: 7, yaw: Math.PI / 2, colour: 0xb0563d });
    }
  }
  return { houses, parade: [cx, cz] };
}

export interface Towns {
  group: THREE.Group;
  /** Build the houses coming into range (one block a frame, to avoid stutter) and drop distant ones. */
  update(from: THREE.Vector3): void;
}

/** A shopping centre: its mapped outline raised into a flat-roofed block. */
function mall(outline: Array<[number, number]>): THREE.Mesh {
  const [x, z] = outline[0];
  const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p[0] - x, z - p[1])));
  const g = new THREE.ExtrudeGeometry(shape, { depth: 16, bevelEnabled: false }).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0xd9d4c8 }));
  mesh.position.set(x, getRegion()!.height(x, z), z);
  return mesh;
}

/** A bridge deck on piers, arched so it is highest in the middle; big ones get two towers. */
function bridge({ height, ends: [a, b] }: NonNullable<Places['bridges']>[number]): THREE.Group {
  const group = new THREE.Group();
  const region = getRegion()!;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const material = new THREE.MeshLambertMaterial({ color: 0xc8c6c0 });
  const at = (t: number) => new THREE.Vector3(
    a[0] + (b[0] - a[0]) * t,
    region.height(...a) * (1 - t) + region.height(...b) * t + 2 + height * Math.sin(Math.PI * t),
    a[1] + (b[1] - a[1]) * t,
  );
  const pieces = 24;
  for (let k = 0; k < pieces; k++) {
    const [p, q] = [at(k / pieces), at((k + 1) / pieces)];
    const deck = new THREE.Mesh(new THREE.BoxGeometry(height > 30 ? 36 : 14, 2.5, p.distanceTo(q) + 1), material);
    deck.position.copy(p).add(q).multiplyScalar(0.5);
    deck.lookAt(q);
    group.add(deck);
    if (k % 3 === 0 && k) {
      const foot = region.height(p.x, p.z) - 2;
      const pier = new THREE.Mesh(new THREE.BoxGeometry(6, p.y - foot, 6), material);
      pier.position.set(p.x, (p.y + foot) / 2, p.z);
      group.add(pier);
    }
  }
  if (height > 30 && len > 500) {
    for (const t of [0.4, 0.6]) {
      const p = at(t);
      const tower = new THREE.Mesh(new THREE.BoxGeometry(5, 48, 5), material);
      tower.position.set(p.x, p.y + 24, p.z);
      group.add(tower);
    }
  }
  return group;
}

/** Everything built: town houses, Cerberus, the gunnery range and the hilltop masts. */
export function createTowns(): Towns {
  const group = new THREE.Group();
  group.name = 'towns';
  const region = getRegion();
  if (!region) return { group, update: () => {} };
  const geometry = houseGeometry();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

  // Built-up cells, grouped into square blocks.
  const blocks = new Map<string, { cx: number; cz: number; cells: Array<[number, number]>; mesh?: THREE.InstancedMesh | null }>();
  if (urbanCells) {
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        if (!urbanCells[j * N + i]) continue;
        const bx = Math.floor((i * WIDE.cell - WIDE.half) / BLOCK);
        const bz = Math.floor((j * WIDE.cell - WIDE.half) / BLOCK);
        const key = `${bx},${bz}`;
        if (!blocks.has(key)) blocks.set(key, { cx: (bx + 0.5) * BLOCK, cz: (bz + 0.5) * BLOCK, cells: [] });
        blocks.get(key)!.cells.push([i, j]);
      }
    }
  }
  const update = (from: THREE.Vector3) => {
    let next: ReturnType<typeof blocks.get>;
    let nearest = HOUSE_RANGE;
    for (const block of blocks.values()) {
      const d = Math.hypot(block.cx - from.x, from.y, block.cz - from.z);
      if (block.mesh === undefined) {
        if (d < nearest) [next, nearest] = [block, d];
      } else if (d > HOUSE_RANGE + BLOCK) {
        // Well out of range: free the memory.
        if (block.mesh) {
          group.remove(block.mesh);
          block.mesh.dispose();
        }
        block.mesh = undefined;
      }
    }
    if (!next) return;
    const houses = next.cells.flatMap(([i, j]) => housesInCell(i, j));
    next.mesh = houses.length ? houseMesh(houses, geometry, material, next.cx, next.cz) : null;
    if (next.mesh) {
      next.mesh.position.set(next.cx, 0, next.cz);
      group.add(next.mesh);
    }
  };

  for (const outline of places?.malls ?? []) group.add(mall(outline));
  for (const b of places?.bridges ?? []) group.add(bridge(b));
  if (places) {
    const { houses, parade } = cerberusBlocks(places.cerberus);
    group.add(houseMesh(houses, geometry, material, 0, 0));
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(150, 110).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x66686b }));
    ground.position.set(parade[0], region.height(...parade) + 0.4, parade[1]);
    group.add(ground);
    // West Head range: a concrete gun shelter and a range mast on the point.
    const [wx, wz] = places.westHead;
    const bunker = new THREE.Mesh(new THREE.BoxGeometry(30, 8, 14), new THREE.MeshLambertMaterial({ color: 0xb9b6ab }));
    bunker.position.set(wx, region.height(wx, wz) + 4, wz);
    group.add(bunker, mast(wx + 30, wz, 35));
  }
  // Arthurs Seat summit mast, and the television masts on Mount Dandenong.
  group.add(mast(...lonLatToSim(144.9507, -38.3536), 55));
  for (const [lon, lat, h] of [[145.353, -37.8271, 130], [145.3555, -37.832, 110], [145.35, -37.834, 110]]) {
    group.add(mast(...lonLatToSim(lon, lat), h));
  }
  return { group, update };
}
