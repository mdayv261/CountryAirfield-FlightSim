// @ts-expect-error: the project has no Node type definitions; Vitest runs in Node.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Obstacles } from '../src/physics/crash';
import { createBuildings } from '../src/world/buildings';
import type { RegionAirfield } from '../src/world/regionAirfields';
import { Traffic, TYABB_FIELD, type Flyer } from '../src/world/traffic';
import {
  arrivalRoute, inCircuit, PERFORMANCE, regionField, rulesFor, runwaysInUse, sampleRoute, STRAIGHT_IN_M, taxiPath, tourRoute,
  type RunwayEnd, type XZ,
} from '../src/world/trafficRoutes';

const airfields = JSON.parse(readFileSync('public/region/airfields.json', 'utf8')) as RegionAirfield[];
const fields = [TYABB_FIELD, ...airfields.map(regionField)];
const field = (name: string) => fields.find((f) => f.name === name)!;
/** Distance right (+) of the landing direction. */
const rightOf = (end: RunwayEnd, x: number, z: number) => -(x - end.threshold[0]) * end.dir[1] + (z - end.threshold[1]) * end.dir[0];

describe('runway in use', () => {
  it('Tyabb keeps the circuit east of the field, whichever way it lands, and never uses 08/26', () => {
    const [south] = runwaysInUse(TYABB_FIELD, 180, 10); // southerly: land on 17
    const [north] = runwaysInUse(TYABB_FIELD, 0, 10);
    expect([north.number, south.number].sort()).toEqual(['17', '35']);
    for (const end of [north, south]) expect(inCircuit(end, 500, 600)[0]).toBeGreaterThan(400);
    expect(runwaysInUse(TYABB_FIELD, 270, 30)[0].number).toMatch(/17|35/);
  });

  it('picks the runway into wind and the published circuit direction', () => {
    expect(runwaysInUse(field('Tooradin'), 55, 12)[0]).toMatchObject({ number: '04', side: 'right' });
    expect(runwaysInUse(field('Kyneton'), 180, 12)[0]).toMatchObject({ number: '18', side: 'right' });
    expect(runwaysInUse(field('Kyneton'), 0, 0)[0]).toMatchObject({ number: '36', side: 'left' });
  });

  it('Moorabbin uses both parallel runways, each taking arrivals from its own quarter', () => {
    const p = PERFORMANCE.decathlon;
    for (const [wind, expected] of [[0, { '35L': 'SW', '35R': 'SE' }], [180, { '17R': 'NW', '17L': 'NE' }]] as const) {
      const got: Record<string, string> = {};
      for (const end of runwaysInUse(field('Moorabbin'), wind, 10))
        for (const join of rulesFor('Moorabbin').joins) {
          const start = arrivalRoute(join, end, p, p.height, true)[0];
          const from = (start.z > end.threshold[1] ? 'S' : 'N') + (start.x > end.threshold[0] ? 'E' : 'W');
          expect(from).toBe((expected as Record<string, string>)[end.number]);
          got[end.number] = from;
        }
      expect(got).toEqual(expected);
    }
  });

  it('long finals are flown at Moorabbin and Avalon, not at Tyabb, Kyneton, Point Cook or Bacchus Marsh', () => {
    for (const name of ['Moorabbin', 'Avalon']) expect(rulesFor(name).joins).toContain('straight');
    for (const name of ['Tyabb', 'Kyneton', 'Point Cook', 'Bacchus Marsh']) expect(rulesFor(name).joins).not.toContain('straight');
    expect(rulesFor('Tyabb').joins).toEqual(['downwind', 'crosswind', 'overhead']);
  });
});

describe('joining the circuit', () => {
  const [end] = runwaysInUse(field('Tooradin'), 55, 12);
  const p = PERFORMANCE.decathlon;

  it('a straight-in is established on the centreline more than 3 NM out', () => {
    const route = arrivalRoute('straight', end, p, p.height);
    const lined = route.find((w) => Math.abs(rightOf(end, w.x, w.z)) < 1)!;
    expect(Math.hypot(lined.x - end.threshold[0], lined.z - end.threshold[1])).toBeGreaterThanOrEqual(STRAIGHT_IN_M);
  });

  it('crosswind comes from the other side; downwind from the circuit side; overhead is 500 ft high', () => {
    const k = end.side === 'right' ? 1 : -1;
    const start = (join: 'crosswind' | 'downwind' | 'overhead') => arrivalRoute(join, end, p, p.height)[0];
    expect(rightOf(end, start('crosswind').x, start('crosswind').z) * k).toBeLessThan(0);
    expect(rightOf(end, start('downwind').x, start('downwind').z) * k).toBeGreaterThan(p.width);
    expect(start('overhead').h - p.height).toBeCloseTo(152, 0);
  });

  it('every trip is continuous, stays above ground, and lands back on the runway', () => {
    for (const f of fields)
      for (const join of rulesFor(f.name).joins) {
        const [e] = runwaysInUse(f, 0, 0);
        const route = sampleRoute(tourRoute(f, e, p, p.height, f.stands[0], join));
        for (let i = 1; i < route.length; i++) expect(route[i].s - route[i - 1].s).toBeLessThan(40);
        for (const q of route) expect(q.h).toBeGreaterThanOrEqual(0);
        for (const tag of ['stand', 'taxi', 'hold', 'runway', 'air', 'final']) expect(route.some((q) => q.tag === tag)).toBe(true);
        for (const q of route) if (q.tag === 'runway') expect(Math.abs(rightOf(e, q.x, q.z))).toBeLessThan(20);
      }
  });

  it('Tyabb stands and taxi routes are clear of the buildings', () => {
    const { footprints, houses } = createBuildings();
    const obstacles = new Obstacles([...footprints, ...houses]);
    for (const wind of [0, 180])
      for (const stand of TYABB_FIELD.stands) {
        const path = taxiPath(TYABB_FIELD, runwaysInUse(TYABB_FIELD, wind, 10)[0], stand);
        path.slice(1).forEach((b: XZ, i) => {
          for (let t = 0; t <= 1; t += 0.01)
            expect(obstacles.hit(new THREE.Vector3(path[i][0] + (b[0] - path[i][0]) * t, 1, path[i][1] + (b[1] - path[i][1]) * t))).toBeNull();
        });
      }
  });
});

describe('traffic in motion', () => {
  const run = (traffic: Traffic, seconds: number, player: THREE.Vector3 | null, each: (f: Flyer) => void) => {
    for (let t = 0; t < seconds; t += 0.1) {
      traffic.update(0.1, player);
      traffic.flyers.forEach(each);
    }
  };

  /** Repeatable "random" numbers. */
  const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  it('every airfield has four flying (Tyabb four more parked), with random types and purposes', () => {
    const traffic = new Traffic(() => 0, airfields, seeded(7));
    for (const f of fields.filter((q) => !airfields.some((a) => a.name === q.name && a.airport))) expect(traffic.flyers.filter((q) => q.field.name === f.name)).toHaveLength(f.name === 'Tyabb' ? 8 : 4);
    expect(new Set(traffic.flyers.map((f) => f.kind)).size).toBe(3);
    expect(new Set(traffic.flyers.map((f) => f.role)).size).toBe(2);
    const other = new Traffic(() => 0, airfields, seeded(99));
    expect(other.flyers.map((f) => f.kind + f.role)).not.toEqual(traffic.flyers.map((f) => f.kind + f.role));
  });

  it('parked aircraft set off, fly, taxi in and park again; nothing jumps or shares a spot', () => {
    const traffic = new Traffic(() => 0, airfields, seeded(11));
    const seen = new Map<Flyer, { trips: Set<string>; landed: number; was: boolean; last: THREE.Vector3 }>();
    let west = 0;
    let most = 0;
    let t = 0;
    run(traffic, 4000, null, (f) => {
      const m = seen.get(f) ?? { trips: new Set<string>(), landed: 0, was: f.parked, last: f.position.clone() };
      expect(f.position.distanceTo(m.last)).toBeLessThan(12);
      m.last.copy(f.position);
      if (f.parked && !m.was) m.landed++;
      if (!f.parked && m.was) m.trips.add(f.role);
      m.was = f.parked;
      seen.set(f, m);
      if (f.field === TYABB_FIELD) {
        west = Math.min(west, f.role === 'circuit' && !f.parked ? f.position.x : 0);
        if (++t % 800 === 0) {
          const parked = traffic.flyers.filter((q) => q.field === f.field && q.parked);
          expect(new Set(parked.map((q) => q.spot)).size).toBe(parked.length);
          most = Math.max(most, traffic.flyers.filter((q) => q.field === f.field && !q.parked).length);
        }
      }
    });
    for (const [f, m] of seen) expect(m.landed, `${f.field.name} ${f.slot} never got home`).toBeGreaterThan(0);
    expect(new Set([...seen.values()].flatMap((m) => [...m.trips])).size).toBe(2);
    expect(most).toBeLessThanOrEqual(4);
    // The Tyabb circuit is never flown west of the field.
    expect(west).toBeGreaterThan(-120);
  }, 60_000);

  it('taildraggers sit tail down when parked or taxiing, and level off only at speed', () => {
    const traffic = new Traffic(() => 0, [], seeded(3));
    const nose = new THREE.Vector3();
    const pitch = (f: Flyer) => (Math.asin(nose.set(0, 0, -1).applyQuaternion(f.orientation).y) * 180) / Math.PI;
    let slow = 0;
    let fast = 0;
    run(traffic, 1500, null, (f) => {
      if (f.kind === 'gyro' || !f.model) return;
      const q = f.route[f.index];
      if (f.parked || q.tag === 'taxi' || q.tag === 'hold' || q.tag === 'stand') {
        if (f.parked || f.tail === 0) {
          expect(pitch(f)).toBeGreaterThan(9);
          slow++;
        }
      } else if (q.tag === 'runway' && f.tail === 1 && q.h === 0) {
        expect(Math.abs(pitch(f))).toBeLessThan(3);
        fast++;
      }
    });
    expect(slow).toBeGreaterThan(100);
    expect(fast).toBeGreaterThan(10);
  });

  it('goes around, and holds short, while the pilot is on the runway', () => {
    const traffic = new Traffic(() => 0, [], seeded(7));
    const player = new THREE.Vector3(0, 1, 100);
    let closest = Infinity;
    run(traffic, 900, player, (f) => {
      closest = Math.min(closest, f.position.distanceTo(player));
    });
    expect(closest).toBeGreaterThan(25);
  });
});
