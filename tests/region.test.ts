// @ts-expect-error Node's type definitions are not installed in this project
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIELD_ELEVATION_M } from '../src/core/constants';
import { surfaceAt } from '../src/physics/surfaces';
import { APRONS, RUNWAYS } from '../src/world/layout';
import { INNER, lonLatToSim, Region, setRegion } from '../src/world/region';
import { Heightfield, terrainHeight } from '../src/world/terrain';

const file = readFileSync(new URL('../public/region/terrain.bin', import.meta.url));
const region = new Region(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const amsl = (lon: number, lat: number) => terrainHeight(...lonLatToSim(lon, lat)) + FIELD_ELEVATION_M;

describe('60 km region around Tyabb', () => {
  beforeAll(() => setRegion(region));
  afterAll(() => setRegion(null));

  it('has water where the bays are and land on the islands and ranges', () => {
    for (const [lon, lat] of [[144.85, -38.1], [145.235, -38.3], [144.8, -38.65]]) {
      expect(surfaceAt(...lonLatToSim(lon, lat))).toBe('water');
      expect(amsl(lon, lat)).toBeCloseTo(0, 6);
    }
    for (const [lon, lat] of [[145.36, -38.35], [145.23, -38.49], [145.13, -38.14]]) {
      expect(surfaceAt(...lonLatToSim(lon, lat))).toBe('grass');
    }
  });

  it('has Arthurs Seat and Mount Dandenong at about the right heights', () => {
    const peak = (lon: number, lat: number) => {
      let top = 0;
      for (let dx = -0.01; dx <= 0.01; dx += 0.001) for (let dz = -0.01; dz <= 0.01; dz += 0.001) top = Math.max(top, amsl(lon + dx, lat + dz));
      return top;
    };
    expect(peak(144.946, -38.354)).toBeGreaterThan(270);
    expect(peak(144.946, -38.354)).toBeLessThan(330);
    expect(peak(145.359, -37.833)).toBeGreaterThan(590);
    expect(peak(145.359, -37.833)).toBeLessThan(660);
  });

  it('keeps the runways and aprons dead flat', () => {
    for (const r of [RUNWAYS.pavement, RUNWAYS.side, RUNWAYS.cross, ...APRONS]) {
      for (let x = r.cx - r.sizeX / 2; x <= r.cx + r.sizeX / 2; x += 5) {
        for (let z = r.cz - r.sizeZ / 2; z <= r.cz + r.sizeZ / 2; z += 11) expect(terrainHeight(x, z)).toBeCloseTo(0, 9);
      }
    }
  });

  it('has no step where the fine ground meets the far ground', () => {
    const field = new Heightfield();
    for (let t = -INNER.half; t <= INNER.half; t += 37) {
      for (const [x, z, ox, oz] of [[INNER.half, t, 0.01, 0], [t, -INNER.half, 0, -0.01]]) {
        expect(Math.abs(field.heightAt(x, z) - field.heightAt(x + ox, z + oz))).toBeLessThan(0.25); // 15 m and 100 m grids differ slightly between shared points
      }
    }
  });
});
