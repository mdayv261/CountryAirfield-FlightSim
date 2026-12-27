// @ts-expect-error
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sitePoints } from '../src/world/clubroom';
import { toLines, toPolygon } from '../src/world/hangars';
import { prepareAirfields } from '../src/world/regionAirfields';
import { alongTaxiways, regionField } from '../src/world/trafficRoutes';

const fields = prepareAirfields(JSON.parse(readFileSync('public/region/airfields.json', 'utf8')));

describe('grass airfield taxiways', () => {
  for (const name of ['Riddells Creek', 'Tooradin', 'Koo Wee Rup']) {
    it(`${name}: a taxiway runs from the apron to every threshold, clear of the buildings`, () => {
      const f = fields.find((a) => a.name === name)!;
      for (const stand of regionField(f).stands) for (const r of f.runways) {
        for (const end of [r.line[0], r.line[r.line.length - 1]]) {
          const way = alongTaxiways(f.taxiways, stand, end);
          expect(way, `${r.ref} ${end}`).not.toBeNull();
          expect(Math.hypot(way![way!.length - 1][0] - end[0], way![way!.length - 1][1] - end[1])).toBeLessThan(10);
        }
      }
      for (const p of f.taxiways.flat()) {
        for (const b of f.buildings) expect(toPolygon(p, b.outline)).toBeGreaterThan(2);
      }
      for (const p of sitePoints(f.clubroom!)) expect(toLines(p, f.taxiways)).toBeGreaterThan(5);
    });
  }
});
