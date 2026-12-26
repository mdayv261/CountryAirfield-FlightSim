// The real country for 60 km around Tyabb: ground heights and water.
// Built by scripts/build-region.mjs from (c) Geoscience Australia 1 second SRTM DEM (CC BY 4.0)
// and (c) OpenStreetMap contributors (coastline and lakes).
import { FIELD_ELEVATION_M } from '../core/constants';
import { smoothstep } from './noise';
import { levelForAirfields } from './regionAirfields';
import { toSim } from './tyabb';

export const WIDE = { half: 60000, cell: 100 };
export const INNER = { half: 3000, cell: 15 };
/** The fine inner heights blend into the wide ones over this distance inside its edge, m. */
const SEAM = 300;

export function lonLatToSim(lon: number, lat: number): [number, number] {
  const kx = 111320 * Math.cos((-38.2668 * Math.PI) / 180);
  return toSim([(lon - 145.1795) * kx, (-38.2668 - lat) * 110950]);
}

class Grid {
  readonly n: number;
  constructor(readonly half: number, readonly cell: number, private readonly dm: Int16Array, private readonly wet: Uint8Array) {
    this.n = Math.round((2 * half) / cell) + 1;
  }

  /** Height above sea level, m, on the same triangle split as the drawn terrain. */
  height(x: number, z: number): number {
    const gx = (x + this.half) / this.cell;
    const gz = (z + this.half) / this.cell;
    if (gx < 0 || gz < 0 || gx > this.n - 1 || gz > this.n - 1) return 0;
    const i = Math.min(Math.floor(gx), this.n - 2);
    const j = Math.min(Math.floor(gz), this.n - 2);
    const fx = gx - i;
    const fz = gz - j;
    const k = j * this.n + i;
    const h = (o: number) => {
      // Sea cells sit exactly at sea level (the elevation model is noisy there).
      const v = this.dm[k + o];
      return this.wet[k + o] && v < 20 ? 0 : v / 10;
    };
    if (fx + fz <= 1) return h(0) + (h(1) - h(0)) * fx + (h(this.n) - h(0)) * fz;
    return h(this.n + 1) + (h(this.n) - h(this.n + 1)) * (1 - fx) + (h(1) - h(this.n + 1)) * (1 - fz);
  }

  water(x: number, z: number): boolean {
    const i = Math.round((x + this.half) / this.cell);
    const j = Math.round((z + this.half) / this.cell);
    return i >= 0 && j >= 0 && i < this.n && j < this.n && this.wet[j * this.n + i] === 1;
  }
}

export class Region {
  private readonly wide: Grid;
  private readonly inner: Grid;

  constructor(data: ArrayBuffer) {
    let offset = 0;
    const read = ({ half, cell }: { half: number; cell: number }) => {
      const count = (Math.round((2 * half) / cell) + 1) ** 2;
      const dm = new Int16Array(data.slice(offset, offset + 2 * count));
      const wet = new Uint8Array(data, offset + 2 * count, count);
      offset += 3 * count;
      return new Grid(half, cell, dm, wet);
    };
    this.wide = read(WIDE);
    this.inner = read(INNER);
    if (offset !== data.byteLength) throw new Error('terrain.bin has the wrong size');
  }

  /** Ground height relative to the aerodrome (y in the sim), m. */
  height(x: number, z: number): number {
    const inside = INNER.half - Math.max(Math.abs(x), Math.abs(z));
    let h = this.wide.height(x, z);
    if (inside > 0) h += (this.inner.height(x, z) - h) * smoothstep(0, SEAM, inside);
    // Level the other airfields (never raising the sea).
    return this.water(x, z) ? h - FIELD_ELEVATION_M : levelForAirfields(x, z, h - FIELD_ELEVATION_M);
  }

  water(x: number, z: number): boolean {
    const inside = Math.max(Math.abs(x), Math.abs(z)) < INNER.half;
    return (inside ? this.inner : this.wide).water(x, z);
  }
}

let current: Region | null = null;
/** The loaded region, or null (the small made-up countryside is used instead). */
export const getRegion = () => current;
export const setRegion = (region: Region | null) => {
  current = region;
};

/** Fetch the region file. Returns null if it is missing, so the game still starts. */
export async function loadRegion(url: string): Promise<Region | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status}`);
    return new Region(await res.arrayBuffer());
  } catch (e) {
    console.warn('Region terrain not loaded:', e);
    return null;
  }
}
