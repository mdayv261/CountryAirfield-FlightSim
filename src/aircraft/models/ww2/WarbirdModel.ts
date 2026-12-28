import * as THREE from 'three';
// A Battle of Britain fighter: that sim's painted model and, in the cockpit view, its 3D cockpit sides and frame.
import { buildAircraftModel } from '../../../bob/render/models/aircraftModel.js';
import { DESIGNS } from '../../../bob/render/models/designs.js';
import { buildCockpitFrame } from '../../../bob/render/cockpitFrame.js';
import { buildCockpitInterior } from '../../../bob/render/cockpitInterior.js';
import { BF109_AIM } from '../../../bob/ui/bf109Panel.js';
import { BF110_AIM } from '../../../bob/ui/bf110Panel.js';
import { RAF_AIM } from '../../../bob/ui/rafFrame.js';
import { Bf109Cockpit3d } from '../../../cockpit/bf109/Bf109Cockpit3d';
import { Bf110Cockpit3d } from '../../../cockpit/bf110/Bf110Cockpit3d';
import { RafCockpit3d } from '../../../cockpit/raf/RafCockpit3d';
import type { WarbirdAircraft } from '../../../physics/WarbirdAircraft';
import { AircraftModel } from '../AircraftModel';

interface BobModel {
  group: THREE.Group;
  update(plane: unknown, dt: number, view: { inside: boolean }): void;
}

export class WarbirdModel extends AircraftModel {
  readonly eye: THREE.Vector3;
  readonly chase: { back: number; up: number };
  /** The cockpit looks level, with the guns' line this far down the screen (as in the Battle of Britain sim). */
  override readonly aim: number;
  override readonly lookDown_deg = 0;
  /** True while the drawn front frame and panel cover the view ahead (set by the cockpit overlay). */
  frontView = false;
  private readonly frame = new THREE.Group();
  private readonly model: BobModel;
  private cockpit?: THREE.Group;
  /** The 3D cockpit (Spitfire, Hurricane, Bf 109), seen when looking round or down; straight ahead is the flat panel (cockpit/WarbirdCockpit.ts). */
  private detailed?: RafCockpit3d | Bf109Cockpit3d | Bf110Cockpit3d;
  readonly full3d: boolean;
  private outside = true;

  constructor(readonly warbird: WarbirdAircraft) {
    super(warbird);
    const ac = warbird.bob;
    this.full3d = ac.side === 'RAF' || ac.id === 'bf109e4';
    this.object.name = ac.id;
    this.eye = new THREE.Vector3(0, ac.eye.y, -ac.eye.x);
    this.chase = { back: ac.geometry.length * 2.2, up: ac.geometry.length * 0.55 };
    this.aim = ({ bf109e4: BF109_AIM, bf110c4: BF110_AIM } as Record<string, number>)[ac.id] ?? (RAF_AIM as Record<string, number>)[ac.id];
    this.model = buildAircraftModel(ac as never, (DESIGNS as unknown as Record<string, never>)[ac.id]) as unknown as BobModel;
    this.frame.rotation.y = Math.PI / 2; // that sim's x forward, z right
    // The only loose meshes in that model are the tailwheel and its strut.
    for (const part of this.model.group.children) if (part instanceof THREE.Mesh) part.userData.undercarriage = true;
    this.frame.add(this.model.group);
    this.object.add(this.frame);
    this.model.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = !(o.material as THREE.Material).transparent;
      o.receiveShadow = true;
    });
    this.model.update(warbird.plane, 0, { inside: false });
  }

  override setExternal(outside: boolean): void {
    this.outside = outside;
    if (!outside && this.full3d && !this.detailed) {
      const ac = this.warbird.bob;
      const mils = (ac as unknown as { sight: { ringMils: number } }).sight.ringMils;
      this.detailed = ac.side === 'RAF' ? new RafCockpit3d(ac.id, mils) : new Bf109Cockpit3d(mils);
      this.detailed.group.position.set(ac.eye.x, ac.eye.y, 0);
      this.cockpit = this.detailed.group;
      this.frame.add(this.cockpit);
    }
    if (!outside && !this.cockpit) {
      const ac = this.warbird.bob;
      this.cockpit = buildCockpitFrame(ac as never) as THREE.Group;
      const interior = buildCockpitInterior(ac as never, (DESIGNS as unknown as Record<string, never>)[ac.id]) as { group: THREE.Group; halfWidth: number };
      this.cockpit.add(interior.group);
      if (ac.id === 'bf110c4') {
        // The column, pedals and twin throttle quadrant that move with the pilot's controls.
        this.detailed = new Bf110Cockpit3d(interior.halfWidth);
        this.detailed.group.position.x = ac.eye.x;
        this.detailed.group.position.y = ac.eye.y;
        this.cockpit.add(this.detailed.group);
      }
      this.frame.add(this.cockpit);
    }
    this.show();
  }

  /** Which parts are drawn, from outside, from the seat, or behind the drawn front frame. */
  private show(): void {
    const inside = !this.outside;
    const front = inside && this.frontView;
    const body = this.model.group.getObjectByName('fuselage');
    // From the seat the fuselage's shell is not drawn (the eye is inside it); the tail is.
    for (const part of body?.children ?? []) part.visible = !inside || !(part instanceof THREE.Mesh);
    if (this.cockpit) this.cockpit.visible = inside && !front;
    // The Bf 110's wings and engines stay, seen beside its drawn frame.
    for (const name of ['wingLeft', 'wingRight']) {
      const wing = this.model.group.getObjectByName(name);
      if (wing) wing.visible = !front || this.warbird.bob.id === 'bf110c4';
    }
  }

  protected override animate(frameDt: number): void {
    this.model.update(this.warbird.plane, frameDt, { inside: !this.outside });
    this.show();
    if (this.detailed && !this.outside && this.warbird.plane.last) {
      const ac = this.warbird;
      const p = ac.pilot;
      this.detailed.update(
        {
          elevator: p.elevator, aileron: p.aileron, rudder: ac.rudderApplied, throttle: p.throttle, propLever: p.propLever,
          trim: p.trim, brake: Math.max(p.brakeLeft, p.brakeRight), gearDown: ac.gearSelected, boost: ac.boostCutOut, mixtureCutOff: ac.mixtureCutOff, flaps: ac.plane.surfaces.flaps,
        },
        ac.cockpitSim(),
        frameDt,
      );
    }
  }
}
