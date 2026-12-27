import { Box3, Mesh, Raycaster, Vector3, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/aircraft';
import { buildCockpit } from '../src/aircraft/models/ww1/cockpit/build';
import { cockpitMaterials } from '../src/aircraft/models/ww1/cockpit/materials';
import { rudderBar } from '../src/aircraft/models/ww1/cockpit/rudderBar';
import { ww1Aircraft } from '../src/aircraft/models/ww1/layout';
import { fuselageAt } from '../src/aircraft/models/ww1/parts';
import { BUILDERS, Ww1Model } from '../src/aircraft/models/ww1/Ww1Model';
import { FixedWingAircraft } from '../src/physics/FixedWingAircraft';

// The six scouts' instrument boards stop below their lowest dials; under them the pilot sees the rudder bar.

/** The part a mesh belongs to: its own tag, or that of the group it moves with. */
const partOf = (o: Object3D | null): string => (o ? (o.userData.part as string) ?? partOf(o.parent) : '');

describe.each(['sopwithCamel', 'spadS13', 'nieuport11', 'fokkerDr1', 'albatrosDv', 'fokkerE4'] as const)('rudder bar: %s', (id) => {
  const ac = ww1Aircraft(AIRCRAFT[id]);
  const c = ac.cockpit;
  const built = BUILDERS[id](ac);
  const cockpit = buildCockpit(ac, built.stations);
  const eye = ac.eye;
  const panel = ac.data.panel!;
  const lowestDial = panel.position_m[1] + Math.min(...panel.gauges.map((g) => g.at_m[1] - g.diameter_m / 2), ...c.fittings.map((f) => f.at_m[1] - f.radius_m));

  it('the board is cut off below its lowest dial, with a little to spare', () => {
    const b = c.panel.bottomY!;
    expect(lowestDial - b).toBeGreaterThan(0.015);
    expect(lowestDial - b).toBeLessThan(0.05);
  });

  it('the pilot can see both pedals under the board', () => {
    const board = new Vector3(c.panel.x, c.panel.bottomY!, 0);
    const slope = (board.y - eye.y) / (board.x - eye.x); // the line of sight that just passes under the board
    const pedals: Object3D[] = [];
    cockpit.group.updateMatrixWorld(true);
    cockpit.group.traverse((o) => { if (o.name === 'pedal') pedals.push(o); });
    expect(pedals).toHaveLength(2);
    for (const p of pedals) {
      const b = new Box3().setFromObject(p);
      expect(b.max.y).toBeLessThan(eye.y + slope * (b.max.x - eye.x)); // in view, from top to bottom
      expect(b.min.y).toBeGreaterThan(c.floorY);
      expect(Math.max(-b.min.z, b.max.z)).toBeLessThan(c.opening.halfWidth);
    }
  });

  it('right rudder pushes the right end of the tube forward, and the cables stay on its ends', () => {
    const bar = c.rudderBar!;
    const unit = rudderBar(bar, c.floorY, cockpitMaterials(c.style));
    for (const pedal of [-1, 0, 1]) {
      unit.turn(pedal);
      unit.group.updateMatrixWorld(true);
      const end = unit.bar.localToWorld(new Vector3(0, 0, bar.halfWidth));
      expect(Math.sign(Math.round((end.x - bar.x) * 1e6))).toBe(pedal);
      const right = unit.cables.find((k) => k.userData.side === 1)!;
      expect(right.localToWorld(new Vector3(-0.5, 0, 0)).distanceTo(end)).toBeLessThan(1e-6);
      expect(right.localToWorld(new Vector3(0.5, 0, 0)).x).toBeLessThan(eye.x); // running back past the pilot
    }
  });

  it('outside, the cables stay on the horns as the rudder swings, clear of the tailplane', () => {
    const { rudderCables, controls } = built;
    const rudder = controls.rudder!;
    for (const angle of [-0.4, 0, 0.4]) {
      rudder.rotation.y = angle;
      rudderCables!.update(angle);
      built.group.updateMatrixWorld(true);
      for (const cable of rudderCables!.cables) {
        const horn = rudder.localToWorld(new Vector3(0, c.rudderHorns!.y, (cable.userData.side as number) * c.rudderHorns!.halfWidth));
        expect(cable.localToWorld(new Vector3(-0.5, 0, 0)).distanceTo(horn)).toBeLessThan(1e-6);
        const front = cable.localToWorld(new Vector3(0.5, 0, 0));
        const hull = fuselageAt(built.stations, front.x);
        expect(Math.abs(front.z)).toBeLessThan(hull.w / 2 + 0.01); // into the fuselage's side
      }
    }
  });

  it('outside, no cable passes through the tailplane or elevators, at full stick and rudder', () => {
    const { rudderCables, controls } = built;
    const tail: Object3D[] = [];
    built.group.traverse((o) => { if (o instanceof Mesh && ['tail', 'elevator'].includes(partOf(o))) tail.push(o); });
    expect(tail.length).toBeGreaterThan(1);
    for (const pull of [-0.44, 0, 0.44]) for (const angle of [-0.44, 0, 0.44]) {
      for (const e of controls.elevators) e.rotation.z = pull;
      controls.rudder!.rotation.y = angle;
      rudderCables!.update(angle);
      built.group.updateMatrixWorld(true);
      for (const cable of rudderCables!.cables) {
        const from = cable.localToWorld(new Vector3(-0.5, 0, 0));
        const run = cable.localToWorld(new Vector3(0.5, 0, 0)).sub(from);
        const ray = new Raycaster(from, run.clone().normalize(), 0, run.length());
        expect(ray.intersectObjects(tail, false)).toEqual([]);
      }
    }
  });

  it('keeps its moving parts when the model is merged for drawing', () => {
    const model = new Ww1Model(new FixedWingAircraft(AIRCRAFT[id]));
    model.setExternal(false);
    let cables = 0;
    model.object.traverse((o) => { if (o.name === 'rudderCable' && o.children.length === 1) cables++; });
    expect(cables).toBe(2);
  });
});
