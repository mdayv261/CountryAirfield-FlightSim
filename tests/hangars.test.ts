// @ts-expect-error node types are not part of the app build
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { doorFace, hangarShape } from '../src/world/hangars';
import { prepareAirfields, type RegionAirfield } from '../src/world/regionAirfields';
import { fieldStart } from '../src/world/startPositions';

const fields = prepareAirfields(JSON.parse(readFileSync('public/region/airfields.json', 'utf8')) as RegionAirfield[]);
const hangars = (f: RegionAirfield) => f.buildings.flatMap((b) => {
  const shape = hangarShape(f, b.outline);
  return shape ? [{ b, shape, face: doorFace(f, b.outline, shape) }] : [];
});

describe('hangars', () => {
  it('every airfield with buildings has hangars', () => {
    for (const f of fields.filter((q) => q.buildings.length)) expect(hangars(f).length, f.name).toBeGreaterThan(0);
  });

  it('Kyneton has four, with doors facing east onto the apron', () => {
    const list = hangars(fields.find((f) => f.name === 'Kyneton')!);
    expect(list).toHaveLength(4);
    for (const h of list) expect(h.face.heading).toBeCloseTo(90, 0);
  });

  it('you start in front of a set of hangar doors', () => {
    for (const f of fields.filter((q) => q.buildings.length)) {
      const s = fieldStart(fields, f.name)!;
      expect(hangars(f).some((h) => Math.hypot(h.face.x - s.door!.x, h.face.z - s.door!.z) < 0.1), f.name).toBe(true);
    }
  });
});
