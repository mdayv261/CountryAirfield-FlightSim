import * as THREE from 'three';
import { CLUBHOUSE, HANGAR, TOWN, simRect, type GroundRect } from './layout';
import { ColouredMeshBuilder, prismGeometry } from './meshBuilder';
import { mulberry32 } from './noise';
import { FUEL_POINT, HANGAR_PLOTS, toSim } from './tyabb';

export interface Footprint {
  name: string;
  /** Ground rectangle the building covers (walls, plus veranda for the clubroom). */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Highest point, m. */
  height: number;
}

const t = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

/** Gable roof with the ridge along the longer side of the footprint. */
function addRoof(b: ColouredMeshBuilder, r: GroundRect, y: number, rise: number, colour: number) {
  const eave = 0.5;
  const alongX = r.sizeX >= r.sizeZ;
  const g = alongX
    ? prismGeometry(r.sizeX + eave, r.sizeZ + eave, rise)
    : prismGeometry(r.sizeZ + eave, r.sizeX + eave, rise).rotateY(Math.PI / 2);
  b.add(g, colour, t(r.cx, y, r.cz));
}

/** Hangar: walls, gable roof, a door in each bay on the side facing the taxiway. */
function addHangar(b: ColouredMeshBuilder, k: number, r: GroundRect): Footprint {
  const wall = Math.min(r.sizeX, r.sizeZ) >= HANGAR.bigSpan ? HANGAR.bigWallHeight : HANGAR.rowWallHeight;
  b.box(r.cx, wall / 2, r.cz, r.sizeX, wall, r.sizeZ, HANGAR.walls[k % HANGAR.walls.length]);
  addRoof(b, r, wall, HANGAR.ridgeRise, HANGAR.roofs[k % HANGAR.roofs.length]);
  const eastWest = r.sizeZ >= r.sizeX; // long side runs north-south: doors face east or west
  const length = eastWest ? r.sizeZ : r.sizeX;
  const bays = Math.max(1, Math.round(length / HANGAR.doorBay));
  const bay = length / bays;
  for (let i = 0; i < bays; i++) {
    const along = -length / 2 + bay * (i + 0.5);
    if (eastWest) {
      const face = r.cx > 0 ? -1 : 1; // towards runway 17/35
      b.box(r.cx + face * (r.sizeX / 2 + 0.05), wall * 0.42, r.cz + along, 0.1, wall * 0.84, bay * 0.82, HANGAR.door);
    } else {
      b.box(r.cx + along, wall * 0.42, r.cz + r.sizeZ / 2 + 0.05, bay * 0.82, wall * 0.84, 0.1, HANGAR.door);
    }
  }
  return {
    name: `hangar-${k + 1}`,
    minX: r.cx - r.sizeX / 2,
    maxX: r.cx + r.sizeX / 2,
    minZ: r.cz - r.sizeZ / 2,
    maxZ: r.cz + r.sizeZ / 2,
    height: wall + HANGAR.ridgeRise,
  };
}

/** Clubhouse: two storeys with a ground-floor veranda facing west across the apron to the runway. */
function addClubhouse(b: ColouredMeshBuilder): Footprint {
  const c = CLUBHOUSE;
  const r = c.plot;
  const wall = c.storeyHeight * c.storeys;
  const west = r.cx - r.sizeX / 2;
  b.box(r.cx, wall / 2, r.cz, r.sizeX, wall, r.sizeZ, c.walls);
  addRoof(b, r, wall, c.roofRise, c.roof);
  for (let dz = -10; dz <= 10; dz += 4) {
    b.box(west - 0.05, 1.5, r.cz + dz, 0.1, 1.3, 2.2, c.window);
    b.box(west - 0.05, c.storeyHeight + 1.6, r.cz + dz, 0.1, 1.4, 2.8, c.window);
  }
  const vx = west - c.verandaDepth / 2;
  b.box(vx, 0.15, r.cz, c.verandaDepth, 0.3, r.sizeZ, c.deck);
  for (let k = 0; k < c.verandaPosts; k++) {
    const z = r.cz - r.sizeZ / 2 + 0.15 + (k * (r.sizeZ - 0.3)) / (c.verandaPosts - 1);
    b.box(west - c.verandaDepth + 0.15, c.storeyHeight / 2, z, 0.15, c.storeyHeight, 0.15, c.trim);
  }
  b.box(vx, c.storeyHeight, r.cz, c.verandaDepth, 0.15, r.sizeZ + 0.3, c.roof);
  return {
    name: 'clubhouse',
    minX: west - c.verandaDepth,
    maxX: r.cx + r.sizeX / 2,
    minZ: r.cz - r.sizeZ / 2,
    maxZ: r.cz + r.sizeZ / 2,
    height: wall + c.roofRise,
  };
}

/** Avgas and mogas bowsers on the aircraft parking area. */
function addFuel(b: ColouredMeshBuilder) {
  const [x, z] = toSim(FUEL_POINT);
  for (const [i, colour] of [0xc0392b, 0x2e6da4].entries()) {
    b.box(x, 0.75, z + i * 3, 0.6, 1.5, 0.9, colour);
  }
}

/** Houses of the township, so Tyabb reads correctly from the circuit. */
function addTown(b: ColouredMeshBuilder): Footprint[] {
  const houses: Footprint[] = [];
  const rng = mulberry32(TOWN.seed);
  const pick = <T>(list: T[]) => list[Math.floor(rng() * list.length)];
  for (const [minX, maxX, minZ, maxZ, sx, sz, fill] of TOWN.blocks) {
    for (let x = minX + sx / 2; x < maxX; x += sx) {
      for (let z = minZ + sz / 2; z < maxZ; z += sz) {
        if (rng() > fill) continue;
        const wide = rng() > 0.5;
        const r = { cx: x + (rng() - 0.5) * 4, cz: z + (rng() - 0.5) * 6, sizeX: wide ? 14 : 9, sizeZ: wide ? 9 : 13 };
        b.box(r.cx, 1.5, r.cz, r.sizeX, 3, r.sizeZ, pick(TOWN.walls));
        addRoof(b, r, 3, 1.5, pick(TOWN.roofs));
        houses.push({ name: 'house', minX: r.cx - r.sizeX / 2, maxX: r.cx + r.sizeX / 2, minZ: r.cz - r.sizeZ / 2, maxZ: r.cz + r.sizeZ / 2, height: 4.5 });
      }
    }
  }
  return houses;
}

/** Roof height of the clubhouse ridge, m. */
export const clubhouseHeight = () => CLUBHOUSE.storeyHeight * CLUBHOUSE.storeys + CLUBHOUSE.roofRise;

/** All buildings, merged into one vertex-coloured mesh (one draw call). */
export function createBuildings(): { mesh: THREE.Mesh; footprints: Footprint[]; houses: Footprint[] } {
  const b = new ColouredMeshBuilder();
  const footprints = [...HANGAR_PLOTS.map((p, k) => addHangar(b, k, simRect(p))), addClubhouse(b)];
  addFuel(b);
  const houses = addTown(b);
  const mesh = new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'buildings';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, footprints, houses };
}
