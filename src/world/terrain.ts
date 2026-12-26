import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DAM, TERRAIN } from './layout';
import { fbm, mulberry32, smoothstep, valueNoise } from './noise';
import { ROAD_STYLE } from './layout';
import { getRegion, INNER, OUTER, WIDE, type Region } from './region';
import { urbanAt } from './towns';
import { getOuterRoads, getRoads, RoadStrips, splitOnGrid, type Road, type Surface } from './roads';

/**
 * Distance from (x, z) to the nearest point of an axis-aligned rectangle (0 inside it).
 * Used to fade hills in with distance from the airfield.
 */
function distanceOutsideRect(
  x: number,
  z: number,
  r: { minX: number; maxX: number; minZ: number; maxZ: number },
): number {
  const dx = Math.max(r.minX - x, 0, x - r.maxX);
  const dz = Math.max(r.minZ - z, 0, z - r.maxZ);
  return Math.hypot(dx, dz);
}

/**
 * Cross-section of the farm dam as a function of distance r from its centre.
 * A bowl-shaped basin (parabola, deepest at the centre) inside a ring-shaped earth bank
 * with a smooth cos² profile. Zero beyond the outer toe of the bank.
 */
export function damProfile(r: number): number {
  const { radius, depth, bankHeight, bankWidth } = DAM;
  const basin = r < radius ? -depth * (1 - (r / radius) ** 2) : 0;
  const bankCentre = radius + bankWidth * 0.3;
  const t = (r - bankCentre) / (bankWidth / 2);
  const bank = Math.abs(t) < 1 ? bankHeight * Math.cos((t * Math.PI) / 2) ** 2 : 0;
  return basin + bank;
}

/**
 * Analytic ground height (m above field level) at world (x, z).
 *
 * Built as rolling noise hills multiplied by three "masks" that each run 0..1:
 *  - airfield mask: 0 in the flat airfield zone, rising smoothly to 1 over TERRAIN.flatBlend m,
 *    so the strip, apron and approaches are dead flat and the hills grow away from them;
 *  - dam mask: levels the ground where the dam is built;
 *  - edge mask: fades heights to 0 at the map edge so the terrain meets the flat outer skirt.
 * Hills never exceed TERRAIN.hillMax (the smoothstep caps at 1).
 */
export function terrainHeight(x: number, z: number): number {
  const region = getRegion();
  if (region) {
    // Real ground, levelled to y = 0 around the aerodrome and under the farm dam.
    const level = smoothstep(0, TERRAIN.flatBlend, distanceOutsideRect(x, z, TERRAIN.flatZone));
    const r = Math.hypot(x - DAM.cx, z - DAM.cz);
    return region.height(x, z) * level * smoothstep(DAM.radius + DAM.bankWidth, DAM.levelRadius, r) + damProfile(r);
  }
  const half = TERRAIN.size / 2;
  const n = fbm(x / TERRAIN.baseWavelength + 17.3, z / TERRAIN.baseWavelength - 4.1, TERRAIN.octaves, TERRAIN.seed, TERRAIN.gain);
  const hills = TERRAIN.hillMax * smoothstep(TERRAIN.hillLow, TERRAIN.hillHigh, n);

  const airfieldMask = smoothstep(0, TERRAIN.flatBlend, distanceOutsideRect(x, z, TERRAIN.flatZone));
  const edgeMask = smoothstep(0, TERRAIN.edgeFade, half - Math.max(Math.abs(x), Math.abs(z)));
  const rDam = Math.hypot(x - DAM.cx, z - DAM.cz);
  const damMask = smoothstep(DAM.radius + DAM.bankWidth, DAM.levelRadius, rDam);

  return hills * airfieldMask * edgeMask * damMask + damProfile(rDam);
}

/**
 * Terrain heights sampled on a regular grid, with the exact same triangle layout as the
 * rendered mesh. heightAt() therefore returns the height of the surface you can see,
 * which the Stage 3 landing-gear contact model will use.
 */
export class Heightfield {
  /** Grid points per side. */
  readonly n: number;
  readonly cell: number;
  readonly origin: number;
  readonly heights: Float32Array;

  constructor(size = TERRAIN.size, cell = TERRAIN.cell, fn = terrainHeight) {
    this.cell = cell;
    this.n = Math.round(size / cell) + 1;
    this.origin = -size / 2;
    this.heights = new Float32Array(this.n * this.n);
    for (let j = 0; j < this.n; j++) {
      for (let i = 0; i < this.n; i++) {
        this.heights[j * this.n + i] = fn(this.origin + i * cell, this.origin + j * cell);
      }
    }
  }

  /** Height of grid point i (along X), j (along Z). */
  node(i: number, j: number): number {
    return this.heights[j * this.n + i];
  }

  /**
   * Height of the rendered surface at (x, z). Each grid cell is two triangles split along
   * the diagonal from its north-east to south-west corner; we interpolate linearly on
   * whichever triangle contains the point. Outside the grid the ground is flat at 0.
   */
  heightAt(x: number, z: number): number {
    const gx = (x - this.origin) / this.cell;
    const gz = (z - this.origin) / this.cell;
    if (gx < 0 || gz < 0 || gx > this.n - 1 || gz > this.n - 1) return getRegion()?.height(x, z) ?? 0;
    const i = Math.min(Math.floor(gx), this.n - 2);
    const j = Math.min(Math.floor(gz), this.n - 2);
    const fx = gx - i;
    const fz = gz - j;
    const h00 = this.node(i, j);
    const h10 = this.node(i + 1, j);
    const h01 = this.node(i, j + 1);
    const h11 = this.node(i + 1, j + 1);
    if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  }
}

/**
 * Forest on high ground. Beyond the 60 km square there are inland plains above that height,
 * so out there the ground must also be hilly (slope over 6 %) to be drawn as forest.
 */
export function isForest(region: Region, x: number, z: number, h: number): boolean {
  if (h <= TERRAIN.forestAbove) return false;
  if (Math.max(Math.abs(x), Math.abs(z)) <= WIDE.half || h > 750) return true;
  const slope = Math.hypot(region.height(x + 400, z) - region.height(x - 400, z), region.height(x, z + 400) - region.height(x, z - 400)) / 800;
  return slope > 0.06;
}

/** Ground colour at (x, z): paddock patchwork, mown airfield grass, bare earth on the dam bank. */
function groundColour(x: number, z: number, h: number, rng: () => number, out: THREE.Color): THREE.Color {
  const rDam = Math.hypot(x - DAM.cx, z - DAM.cz);
  const f = TERRAIN.mownZone;
  const mown = x > f.minX && x < f.maxX && z > f.minZ && z < f.maxZ;

  const region = getRegion();
  if (region?.water(x, z)) {
    return out.setHex(TERRAIN.water);
  }
  if (rDam < DAM.radius + DAM.bankWidth && h > DAM.waterLevel) {
    out.setHex(TERRAIN.bankEarth);
  } else if (mown) {
    out.setHex(TERRAIN.airfieldGrass);
  } else if (region && (urbanAt(x, z) || region.urbanFar(x, z))) {
    out.setHex((urbanAt(x, z) || region.urbanFar(x, z)) === 1 ? TERRAIN.suburb : TERRAIN.industry);
  } else if (region && isForest(region, x, z, h)) {
    out.setHex(TERRAIN.forest);
  } else {
    // Paddock blocks: hash the block index to choose a colour from the palette.
    const px = Math.floor(x / TERRAIN.paddockSize);
    const pz = Math.floor(z / TERRAIN.paddockSize);
    const pick = Math.floor(valueNoise(px + 0.5, pz + 0.5, TERRAIN.seed + 9) * TERRAIN.paddockColours.length);
    out.setHex(TERRAIN.paddockColours[Math.min(pick, TERRAIN.paddockColours.length - 1)]);
  }
  out.multiplyScalar(1 + (rng() * 2 - 1) * TERRAIN.colourJitter);
  return out;
}

/** Build the visible terrain mesh from a heightfield (one draw call, flat-shaded low-poly). */
export function createTerrainMesh(field: Heightfield): THREE.Mesh {
  const { n, cell, origin } = field;
  const positions = new Float32Array(n * n * 3);
  const colours = new Float32Array(n * n * 3);
  const rng = mulberry32(TERRAIN.seed);
  const c = new THREE.Color();
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = origin + i * cell;
      const z = origin + j * cell;
      const h = field.heights[k];
      positions.set([x, h, z], k * 3);
      groundColour(x, z, h, rng, c);
      colours.set([c.r, c.g, c.b], k * 3);
    }
  }

  // Two triangles per cell, wound anticlockwise seen from above so normals point up.
  // The split diagonal must match Heightfield.heightAt().
  const index = new Uint32Array((n - 1) * (n - 1) * 6);
  let p = 0;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const p00 = j * n + i;
      const p10 = p00 + 1;
      const p01 = p00 + n;
      const p11 = p01 + 1;
      index.set([p00, p01, p10, p10, p01, p11], p);
      p += 6;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geom.setIndex(new THREE.BufferAttribute(index, 1));
  geom.computeVertexNormals();
  geom.computeBoundingSphere();

  const mesh = new THREE.Mesh(
    geom,
    new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
  );
  mesh.name = 'terrain';
  mesh.receiveShadow = true;
  return mesh;
}

/** Chunk side of the far terrain, m, and the grid step (in 100 m cells) used at each distance. */
const CHUNK = 12000;
const LEVELS: Array<[step: number, fromDistance: number]> = [[1, 0], [4, 18000], [8, 36000]];
/** Depth of the curtain hung from chunk edges to hide cracks between detail levels, m. */
const CURTAIN = 80;

/** One square of far terrain, positioned at its centre. Cells under the inner mesh are left out. */
function chunkMesh(
  x0: number,
  z0: number,
  step: number,
  material: THREE.Material,
  { sizeX = CHUNK, sizeZ = CHUNK, base = WIDE.cell, hole = INNER.half as number, curtain = CURTAIN } = {},
): THREE.Mesh {
  const cell = base * step;
  const n = sizeX / cell + 1;
  const rows = sizeZ / cell + 1;
  const cx = x0 + sizeX / 2;
  const cz = z0 + sizeZ / 2;
  const positions: number[] = [];
  const colours: number[] = [];
  const index: number[] = [];
  const rng = mulberry32(TERRAIN.seed + Math.round(x0 / CHUNK) * 31 + Math.round(z0 / CHUNK));
  const c = new THREE.Color();
  const vertex = (x: number, z: number, drop = 0) => {
    const h = terrainHeight(x, z);
    positions.push(x - cx, h - drop, z - cz);
    groundColour(x, z, h, rng, c);
    colours.push(c.r, c.g, c.b);
    return positions.length / 3 - 1;
  };
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) vertex(x0 + i * cell, z0 + j * cell);
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const mx = x0 + (i + 0.5) * cell;
      const mz = z0 + (j + 0.5) * cell;
      if (Math.max(Math.abs(mx), Math.abs(mz)) < hole) continue;
      const p = j * n + i;
      index.push(p, p + n, p + 1, p + 1, p + n, p + n + 1);
    }
  }
  // Curtains along the four edges, wound so they face outwards.
  const edges: Array<[number, number, number, number]> = [[0, 0, 1, 0], [1, 1, -1, 0], [0, 1, 0, -1], [1, 0, 0, 1]];
  for (const [ex, ez, dx, dz] of edges) {
    let prev: [number, number] | null = null;
    const count = dx ? n : rows;
    for (let k = 0; k < count; k++) {
      const x = x0 + ex * sizeX + dx * k * cell;
      const z = z0 + ez * sizeZ + dz * k * cell;
      const now: [number, number] = [vertex(x, z), vertex(x, z, curtain)];
      // No curtain over open water: the sea is flat, so there is no crack to hide.
      const sea = prev && getRegion()!.water(x, z) && getRegion()!.water(x - dx * cell, z - dz * cell);
      if (prev && !sea) index.push(prev[0], now[0], prev[1], now[0], now[1], prev[1]);
      prev = now;
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geom.setIndex(index);
  geom.computeBoundingSphere();
  return new THREE.Mesh(geom, material);
}

/** Height of the triangles of a region grid with spacing `cell`, as chunkMesh() draws them. */
export function gridSurface(cell: number): Surface {
  const nodes = new Map<number, number>();
  const node = (i: number, j: number) => {
    const key = (i + 100000) * 200000 + j;
    let h = nodes.get(key);
    if (h === undefined) nodes.set(key, (h = terrainHeight(i * cell, j * cell)));
    return h;
  };
  return (x, z) => {
    const i = Math.floor(x / cell);
    const j = Math.floor(z / cell);
    const fx = x / cell - i;
    const fz = z / cell - j;
    if (fx + fz <= 1) return node(i, j) + (node(i + 1, j) - node(i, j)) * fx + (node(i, j + 1) - node(i, j)) * fz;
    const h11 = node(i + 1, j + 1);
    return h11 + (node(i, j + 1) - h11) * (1 - fx) + (node(i + 1, j) - h11) * (1 - fz);
  };
}

/** Lay the roads on each chunk, once for every detail level the chunk has. */
function addRoads(chunks: Map<string, THREE.Mesh[]>, roads: Road[]): void {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const inner = gridSurface(INNER.cell);
  LEVELS.forEach(([step], level) => {
    const wide = gridSurface(WIDE.cell * step);
    const strips = new Map<string, RoadStrips>();
    const piece = (a: [number, number], b: [number, number], cls: number) => {
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      const x0 = Math.floor(mx / CHUNK) * CHUNK;
      const z0 = Math.floor(mz / CHUNK) * CHUNK;
      const key = `${x0},${z0}`;
      if (!chunks.get(key)?.[level]) return;
      if (!strips.has(key)) strips.set(key, new RoadStrips(x0 + CHUNK / 2, z0 + CHUNK / 2));
      const near = Math.max(Math.abs(mx), Math.abs(mz)) < INNER.half;
      strips.get(key)!.add(a, b, cls, near ? inner : wide, near ? ROAD_STYLE.innerLift : ROAD_STYLE.lift[level], near ? ROAD_STYLE.innerWiden : ROAD_STYLE.widen[level]);
    };
    for (const { cls, line } of roads) {
      const pts = splitOnGrid(line, WIDE.cell * step);
      for (let k = 1; k < pts.length; k++) {
        const [a, b] = [pts[k - 1], pts[k]];
        // Near the aerodrome the ground mesh is finer, so split again on its grid.
        if (Math.max(Math.abs(a[0] + b[0]), Math.abs(a[1] + b[1])) / 2 < INNER.half) {
          const fine = splitOnGrid([a, b], INNER.cell);
          for (let i = 1; i < fine.length; i++) piece(fine[i - 1], fine[i], cls);
        } else piece(a, b, cls);
      }
    }
    for (const [key, s] of strips) {
      const mesh = s.mesh(material);
      if (mesh) chunks.get(key)![level].add(mesh);
    }
  });
}

/** Block edges of the wider map: 28 km blocks outside, 24 km across the middle. */
const OUTER_EDGES = [-144000, -116000, -88000, -60000, -36000, -12000, 12000, 36000, 60000, 88000, 116000, 144000];
/** Beyond this distance a block is lost in the haze, so it is not drawn, m. */
const HIDDEN = 85000;

/** Terrain and highways from the 60 km square out to 144 km, on a 400 m grid. */
function addOuter(group: THREE.Group, material: THREE.Material): void {
  const surface = gridSurface(OUTER.cell);
  const roadMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  const blockOf = (v: number) => OUTER_EDGES.findIndex((e, k) => v >= e && v < OUTER_EDGES[k + 1]);
  const strips = new Map<string, RoadStrips>();
  for (const { cls, line } of getOuterRoads()) {
    const pts = splitOnGrid(line, OUTER.cell);
    for (let k = 1; k < pts.length; k++) {
      const mx = (pts[k - 1][0] + pts[k][0]) / 2;
      const mz = (pts[k - 1][1] + pts[k][1]) / 2;
      const [i, j] = [blockOf(mx), blockOf(mz)];
      if (i < 0 || j < 0) continue;
      const key = `${i},${j}`;
      if (!strips.has(key)) strips.set(key, new RoadStrips((OUTER_EDGES[i] + OUTER_EDGES[i + 1]) / 2, (OUTER_EDGES[j] + OUTER_EDGES[j + 1]) / 2));
      strips.get(key)!.add(pts[k - 1], pts[k], cls, surface, 6, 3);
    }
  }
  for (let j = 0; j < OUTER_EDGES.length - 1; j++) {
    for (let i = 0; i < OUTER_EDGES.length - 1; i++) {
      const [x0, x1, z0, z1] = [OUTER_EDGES[i], OUTER_EDGES[i + 1], OUTER_EDGES[j], OUTER_EDGES[j + 1]];
      if (x0 >= -60000 && x1 <= 60000 && z0 >= -60000 && z1 <= 60000) continue;
      const lod = new THREE.LOD();
      lod.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
      const roads = strips.get(`${i},${j}`);
      for (const [step, from] of [[1, 0], [2, 50000]]) {
        const mesh = chunkMesh(x0, z0, step, material, { sizeX: x1 - x0, sizeZ: z1 - z0, base: OUTER.cell, hole: 0, curtain: 200 });
        const strip = roads?.mesh(roadMaterial);
        if (strip) mesh.add(strip);
        lod.addLevel(mesh, from);
      }
      lod.addLevel(new THREE.Group(), HIDDEN);
      group.add(lod);
    }
  }
}

/**
 * The country from the inner mesh out to 60 km, in chunks that lose detail with distance.
 * The four chunks round the aerodrome stay fine so the join with the inner mesh is exact.
 */
export function createRegionTerrain(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'region-terrain';
  const chunks = new Map<string, THREE.Mesh[]>();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  for (let z0 = -WIDE.half; z0 < WIDE.half; z0 += CHUNK) {
    for (let x0 = -WIDE.half; x0 < WIDE.half; x0 += CHUNK) {
      const central = (x0 === 0 || x0 === -CHUNK) && (z0 === 0 || z0 === -CHUNK);
      const lod = new THREE.LOD();
      lod.position.set(x0 + CHUNK / 2, 0, z0 + CHUNK / 2);
      const meshes: THREE.Mesh[] = [];
      for (const [step, from] of central ? LEVELS.slice(0, 1) : LEVELS) {
        meshes.push(chunkMesh(x0, z0, step, material));
        lod.addLevel(meshes[meshes.length - 1], from);
      }
      chunks.set(`${x0},${z0}`, meshes);
      group.add(lod);
    }
  }
  addRoads(chunks, getRoads());
  if (getRegion()?.wider) addOuter(group, material);
  return group;
}

/**
 * Flat ground from the heightmap edge out to the horizon (a square frame of four strips),
 * so there is no visible world edge when flying high. Terrain heights fade to 0 at the edge,
 * so the join is seamless.
 */
export function createSkirt(): THREE.Mesh {
  const half = TERRAIN.size / 2;
  const outer = TERRAIN.skirtSize / 2;
  const band = outer - half;
  const strips: Array<[number, number, number, number]> = [
    // cx, cz, sizeX, sizeZ
    [0, -(half + band / 2), 2 * outer, band],
    [0, half + band / 2, 2 * outer, band],
    [-(half + band / 2), 0, band, 2 * half],
    [half + band / 2, 0, band, 2 * half],
  ];
  const geoms = strips.map(([cx, cz, sx, sz]) => {
    const g = new THREE.PlaneGeometry(sx, sz);
    g.rotateX(-Math.PI / 2);
    g.translate(cx, 0, cz);
    return g;
  });
  const merged = mergeGeometries(geoms)!;
  const colour = new THREE.Color(TERRAIN.paddockColours[0]).lerp(new THREE.Color(TERRAIN.paddockColours[3]), 0.3);
  const mesh = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ color: colour }));
  mesh.name = 'skirt';
  return mesh;
}

/** The dam's water surface: a disc at water level, its rim hidden inside the bank. */
export function createDamWater(): THREE.Mesh {
  const g = new THREE.CircleGeometry(DAM.radius + DAM.bankWidth * 0.3, 40);
  g.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(
    g,
    new THREE.MeshPhongMaterial({ color: DAM.waterColour, shininess: 80, specular: 0x667788 }),
  );
  mesh.position.set(DAM.cx, DAM.waterLevel, DAM.cz);
  mesh.name = 'dam-water';
  mesh.receiveShadow = true;
  return mesh;
}
