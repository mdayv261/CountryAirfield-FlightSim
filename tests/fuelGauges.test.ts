import { describe, expect, it } from 'vitest';
import { AIRCRAFT, WW2_IDS } from '../src/aircraft';
import { PhysicsWorld } from '../src/physics/PhysicsWorld';
import { WarbirdAircraft } from '../src/physics/WarbirdAircraft';
import { instrumentReadings } from '../src/bob/ui/instruments.js';
import { dt, fieldGround } from './helpers/testPilot';

describe('warbird fuel gauges', () => {
  it.each(WW2_IDS)('%s reads the fuel remaining, as the HUD does', (id) => {
    const world = new PhysicsWorld(fieldGround);
    const ac = new WarbirdAircraft(AIRCRAFT[id]);
    world.add(ac);
    ac.resetOnGround(0, 0, 0, 0);
    ac.fuelL /= 2;
    world.step(dt);
    const v = instrumentReadings(ac.cockpitSim() as never) as unknown as {
      raf: boolean; fuelGallons: number; fuelTanks: { litres: number }[] | null; fuelSelected: { litres: number } | null;
    };
    if (v.raf) expect(v.fuelGallons * 4.54609).toBeCloseTo(ac.fuelL, 3);
    else if (id === 'bf110c4') expect(v.fuelSelected!.litres).toBeCloseTo(ac.fuelL, 3);
    else expect(v.fuelTanks![0].litres).toBeCloseTo(ac.fuelL, 3);
  });
});
