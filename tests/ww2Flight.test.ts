import * as THREE from 'three';
import { instrumentReadings } from '../src/bob/ui/instruments.js';
import { EngineSmoke } from '../src/world/engineSmoke';
import { BOOST_LIMIT_S } from '../src/physics/WarbirdAircraft';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT, WW2_IDS } from '../src/aircraft';
import { PhysicsWorld } from '../src/physics/PhysicsWorld';
import { WarbirdAircraft } from '../src/physics/WarbirdAircraft';
import { attitude, dt, fieldGround, Pid, startInFlight } from './helpers/testPilot';

const make = (id: (typeof WW2_IDS)[number]) => {
  const world = new PhysicsWorld(fieldGround);
  const ac = new WarbirdAircraft(AIRCRAFT[id]);
  world.add(ac);
  ac.resetOnGround(0, 0, 0, 0);
  return { world, ac };
};
const run = (world: PhysicsWorld, s: number, each?: () => void) => {
  for (let t = 0; t < s; t += dt) {
    each?.();
    world.step(dt);
  }
};

/** Take off, climb to about 300 m, then hold height at full power: the speed it settles at. */
function flight(id: (typeof WW2_IDS)[number]) {
  const { world, ac } = make(id);
  ac.pilot.brakeLeft = ac.pilot.brakeRight = 1;
  run(world, 8);
  const parked = { pitch: (attitude(ac).pitch * 180) / Math.PI, speed: ac.body.velocity.length(), y: ac.body.position.y };
  const elev = new Pid(3, 0.6);
  const roll = new Pid(1.5, 0.1);
  let liftoff: number | null = null;
  let worstPitch = 0;
  let climbed = false;
  run(world, 160, () => {
    const a = attitude(ac);
    const b = ac.body;
    const airborne = ac.gear.states.every((g) => !g.inContact);
    if (airborne && liftoff === null) liftoff = -b.position.z;
    ac.autoRudderEnabled = true;
    ac.pilot.throttle = 1;
    let want = 0.11;
    if (airborne || ac.state.ias > 45) {
      if (ac.state.heightAgl > 20 && ac.gearSelected) ac.toggleGear();
      if (ac.state.heightAgl > 300) climbed = true;
      want = climbed ? Math.max(-0.1, Math.min(0.15, (300 - b.position.y) * 0.002 - b.velocity.y * 0.02)) : 0.16;
    }
    ac.pilot.elevator = elev.update(want - a.pitch, -b.angularVelocity.x * 1.2);
    // Stick back on the take-off run until the rudder and elevator have air over them.
    if (!airborne && ac.state.ias < 30) ac.pilot.elevator = 0.4;
    if (!airborne && ac.state.ias < 30) elev.reset();
    ac.pilot.brakeLeft = ac.pilot.brakeRight = 0;
    ac.pilot.aileron = roll.update(-a.bank, b.angularVelocity.z * 0.5);
    ac.pilot.rudder = airborne ? 0 : Math.max(-1, Math.min(1, -a.heading * 6 + b.angularVelocity.y * 2));
    worstPitch = Math.min(worstPitch, a.pitch);
  });
  return { parked, liftoff, mph: ac.state.ias * 2.23694, height: ac.body.position.y, gear: ac.plane.surfaces.gear, rpm: ac.powerplant.rpm };
}

describe('Second World War fighters', () => {
  for (const id of WW2_IDS) {
    it(`${id} stands on its wheels, takes off and flies`, () => {
      const r = flight(id);
      expect(r.parked.speed).toBeLessThan(0.3);
      expect(r.parked.pitch).toBeGreaterThan(6);
      expect(r.liftoff).not.toBeNull();
      expect(r.liftoff!).toBeLessThan(900);
      expect(r.gear).toBeLessThan(0.01);
      expect(r.height).toBeGreaterThan(200);
      expect(r.mph).toBeGreaterThan(230);
      expect(r.mph).toBeLessThan(330);
    });
  }
});

describe('Second World War undercarriage and flaps', () => {
  it('will not retract on the ground; flaps step through their stops', () => {
    const { world, ac } = make('spitfire');
    run(world, 2);
    ac.toggleGear();
    expect(ac.gearSelected).toBe(true);
    ac.stepFlaps(1);
    run(world, 5);
    expect(ac.plane.surfaces.flaps).toBeGreaterThan(0.99 / ac.bob.controls.flapStops);
  });

  it('wheels up, the aircraft comes to rest on its belly, lower than on its wheels', () => {
    const { world, ac } = make('hurricane');
    run(world, 3);
    const standing = ac.body.position.y;
    ac.gearSelected = false;
    run(world, 30);
    expect(ac.plane.surfaces.gear).toBeLessThan(0.01);
    expect(ac.body.position.y).toBeLessThan(standing - 0.4);
    expect(ac.body.velocity.length()).toBeLessThan(0.5);
  });
});

/** The Battle of Britain sim's own all-out level speeds near sea level, true mph (its docs/FLIGHT_VALIDATION.md). */
const SEA_LEVEL_MPH = { hurricane: 250, spitfire: 281, bf109e4: 286, bf110c4: 273 };

describe('Second World War level speeds', () => {
  for (const id of WW2_IDS) {
    it(`${id} is as fast here as in the Battle of Britain sim`, () => {
      const { world, ac } = make(id);
      startInFlight(ac, 150, 220);
      ac.gearSelected = false;
      ac.plane.surfaces.gear = 0;
      const elev = new Pid(3, 0.6);
      const roll = new Pid(1.5, 0.1);
      run(world, 240, () => {
        const a = attitude(ac);
        const b = ac.body;
        ac.autoRudderEnabled = true;
        ac.pilot.throttle = 1;
        const want = Math.max(-0.12, Math.min(0.12, (150 - b.position.y) * 0.002 - b.velocity.y * 0.02));
        ac.pilot.elevator = elev.update(want - a.pitch, -b.angularVelocity.x * 1.2);
        ac.pilot.aileron = roll.update(-a.bank, b.angularVelocity.z * 0.5);
      });
      expect(Math.abs((ac.state.tas * 2.23694) / SEA_LEVEL_MPH[id] - 1)).toBeLessThan(0.04);
    });
  }
});

describe('Merlin boost cut-out', () => {
  const thrust = (id: 'spitfire' | 'bf109e4', pulled: boolean) => {
    const { world, ac } = make(id);
    startInFlight(ac, 1000, 200);
    ac.pilot.throttle = 1;
    if (pulled) ac.toggleBoost();
    run(world, 2);
    return { map: ac.powerplant.out.manifoldPressure, thrust: ac.powerplant.out.thrust };
  };
  it('gives the Spitfire +12 lb instead of +6¼, and does nothing on the Messerschmitt', () => {
    expect(thrust('spitfire', true).map).toBeGreaterThan(thrust('spitfire', false).map * 1.15);
    expect(thrust('bf109e4', true).map).toBeCloseTo(thrust('bf109e4', false).map, -2);
  });
});

describe('Merlin mixture cut-off', () => {
  it('stops the engine, keeps it stopped, and lets it start again when rich', () => {
    const { world, ac } = make('spitfire');
    startInFlight(ac, 1000, 200);
    ac.toggleMixture();
    run(world, 1);
    expect(ac.powerplant.running).toBe(false);
    ac.powerplant.start();
    run(world, 1);
    expect(ac.powerplant.running).toBe(false);
    ac.toggleMixture();
    ac.powerplant.start();
    run(world, 1);
    expect(ac.powerplant.running).toBe(true);
  });
});

describe('Merlin boost limit', () => {
  const boosted = () => {
    const t = make('spitfire');
    startInFlight(t.ac, 1000, 200);
    t.ac.pilot.throttle = 1;
    t.ac.toggleBoost();
    return t;
  };
  it('counts only time above +6¼', () => {
    const { world, ac } = make('spitfire');
    startInFlight(ac, 1000, 200);
    ac.pilot.throttle = 0.3;
    ac.toggleBoost();
    run(world, 3);
    expect(ac.boostTime_s).toBe(0);
  });
  it('wrecks the engine after five minutes, until the flight is restarted', () => {
    const { world, ac } = boosted();
    run(world, 2);
    expect(ac.boostTime_s).toBeGreaterThan(1.5);
    expect(ac.engineFailed).toBe(false);
    ac.boostTime_s = BOOST_LIMIT_S - 0.5;
    run(world, 2);
    expect(ac.engineFailed).toBe(true);
    ac.powerplant.start();
    run(world, 2);
    expect(ac.powerplant.running).toBe(false);
    const gauges = instrumentReadings(ac.cockpitSim() as never);
    expect(gauges.oil).toBe(100);
    expect(gauges.oilPressure).toBe(0);
    ac.resetOnGround(0, 0, 0, 0);
    expect(ac.engineFailed).toBe(false);
    expect(ac.boostTime_s).toBe(0);
    expect(ac.plane.engines[0].heat.seized).toBe(false);
    expect(instrumentReadings({ ...ac.cockpitSim(), plane: { ...ac.plane, last: ac.plane.last, omega: 100, beta: 0.4 } } as never).oil).toBeLessThan(60);
  });
});

describe('engine smoke', () => {
  it('pours out while the engine is failed, then clears', () => {
    const smoke = new EngineSmoke();
    const still = new THREE.Vector3();
    for (let i = 0; i < 60; i++) smoke.update(1 / 60, new THREE.Vector3(), still, still);
    expect(smoke.count).toBeGreaterThan(30);
    for (let i = 0; i < 300; i++) smoke.update(1 / 60, null, still, still);
    expect(smoke.count).toBe(0);
  });
});
