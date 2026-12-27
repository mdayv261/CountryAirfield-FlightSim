import { getRegion } from '../world/region';
import { onSealedRunway, regionPavement } from '../world/regionAirfields';
import { APRONS, DAM, HELIPAD_RECT, RUNWAYS, TAXIWAYS, type GroundRect, type Segment } from '../world/layout';

export type SurfaceType = 'asphalt' | 'gravel' | 'grass' | 'water';

export interface SurfaceProperties {
  /**
   * Peak tyre-to-ground friction coefficient: the most sideways or braking force a
   * tyre can make, as a fraction of the load on it (CLAUDE.md: gravel 0.6, grass 0.4).
   */
  mu: number;
  /** Rolling resistance as a fraction of wheel load (free-rolling wheel, no brake). */
  rolling: number;
}

/**
 * Ground friction data. Rolling resistance: small tyres on loose gravel ~0.04;
 * mown grass is draggier, ~0.07. Water (the dam) is treated as very soft and
 * draggy so anything that ends up in it stops quickly.
 */
export const SURFACES: Record<SurfaceType, SurfaceProperties> = {
  asphalt: { mu: 0.8, rolling: 0.02 },
  gravel: { mu: 0.6, rolling: 0.04 },
  grass: { mu: 0.4, rolling: 0.07 },
  water: { mu: 0.3, rolling: 0.5 },
};

const inside = (r: GroundRect, x: number, z: number) =>
  Math.abs(x - r.cx) <= r.sizeX / 2 && Math.abs(z - r.cz) <= r.sizeZ / 2;

function onSegment(s: Segment, x: number, z: number): boolean {
  const dx = s.x1 - s.x0;
  const dz = s.z1 - s.z0;
  const t = Math.max(0, Math.min(1, ((x - s.x0) * dx + (z - s.z0) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - s.x0 - t * dx, z - s.z0 - t * dz) <= s.width / 2;
}

/**
 * Surface type under a world point. Asphalt: runway 17/35 and the helipad. Gravel: the shoulders of
 * 17/35, taxiways and aprons (surface assumed). Water: the dam. Else grass, including runway 08/26.
 */
export function surfaceAt(x: number, z: number): SurfaceType {
  if (inside(RUNWAYS.pavement, x, z) || inside(HELIPAD_RECT, x, z) || onSealedRunway(x, z)) return 'asphalt';
  // Shoulders are gravel, except where the grass of 08/26 is laid across the western one.
  if (RUNWAYS.shoulders.some((s) => inside(s, x, z)) && !inside(RUNWAYS.cross, x, z)) return 'gravel';
  if (APRONS.some((a) => inside(a, x, z)) || TAXIWAYS.some((t) => onSegment(t, x, z))) return 'gravel';
  if (Math.hypot(x - DAM.cx, z - DAM.cz) < DAM.radius * 0.9) return 'water';
  if (getRegion()?.water(x, z)) return 'water';
  return regionPavement(x, z) ?? 'grass';
}
