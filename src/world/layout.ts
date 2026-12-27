// World layout data: every airfield, terrain and scenery dimension lives here, so the
// builders contain no magic numbers. SI units (m, rad). Axes: +X east, +Y up, +Z south.
// Field level is y = 0 (Tyabb's 88 ft elevation is applied by the atmosphere model).

import { APRON_AREAS, CLUBHOUSE_PLOT, HELIPAD, TAXIWAY_LINES, toSim } from './tyabb';

/** Axis-aligned rectangle on the ground: centre and full sizes along X (east) and Z (south). */
export interface GroundRect {
  cx: number;
  cz: number;
  sizeX: number;
  sizeZ: number;
}

const rect = (cx: number, cz: number, sizeX: number, sizeZ: number): GroundRect => ({ cx, cz, sizeX, sizeZ });
/** A mapped [x, z, sizeX, sizeZ] plot moved into sim axes (sizes unchanged: the turn is under 1 degree). */
export function simRect([x, z, sx, sz]: readonly [number, number, number, number]): GroundRect {
  const [cx, cz] = toSim([x, z]);
  return rect(cx, cz, sx, sz);
}

/** Sealed width of 17/35 (Peninsula Aero Club and Shire of Mornington Peninsula: 10 m). */
const MAIN_WIDTH = 10;
/** Crushed rock shoulder along each side of the seal (Peninsula Aero Club: 3 m). */
const SHOULDER_WIDTH = 3;
const SIDE_WIDTH = 18;
const MAIN_LENGTH = 1000;
const PAVEMENT_NORTH_Z = -590;
const PAVEMENT_SOUTH_Z = 537;
const CROSS_LENGTH = 617;
const CROSS_WIDTH = 18;
const CROSS_Z = -187;

export const RUNWAYS = {
  /** Runway 17/35, threshold to threshold. */
  length: MAIN_LENGTH,
  main: rect(0, 0, MAIN_WIDTH, MAIN_LENGTH),
  /** All the sealed pavement, including the turning areas beyond each threshold. */
  pavement: rect(0, (PAVEMENT_NORTH_Z + PAVEMENT_SOUTH_Z) / 2, MAIN_WIDTH, PAVEMENT_SOUTH_Z - PAVEMENT_NORTH_Z),
  /** Gravel shoulders, west then east, alongside all the sealed pavement. */
  shoulders: [-1, 1].map((s) =>
    rect(s * (MAIN_WIDTH / 2 + SHOULDER_WIDTH / 2), (PAVEMENT_NORTH_Z + PAVEMENT_SOUTH_Z) / 2, SHOULDER_WIDTH, PAVEMENT_SOUTH_Z - PAVEMENT_NORTH_Z),
  ),
  /** Grass runway alongside the western shoulder of 17/35 (from Mike). Same length assumed. */
  side: rect(-MAIN_WIDTH / 2 - SHOULDER_WIDTH - SIDE_WIDTH / 2, 0, SIDE_WIDTH, MAIN_LENGTH),
  /** Grass runway 08/26, running west from the west edge of 17/35. 18 m, as all grass strips (Mike). */
  cross: rect(-MAIN_WIDTH / 2 - CROSS_LENGTH / 2, CROSS_Z, CROSS_LENGTH, CROSS_WIDTH),
  /** Height of runway surfaces above the terrain, m (stops depth fighting). */
  surfaceLift: 0.05,
};

export const APRONS: GroundRect[] = APRON_AREAS.map(simRect);
export const HELIPAD_RECT = simRect(HELIPAD);

/** A straight piece of pavement between two points. */
export interface Segment { x0: number; z0: number; x1: number; z1: number; width: number }

export function segments(line: ReadonlyArray<readonly [number, number]>, width: number): Segment[] {
  const p = line.map(toSim);
  return p.slice(1).map(([x1, z1], i) => ({ x0: p[i][0], z0: p[i][1], x1, z1, width }));
}

const TAXIWAY_WIDTH = 8;
export const TAXIWAYS: Segment[] = TAXIWAY_LINES.flatMap((l) => segments(l, TAXIWAY_WIDTH));

/** Apron start: on the main apron, facing west towards runway 17/35. */
export const APRON_SPAWN = { x: toSim([105, -318])[0], z: toSim([105, -318])[1], headingDeg: 270 };

export const SURFACES = {
  /** Size of the coloured patches that give surfaces some texture, m. */
  patch: 2,
  asphalt: 0x6b6d70,
  taxiway: 0xaaa393,
  shoulder: 0xa39c8c,
  apron: 0x98958c,
  concrete: 0xbfbdb5,
  road: 0x45474b,
  quarry: 0xbdb3a0,
  marking: 0xeeeeea,
  /** Mown grass runway: alternating light/dark mowing stripes along its length. */
  grassLight: 0x9cbc66,
  grassDark: 0x86a956,
  /** Random brightness variation per patch, as a fraction. */
  jitter: 0.025,
  seed: 36,
};

/** Gravel pit beside the field, west of runway 17/35 (from the air). */
export const QUARRY = rect(-245, -400, 110, 270);

/** Regional roads by class: freeway, highway, secondary, slip lane, connector road. */
export const ROAD_STYLE = {
  width: [13, 11, 9, 7, 8, 60, 14, 22],
  colour: [0x45474b, 0x45474b, 0x45474b, 0x45474b, 0x45474b, 0x3f6f96, 0x2e3033, 0xc2a878],
  /** Height above the ground for each terrain detail level, and how much wider far roads are drawn. */
  innerLift: 0.2,
  innerWiden: 1,
  lift: [1, 4, 8],
  widen: [1.4, 2.2, 3],
};

export const MARKERS = {
  coneSpacing: 50,
  /** CASA-style white edge cone. */
  cone: { height: 0.75, baseRadius: 0.33, radialSegments: 8 },
  /** Cones sit this far outside the runway edge so wheels running on the edge miss them. */
  coneOffset: 5,
  /** White gable (triangular prism) threshold markers laid across each runway end. */
  gable: { length: 3, width: 0.9, height: 0.5 },
  gablesPerThreshold: 6,
  colour: 0xf4f4f0,
};

export const HANGAR = {
  /** Eave height; long T-hangar rows are lower than the big maintenance hangars. */
  rowWallHeight: 3.6,
  bigWallHeight: 5.5,
  /** A footprint at least this wide both ways counts as a big hangar, m. */
  bigSpan: 22,
  ridgeRise: 1.6,
  walls: [0xc4c7c9, 0xd9d8d2, 0xd9cfb4, 0xb7c0c4],
  roofs: [0xd7d9da, 0xa9adb0, 0xc6cacc, 0x8d959a],
  door: 0x6d7378,
};

/** Clubhouse moved this far from its mapped spot towards runway 17/35 (1.5 x its 16 m width), m. */
export const CLUBHOUSE_SHIFT_X = -24;
const mappedClubhouse = simRect(CLUBHOUSE_PLOT);

/** Peninsula Aero Club clubhouse: two storeys, veranda facing the runway (west). */
export const CLUBHOUSE = {
  plot: { ...mappedClubhouse, cx: mappedClubhouse.cx + CLUBHOUSE_SHIFT_X },
  storeyHeight: 3,
  storeys: 2,
  roofRise: 1.6,
  verandaDepth: 3,
  verandaPosts: 7,
  walls: 0xe9ddbf,
  roof: 0x9b3a2c,
  trim: 0xf5f2ea,
  window: 0x3a4d5e,
  deck: 0x8a6a48,
};

/** Houses of Tyabb township east and north of the field (representative, not mapped one by one). */
export const TOWN = {
  seed: 3913,
  /** [minX, maxX, minZ, maxZ, spacingX, spacingZ, fill fraction] in sim metres. */
  blocks: [
    [305, 850, -600, -215, 26, 34, 0.85],
    [320, 850, -180, 560, 85, 95, 0.55],
    [20, 850, -900, -640, 60, 70, 0.6],
  ] as const,
  walls: [0xe6ddcc, 0xc9b8a0, 0xb8c0c2, 0xd7c2b0, 0xefece4],
  roofs: [0x8b3a2e, 0x5a5f66, 0x6f5a48, 0x9ea3a6, 0x3f4a52],
};

export const WINDSOCK = {
  mastHeight: 9,
  /** Pole for the windsocks on the clubroom roof ridges, m. */
  roofPoleHeight: 3,
  mastRadius: 0.075,
  length: 5.4,
  mouthRadius: 0.675,
  tailRadius: 0.33,
  segments: 5,
  colours: [0xff6a13, 0xf6f6f2],
  mastColour: 0xd8d8d8,
  /** Wind speed at which the sock flies fully horizontal: 15 kt in m/s. */
  fullSpeedMps: (15 * 1852) / 3600,
  /** Flutter: small yaw/pitch wobble that grows with wind speed, rad and Hz. */
  flutterAmplitude: 0.06,
  flutterHz: 1.7,
};

export const TERRAIN = {
  size: 6000,
  /** Grid spacing of the height mesh, m. Fine enough to shape the dam bank. */
  cell: 15,
  hillMax: 30,
  seed: 1931,
  /** Longest hill wavelength, m. Long wavelengths keep the hills gentle. */
  baseWavelength: 1800,
  octaves: 4,
  /** Amplitude ratio between octaves; below 0.5 keeps fine detail from steepening slopes. */
  gain: 0.35,
  /** fBm values between these map to zero..full hill height (smoothstep). */
  hillLow: 0.32,
  hillHigh: 0.74,
  /** Flat airfield zone (y = 0 exactly), extended along the runway for the approaches. */
  flatZone: { minX: -750, maxX: 950, minZ: -900, maxZ: 900 },
  /** Distance over which hills rise from the flat zone to full height. */
  flatBlend: 500,
  /** Heights fade to zero over this distance at the map edge to meet the outer skirt. */
  edgeFade: 1000,
  /** Outer ground skirt beyond the heightmap, to the horizon. */
  skirtSize: 60000,
  /** Paddock patchwork: fenced blocks of this size, each given one pasture/crop colour. */
  paddockSize: 420,
  paddockColours: [0x6f8f45, 0x7c9a4c, 0x8f9a52, 0xb9a865, 0x627f3d, 0xa49a5a],
  /** Mown grass around the runways, apron and buildings. */
  airfieldGrass: 0x7a9e4e,
  mownZone: { minX: -130, maxX: 290, minZ: -620, maxZ: 560 },
  /** Bare earth on the dam bank. */
  bankEarth: 0x8f7a58,
  /** Sea, bays and reservoirs. */
  water: 0x3f6f96,
  /** Higher ground (the Dandenongs, ranges, Arthurs Seat) is drawn as forest: m above the field. */
  forestAbove: 190,
  forest: 0x3f5a35,
  /** Built-up ground seen from the air: roofs and gardens, and concrete yards. */
  suburb: 0x9d9a86,
  industry: 0xa9a9a5,
  /** Random brightness variation per vertex, as a fraction. */
  colourJitter: 0.06,
};

export const DAM = {
  /** Farm dam south-west of the field. */
  cx: toSim([-292, 460])[0],
  cz: toSim([-292, 460])[1],
  radius: 22,
  depth: 3,
  waterLevel: -0.6,
  waterColour: 0x4d7a96,
  bankHeight: 1.6,
  bankWidth: 14,
  /** Terrain is levelled to the bank base out to this radius. */
  levelRadius: 70,
};

export const VEGETATION = {
  seed: 77,
  /** Keep trees clear of these zones: 17/35 and approaches, aerodrome, 08/26, quarry, town. */
  clearZones: [
    { minX: -60, maxX: 60, minZ: -1100, maxZ: 1100 },
    { minX: -140, maxX: 320, minZ: -640, maxZ: 570 },
    { minX: -720, maxX: 0, minZ: -235, maxZ: -140 },
    { minX: -305, maxX: -185, minZ: -540, maxZ: -260 },
    { minX: 300, maxX: 910, minZ: -640, maxZ: -180 },
  ],
  /** Windbreak tree lines along paddock fences: [x0, z0, x1, z1]. */
  treeLines: [
    [-900, 185, -60, 185],
    [-900, -80, -320, -80],
    [-400, -1300, -400, -660],
    [300, -500, 300, 1200],
    [-1500, -1200, 200, -1200],
    [600, 1300, 2200, 1300],
    [-2400, 400, -600, 400],
    [900, -1600, 900, -200],
    [-1200, 1600, -1200, 2600],
    [1400, 300, 2600, 300],
  ] as const,
  treeLineSpacing: 9,
  /** Gum clusters: count, cluster radius, trees per cluster. */
  gumClusters: 70,
  gumClusterRadius: 45,
  gumsPerCluster: [5, 14] as const,
  /** Scattered single paddock gums. */
  scatteredGums: 220,
  gumHeight: [12, 24] as const,
  lineTreeHeight: [9, 14] as const,
  /** Gums stay this far inside the heightmap edge. */
  edgeMargin: 300,
  /** Position jitter of windbreak trees along/across their line, m. */
  lineJitter: 1.5,
  gumTrunk: 0xcfc6b2,
  lineTrunk: 0x6b5540,
  gumCanopy: [0x6e7f4c, 0x5f7445, 0x7a8a58, 0x687a50],
  lineCanopy: [0x3e5733, 0x46603a, 0x3a5230],
};

export const SKY = {
  zenith: 0x2f6fc0,
  horizon: 0xc4dbef,
  /**
   * Sun position from the time of day (sun.ts): a country field in Victoria near an equinox,
   * so the sun crosses the northern sky, rising due east at 06:00 and setting due west at
   * 18:00 (local solar time). Daylight only: the time-of-day setting runs 07:00–17:00.
   * At the default 11:00 the sun is about 24° east of north, 50° up.
   */
  latitudeDeg: -38.27,
  declinationDeg: 0,
  dayStartHour: 7,
  dayEndHour: 17,
  /** Below this sun elevation the light reddens and dims towards its low-sun values. */
  lowSunDeg: 25,
  lowSunColour: 0xffc890,
  lowSunIntensity: 1.2,
  /** Fill light falls to this share of its noon value when the sun is low. */
  lowSunHemiFraction: 0.75,
  sunColour: 0xfff4e0,
  domeRadius: 25000,
  fogNear: 2500,
  fogFar: 16000,
  /** Haze used with the 60 km region loaded. */
  regionFogNear: 8000,
  regionFogFar: 65000,
  sunIntensity: 2.0,
  /** Hemisphere fill light: sky colour, ground bounce colour, intensity. */
  hemiSky: 0xcfe4ff,
  hemiGround: 0x5a6238,
  hemiIntensity: 1.1,
  /**
   * Sun shadows cover a fixed square around the airfield buildings (half-size, m). A
   * 2048 map over 800 m gives ~0.4 m texels: enough for hangars, trees and cones.
   */
  shadowCentre: [110, 0, -280] as const,
  shadowHalfSize: 400,
  shadowMapSize: 2048,
};

export const CLOUDS = {
  seed: 4500,
  /**
   * Scattered cumulus between 5,000 and 10,000 ft above sea level. Heights here are above
   * Tyabb (88 ft): flat bases from `base` up, and no top above `ceiling`.
   */
  base: 1497,
  ceiling: 3021,
  /** Size of the repeating cloud field (square), which stays centred on the viewer. */
  extent: 32000,
  /** How far the viewer moves before the field is re-centred, m. */
  recentre: 1000,
  /** Average distance between cloud centres, and the share of places that have a cloud. */
  spacing: 1900,
  fill: 0.35,
  /** Cloud radius, depth (base to top) and number of lobes, from the smallest to the largest. */
  radius: [280, 900] as const,
  depth: [220, 1000] as const,
  lobes: [10, 34] as const,
  /** How much the underside of each lobe is flattened. */
  baseSquash: 0.15,
  colour: 0xffffff,
  underside: 0xaab3c2,
  /** Self-lit share so shaded sides stay a soft blue-grey rather than dark. */
  emissive: 0x6a7282,
};
