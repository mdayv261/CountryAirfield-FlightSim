// The other airfields in the region: Moorabbin, Tooradin and Phillip Island.
// Data: (c) OpenStreetMap contributors, packed by scripts/build-region.mjs.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FIELD_ELEVATION_M } from '../core/constants';
import { MARKERS, SURFACES } from './layout';
import { addClubroomMesh, clubroomSite, replaceWithClubroom, type Site } from './clubroom';
import { addHangarMesh, doorFace, hangarShape } from './hangars';
import { ColouredMeshBuilder } from './meshBuilder';
import { withKyneton } from './kyneton';
import { createAirportBuildings, type Airport } from './airports';
import { withKooWeeRup } from './kooWeeRup';
import { withGrassTaxiways } from './grassTaxiways';
import { smoothstep } from './noise';
import { runwayMarkings } from './runwayMarkings';
import { toLines, toPolygon } from './hangars';

type Point = [number, number];

export interface RegionAirfield {
  name: string;
  /** Ground level, m above sea level. */
  elevation: number;
  flat: { minX: number; maxX: number; minZ: number; maxZ: number };
  runways: Array<{ ref: string; surface: 'grass' | 'sealed'; width: number; line: Point[] }>;
  taxiways: Point[][];
  /** Set for Melbourne and Essendon: sealed pavement, terminals and parked jets. */
  airport?: Airport;
  aprons: Point[][];
  buildings: Array<{ height: number; outline: Point[] }>;
  tower: Point | null;
  /** Where the other aircraft park, if not on the first apron's middle. */
  stands?: Point[];
  /** Surfaces with their own tyre friction (others roll like grass). */
  clubroom?: Site;
  paved?: { concreteAprons: boolean; gravelTaxiways: boolean };
}

/** Ground around a field eases from level back to its true height over this distance, m. */
const BLEND = 400;

let current: RegionAirfield[] = [];
export const getAirfields = () => current;
export const setAirfields = (fields: RegionAirfield[]) => {
  current = fields;
};

export async function loadAirfields(url: string): Promise<RegionAirfield[]> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status}`);
    return prepareAirfields((await res.json()) as RegionAirfield[]);
  } catch (e) {
    console.warn('Airfields not loaded:', e);
    return [];
  }
}

/** Room levelled beyond the outermost apron or building, m. */
const MARGIN = 30;

/**
 * The loaded fields, ready to use: Kyneton as Mike describes it, and each field's level area
 * grown to take in all its aprons and buildings (some lay on sloping ground, which hid them).
 */
export function prepareAirfields(fields: RegionAirfield[]): RegionAirfield[] {
  const levelled = withKooWeeRup(withKyneton(fields)).map((f) => {
    const points = [...f.aprons.flat(), ...[...f.buildings, ...(f.airport?.terminals ?? [])].flatMap((b) => b.outline)];
    const xs = points.map((p) => p[0]);
    const zs = points.map((p) => p[1]);
    const { minX, maxX, minZ, maxZ } = f.flat;
    const flat = {
      minX: Math.min(minX, ...xs.map((x) => x - MARGIN)),
      maxX: Math.max(maxX, ...xs.map((x) => x + MARGIN)),
      minZ: Math.min(minZ, ...zs.map((z) => z - MARGIN)),
      maxZ: Math.max(maxZ, ...zs.map((z) => z + MARGIN)),
    };
    return { ...f, flat };
  });
  // A clubroom like Tyabb's at every field that has buildings.
  return levelled.map(replaceWithClubroom).map(standardGrass).map((f): RegionAirfield => (f.clubroom || f.airport ? f : { ...f, clubroom: clubroomSite(f) ?? undefined }))
    // Last, so that drawing taxiways does not move any building.
    .map(withGrassTaxiways);
}

/**
 * Level the ground under an airfield so aircraft can land on it. `h` is the true height
 * relative to Tyabb; inside the field it becomes the field's own level.
 */
export function levelForAirfields(x: number, z: number, h: number): number {
  for (const { flat: r, elevation } of current) {
    const d = Math.hypot(Math.max(r.minX - x, 0, x - r.maxX), Math.max(r.minZ - z, 0, z - r.maxZ));
    if (d < BLEND) return h + (elevation - FIELD_ELEVATION_M - h) * (1 - smoothstep(0, BLEND, d));
  }
  return h;
}

/** True on a sealed runway of one of these fields (for tyre friction). */
export function onSealedRunway(x: number, z: number): boolean {
  return current.some((f) => f.runways.some((r) => r.surface === 'sealed' && r.line.some((b, k) => {
    if (!k) return false;
    const [x0, z0] = r.line[k - 1];
    const dx = b[0] - x0;
    const dz = b[1] - z0;
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - x0 - t * dx, z - z0 - t * dz) <= r.width / 2;
  })));
}

/** Friction surface of a field's concrete apron or gravel taxiway, if the point is on one. */
export function regionPavement(x: number, z: number): 'asphalt' | 'gravel' | null {
  for (const f of current) {
    if (f.airport) {
      const on = f.aprons.some((a) => toPolygon([x, z], a) === 0) || toLines([x, z], f.taxiways) <= f.airport.taxiwayWidth / 2;
      if (on) return 'asphalt';
    }
    if (!f.paved) continue;
    if (f.paved.concreteAprons && f.aprons.some((a) => toPolygon([x, z], a) === 0)) return 'asphalt';
    const onTaxiway = f.taxiways.some((t) => t.length > 1 && toPolygon([x, z], [...t, ...[...t].reverse()]) <= 4);
    if (f.paved.gravelTaxiways && onTaxiway) return 'gravel';
  }
  return null;
}

function standardGrass(f: RegionAirfield): RegionAirfield {
  return { ...f, runways: f.runways.map((r) => (r.surface === 'grass' ? { ...r, width: GRASS_WIDTH } : r)) };
}

/** All grass strips are this wide (Mike). */
export const GRASS_WIDTH = 18;
/** Mowing stripes along a grass strip, about 2 m each, alternately light and dark. */
const STRIPES = 8;

/** The half of a grass strip's stripes that take one of the two shades (0 or 1). */
function stripes(line: Point[], width: number, y: number, shade: number): THREE.BufferGeometry[] {
  const w = width / STRIPES;
  return Array.from({ length: STRIPES / 2 }, (_, k) => {
    const off = (2 * k + shade + 0.5) * w - width / 2;
    return line.slice(1).flatMap((b, i) => {
      const a = line[i];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [nx, nz] = [(-(b[1] - a[1]) / len) * off, ((b[0] - a[0]) / len) * off];
      return strip([[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz]], w, y);
    });
  }).flat();
}

/** A flat strip along a line, at height y. */
function strip(line: Point[], width: number, y: number): THREE.BufferGeometry[] {
  return line.slice(1).map((b, k) => {
    const a = line[k];
    const g = new THREE.PlaneGeometry(width, Math.hypot(b[0] - a[0], b[1] - a[1]));
    g.rotateX(-Math.PI / 2);
    g.rotateY(Math.atan2(b[0] - a[0], b[1] - a[1]));
    g.translate((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2);
    return g.toNonIndexed();
  });
}

/** A flat polygon (apron) at height y, or a building of `height` standing on y. */
function block(outline: Point[], y: number, height = 0): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = height ? new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }) : new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g.index ? g.toNonIndexed() : g;
}

function add(group: THREE.Group, geoms: THREE.BufferGeometry[], colour: number): void {
  if (!geoms.length) return;
  const mesh = new THREE.Mesh(mergeGeometries(geoms)!, new THREE.MeshLambertMaterial({ color: colour }));
  mesh.receiveShadow = true;
  group.add(mesh);
}

/** Runways, taxiways, aprons, markers and buildings; a plain raised runway from far away. */
export function createRegionAirfields(): THREE.Group {
  const all = new THREE.Group();
  all.name = 'region-airfields';
  for (const f of current) {
    const y = f.elevation - FIELD_ELEVATION_M;
    const cx = (f.flat.minX + f.flat.maxX) / 2;
    const cz = (f.flat.minZ + f.flat.maxZ) / 2;
    const near = new THREE.Group();
    const far = new THREE.Group();
    const runways = (kind: 'grass' | 'sealed', lift: number) =>
      f.runways.filter((r) => r.surface === kind).flatMap((r) => strip(r.line, r.width, y + lift));

    add(near, f.aprons.map((a) => block(a, y + 0.04)), f.paved?.concreteAprons ? SURFACES.concrete : SURFACES.apron);
    add(near, f.taxiways.flatMap((t) => strip(t, f.airport?.taxiwayWidth ?? 8, y + 0.06)), f.airport ? SURFACES.road : SURFACES.taxiway);
    for (const [shade, colour] of [SURFACES.grassLight, SURFACES.grassDark].entries()) {
      // A hair's height between crossing strips stops them flickering.
      add(near, f.runways.filter((r) => r.surface === 'grass').flatMap((r, i) => stripes(r.line, r.width, y + 0.08 + i * 0.004, shade)), colour);
    }
    add(near, runways('sealed', 0.1), SURFACES.asphalt);

    const marks: THREE.BufferGeometry[] = [];
    for (const r of f.runways) {
      const [a, b] = [r.line[0], r.line[r.line.length - 1]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      if (r.surface !== 'sealed') {
        // White edge cones, which are what make a grass strip visible from the air.
        for (let s = 0; s <= len; s += MARKERS.coneSpacing) {
          for (const side of [-1, 1]) {
            const off = side * (r.width / 2 + 1);
            const cone = new THREE.ConeGeometry(MARKERS.cone.baseRadius * 2, MARKERS.cone.height * 1.5, 6);
            cone.translate(a[0] + ux * s - uz * off, y + MARKERS.cone.height * 0.75, a[1] + uz * s + ux * off);
            marks.push(cone.toNonIndexed());
          }
        }
      }
    }
    add(near, marks, MARKERS.colour);
    // Threshold lines, piano keys, runway numbers and centrelines on the sealed runways.
    add(near, runwayMarkings(f.runways).flatMap((m) => strip([m.a, m.b], m.width, y + 0.14)), SURFACES.marking);

    // Hangar-sized buildings by the apron get the hangar style; offices and sheds stay plain.
    const hangars = new ColouredMeshBuilder();
    const walls: THREE.BufferGeometry[] = [];
    let count = 0;
    for (const b of f.buildings) {
      const shape = hangarShape(f, b.outline);
      if (shape) addHangarMesh(hangars, shape, y, b.height, doorFace(f, b.outline, shape), count++);
      else walls.push(block(b.outline, y, b.height));
    }
    if (count) {
      const mesh = new THREE.Mesh(hangars.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
      mesh.receiveShadow = true;
      near.add(mesh);
    }
    if (f.airport) near.add(...createAirportBuildings(f.airport, f.tower, y));
    else if (f.tower) {
      const [x, z] = f.tower;
      walls.push(new THREE.BoxGeometry(5, 14, 5).translate(x, y + 7, z).toNonIndexed());
      walls.push(new THREE.BoxGeometry(9, 4, 9).translate(x, y + 16, z).toNonIndexed());
    }
    add(near, walls, 0xc9c5bb);
    if (f.clubroom) {
      const club = new ColouredMeshBuilder();
      const { x, z, angle } = f.clubroom;
      addClubroomMesh(club, new THREE.Matrix4().makeRotationY(angle).setPosition(x, y, z));
      const mesh = new THREE.Mesh(club.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
      mesh.receiveShadow = true;
      near.add(mesh);
    }

    // Far away the coarser terrain can stand a little above the true level, so lift the strips.
    add(far, runways('grass', 5), SURFACES.grassLight);
    add(far, runways('sealed', 4), SURFACES.asphalt);

    const lod = new THREE.LOD();
    lod.position.set(cx, 0, cz);
    for (const [g, from] of [[near, 0], [far, 17000]] as const) {
      for (const child of g.children) {
        // Instanced jets are placed by their own matrices, so move the mesh rather than its shape.
        if (child instanceof THREE.InstancedMesh) child.position.set(-cx, 0, -cz);
        else (child as THREE.Mesh).geometry.translate(-cx, 0, -cz);
      }
      lod.addLevel(g, from);
    }
    all.add(lod);
  }
  return all;
}
