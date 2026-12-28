// The Bf 110's cockpit parts in 3D: the instrument panel (the same working C panel as the straight-ahead view) and the
// moving control column, rudder pedals and throttle quadrant, the controls laid out from a
// photograph of a Bf 110 C cockpit supplied by the owner. They stand inside that aircraft's simpler cockpit sides
// (bob/render/cockpitInterior.js). Sizes are estimates. Nothing here affects the physics.
//
// Built in the Battle of Britain model's axes (x forward, y up, z right), with the pilot's eye at the origin.
import * as THREE from 'three';
import { BF110_PANEL, P, bf110Panel } from '../../bob/ui/bf110Panel.js';
import { instrumentReadings } from '../../bob/ui/instruments.js';
import type { CockpitState } from '../raf/RafCockpit3d';

type V = [number, number, number];

const FLOOR = -0.98;
const COLUMN_X = 0.34;
const PEDAL_X = 0.55;
const QUADRANT_X = 0.42;
const QUADRANT_Y = -0.52;
const PANEL_X = 0.62;
const PANEL_TOP = -0.17;
const DIAL_PX = 56;

type Box = { x: number; y: number; w: number; h: number };
/** The panel's plate, and the magnetic compass that overhangs its edge, in dial radii from the axis at its top. */
const PLATE = (BF110_PANEL.outline as [number, number][]).map(([px, py]) => P(px, py) as [number, number]);
const COMPASS: Box = (() => {
  const [l, t, r, b] = (BF110_PANEL as unknown as { magCompass: [number, number, number, number] }).magCompass;
  const [x, y] = P(l, t);
  const [x1, y1] = P(r, b);
  return { x, y, w: x1 - x, h: y1 - y };
})();
const XS = [...PLATE.map(([x]) => x), COMPASS.x, COMPASS.x + COMPASS.w];
const YS = [...PLATE.map(([, y]) => y), COMPASS.y];
const LEFT = Math.min(...XS);
const RIGHT = Math.max(...XS);
const HIGH = Math.min(0, ...YS);
const LOW = Math.max(...YS);

const mat = (color: number, emissive = 0.12) =>
  new THREE.MeshLambertMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(emissive), side: THREE.DoubleSide });

export class Bf110Cockpit3d {
  readonly group = new THREE.Group();
  private readonly black = mat(0x17191b, 0.1);
  private readonly gunmetal = mat(0x4c5561, 0.2);
  private readonly grey = mat(0x6c6f70, 0.16);
  private readonly tube = mat(0x56636e, 0.18);
  private readonly silver = mat(0xc4c8cb, 0.3);
  private readonly leather = mat(0x5a3a24, 0.18);
  private readonly red = mat(0xc0241c, 0.3);
  private readonly white = mat(0xdadbd6, 0.35);
  private readonly column = new THREE.Group();
  private readonly top = new THREE.Group();
  private readonly pedals: THREE.Group[] = [];
  private readonly throttles = [new THREE.Group(), new THREE.Group()];
  private readonly switches = [new THREE.Group(), new THREE.Group()];

  private readonly canvas?: HTMLCanvasElement;
  private readonly texture?: THREE.CanvasTexture;
  private sinceDrawn = Infinity;

  /** @param wall the port wall's distance from the centre line, m. */
  constructor(wall: number) {
    this.group.name = 'bf110Cockpit';
    if (typeof document !== 'undefined') {
      this.canvas = document.createElement('canvas');
      this.canvas.width = Math.round((RIGHT - LEFT) * DIAL_PX);
      this.canvas.height = Math.round((LOW - HIGH) * DIAL_PX);
      this.texture = new THREE.CanvasTexture(this.canvas);
      this.texture.colorSpace = THREE.SRGBColorSpace;
      this.texture.anisotropy = 4;
    }
    this.buildPanel(wall);
    this.buildColumn();
    this.buildPedals();
    this.buildQuadrant(-wall + 0.13); // clear of the sill rail
    this.column.name = 'column';
    this.top.name = 'grip';
    this.pedals[0].name = 'pedalLeft';
    this.pedals[1].name = 'pedalRight';
    this.throttles[0].name = 'throttleLeft';
    this.throttles[1].name = 'throttleRight';
    this.switches[0].name = 'pitchLeft';
    this.switches[1].name = 'pitchRight';
  }

  // ---- shapes -----------------------------------------------------------------------------------

  private add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  private box(parent: THREE.Object3D, sx: number, sy: number, sz: number, material: THREE.Material, x: number, y: number, z: number) {
    return this.add(parent, new THREE.BoxGeometry(sx, sy, sz), material, x, y, z);
  }

  private rod(parent: THREE.Object3D, a: V, b: V, r: number, material: THREE.Material) {
    const from = new THREE.Vector3(...a);
    const dir = new THREE.Vector3(...b).sub(from);
    const m = this.add(parent, new THREE.CylinderGeometry(r, r, dir.length(), 12), material);
    m.position.copy(from).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return m;
  }

  private drum(parent: THREE.Object3D, r: number, length: number, material: THREE.Material, y: number) {
    return this.add(parent, new THREE.CylinderGeometry(r, r, length, 24), material, 0, y, 0);
  }

  private pipe(parent: THREE.Object3D, points: V[], r: number, material: THREE.Material) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return this.add(parent, new THREE.TubeGeometry(curve, 30, r, 10), material);
  }

  // ---- parts ------------------------------------------------------------------------------------

  /** The panel, as wide as fits between the walls, its top just under the cowling. */
  private buildPanel(wall: number): void {
    const metres = Math.min(0.029, (2 * wall - 0.04) / (RIGHT - LEFT)); // per dial radius
    const w = (RIGHT - LEFT) * metres;
    const h = (LOW - HIGH) * metres;
    const face = new THREE.MeshBasicMaterial({ color: this.texture ? 0xffffff : 0x4a4d4a, map: this.texture ?? null, alphaTest: 0.5 });
    const plane = this.add(this.group, new THREE.PlaneGeometry(w, h), face, PANEL_X, PANEL_TOP - HIGH * metres - h / 2, ((LEFT + RIGHT) / 2) * metres);
    plane.name = 'panel';
    plane.rotation.y = -Math.PI / 2;
    // The two propeller pitch switches, standing out from the panel's own "Automatik / Hand" lever box.
    const [l, t, r, b] = (BF110_PANEL as unknown as { boxes: { levers: [number, number, number, number] } }).boxes.levers;
    const [x0, y0] = P(l, t);
    const [x1, y1] = P(r, b);
    for (const [i, toggle] of this.switches.entries()) {
      toggle.position.set(PANEL_X - 0.008, PANEL_TOP - (y0 + (y1 - y0) * 0.5) * metres, (x0 + (x1 - x0) * (i ? 0.7 : 0.3)) * metres);
      this.rod(toggle, [0, 0, 0], [-0.03, 0, 0], 0.004, this.silver);
      this.add(toggle, new THREE.SphereGeometry(0.007, 12, 10), this.white, -0.032, 0, 0);
      this.group.add(toggle);
    }
  }

  /** Brown leather boot, long grey tube with its clamp bands, and the tall black grip curving up to its cap. */
  private buildColumn(): void {
    this.add(this.group, new THREE.CylinderGeometry(0.034, 0.095, 0.14, 16), this.leather, COLUMN_X, FLOOR + 0.07, 0);
    this.column.position.set(COLUMN_X, FLOOR + 0.07, 0);
    this.rod(this.column, [0, 0, 0], [0, 0.25, 0], 0.022, this.tube);
    for (const y of [0.08, 0.2]) this.drum(this.column, 0.025, 0.018, this.silver, y);
    this.top.position.set(0, 0.25, 0); // low enough to see the fuel gauge over it
    this.drum(this.top, 0.031, 0.075, this.black, 0.035);
    for (const y of [0.012, 0.06]) this.drum(this.top, 0.033, 0.008, this.silver, y);
    this.pipe(this.top, [[0, 0.07, 0], [-0.008, 0.13, 0], [-0.004, 0.19, 0], [0.012, 0.245, 0]], 0.026, this.black);
    this.add(this.top, new THREE.SphereGeometry(0.035, 20, 14), this.black, 0.014, 0.255, 0);
    this.add(this.top, new THREE.SphereGeometry(0.008, 10, 8), this.red, -0.02, 0.262, 0.012);
    this.box(this.top, 0.014, 0.05, 0.012, this.black, -0.034, 0.16, 0); // the trigger
    this.pipe(this.top, [[-0.012, 0.2, -0.026], [-0.03, 0.08, -0.04], [-0.02, -0.08, -0.03], [-0.018, -0.2, -0.024]], 0.005, this.black);
    this.column.add(this.top);
    this.group.add(this.column);
  }

  /** The tall slotted pedal: narrow above, rounded and wider below. */
  private pedalPlate(): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    shape.moveTo(-0.042, 0.13);
    shape.lineTo(0.042, 0.13);
    shape.lineTo(0.046, -0.04);
    shape.lineTo(0.062, -0.085);
    shape.absarc(0, -0.085, 0.062, 0, -Math.PI, true);
    shape.lineTo(-0.046, -0.04);
    shape.lineTo(-0.042, 0.13);
    const hole = (x: number, y: number, rx: number, ry: number) => {
      const h = new THREE.Path();
      h.absellipse(x, y, rx, ry, 0, Math.PI * 2, false, 0);
      shape.holes.push(h);
    };
    for (const x of [-0.019, 0.019]) hole(x, 0.075, 0.011, 0.033);
    hole(0, -0.012, 0.012, 0.034);
    for (const x of [-0.028, 0.028]) hole(x, -0.092, 0.014, 0.022);
    hole(0, -0.125, 0.012, 0.012);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.014, bevelEnabled: false, curveSegments: 16 });
    g.rotateY(-Math.PI / 2); // the shape's x across the cockpit
    return g;
  }

  private buildPedals(): void {
    const plate = this.pedalPlate();
    for (const s of [-1, 1]) {
      const pedal = new THREE.Group();
      pedal.position.set(PEDAL_X, -0.8, s * 0.2);
      this.add(pedal, plate, this.gunmetal, 0.007, 0, 0);
      // The ribbed block at the head.
      this.box(pedal, 0.022, 0.06, 0.1, this.gunmetal, 0.004, 0.158, 0);
      for (let k = 0; k < 4; k++) this.box(pedal, 0.006, 0.007, 0.092, this.black, -0.009, 0.138 + k * 0.014, 0);
      this.pipe(pedal, [[-0.006, 0, -0.07], [-0.048, 0.022, -0.03], [-0.048, 0.03, 0.03], [-0.006, 0.048, 0.07]], 0.009, this.leather);
      this.rod(pedal, [0.02, -0.11, 0], [0.09, -0.17, 0], 0.016, this.black);
      this.pedals.push(pedal);
      this.group.add(pedal);
    }
  }

  /**
   * The quadrant on the port wall: the grey box with the two throttle levers and their ball knobs, one for each engine.
   * @param z the quadrant's centre line.
   */
  private buildQuadrant(z: number): void {
    const g = this.group;
    const x = QUADRANT_X;
    const y = QUADRANT_Y;
    this.box(g, 0.14, 0.13, 0.115, this.grey, x, y - 0.075, z);
    for (const [i, lever] of this.throttles.entries()) {
      const at = z + (i ? 0.027 : -0.027);
      this.box(g, 0.125, 0.004, 0.014, this.black, x, y - 0.008, at); // its slot
      lever.position.set(x, y - 0.045, at);
      this.box(lever, 0.018, 0.165, 0.01, this.silver, 0, 0.082, 0);
      this.add(lever, new THREE.SphereGeometry(0.024, 20, 14), this.silver, 0, 0.175, 0);
      g.add(lever);
    }
  }

  // ---- every frame ------------------------------------------------------------------------------

  /** Move the controls and, several times a second, redraw the instruments. `sim` is the Battle of Britain view. */
  update(c: CockpitState, sim?: unknown, dt = 0): void {
    this.column.rotation.z = c.elevator * 0.2; // stick back: top towards the pilot
    this.top.rotation.x = c.aileron * 0.35; // stick right: top to starboard
    this.pedals[0].position.x = PEDAL_X - c.rudder * 0.07;
    this.pedals[1].position.x = PEDAL_X + c.rudder * 0.07;
    for (const pedal of this.pedals) pedal.rotation.z = -c.brake * 0.25; // toes forward
    // Forward is a negative turn. One lever setting drives both engines.
    for (const lever of this.throttles) lever.rotation.z = 0.55 - c.throttle * 1.1;
    for (const toggle of this.switches) toggle.rotation.z = (0.5 - c.propLever) * 0.9; // up for fine pitch
    this.sinceDrawn += dt;
    if (this.sinceDrawn >= 1 / 20) this.draw(sim);
  }

  private draw(sim: unknown): void {
    const g = this.canvas?.getContext('2d');
    if (!g || !this.texture || !this.canvas) return;
    this.sinceDrawn = 0;
    const x0 = -LEFT * DIAL_PX;
    const y0 = -HIGH * DIAL_PX;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.save();
    // Only the plate and the compass: the flat panel's painted cockpit sides are left out.
    g.beginPath();
    PLATE.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x0 + x * DIAL_PX, y0 + y * DIAL_PX));
    g.closePath();
    g.rect(x0 + COMPASS.x * DIAL_PX, y0 + COMPASS.y * DIAL_PX, COMPASS.w * DIAL_PX, COMPASS.h * DIAL_PX);
    g.clip();
    bf110Panel(g, x0, y0, DIAL_PX, instrumentReadings(sim as never));
    g.restore();
    this.texture.needsUpdate = true;
  }
}
