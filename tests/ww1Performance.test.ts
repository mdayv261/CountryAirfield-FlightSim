import { describe, expect, it } from 'vitest';
import { AIRCRAFT, WW1_IDS, type AircraftId } from '../src/aircraft';
import type { AircraftData } from '../src/aircraft/schema';
import { mpsToKt } from '../src/core/units';
import { RUNWAYS } from './helpers/referenceStrips';
import { flyCircuit } from './helpers/circuit';
import { attitude, fly, makeWorld, startInFlight, TestPilot } from './helpers/testPilot';

// The First World War scouts against the documented figures in their data files (±10 %): top
// speed at the height it was measured, and the time to climb to the height it was timed to.
// Stalling speeds, take-off and landing runs have no known measured figures, so those tests
// only check that the aircraft can be flown and that the model agrees with its own data.

const LONG = 300_000;
/** Wheel height the runs start from, so nothing touches the ground. */
const CLEAR_M = 20;
const within10 = (value: number, target: number) => {
  expect(value).toBeGreaterThan(target * 0.9);
  expect(value).toBeLessThan(target * 1.1);
};

/** The aircraft at the weight its figures were measured at (the extra carried as empty weight). */
function atTestMass(d: AircraftData): AircraftData {
  const m = d.targets.testMass_kg;
  if (!m) return d;
  const k = m / d.mass.maxKg;
  const i = d.inertia;
  return {
    ...d,
    mass: { ...d.mass, emptyKg: d.mass.emptyKg + m - d.mass.maxKg, maxKg: m },
    inertia: { ...i, roll_kgm2: i.roll_kgm2 * k, pitch_kgm2: i.pitch_kgm2 * k, yaw_kgm2: i.yaw_kgm2 * k },
  };
}
/** Approach speed over the stall, and the flare: draggy or heavily loaded types need more power to hold off. */
const LANDING: Record<(typeof WW1_IDS)[number], { approach: number; flareHeight: number; flareThrottle: number }> = {
  sopwithCamel: { approach: 1.35, flareHeight: 5, flareThrottle: 0.15 },
  spadS13: { approach: 1.35, flareHeight: 6, flareThrottle: 0.2 },
  nieuport11: { approach: 1.35, flareHeight: 6, flareThrottle: 0.2 },
  // Sits 16 degrees nose up, close to its stalling angle, so it is held off lower and with more power.
  fokkerDr1: { approach: 1.35, flareHeight: 3, flareThrottle: 0.35 },
  albatrosDv: { approach: 1.35, flareHeight: 6, flareThrottle: 0.25 },
  fokkerE4: { approach: 1.35, flareHeight: 7, flareThrottle: 0.35 },
};
const stallKt = (id: AircraftId) => mpsToKt(AIRCRAFT[id].targets.stall_mps!);
/** Attitude sitting on the wheels and tailskid, rad: the three-point landing attitude. */
function groundAttitude(id: AircraftId): number {
  const [main, , tail] = AIRCRAFT[id].gear.legs;
  return Math.atan2(tail.position_m[1] - main.position_m[1], tail.position_m[2] - main.position_m[2]);
}

/**
 * The highest the pilot holds the nose in the air, rad. Most of the scouts sit so steeply that the
 * parked attitude is close to the stall, so they are landed on the main wheels first, tail low, and
 * the tail comes down as they slow. (The Dr.I, held off lower with more power, manages the full angle.)
 */
const HOLD_OFF_MAX = (11 * Math.PI) / 180;
const landingAttitude = (id: AircraftId) =>
  id === 'fokkerDr1' ? groundAttitude(id) : Math.min(groundAttitude(id), HOLD_OFF_MAX);

it('the Fokker Dr.I also lands on its main wheels first, tail up, without a hard knock', () => {
  const D = AIRCRAFT.fokkerDr1;
  const vs = stallKt('fokkerDr1');
  const { world, ac } = makeWorld(D);
  const r = flyCircuit(world, ac, { x: RUNWAYS.grass.cx, dir: 1 }, {
    climbKt: vs * 1.5, circuitKt: vs * 1.6, approachKt: vs * 1.35,
    threePointPitch: groundAttitude('fokkerDr1') - (5 * Math.PI) / 180, // five degrees short of sitting on the skid
    flareHeight: 6, flareThrottle: 0.2, downwindOffset: 900, baseDistance: 2000,
    stickBackKt: vs * 0.9, // tail down early: held up until slow, there is no skid to steer with and it ground-loops
  });
  console.info(`Dr.I wheels first: ${r.touchdownKt.toFixed(0)} kt, ${r.touchdownSink.toFixed(2)} m/s, load ${r.touchdownLoad.toFixed(1)}, roll ${r.landingRoll.toFixed(0)} m`);
  expect(r.stopped).toBe(true);
  expect(r.wingOrNoseStrike).toBe(false);
  expect(r.touchdownSink).toBeLessThan(1.8);
  expect(r.touchdownLoad).toBeLessThan(3);
}, LONG);

describe.each(WW1_IDS)('%s performance', (id) => {
  const D = AIRCRAFT[id];
  const T = D.targets;

  it('reaches its documented top speed, with the engine near its rated speed', () => {
    const { world, ac } = makeWorld(atTestMass(D));
    const h = T.maxSpeedAltitude_m! + CLEAR_M;
    startInFlight(ac, h, mpsToKt(T.maxSpeed_mps!) * 0.9);
    const pilot = new TestPilot(ac);
    ac.pilot.throttle = 1;
    fly(world, 120, () => {
      pilot.holdAltitude(h);
      pilot.bankTo(0);
    });
    console.info(`${id}: ${mpsToKt(ac.state.tas).toFixed(0)} kt (documented ${mpsToKt(T.maxSpeed_mps!).toFixed(0)})`);
    within10(ac.state.tas, T.maxSpeed_mps!);
    expect(Math.abs(ac.body.position.y - h)).toBeLessThan(5);
    within10(ac.powerplant.out.engineRpm, D.propulsion.ratedRpm);
  }, LONG);

  it('climbs to height in the documented time', () => {
    let best = Infinity;
    for (const f of [1.2, 1.35, 1.5, 1.65]) {
      const kt = stallKt(id) * f;
      const { world, ac } = makeWorld(atTestMass(D));
      startInFlight(ac, CLEAR_M, kt);
      const pilot = new TestPilot(ac);
      ac.pilot.throttle = 1;
      best = Math.min(best, fly(world, 2 * T.climbToTime_s!, () => {
        pilot.holdSpeedWithPitch(kt);
        pilot.bankTo(0);
        return ac.body.position.y > T.climbToHeight_m! + CLEAR_M;
      }));
    }
    console.info(`${id}: ${T.climbToHeight_m} m in ${best.toFixed(0)} s (documented ${T.climbToTime_s})`);
    within10(best, T.climbToTime_s!);
  }, LONG);

  it('stalls at the speed its lift table gives', () => {
    const { world, ac } = makeWorld(D);
    startInFlight(ac, 600, stallKt(id) * 1.6);
    const pilot = new TestPilot(ac);
    ac.pilot.throttle = 0;
    const a = D.aero!;
    const alphaStall = (a.alpha_deg[a.CL.indexOf(Math.max(...a.CL))] * Math.PI) / 180;
    let vs = 0;
    fly(world, 90, (t) => {
      pilot.holdSpeedWithPitch(Math.max(stallKt(id) * 1.6 - t, 20));
      pilot.bankTo(0);
      if (ac.state.alpha > alphaStall) {
        vs = ac.state.ias;
        return true;
      }
    });
    within10(vs, T.stall_mps!);
  });

  it('flies nearly straight and level hands off at cruise', () => {
    const { world, ac } = makeWorld(D);
    startInFlight(ac, 500, mpsToKt(T.maxSpeed_mps!) * 0.8);
    const pilot = new TestPilot(ac);
    fly(world, 60, () => {
      pilot.holdAltitude(500);
      pilot.bankTo(0);
      pilot.holdPower(0.6);
    });
    const h0 = ac.body.position.y;
    fly(world, 15, () => {});
    expect(Math.abs(attitude(ac).bank)).toBeLessThan(0.2);
    expect(Math.abs(ac.body.position.y - h0)).toBeLessThan(30);
  });

  it('sits still at idle on grass, then taxis and steers with power', () => {
    const { world, ac } = makeWorld(D);
    ac.placeOnGround(RUNWAYS.grass.cx, 0, 0, 0, 0.02);
    ac.powerplant.start();
    fly(world, 20, () => {});
    expect(ac.powerplant.out.engineRpm).toBeGreaterThan(D.engine!.stallRpm);
    expect(ac.body.velocity.length()).toBeLessThan(0.05);
    // Power on until it moves at a walk or better, then full right rudder.
    let turned = 0;
    let last = attitude(ac).heading;
    fly(world, 40, (t) => {
      const v = Math.hypot(ac.body.velocity.x, ac.body.velocity.z);
      ac.pilot.throttle = v < 4 ? 0.6 : 0;
      ac.pilot.elevator = 1;
      ac.pilot.rudder = t > 5 ? 1 : 0;
      const now = attitude(ac).heading;
      turned += Math.atan2(Math.sin(now - last), Math.cos(now - last));
      last = now;
    });
    expect(turned).toBeGreaterThan(Math.PI / 2);
    expect(ac.gear.states.some((s, i) => s.inContact && ac.gear.legs[i].kind === 'skid')).toBe(false);
  });

  it('flies a circuit and lands on grass without a strike', () => {
    const { world, ac } = makeWorld(D);
    const vs = stallKt(id);
    const r = flyCircuit(world, ac, { x: RUNWAYS.grass.cx, dir: 1 }, {
      climbKt: vs * 1.5,
      circuitKt: vs * 1.6,
      approachKt: vs * LANDING[id].approach,
      threePointPitch: landingAttitude(id),
      flareHeight: LANDING[id].flareHeight,
      flareThrottle: LANDING[id].flareThrottle,
      downwindOffset: 900,
      baseDistance: 2000,
      stickBackKt: vs * 0.7,
    });
    console.info(`${id}: touchdown ${r.touchdownKt.toFixed(0)} kt, ${r.touchdownSink.toFixed(2)} m/s, load ${r.touchdownLoad.toFixed(1)}, roll ${r.landingRoll.toFixed(0)} m, off ${r.maxRolloutOffset.toFixed(1)} m`, r.stopped ? '' : r.log.slice(-6));
    expect(r.stopped).toBe(true);
    expect(r.wingOrNoseStrike, r.log.join('\n')).toBe(false);
    expect(r.touchdownSink).toBeLessThan(1.8);
    expect(r.touchdownLoad).toBeLessThan(3);
  }, LONG);
});

describe('First World War details', () => {
  it('a rotary engine turning clockwise pitches the nose down in a right yaw, an inline engine hardly does', () => {
    // Gyroscope: H points forward (clockwise seen from behind), so yawing right makes the
    // engine push the nose down, more or less in proportion to its spinning inertia.
    const pitchFrom = (id: AircraftId) => {
      const { world, ac } = makeWorld(AIRCRAFT[id]);
      startInFlight(ac, 500, mpsToKt(AIRCRAFT[id].targets.maxSpeed_mps!) * 0.8);
      ac.pilot.throttle = 1;
      fly(world, 0.5, () => {});
      const q0 = ac.body.angularVelocity.x;
      fly(world, 0.25, () => void (ac.body.angularVelocity.y = -0.5));
      return ac.body.angularVelocity.x - q0;
    };
    expect(pitchFrom('sopwithCamel')).toBeLessThan(-0.05);
    expect(pitchFrom('sopwithCamel')).toBeLessThan(3 * pitchFrom('spadS13'));
  });

  it('wing warping weakens at speed: the Fokker E.IV rolls no faster in a dive than at its warp speed', () => {
    const rollRate = (id: AircraftId, kt: number) => {
      const { world, ac } = makeWorld(AIRCRAFT[id]);
      startInFlight(ac, 1500, kt, 0);
      ac.pilot.aileron = 1;
      fly(world, 0.8, () => {});
      return -ac.body.angularVelocity.z;
    };
    const warpKt = mpsToKt(AIRCRAFT.fokkerE4.aero!.rollForceSpeed_mps!);
    expect(rollRate('fokkerE4', warpKt * 1.35)).toBeLessThan(rollRate('fokkerE4', warpKt) * 1.02);
    expect(rollRate('sopwithCamel', warpKt * 1.35)).toBeGreaterThan(rollRate('sopwithCamel', warpKt) * 1.1);
  });
});
