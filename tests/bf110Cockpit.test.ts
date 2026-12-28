import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Bf110Cockpit3d } from '../src/cockpit/bf110/Bf110Cockpit3d';
import type { CockpitState } from '../src/cockpit/raf/RafCockpit3d';

const still: CockpitState = { elevator: 0, aileron: 0, rudder: 0, throttle: 0, propLever: 0, trim: 0, brake: 0, gearDown: true, boost: false, mixtureCutOff: false, flaps: 0 };
const half = 0.5;

function built(state: Partial<CockpitState>) {
  const c = new Bf110Cockpit3d(half);
  c.update({ ...still, ...state });
  c.group.updateMatrixWorld(true);
  return c.group;
}
const at = (g: THREE.Group, part: string, local: [number, number, number]) => g.getObjectByName(part)!.localToWorld(new THREE.Vector3(...local));

describe('Bf 110 cockpit controls', () => {
  it('stand inside the port wall', () => {
    expect(new THREE.Box3().setFromObject(built({})).min.z).toBeGreaterThan(-half);
  });

  it('move the way the pilot moves them, both throttles together', () => {
    for (const part of ['throttleLeft', 'throttleRight']) {
      expect(at(built({ throttle: 1 }), part, [0, 0.175, 0]).x).toBeGreaterThan(at(built({}), part, [0, 0.175, 0]).x);
    }
    expect(at(built({ propLever: 1 }), 'pitchLeft', [-0.03, 0, 0]).y).toBeGreaterThan(at(built({}), 'pitchLeft', [-0.03, 0, 0]).y);
    expect(at(built({ elevator: 1 }), 'column', [0, 0.5, 0]).x).toBeLessThan(at(built({}), 'column', [0, 0.5, 0]).x);
    expect(at(built({ aileron: 1 }), 'grip', [0, 0.25, 0]).z).toBeGreaterThan(at(built({}), 'grip', [0, 0.25, 0]).z);
    const r = built({ rudder: 1 });
    expect(at(r, 'pedalRight', [0, 0, 0]).x).toBeGreaterThan(at(r, 'pedalLeft', [0, 0, 0]).x);
  });
});
