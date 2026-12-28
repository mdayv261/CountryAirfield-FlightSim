// The Second World War fighters' data, worked out from the Battle of Britain sim's own data files
// (src/bob/aircraft) so that every figure has one home. Its sources are listed in that project's docs/AIRCRAFT_DATA.md.
// The flight itself comes from that sim's aerodynamics and engine code (physics/WarbirdAircraft.ts);
// what is here is what this sim needs around it: mass, inertia, landing gear, limits, sound.
import { bobAircraft, bobEngine, type BobAircraft } from '../bob/bridge';
import { validateAircraftData, type AircraftData, type GearLeg } from './schema';

const G = 9.80665;
const PILOT_KG = 90;
const RPM = (rad: number) => (rad * 60) / (2 * Math.PI);
/** Internal fuel, litres (the Battle of Britain sim does not burn fuel; these set the split of its flying mass). */
const FUEL_L: Record<string, number> = { hurricane: 440, spitfire: 386, bf109e4: 400, bf110c4: 1270 };

/** Where each leg touches, this sim's axes. */
const at = (x: number, y: number, z: number): [number, number, number] => [z, y, -x];

function legs(ac: BobAircraft): GearLeg[] {
  const g = ac.gear;
  const { main, tail } = g;
  // Share of the weight on the main wheels, from where the wheels sit either side of the centre of gravity.
  const share = Math.abs(tail.x) / (Math.abs(tail.x) + main.x);
  const weight = ac.mass.flying * G;
  const strut = (load: number, squash: number) => {
    const k = load / squash;
    return { spring_N_per_m: Math.round(k), damper_Ns_per_m: Math.round(2 * g.dampingRatio * Math.sqrt((k * load) / G)) };
  };
  const mainStrut = strut((weight * share) / 2, g.mainDeflection);
  const wheel = (name: string, z: number): GearLeg => ({
    name, kind: 'wheel', position_m: at(main.x, main.y - main.radius, z), ...mainStrut,
    travel_m: 0.28, tyreRadius_m: main.radius, brake: true,
  });
  const points: GearLeg[] = Object.entries(ac.contacts).map(([name, p]) => ({
    name, kind: 'skid', position_m: at(p.x, p.y, p.z), spring_N_per_m: 250000, damper_Ns_per_m: 12000, travel_m: 0.08,
  }));
  return [
    wheel('left main', -main.z),
    wheel('right main', main.z),
    {
      name: 'tailwheel', kind: 'wheel', position_m: at(tail.x, tail.y - tail.radius, 0), ...strut(weight * (1 - share), g.tailDeflection),
      travel_m: 0.2, tyreRadius_m: tail.radius, steerMax_rad: 0.3,
    },
    ...points,
  ];
}

export function warbirdData(id: string): AircraftData {
  const ac = bobAircraft(id);
  const engine = bobEngine(ac);
  const twin = !!ac.engines;
  const rated = engine.ratings.normal.cb[0][1];
  const rpm = Math.round(RPM(engine.maxSpeed));
  const fuelKg = FUEL_L[id] * 0.72;
  const hub = ac.propHub ?? { x: ac.eye.x + 2.2, y: 0 };
  return validateAircraftData({
    id,
    name: ac.name,
    type: 'fixedWing',
    era: 'ww2',
    propulsion: {
      layout: 'tractor', engineName: `${twin ? '2 × ' : ''}${engine.name}`, ratedPowerW: Math.min(rated, 1_000_000), ratedRpm: rpm,
      reductionRatio: 1 / ac.propeller.gearRatio, propDiameter_m: ac.propeller.diameter, constantSpeedProp: true,
    },
    mass: {
      emptyKg: Math.floor(ac.mass.flying - PILOT_KG - fuelKg), maxKg: ac.mass.flying, pilotKg: PILOT_KG,
      fuelCapacityL: FUEL_L[id], fuelDensityKgPerL: 0.72,
    },
    geometry: { span_m: ac.geometry.span, wingArea_m2: ac.geometry.wingArea, chord_m: ac.geometry.mac },
    gear: { layout: 'taildragger', brakes: true, legs: legs(ac) },
    inertia: { roll_kgm2: ac.mass.ixx, pitch_kgm2: ac.mass.iyy, yaw_kgm2: ac.mass.izz },
    // The engine and propeller tables below only satisfy this sim's shared parts (idle, start, sound): thrust and
    // power come from the Battle of Britain code.
    engine: {
      strokes: 4, cylinders: engine.cylinders, rpm: [600, rpm], powerFraction: [0.2, 1], idleThrottle: 0.05, idleRpm: 800,
      throttleLag_s: 0.3, inertia_kgm2: 8, frictionTorque_Nm: 60, frictionPerRpm_Nm: 0.03, stallRpm: 200,
      bsfc_kgPerkWh: 0.32, driveEfficiency: 1,
    },
    propeller: {
      pitch_m: 3, position_m: at(hub.x, hub.y, 0), J: [0, 2], CT: [0.1, 0], CP: [0.08, 0.05], inertia_kgm2: Math.min(ac.propeller.inertia, 50),
      rotation: ac.propeller.rotation > 0 ? 'clockwise' : 'anticlockwise',
    },
    sound: {
      engine: {
        harmonics: [1, 0.7, 0.55, 0.4, 0.3, 0.22, 0.16, 0.1], loudness: 1, noise: 0.3, noiseBandHz: [250, 1100], pulse: 0.2,
        brightnessHz: [800, 3200], throb: 0.45,
      },
      prop: { level: 0.4, blades: 3 },
      cockpit: 'enclosed',
      stallHorn: { frequencyHz: 400, level: 0 },
    },
    limits: {
      vne_mps: Math.min(ac.limits.diveEas, 150), gMax: Math.min(ac.limits.g.damage, 12), gMin: -ac.limits.g.damage / 2,
      // The Daimler-Benz's fuel injection keeps running upside down; the Merlin's carburettor does not.
      invertedSystems: ac.side === 'Luftwaffe',
    },
    targets: {},
    notes: ['Imported from the WW2 Battle of Britain sim (src/aircraft). Guns are for show.'],
  });
}
