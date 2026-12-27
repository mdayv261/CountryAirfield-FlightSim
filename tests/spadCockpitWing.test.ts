import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/aircraft';
import { wingPlan, wingY, ww1Aircraft } from '../src/aircraft/models/ww1/layout';
import { createSpad } from '../src/aircraft/models/ww1/spad';
import { Ww1Model } from '../src/aircraft/models/ww1/Ww1Model';
import { FixedWingAircraft } from '../src/physics/FixedWingAircraft';

// In the cockpit view only, the SPAD's upper wing is drawn narrower front to back, so that it
// hides less of the view ahead. The flight model and the outside view keep the true wing.

const spec = ww1Aircraft(AIRCRAFT.spadS13);
const upper = wingPlan(spec)[0];
const k = spec.cockpit.upperWingChord!;
const rear = upper.x - upper.chord / 2 + upper.chord * spec.cockpit.upperWingRear!; // the drawn wing's rear edge

describe("the SPAD's upper wing in the cockpit view", () => {
  it('is half the depth it was (0.92 of the true chord), and full size again outside', () => {
    expect(k).toBeCloseTo(0.92 / 2, 6);
    const model = new Ww1Model(new FixedWingAircraft(AIRCRAFT.spadS13));
    const wing = (model as unknown as { built: { upperWing: THREE.Group } }).built.upperWing;
    const extent = () => {
      model.object.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(wing); // the sim's axes: forward is -z
      return { front: b.min.z, back: b.max.z };
    };
    const full = extent();
    model.setExternal(false);
    const seat = extent();
    expect(seat.back - seat.front).toBeCloseTo((full.back - full.front) * k, 5);
    // Its front edge stays 0.92 of the chord ahead of the true trailing edge; the sky opens up behind it.
    expect(full.back - seat.front).toBeCloseTo((full.back - full.front) * 0.92, 2);
    expect(seat.back).toBeLessThan(full.back - 0.6);
    model.setExternal(true);
    expect(extent().front).toBeCloseTo(full.front, 5);
  });

  it('is met by every strut: each one reaches up into the narrowed wing', () => {
    const twins: THREE.Object3D[] = [];
    createSpad(spec).group.traverse((o) => void (o.userData.part === 'cockpitStrut' && twins.push(o)));
    expect(twins).toHaveLength(12); // 8 between the wings and 4 above the fuselage
    for (const t of twins) {
      const top = (t.userData.ends as Array<[number, number, number]>).reduce((p, q) => (q[1] > p[1] ? q : p));
      expect(top[0]).toBeGreaterThan(rear);
      expect(top[0]).toBeLessThan(rear + upper.chord * k);
      expect(top[1]).toBeCloseTo(wingY(upper, top[2]), 6); // up to the wing's centre line
    }
  });
});
