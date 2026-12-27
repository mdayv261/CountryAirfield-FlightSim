// Kyneton as Mike describes it (not in the OpenStreetMap data): a row of four hangars, a
// concrete apron in front of them and gravel taxiways to both thresholds of 18/36.
// Positions are estimates placed around the mapped apron. Sim axes: +x east, +z south, m.

import type { RegionAirfield } from './regionAirfields';

type Point = [number, number];

const rect = (x0: number, z0: number, x1: number, z1: number): Point[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

/** West edge of the apron, where the hangar doors are. */
const DOORS_X = -65691;
/** Hangar centres, north to south. */
const HANGAR_Z = [-114699.5, -114686.5, -114673.5, -114660.5];
const HANGAR = { width: 12, depth: 12, height: 4 };
/** Parking spots for the other aircraft: south of the hangar row, out of your way. */
const STAND_X = -65668;
const STAND_Z = [-114646, -114633, -114620, -114607];
/** From the mapped taxiway, parallel to the runway, to the 18 (north) threshold. */
const NORTH_TAXIWAY: Point[] = [[-65620, -114818], [-65565, -115222], [-65519, -115229]];

export function withKyneton(fields: RegionAirfield[]): RegionAirfield[] {
  return fields.map((f) =>
    f.name !== 'Kyneton'
      ? f
      : {
          ...f,
          aprons: [rect(DOORS_X, -114707, -65650, -114600)],
          buildings: [
            ...f.buildings,
            ...HANGAR_Z.map((z) => ({
              height: HANGAR.height,
              outline: rect(DOORS_X - HANGAR.depth, z - HANGAR.width / 2, DOORS_X, z + HANGAR.width / 2),
            })),
          ],
          taxiways: [...f.taxiways, NORTH_TAXIWAY],
          stands: STAND_Z.map((z): Point => [STAND_X, z]),
          paved: { concreteAprons: true, gravelTaxiways: true },
        },
  );
}
