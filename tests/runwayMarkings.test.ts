// @ts-expect-error node types are not part of the app build
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RegionAirfield } from '../src/world/regionAirfields';
import { distanceMarkings, runwayMarkings, stripeCount } from '../src/world/runwayMarkings';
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

  it('has thick aiming stripes and thin touchdown zone stripes that fit on the runway', () => {
    const thin = (w: number, l: number) => distanceMarkings(w, l).filter((m) => !m.aiming).map((m) => m.from);
    expect(thin(45, 1503)).toEqual([150, 450]);
    expect(distanceMarkings(45, 1372)).toEqual([]);
    expect(thin(60, 3650)).toEqual([150, 300, 600, 750, 900]);
    expect(distanceMarkings(60, 3650)[0]).toMatchObject({ from: 400, width: 9 });
    for (const w of [10, 18, 24]) expect(distanceMarkings(w, 1500)).toEqual([]);
    for (const w of [30, 45, 60]) {
      for (const m of distanceMarkings(w, 1500)) expect(m.offset + m.width / 2).toBeLessThan(w / 2);
    }
    // Every sealed runway 30 m wide and 1,500 m long gets a thick stripe each side at both ends.
    for (const f of fields) {
      for (const s of mergeRunways(f.runways.filter((r) => r.surface === 'sealed'))) {
        const width = Math.max(...f.runways.filter((r) => r.ref === s.ref).map((r) => r.width));
        const [aim] = distanceMarkings(width, Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]));
        if (!aim) continue;
        const bars = runwayMarkings(f.runways).filter((b) => b.width === aim.width);
        for (const end of [s.a, s.b]) {
          expect(bars.filter((b) => Math.abs(Math.hypot(b.a[0] - end[0], b.a[1] - end[1]) - Math.hypot(aim.from, aim.offset)) < 1).length).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });

  it('uses the CASA stripe counts and leaves grass runways unpainted', () => {
    expect([18, 23, 30, 45].map(stripeCount)).toEqual([4, 6, 8, 12]);
    expect(runwayMarkings(fields.find((f) => f.name === 'Tooradin')!.runways)).toEqual([]);
  });
});
