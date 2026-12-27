import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/aircraft';
import { deckHeight, fuselageTop } from '../src/aircraft/models/ww1/cockpit/parts';
import { anchors, ww1Aircraft } from '../src/aircraft/models/ww1/layout';
import { createN11 } from '../src/aircraft/models/ww1/n11';
import { mpsToKt } from '../src/core/units';

// The Nieuport 11 has the Sopwith Camel's cockpit, placed so that it looks the same from the
// pilot's seat, and a metal nose that runs smoothly into the engine cowling.

const n11 = AIRCRAFT.nieuport11;
const camel = AIRCRAFT.sopwithCamel;
const [n, c] = [n11.vintage!, camel.vintage!];

describe('the Nieuport 11 cockpit', () => {
  it("has the Camel's instruments and fittings, in the same places and sizes", () => {
    const layout = (d: typeof n11) => d.panel!.gauges.map(({ kind, at_m, diameter_m }) => ({ kind, at_m, diameter_m }));
    expect(layout(n11)).toEqual(layout(camel));
    expect(n.cockpit.fittings).toEqual(c.cockpit.fittings);
    expect(n.cockpit.style).toMatchObject({ leather: c.cockpit.style.leather, plywood: c.cockpit.style.plywood, bezel: c.cockpit.style.bezel });
  });

  it('keeps its own red line and fuel scale', () => {
    const gauge = (kind: string) => n11.panel!.gauges.find((g) => g.kind === kind)!;
    expect(gauge('asi').redline).toBe(Math.floor(mpsToKt(n11.limits.vne_mps!)));
    expect(gauge('fuel').max).toBe(70);
  });

  it("sits where the Camel's does, seen from the eye", () => {
    const [dx, dy] = [n.eye_m[0] - c.eye_m[0], n.eye_m[1] - c.eye_m[1]];
    const [a, b] = [n.cockpit, c.cockpit];
    expect(a.opening.front - b.opening.front).toBeCloseTo(dx, 6);
    expect(a.opening.back - b.opening.back).toBeCloseTo(dx, 6);
    expect(a.opening.frontArch! - b.opening.frontArch!).toBeCloseTo(dy, 6);
    expect(a.panel.x - b.panel.x).toBeCloseTo(dx, 6);
    expect(a.panel.topY - b.panel.topY).toBeCloseTo(dy, 6);
    expect(a.stick.x - b.stick.x).toBeCloseTo(dx, 6);
    // The dials (the sim's axes: y up, z back).
    expect(n11.panel!.position_m[1] - camel.panel!.position_m[1]).toBeCloseTo(dy, 6);
    expect(n11.panel!.position_m[2] - camel.panel!.position_m[2]).toBeCloseTo(-dx, 6);
  });

  it('has a deck that rises smoothly into the cowling, below the line of sight', () => {
    const spec = ww1Aircraft(n11);
    const { stations } = createN11(spec);
    const deck = n.cockpit.decking;
    const rear = anchors(spec).noseX - 0.41; // the cowling's rear edge
    const cowlTop = 0.02 + (n.shape.cowlingDiameter / 2) * 0.95;
    expect(deck.to).toBeGreaterThan(rear);
    expect(Math.abs(deckHeight(stations, deck.to, 0, null) - cowlTop)).toBeLessThan(0.01);
    let last = fuselageTop(stations, n.cockpit.panel.x, 0);
    for (let x = n.cockpit.panel.x; x <= deck.to; x += 0.05) {
      const y = fuselageTop(stations, x, 0);
      expect(Math.abs(y - last)).toBeLessThan(0.012); // no step
      expect(y).toBeLessThan(n.eye_m[1] - 0.1);
      last = y;
    }
  });
});
