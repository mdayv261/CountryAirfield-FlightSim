// @ts-expect-error: the project has no Node type definitions; Vitest runs in Node.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HANGAR_PLOTS } from '../src/world/tyabb';
import { simRect } from '../src/world/layout';
import { prepareAirfields, regionPavement, setAirfields, type RegionAirfield } from '../src/world/regionAirfields';
import { fieldStart, START_FIELDS, toPolygon, tyabbHangarStart } from '../src/world/startPositions';
import { PARKED } from '../src/world/traffic';
import { regionField } from '../src/world/trafficRoutes';

const fields = prepareAirfields(JSON.parse(readFileSync('public/region/airfields.json', 'utf8')) as RegionAirfield[]);
const away = START_FIELDS.filter((n) => n !== 'Tyabb');

describe('start positions', () => {
  it.each(away)('%s has a start clear of buildings and parked aircraft', (name) => {
    const f = fields.find((a) => a.name === name)!;
    const s = fieldStart(fields, name)!;
    expect(s).not.toBeNull();
    for (const b of f.buildings) expect(toPolygon([s.x, s.z], b.outline)).toBeGreaterThanOrEqual(7);
    if (name !== 'Phillip Island') {
      expect(s.door).toBeDefined();
      expect(s.x >= f.flat.minX && s.x <= f.flat.maxX && s.z >= f.flat.minZ && s.z <= f.flat.maxZ).toBe(true);
      const rad = (s.heading * Math.PI) / 180;
      for (const p of regionField(f).stands) {
        expect(Math.hypot(p[0] - s.x, p[1] - s.z)).toBeGreaterThanOrEqual(16);
        // Nothing parked straight ahead.
        const ahead = (p[0] - s.x) * Math.sin(rad) - (p[1] - s.z) * Math.cos(rad);
        const side = (p[0] - s.x) * Math.cos(rad) + (p[1] - s.z) * Math.sin(rad);
        expect(ahead > 0 && ahead < 40 && Math.abs(side) < 8).toBe(false);
      }
    }
  });

  it('Phillip Island starts at the southern (35) threshold, heading about north', () => {
    const s = fieldStart(fields, 'Phillip Island')!;
    expect(s.z).toBeCloseTo(28789, 0);
    expect(s.heading).toBeCloseTo(2, 0);
  });

  it('Tyabb hangar start is clear of hangars and parked aircraft', () => {
    const s = tyabbHangarStart();
    for (const p of HANGAR_PLOTS) {
      const r = simRect(p);
      const gap = Math.hypot(Math.max(0, Math.abs(s.x - r.cx) - r.sizeX / 2), Math.max(0, Math.abs(s.z - r.cz) - r.sizeZ / 2));
      expect(gap).toBeGreaterThanOrEqual(7);
    }
    for (const [, x, z] of PARKED) expect(Math.hypot(x - s.x, z - s.z)).toBeGreaterThan(16);
  });

  it('Kyneton has four hangars, a concrete apron and a gravel taxiway to each threshold', () => {
    const f = fields.find((a) => a.name === 'Kyneton')!;
    expect(f.buildings).toHaveLength(4);
    setAirfields(fields);
    expect(regionPavement(-65675, -114680)).toBe('asphalt');
    expect(regionPavement(-65565.5, -115220)).toBe('gravel');
    expect(regionPavement(-65611, -114540)).toBe('gravel');
    setAirfields([]);
  });
});
