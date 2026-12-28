// The one door into the code copied from the Battle of Britain sim (src/bob, plain JavaScript, unchanged).
// Its axes are x forward, y up, z right; this sim's are x right, y up, z aft.
import { aircraftById, engineFor } from './aircraft/index.js';

/** The parts of a Battle of Britain aircraft data file that this sim reads. */
export interface BobAircraft {
  id: string;
  name: string;
  side: 'RAF' | 'Luftwaffe';
  geometry: { span: number; wingArea: number; mac: number; length: number };
  mass: { flying: number; ixx: number; iyy: number; izz: number };
  controls: { flapStops: number; flapTime: number; gearTime: number; flapTravel: number };
  gear: {
    main: { x: number; y: number; z: number; radius: number };
    tail: { x: number; y: number; radius: number };
    mainDeflection: number;
    tailDeflection: number;
    dampingRatio: number;
  };
  contacts: Record<string, { x: number; y: number; z: number }>;
  propHub?: { x: number; y: number };
  engines?: Record<string, { x: number; y: number; z: number }>;
  propeller: { diameter: number; gearRatio: number; rotation: number; inertia: number; rpmMin: number; rpmMax: number };
  limits: { g: { damage: number; fail: number }; diveEas: number };
  eye: { x: number; y: number };
}

export const bobAircraft = (id: string): BobAircraft => (aircraftById as unknown as Record<string, BobAircraft>)[id];
export const bobEngine = (ac: BobAircraft): { name: string; cylinders: number; maxSpeed: number; ratings: { normal: { cb: number[][] } } } =>
  engineFor(ac as never) as never;
