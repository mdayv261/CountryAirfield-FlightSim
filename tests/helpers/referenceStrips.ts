// Reference test strips for the flight models: 600 m gravel and grass, side by side and
// north-south. Performance targets are measured on these, independent of the game's airfield.
import type { SurfaceType } from '../../src/physics/surfaces';

export const RUNWAYS = {
  length: 600,
  gravel: { cx: 0, cz: 0, sizeX: 18, sizeZ: 600 },
  grass: { cx: 30, cz: 0, sizeX: 30, sizeZ: 600 },
};

export function surfaceAt(x: number, z: number): SurfaceType {
  return Math.abs(x) <= 9 && Math.abs(z) <= 300 ? 'gravel' : 'grass';
}
