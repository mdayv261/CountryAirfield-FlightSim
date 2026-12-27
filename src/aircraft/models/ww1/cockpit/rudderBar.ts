// The rudder bar: a tube across the footwell turning on a post in the middle, a pedal at each end,
// and the two cables that run back from its ends towards the rudder's control horns.
// Body axes: +X nose, +Y up, +Z right; metres.

import { BoxGeometry, CylinderGeometry, Group, Mesh, Vector3 } from 'three';
import type { VintageCockpit } from '../../../vintageSchema';
import { cable, stretch } from '../rudderCables';
import type { CockpitMaterials } from './materials';
import { rod } from './parts';

export interface RudderBar {
  group: Group;
  bar: Group;
  cables: Group[];
  /** pedal: -1 left pedal fully forward, +1 right pedal fully forward. */
  turn(pedal: number): void;
}

export function rudderBar(b: NonNullable<VintageCockpit['rudderBar']>, floorY: number, m: CockpitMaterials): RudderBar {
  const group = new Group();
  group.name = 'rudderBar';
  group.add(rod([b.x, floorY, 0], [b.x, b.y - 0.012, 0], 0.022, m.black, 12)); // the post it turns on
  const bar = new Group();
  bar.position.set(b.x, b.y, 0);
  bar.add(rod([0, 0, -b.halfWidth], [0, 0, b.halfWidth], 0.013, m.steel, 12));
  const hub = new Mesh(new CylinderGeometry(0.028, 0.028, 0.045, 14), m.brass);
  bar.add(hub);
  for (const side of [-1, 1]) {
    // A metal pedal leaning away from the pilot, with two raised treads, on the tube near its end.
    const pedal = new Group();
    pedal.name = 'pedal';
    pedal.position.set(-0.012, 0.005, side * (b.halfWidth - 0.055));
    pedal.rotation.z = -0.35;
    const plate = new Mesh(new BoxGeometry(0.014, 0.13, 0.085), m.steel);
    plate.position.y = 0.035;
    pedal.add(plate);
    for (const y of [0.01, 0.07]) {
      const tread = new Mesh(new BoxGeometry(0.008, 0.012, 0.085), m.brass);
      tread.position.set(-0.01, y, 0);
      pedal.add(tread);
    }
    bar.add(pedal);
  }
  group.add(bar);
  const cables = [-1, 1].map((side) => {
    const c = cable(m.steel, 0.005);
    c.name = 'rudderCable';
    c.userData.side = side;
    group.add(c);
    return c;
  });
  const turn = (pedal: number) => {
    const angle = pedal * b.travel;
    bar.rotation.y = angle; // right end forward for right rudder
    for (const c of cables) {
      const side = c.userData.side as number;
      const end = new Vector3(b.x + side * b.halfWidth * Math.sin(angle), b.y, side * b.halfWidth * Math.cos(angle));
      stretch(c, end, new Vector3(b.cableTo[0], b.cableTo[1], side * b.cableTo[2]));
    }
  };
  turn(0);
  return { group, bar, cables, turn };
}
