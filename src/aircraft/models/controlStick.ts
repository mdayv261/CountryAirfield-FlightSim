import * as THREE from 'three';

// The pilot's control stick: a black textured pistol grip with a rounded cap, one button on
// top, on a straight olive-green tube.

/** Pivot to the top of the grip, m. */
export const STICK_LENGTH_M = 0.2;
/** Lean at full stick (fore-aft and sideways) and twist at full rudder, degrees. */
export const STICK_LEAN_DEG = 14;
export const STICK_TWIST_DEG = 25;

const DEG = Math.PI / 180;

const paint = (colour: number) => new THREE.MeshLambertMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.35 });

/** Rows of small raised dots, like the moulded grip surface. */
function gripTexture(): THREE.DataTexture {
  const n = 8;
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dot = Math.hypot(x - 3.5, y - 3.5) < 2.6;
      px.set(dot ? [92, 95, 102, 255] : [24, 25, 29, 255], (y * n + x) * 4);
    }
  const t = new THREE.DataTexture(px, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(16, 12);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** A shape spun about the vertical from [radius, height] pairs. */
const turned = (profile: [number, number][]) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 28);

export class ControlStick {
  /** Stays put: the boot the stick comes out of. */
  readonly object = new THREE.Group();
  /** Leans with pitch and roll. */
  readonly lean = new THREE.Group();
  /** Turns with the rudder (the stick's twist). */
  readonly grip = new THREE.Group();

  constructor() {
    const black = paint(0x202227);
    const olive = paint(0x74823a);
    const knurled = new THREE.MeshLambertMaterial({ map: gripTexture(), emissive: 0x141518 });
    const add = (to: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geometry, material);
      m.position.set(x, y, z);
      to.add(m);
      return m;
    };
    const top = STICK_LENGTH_M;

    // Straight tube from the floor up into the foot of the grip.
    add(this.object, new THREE.CylinderGeometry(0.017, 0.022, 0.03, 16), olive, 0, 0.012, 0);
    add(this.lean, new THREE.CylinderGeometry(0.0105, 0.0105, top - 0.1, 14), olive, 0, (top - 0.1) / 2, 0);

    // Grip: swelling in the middle, deeper fore-and-aft than it is wide.
    const body = add(this.grip, turned([[0, 0], [0.013, 0], [0.0175, 0.006], [0.0185, 0.03], [0.0165, 0.055], [0.0158, 0.078], [0.017, 0.092]]), knurled, 0, top - 0.11, 0);
    body.scale.set(1, 1, 1.18);
    // Rounded cap, a little wider than the grip and tipped towards the pilot.
    const cap = add(this.grip, turned([[0, 0], [0.018, 0], [0.0225, 0.006], [0.023, 0.014], [0.0205, 0.022], [0.012, 0.026], [0, 0.027]]), black, 0, top - 0.022, 0.001);
    cap.scale.set(1, 1, 1.15);
    cap.rotation.x = 0.22;
    // The one button, on a collar on top of the cap.
    add(this.grip, new THREE.CylinderGeometry(0.0072, 0.008, 0.005, 20), black, 0, top + 0.006, 0.006);
    add(this.grip, new THREE.SphereGeometry(0.0052, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), paint(0x3a3d44), 0, top + 0.0085, 0.006);
    this.lean.add(this.grip);
    this.object.add(this.lean);
  }

  /** @param pitch +1 stick right back; @param roll +1 full right; @param yaw +1 twisted right */
  set(pitch: number, roll: number, yaw: number): void {
    this.lean.rotation.x = pitch * STICK_LEAN_DEG * DEG; // back: the top comes towards the pilot
    this.lean.rotation.z = -roll * STICK_LEAN_DEG * DEG;
    this.grip.rotation.y = -yaw * STICK_TWIST_DEG * DEG;
  }
}
