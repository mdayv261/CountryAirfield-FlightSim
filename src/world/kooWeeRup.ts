// Koo Wee Rup as Mike wants it: one four-door hangar like Tyabb's (52 x 11 m) in place of the
// mapped pair, and the clubroom to its right (east) with a clear view of the strip.
// Sim axes: +x east, +z south, m.

import { densify } from './grassTaxiways';
import type { RegionAirfield } from './regionAirfields';

type Point = [number, number];

/** The taxiway runs this far north of the runway centreline. */
const LANE = 30;
/** Other aircraft park on the grass between the taxiway and the clubroom. */
const PARKING = 46;
/** Hangar doors and clubroom veranda are both this far from the centreline. */
const FRONT = 66;
const HANGAR = { length: 52, width: 11, height: 3.6 };
/** Along the strip from its western end. */
const HANGAR_AT = 300;
const CLUB_AT = 347;
const STANDS_AT = [380, 394, 408, 422];

export function withKooWeeRup(fields: RegionAirfield[]): RegionAirfield[] {
  return fields.map((f) => {
    if (f.name !== 'Koo Wee Rup') return f;
    const [a, b] = [f.runways[0].line[0], f.runways[0].line[f.runways[0].line.length - 1]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    /** `s` metres east along the strip, `d` metres north of its centreline. */
    const at = (s: number, d: number): Point => [a[0] + ux * s + uz * d, a[1] + uz * s - ux * d];
    const half = HANGAR.length / 2;
    return {
      ...f,
      buildings: [{
        height: HANGAR.height,
        outline: [at(HANGAR_AT - half, FRONT), at(HANGAR_AT + half, FRONT), at(HANGAR_AT + half, FRONT + HANGAR.width), at(HANGAR_AT - half, FRONT + HANGAR.width)],
      }],
      // Grey apron from in front of the four doors, 20 m out towards the strip.
      aprons: [[at(HANGAR_AT - half, FRONT - 20), at(HANGAR_AT + half, FRONT - 20), at(HANGAR_AT + half, FRONT), at(HANGAR_AT - half, FRONT)]],
      // Veranda 3 m in front of an 8 m half-depth, turned to face the strip.
      clubroom: { x: at(CLUB_AT, FRONT + 11)[0], z: at(CLUB_AT, FRONT + 11)[1], angle: Math.atan2(ux, uz) },
      // Gravel taxiway to both thresholds, with a link down from the apron.
      taxiways: [
        densify([at(0, 0), at(20, LANE), at(length - 20, LANE), at(length, 0)]),
        densify([at(HANGAR_AT, FRONT - 20), at(HANGAR_AT, LANE)]),
      ],
      paved: { concreteAprons: false, gravelTaxiways: true },
      stands: STANDS_AT.map((s) => at(s, PARKING)),
    };
  });
}
