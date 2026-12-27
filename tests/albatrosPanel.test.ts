import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/aircraft';
import { archHeight } from '../src/aircraft/models/ww1/cockpit/parts';
import { createAlbatros } from '../src/aircraft/models/ww1/albatros';
import { ww1Aircraft } from '../src/aircraft/models/ww1/layout';

// The Albatros D.V's instrument panel: every dial can be seen whole from the pilot's seat.

const data = AIRCRAFT.albatrosDv;
const panel = data.panel!;
const spec = ww1Aircraft(data);
const BEZEL = 1.06; // the ring stands a little outside the dial

describe('the Albatros D.V instrument panel', () => {
  it("has a compass the size of the SPAD's", () => {
    const compass = (d: typeof data) => d.panel!.gauges.find((g) => g.kind === 'compass')!;
    expect(compass(data).diameter_m).toBe(compass(AIRCRAFT.spadS13).diameter_m);
  });

  it('has no dial touching another', () => {
    panel.gauges.forEach((a, i) => {
      for (const b of panel.gauges.slice(i + 1)) {
        const gap = Math.hypot(a.at_m[0] - b.at_m[0], a.at_m[1] - b.at_m[1]) - ((a.diameter_m + b.diameter_m) / 2) * BEZEL;
        expect(gap, `${a.kind} and ${b.kind}`).toBeGreaterThan(0.003);
      }
    });
  });

  it('has the leather rim clear of every dial, as seen from the seat', () => {
    // Follow the line from the eye to points round each dial's edge, and see where it passes the rim
    // (which stands a little nearer the pilot than the board). It must pass inside the rim's tube.
    const { opening } = spec.cockpit;
    const { stations } = createAlbatros(spec);
    const eye = new THREE.Vector3(spec.eye.z, spec.eye.y, -spec.eye.x); // the sim's axes: x right, y up, z back
    const [px, py, pz] = panel.position_m;
    const rim: THREE.Vector2[] = [];
    for (let i = 0; i <= 400; i++) {
      const x = -opening.halfWidth + (2 * opening.halfWidth * i) / 400;
      rim.push(new THREE.Vector2(x, archHeight(stations, opening, x)));
    }
    for (const g of panel.gauges) {
      for (let i = 0; i < 48; i++) {
        const angle = (i / 48) * 2 * Math.PI;
        const r = (g.diameter_m / 2) * BEZEL;
        const edge = new THREE.Vector3(px + g.at_m[0] + r * Math.cos(angle), py + g.at_m[1] + r * Math.sin(angle), pz);
        const at = eye.clone().lerp(edge, (-opening.front - eye.z) / (edge.z - eye.z));
        const p = new THREE.Vector2(at.x, at.y);
        expect(at.y, g.kind).toBeLessThan(archHeight(stations, opening, at.x));
        expect(Math.min(...rim.map((q) => q.distanceTo(p))), g.kind).toBeGreaterThan(opening.rimRadius);
      }
    }
  });

  it('has nothing but matching pairs of struts above the nose (no pipe standing up on one side)', () => {
    const struts: Array<Array<[number, number, number]>> = [];
    createAlbatros(spec).group.traverse((o) => void (o.userData.ends && struts.push(o.userData.ends)));
    const raised = struts.filter((ends) => Math.max(...ends.map((e) => e[1])) > spec.visual.fuselageDepth / 2);
    const count = (side: number) => raised.filter((ends) => Math.sign(ends[0][2]) === side).length;
    expect(count(1)).toBeGreaterThan(0);
    expect(count(1)).toBe(count(-1));
  });
});
