// Builds an aircraft's 3D cockpit from its layout (the `vintage.cockpit` data), its fuselage shape
// (the model's stations) and its instruments (the `panel` data). Shown only in the cockpit view;
// the model hides the fuselage section it replaces.

import { BoxGeometry, CapsuleGeometry, Group, Mesh, Shape, ShapeGeometry } from 'three';
import { boardGauges, cockpitSpan, freeGauges, type Ww1Aircraft } from '../layout';
import { fuselageAt, type Station } from '../parts';
import { dialCase, pulsator, switches } from './dials';
import { deckFittings, gunPad, gunPosts, gunRing } from './fittings';
import { cockpitMaterials } from './materials';
import { rudderBar } from './rudderBar';
import { archHeight, coaming, decking, deckHeight, fuselageTop, frames, gun, ringSight, scaleUV, stick, throttle, walls, windscreen } from './parts';

const STICK_PULL = 0.28; // rad the stick tilts back at full pull (and forward at full push)
const STICK_ROLL = 0.3; // rad it tilts sideways at full roll
const THROTTLE_SWEEP = 0.9; // rad the throttle lever travels from closed to open

export interface Cockpit {
  group: Group;
  /** The parts that move (so the rest can be merged into a few meshes). */
  moving: Group[];
  /** Stick, rudder bar (pedal +1: right pedal forward) and throttle follow the controls; the switches show the ignition. */
  animate(pull: number, roll: number, pedal: number, throttle: number, ignition: boolean): void;
}

export function buildCockpit(ac: Ww1Aircraft, stations: Station[]): Cockpit {
  const c = ac.cockpit;
  const m = cockpitMaterials(c.style);
  const group = new Group();
  const german = ac.gunType === 'lmg0815';
  const { opening } = c;

  group.add(coaming(stations, opening, m.leather));
  // The walls run on to the end of the fuselage section the model hides (just ahead of the board).
  // Where the board stops short of the floor, the pilot sees the rudder bar in the footwell beyond it.
  const well = c.rudderBar;
  const section = { ...opening, front: well ? well.footwellTo : cockpitSpan(ac)[1] };
  group.add(walls(stations, section, c.floorY, m.walls, m.decking, m.floor));
  group.add(frames(stations, opening, c.floorY, m.frame, m.steel, c.style.frame === 'tube'));
  // The decking starts at the opening, or just ahead of the panel where the rim arches over the panel
  // (otherwise its back edge would cut across the tops of the dials).
  const deckFrom = opening.frontArch !== undefined ? Math.max(opening.front - 0.01, c.panel.x + 0.005) : opening.front - 0.01;
  group.add(decking(stations, deckFrom, c.decking.to, c.decking.halfWidth, c.decking.hump, m.decking));

  // The instrument board: a plywood bulkhead across the front of the opening, leaning forward.
  const board = new Group();
  board.position.set(c.panel.x, c.panel.topY, 0);
  board.rotation.z = -c.panel.tilt;
  // Its outline fills the fuselage under the decking (or under the rim's front arch, where the rim
  // closes across the front): straight sides, an arched top.
  const outline = new Shape();
  const hw = opening.halfWidth + 0.02;
  const bottom = (c.panel.bottomY ?? c.floorY) - c.panel.topY;
  const topAt = opening.frontArch !== undefined
    ? (z: number) => archHeight(stations, opening, Math.min(Math.abs(z), opening.halfWidth)) - opening.rimRadius * 0.5
    : (z: number) => deckHeight(stations, c.panel.x, z, c.decking.hump) - 0.004;
  outline.moveTo(-hw, bottom);
  for (let i = 0; i <= 16; i++) {
    const z = -hw + (2 * hw * i) / 16;
    outline.lineTo(z, topAt(z) - c.panel.topY);
  }
  outline.lineTo(hw, bottom);
  const plateGeometry = new ShapeGeometry(outline);
  plateGeometry.rotateY(-Math.PI / 2); // the outline's x becomes z, facing -X (toward the pilot)
  scaleUV(plateGeometry, 2, 2);
  const plate = new Mesh(plateGeometry, m.plywood);
  plate.position.x = 0.002;
  board.add(plate);
  if (c.panel.bottomY !== undefined) { // a wooden batten along the cut edge
    const batten = new Mesh(new BoxGeometry(0.016, 0.014, 2 * hw), m.grip);
    batten.position.set(0.006, bottom, 0);
    board.add(batten);
  }
  group.add(board);

  // Cases and bezels behind the dials, and the other fittings, about the panel's centre.
  const levers: Group[] = [];
  const pn = ac.data.panel!;
  const dials = new Group();
  dials.position.set(-pn.position_m[2], pn.position_m[1], pn.position_m[0]);
  dials.rotation.z = (-pn.tilt_deg * Math.PI) / 180;
  const place = (object: Group, [right, up]: [number, number]) => {
    object.position.set(0.003, up, right);
    dials.add(object);
  };
  for (const g of boardGauges(ac)) place(dialCase(g.kind, g.diameter_m / 2, m), g.at_m);
  for (const f of c.fittings) {
    if (f.kind === 'pulsator') place(pulsator(f.radius_m, m), f.at_m);
    else {
      const s = switches(f.radius_m, m);
      levers.push(...s.levers);
      place(s.group, f.at_m);
    }
  }
  group.add(dials);
  for (const g of freeGauges(ac)) {
    // At its own place in the cockpit, turned to face the pilot's eye.
    const holder = new Group();
    holder.position.set(-g.position_m[2], g.position_m[1], g.position_m[0]);
    holder.lookAt(ac.eye.x, ac.eye.y, ac.eye.z); // the holder's +Z now points at the eye
    const casing = dialCase(g.kind, g.diameter_m / 2, m);
    casing.rotation.y = Math.PI / 2; // and the dial's face (-X) along it
    casing.position.z = -0.003;
    holder.add(casing);
    group.add(holder);
  }

  // A padded leather crash pad on the decking's edge above the board, between the breeches.
  if (c.crashPad !== false) {
    const pad = new Mesh(new CapsuleGeometry(0.025, 0.12, 6, 12).rotateX(Math.PI / 2), m.leather);
    pad.position.set(c.panel.x - 0.01, deckHeight(stations, c.panel.x, 0, c.decking.hump) - 0.01, 0);
    group.add(pad);
  }

  // The guns on the decking, on posts where the cockpit has them. An over-wing gun (the Nieuport's
  // Lewis) is up on the wing, drawn with the aircraft's model, not here.
  if (ac.gunType !== 'lewis') {
    for (const mount of ac.mounts) group.add(gun(ac.gunType, c.breechX, mount.x, mount.y, mount.z, m));
    const { y, z } = ac.mounts[ac.mounts.length - 1];
    if (c.gunPosts) group.add(gunPosts(c.gunPosts, y, z, german ? 0.12 : 0.11, m.paintedSteel));
    if (c.gunPads) for (const mount of ac.mounts) group.add(gunPad(c.breechX, mount.y, mount.z, m.leather));
  }
  const deckAt = (x: number, z = 0) => deckHeight(stations, x, z, c.decking.hump);
  const { sight } = c;
  if (sight.kind === 'gunRings') {
    const jacket = german ? 0.047 : 0.044;
    for (const mount of ac.mounts) group.add(gunRing(sight.x, mount.y + jacket, mount.z, m, sight.ringRadius));
  } else group.add(ringSight(ac.eye.y, sight.ringX, sight.beadX, deckAt(sight.ringX), deckAt(sight.beadX), m));
  if (c.deckFittings) {
    const across = Math.min(c.decking.halfWidth, fuselageAt(stations, c.deckFittings.boltStripX).w / 2) * 0.75;
    group.add(deckFittings(c.deckFittings, deckAt, across, m, m.decking));
  }
  if (c.windscreen) group.add(windscreen(c.windscreen, m));

  const column = stick(c.stick.x, c.floorY, 0.4, german, m);
  const lever = throttle(c.throttle, m);
  group.add(column.group, lever.group);
  const pedals = well && rudderBar(well, c.floorY, m);
  if (pedals) {
    // The board that closes the footwell ahead, up to just inside the fuselage's top at its corners.
    const high = fuselageTop(stations, well.footwellTo, opening.halfWidth) - 0.01 - c.floorY;
    const firewall = new Mesh(new BoxGeometry(0.01, high, 2 * opening.halfWidth), m.black);
    firewall.position.set(well.footwellTo, c.floorY + high / 2, 0);
    group.add(pedals.group, firewall);
  }

  return {
    group,
    moving: [column.pivot, lever.lever, ...levers, ...(pedals ? [pedals.bar, ...pedals.cables] : [])],
    animate(pull, roll, pedal, opening01, ignition) {
      pedals?.turn(pedal);
      column.pivot.rotation.z = pull * STICK_PULL;
      column.pivot.rotation.x = roll * STICK_ROLL;
      lever.lever.rotation.z = (0.5 - opening01) * THROTTLE_SWEEP;
      for (const l of levers) l.rotation.z = ignition ? 0 : Math.PI;
    },
  };
}
