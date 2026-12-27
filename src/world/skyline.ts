// A dozen of Melbourne's tallest towers, at their real places and heights (from their Wikipedia
// pages, November 2026). Footprints and colours are simplified. Sim axes: +x east, +z south, m.

import * as THREE from 'three';
import type { Box } from '../physics/crash';
import { addCityLandmarks } from './cityLandmarks';
import { ColouredMeshBuilder } from './meshBuilder';
import { getRegion, lonLatToSim } from './region';

export interface Tower {
  name: string;
  lat: number;
  lon: number;
  /** Top of the building, and of its spire if it has one, m above the street. */
  roof: number;
  spire?: number;
  /** Side of the square footprint, m. */
  side: number;
  glass: number;
}

const tower = (name: string, lat: number, lon: number, roof: number, side: number, glass: number, spire?: number): Tower =>
  ({ name, lat, lon, roof, side, glass, spire });

export const TOWERS: Tower[] = [
  tower('Australia 108', -37.8233, 144.9639, 316.7, 38, 0x3d5a78),
  tower('Eureka Tower', -37.82167, 144.96444, 297.3, 40, 0x35506e),
  tower('Aurora Melbourne Central', -37.809656, 144.962441, 270.5, 36, 0x6d8aa3),
  // The two West Side Place towers share one listed position, so they are set a little apart.
  tower('West Side Place A', -37.8143, 144.95325, 268.7, 34, 0x52708c),
  tower('West Side Place D', -37.8143, 144.95255, 239, 34, 0x7b93a8),
  tower('120 Collins Street', -37.813833, 144.9695, 222, 38, 0x8f8a82, 265),
  tower('101 Collins Street', -37.815, 144.970778, 195, 42, 0x5c6066, 260),
  tower('Bourke Place', -37.815936, 144.955989, 224, 40, 0x9a8f86, 254),
  tower('Rialto Towers', -37.81889, 144.95833, 251, 38, 0x2f4a63),
  tower('Premier Tower', -37.817316, 144.953692, 246, 32, 0x8aa6b8),
  tower('Vision Apartments', -37.8072, 144.9603, 229, 32, 0x66808f),
  tower('Freshwater Place', -37.821503, 144.962219, 205, 34, 0x7d8f9d),
];

const BAND = 0xc9d2da;
const ROOF = 0x70757a;
/** Spacing of the light floor bands, m. */
const BAND_EVERY = 14;

export interface Skyline {
  mesh: THREE.Mesh;
  /** Solid boxes for collisions; `height` is the top in world y. */
  footprints: Box[];
}

export function createSkyline(): Skyline {
  const b = new ColouredMeshBuilder();
  const footprints: Box[] = [];
  for (const t of TOWERS) {
    const [x, z] = lonLatToSim(t.lon, t.lat);
    const ground = getRegion()?.height(x, z) ?? 0;
    // Carried a little below ground so no corner floats on a slope.
    b.box(x, ground + (t.roof - 5) / 2, z, t.side, t.roof + 5, t.side, t.glass);
    for (let h = BAND_EVERY; h < t.roof - 4; h += BAND_EVERY) b.box(x, ground + h, z, t.side + 0.6, 1.2, t.side + 0.6, BAND);
    b.box(x, ground + t.roof + 2, z, t.side * 0.55, 4, t.side * 0.55, ROOF);
    if (t.spire) b.box(x, ground + (t.roof + t.spire) / 2, z, 2.5, t.spire - t.roof, 2.5, BAND);
    footprints.push({ minX: x - t.side / 2, maxX: x + t.side / 2, minZ: z - t.side / 2, maxZ: z + t.side / 2, height: ground + t.roof });
  }
  addCityLandmarks(b, footprints);
  const mesh = new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'melbourne-skyline';
  return { mesh, footprints };
}
