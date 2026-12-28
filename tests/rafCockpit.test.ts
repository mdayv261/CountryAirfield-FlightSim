import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RafCockpit3d, type CockpitState } from '../src/cockpit/raf/RafCockpit3d';

const still: CockpitState = { elevator: 0, aileron: 0, rudder: 0, throttle: 0, propLever: 1, trim: 0, brake: 0, gearDown: true, boost: false, mixtureCutOff: false, flaps: 0 };

/** Where a named moving part's far end is, in the cockpit's axes (x forward, y up, z right). */
function tip(state: Partial<CockpitState>, part: string, local: [number, number, number]) {
  const c = new RafCockpit3d('spitfire', 50);
  c.update({ ...still, ...state }, {}, 0);
  c.group.updateMatrixWorld(true);
  return c.group.getObjectByName(part)!.localToWorld(new THREE.Vector3(...local));
}

describe('RAF cockpit controls', () => {
  it('move the way the pilot moves them', () => {
    expect(tip({ elevator: 1 }, 'column', [0, 0.5, 0]).x).toBeLessThan(tip({}, 'column', [0, 0.5, 0]).x); // back
    expect(tip({ aileron: 1 }, 'spade', [0, 0.2, 0]).z).toBeGreaterThan(0.03); // right
    expect(tip({ rudder: 1 }, 'pedalRight', [0, 0, 0]).x).toBeGreaterThan(tip({ rudder: 1 }, 'pedalLeft', [0, 0, 0]).x);
    expect(tip({ throttle: 1 }, 'throttle', [0, 0.14, 0]).x).toBeGreaterThan(tip({}, 'throttle', [0, 0.14, 0]).x); // forward
    expect(tip({ trim: 1 }, 'trim', [0, 0.085, 0]).x).toBeLessThan(tip({}, 'trim', [0, 0.085, 0]).x); // nose up: aft
    expect(tip({ gearDown: false }, 'gear', [0, -0.14, 0]).x).toBeGreaterThan(tip({}, 'gear', [0, -0.14, 0]).x); // forward to raise
    expect(tip({ propLever: 1 }, 'prop', [0, 0.18, 0]).x).toBeGreaterThan(tip({ propLever: 0 }, 'prop', [0, 0.18, 0]).x); // fine: forward
    expect(tip({ throttle: 1, boost: true }, 'throttle', [0, 0.17, 0]).x).toBeGreaterThan(tip({ throttle: 1 }, 'throttle', [0, 0.17, 0]).x); // +12
    expect(tip({ mixtureCutOff: true }, 'mixture', [0, 0.16, 0]).x).toBeLessThan(0.37); // cut-off: aft
    expect(tip({}, 'mixture', [0, 0.16, 0]).x).toBeGreaterThan(0.37); // full rich: forward of its pivot
  });
});
