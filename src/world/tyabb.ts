// Tyabb aerodrome (YTYA), Mornington Peninsula: mapped geometry.
// Source: (c) OpenStreetMap contributors, ODbL (retrieved 26 Dec 2026). Runway lengths and
// designations: Peninsula Aero Club handbook and Mornington Peninsula Shire precinct plan.
//
// Raw points are metres east (x) and south (z) of 38.2668 S 145.1795 E. toSim() moves the
// origin to the middle of runway 17/35 and turns the map 0.81 degrees so that runway lies
// exactly along the sim's Z axis.

export type Point = readonly [number, number];

const ORIGIN_X = 10.6;
const ORIGIN_Z = 19;
const SKEW = 0.0142;

export function toSim([x, z]: Point): [number, number] {
  const dx = x - ORIGIN_X;
  const dz = z - ORIGIN_Z;
  return [dx + SKEW * dz, dz - SKEW * dx];
}

/** Taxiway centrelines. */
export const TAXIWAY_LINES: Point[][] = [
  [[-108,-568],[-60,-566],[-35,-564],[-19,-570],[17,-583],[39,-586],[51,-582],[61,-573],[65,-563],[66,-544],[66,-403],[67,-290],[65,-210],[63,54],[66,193],[66,470],[67,549],[62,565],[54,574],[41,581],[27,582],[15,578],[7,569],[3,556]],
  [[66,-379],[153,-379]],
  [[8,193],[66,193]],
  [[65,-172],[13,-172]],
  [[66,-403],[174,-403],[287,-404]],
  [[105,376],[99,376],[79,381],[66,380]],
  [[169,-135],[169,-248]],
  [[196,-162],[249,-161],[257,-155],[260,-145],[255,-128],[240,-135],[198,-134],[160,-136],[65,-137]],
  [[263,-266],[273,-265],[276,-258],[271,-250],[240,-250],[169,-248],[113,-246],[66,-246]],
  [[66,470],[159,470]],
  [[204,-249],[203,-189],[239,-189],[240,-250]],
  [[119,-197],[118,-137]],
  [[222,-275],[164,-275],[164,-248]],
  [[18,-547],[28,-561],[42,-566],[53,-563],[60,-557],[66,-544]],
  [[110,-512],[109,-573],[61,-573]],
  [[115,-498],[115,-403]],
  [[144,-498],[144,-403]],
  [[141,-358],[66,-358]],
  [[174,-403],[174,-327],[66,-327]],
  [[-45,-563],[-49,-538],[-62,-503],[-65,-471],[-69,-456],[-80,-446],[-117,-443]],
  [[-105,-516],[-58,-516]],
];

/** Aprons as [centre x, centre z, size x, size z]. */
export const APRON_AREAS: ReadonlyArray<readonly [number, number, number, number]> = [
  [112.5, -317.5, 93, 55], // main apron, west of the clubhouse block
  [176.5, -346.5, 35, 79],
  [-96, -518, 50, 22], // Old Aeroplane Company
  [142.5, 477.5, 33, 15],
  [114, 377, 24, 16],
];

export const HELIPAD: readonly [number, number, number, number] = [89.5, -228, 47, 36];

/** Hangars and sheds as [centre x, centre z, size x, size z]. */
export const HANGAR_PLOTS: ReadonlyArray<readonly [number, number, number, number]> = [
  [96,-533,13,64],[100,-454,14,84],[130,-457,15,87],[158,-469,13,58],[126,-520,15,23],
  [169,-423,17,26],[200,-424,16,25],[232,-425,16,26],[266,-424,17,25],
  [210,-349,31,84],[252,-346,38,54],
  [196,-262,52,11],[245,-266,33,16],[260,-206,26,74],
  [143,-172,36,52],[183,-171,23,51],[222,-174,53,11],[222,-147,55,10],[222,-119,55,12],[152,-112,80,26],
  [-95,-545,48,32],[-103,-478,30,57],
];

export const CLUBHOUSE_PLOT: readonly [number, number, number, number] = [124, -270, 16, 26];

export const WINDSOCK_POINTS: Point[] = [[-77, -200], [-17, -500], [-34, 515]];

/** Fuel bowsers: placed by Mike, who flew from Tyabb (40 m west of the parking area's eastern edge). */
export const FUEL_POINT: Point = [151, -345];

export const ROADS: Array<{ name: string; width: number; line: Point[] }> = [
  { name: 'Mornington-Tyabb Road', width: 10, line: [[-850,-608],[-178,-609],[299,-610],[890,-611]] },
  { name: 'Stuart Road', width: 7, line: [[299,-610],[298,-292],[298,-193],[297,99],[300,588]] },
  { name: 'Frankston-Flinders Road', width: 10, line: [[891,-792],[890,-593],[899,-250],[898,405],[886,760]] },
  { name: 'Craig Avenue', width: 6, line: [[298,-445],[443,-453],[587,-437],[736,-460]] },
  { name: 'Kathleen Crescent', width: 6, line: [[302,-193],[612,-192],[833,-192]] },
];
