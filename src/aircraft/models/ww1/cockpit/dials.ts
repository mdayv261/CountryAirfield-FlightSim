// The instruments' metalwork: cases, bezels, switches and the oil pulsator. The dial faces
// themselves are the sim's own gauges, drawn by cockpit/Panel.ts just in front of these. Each
// piece faces -X (back toward the pilot) with its centre at the origin.

import { BoxGeometry, CircleGeometry, CylinderGeometry, Group, Mesh, SphereGeometry, TorusGeometry, type BufferGeometry, type Material } from 'three';
import type { GaugeKind } from '../../../schema';
import type { CockpitMaterials } from './materials';

const toBack = (g: BufferGeometry) => g.rotateY(-Math.PI / 2); // a circle facing +Z now faces -X
const adder = (group: Group) => (g: BufferGeometry, mat: Material, x = 0, y = 0, z = 0) => {
  const o = new Mesh(g, mat);
  o.position.set(x, y, z);
  group.add(o);
};

/** Case and bezel ring round a dial of radius R (a flat oblong case for the slip tube). */
export function dialCase(kind: GaugeKind, R: number, m: CockpitMaterials): Group {
  const group = new Group();
  const add = adder(group);
  if (kind === 'slip') {
    add(new BoxGeometry(0.03, R * 0.85, R * 2.15), m.bezel, 0.017);
    return group;
  }
  add(new CylinderGeometry(R * 1.08, R * 1.08, 0.05, 28).rotateZ(Math.PI / 2), m.black, 0.027);
  add(toBack(new TorusGeometry(R * 1.02, R * 0.07, 8, 36)), m.bezel, -0.004);
  return group;
}

/** Two brass magneto switches; each lever is up when the ignition is on. */
export function switches(R: number, m: CockpitMaterials): { group: Group; levers: Group[] } {
  const group = new Group();
  const add = adder(group);
  const levers = [-0.7, 0.7].map((dz) => {
    add(new CylinderGeometry(R * 0.55, R * 0.6, 0.02, 16).rotateZ(Math.PI / 2), m.brass, -0.005, 0, dz * R);
    const lever = new Group();
    lever.position.set(-0.016, 0, dz * R);
    const bar = new Mesh(new BoxGeometry(0.008, R * 0.8, 0.008), m.steel);
    bar.position.y = R * 0.4;
    lever.add(bar);
    group.add(lever);
    return lever;
  });
  return { group, levers };
}

/** A rotary engine's oil pulsator: a glass dome over the oil, on a brass base. */
export function pulsator(R: number, m: CockpitMaterials): Group {
  const group = new Group();
  const add = adder(group);
  add(new CylinderGeometry(R, R * 1.05, 0.015, 20).rotateZ(Math.PI / 2), m.brass, 0.004);
  add(toBack(new CircleGeometry(R * 0.85, 24)), m.grip, -0.004);
  add(new SphereGeometry(R * 0.85, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(Math.PI / 2), m.glass, -0.004);
  return group;
}
