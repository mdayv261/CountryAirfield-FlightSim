import * as THREE from 'three';
import type { FreeGaugeData, PanelData } from '../aircraft/schema';
import { drawDecathlonArt, LEVER_KNOBS, PHOTO } from './decathlonArt';
import { drawGauge } from './gauges';
import type { InstrumentReadings } from './instruments';

/** Canvas resolution of the panel face, pixels per metre (a 3 1/8 in dial is about 190 px across). */
const PIXELS_PER_M = 2400;
/** Panel thickness behind the face, m. */
const PANEL_DEPTH_M = 0.03;
/** Pod mounting post: aluminium tube radius, m, and colour. */
const POST_RADIUS_M = 0.015;
const POST_COLOUR = 0xb8bec4;
/** How far a knob head stands off the panel pushed right in, and how far it pulls out, m. */
const KNOB_IN_M = 0.014;
const KNOB_TRAVEL_M = 0.04;
/**
 * Redraw rates, Hz: in the cockpit 30 (needles move smoothly; redrawing every display frame
 * cost about 0.6 ms of CPU for no visible gain), and a few times a second from outside.
 */
const CLOSE_REDRAW_HZ = 30;
const FAR_REDRAW_HZ = 4;

/**
 * An instrument panel (or pod) in the cockpit: a box in the panel colour whose face carries
 * the gauges, drawn into a canvas and shown as a texture. The face is unlit (like
 * instruments with good contrast in daylight) so it reads the same in any sun angle.
 * Built in body axes, so it is added to the aircraft model's group.
 */
export class Panel {
  readonly object = new THREE.Group();
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private sinceDraw = Infinity;
  /** The unmoving cockpit drawing, painted once. */
  private backdrop?: HTMLCanvasElement;
  /** Push-pull knobs, moved by the lever each one stands for. */
  private knobs: Array<{ lever: 'throttle' | 'propLever'; head: THREE.Object3D; shaft: THREE.Object3D }> = [];

  /** Gauges mounted by themselves, each with its own small canvas. */
  private readonly free: Array<{ gauge: FreeGaugeData; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture }> = [];

  /** @param eye the pilot's eye, body axes: gauges mounted by themselves are turned to face it. */
  constructor(readonly data: PanelData, eye = new THREE.Vector3()) {
    const [w, h] = data.size_m;
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.round(w * PIXELS_PER_M);
    this.canvas.height = Math.round(h * PIXELS_PER_M);
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    if (data.art === 'decathlon') this.backdrop = this.drawArt();
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, PANEL_DEPTH_M), new THREE.MeshLambertMaterial({ color: data.colour }));
    box.position.z = -PANEL_DEPTH_M / 2 - 0.001;
    box.castShadow = true;
    const faceMesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false }));
    // The face looks aft (+z) at the pilot; its top leans forward by the tilt.
    const mount = new THREE.Group();
    if (data.art) {
      // The drawing shapes itself: see-through where there is no cockpit.
      faceMesh.material.alphaTest = 0.5;
      mount.add(faceMesh);
    } else mount.add(box, faceMesh);
    if (data.art === 'decathlon') this.addKnobs(mount);
    mount.rotation.x = (-data.tilt_deg * Math.PI) / 180;
    mount.position.set(...data.position_m);
    this.object.add(mount);
    for (const g of data.freeGauges ?? []) this.addFreeGauge(g, eye);
    if (data.postTo_m) {
      // A tube from under the pod down to the airframe (open cockpits).
      const top = new THREE.Vector3(data.position_m[0], data.position_m[1] - h / 2, data.position_m[2] - PANEL_DEPTH_M);
      const foot = new THREE.Vector3(...data.postTo_m);
      const len = top.distanceTo(foot);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(POST_RADIUS_M, POST_RADIUS_M, len, 6), new THREE.MeshLambertMaterial({ color: POST_COLOUR }));
      post.position.copy(top).add(foot).multiplyScalar(0.5);
      post.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(foot).normalize());
      this.object.add(post);
    }
  }

  private addFreeGauge(gauge: FreeGaugeData, eye: THREE.Vector3): void {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.round(gauge.diameter_m * PIXELS_PER_M);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.CircleGeometry(gauge.diameter_m / 2, 32), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
    face.position.set(...gauge.position_m);
    face.lookAt(eye); // not yet in the model, so body axes are its world
    this.object.add(face);
    this.free.push({ gauge, canvas, ctx: canvas.getContext('2d')!, texture });
  }

  /** Solid knobs on shafts, sticking out of the panel towards the pilot. */
  private addKnobs(mount: THREE.Group): void {
    const metal = new THREE.MeshLambertMaterial({ color: 0xc3c8ce });
    for (const k of LEVER_KNOBS) {
      const knob = new THREE.Group();
      knob.position.set((k.at[0] - PHOTO.cx) * PHOTO.metresPerPx, (PHOTO.cy - k.at[1]) * PHOTO.metresPerPx, 0);
      // Cylinders lie along y; turned to point out of the panel (+z).
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 1, 10).rotateX(Math.PI / 2), metal);
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.018, 18).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: k.colour, emissive: k.colour, emissiveIntensity: 0.45 }));
      knob.add(shaft, head);
      mount.add(knob);
      this.knobs.push({ lever: k.lever, head, shaft });
    }
  }

  /** Pushed right in at full power or rpm, drawn out at idle. */
  private moveKnobs(r: InstrumentReadings): void {
    for (const k of this.knobs) {
      const out = KNOB_IN_M + (1 - r[k.lever]) * KNOB_TRAVEL_M;
      k.head.position.z = out;
      k.shaft.scale.z = out;
      k.shaft.position.z = out / 2;
    }
  }

  private drawArt(): HTMLCanvasElement {
    const art = document.createElement('canvas');
    art.width = this.canvas.width;
    art.height = this.canvas.height;
    const c = art.getContext('2d')!;
    const k = PHOTO.metresPerPx * PIXELS_PER_M;
    c.setTransform(k, 0, 0, k, art.width / 2 - PHOTO.cx * k, art.height / 2 - PHOTO.cy * k);
    drawDecathlonArt(c, this.data.colour);
    return art;
  }

  /** Redraw the gauges: 30 times a second when close (cockpit view), a few times a second otherwise. */
  update(r: InstrumentReadings, dt: number, close: boolean): void {
    this.moveKnobs(r);
    this.sinceDraw += dt;
    if (this.sinceDraw < 1 / (close ? CLOSE_REDRAW_HZ : FAR_REDRAW_HZ)) return;
    this.sinceDraw = 0;
    this.draw(r);
  }

  draw(r: InstrumentReadings): void {
    const c = this.ctx;
    const { width, height } = this.canvas;
    if (this.backdrop) {
      c.clearRect(0, 0, width, height);
      c.drawImage(this.backdrop, 0, 0);
    } else if (this.data.art) {
      c.clearRect(0, 0, width, height); // only the dials: the board behind is modelled
    } else {
      c.fillStyle = this.data.colour;
      c.fillRect(0, 0, width, height);
    }
    for (const g of this.data.gauges) {
      const cx = width / 2 + g.at_m[0] * PIXELS_PER_M;
      const cy = height / 2 - g.at_m[1] * PIXELS_PER_M;
      const R = (g.diameter_m / 2) * PIXELS_PER_M;
      // Screw holes at the corners of each instrument's mounting square.
      c.fillStyle = 'rgba(0, 0, 0, 0.35)';
      for (const [sx, sy] of this.data.art ? [] : [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        c.beginPath();
        c.arc(cx + sx * R * 0.95, cy + sy * R * 0.95, R * 0.05, 0, 2 * Math.PI);
        c.fill();
      }
      drawGauge(c, g, r, cx, cy, R);
    }
    this.texture.needsUpdate = true;
    for (const f of this.free) {
      const R = f.canvas.width / 2;
      drawGauge(f.ctx, f.gauge, r, R, R, R);
      f.texture.needsUpdate = true;
    }
  }
}
