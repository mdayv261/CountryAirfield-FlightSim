// @ts-expect-error: the project has no Node type definitions; Vitest runs in Node.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { lonLatToSim, Region, setRegion } from '../src/world/region';
import { onRoad, parseRoads, setRoads, splitOnGrid } from '../src/world/roads';
import { gridSurface } from '../src/world/terrain';

const read = (name: string): ArrayBuffer => {
  const b = readFileSync(`public/region/${name}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const roads = parseRoads(read('roads.bin'));

beforeAll(() => {
  setRegion(new Region(read('terrain.bin')));
  setRoads(roads);
});

/** Distance from a place to the nearest road, m. */
function distanceToRoad(lon: number, lat: number): number {
  const [x, z] = lonLatToSim(lon, lat);
  let d = 0;
  while (d < 5000 && !onRoad(x, z, d)) d += 25;
  // The lookup only searches the 200 m square round a point, so also check road points.
  for (const r of roads) for (const [px, pz] of r.line) d = Math.min(d, Math.hypot(px - x, pz - z));
  return d;
}

describe('regional roads', () => {
  it('has roads through the main towns', () => {
    expect(distanceToRoad(145.038, -38.218)).toBeLessThan(600); // Mornington
    expect(distanceToRoad(145.126, -38.144)).toBeLessThan(600); // Frankston
    expect(distanceToRoad(145.191, -38.305)).toBeLessThan(800); // Hastings
    expect(distanceToRoad(144.965, -38.336)).toBeLessThan(600); // Dromana
  });

  it('has no main roads on French Island', () => {
    expect(distanceToRoad(145.36, -38.35)).toBeGreaterThan(3000);
  });

  it('stays within 60 km', () => {
    for (const r of roads) for (const [x, z] of r.line) expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThan(60000);
  });

  it('follows the ground between the points it is split at', () => {
    const ground = gridSurface(100);
    const line = splitOnGrid([lonLatToSim(144.95, -38.34), lonLatToSim(144.93, -38.37)], 100);
    for (let k = 1; k < line.length; k++) {
      const [a, b] = [line[k - 1], line[k]];
      const mid = ground((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      expect(Math.abs(mid - (ground(...a) + ground(...b)) / 2)).toBeLessThan(0.01);
    }
  });
});
