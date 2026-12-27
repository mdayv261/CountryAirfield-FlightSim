import * as THREE from 'three';
import type { PoweredAircraft } from '../../../physics/PoweredAircraft';
import { WW1_IDS } from '../..';
import { AircraftModel } from '../AircraftModel';
import { createAlbatros } from './albatros';
import { bake } from './bake';
import { createCamel } from './camel';
import { buildCockpit, type Cockpit } from './cockpit/build';
import { createDr1 } from './dr1';
import { createE4 } from './e4';
import { cockpitWing, wingPlan, ww1Aircraft, type BuiltModel, type Ww1Aircraft } from './layout';
import { createN11 } from './n11';
import { box, cylinderX, lambert } from './parts';
import { createSpad } from './spad';

export const BUILDERS: Record<(typeof WW1_IDS)[number], (ac: Ww1Aircraft) => BuiltModel> = {
  sopwithCamel: createCamel,
  spadS13: createSpad,
  nieuport11: createN11,
  fokkerDr1: createDr1,
  albatrosDv: createAlbatros,
  fokkerE4: createE4,
};
const DEG = Math.PI / 180;
const PROP = { wood: 0x6b4b2a, thickness: 0.04, hubRadius: 0.13, hubLength: 0.1, disc: 0x6b5030 };

/**
 * A First World War scout, imported from the WW1 Dawn Patrol sim: the airframe with its livery
 * and, in the cockpit view, a full 3D cockpit in place of the fuselage round the pilot.
 *
 * The builders work with x forward, y up, z right. A quarter turn about the vertical takes that
 * to this sim's body axes (x right, y up, z aft): forward (+x) becomes -z, and right (+z) becomes +x.
 */
export class Ww1Model extends AircraftModel {
  readonly eye: THREE.Vector3;
  readonly chase: { back: number; up: number };
  private readonly frame = new THREE.Group();
  private readonly built: BuiltModel;
  private readonly spec: Ww1Aircraft;
  /** Parts seen only from outside, and only from the cockpit. */
  private readonly outsideOnly = new THREE.Group();
  private readonly cockpitOnly = new THREE.Group();
  /** Built the first time it is looked at: its textures take a moment to paint. */
  private cockpit?: Cockpit;

  constructor(aircraft: PoweredAircraft) {
    super(aircraft);
    const id = WW1_IDS.find((i) => i === aircraft.data.id);
    if (!id) throw new Error(`No First World War model for ${aircraft.data.id}`);
    this.object.name = id;
    this.spec = ww1Aircraft(aircraft.data);
    const { eye, length } = this.spec;
    this.eye = new THREE.Vector3(eye.z, eye.y, -eye.x);
    this.chase = { back: length * 2.2, up: length * 0.55 };

    this.built = BUILDERS[id](this.spec);
    const { group, controls, upperWing, rudderCables } = this.built;
    this.frame.rotation.y = Math.PI / 2;
    this.frame.add(group, this.outsideOnly, this.cockpitOnly);
    this.object.add(this.frame);

    // Sort the parts by the view they belong to, then merge each set.
    const parts: THREE.Object3D[] = [];
    group.traverse((o) => void parts.push(o));
    for (const o of parts) {
      if (o.userData.cockpitHide) this.outsideOnly.attach(o);
      if (o.userData.cockpitOnly) {
        o.visible = true;
        this.cockpitOnly.attach(o);
      }
    }
    const surfaces = [...controls.ailerons, ...controls.elevators, ...(controls.rudder ? [controls.rudder] : [])];
    bake(group, [...surfaces, ...(upperWing ? [upperWing] : []), ...(rudderCables?.cables ?? [])]);
    if (upperWing) bake(upperWing, surfaces);
    for (const s of surfaces) bake(s);
    bake(this.outsideOnly);
    bake(this.cockpitOnly);

    // Propeller: a flat two-blade bar and its hub, in body axes (the base class spins it about z).
    const wood = lambert(PROP.wood);
    const blades = new THREE.Group();
    blades.add(box(aircraft.data.vintage!.propChord_m, aircraft.data.propulsion.propDiameter_m!, PROP.thickness, wood));
    this.addPropeller(blades, PROP.disc);
    const hub = cylinderX(PROP.hubRadius, PROP.hubRadius, PROP.hubLength, wood, 0, 0, 0, 8);
    hub.rotation.y = Math.PI / 2;
    this.prop.add(hub);

    this.object.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = !(o.material as THREE.Material).transparent;
      o.receiveShadow = true;
    });
    this.setExternal(true);
  }

  override setExternal(outside: boolean): void {
    if (!outside && !this.cockpit) {
      this.cockpit = buildCockpit(this.spec, this.built.stations);
      bake(this.cockpit.group, this.cockpit.moving);
      for (const part of this.cockpit.moving) bake(part);
      this.cockpitOnly.add(this.cockpit.group);
    }
    this.outsideOnly.visible = outside;
    this.cockpitOnly.visible = !outside;
    const wing = this.built.upperWing;
    if (wing) {
      // Drawn narrower from the seat, so that it hides less of the view.
      const { scale, shift, scaleY, shiftY } = outside ? { scale: 1, shift: 0, scaleY: 1, shiftY: 0 } : cockpitWing(wingPlan(this.spec)[0], this.spec.cockpit);
      wing.scale.set(scale, scaleY, 1);
      wing.position.set(shift, shiftY, 0);
    }
  }

  protected override animate(): void {
    const ac = this.aircraft;
    const a = ac.data.aero!;
    const p = ac.pilot;
    const { ailerons, elevators, rudder } = this.built.controls;
    // Axes here: x forward, z right. Stick right lifts the right aileron; stick back lifts the
    // elevators; right pedal swings the rudder's trailing edge right.
    for (const s of ailerons) s.rotation.z = -(s.userData.side as number) * p.aileron * a.aileronMax_deg * DEG;
    for (const e of elevators) e.rotation.z = -p.elevator * a.elevatorMax_deg * DEG;
    if (rudder) {
      rudder.rotation.y = ac.rudderApplied * a.rudderMax_deg * DEG;
      this.built.rudderCables?.update(rudder.rotation.y);
    }
    if (this.cockpitOnly.visible) this.cockpit?.animate(p.elevator, p.aileron, ac.rudderApplied, p.throttle, ac.powerplant.running);
  }
}
