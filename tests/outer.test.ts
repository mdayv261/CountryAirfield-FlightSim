// @ts-expect-error: the project has no Node type definitions; Vitest runs in Node.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LANDMARKS, SHOW_WITHIN } from '../src/world/landmarks';
import { lonLatToSim, OUTER, Region, WIDE } from '../src/world/region';
import { parseRoads } from '../src/world/roads';

const read = (name: string): ArrayBuffer => {
  const b = readFileSync(`public/region/${name}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const region = new Region(read('terrain.bin'), read('outer.bin'));

describe('wider map', () => {
  it('covers every labelled place', () => {
    for (const l of LANDMARKS) {
      const [x, z] = lonLatToSim(l.lon, l.lat);
      expect(Math.max(Math.abs(x), Math.abs(z)), l.name).toBeLessThan(OUTER.half);
    }
  });

  it('has the right land, water and hills', () => {
    expect(region.water(...lonLatToSim(144.45, -38.11))).toBe(true); // Corio Bay
    expect(region.water(...lonLatToSim(144.36, -38.17))).toBe(false); // Geelong
    expect(region.height(...lonLatToSim(144.45, -37.25))).toBeGreaterThan(400); // Kyneton
  });

  it('has no step where the 60 km square meets the wider map', () => {
    for (let z = -50000; z <= 50000; z += 500) {
      for (const x of [-WIDE.half, WIDE.half]) expect(Math.abs(region.height(x - 1, z) - region.height(x + 1, z))).toBeLessThan(3);
    }
  });

  it('has highways beyond 60 km', () => {
    const roads = parseRoads(read('roads-outer.bin'), 5);
    expect(roads.length).toBeGreaterThan(1000);
  });

  it('shows labels only within 5 NM', () => {
    expect(SHOW_WITHIN).toBe(9260);
  });
});
