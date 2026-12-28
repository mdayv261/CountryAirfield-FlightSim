import { validateAircraftData, type AircraftData } from './schema';
import airbike103 from './airbike103.json';
import decathlon8kcab from './decathlon8kcab.json';
import bensenB8M from './bensenB8M.json';
import sopwithCamel from './sopwithCamel.json';
import spadS13 from './spadS13.json';
import nieuport11 from './nieuport11.json';
import fokkerDr1 from './fokkerDr1.json';
import albatrosDv from './albatrosDv.json';
import fokkerE4 from './fokkerE4.json';
import { warbirdData } from './warbirdData';

/** The country airfield's own aircraft. */
export const MODERN_IDS = ['airbike103', 'decathlon8kcab', 'bensenB8M'] as const;
/** The First World War scouts, imported from the WW1 Dawn Patrol sim. */
export const WW1_IDS = ['sopwithCamel', 'spadS13', 'nieuport11', 'fokkerDr1', 'albatrosDv', 'fokkerE4'] as const;
/** Every aircraft the player can fly, in menu order. */
/** The Second World War fighters, imported from the Battle of Britain sim. */
export const WW2_IDS = ['hurricane', 'spitfire', 'bf109e4', 'bf110c4'] as const;
export type Ww2Id = (typeof WW2_IDS)[number];
export const AIRCRAFT_IDS = [...MODERN_IDS, ...WW1_IDS, ...WW2_IDS] as const;

export type AircraftId = (typeof AIRCRAFT_IDS)[number];

/** All aircraft, validated at load time. A bad data file throws here, before flight. */
export const AIRCRAFT: Readonly<Record<AircraftId, AircraftData>> = {
  airbike103: validateAircraftData(airbike103),
  decathlon8kcab: validateAircraftData(decathlon8kcab),
  bensenB8M: validateAircraftData(bensenB8M),
  sopwithCamel: validateAircraftData(sopwithCamel),
  spadS13: validateAircraftData(spadS13),
  nieuport11: validateAircraftData(nieuport11),
  fokkerDr1: validateAircraftData(fokkerDr1),
  albatrosDv: validateAircraftData(albatrosDv),
  fokkerE4: validateAircraftData(fokkerE4),
  hurricane: warbirdData('hurricane'),
  spitfire: warbirdData('spitfire'),
  bf109e4: warbirdData('bf109e4'),
  bf110c4: warbirdData('bf110c4'),
};

export type { AircraftData } from './schema';
