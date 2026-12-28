import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Bf109Cockpit3d } from '../src/cockpit/bf109/Bf109Cockpit3d';
import type { CockpitState } from '../src/cockpit/raf/RafCockpit3d';

const still: CockpitState = { elevator: 0, aileron: 0, rudder: 0, throttle: 0, propLever: 0, trim: 0, brake: 0, gearDown: true, boost: false, mixtureCutOff: false, flaps: 0 };

/** Where a point on a named moving part is, in the cockpit's axes (x forward, y up, z right). */
function at(state: Partial<CockpitState>, part: string, local: [number, number, number]) {
  const c = new Bf109Cockpit3d(100);
  c.update({ ...still, ...state }, {}, 0);
  c.group.updateMatrixWorld(true);
  return c.group.getObjectByName(part)!.localToWorld(new THREE.Vector3(...local));
}

describe('Bf 109 cockpit controls', () => {
  it('move the way the pilot moves them', () => {
    expect(at({ elevator: 1 }, 'column', [0, 0.5, 0]).x).toBeLessThan(at({}, 'column', [0, 0.5, 0]).x); // back
    expect(at({ aileron: 1 }, 'grip', [0, 0.3, 0]).z).toBeGreaterThan(at({}, 'grip', [0, 0.3, 0]).z); // right
    expect(at({ rudder: 1 }, 'pedalRight', [0, 0, 0]).x).toBeGreaterThan(at({ rudder: 1 }, 'pedalLeft', [0, 0, 0]).x);
    for (const [part, key] of [['throttle', 'throttle'], ['prop', 'propLever']] as const) {
      expect(at({ [key]: 1 }, part, [0, 0.18, 0]).x).toBeGreaterThan(at({ [key]: 0 }, part, [0, 0.18, 0]).x); // forward
    }
    expect(at({ mixtureCutOff: true }, 'mixture', [0, 0.12, 0]).x).toBeLessThan(at({}, 'mixture', [0, 0.12, 0]).x); // aft
    expect(at({ trim: 1 }, 'trim', [0, 0.1, 0]).x).toBeLessThan(at({}, 'trim', [0, 0.1, 0]).x);
    expect(at({ flaps: 1 }, 'flapWheel', [0, 0.1, 0]).x).not.toBeCloseTo(at({}, 'flapWheel', [0, 0.1, 0]).x, 2);
    expect(at({ gearDown: false }, 'gear', [-0.09, 0, 0]).y).toBeGreaterThan(at({}, 'gear', [-0.09, 0, 0]).y); // up
  });
});
