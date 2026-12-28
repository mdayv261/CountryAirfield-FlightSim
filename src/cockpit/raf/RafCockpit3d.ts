// The Spitfire's and Hurricane's cockpit in 3D: spade-grip control column, rudder pedals, throttle quadrant with the
// red boost cut-out, propeller control, elevator trim wheel, undercarriage lever, seat, windscreen, reflector sight and
// the instrument panel. Laid out from a photograph of a Spitfire cockpit supplied by the owner; the throttle quadrant
// (port side, boost cut-out at its forward end) from the Spitfire pilot's notes; the Hurricane's bare tube structure and
// rudder bar with its star wheel from period descriptions. Sizes are estimates. Nothing here affects the physics.
//
// Built in the Battle of Britain model's axes (x forward, y up, z right), with the pilot's eye at the origin.
import * as THREE from 'three';
import { SPITFIRE_PANEL, rafPanel } from '../../bob/ui/rafPanel.js';
import { instrumentReadings } from '../../bob/ui/instruments.js';

export interface CockpitState {
  elevator: number;
  aileron: number;
  rudder: number;
  throttle: number;
  propLever: number;
  trim: number;
  brake: number;
  gearDown: boolean;
  boost: boolean;
  mixtureCutOff: boolean;
  /** Flap position, 0..1 (the Bf 109's flap wheel). */
  flaps: number;
}

const PANEL_X = 0.62;
const PANEL_WIDTH = 0.64;
const PANEL_TOP = -0.135;
const FLOOR = -0.98;
/** The throttle and undercarriage quadrants, against the size first drawn. */
const QUADRANT_SCALE = 0.8;
/** Pixels per dial radius on the panel's texture. */
const DIAL_PX = 80;

const mat = (color: number, emissive = 0.12) =>
  new THREE.MeshLambertMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(emissive), side: THREE.DoubleSide });

export class RafCockpit3d {
  readonly group = new THREE.Group();
  private readonly olive: THREE.MeshLambertMaterial;
  private readonly black = mat(0x141516, 0.1);
  private readonly rubber = mat(0x1d1d1f, 0.1);
  private readonly alloy = mat(0xa9adaf, 0.18);
  private readonly steel = mat(0x6e7173);
  private readonly brass = mat(0xc9a24a, 0.2);
  private readonly red = mat(0xc0241c, 0.3);
  private readonly leather = mat(0x6b2f22);
  private readonly column = new THREE.Group();
  private readonly top = new THREE.Group();
  private readonly brakeLever = new THREE.Group();
  private readonly pedals: THREE.Group[] = [];
  private readonly throttleLever = new THREE.Group();
  private readonly propControl = new THREE.Group();
  private readonly mixtureLever = new THREE.Group();
  private readonly trimWheel = new THREE.Group();
  private readonly gearLever = new THREE.Group();
  private readonly canvas?: HTMLCanvasElement;
  private readonly texture?: THREE.CanvasTexture;
  private sinceDrawn = Infinity;

  constructor(id: string, ringMils: number) {
    this.group.name = 'rafCockpit';
    const hurricane = id === 'hurricane';
    this.olive = mat(hurricane ? 0x7d8266 : 0x8b8f6b, 0.16);
    if (typeof document !== 'undefined') {
      this.canvas = document.createElement('canvas');
      this.canvas.width = Math.round(SPITFIRE_PANEL.width * DIAL_PX);
      this.canvas.height = Math.round(SPITFIRE_PANEL.height * DIAL_PX);
      this.texture = new THREE.CanvasTexture(this.canvas);
      this.texture.colorSpace = THREE.SRGBColorSpace;
      this.texture.anisotropy = 4;
    }
    this.buildPanel();
    this.buildScreen(hurricane);
    this.buildSight(ringMils);
    this.buildColumn();
    this.buildPedals(hurricane);
    this.buildLeftSide();
    this.buildRightSide();
    this.buildStructure(hurricane);
    const named: [string, THREE.Object3D][] = [
      ['column', this.column], ['spade', this.top], ['pedalLeft', this.pedals[0]], ['pedalRight', this.pedals[1]],
      ['throttle', this.throttleLever], ['prop', this.propControl], ['mixture', this.mixtureLever], ['trim', this.trimWheel], ['gear', this.gearLever],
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

  /** A round rod from a to b. */
  private rod(parent: THREE.Object3D, a: [number, number, number], b: [number, number, number], r: number, material: THREE.Material) {
    const from = new THREE.Vector3(...a);
    const dir = new THREE.Vector3(...b).sub(from);
    const m = this.add(parent, new THREE.CylinderGeometry(r, r, dir.length(), 10), material);
    m.position.copy(from).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return m;
  }

  /** A disc or drum whose axis runs along x, y or z. */
  private drum(parent: THREE.Object3D, r: number, length: number, axis: 'x' | 'y' | 'z', material: THREE.Material, x: number, y: number, z: number) {
    const g = new THREE.CylinderGeometry(r, r, length, 24);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    return this.add(parent, g, material, x, y, z);
  }

  /** A group that shrinks what is put in it towards the point (x, y, z). */
  private quadrant(x: number, y: number, z: number): THREE.Group {
    const q = new THREE.Group();
    q.scale.setScalar(QUADRANT_SCALE);
    q.position.set(x, y, z).multiplyScalar(1 - QUADRANT_SCALE);
    this.group.add(q);
    return q;
  }

  // ---- parts ------------------------------------------------------------------------------------

  /** A panel-outline point (dial radii from the top centre) in metres. */
  private onPanel([dx, dy]: number[], x = PANEL_X): THREE.Vector3 {
    const s = PANEL_WIDTH / SPITFIRE_PANEL.width;
    return new THREE.Vector3(x, PANEL_TOP - dy * s, dx * s);
  }

  private buildPanel(): void {
    const s = PANEL_WIDTH / SPITFIRE_PANEL.width;
    const h = SPITFIRE_PANEL.height * s;
    const face = new THREE.MeshBasicMaterial({ color: this.texture ? 0xffffff : 0x141516, map: this.texture ?? null, alphaTest: 0.5 });
    const plane = this.add(this.group, new THREE.PlaneGeometry(PANEL_WIDTH, h), face, PANEL_X, PANEL_TOP - h / 2, 0);
    plane.name = 'panel';
    plane.rotation.y = -Math.PI / 2;
    // The padded coaming round the panel's arch, in the cockpit colour.
    const arch = SPITFIRE_PANEL.outline.slice(0, -4).map((p: number[]) => this.onPanel(p, PANEL_X - 0.015));
    this.add(this.group, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arch), 90, 0.022, 10), this.olive);
  }

  /** The armoured windscreen, its frame, the side quarter panels and the mirror. */
  private buildScreen(hurricane: boolean): void {
    const dark = mat(hurricane ? 0x4f5a32 : 0x6d7256, 0.14);
    const glass = new THREE.MeshBasicMaterial({ color: 0xcfe6ee, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide });
    const half = hurricane ? 0.15 : 0.135;
    const top = hurricane ? 0.22 : 0.2;
    for (const s of [-1, 1]) {
      this.rod(this.group, [0.66, -0.12, s * (half + 0.02)], [0.5, top, s * half * 0.85], 0.012, dark);
      this.rod(this.group, [0.6, -0.17, s * 0.39], [0.34, top + 0.07, s * 0.2], 0.022, this.olive);
      this.rod(this.group, [0.5, top, s * half * 0.85], [0.34, top + 0.07, s * 0.2], 0.012, dark);
      // Sill rails running back past the pilot.
      this.rod(this.group, [0.6, -0.17, s * 0.39], [-0.35, -0.2, s * 0.43], 0.026, this.olive);
    }
    this.rod(this.group, [0.5, top, -half * 0.85], [0.5, top, half * 0.85], 0.012, dark);
    this.rod(this.group, [0.34, top + 0.07, -0.2], [0.34, top + 0.07, 0.2], 0.022, this.olive);
    const pane = this.add(this.group, new THREE.PlaneGeometry(half * 1.9, 0.34), glass, 0.575, (top - 0.12) / 2, 0);
    pane.rotation.set(0, -Math.PI / 2, 0);
    this.box(this.group, 0.012, 0.028, 0.11, this.black, 0.34, top + 0.11, 0);
    this.rod(this.group, [0.34, top + 0.08, 0], [0.34, top + 0.1, 0], 0.005, this.black);
    // The engine cowling ahead, seen over the panel.
    const paint = mat(0x4f5a32, 0.1);
    const cowl = new THREE.CylinderGeometry(0.2, 0.4, 2.0, 24, 1, true, 0, Math.PI);
    cowl.rotateZ(-Math.PI / 2);
    cowl.rotateX(-Math.PI / 2);
    this.add(this.group, cowl, paint, 1.66, -0.55, 0);
  }

  /** The reflector sight: black body, leather crash pad, the glass in its fork with the lit ring and dot, its cable. */
  private buildSight(ringMils: number): void {
    const g = this.group;
    this.drum(g, 0.042, 0.075, 'y', this.black, 0.56, -0.115, 0);
    for (const y of [-0.135, -0.118, -0.101]) this.drum(g, 0.046, 0.008, 'y', this.rubber, 0.56, y, 0);
    this.drum(g, 0.05, 0.026, 'y', this.leather, 0.545, -0.066, 0);
    this.box(g, 0.05, 0.05, 0.04, this.black, 0.59, -0.165, 0);
    for (const s of [-1, 1]) this.rod(g, [0.55, -0.055, s * 0.047], [0.55, 0.035, s * 0.056], 0.006, this.black);
    const glass = new THREE.MeshBasicMaterial({ color: 0xbfe0ea, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
    this.add(g, new THREE.PlaneGeometry(0.1, 0.09), glass, 0.551, 0, 0).rotation.y = -Math.PI / 2;
    const light = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
    const r = 0.55 * Math.tan(ringMils / 2000);
    const sight = new THREE.Group();
    sight.position.set(0.55, 0, 0);
    sight.rotation.y = -Math.PI / 2;
    this.add(sight, new THREE.RingGeometry(r * 0.93, r, 40), light);
    this.add(sight, new THREE.CircleGeometry(0.0016, 10), light);
    for (const s of [-1, 1]) {
      this.add(sight, new THREE.PlaneGeometry(r * 0.7, 0.0012), light, s * r * 1.05, 0, 0);
      this.add(sight, new THREE.PlaneGeometry(0.0012, r * 0.45), light, 0, s * r * 1.15, 0);
    }
    g.add(sight);
    const cable = [[0.55, -0.1, -0.045], [0.55, -0.14, -0.11], [0.6, -0.22, -0.09], [0.6, -0.19, -0.02]].map((p) => new THREE.Vector3(...(p as [number, number, number])));
    this.add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cable), 24, 0.005, 6), this.rubber);
  }

  /**
   * The control column: it swings fore and aft from the floor and, above the knees, sideways; on top the spade grip with
   * its wrapped ring, gun button and brake lever.
   */
  private buildColumn(): void {
    const x = 0.34;
    this.column.position.set(x, FLOOR + 0.06, 0);
    this.drum(this.group, 0.035, 0.14, 'z', this.steel, x, FLOOR + 0.06, 0);
    for (const s of [-1, 1]) this.box(this.group, 0.07, 0.08, 0.018, this.steel, x, FLOOR + 0.035, s * 0.08);
    this.rod(this.column, [0, 0, 0], [0, 0.27, 0], 0.032, this.alloy);
    this.rod(this.column, [0.045, 0, 0], [0.04, 0.24, 0], 0.008, this.steel);
    this.drum(this.column, 0.04, 0.07, 'x', this.steel, 0, 0.29, 0);
    this.top.position.set(0, 0.29, 0);
    this.rod(this.top, [0, 0, 0], [0, 0.1, 0], 0.028, this.alloy);
    const ringY = 0.195;
    const ring = new THREE.TorusGeometry(0.075, 0.019, 12, 40);
    ring.rotateY(Math.PI / 2);
    this.add(this.top, ring, this.rubber, 0, ringY, 0);
    // The wrapping's ridges round the ring.
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2;
      const wrap = new THREE.TorusGeometry(0.0195, 0.0025, 6, 14);
      wrap.rotateY(Math.PI / 2);
      wrap.rotateX(-a);
      this.add(this.top, wrap, this.black, 0, ringY + 0.075 * Math.sin(a), 0.075 * Math.cos(a));
    }
    this.rod(this.top, [0, 0.09, 0], [0, ringY - 0.075, 0], 0.022, this.alloy);
    this.rod(this.top, [0, ringY - 0.07, 0], [0, ringY, -0.07], 0.009, this.alloy);
    this.drum(this.top, 0.026, 0.038, 'x', this.alloy, -0.008, ringY + 0.045, -0.06);
    this.drum(this.top, 0.017, 0.012, 'x', this.brass, -0.032, ringY + 0.045, -0.06);
    this.brakeLever.position.set(0.02, ringY + 0.07, -0.02);
    this.rod(this.brakeLever, [0, 0, 0], [0.02, -0.02, 0.07], 0.006, this.steel);
    this.rod(this.brakeLever, [0.02, -0.02, 0.07], [0.02, -0.11, 0.075], 0.006, this.steel);
    this.top.add(this.brakeLever);
    const lead = [[-0.02, ringY - 0.06, -0.03], [-0.03, 0.04, -0.045], [-0.02, -0.12, -0.04]].map((p) => new THREE.Vector3(...(p as [number, number, number])));
    this.add(this.top, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lead), 16, 0.006, 6), this.rubber);
    this.column.add(this.top);
    this.group.add(this.column);
  }

  /** Rudder pedals: ridged alloy foot plates on their arms; the Hurricane's on a rudder bar with a star wheel. */
  private buildPedals(hurricane: boolean): void {
    for (const s of [-1, 1]) {
      const pedal = new THREE.Group();
      pedal.position.set(0.72, -0.8, s * 0.19);
      this.box(pedal, 0.025, 0.13, 0.13, this.alloy, 0, 0, 0);
      for (let k = -2; k <= 2; k++) this.box(pedal, 0.012, 0.01, 0.135, this.steel, -0.017, k * 0.027, 0);
      for (const e of [-1, 1]) this.box(pedal, 0.04, 0.15, 0.014, this.alloy, -0.008, 0, e * 0.07);
      this.rod(pedal, [0.01, -0.05, 0], [0.09, -0.14, 0], 0.014, this.steel);
      this.pedals.push(pedal);
      this.group.add(pedal);
    }
    if (hurricane) {
      this.rod(this.group, [0.8, -0.93, -0.24], [0.8, -0.93, 0.24], 0.018, this.steel);
      this.drum(this.group, 0.045, 0.016, 'x', this.black, 0.76, -0.88, 0);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        this.rod(this.group, [0.75, -0.88, 0], [0.75, -0.88 + 0.065 * Math.sin(a), 0.065 * Math.cos(a)], 0.006, this.black);
      }
    } else {
      this.rod(this.group, [0.81, -0.94, -0.19], [0.81, -0.94, 0.19], 0.014, this.steel);
    }
  }

  /** A lettered plate: white capitals on a coloured ground. Plain colour where there is no canvas (tests). */
  private plate(w: number, h: number, ground: string, lines: [string, number, number, number][], round = false): THREE.Mesh {
    let map: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = Math.round((256 * h) / w);
      const g = canvas.getContext('2d')!;
      g.fillStyle = ground;
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.fillStyle = '#f1eee2';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const [text, x, y, size] of lines) {
        g.font = `bold ${size}px sans-serif`;
        g.fillText(text, x * canvas.width, y * canvas.height);
      }
      map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
    }
    const geometry = round ? new THREE.CircleGeometry(w / 2, 40) : new THREE.PlaneGeometry(w, h);
    const material = new THREE.MeshBasicMaterial({ color: map ? 0xffffff : ground, map, side: THREE.DoubleSide });
    return new THREE.Mesh(geometry, material);
  }

  /**
   * Port side, from a photograph of a Spitfire's throttle quadrant. Three levers: mixture (inside, next to the wall,
   * red knob), throttle and boost (centre, black grip) and propeller control (outside, black), all forward for
   * rich, +12 lb and fine pitch; the boost cut-out's plate ahead of them; the elevator trim wheel below.
   */
  private buildLeftSide(): void {
    const g = this.group;
    const wall = -0.43;
    const pivot = { x: 0.37, y: -0.4 };
    const q = this.quadrant(pivot.x, pivot.y, wall);
    const grey = mat(0x7f8a70, 0.18);
    // The quadrant's housing on the wall, with the plates the levers run between.
    this.box(q, 0.2, 0.09, 0.03, grey, pivot.x, pivot.y - 0.01, wall + 0.02);
    for (const z of [-0.393, -0.366, -0.33]) {
      this.box(q, 0.12, 0.075, 0.005, grey, pivot.x - 0.01, pivot.y + 0.02, z);
      this.drum(q, 0.006, 0.008, 'z', this.steel, pivot.x - 0.06, pivot.y + 0.045, z);
    }
    this.box(q, 0.05, 0.05, 0.1, this.black, pivot.x + 0.02, pivot.y - 0.02, -0.35);
    const flat = (group: THREE.Group, z: number, length: number) => {
      group.position.set(pivot.x, pivot.y, z);
      this.box(group, 0.02, length, 0.007, this.alloy, 0, length / 2, 0);
      q.add(group);
    };
    flat(this.mixtureLever, -0.38, 0.145);
    this.add(this.mixtureLever, new THREE.SphereGeometry(0.022, 18, 14), this.red, 0, 0.16, 0);
    flat(this.throttleLever, -0.348, 0.16);
    this.drum(this.throttleLever, 0.021, 0.058, 'z', this.black, 0, 0.175, 0.006);
    this.add(this.throttleLever, new THREE.SphereGeometry(0.021, 16, 12), this.black, 0, 0.175, 0.035);
    // Propeller control: a cranked black lever on a friction hub.
    this.propControl.position.set(pivot.x, pivot.y, -0.292);
    const crank = [[0, 0, 0], [0.026, 0.055, 0], [0.006, 0.12, 0], [0, 0.18, 0]].map((p) => new THREE.Vector3(...(p as [number, number, number])));
    this.add(this.propControl, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(crank), 30, 0.01, 10), this.black);
    this.drum(this.propControl, 0.019, 0.042, 'y', this.black, 0, 0.19, 0);
    this.add(this.propControl, new THREE.SphereGeometry(0.019, 16, 10), this.black, 0, 0.211, 0);
    q.add(this.propControl);
    this.drum(q, 0.046, 0.022, 'z', this.black, pivot.x, pivot.y, -0.309);
    this.add(q, new THREE.TorusGeometry(0.032, 0.007, 10, 32), this.rubber, pivot.x, pivot.y, -0.276);
    this.drum(q, 0.015, 0.05, 'z', this.brass, pivot.x, pivot.y, -0.29);
    // The automatic boost cut-out's red plate on the wall.
    const plate = this.plate(0.068, 0.088, '#b4211b', [['AUTOMATIC', 0.5, 0.3, 40], ['BOOST', 0.5, 0.52, 46], ['CUT-OUT', 0.5, 0.74, 44]]);
    plate.position.set(0.52, -0.33, wall + 0.014);
    q.add(plate);
    // Elevator trim hand wheel, black with a knurled rim.
    this.trimWheel.position.set(0.19, -0.53, -0.385);
    this.add(this.trimWheel, new THREE.TorusGeometry(0.082, 0.012, 10, 36), this.black);
    this.drum(this.trimWheel, 0.08, 0.012, 'z', this.rubber, 0, 0, -0.008);
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      this.drum(this.trimWheel, 0.009, 0.034, 'z', this.black, 0.093 * Math.cos(a), 0.093 * Math.sin(a), 0);
    }
    this.drum(this.trimWheel, 0.022, 0.035, 'z', this.alloy, 0, 0, 0);
    g.add(this.trimWheel);
  }

  /**
   * Starboard side, from a photograph of a Spitfire's cockpit: the round black undercarriage quadrant marked CHASSIS,
   * with its one lever: back for wheels down, forward for up.
   */
  private buildRightSide(): void {
    const x = 0.36;
    const y = -0.4;
    const q = this.quadrant(x, y, 0.43);
    this.box(q, 0.12, 0.11, 0.05, this.black, x + 0.04, y, 0.405);
    this.drum(q, 0.082, 0.05, 'z', this.black, x, y, 0.375);
    this.add(q, new THREE.TorusGeometry(0.078, 0.007, 10, 40), this.rubber, x, y, 0.349);
    // The face looks to port, so the canvas's left is forward.
    const face = this.plate(0.148, 0.148, '#141516', [
      ['UP', 0.28, 0.24, 40], ['\u25C0', 0.13, 0.36, 30], ['CHASSIS', 0.5, 0.4, 36], ['DOWN', 0.7, 0.76, 34], ['\u25B6', 0.86, 0.62, 30],
    ], true);
    face.position.set(x, y, 0.3488);
    face.rotation.y = Math.PI;
    q.add(face);
    this.drum(q, 0.022, 0.02, 'z', this.alloy, x, y, 0.34);
    this.gearLever.position.set(x, y, 0.325);
    this.rod(this.gearLever, [0, 0, 0], [0, -0.135, 0], 0.01, this.alloy);
    this.add(this.gearLever, new THREE.SphereGeometry(0.026, 18, 14), this.black, 0, -0.145, 0);
    this.drum(this.gearLever, 0.013, 0.014, 'z', this.steel, 0, 0, -0.006);
    q.add(this.gearLever);
  }

  /** Floor, walls, seat and armour. The Hurricane has no floor: its tube frame shows. */
  private buildStructure(hurricane: boolean): void {
    const g = this.group;
    for (const s of [-1, 1]) {
      this.box(g, 1.39, 0.8, 0.012, this.olive, 0.235, -0.6, s * 0.43);
      for (const x of [-0.3, 0.02, 0.34, 0.66]) this.rod(g, [x, -0.2, s * 0.415], [x, FLOOR, s * 0.415], 0.012, hurricane ? this.alloy : this.olive);
      for (const y of [-0.62, -0.84]) this.rod(g, [-0.4, y, s * 0.415], [0.75, y, s * 0.415], 0.011, hurricane ? this.alloy : this.olive);
      if (hurricane) {
        this.rod(g, [-0.3, -0.2, s * 0.41], [0.02, FLOOR, s * 0.41], 0.012, this.alloy);
        this.rod(g, [0.34, -0.2, s * 0.41], [0.66, FLOOR, s * 0.41], 0.012, this.alloy);
      }
    }
    if (hurricane) {
      for (const x of [-0.2, 0.34, 0.8]) this.rod(g, [x, FLOOR, -0.42], [x, FLOOR, 0.42], 0.016, this.alloy);
      this.rod(g, [-0.2, FLOOR, -0.42], [0.8, FLOOR, 0.42], 0.01, this.steel);
      this.box(g, 1.39, 0.01, 0.86, mat(0x23261f, 0.1), 0.235, FLOOR - 0.12, 0);
    } else {
      this.box(g, 1.39, 0.012, 0.86, mat(0x45474a, 0.1), 0.235, FLOOR, 0);
    }
    this.box(g, 0.012, 0.5, 0.86, mat(hurricane ? 0x2a2c26 : 0x353829, 0.1), 0.92, -0.75, 0);
    this.box(g, 0.34, 0.05, 0.4, this.leather, -0.07, -0.72, 0);
    this.box(g, 0.05, 0.5, 0.42, this.olive, -0.28, -0.5, 0);
    this.box(g, 0.012, 0.36, 0.34, this.olive, -0.33, -0.12, 0);
  }

  // ---- every frame ------------------------------------------------------------------------------

  /** Move the controls and, several times a second, redraw the instruments. `sim` is the Battle of Britain view. */
  update(c: CockpitState, sim: unknown, dt: number): void {
    this.column.rotation.z = c.elevator * 0.2; // stick back: top towards the pilot
    this.top.rotation.x = c.aileron * 0.35; // stick right: top to starboard
    this.pedals[0].position.x = 0.72 - c.rudder * 0.07;
    this.pedals[1].position.x = 0.72 + c.rudder * 0.07;
    this.brakeLever.rotation.x = c.brake * 0.35;
    // Forward is a negative turn. The last of the throttle lever's travel is the +12 lb range, reached with boost on.
    const lever = (position: number) => 0.6 - position * 1.2;
    this.throttleLever.rotation.z = lever(c.throttle * (c.boost ? 1 : 0.82));
    this.propControl.rotation.z = lever(c.propLever); // forward for fine pitch, high rpm
    this.mixtureLever.rotation.z = lever(c.mixtureCutOff ? 0 : 1); // forward full rich, back idle cut-off
    this.trimWheel.rotation.z = c.trim * 3; // nose up: the top rolls aft
    this.gearLever.rotation.z = c.gearDown ? -0.6 : 0.6; // the knob hangs below: aft for down, forward for up
    this.sinceDrawn += dt;
    if (this.sinceDrawn >= 1 / 20) this.draw(sim);
  }

  private draw(sim: unknown): void {
    const g = this.canvas?.getContext('2d');
    if (!g || !this.texture || !this.canvas) return;
    this.sinceDrawn = 0;
    const { width, height } = this.canvas;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, width, height);
    g.save();
    g.beginPath();
    SPITFIRE_PANEL.outline.forEach(([x, y]: number[], i: number) => g[i ? 'lineTo' : 'moveTo'](width / 2 + x * DIAL_PX, y * DIAL_PX));
    g.closePath();
    g.clip();
    g.fillStyle = '#17181a';
    g.fillRect(0, 0, width, height);
    rafPanel(g, width / 2, 0, DIAL_PX, instrumentReadings(sim as never));
    g.restore();
    this.texture.needsUpdate = true;
  }
}
