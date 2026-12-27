// @ts-expect-error: the project has no Node type definitions; Vitest runs in Node.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { surfaceAt } from '../src/physics/surfaces';
import { Region, setRegion } from '../src/world/region';
import { onRoad, parseRoads, setRoads } from '../src/world/roads';
import { setAirfields, type RegionAirfield } from '../src/world/regionAirfields';

const bytes = readFileSync('public/region/terrain.bin');
const far = readFileSync('public/region/outer.bin');
const region = new Region(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  far.buffer.slice(far.byteOffset, far.byteOffset + far.byteLength),
);
const fields = JSON.parse(readFileSync('public/region/airfields.json', 'utf8')) as RegionAirfield[];

beforeAll(() => {
  setRegion(region);
  setAirfields(fields);
  const r = readFileSync('public/region/roads.bin');
  setRoads(parseRoads(r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength)));
});
afterAll(() => {
  setRegion(null);
  setAirfields([]);
  setRoads([]);
});

/** Points every 20 m along a runway. */
function* along(line: [number, number][]): Generator<[number, number]> {
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1], line[k]];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 20);
    for (let i = 0; i <= n; i++) yield [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
  }
}

describe('other airfields', () => {
  it('has them all', () => {
    expect(fields.map((f) => f.name)).toEqual(['Avalon', 'Bacchus Marsh', 'Riddells Creek', 'Kyneton', 'Point Cook', 'Moorabbin', 'Tooradin', 'Koo Wee Rup', 'Phillip Island', 'Melbourne', 'Essendon']);
  });

  it('has dry, level runways', () => {
    for (const f of fields) {
      for (const r of f.runways) {
        const heights = [...along(r.line)].map(([x, z]) => {
          expect(region.water(x, z), `${f.name} ${r.ref} is in water`).toBe(false);
          return region.height(x, z);
        });
        expect(Math.max(...heights) - Math.min(...heights), `${f.name} ${r.ref}`).toBeLessThan(0.05);
      }
    }
  });

  it('keeps main roads off the runways', () => {
    for (const f of fields) {
      for (const r of f.runways) for (const [x, z] of along(r.line)) expect(onRoad(x, z, 0), `${f.name} ${r.ref}`).toBe(false);
    }
  });

  it('gives sealed friction on Moorabbin and grass friction elsewhere', () => {
    for (const f of fields) {
      const r = f.runways[0];
      const [a, b] = [r.line[0], r.line[1]];
      const want = r.surface === 'sealed' ? 'asphalt' : 'grass';
      expect(surfaceAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), f.name).toBe(want);
    }
  });
});
