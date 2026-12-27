import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/aircraft';
import { archHeight } from '../src/aircraft/models/ww1/cockpit/parts';
import { ww1Aircraft } from '../src/aircraft/models/ww1/layout';
import { createSpad } from '../src/aircraft/models/ww1/spad';

describe("the SPAD S.XIII's compass", () => {
  const spad = AIRCRAFT.spadS13;
  const get = (kind: string) => spad.panel!.gauges.find((g) => g.kind === kind)!;
  const compass = get('compass');

  it("is the size of the Nieuport's", () => {
    expect(compass.diameter_m).toBe(AIRCRAFT.nieuport11.panel!.gauges.find((g) => g.kind === 'compass')!.diameter_m);
  });

  it('is centred level with the tops of the RPM and airspeed dials, clear of every other dial', () => {
    const tops = ['tacho', 'asi'].map((k) => get(k).at_m[1] + get(k).diameter_m / 2);
    expect(Math.abs(compass.at_m[1] - (tops[0] + tops[1]) / 2)).toBeLessThan(0.001);
    for (const g of spad.panel!.gauges) {
      if (g === compass) continue;
      const gap = Math.hypot(g.at_m[0] - compass.at_m[0], g.at_m[1] - compass.at_m[1]);
      expect(gap, g.kind).toBeGreaterThan((g.diameter_m + compass.diameter_m) / 2 * 1.05);
    }
  });

  it('is clear of the leather rim above it', () => {
    const c = spad.vintage!.cockpit;
    const rim = archHeight(createSpad(ww1Aircraft(spad)).stations, c.opening, 0) - c.opening.rimRadius;
    expect(spad.panel!.position_m[1] + compass.at_m[1] + compass.diameter_m / 2 * 1.12).toBeLessThan(rim);
  });
});
