// @ts-expect-error: the project has no Node type definitions; Vitest runs in Node.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { LANDMARKS } from '../src/world/landmarks';
import { lonLatToSim, Region, setRegion, WIDE } from '../src/world/region';
import { parseRoads, setRoads } from '../src/world/roads';
import { cerberusBlocks, housesInCell, setTowns, urbanAt, type Places } from '../src/world/towns';

const read = (name: string): ArrayBuffer => {
  const b = readFileSync(`public/region/${name}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const places = JSON.parse(readFileSync('public/region/places.json', 'utf8')) as Places;

beforeAll(() => {
  setRegion(new Region(read('terrain.bin')));
  setRoads(parseRoads(read('roads.bin')));
  setTowns(new Uint8Array(read('urban.bin')), places);
});

/** Built-up cells within 1 km of a place. */
function builtNear(lat: number, lon: number): number {
  const [x, z] = lonLatToSim(lon, lat);
  let n = 0;
  for (let dx = -1000; dx <= 1000; dx += 100) for (let dz = -1000; dz <= 1000; dz += 100) if (urbanAt(x + dx, z + dz)) n++;
  return n;
}

describe('towns and landmarks', () => {
  it('has buildings at the main towns and none on French Island', () => {
    for (const name of ['Frankston', 'Mornington', 'Hastings', 'Somerville', 'Sorrento', 'Cowes']) {
      const l = LANDMARKS.find((m) => m.name === name)!;
      expect(builtNear(l.lat, l.lon), name).toBeGreaterThan(20);
    }
    expect(builtNear(-38.35, 145.36)).toBe(0);
  });

  it('keeps houses off the water', () => {
    const [x, z] = lonLatToSim(145.1264, -38.1457);
    const i = Math.round((x + WIDE.half) / WIDE.cell);
    const j = Math.round((z + WIDE.half) / WIDE.cell);
    const region = new Region(read('terrain.bin'));
    for (let a = -10; a <= 10; a++) for (let b = -10; b <= 10; b++) for (const h of housesInCell(i + a, j + b)) expect(region.water(h.x, h.z)).toBe(false);
  });

  it('builds the barracks at HMAS Cerberus', () => {
    expect(cerberusBlocks(places.cerberus).houses.length).toBeGreaterThan(30);
  });
});
