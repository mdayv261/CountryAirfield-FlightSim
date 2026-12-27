// @ts-expect-error node types are not part of the app build
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RegionAirfield } from '../src/world/regionAirfields';
import { runwayMarkings, stripeCount } from '../src/world/runwayMarkings';
import { mergeRunways } from '../src/world/trafficRoutes';

const fields = JSON.parse(readFileSync('public/region/airfields.json', 'utf8')) as RegionAirfield[];

describe('sealed runway markings', () => {
  it('puts piano keys and a number at both ends of every sealed runway', () => {
    let checked = 0;
    for (const f of fields) {
      const sealed = f.runways.filter((r) => r.surface === 'sealed');
      const bars = runwayMarkings(f.runways);
      const keys = bars.filter((b) => b.width === 1.8).length;
      const strips = mergeRunways(sealed);
      expect(keys).toBe(strips.reduce((n, s) => n + 2 * stripeCount(Math.max(...sealed.filter((r) => r.ref === s.ref).map((r) => r.width))), 0));
      for (const s of strips) {
        for (const end of [s.a, s.b]) {
          const numbers = bars.filter((b) => b.width === 0.75 && Math.hypot(b.a[0] - end[0], b.a[1] - end[1]) < 75);
          expect(numbers.length, `${f.name} ${s.ref}`).toBeGreaterThan(1);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('uses the CASA stripe counts and leaves grass runways unpainted', () => {
    expect([18, 23, 30, 45].map(stripeCount)).toEqual([4, 6, 8, 12]);
    expect(runwayMarkings(fields.find((f) => f.name === 'Tooradin')!.runways)).toEqual([]);
  });
});
