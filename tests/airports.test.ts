// @ts-expect-error
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toPolygon } from '../src/world/hangars';
import { prepareAirfields } from '../src/world/regionAirfields';
import { fieldStart } from '../src/world/startPositions';

const fields = prepareAirfields(JSON.parse(readFileSync('public/region/airfields.json', 'utf8')));
const port = (name: string) => fields.find((f) => f.name === name)!;
const lengths = (name: string) => Object.fromEntries(port(name).runways.map((r) =>
  [r.ref, Math.hypot(r.line[r.line.length - 1][0] - r.line[0][0], r.line[r.line.length - 1][1] - r.line[0][1])]));

describe('Melbourne and Essendon airports', () => {
  it('have runways within 25 m of the lengths on the Airservices charts', () => {
    const [ml, en] = [lengths('Melbourne'), lengths('Essendon')];
    for (const [got, want] of [[ml['16/34'], 3657], [ml['09/27'], 2286], [en['17/35'], 1503], [en['08/26'], 1921]]) {
      expect(Math.abs(got - want)).toBeLessThan(25);
    }
  });

  it('have terminals, a control tower at Melbourne and air bridges there', () => {
    expect(port('Melbourne').airport!.terminals.length).toBeGreaterThan(3);
    expect(port('Melbourne').airport!.bridges.length).toBeGreaterThan(10);
    expect(port('Melbourne').tower).not.toBeNull();
    expect(port('Essendon').airport!.terminals.length).toBeGreaterThan(0);
    // Essendon's tower stands west of runway 17/35, at the south end of the hangar row.
    const [x, z] = port('Essendon').tower!;
    expect(Math.hypot(x + 25390, z + 59740)).toBeLessThan(10);
  });

  it('park jets clear of each other and the terminals', () => {
    for (const name of ['Melbourne', 'Essendon']) {
      const { jets, terminals, jetLength } = port(name).airport!;
      expect(jets.length).toBeGreaterThan(5);
      jets.forEach((j, i) => {
        for (const t of terminals) expect(toPolygon([j.x, j.z], t.outline)).toBeGreaterThan(jetLength / 2 - 1);
        for (const k of jets.slice(i + 1)) expect(Math.hypot(j.x - k.x, j.z - k.z)).toBeGreaterThan(jetLength);
      });
    }
  });

  it('can start at Essendon, clear of its buildings and jets', () => {
    const s = fieldStart(fields, 'Essendon')!;
    const f = port('Essendon');
    for (const b of [...f.buildings, ...f.airport!.blocks, ...f.airport!.terminals]) expect(toPolygon([s.x, s.z], b.outline)).toBeGreaterThan(6);
    for (const j of f.airport!.jets) expect(Math.hypot(j.x - s.x, j.z - s.z)).toBeGreaterThan(20);
  });
});

describe('Essendon start', () => {
  it('is on the apron, in front of the hangar nearest the control tower, clear of buildings', () => {
    const fields = prepareAirfields(JSON.parse(readFileSync('public/region/airfields.json', 'utf8')));
    const f = fields.find((a) => a.name === 'Essendon')!;
    const s = fieldStart(fields, 'Essendon')!;
    expect(Math.hypot(s.x - f.tower![0], s.z - f.tower![1])).toBeLessThan(80);
    expect(f.aprons.some((a) => toPolygon([s.x, s.z], a) === 0)).toBe(true);
    for (const b of f.buildings) expect(toPolygon([s.x, s.z], b.outline)).toBeGreaterThan(7);
  });
});

