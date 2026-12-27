// Melbourne (Tullamarine) and Essendon: terminals, air bridges, control tower and parked jets.
// Outlines come from OpenStreetMap; heights not given there are estimates. Sim axes: +x east, +z south, m.

import * as THREE from 'three';
import { ColouredMeshBuilder } from './meshBuilder';

type Point = [number, number];

export interface Airport {
  taxiwayWidth: number;
  /** Length of the parked jets here, m. */
  jetLength: number;
  terminals: Array<{ height: number; outline: Point[] }>;
  /** Centre lines of the air bridges. */
  bridges: Point[][];
  /** Parked jets: middle of the aircraft and heading, rad clockwise from north. */
  jets: Array<{ x: number; z: number; heading: number }>;
  towerHeight: number;
  /** Other buildings beside the aprons. */
  blocks: Array<{ height: number; outline: Point[] }>;
}

const COLOUR = {
  terminal: 0xd6d8da, glass: 0x35526b, roof: 0x9aa0a6, block: 0xc9c5bb, bridge: 0xb9bec4, leg: 0x55595e,
  body: 0xf2f3f5, wing: 0xc4c8cd, engine: 0x6d737a, tail: 0x1f4e8c, window: 0x26303a,
};
/** Air bridge floor height above the apron, and its cross-section, m. */
const BRIDGE = { floor: 3.5, height: 2.6, width: 2.8 };

function prism(outline: Point[], y: number, height: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  return new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y, 0);
}

/**
 * An airliner 1 unit of `length` long: nose towards -z (north), wheels on y = 0. Proportions are
 * those of a typical single-aisle twin jet, about 38 m long with a 36 m wingspan.
 */
export function jetGeometry(length: number): THREE.BufferGeometry {
  const b = new ColouredMeshBuilder();
  const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
  const tube = (r0: number, r1: number, len: number, colour: number, x: number, y: number, z: number) =>
    b.add(new THREE.CylinderGeometry(r0, r1, len, 10).rotateX(Math.PI / 2), colour, at(x, y, z));
  tube(2, 2, 25, COLOUR.body, 0, 4, -1);
  tube(2, 0.4, 7, COLOUR.body, 0, 4, 15); // tail cone, narrowing aft
  tube(0.3, 2, 5.5, COLOUR.body, 0, 4, -16.25); // nose
  b.box(0, 4.9, -15.5, 2.2, 0.5, 1, COLOUR.window);
  // Swept wings and tailplane, one panel each side.
  for (const s of [-1, 1]) {
    const panel = (span: number, chord: number, sweep: number, y: number, z: number, colour: number) =>
      b.add(new THREE.BoxGeometry(span, 0.35, chord), colour, at((s * span) / 2, y, z + (span / 2) * Math.tan(sweep)).multiply(
        new THREE.Matrix4().makeRotationY(-s * sweep)));
    panel(18, 4.2, 0.45, 3.2, -2, COLOUR.wing);
    panel(7, 2.4, 0.5, 4.6, 14, COLOUR.wing);
    tube(1.05, 0.9, 4.2, COLOUR.engine, s * 5.8, 2.1, -1.5);
    b.box(s * 2.7, 1, 2, 0.5, 2, 0.8, COLOUR.leg);
  }
  b.box(0, 1, -12, 0.4, 2, 0.6, COLOUR.leg);
  b.add(new THREE.BoxGeometry(0.4, 7.5, 4), COLOUR.tail, at(0, 9, 15.5).multiply(new THREE.Matrix4().makeRotationX(0.5)));
  const k = length / 38;
  return b.build().scale(k, k, k);
}

/** Everything that stands up at an airport, at ground height y. */
export function createAirportBuildings(a: Airport, tower: Point | null, y: number): THREE.Object3D[] {
  const b = new ColouredMeshBuilder();
  for (const t of a.terminals) {
    b.add(prism(t.outline, y, t.height), COLOUR.terminal);
    b.add(prism(t.outline, y + t.height, 0.6), COLOUR.roof);
    // A band of windows along every outside wall.
    t.outline.slice(1).forEach((q, i) => {
      const p = t.outline[i];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 4) return;
      b.add(new THREE.BoxGeometry(len - 1, t.height * 0.3, 0.3), COLOUR.glass, new THREE.Matrix4()
        .makeRotationY(Math.atan2(p[1] - q[1], q[0] - p[0])).setPosition((p[0] + q[0]) / 2, y + t.height * 0.55, (p[1] + q[1]) / 2));
    });
  }
  for (const k of a.blocks) b.add(prism(k.outline, y, k.height), COLOUR.block);
  for (const line of a.bridges) {
    line.slice(1).forEach((q, i) => {
      const p = line[i];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const turn = new THREE.Matrix4().makeRotationY(Math.atan2(p[1] - q[1], q[0] - p[0]));
      b.add(new THREE.BoxGeometry(len + BRIDGE.width * 0.6, BRIDGE.height, BRIDGE.width), COLOUR.bridge,
        turn.setPosition((p[0] + q[0]) / 2, y + BRIDGE.floor + BRIDGE.height / 2, (p[1] + q[1]) / 2));
      if (len > 6) b.box(q[0], y + BRIDGE.floor / 2, q[1], 0.8, BRIDGE.floor, 0.8, COLOUR.leg);
    });
  }
  if (tower) {
    const [x, z] = tower;
    const shaft = a.towerHeight - 6;
    b.box(x, y + shaft / 2, z, 6, shaft, 6, COLOUR.block);
    b.box(x, y + shaft + 2, z, 11, 4, 11, COLOUR.glass);
    b.box(x, y + shaft + 5, z, 12, 2, 12, COLOUR.roof);
  }
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const buildings = new THREE.Mesh(b.build(), material);
  buildings.receiveShadow = true;
  const jets = new THREE.InstancedMesh(jetGeometry(a.jetLength), material, a.jets.length);
  const m = new THREE.Matrix4();
  // Heading is clockwise from north; three.js turns anticlockwise, seen from above.
  a.jets.forEach((j, i) => jets.setMatrixAt(i, m.makeRotationY(-j.heading).setPosition(j.x, y, j.z)));
  jets.computeBoundingSphere();
  return [buildings, jets];
}
