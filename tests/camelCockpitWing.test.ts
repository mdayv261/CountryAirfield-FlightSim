import { Box3, Raycaster, Vector3, type Mesh, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/aircraft';
import { createCamel } from '../src/aircraft/models/ww1/camel';
import { wingPlan, wingY, ww1Aircraft } from '../src/aircraft/models/ww1/layout';
import { Ww1Model } from '../src/aircraft/models/ww1/Ww1Model';
import { FixedWingAircraft } from '../src/physics/FixedWingAircraft';

// In the cockpit view only, the Camel's upper wing is drawn five eighths as deep and half as thick, with a
// slot above each gun. Outside, the full-size wing has the same slots.

const ac = ww1Aircraft(AIRCRAFT.sopwithCamel);
const upper = wingPlan(ac)[0];
const built = createCamel(ac);
built.group.updateMatrixWorld(true);
const all: Object3D[] = [];
built.group.traverse((o) => void all.push(o));
const slotted = all.find((o) => o.userData.part === 'cockpitWing') as Mesh;
const whole = all.find((o) => o.userData.part === 'wing' && o.userData.cockpitHide) as Mesh;
const twins = all.filter((o) => o.userData.part === 'cockpitStrut');
const s = ac.cockpit.upperWingSlots!;
const DEPTH = 0.625; // the owner's choice: 25 % deeper than the half-depth wing first drawn
const frontEdge = upper.x + upper.chord / 2;
const rearEdge = frontEdge - upper.chord * DEPTH;
const slot = { length: s.length_m, width: s.width_m };
const gunZ = ac.mounts.map((m) => m.z);

describe("the Camel's upper wing in the cockpit view", () => {
  it('is five eighths as deep as the true wing with its front edge in place, and half as thick', () => {
    const b = new Box3().setFromObject(slotted);
    expect(b.max.x - b.min.x).toBeCloseTo(upper.chord * DEPTH, 5);
    expect(b.max.x).toBeCloseTo(upper.x + upper.chord / 2, 5);
    const t = new Box3().setFromObject(whole);
    expect(b.max.y - b.min.y).toBeCloseTo((t.max.y - t.min.y) / 2, 5);
    expect(b.max.z - b.min.z).toBeCloseTo(upper.span, 5);
  });

  it.each([['seat', slotted], ['outside', whole]])('has an open slot above each gun, a third as wide as it is long, seen from the %s', (_, seen) => {
    expect(slot.width / slot.length).toBeCloseTo(1 / 3, 6);
    const mid = (frontEdge + rearEdge) / 2; // the middle of the narrowed wing
    const ray = new Raycaster();
    const blocked = (x: number, z: number) => {
      ray.set(new Vector3(x, upper.y - 0.5, z), new Vector3(0, 1, 0));
      return ray.intersectObject(seen).length > 0;
    };
    for (const gun of gunZ) {
      const [l, w] = [slot.length / 2, slot.width / 2];
      for (const [dx, dz] of [[0, 0], [0.97, 0.97], [0.97, -0.97], [-0.97, 0.97], [-0.97, -0.97]]) expect(blocked(mid + dx * l, gun + dz * w)).toBe(false);
      for (const [dx, dz] of [[1.05, 0], [-1.05, 0], [0, 1.05], [0, -1.05]]) expect(blocked(mid + dx * l, gun + dz * w)).toBe(true);
    }
  });

  it("shows sky through both slots along the pilot's line of sight", () => {
    const eye = new Vector3(ac.eye.x, ac.eye.y, ac.eye.z);
    const ray = new Raycaster();
    for (const z of gunZ) {
      const open: number[] = [];
      for (let up = 4; up < 12; up += 0.1) {
        // Aimed so that it passes over the gun where it meets the wing.
        const far = (upper.y - eye.y) / Math.tan((up * Math.PI) / 180);
        ray.set(eye, new Vector3(far, upper.y - eye.y, z).normalize());
        const x = eye.x + far;
        if (x > rearEdge && x < frontEdge && ray.intersectObject(slotted).length === 0) open.push(up);
      }
      expect(open.length).toBeGreaterThan(8); // at least 0.8 degrees of clear sky
    }
  });

  it('is met by every strut', () => {
    expect(twins).toHaveLength(8);
    for (const t of twins) {
      const top = (t.userData.ends as Array<[number, number, number]>).reduce((p, q) => (q[1] > p[1] ? q : p));
      expect(top[0]).toBeGreaterThan(rearEdge);
      expect(top[0]).toBeLessThan(frontEdge);
      expect(top[1]).toBeCloseTo(wingY(upper, top[2]), 6);
    }
  });

  it('the nose is 5 % wider than it was, no taller', () => {
    const nose = built.stations.slice(0, 3).map((s) => s.w / ac.visual.fuselageWidth);
    [1.18, 1.2, 1.12].forEach((was, i) => expect(nose[i]).toBeCloseTo(was * 1.05, 6));
    expect(built.stations[0].h).toBe(ac.visual.fuselageDepth);
  });

  it('takes its ailerons with it, and gives them back outside', () => {
    const model = new Ww1Model(new FixedWingAircraft(AIRCRAFT.sopwithCamel));
    const wing = (model as unknown as { built: { upperWing: Object3D } }).built.upperWing;
    const depth = () => { model.object.updateMatrixWorld(true); const b = new Box3().setFromObject(wing); return b.max.z - b.min.z; };
    const full = depth();
    model.setExternal(false);
    expect(depth()).toBeCloseTo(full * DEPTH, 5);
    model.setExternal(true);
    expect(depth()).toBeCloseTo(full, 5);
  });
});
