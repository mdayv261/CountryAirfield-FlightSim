// The Battle of Britain fighters' cockpit drawn over the picture: that sim's 2D instrument panels, front frames and
// gunsights (the guns are for show). Shown while looking ahead from the seat.
import type * as THREE from 'three';
import { InstrumentPanel } from '../bob/ui/instruments.js';
import { ReflectorSight, boresight } from '../bob/ui/reflectorSight.js';
import type { WarbirdAircraft } from '../physics/WarbirdAircraft';

interface Overlay { canvas: HTMLCanvasElement }
interface Sim {
  ac: WarbirdAircraft['bob'];
  plane: WarbirdAircraft['plane'];
  input: { gear: boolean; flaps: number; radiator: number; engineAssist: boolean };
  armament: never[];
}

export class WarbirdCockpit {
  private readonly panel: Overlay & { update(sim: Sim): void };
  private readonly sight: Overlay & { update(show: boolean, aim: unknown, ac: unknown): void };
  private shown = false;

  /** The canvases go just above `picture` (the 3D view), so the read-outs and menus stay on top. */
  constructor(picture: HTMLElement) {
    this.panel = new InstrumentPanel() as unknown as WarbirdCockpit['panel'];
    this.sight = new ReflectorSight() as unknown as WarbirdCockpit['sight'];
    picture.after(this.sight.canvas, this.panel.canvas);
    this.hide();
  }

  hide(): void {
    this.shown = false;
    this.panel.canvas.style.display = 'none';
    this.sight.canvas.style.display = 'none';
  }

  get visible(): boolean {
    return this.shown;
  }

  update(aircraft: WarbirdAircraft, camera: THREE.PerspectiveCamera, pose: THREE.Object3D): void {
    const plane = aircraft.plane;
    if (!plane.last) return this.hide();
    this.shown = true;
    const sim: Sim = aircraft.cockpitSim();
    this.sight.canvas.style.display = 'block';
    this.panel.update(sim);
    // The model's quarter-turned frame carries the Battle of Britain axes.
    const frame = pose.children[0];
    frame.updateWorldMatrix(true, false);
    const q = plane.body.quaternion.clone().setFromRotationMatrix(frame.matrixWorld);
    const ringMils = (aircraft.bob as unknown as { sight: { ringMils: number } }).sight.ringMils;
    this.sight.update(true, boresight(camera, q, window.innerWidth, window.innerHeight, ringMils), aircraft.bob);
  }
}
