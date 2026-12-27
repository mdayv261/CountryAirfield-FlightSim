// @ts-expect-error node types are not part of the app build
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sitePoints } from '../src/world/clubroom';
import { toLines, toPolygon } from '../src/world/hangars';
import { prepareAirfields, type RegionAirfield } from '../src/world/regionAirfields';
import { fieldStart } from '../src/world/startPositions';

const fields = prepareAirfields(JSON.parse(readFileSync('public/region/airfields.json', 'utf8')) as RegionAirfield[]);

describe('clubrooms', () => {
  it('every airfield with buildings has one, clear of buildings, runways and your start', () => {
    for (const f of fields.filter((q) => q.buildings.length && !q.airport)) {
      expect(f.clubroom, f.name).toBeDefined();
      const s = fieldStart(fields, f.name)!;
      for (const p of sitePoints(f.clubroom!)) {
        for (const b of f.buildings) expect(toPolygon(p, b.outline), f.name).toBeGreaterThan(f.name === 'Moorabbin' ? 1 : 6); // Moorabbin's stands on a mapped plot
        for (const r of f.runways) expect(toLines(p, [r.line]), f.name).toBeGreaterThan(r.width / 2 + 30);
        expect(Math.hypot(p[0] - s.x, p[1] - s.z)).toBeGreaterThan(20);
      }
    }
  });

  it('Moorabbin\'s clubroom replaces the building beside the control tower', () => {
    const f = fields.find((a) => a.name === 'Moorabbin')!;
    const { x, z } = f.clubroom!;
    expect(Math.hypot(x - f.tower![0], z - f.tower![1])).toBeLessThan(60);
    for (const b of f.buildings) expect(toPolygon([x, z], b.outline)).toBeGreaterThan(0);
  });

  it('Riddells Creek\'s two blocks are one clubroom', () => {
    const f = fields.find((a) => a.name === 'Riddells Creek')!;
    expect(f.buildings).toHaveLength(5);
    expect(f.clubroom!.x).toBeCloseTo(-41038, -1);
    expect(f.clubroom!.z).toBeCloseTo(-87128, -1);
  });

  it('Koo Wee Rup has one hangar, the clubroom to its right, and a clear view of the strip', () => {
    const k = fields.find((a) => a.name === 'Koo Wee Rup')!;
    expect(k.buildings).toHaveLength(1);
    const hangar = k.buildings[0].outline;
    const east = Math.max(...hangar.map((p) => p[0]));
    for (const p of sitePoints(k.clubroom!)) {
      expect(p[0]).toBeGreaterThan(east + 3);
      // Nothing between the clubroom and the runway.
      expect(toPolygon([p[0], p[1] + 25], hangar)).toBeGreaterThan(0);
    }
  });

  it('every grass strip is 18 m wide, and the Koo Wee Rup apron is at the hangar doors', () => {
    for (const f of fields) for (const r of f.runways) if (r.surface === 'grass') expect(r.width).toBe(18);
    const k = fields.find((a) => a.name === 'Koo Wee Rup')!;
    for (const p of k.aprons[0]) expect(toPolygon(p, k.buildings[0].outline)).toBeLessThan(21);
  });

  it('Koo Wee Rup has a grass strip, a hangar and a clubroom', () => {
    const f = fields.find((a) => a.name === 'Koo Wee Rup')!;
    expect(f.runways.map((r) => [r.ref, r.surface])).toEqual([['09/27', 'grass']]);
    expect(f.buildings.length).toBeGreaterThan(0);
    expect(f.clubroom).toBeDefined();
  });
});
