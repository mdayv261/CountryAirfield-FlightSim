import * as THREE from 'three';
import { GRAVITY } from '../core/constants';
import type { PoweredAircraft } from './PoweredAircraft';

// Crash rules. The airframe is broken by either
//  - a heavy landing: the ground pushing back on the wheels with more than 3 G, or
//  - hitting something: any part of the aircraft striking the ground, a tree, a building
//    or another aircraft.
// G in flight (aerobatics) does not count: only what the ground does to the gear.

export const CRASH = {
  /** Ground reaction, in multiples of the aircraft's weight, that breaks it. */
  landingG: 3,
  /** The reaction is averaged over about this long, so a single physics step cannot trigger it, s. */
  smoothing_s: 0.03,
  /** No landing check this soon after being placed on the ground, s. */
  grace_s: 1.5,
  /** Spacing of the points sampled over the airframe, m. */
  spacing_m: 0.6,
  /** A point this far above the lowest point (the wheels) counts as airframe, not undercarriage, m. */
  gearHeight_m: 0.5,
  /** How far airframe must go below ground to count as striking it, m. */
  strikeDepth_m: 0.2,
};

export type CrashReason = 'Heavy landing' | 'Hit the ground' | 'Hit a tree' | 'Hit a building' | 'Collided with an aircraft';

/** Points spread over every surface of a model, in body axes (at most one per spacing-sized cell). */
export function sampleHull(root: THREE.Object3D, spacing = CRASH.spacing_m): THREE.Vector3[] {
  const cells = new Map<string, THREE.Vector3>();
  const add = (p: THREE.Vector3) => {
    const key = `${Math.round(p.x / spacing)},${Math.round(p.y / spacing)},${Math.round(p.z / spacing)}`;
    if (!cells.has(key)) cells.set(key, p.clone());
  };
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const m = new THREE.Matrix4();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    // Undercarriage that stands well above the main wheels (a fighter's tailwheel) is for the gear to carry.
    if (o.userData.undercarriage) return;
    const material = o.material as THREE.Material;
    if (material.transparent) return; // the propeller's blur disc is not solid
    const position = o.geometry.getAttribute('position');
    const index = o.geometry.index;
    m.multiplyMatrices(toRoot, o.matrixWorld);
    const count = index ? index.count : position.count;
    for (let i = 0; i + 2 < count; i += 3) {
      for (const [v, k] of [[a, i], [b, i + 1], [c, i + 2]] as const) v.fromBufferAttribute(position, index ? index.getX(k) : k).applyMatrix4(m);
      const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / spacing));
      for (let u = 0; u <= n; u++)
        for (let w = 0; w <= n - u; w++) add(p.copy(a).multiplyScalar(1 - (u + w) / n).addScaledVector(b, u / n).addScaledVector(c, w / n));
    }
  });
  return [...cells.values()];
}

/** A building, as a box standing on the ground. */
export interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}
/** A tree, as an upright cylinder: canopy radius and height above its foot. */
export interface Pole {
  x: number;
  z: number;
  y: number;
  radius: number;
  height: number;
}

/**
 * Another aircraft: where it is, and which small cells of its own body are solid. Each surface
 * cell also fills its neighbours: two thin wings tested as scattered points would otherwise
 * often slip between each other's points.
 */
export class Solid {
  private readonly cells = new Set<string>();
  readonly radius: number;
  private readonly inverse = new THREE.Quaternion();
  private readonly local = new THREE.Vector3();
  constructor(
    hull: THREE.Vector3[],
    readonly position: THREE.Vector3,
    readonly quaternion: THREE.Quaternion,
  ) {
    const step = new THREE.Vector3();
    for (const p of hull)
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (let k = -1; k <= 1; k++) this.cells.add(this.key(step.set(i, j, k).multiplyScalar(CRASH.spacing_m).add(p)));
    this.radius = Math.max(...hull.map((p) => p.length())) + 2 * CRASH.spacing_m;
  }
  private key(p: THREE.Vector3): string {
    const s = CRASH.spacing_m;
    return `${Math.round(p.x / s)},${Math.round(p.y / s)},${Math.round(p.z / s)}`;
  }
  contains(world: THREE.Vector3): boolean {
    this.local.copy(world).sub(this.position);
    if (this.local.lengthSq() > this.radius * this.radius) return false;
    this.local.applyQuaternion(this.inverse.copy(this.quaternion).invert());
    return this.cells.has(this.key(this.local));
  }
}

const TREE_CELL_M = 20;

export class Obstacles {
  private readonly poles = new Map<string, Pole[]>();
  constructor(
    readonly boxes: Box[] = [],
    poles: Pole[] = [],
    readonly aircraft: Solid[] = [],
  ) {
    for (const t of poles) {
      const key = `${Math.floor(t.x / TREE_CELL_M)},${Math.floor(t.z / TREE_CELL_M)}`;
      const list = this.poles.get(key);
      if (list) list.push(t);
      else this.poles.set(key, [t]);
    }
  }

  private nearby: Box[] | null = null;
  /** The aircraft the last collision was with, so that it can be broken too. */
  struck: Solid | null = null;

  /** Narrow the buildings to those within reach of a point, ahead of testing many points near it. */
  focus(centre: THREE.Vector3, reach: number): void {
    this.nearby = this.boxes.filter((b) => centre.x + reach >= b.minX && centre.x - reach <= b.maxX && centre.z + reach >= b.minZ && centre.z - reach <= b.maxZ);
  }

  /** What a point in the world is inside, if anything. */
  hit(p: THREE.Vector3): CrashReason | null {
    for (const b of this.nearby ?? this.boxes) if (p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ && p.y <= b.height) return 'Hit a building';
    const cx = Math.floor(p.x / TREE_CELL_M);
    const cz = Math.floor(p.z / TREE_CELL_M);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const t of this.poles.get(`${cx + i},${cz + j}`) ?? [])
          if (p.y >= t.y && p.y <= t.y + t.height && (p.x - t.x) ** 2 + (p.z - t.z) ** 2 <= t.radius ** 2) return 'Hit a tree';
    for (const a of this.aircraft)
      if (a.contains(p)) {
        this.struck = a;
        return 'Collided with an aircraft';
      }
    return null;
  }

  unfocus(): void {
    this.nearby = null;
  }
}

/** Watches one aircraft. Call update() after every physics step. */
export class CrashDetector {
  /** Smoothed ground reaction, G, and the largest since reset. */
  landingG = 0;
  peakG = 0;
  private age = 0;
  private readonly p = new THREE.Vector3();
  private readonly lowest: number;
  private readonly reach: number;

  constructor(
    private readonly hull: THREE.Vector3[],
    private readonly groundAt: (x: number, z: number) => number,
    private readonly obstacles: Obstacles,
  ) {
    this.lowest = Math.min(...hull.map((q) => q.y));
    this.reach = Math.max(...hull.map((q) => q.length())) + 1;
  }

  reset(): void {
    this.landingG = this.peakG = this.age = 0;
  }

  update(ac: PoweredAircraft, dt: number): CrashReason | null {
    this.age += dt;
    let force = 0;
    for (const s of ac.gear.states) force += s.normalForce;
    this.landingG += (force / (ac.body.mass * GRAVITY) - this.landingG) * Math.min(1, dt / CRASH.smoothing_s);
    if (this.age > CRASH.grace_s) {
      this.peakG = Math.max(this.peakG, this.landingG);
      if (this.landingG > CRASH.landingG) return 'Heavy landing';
    }
    this.obstacles.struck = null;
    this.obstacles.focus(ac.body.position, this.reach);
    for (const q of this.hull) {
      ac.body.pointToWorld(q, this.p);
      if (q.y > this.lowest + CRASH.gearHeight_m && this.p.y < this.groundAt(this.p.x, this.p.z) - CRASH.strikeDepth_m) return 'Hit the ground';
      const hit = this.obstacles.hit(this.p);
      if (hit) {
        this.obstacles.unfocus();
        return hit;
      }
    }
    this.obstacles.unfocus();
    return null;
  }
}
