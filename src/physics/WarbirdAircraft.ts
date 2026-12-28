import * as THREE from 'three';
// The Battle of Britain sim's flight model, flying on this sim's rigid body, ground and wind.
import { aeroCoefficients } from '../bob/physics/aero.js';
import { createSurfaces, updateSurfaces, updateSlats } from '../bob/physics/controls.js';
import { createEngines, powerplantLoads, stepEngines } from '../bob/physics/powerplant.js';
import { atmosphere } from '../bob/physics/atmosphere.js';
import { bobAircraft, bobEngine, type BobAircraft } from '../bob/bridge';
import type { AircraftData, GearLeg } from '../aircraft/schema';
import { GRAVITY } from '../core/constants';
import { ISA_P0, ISA_T0, R_AIR } from './atmosphere';
import { GearSet } from './gear';
import type { PhysicsEnvironment } from './PhysicsWorld';
import { PoweredAircraft, type AeroSummary } from './PoweredAircraft';

const RHO0 = ISA_P0 / (R_AIR * ISA_T0);
/** Below this airspeed the flow angles are worked out as at this speed (the Battle of Britain figure), m/s. */
const LOW_SPEED = 15;
/** How long +12 lb may be used in one flight before the engine fails, seconds. */
export const BOOST_LIMIT_S = 300;
/** The top of the oil temperature gauge, °C: where its needle goes when the engine fails. */
const OIL_TEMP_PEGGED = 100;
const IDLE_RAD_S = (800 * 2 * Math.PI) / 60;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Surfaces { elevator: number; aileron: number; rudder: number; trim: number; flaps: number; gear: number; radiator: number; slatLeft: number; slatRight: number }

/** The state the Battle of Britain code reads and writes: its cockpits and models draw from this too. */
export interface BobPlane {
  ac: BobAircraft;
  engine: ReturnType<typeof bobEngine>;
  engines: Array<{ omega: number; beta: number; slipQ: number; heat: { coolant: number; oil: number; seized: boolean }; cutout: { factor: number } }>;
  body: { position: THREE.Vector3; quaternion: THREE.Quaternion; velocity: THREE.Vector3; angularVelocity: THREE.Vector3 };
  surfaces: Surfaces;
  last: Record<string, unknown> | null;
  readonly omega: number;
  readonly beta: number;
}

/** Turns this sim's body axes into the Battle of Britain's (and back with the inverse). */
const TO_BOB = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);

export class WarbirdAircraft extends PoweredAircraft {
  readonly plane: BobPlane;
  /** The undercarriage lever (true = down) and the flap lever (0..1). */
  gearSelected = true;
  flapSelected = 0;
  /** The Merlin's boost cut-out: +12 lb emergency boost instead of +6¼ (RAF only). */
  boostCutOut = false;
  /** The mixture lever pulled back to idle cut-off (Spitfire, Hurricane, Bf 109): the engine stops and will not start. */
  mixtureCutOff = false;
  /** Time spent above the normal boost since the flight began, seconds. */
  boostTime_s = 0;
  /** Run past the boost limit: seized until the flight is restarted. */
  engineFailed = false;
  readonly bob: BobAircraft;
  private readonly legsDown: number[];
  private readonly legs: GearLeg[];
  private readonly air_ = new THREE.Vector3();
  private readonly vBody = new THREE.Vector3();
  private readonly windV = new THREE.Vector3();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();

  constructor(data: AircraftData, fuelFraction = 1) {
    // Each aircraft gets its own copy of the legs: they move as the undercarriage retracts.
    super({ ...data, gear: { ...data.gear, legs: data.gear.legs.map((l) => ({ ...l, position_m: [...l.position_m] as [number, number, number] })) } }, fuelFraction);
    this.bob = bobAircraft(data.id);
    this.legs = this.data.gear.legs;
    this.legsDown = this.legs.map((l) => l.position_m[1]);
    const surfaces = createSurfaces() as Surfaces;
    surfaces.gear = 1;
    const engines = createEngines(this.bob as never) as BobPlane['engines'];
    this.plane = {
      ac: this.bob,
      engine: bobEngine(this.bob),
      engines,
      body: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), velocity: new THREE.Vector3(), angularVelocity: new THREE.Vector3() },
      surfaces,
      last: null,
      get omega() { return engines[0].omega; },
      get beta() { return engines[0].beta; },
    };
  }

  toggleBoost(): void {
    if (this.bob.side === 'RAF') this.boostCutOut = !this.boostCutOut;
  }

  toggleMixture(): void {
    if (this.bob.side === 'RAF' || this.bob.id === 'bf109e4') this.mixtureCutOff = !this.mixtureCutOff;
  }

  private failEngine(): void {
    this.engineFailed = true;
    this.powerplant.stop();
    for (const e of this.plane.engines) Object.assign(e.heat, { seized: true, oil: OIL_TEMP_PEGGED });
  }

  /** What the Battle of Britain instruments read. */
  cockpitSim() {
    return {
      ac: this.bob,
      // A failed engine has no oil pressure.
      plane: this.engineFailed ? (Object.create(this.plane, { engine: { value: { ...this.plane.engine, oilPressure: { normal: 0 } } } }) as BobPlane) : this.plane,
      input: { gear: this.gearSelected, flaps: this.flapSelected, radiator: 0.5, engineAssist: true },
      armament: [] as never[],
      fuelL: this.fuelL, // for the panel's fuel gauge
    };
  }

  /** Flaps one stop down (+1) or up (-1). */
  stepFlaps(dir: number): void {
    const stops = this.bob.controls.flapStops;
    this.flapSelected = clamp(Math.round(this.flapSelected * stops) + dir, 0, stops) / stops;
  }

  /** Undercarriage lever; it will not come up with the weight on the wheels. */
  toggleGear(): void {
    if (this.gearSelected && this.gear.states.some((s) => s.inContact)) return;
    this.gearSelected = !this.gearSelected;
  }

  protected applyAirframeAero(): AeroSummary {
    return { airspeed: 0, alpha: 0, beta: 0 }; // not used: applyForces is replaced below
  }

  protected swirlReference(): { area: number; length: number } {
    return { area: this.bob.geometry.wingArea, length: this.bob.geometry.span };
  }

  /** Move the wheels with the undercarriage: fully up they sit inside the airframe, so the belly takes the ground. */
  private retract(): void {
    const up = 1 - this.plane.surfaces.gear;
    const belly = this.bob.contacts.belly.y;
    let moved = false;
    for (let i = 0; i < 2; i++) {
      const y = this.legsDown[i] + (belly + 0.25 - this.legsDown[i]) * up;
      if (Math.abs(y - this.legs[i].position_m[1]) > 1e-4) {
        this.legs[i].position_m[1] = y;
        moved = true;
      }
    }
    if (moved) {
      // The gear set takes its leg positions when built.
      const set = new GearSet(this.legs);
      (this as { gear: GearSet }).gear = set;
    }
  }

  /** Stand it at its resting angle: dropped level, the long tail would slam down on to the runway. */
  private sitOnTail(groundY: number): void {
    const [main, , tail] = this.legs.map((l) => l.position_m);
    const angle = Math.atan2(tail[1] - main[1], tail[2] - main[2]);
    const q = this.body.orientation.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle));
    const lowest = main[1] * Math.cos(angle) - main[2] * Math.sin(angle);
    const { x, z } = this.body.position;
    this.body.reset(new THREE.Vector3(x, groundY - lowest, z), q);
  }

  override applyForces(env: PhysicsEnvironment, dt: number): void {
    const b = this.body;
    const p = this.pilot;
    const plane = this.plane;
    const ac = this.bob;
    const s = plane.surfaces;

    let aid = 0;
    if (this.autoRudderEnabled) {
      aid = this.autoRudder.update(dt, { beta: this.state.beta, yawRate: -b.angularVelocity.y, ias: this.state.ias, onGround: this.gear.states.some((g) => g.inContact) });
    } else this.autoRudder.reset();
    this.rudderApplied = clamp(p.rudder + aid, -1, 1);
    Object.assign(this.controls, { pedals: this.rudderApplied, brakeLeft: p.brakeLeft, brakeRight: p.brakeRight });
    this.retract();
    this.gear.apply(b, env.ground, this.controls, dt);

    const air = env.air(b.position.y);
    env.windAt(b.position, this.windV);
    this.air_.subVectors(b.velocity, this.windV);
    b.toBody(this.air_, this.vBody);
    // Battle of Britain axes: x forward, y up, z right.
    const vb = new THREE.Vector3(-this.vBody.z, this.vBody.y, this.vBody.x);
    const airspeed = vb.length();
    const alpha = Math.atan2(-vb.y, Math.max(vb.x, LOW_SPEED));
    const beta = Math.asin(clamp(vb.z / Math.max(airspeed, LOW_SPEED), -1, 1));
    const w = b.angularVelocity;
    const rates = { p: -w.z, q: w.x, r: -w.y };
    const flow = { vb, airspeed, alpha, beta, ...rates };
    const qBar = 0.5 * air.density * airspeed * airspeed;
    const altitude = env.ground.heightAt(b.position.x, b.position.z); // for height above ground below
    const height = b.position.y - altitude;
    const altitudeAsl = b.position.y;

    const slipTail = plane.engines.reduce((a, e) => a + e.slipQ, 0) / plane.engines.length;
    updateSurfaces(ac as never, s as never, {
      pitch: p.elevator, roll: p.aileron, yaw: this.rudderApplied, trim: p.trim,
      flaps: this.flapSelected, gear: this.gearSelected ? 1 : 0, radiator: 0.5,
    } as never, { q: qBar, tailQ: qBar + slipTail * 0.5 }, dt);

    if ((this.mixtureCutOff || this.engineFailed) && this.powerplant.running) this.powerplant.stop();
    const running = this.powerplant.running && this.fuelL > 0;
    if (running) for (const e of plane.engines) if (e.omega < IDLE_RAD_S * 0.6) e.omega = IDLE_RAD_S;
    const input = { throttle: p.throttle, rpm: p.propLever, engineAssist: true, emergency: this.boostCutOut, engines: plane.engines.map(() => ({ failed: !running })) };
    const std = atmosphere(altitudeAsl);
    const power = powerplantLoads(plane as never, input as never, flow as never, std as never, altitudeAsl) as unknown as {
      engines: Array<{ power: number; thrust: number; map: number; omegaProp: number }>;
      thrust: number; moment: THREE.Vector3; momentum: THREE.Vector3; power: number; slipLeft: number; slipRight: number; slipTail: number;
    };

    const x = (16 * Math.max(height, 0.1)) / ac.geometry.span;
    const co = aeroCoefficients(ac as never, {
      ...flow, qBar, slipQ: power.slipTail, slipQLeft: power.slipLeft, slipQRight: power.slipRight, groundEffect: (x * x) / (1 + x * x),
    } as never, s as never) as { cl: number; cd: number; cy: number; croll: number; cyaw: number; cpitch: number };

    const S = ac.geometry.wingArea;
    const Z = new THREE.Vector3(0, 0, 1);
    const vHat = airspeed > 1e-3 ? vb.clone().normalize() : new THREE.Vector3(1, 0, 0);
    const lift = new THREE.Vector3().crossVectors(Z, vHat).normalize();
    const f = new THREE.Vector3()
      .addScaledVector(lift, co.cl * qBar * S)
      .addScaledVector(vHat, -co.cd * qBar * S)
      .addScaledVector(Z, co.cy * qBar * S);
    f.x += power.thrust;
    const moment = new THREE.Vector3(co.croll * qBar * S * ac.geometry.span, -co.cyaw * qBar * S * ac.geometry.span, co.cpitch * qBar * S * ac.geometry.mac)
      .add(power.moment);
    // Back to this sim's axes, then the gyroscopic torque of the airscrews, −ω × H.
    b.addForce(b.toWorld(this.v1.set(f.z, f.y, -f.x), this.v2));
    b.addTorque(this.v1.set(moment.z, moment.y, -moment.x));
    b.addTorque(this.v1.set(power.momentum.z, power.momentum.y, -power.momentum.x).cross(w));

    const loadFactor = b.toBody(this.v1.copy(b.netForce).add(this.v2.set(0, GRAVITY * b.mass, 0)), new THREE.Vector3()).divideScalar(b.mass * GRAVITY);
    updateSlats(ac as never, s as never, (co as never as { slatAlphaLeft: number }).slatAlphaLeft, (co as never as { slatAlphaRight: number }).slatAlphaRight, dt);
    stepEngines(plane as never, input as never, power as never, loadFactor.y, dt);
    // Only time actually spent above +6¼ counts: the cut-out pulled with the throttle back does no harm.
    const normal = (plane.engine as unknown as { ratings: { normal: { map: number } } }).ratings.normal.map;
    if (this.boostCutOut && running && power.engines[0].map > normal * 1.01) {
      this.boostTime_s += dt;
      if (this.boostTime_s > BOOST_LIMIT_S) this.failEngine();
    }
    this.burnFuel((0.32 * Math.max(power.power, 0) * dt) / 3.6e6);

    const st = this.state;
    st.loadFactor = loadFactor.y;
    st.lateralG = loadFactor.x;
    st.tas = airspeed;
    st.ias = airspeed * Math.sqrt(air.density / RHO0);
    st.alpha = alpha;
    st.beta = beta;
    st.heightAgl = height;
    st.verticalSpeed = b.velocity.y;
    this.updateGMonitor(dt);
    this.report(power, air.pressure);
    this.sync(st.ias, altitudeAsl, power, loadFactor.x);
  }

  /** What the shared parts (read-outs, sound, crash rules) expect of an engine. */
  private report(power: { engines: Array<{ power: number; thrust: number; map: number }>; thrust: number; power: number; slipTail: number }, pressure: number): void {
    const pp = this.powerplant;
    const e = this.plane.engines[0];
    pp.omega = e.omega < 6 ? 0 : e.omega;
    pp.throttleOpening += (this.pilot.throttle - pp.throttleOpening) * 0.03;
    const o = pp.out;
    o.thrust = power.thrust;
    o.enginePower = o.propPower = power.power;
    o.engineRpm = pp.rpm;
    o.propRpm = pp.rpm / pp.ratio;
    o.manifoldPressure = pp.running ? power.engines[0].map : pressure;
    o.slipstreamPressure = power.slipTail;
    o.oilPressure = pp.running ? 1 : 0;
    o.vibrationHz = pp.running ? (pp.rpm / 60) * 6 : 0;
    o.vibration = pp.running ? 0.15 + 0.25 * pp.throttleOpening : 0;
  }

  /** Bring the Battle of Britain view of the aircraft up to date, for its cockpit and model. */
  private sync(ias: number, altitude: number, power: { engines: Array<{ map: number; thrust: number; power: number }> }, sideG: number): void {
    const b = this.body;
    const v = this.plane.body;
    v.position.copy(b.position);
    v.quaternion.copy(b.orientation).multiply(TO_BOB);
    v.velocity.copy(b.velocity);
    v.angularVelocity.set(-b.angularVelocity.z, b.angularVelocity.y, b.angularVelocity.x);
    this.plane.last = {
      altitude, eas: ias, sideG, map: power.engines[0].map,
      engines: this.plane.engines.map((e, i) => ({ rpm: e.omega, beta: e.beta, map: power.engines[i].map, thrust: power.engines[i].thrust, power: power.engines[i].power })),
    };
  }

  override resetOnGround(x: number, z: number, headingDeg: number, groundY: number): void {
    this.gearSelected = true;
    this.flapSelected = 0;
    this.boostCutOut = false;
    this.mixtureCutOff = false;
    this.boostTime_s = 0;
    this.engineFailed = false;
    for (const e of this.plane.engines) Object.assign(e.heat, createEngines(this.bob as never)[0].heat);
    Object.assign(this.plane.surfaces, createSurfaces(), { gear: 1 });
    this.retract();
    super.resetOnGround(x, z, headingDeg, groundY);
    this.sitOnTail(groundY);
    for (const e of this.plane.engines) {
      e.omega = this.powerplant.running ? IDLE_RAD_S : 0;
      e.slipQ = 0;
    }
    this.plane.last = null;
    this.sync(0, this.body.position.y, { engines: this.plane.engines.map(() => ({ map: 39000, thrust: 0, power: 0 })) }, 0);
  }
}
