import * as THREE from 'three';
import { APRONS, HELIPAD_RECT, MARKERS, QUARRY, RUNWAYS, SURFACES, TAXIWAYS, segments, type GroundRect, type Segment } from './layout';
import { prismGeometry } from './meshBuilder';
import { mulberry32 } from './noise';
import { ROADS } from './tyabb';

/**
 * A flat ground surface (runway, taxiway, apron) made of square patches, each with its own
 * colour. The patches give gravel a speckled look and grass its mowing stripes without
 * any textures. colourOf(i, j) receives the patch column (across X) and row (along Z).
 */
function createSurface(
  rect: GroundRect,
  name: string,
  colourOf: (i: number, j: number) => THREE.Color,
  lift = RUNWAYS.surfaceLift,
): THREE.Mesh {
  const nx = Math.max(1, Math.round(rect.sizeX / SURFACES.patch));
  const nz = Math.max(1, Math.round(rect.sizeZ / SURFACES.patch));
  const dx = rect.sizeX / nx;
  const dz = rect.sizeZ / nz;
  const x0 = rect.cx - rect.sizeX / 2;
  const z0 = rect.cz - rect.sizeZ / 2;
  const y = lift;
  const positions = new Float32Array(nx * nz * 18);
  const colours = new Float32Array(nx * nz * 18);
  let k = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const xa = x0 + i * dx, xb = xa + dx;
      const za = z0 + j * dz, zb = za + dz;
      // Two triangles, anticlockwise seen from above (normal +Y).
      positions.set([xa, y, za, xa, y, zb, xb, y, za, xb, y, za, xa, y, zb, xb, y, zb], k * 18);
      const c = colourOf(i, j);
      for (let v = 0; v < 6; v++) colours.set([c.r, c.g, c.b], k * 18 + v * 3);
      k++;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, surfaceMaterial);
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

const surfaceMaterial = new THREE.MeshLambertMaterial({
  vertexColors: true,
  // Pull the surfaces slightly towards the camera in the depth test so they never
  // flicker against the terrain underneath at long range.
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
});

/** Speckled colour: base colour with a small random brightness change per patch. */
function speckled(base: number, rng: () => number): () => THREE.Color {
  return () => new THREE.Color(base).multiplyScalar(1 + (rng() * 2 - 1) * SURFACES.jitter);
}

/** A ribbon of pavement along segments, with round joints, as one mesh. */
function createRibbon(list: Segment[], name: string, colour: number, y: number): THREE.Mesh {
  const pos: number[] = [];
  for (const s of list) {
    const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1;
    const nx = (-(s.z1 - s.z0) / len) * (s.width / 2);
    const nz = ((s.x1 - s.x0) / len) * (s.width / 2);
    const a = [s.x0 + nx, y, s.z0 + nz], b = [s.x0 - nx, y, s.z0 - nz];
    const c = [s.x1 + nx, y, s.z1 + nz], d = [s.x1 - nx, y, s.z1 - nz];
    pos.push(...a, ...c, ...b, ...b, ...c, ...d);
    for (const [x, z] of [[s.x0, s.z0], [s.x1, s.z1]]) {
      for (let k = 0; k < 8; k++) {
        const p = (k / 8) * Math.PI * 2, q = ((k + 1) / 8) * Math.PI * 2, r = s.width / 2;
        pos.push(x, y, z, x + r * Math.cos(q), y, z + r * Math.sin(q), x + r * Math.cos(p), y, z + r * Math.sin(p));
      }
    }
  }
  return flatMesh(pos, name, colour);
}

function flatMesh(pos: number[], name: string, colour: number): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({
    color: colour, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  }));
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

/** Seven-segment strokes (a top, b upper right, c lower right, d bottom, e, f, g middle). */
const DIGITS: Record<string, string> = { '1': 'bc', '3': 'abcdg', '5': 'afgcd', '7': 'abc' };

/** Runway 17/35 paint: threshold bars, designators and dashed centreline. */
function createMarkings(): THREE.Mesh {
  const pos: number[] = [];
  const y = RUNWAYS.surfaceLift + 0.015;
  const half = RUNWAYS.length / 2;
  const quad = (x0: number, z0: number, x1: number, z1: number) => {
    pos.push(x0, y, z0, x0, y, z1, x1, y, z0, x1, y, z0, x0, y, z1, x1, y, z1);
  };
  // end +1 = south (runway 35, heading north); -1 = north (runway 17, heading south).
  for (const [end, name] of [[1, '35'], [-1, '17']] as const) {
    // u is metres to the landing pilot's right, v is metres in from the threshold.
    const box = (u0: number, v0: number, u1: number, v1: number) => {
      const wide = RUNWAYS.main.sizeX / 10; // paint was laid out for a 10 m runway
      const [xa, xb] = [u0 * end * wide, u1 * end * wide].sort((p, q) => p - q);
      const [za, zb] = [end * (half - v0), end * (half - v1)].sort((p, q) => p - q);
      quad(xa, za, xb, zb);
    };
    for (let k = 0; k < 6; k++) {
      const u = -4.2 + k * 1.5 + (k > 2 ? 0.2 : 0);
      box(u, 3, u + 0.8, 23);
    }
    [...name].forEach((ch, i) => {
      const u = i === 0 ? -3.6 : 0.8;
      const w = 2.8, h = 9, t = 0.6, v = 29;
      const strokes: Record<string, [number, number, number, number]> = {
        a: [0, h - t, w, h], b: [w - t, h / 2, w, h], c: [w - t, 0, w, h / 2], d: [0, 0, w, t],
        e: [0, 0, t, h / 2], f: [0, h / 2, t, h], g: [0, h / 2 - t / 2, w, h / 2 + t / 2],
      };
      for (const s of DIGITS[ch]) {
        const [a, b, c, d] = strokes[s];
        box(u + a, v + b, u + c, v + d);
      }
    });
  }
  for (let z = -half + 50; z <= half - 80; z += 50) quad(-0.15, z, 0.15, z + 30);
  return flatMesh(pos, 'runway-markings', SURFACES.marking);
}

/** Positions of the edge cones: both edges of both runways, every MARKERS.coneSpacing m. */
export function conePositions(): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const { main, cross } = RUNWAYS;
  for (let z = -main.sizeZ / 2; z <= main.sizeZ / 2; z += MARKERS.coneSpacing) {
    for (const side of [-1, 1]) {
      // Leave the gap where 08/26 joins on the west side.
      if (side < 0 && Math.abs(z - cross.cz) <= cross.sizeZ / 2 + MARKERS.coneSpacing / 4) continue;
      // West cones stand outside the grass strip, not between it and the sealed runway.
      const edge = side < 0 ? RUNWAYS.side.cx - RUNWAYS.side.sizeX / 2 : main.sizeX / 2;
      out.push(new THREE.Vector3(edge + side * MARKERS.coneOffset, 0, z));
    }
  }
  const west = cross.cx - cross.sizeX / 2;
  // Stop short of 17/35 and its grass strip, so no cone stands on or close to them.
  const east = RUNWAYS.side.cx - RUNWAYS.side.sizeX / 2 - MARKERS.coneOffset;
  for (let x = west; x <= east; x += MARKERS.coneSpacing) {
    for (const side of [-1, 1]) {
      out.push(new THREE.Vector3(x, 0, cross.cz + side * (cross.sizeZ / 2 + MARKERS.coneOffset)));
    }
  }
  return out;
}

/** White gable markers across each end of grass runway 08/26. */
export function gablePositions(): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const { cross } = RUNWAYS;
  const n = MARKERS.gablesPerThreshold;
  const usable = cross.sizeZ - MARKERS.gable.length;
  for (const end of [-1, 1]) {
    for (let k = 0; k < n; k++) {
      out.push(new THREE.Vector3(cross.cx + end * (cross.sizeX / 2 - MARKERS.gable.width), 0, cross.cz - usable / 2 + (usable * k) / (n - 1)));
    }
  }
  return out;
}

/** Runways, taxiways, aprons, helipad, roads and markers. */
export function createAirfield(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'airfield';
  const rng = mulberry32(SURFACES.seed);

  group.add(createSurface(RUNWAYS.pavement, 'runway-sealed', speckled(SURFACES.asphalt, rng)));
  RUNWAYS.shoulders.forEach((s, k) =>
    group.add(createSurface(s, `runway-shoulder-${k}`, speckled(SURFACES.shoulder, rng), RUNWAYS.surfaceLift - 0.003)),
  );
  const light = new THREE.Color(SURFACES.grassLight);
  const dark = new THREE.Color(SURFACES.grassDark);
  group.add(
    createSurface(RUNWAYS.cross, 'runway-grass', (_i, j) =>
      (j % 2 === 0 ? light : dark).clone().multiplyScalar(1 + (rng() * 2 - 1) * SURFACES.jitter * 0.5),
    ),
  );
  group.add(
    createSurface(RUNWAYS.side, 'runway-grass-west', (i) =>
      (i % 2 === 0 ? light : dark).clone().multiplyScalar(1 + (rng() * 2 - 1) * SURFACES.jitter * 0.5),
      RUNWAYS.surfaceLift - 0.005, // just under 08/26 where the two cross
    ),
  );
  group.add(createMarkings());
  APRONS.forEach((a, k) => group.add(createSurface(a, `apron-${k}`, speckled(SURFACES.apron, rng), 0.04)));
  group.add(createSurface(HELIPAD_RECT, 'helipad', speckled(SURFACES.concrete, rng), 0.043));
  group.add(createSurface(QUARRY, 'quarry', speckled(SURFACES.quarry, rng), 0.02));
  group.add(createRibbon(TAXIWAYS, 'taxiways', SURFACES.taxiway, 0.03));
  group.add(createRibbon(ROADS.flatMap((r) => segments(r.line, r.width)), 'roads', SURFACES.road, 0.035));

  const white = new THREE.MeshLambertMaterial({ color: MARKERS.colour });

  const { height, baseRadius, radialSegments } = MARKERS.cone;
  const coneGeom = new THREE.ConeGeometry(baseRadius, height, radialSegments);
  coneGeom.translate(0, height / 2, 0); // base on the ground
  const cones = conePositions();
  const coneMesh = new THREE.InstancedMesh(coneGeom, white, cones.length);
  const m = new THREE.Matrix4();
  cones.forEach((p, k) => coneMesh.setMatrixAt(k, m.makeTranslation(p.x, RUNWAYS.surfaceLift, p.z)));
  coneMesh.name = 'edge-cones';
  coneMesh.castShadow = true;
  coneMesh.computeBoundingSphere();
  group.add(coneMesh);

  const { length, width, height: gh } = MARKERS.gable;
  const gables = gablePositions();
  const gableGeom = prismGeometry(length, width, gh).rotateY(Math.PI / 2);
  const gableMesh = new THREE.InstancedMesh(gableGeom, white, gables.length);
  gables.forEach((p, k) => gableMesh.setMatrixAt(k, m.makeTranslation(p.x, RUNWAYS.surfaceLift, p.z)));
  gableMesh.name = 'threshold-markers';
  gableMesh.castShadow = true;
  gableMesh.computeBoundingSphere();
  group.add(gableMesh);

  return group;
}
