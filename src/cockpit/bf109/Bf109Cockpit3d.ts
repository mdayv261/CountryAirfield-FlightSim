// The Bf 109's cockpit in 3D: control column, perforated rudder pedals with their leather straps, a three-lever
// throttle quadrant, tailplane trim and flap hand wheels, undercarriage lever, windscreen, Revi sight and the
// instrument panel. The interior, column and pedals are laid out from a photograph of a Bf 109 G-10 cockpit supplied
// by the owner; the quadrant from the owner's picture of a three-lever throttle quadrant (black throttle grip, yellow
// ball, red knob), which is not the Bf 109's own single-lever throttle. The panel's face is the E-4 panel also used for
// the straight-ahead view. Sizes are estimates. Nothing here affects the physics.
//
// Built in the Battle of Britain model's axes (x forward, y up, z right), with the pilot's eye at the origin.
import * as THREE from 'three';
import { BF109_PANEL, P, bf109Panel } from '../../bob/ui/bf109Panel.js';
import { instrumentReadings } from '../../bob/ui/instruments.js';
import type { CockpitState } from '../raf/RafCockpit3d';

type V = [number, number, number];

const PANEL_X = 0.62;
const PANEL_TOP = -0.13;
/** Metres per panel dial radius. */
const RADIUS_M = 0.029;
/** The cockpit's centre line: the sight, on the pilot's eye line, stands to the right of it. */
const CZ = -0.055;
const HALF = 0.4;
const FLOOR = -0.98;
const DIAL_PX = 56;
/** The panel drawing's left and right edges, dial radii from the sight's axis, and its height. */
const LEFT = P(90, 227)[0];
const RIGHT = P(1066, 227)[0];
const HIGH = BF109_PANEL.height;

const mat = (color: number, emissive = 0.12) =>
  new THREE.MeshLambertMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(emissive), side: THREE.DoubleSide });

export class Bf109Cockpit3d {
  readonly group = new THREE.Group();
  private readonly blue = mat(0x7f9ab0, 0.16);
  private readonly grey = mat(0x768391, 0.14);
  private readonly steel = mat(0x8d9398, 0.16);
  private readonly dark = mat(0x3f474f);
  private readonly black = mat(0x141516, 0.1);
  private readonly leather = mat(0xa9672f);
  private readonly maroon = mat(0x5a1f24, 0.2);
  private readonly red = mat(0xc0241c, 0.3);
  private readonly brown = mat(0x9c3a2b, 0.2);
  private readonly yellow = mat(0xe8bb14, 0.3);
  private readonly cream = mat(0xe6dfc8, 0.3);
  private readonly white = mat(0xd9dcde, 0.3);
  private readonly cloth = mat(0xb4b2aa);
  private readonly column = new THREE.Group();
  private readonly top = new THREE.Group();
  private readonly brakeLever = new THREE.Group();
  private readonly pedals: THREE.Group[] = [];
  private readonly throttleLever = new THREE.Group();
  private readonly propControl = new THREE.Group();
  private readonly mixtureLever = new THREE.Group();
  private readonly trimWheel = new THREE.Group();
  private readonly flapWheel = new THREE.Group();
  private readonly gearLever = new THREE.Group();
  private readonly canvas?: HTMLCanvasElement;
  private readonly texture?: THREE.CanvasTexture;
  private sinceDrawn = Infinity;

  constructor(ringMils: number) {
    this.group.name = 'bf109Cockpit';
    if (typeof document !== 'undefined') {
      this.canvas = document.createElement('canvas');
      this.canvas.width = Math.round((RIGHT - LEFT) * DIAL_PX);
      this.canvas.height = Math.round(HIGH * DIAL_PX);
      this.texture = new THREE.CanvasTexture(this.canvas);
      this.texture.colorSpace = THREE.SRGBColorSpace;
      this.texture.anisotropy = 4;
    }
    this.buildPanel();
    this.buildScreen();
    this.buildSight(ringMils);
    this.buildColumn();
    this.buildPedals();
    this.buildQuadrant();
    this.buildLeftSide();
    this.buildRightSide();
    this.buildStructure();
    const named: [string, THREE.Object3D][] = [
      ['column', this.column], ['grip', this.top], ['pedalLeft', this.pedals[0]], ['pedalRight', this.pedals[1]],
      ['throttle', this.throttleLever], ['prop', this.propControl], ['mixture', this.mixtureLever],
      ['trim', this.trimWheel], ['flapWheel', this.flapWheel], ['gear', this.gearLever],
    ];
    for (const [name, part] of named) part.name = name;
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

  private drum(parent: THREE.Object3D, r: number, length: number, axis: 'x' | 'y' | 'z', material: THREE.Material, x: number, y: number, z: number) {
    const g = new THREE.CylinderGeometry(r, r, length, 28);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    return this.add(parent, g, material, x, y, z);
  }

  private pipe(parent: THREE.Object3D, points: V[], r: number, material: THREE.Material) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return this.add(parent, new THREE.TubeGeometry(curve, 30, r, 8), material);
  }

  // ---- parts ------------------------------------------------------------------------------------

  private buildPanel(): void {
    const w = (RIGHT - LEFT) * RADIUS_M;
    const h = HIGH * RADIUS_M;
    const face = new THREE.MeshBasicMaterial({ color: this.texture ? 0xffffff : 0x6d7681, map: this.texture ?? null, alphaTest: 0.5 });
    const plane = this.add(this.group, new THREE.PlaneGeometry(w, h), face, PANEL_X, PANEL_TOP - h / 2, ((LEFT + RIGHT) / 2) * RADIUS_M);
    plane.name = 'panel';
    plane.rotation.y = -Math.PI / 2;
    // The coaming over the panel's top.
    const top = (BF109_PANEL.upper as number[][]).filter(([, py]) => py < 320).map(([px, py]) => {
      const [dx, dy] = P(px, py);
      return [PANEL_X - 0.012, PANEL_TOP - dy * RADIUS_M, dx * RADIUS_M] as V;
    });
    this.pipe(this.group, top, 0.016, this.grey);
  }

  /** The flat armoured centre pane, the two quarter lights, their heavy grey frames and the cowling ahead. */
  private buildScreen(): void {
    const g = this.group;
    const glass = new THREE.MeshBasicMaterial({ color: 0xcfe6ee, transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      const inner = CZ + s * 0.15;
      const outer = CZ + s * 0.37;
      this.rod(g, [0.65, -0.11, CZ + s * 0.17], [0.47, 0.21, inner], 0.018, this.grey);
      this.rod(g, [0.52, -0.17, outer], [0.3, 0.22, CZ + s * 0.3], 0.02, this.grey);
      this.rod(g, [0.47, 0.21, inner], [0.3, 0.22, CZ + s * 0.3], 0.018, this.grey);
      this.rod(g, [0.65, -0.11, CZ + s * 0.17], [0.52, -0.17, outer], 0.022, this.grey);
      // Sill rails running back past the pilot.
      this.rod(g, [0.52, -0.17, outer], [-0.35, -0.2, CZ + s * HALF], 0.028, this.grey);
    }
    this.rod(g, [0.47, 0.21, CZ - 0.15], [0.47, 0.21, CZ + 0.15], 0.018, this.grey);
    this.add(g, new THREE.PlaneGeometry(0.29, 0.34), glass, 0.56, 0.05, CZ).rotation.y = -Math.PI / 2;
    const cowl = new THREE.CylinderGeometry(0.2, 0.4, 2.0, 24, 1, true, 0, Math.PI);
    cowl.rotateZ(-Math.PI / 2);
    cowl.rotateX(-Math.PI / 2);
    this.add(g, cowl, mat(0x4d5a4a, 0.1), 1.95, -0.55, CZ); // ahead of the firewall
  }

  /** The Revi: black body, padded head rest behind it, the glass and its lit ring and cross. */
  private buildSight(ringMils: number): void {
    const g = this.group;
    this.box(g, 0.08, 0.05, 0.07, this.black, 0.57, -0.1, 0);
    this.drum(g, 0.03, 0.07, 'y', this.black, 0.56, -0.085, 0);
    this.drum(g, 0.022, 0.13, 'x', this.black, 0.49, -0.095, 0);
    this.drum(g, 0.03, 0.03, 'x', this.dark, 0.43, -0.095, 0);
    for (const s of [-1, 1]) this.rod(g, [0.55, -0.06, s * 0.04], [0.55, 0.035, s * 0.045], 0.005, this.black);
    const glass = new THREE.MeshBasicMaterial({ color: 0xbfe0ea, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
    this.add(g, new THREE.PlaneGeometry(0.082, 0.09), glass, 0.551, 0, 0).rotation.y = -Math.PI / 2;
    const light = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
    const r = 0.55 * Math.tan(ringMils / 2000);
    const sight = new THREE.Group();
    sight.position.set(0.55, 0, 0);
    sight.rotation.y = -Math.PI / 2;
    this.add(sight, new THREE.RingGeometry(r * 0.94, r, 40), light);
    for (const s of [-1, 1]) {
      this.add(sight, new THREE.PlaneGeometry(r * 0.8, 0.001), light, s * r * 0.75, 0, 0);
      this.add(sight, new THREE.PlaneGeometry(0.001, r * 0.8), light, 0, s * r * 0.75, 0);
    }
    g.add(sight);
  }

  /** The long column: cloth boot at the floor, grey tube, black collar and the upright checkered grip. */
  private buildColumn(): void {
    const x = 0.34;
    const boot = new THREE.CylinderGeometry(0.035, 0.095, 0.13, 16);
    this.add(this.group, boot, this.cloth, x, FLOOR + 0.065, CZ);
    this.column.position.set(x, FLOOR + 0.06, CZ);
    this.rod(this.column, [0, 0, 0], [0, 0.26, 0], 0.022, this.steel);
    this.drum(this.column, 0.03, 0.025, 'y', this.black, 0, 0.245, 0);
    this.top.position.set(0, 0.26, 0);
    this.drum(this.top, 0.03, 0.14, 'y', this.black, 0, 0.07, 0);
    this.drum(this.top, 0.031, 0.035, 'y', this.white, 0, 0.075, 0).scale.set(1.01, 1, 1.01);
    this.drum(this.top, 0.032, 0.022, 'y', this.black, 0, 0.14, 0);
    // The grip, raked a little forward, with its checkering.
    this.pipe(this.top, [[0, 0.15, 0], [-0.012, 0.21, 0], [0, 0.29, 0]], 0.027, this.black);
    for (let k = 0; k < 9; k++) {
      const ring = new THREE.TorusGeometry(0.0272, 0.0022, 6, 20);
      ring.rotateX(Math.PI / 2);
      this.add(this.top, ring, this.dark, -0.011 * Math.sin((k / 8) * Math.PI), 0.165 + k * 0.014, 0);
    }
    this.drum(this.top, 0.033, 0.045, 'y', this.black, 0.004, 0.31, 0);
    this.drum(this.top, 0.011, 0.014, 'x', this.steel, -0.033, 0.317, -0.008);
    this.drum(this.top, 0.007, 0.012, 'x', this.red, -0.033, 0.3, 0.015);
    this.brakeLever.position.set(0.025, 0.3, 0);
    this.rod(this.brakeLever, [0, 0, 0], [0.028, -0.03, 0], 0.006, this.steel);
    this.rod(this.brakeLever, [0.028, -0.03, 0], [0.03, -0.11, 0], 0.006, this.steel);
    this.top.add(this.brakeLever);
    this.pipe(this.top, [[-0.02, 0.29, -0.02], [-0.04, 0.16, -0.045], [-0.02, 0, -0.035], [0, -0.14, -0.03]], 0.005, this.black);
    this.column.add(this.top);
    this.group.add(this.column);
  }

  /** The pedal plate: rounded heel, holes down the middle and a ribbed toe. */
  private pedalPlate(): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    shape.moveTo(-0.045, 0.14);
    shape.lineTo(0.045, 0.14);
    shape.lineTo(0.05, -0.07);
    shape.absarc(0, -0.085, 0.065, 0, -Math.PI, true);
    shape.lineTo(-0.045, 0.14);
    const hole = (x: number, y: number, rx: number, ry: number) => {
      const h = new THREE.Path();
      h.absellipse(x, y, rx, ry, 0, Math.PI * 2, false, 0);
      shape.holes.push(h);
    };
    hole(0, 0.055, 0.017, 0.05);
    hole(0, -0.03, 0.022, 0.018);
    for (const x of [-0.03, 0, 0.03]) hole(x, -0.092, 0.01, 0.022);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false, curveSegments: 16 });
    g.rotateY(-Math.PI / 2); // the shape's x across the cockpit
    return g;
  }

  private buildPedals(): void {
    const plate = this.pedalPlate();
    for (const s of [-1, 1]) {
      const pedal = new THREE.Group();
      pedal.position.set(0.74, -0.83, CZ + s * 0.2);
      this.add(pedal, plate, this.steel, 0.006, 0, 0);
      this.box(pedal, 0.006, 0.1, 0.034, this.maroon, 0.012, 0.055, 0);
      for (let k = 0; k < 4; k++) this.box(pedal, 0.01, 0.007, 0.09, this.dark, -0.008, 0.108 + k * 0.011, 0);
      // The leather strap across the instep.
      this.pipe(pedal, [[-0.004, -0.015, -0.075], [-0.045, 0.005, -0.03], [-0.045, 0.015, 0.03], [-0.004, 0.035, 0.075]], 0.008, this.leather);
      this.rod(pedal, [0.02, -0.12, 0], [0.1, -0.17, 0], 0.016, this.dark);
      this.pedals.push(pedal);
      this.group.add(pedal);
    }
  }

  /**
   * The quadrant on the port wall: a black case with a rounded top and three slots. From the wall inwards: the yellow
   * ball (propeller rpm), the tall all-black throttle grip, and the red knob (mixture). Forward is
   * open, fine pitch and rich.
   */
  private buildQuadrant(): void {
    const g = this.group;
    const x = 0.36;
    const y = -0.48;
    const wall = CZ - HALF;
    const z0 = wall + 0.01;
    const shape = new THREE.Shape();
    shape.moveTo(-0.095, -0.06);
    shape.lineTo(0.095, -0.06);
    shape.lineTo(0.095, 0.01);
    shape.absellipse(0, 0.01, 0.095, 0.075, 0, Math.PI, false, 0);
    shape.lineTo(-0.095, -0.06);
    this.add(g, new THREE.ExtrudeGeometry(shape, { depth: 0.105, bevelEnabled: false, curveSegments: 24 }), this.black, x, y, z0);
    const slots = [z0 + 0.02, z0 + 0.055, z0 + 0.09];
    for (const z of slots) {
      const arc: V[] = [];
      for (let k = 0; k <= 10; k++) {
        const a = Math.PI * (0.14 + 0.072 * k);
        arc.push([x + 0.097 * Math.cos(a), y + 0.01 + 0.077 * Math.sin(a), z]);
      }
      this.pipe(g, arc, 0.0045, this.dark);
    }
    this.drum(g, 0.022, 0.006, 'z', this.dark, x + 0.045, y - 0.012, z0 + 0.108);
    this.box(g, 0.1, 0.02, 0.11, this.dark, x, y - 0.07, z0 + 0.05);
    const lever = (group: THREE.Group, z: number, length: number) => {
      group.position.set(x, y, z);
      this.box(group, 0.016, length, 0.007, this.white, 0, length / 2, 0);
      g.add(group);
    };
    lever(this.propControl, slots[0], 0.15);
    this.add(this.propControl, new THREE.SphereGeometry(0.026, 20, 14), this.yellow, 0, 0.165, 0);
    lever(this.throttleLever, slots[1], 0.185);
    this.drum(this.throttleLever, 0.033, 0.07, 'z', this.black, 0, 0.21, 0);
    this.drum(this.throttleLever, 0.0335, 0.018, 'z', this.black, 0, 0.21, -0.043);
    this.box(this.throttleLever, 0.02, 0.04, 0.034, this.black, -0.03, 0.21, 0.01);
    lever(this.mixtureLever, slots[2], 0.105);
    this.drum(this.mixtureLever, 0.026, 0.038, 'z', this.brown, 0, 0.12, 0).scale.set(1.25, 0.75, 1);
  }

  /** The port wall: tailplane trim and flap wheels side by side, the undercarriage lever. */
  private buildLeftSide(): void {
    const g = this.group;
    const wall = CZ - HALF;
    const wheel = (group: THREE.Group, x: number, z: number, r: number, rim: THREE.Material) => {
      group.position.set(x, -0.63, z);
      this.add(group, new THREE.TorusGeometry(r, 0.014, 10, 40), rim);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        this.rod(group, [0, 0, 0], [r * Math.cos(a), r * Math.sin(a), 0], 0.008, this.steel);
      }
      this.drum(group, 0.028, 0.03, 'z', this.cream, 0, 0, 0.008);
      this.drum(group, 0.012, 0.03, 'z', this.cream, r * 0.7, 0, 0.02); // the winding knob
      g.add(group);
    };
    wheel(this.trimWheel, 0.14, wall + 0.075, 0.115, this.black);
    wheel(this.flapWheel, 0.14, wall + 0.04, 0.15, this.grey);
    // Undercarriage lever in its box, marked by a red and yellow cap.
    this.box(g, 0.08, 0.11, 0.035, this.black, 0.54, -0.5, wall + 0.02);
    this.gearLever.position.set(0.54, -0.5, wall + 0.052);
    this.rod(this.gearLever, [0, 0, 0], [-0.085, 0, 0], 0.008, this.steel);
    this.drum(this.gearLever, 0.02, 0.012, 'y', this.red, -0.09, 0, 0);
    this.drum(this.gearLever, 0.02, 0.008, 'y', this.yellow, -0.09, 0.009, 0);
    g.add(this.gearLever);
  }

  /** The starboard wall: rows of switches, the yellow fuel pipe and the oxygen hose. */
  private buildRightSide(): void {
    const g = this.group;
    const wall = CZ + HALF;
    for (const [y, x] of [[-0.42, 0.36], [-0.5, 0.33]]) {
      this.box(g, 0.24, 0.045, 0.03, this.black, x, y, wall - 0.015);
      for (let k = 0; k < 8; k++) this.drum(g, 0.007, 0.022, 'z', this.white, x - 0.1 + k * 0.029, y, wall - 0.035);
    }
    this.pipe(g, [[0.62, -0.95, wall - 0.05], [0.6, -0.78, wall - 0.04], [0.46, -0.72, wall - 0.03], [0.3, -0.72, wall - 0.03]], 0.018, this.yellow);
    this.pipe(g, [[0.55, -0.27, wall - 0.04], [0.3, -0.33, wall - 0.06], [0.05, -0.36, wall - 0.06]], 0.028, this.black);
    this.drum(g, 0.033, 0.06, 'x', this.yellow, 0.02, -0.362, wall - 0.06);
    for (const y of [-0.66, -0.78]) {
      this.drum(g, 0.045, 0.02, 'z', this.black, 0.14, y, wall - 0.02);
      this.drum(g, 0.035, 0.004, 'z', this.white, 0.14, y, wall - 0.032);
    }
  }

  /** Walls, stringers, floor, the rounded cover between the pedals, seat and armour. */
  private buildStructure(): void {
    const g = this.group;
    for (const s of [-1, 1]) {
      this.box(g, 1.39, 0.8, 0.012, this.blue, 0.235, -0.6, CZ + s * (HALF + 0.012));
      for (const x of [-0.3, 0.02, 0.66]) this.rod(g, [x, -0.2, CZ + s * HALF], [x, FLOOR, CZ + s * HALF], 0.012, this.blue);
      this.rod(g, [-0.4, -0.86, CZ + s * HALF], [0.85, -0.86, CZ + s * HALF], 0.012, this.blue);
    }
    this.box(g, 1.39, 0.012, 0.83, this.grey, 0.235, FLOOR, CZ);
    for (const s of [-1, 1]) this.box(g, 0.32, 0.016, 0.1, this.steel, 0.3, FLOOR + 0.012, CZ + s * 0.13);
    this.box(g, 0.012, 0.5, 0.83, this.blue, 0.92, -0.75, CZ);
    // The big rounded cover in the middle, over the engine's gun.
    const cover = new THREE.Shape();
    const [w, h, r] = [0.11, 0.18, 0.045];
    cover.moveTo(-w + r, -h);
    cover.lineTo(w - r, -h);
    cover.quadraticCurveTo(w, -h, w, -h + r);
    cover.lineTo(w, h - r);
    cover.quadraticCurveTo(w, h, w - r, h);
    cover.lineTo(-w + r, h);
    cover.quadraticCurveTo(-w, h, -w, h - r);
    cover.lineTo(-w, -h + r);
    cover.quadraticCurveTo(-w, -h, -w + r, -h);
    const solid = new THREE.ExtrudeGeometry(cover, { depth: 0.14, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 });
    solid.rotateY(Math.PI / 2);
    this.add(g, solid, this.blue, 0.77, -0.76, CZ);
    this.box(g, 0.34, 0.05, 0.4, mat(0x4a4f45), -0.07, -0.72, CZ);
    this.box(g, 0.05, 0.5, 0.42, this.grey, -0.28, -0.5, CZ);
    this.box(g, 0.012, 0.36, 0.34, this.dark, -0.33, -0.12, CZ);
  }

  // ---- every frame ------------------------------------------------------------------------------

  /** Move the controls and, several times a second, redraw the instruments. `sim` is the Battle of Britain view. */
  update(c: CockpitState, sim: unknown, dt: number): void {
    this.column.rotation.z = c.elevator * 0.2; // stick back: top towards the pilot
    this.top.rotation.x = c.aileron * 0.35; // stick right: top to starboard
    this.pedals[0].position.x = 0.74 - c.rudder * 0.07;
    this.pedals[1].position.x = 0.74 + c.rudder * 0.07;
    for (const pedal of this.pedals) pedal.rotation.z = -c.brake * 0.25; // toes forward
    this.brakeLever.rotation.z = -c.brake * 0.25;
    // Forward is a negative turn.
    const lever = (position: number) => 0.6 - position * 1.2;
    this.throttleLever.rotation.z = lever(c.throttle);
    this.propControl.rotation.z = lever(c.propLever);
    this.mixtureLever.rotation.z = lever(c.mixtureCutOff ? 0 : 1);
    this.trimWheel.rotation.z = c.trim * 3; // nose up: the top rolls aft
    this.flapWheel.rotation.z = -c.flaps * 5; // winding forward lowers the flaps
    this.gearLever.rotation.z = c.gearDown ? 0.5 : -0.5; // down for wheels down
    this.sinceDrawn += dt;
    if (this.sinceDrawn >= 1 / 20) this.draw(sim);
  }

  private draw(sim: unknown): void {
    const g = this.canvas?.getContext('2d');
    if (!g || !this.texture || !this.canvas) return;
    this.sinceDrawn = 0;
    const x0 = -LEFT * DIAL_PX;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.save();
    g.beginPath();
    for (const plate of [BF109_PANEL.upper, BF109_PANEL.lower] as number[][][]) {
      plate.forEach(([px, py], i) => {
        const [dx, dy] = P(px, py);
        g[i ? 'lineTo' : 'moveTo'](x0 + dx * DIAL_PX, dy * DIAL_PX);
      });
      g.closePath();
    }
    g.clip();
    g.fillStyle = '#6d7681';
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    bf109Panel(g, x0, 0, DIAL_PX, instrumentReadings(sim as never));
    g.restore();
    this.texture.needsUpdate = true;
  }
}
