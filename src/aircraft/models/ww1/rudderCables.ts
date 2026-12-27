// The rudder's control horns and the two cables that run from them into the fuselage.

import { BoxGeometry, Group, Mesh, Quaternion, Vector3, type Material } from 'three';
import type { VintageCockpit } from '../../vintageSchema';
import { box } from './parts';

export interface RudderCables {
  cables: Group[];
  /** Follow the horns: angle as the rudder's own rotation about its hinge, rad. */
  update(angle: number): void;
}

const X_AXIS = new Vector3(1, 0, 0);
const CABLE = 0.008; // m thick: a little over life size, or it could not be seen

/** A cable of unit length along X, to be placed by stretch(). */
export const cable = (material: Material, size = CABLE): Group => new Group().add(new Mesh(new BoxGeometry(1, size, size), material));

/** Lay a cable() from a to b. */
export function stretch(mesh: Group, a: Vector3, b: Vector3): void {
  const run = b.clone().sub(a);
  mesh.position.copy(a).addScaledVector(run, 0.5);
  mesh.scale.x = run.length();
  mesh.quaternion.copy(new Quaternion().setFromUnitVectors(X_AXIS, run.normalize()));
}

/**
 * A horn each side of the rudder on its hinge line, and a cable from each to where it enters the
 * fuselage. Right pedal forward pulls the right horn forward, which swings the rudder to the right.
 */
export function addRudderHorns(group: Group, rudder: Group, h: NonNullable<VintageCockpit['rudderHorns']>, material: Material): RudderCables {
  const horns = box(0.05, 0.03, 2 * h.halfWidth, material, 0, h.y, 0);
  horns.userData.part = 'rudderHorns';
  rudder.add(horns);
  const cables = [-1, 1].map((side) => {
    const c = cable(material);
    c.userData = { part: 'rudderCable', side };
    group.add(c);
    return c;
  });
  const update = (angle: number) => cables.forEach((c) => {
    const side = c.userData.side as number;
    const tip = new Vector3(rudder.position.x + side * h.halfWidth * Math.sin(angle), h.y, side * h.halfWidth * Math.cos(angle));
    stretch(c, tip, new Vector3(h.entry[0], h.entry[1], side * h.entry[2]));
  });
  update(0);
  return { cables, update };
}
