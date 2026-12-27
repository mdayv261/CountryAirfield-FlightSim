import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT, WW1_IDS } from '../src/aircraft';
import { validateAircraftData } from '../src/aircraft/schema';
import { archHeight, deckHeight, fuselageTop } from '../src/aircraft/models/ww1/cockpit/parts';
import { createDr1 } from '../src/aircraft/models/ww1/dr1';
import { createE4 } from '../src/aircraft/models/ww1/e4';
import { anchors, wingPlan, ww1Aircraft } from '../src/aircraft/models/ww1/layout';
import { fuselageAt } from '../src/aircraft/models/ww1/parts';
import { BUILDERS, Ww1Model } from '../src/aircraft/models/ww1/Ww1Model';
import { FixedWingAircraft } from '../src/physics/FixedWingAircraft';
import { sampleHull } from '../src/physics/crash';
import { breakApart } from '../src/world/wreck';

// The First World War models: drawn to the size in their data, standing on their wheels, and
// cheap enough to draw. No browser here, so the painted textures are plain colours.

const shown = (root: THREE.Object3D) => {
  const meshes: THREE.Mesh[] = [];
  root.traverseVisible((o) => void (o instanceof THREE.Mesh && meshes.push(o)));
  return meshes;
};
const bounds = (meshes: THREE.Mesh[]) => {
  const box = new THREE.Box3();
  for (const m of meshes) box.expandByObject(m);
  return box;
};
const triangles = (meshes: THREE.Mesh[]) => meshes.reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3, 0);

describe.each(WW1_IDS)('%s model', (id) => {
  const data = AIRCRAFT[id];
  const build = () => {
    const ac = new FixedWingAircraft(data);
    const model = new Ww1Model(ac);
    model.object.updateMatrixWorld(true);
    return { ac, model };
  };

  it('has the span and length in its data, nose forward', () => {
    const { model } = build();
    const box = bounds(shown(model.object));
    const size = box.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(data.geometry.span_m!, 1);
    expect(size.z / data.vintage!.length_m).toBeGreaterThan(0.96);
    expect(size.z / data.vintage!.length_m).toBeLessThan(1.07);
    expect(-box.min.z).toBeLessThan(box.max.z); // the CG is nearer the nose, which points to -z
  });

  it('parks with its wheels on the grass, tail down', () => {
    const { ac, model } = build();
    // Pitch the model to its parked attitude about the wheels and look for its lowest point.
    const [main, , tail] = data.gear.legs;
    ac.placeOnGround(0, 0, 0, 0, 0);
    expect(tail.position_m[1]).toBeGreaterThan(main.position_m[1]);
    const box = bounds(shown(model.object));
    const sag = box.min.y - main.position_m[1];
    expect(sag).toBeGreaterThan(-0.01); // never below the tyre's contact point
    expect(sag).toBeLessThan(0.12); // and only the springs' static sag above it
  });

  it('swaps to a cockpit when seen from the seat, and back', () => {
    const { model } = build();
    const outside = shown(model.object).length;
    model.setExternal(false);
    const inside = shown(model.object);
    expect(inside.length).toBeGreaterThan(outside);
    // Nothing solid in the pilot's face: nearest surface at least a hand's width from the eye.
    const v = new THREE.Vector3();
    let nearest = Infinity;
    model.object.updateMatrixWorld(true);
    for (const m of inside) {
      const p = m.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) nearest = Math.min(nearest, v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).distanceTo(model.eye));
    }
    expect(nearest).toBeGreaterThan(0.15);
    model.setExternal(true);
    expect(shown(model.object).length).toBe(outside);
  });

  it('is cheap to draw', () => {
    const { model } = build();
    expect(shown(model.object).length).toBeLessThan(40);
    expect(triangles(shown(model.object))).toBeLessThan(12_000);
    model.setExternal(false);
    expect(shown(model.object).length).toBeLessThan(70);
    expect(triangles(shown(model.object))).toBeLessThan(60_000);
  });

  it('moves its controls the right way', () => {
    const { ac, model } = build();
    const tail = () => {
      model.update(1, 0);
      model.object.updateMatrixWorld(true);
      return bounds(shown(model.object));
    };
    const straight = tail();
    ac.pilot.rudder = 1;
    ac.rudderApplied = 1;
    expect(tail().max.z).toBeLessThan(straight.max.z + 0.02); // the rudder's trailing edge swings round
    ac.pilot.rudder = ac.rudderApplied = 0;
    ac.pilot.elevator = 1;
    expect(() => tail()).not.toThrow();
  });

  it('can be crash-tested and broken up', () => {
    const { model } = build();
    expect(sampleHull(model.object).length).toBeGreaterThan(80);
    const parts = breakApart(model.object);
    for (const p of ['left wing', 'right wing', 'tail', 'nose', 'fuselage']) expect(parts.has(p), p).toBe(true);
  });
});

describe("the Fokker E.IV's wing", () => {
  it('is two panels clear of the cockpit, with their ends buried in the fuselage', () => {
    // The wing is near the top of the fuselage, where the sides curve in. The panels start outside the
    // cockpit's walls; their inner ends, drawn only from outside, run on into the fuselage.
    const ac = ww1Aircraft(AIRCRAFT.fokkerE4);
    const built = createE4(ac);
    built.group.updateMatrixWorld(true);
    const wings: THREE.Mesh[] = [];
    const roots: THREE.Mesh[] = [];
    const body: THREE.Mesh[] = [];
    built.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.cockpitOnly) return;
      (o.userData.part === 'wing' ? wings : o.userData.part === 'wingRoot' ? roots : body).push(o);
    });
    expect(wings).toHaveLength(1);
    expect(roots).toHaveLength(1);
    expect(roots[0].userData.cockpitHide).toBe(true);
    const points = (m: THREE.Mesh) => {
      const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
      return Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i));
    };
    const inner = (m: THREE.Mesh) => Math.min(...points(m).map((p) => Math.abs(p.z)));
    const outer = (m: THREE.Mesh) => Math.max(...points(m).map((p) => Math.abs(p.z)));
    expect(inner(wings[0])).toBeGreaterThan(ac.cockpit.opening.halfWidth);
    expect(outer(roots[0])).toBeGreaterThan(inner(wings[0])); // no gap between them
    const root = inner(roots[0]);
    const centreY = wingPlan(ac)[0].y;
    for (const s of [-1, 1]) {
      const under = points(roots[0]).filter((p) => Math.abs(p.z - s * root) < 1e-4 && p.y < centreY - 0.01);
      expect(under.length).toBeGreaterThan(0);
      for (const p of under) {
        const skin = new THREE.Raycaster(new THREE.Vector3(p.x, 2, p.z), new THREE.Vector3(0, -1, 0))
          .intersectObjects(body, false)
          .find((h) => h.point.y < centreY + 0.05);
        expect(skin!.point.y).toBeGreaterThan(p.y);
      }
    }
  });
});

describe("the Fokker E.IV's cockpit", () => {
  const e4 = AIRCRAFT.fokkerE4;
  const albatros = AIRCRAFT.albatrosDv;
  const [a, b] = [e4.vintage!, albatros.vintage!];

  it("has the Albatros's dials in the same places and sizes, with its own red line and fuel scale", () => {
    const layout = (d: typeof e4) => d.panel!.gauges.map(({ kind, at_m, diameter_m }) => ({ kind, at_m, diameter_m }));
    expect(layout(e4)).toEqual(layout(albatros));
    expect(e4.panel!.freeGauges).toBeUndefined();
    expect(e4.panel!.gauges.find((g) => g.kind === 'tacho')!.redline).toBe(1300);
    expect(e4.panel!.gauges.find((g) => g.kind === 'fuel')!.max).toBe(80);
  });

  it("sits where the Albatros's does, seen from the eye", () => {
    const [dx, dy] = [a.eye_m[0] - b.eye_m[0], a.eye_m[1] - b.eye_m[1]];
    const [m, n] = [a.cockpit, b.cockpit];
    for (const k of ['back', 'front'] as const) expect(m.opening[k] - n.opening[k]).toBeCloseTo(dx, 6);
    expect(m.opening.frontArch! - n.opening.frontArch!).toBeCloseTo(dy, 6);
    expect(m.panel.x - n.panel.x).toBeCloseTo(dx, 6);
    expect(m.panel.topY - n.panel.topY).toBeCloseTo(dy, 6);
    expect(m.stick.x - n.stick.x).toBeCloseTo(dx, 6);
    expect(m.throttle.y - n.throttle.y).toBeCloseTo(dy, 6);
    // The dials (the sim's axes: y up, z back).
    expect(e4.panel!.position_m[1] - albatros.panel!.position_m[1]).toBeCloseTo(dy, 6);
    expect(e4.panel!.position_m[2] - albatros.panel!.position_m[2]).toBeCloseTo(-dx, 6);
  });

  it('shows every dial whole from the seat', () => {
    const model = new Ww1Model(new FixedWingAircraft(e4));
    model.setExternal(false);
    model.object.updateMatrixWorld(true);
    const solid = shown(model.object).filter((o) => !(o.material as THREE.Material).transparent);
    const [, py, pz] = e4.panel!.position_m;
    for (const g of e4.panel!.gauges) {
      for (let i = 0; i < 12; i++) {
        const t = (i / 12) * 2 * Math.PI;
        const r = g.diameter_m / 2;
        const to = new THREE.Vector3(g.at_m[0] + r * Math.cos(t), py + g.at_m[1] + r * Math.sin(t), pz).sub(model.eye);
        const ray = new THREE.Raycaster(model.eye, to.clone().normalize(), 0, to.length() - 0.03);
        expect(ray.intersectObjects(solid, false), g.kind).toHaveLength(0);
      }
    }
  });

  it('has a deck that swells up to the rim, clear below the guns, and fades into the nose', () => {
    const ac = ww1Aircraft(e4);
    const { stations } = createE4(ac);
    const { opening, panel, decking: deck } = ac.cockpit;
    const at = (x: number, z = 0) => deckHeight(stations, x, z, deck.hump);
    expect(Math.abs(at(panel.x) - archHeight(stations, opening, 0))).toBeLessThan(opening.rimRadius);
    let last = at(panel.x);
    for (let x = panel.x; x < 1; x += 0.02) {
      expect(Math.abs(at(x) - last)).toBeLessThan(0.01); // no step
      expect(at(x)).toBeLessThan(ac.eye.y - 0.1);
      last = at(x);
    }
    expect(at(0.5)).toBeCloseTo(fuselageTop(stations, 0.5, 0) + 0.004, 6);
    for (const gun of ac.mounts) expect(at(ac.cockpit.breechX, gun.z)).toBeLessThan(gun.y - 0.05);
  });
});

describe("the Fokker Dr.I's tailplane", () => {
  const built = createDr1(ww1Aircraft(AIRCRAFT.fokkerDr1));
  built.group.updateMatrixWorld(true);
  let fixed!: THREE.Mesh;
  built.group.traverse((o) => {
    if (o instanceof THREE.Mesh && o.userData.part === 'tail') fixed = o;
  });
  const size = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);
  /** Width across the fixed part at a distance ahead of its hinge, by looking down on it. */
  const widthAt = (ahead: number) => {
    const x = fixed.position.x + ahead;
    let half = 0;
    for (let z = 0; z < 1.5; z += 0.005) if (new THREE.Raycaster(new THREE.Vector3(x, 3, z), new THREE.Vector3(0, -1, 0)).intersectObject(fixed).length) half = z;
    return 2 * half;
  };

  it('has the dimensions written on the drawing', () => {
    const tail = size(fixed);
    for (const e of built.controls.elevators) tail.union(size(e));
    expect(tail.max.z - tail.min.z).toBeCloseTo(2.692, 2); // 8 ft 10 in over the elevators
    expect(fixed.position.x - tail.min.x).toBeCloseTo(0.406, 2); // 1 ft 4 in behind the hinge
    expect(widthAt(0.01)).toBeCloseTo(2.007, 1); // 6 ft 7 in at the hinge
    expect((tail.max.z - tail.min.z) / AIRCRAFT.fokkerDr1.geometry.span_m!).toBeCloseTo(0.374, 2); // in scale with the 7.19 m wing
  });

  it('is a triangle: it narrows steadily to the front, where it runs into the fuselage', () => {
    const widths = [0.4, 0.6, 0.8, 1.0, 1.2].map(widthAt);
    const steps = widths.slice(1).map((w, i) => widths[i] - w);
    for (const s of steps) expect(s).toBeCloseTo(steps[0], 1);
    expect(steps[0]).toBeGreaterThan(0.25);
    const front = size(fixed);
    const body = fuselageAt(built.stations, front.max.x);
    expect(widthAt(front.max.x - fixed.position.x - 0.005)).toBeLessThan(body.w); // no blunt edge showing
    expect(front.max.y).toBeLessThan(body.y + body.h / 2);
  });

  it('the elevators clear the fixed part, and move together with the stick', () => {
    const ac = new FixedWingAircraft(AIRCRAFT.fokkerDr1);
    const model = new Ww1Model(ac);
    const trailingEdge = () => {
      model.update(1, 0);
      model.object.updateMatrixWorld(true);
      const v = new THREE.Vector3();
      let y = -Infinity;
      for (const m of shown(model.object)) {
        const p = m.geometry.getAttribute('position');
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).sub(model.object.position);
          if (Math.abs(v.x) > 0.6 && v.z > 3.4) y = Math.max(y, v.y);
        }
      }
      return y;
    };
    const rest = trailingEdge();
    ac.pilot.elevator = 1;
    expect(trailingEdge()).toBeGreaterThan(rest + 0.05); // stick back: trailing edges up
    ac.pilot.elevator = -1;
    expect(trailingEdge()).toBeLessThan(rest - 0.05);
  });
});

describe("the Fokker Dr.I's rudder", () => {
  const built = createDr1(ww1Aircraft(AIRCRAFT.fokkerDr1));
  built.group.updateMatrixWorld(true);
  const rudder = built.controls.rudder!;
  const box = new THREE.Box3().setFromObject(rudder);
  const long = box.max.x - box.min.x;
  const high = box.max.y - box.min.y;

  it('has the dimensions written on the drawing', () => {
    expect(long).toBeCloseTo(0.85, 2); // 2 ft 9 1/2 in
    expect(high).toBeCloseTo(0.838, 1); // 2 ft 9 in
    expect(Math.abs(high - 0.838)).toBeLessThan(0.015);
    expect(box.max.x - rudder.position.x).toBeCloseTo(0.19, 2); // 7 1/2 in ahead of the hinge
  });

  it('is rounded: no sharp corner anywhere behind the hinge', () => {
    const aft = AIRCRAFT.fokkerDr1.vintage!.shape.rudder!.outline_m.filter(([x]) => x < 0);
    for (let i = 1; i < aft.length - 1; i++) {
      const [a, b, c] = [aft[i - 1], aft[i], aft[i + 1]];
      const turn = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
      expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(0.45); // 26 degrees
    }
  });

  it('the fuselage ends at the hinge, level with the bottom of the rudder, and the balance clears it', () => {
    const end = built.stations[built.stations.length - 1];
    expect(end.x).toBeGreaterThan(rudder.position.x);
    expect(end.x - rudder.position.x).toBeLessThan(0.05);
    expect(Math.abs(end.y - end.h / 2 - box.min.y)).toBeLessThan(0.03);
    const balance = AIRCRAFT.fokkerDr1.vintage!.shape.rudder!.outline_m.filter(([x]) => x > 0);
    for (const [x, y] of balance) {
      const body = fuselageAt(built.stations, rudder.position.x + x);
      expect(y).toBeGreaterThan(body.y + body.h / 2);
    }
  });

  it('clears the elevators at full travel', () => {
    const swing = (AIRCRAFT.fokkerDr1.aero!.rudderMax_deg * Math.PI) / 180;
    const inner = AIRCRAFT.fokkerDr1.vintage!.shape.tailplane!;
    const back = inner.hinge_m[0] - rudder.position.x; // rudder hinge behind the elevators'
    for (const [z, x] of inner.elevator_m.filter(([, ahead]) => ahead < -back)) {
      const behind = -x - back;
      expect(z).toBeGreaterThan(behind * Math.tan(swing) + 0.02);
    }
  });
});

describe("the Fokker Dr.I's length and tailskid", () => {
  const data = AIRCRAFT.fokkerDr1;
  const parked = new Ww1Model(new FixedWingAircraft(data));
  const built = createDr1(ww1Aircraft(data));
  built.group.updateMatrixWorld(true);
  const a = anchors(ww1Aircraft(data));

  it('is as long as documented, within 1 %', () => {
    parked.object.updateMatrixWorld(true);
    const size = bounds(shown(parked.object)).getSize(new THREE.Vector3());
    expect(Math.abs(size.z / data.vintage!.length_m - 1)).toBeLessThan(0.01);
  });

  it('the propeller and nose are where the physics has them', () => {
    expect(-data.propeller!.position_m[2]).toBeCloseTo(a.propX, 3);
    expect(-data.gear.legs.find((l) => l.name === 'nose')!.position_m[2]).toBeCloseTo(a.noseX, 3);
  });
});

// Angles in degrees and the skid tip's depth below the propeller shaft in metres, measured off the
// drawing each data file names. The Albatros's drawn wheels hang 0.18 m lower than the model's, so
// at the drawn angle its skid is that much shorter.
describe.each([
  ['sopwithCamel', 15.4, 0.3], ['spadS13', 14.4, 0.39], ['nieuport11', 16.7, 0.25],
  ['fokkerDr1', 16.5, 0.44], ['albatrosDv', 13.5, 0.6 - 0.18], ['fokkerE4', 10.8, 0.5],
] as const)('%s tailskid', (id, angle, depth) => {
  const ac = ww1Aircraft(AIRCRAFT[id]);
  const built = BUILDERS[id](ac);
  built.group.updateMatrixWorld(true);
  const a = anchors(ac);
  const [main, , tail] = AIRCRAFT[id].gear.legs;

  it('sits the aircraft at the drawn angle', () => {
    const got = Math.atan2(tail.position_m[1] - main.position_m[1], tail.position_m[2] - main.position_m[2]) * 180 / Math.PI;
    expect(Math.abs(got - angle)).toBeLessThan(0.2);
  });

  it('hangs as far below the shaft as drawn, starts inside the fuselage and touches where the physics says', () => {
    expect(Math.abs(-tail.position_m[1] - depth)).toBeLessThan(0.1);
    let skid!: THREE.Object3D;
    built.group.traverse((o) => { if (o.userData.part === 'skid') skid = o; });
    const box = new THREE.Box3().setFromObject(skid);
    expect(box.min.y).toBeCloseTo(a.tailY, 3);
    const body = fuselageAt(built.stations, box.max.x);
    const top = a.tailY + Math.max(...ac.visual.tailskid.outline_m.map(([, y]) => y));
    expect(top).toBeGreaterThan(body.y - body.h / 2);
    expect(top).toBeLessThan(body.y + body.h / 2);
  });
});

describe('vintage data', () => {
  it('is checked: a damaged section is refused', () => {
    const raw = structuredClone(AIRCRAFT.sopwithCamel) as unknown as { vintage: { eye_m: unknown; wingStack: unknown } };
    raw.vintage.eye_m = [1, 2];
    raw.vintage.wingStack = [];
    expect(() => validateAircraftData(raw)).toThrow(/eye_m[\s\S]*wingStack/);
  });
});
