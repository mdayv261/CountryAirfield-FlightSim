// Melbourne's landmarks: the MCG, Marvel Stadium, Rod Laver Arena and courts, the Arts Centre
// spire and St Paul's Cathedral. Sim axes: +x east, +z south, m.
// Positions and main heights are published ones (Wikipedia; mcg.org.au for the MCG light
// towers). Outer footprints, stand heights and the cathedral's side towers are estimates.

import * as THREE from 'three';
import type { Box } from '../physics/crash';
import type { ColouredMeshBuilder } from './meshBuilder';
import { getRegion, lonLatToSim } from './region';

export const CITY_LANDMARKS = {
  mcg: { lat: -37.82, lon: 144.98333, field: [174, 149], standWidth: 40, standHeight: 40, lights: 6, lightHeight: 85 },
  marvel: { lat: -37.81639, lon: 144.9475, field: [160, 129], standWidth: 40, roof: 38 },
  tennis: { lat: -37.82167, lon: 144.97833, size: [110, 90], roof: 30 },
  artsCentre: { lat: -37.82028, lon: 144.96833, spire: 162 },
  stPauls: { lat: -37.816853, lon: 144.967384, spire: 95, sideTowers: 55 },
} as const;

const C = { concrete: 0xc4bfb5, seats: 0x9a9388, grass: 0x4f8a3a, roof: 0xd9dde0, steel: 0xb9bec4, lamp: 0xf4f1d8,
  court: 0x2f6db0, apron: 0x3f8f6a, white: 0xeeeeee, gold: 0xc9a94e, stone: 0xb08a5e, slate: 0x55504c };

/** Add the landmarks to the mesh, and their solid parts to `footprints` (height = world y). */
export function addCityLandmarks(b: ColouredMeshBuilder, footprints: Box[]): void {
  const site = (lat: number, lon: number) => {
    const [x, z] = lonLatToSim(lon, lat);
    return { x, z, y: getRegion()?.height(x, z) ?? 0 };
  };
  /** A solid block standing on the ground, sunk a little so no corner floats on a slope. */
  const block = (x: number, z: number, ground: number, sx: number, sz: number, top: number, colour: number) => {
    b.box(x, ground + (top - 6) / 2, z, sx, top + 6, sz, colour);
    footprints.push({ minX: x - sx / 2, maxX: x + sx / 2, minZ: z - sz / 2, maxZ: z + sz / 2, height: ground + top });
  };
  const disc = (x: number, y: number, z: number, rx: number, rz: number, colour: number) =>
    b.add(new THREE.CylinderGeometry(1, 1, 1, 40), colour, new THREE.Matrix4().makeTranslation(x, y, z).scale(new THREE.Vector3(rx, 1, rz)));
  /** An oval grandstand: blocks round the field, long side east-west. */
  const stands = (x: number, z: number, ground: number, rx: number, rz: number, top: number) => {
    const n = 48;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const size = (2 * Math.PI * Math.max(rx, rz)) / n;
      block(x + rx * Math.cos(a), z + rz * Math.sin(a), ground, size, size, top, i % 2 ? C.concrete : C.seats);
    }
  };

  const { mcg, marvel, tennis, artsCentre, stPauls } = CITY_LANDMARKS;

  // MCG: open oval with six light towers outside the stands.
  let s = site(mcg.lat, mcg.lon);
  const [a, c] = [mcg.field[0] / 2, mcg.field[1] / 2];
  // Level the grass at the highest ground under the field, so no slope shows through it.
  let top = s.y;
  for (let i = -4; i <= 4; i++) {
    for (let j = -4; j <= 4; j++) top = Math.max(top, getRegion()?.height(s.x + (i / 4) * a, s.z + (j / 4) * c) ?? 0);
  }
  b.add(new THREE.CylinderGeometry(1, 1, top - s.y + 6, 40), C.grass,
    new THREE.Matrix4().makeTranslation(s.x, (top + s.y - 6) / 2 + 0.5, s.z).scale(new THREE.Vector3(a + 6, 1, c + 6)));
  stands(s.x, s.z, s.y, a + mcg.standWidth / 2 + 6, c + mcg.standWidth / 2 + 6, mcg.standHeight);
  for (let i = 0; i < mcg.lights; i++) {
    const ang = ((i + 0.5) / mcg.lights) * 2 * Math.PI;
    const x = s.x + (a + mcg.standWidth + 18) * Math.cos(ang);
    const z = s.z + (c + mcg.standWidth + 18) * Math.sin(ang);
    block(x, z, s.y, 3, 3, mcg.lightHeight - 10, C.steel);
    b.box(x, s.y + mcg.lightHeight - 5, z, 14, 10, 4, C.lamp);
    footprints.push({ minX: x - 7, maxX: x + 7, minZ: z - 2, maxZ: z + 2, height: s.y + mcg.lightHeight });
  }

  // Marvel Stadium: the stands under a closed retractable roof.
  s = site(marvel.lat, marvel.lon);
  const [mx, mz] = [marvel.field[0] / 2 + marvel.standWidth, marvel.field[1] / 2 + marvel.standWidth];
  stands(s.x, s.z, s.y, mx - marvel.standWidth / 2, mz - marvel.standWidth / 2, marvel.roof - 4);
  disc(s.x, s.y + marvel.roof - 2, s.z, mx, mz, C.roof);
  b.box(s.x, s.y + marvel.roof + 0.2, s.z, 100, 0.6, 80, C.steel);
  footprints.push({ minX: s.x - mx * 0.75, maxX: s.x + mx * 0.75, minZ: s.z - mz * 0.75, maxZ: s.z + mz * 0.75, height: s.y + marvel.roof });

  // Tennis: Rod Laver Arena with a row of blue courts to its east.
  s = site(tennis.lat, tennis.lon);
  block(s.x, s.z, s.y, tennis.size[0], tennis.size[1], tennis.roof - 4, C.concrete);
  block(s.x, s.z, s.y, tennis.size[0] * 0.7, tennis.size[1] * 0.7, tennis.roof, C.roof);
  for (let i = 0; i < 4; i++) {
    const x = s.x + tennis.size[0] / 2 + 20 + i * 22;
    const y = getRegion()?.height(x, s.z) ?? 0;
    b.box(x, y + 0.2, s.z, 18, 0.6, 36, C.apron);
    b.box(x, y + 0.55, s.z, 11, 0.2, 24, C.court);
    b.box(x, y + 0.7, s.z, 11, 0.9, 0.3, C.white); // net
  }

  // Arts Centre: a tapering white and gold lattice spire over a flared skirt.
  s = site(artsCentre.lat, artsCentre.lon);
  const h = artsCentre.spire;
  b.add(new THREE.CylinderGeometry(9, 28, 30, 16, 1, true), C.gold, new THREE.Matrix4().makeTranslation(s.x, s.y + 15, s.z));
  const up = new THREE.Vector3(0, 1, 0);
  for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const foot = new THREE.Vector3(s.x + dx * 9, s.y + 25, s.z + dz * 9);
    const tip = new THREE.Vector3(s.x + dx * 0.8, s.y + h * 0.75, s.z + dz * 0.8);
    const dir = tip.clone().sub(foot);
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize());
    b.add(new THREE.CylinderGeometry(0.9, 0.9, dir.length(), 6), C.white,
      new THREE.Matrix4().compose(foot.add(dir.multiplyScalar(0.5)), q, new THREE.Vector3(1, 1, 1)));
  }
  for (let y = 45; y < h * 0.75; y += 15) {
    const w = 18 * (1 - (y - 25) / (h * 0.75 - 25)) + 1.6;
    b.box(s.x, s.y + y, s.z, w, 0.6, w, C.gold);
  }
  b.box(s.x, s.y + h * 0.875, s.z, 1.6, h * 0.25, 1.6, C.white); // mast
  const solid = (half: number, top: number) =>
    footprints.push({ minX: s.x - half, maxX: s.x + half, minZ: s.z - half, maxZ: s.z + half, height: s.y + top });
  solid(20, 30);
  solid(7, h * 0.6);
  solid(1.5, h);

  // St Paul's: bluestone-and-sandstone nave running north-south, two spires at the south
  // (Flinders Street) front and the tall central spire.
  s = site(stPauls.lat, stPauls.lon);
  block(s.x, s.z, s.y, 22, 72, 22, C.stone);
  b.add(new THREE.CylinderGeometry(1, 1, 72, 3).rotateX(Math.PI / 2), C.slate,
    new THREE.Matrix4().makeTranslation(s.x, s.y + 26, s.z).scale(new THREE.Vector3(12.7, 8, 1)));
  block(s.x, s.z - 6, s.y, 38, 14, 22, C.stone); // transepts
  const spire = (x: number, z: number, w: number, top: number) => {
    block(x, z, s.y, w, w, top * 0.6, C.stone);
    b.add(new THREE.ConeGeometry(w * 0.62, top * 0.4, 8), C.slate, new THREE.Matrix4().makeTranslation(x, s.y + top * 0.8, z));
    footprints.push({ minX: x - w / 4, maxX: x + w / 4, minZ: z - w / 4, maxZ: z + w / 4, height: s.y + top });
  };
  spire(s.x, s.z - 6, 12, stPauls.spire);
  for (const side of [-1, 1]) spire(s.x + side * 8, s.z + 34, 8, stPauls.sideTowers);
}
