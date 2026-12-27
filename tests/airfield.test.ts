import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { surfaceAt } from '../src/physics/surfaces';
import { conePositions, createAirfield, gablePositions } from '../src/world/airfield';
import { createBuildings } from '../src/world/buildings';
import { APRONS, APRON_SPAWN, HELIPAD_RECT, RUNWAYS, TAXIWAYS, type GroundRect } from '../src/world/layout';
import { toSim } from '../src/world/tyabb';

const airfield = createAirfield();
const box = (name: string) => new THREE.Box3().setFromObject(airfield.getObjectByName(name)!);

describe('Tyabb runways', () => {
  it('17/35 is 1000 m between thresholds, 10 m wide, along Z', () => {
    expect(RUNWAYS.length).toBe(1000);
    const b = box('runway-sealed');
    expect(b.max.x - b.min.x).toBeCloseTo(10, 3);
    expect(b.min.z).toBeLessThan(-500);
    expect(b.max.z).toBeGreaterThan(500);
  });

  it('the mapped centreline lies on x = 0', () => {
    for (const p of [[19, -571], [13, -172], [3, 556]] as const) expect(Math.abs(toSim(p)[0])).toBeLessThan(1);
  });

  it('08/26 is a 617 m grass strip running west from 17/35, north of mid-field', () => {
    const b = box('runway-grass');
    expect(b.max.x - b.min.x).toBeCloseTo(617, 3);
    expect(b.max.x).toBeCloseTo(-5, 3);
    expect(RUNWAYS.cross.cz).toBeLessThan(0);
  });

  it('has an 18 m grass runway along the western shoulder of the sealed one', () => {
    const b = box('runway-grass-west');
    expect(b.max.x).toBeCloseTo(box('runway-sealed').min.x - 3, 3);
    expect(b.max.x - b.min.x).toBeCloseTo(18, 3);
    expect(surfaceAt(RUNWAYS.side.cx, 0)).toBe('grass');
    expect(surfaceAt(RUNWAYS.side.cx + 9, 0)).toBe('gravel'); // western shoulder
    expect(RUNWAYS.main.sizeX).toBe(10);
    expect(surfaceAt(4.5, 0)).toBe('asphalt');
    expect(surfaceAt(6.5, 0)).toBe('gravel'); // eastern shoulder
    expect(surfaceAt(9, 0)).toBe('grass');
  });

  it('has cones and threshold markers', () => {
    expect(conePositions().length).toBeGreaterThan(60);
    expect(gablePositions()).toHaveLength(12);
  });

  it('keeps every cone 5 m clear of all runway edges', () => {
    for (const p of conePositions()) {
      for (const r of [RUNWAYS.main, RUNWAYS.side, RUNWAYS.cross]) {
        const dx = Math.max(0, Math.abs(p.x - r.cx) - r.sizeX / 2);
        const dz = Math.max(0, Math.abs(p.z - r.cz) - r.sizeZ / 2);
        expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(5 - 1e-6);
      }
    }
  });

  it('the apron start is on the main apron', () => {
    expect(surfaceAt(APRON_SPAWN.x, APRON_SPAWN.z)).toBe('gravel');
  });
});

describe('buildings', () => {
  const { footprints } = createBuildings();

  it('has the mapped hangars and the clubhouse, with no control tower (Tyabb has none)', () => {
    expect(footprints.filter((f) => f.name.startsWith('hangar'))).toHaveLength(22);
    expect(footprints.some((f) => f.name === 'clubhouse')).toBe(true);
    expect(footprints.some((f) => f.name === 'tower')).toBe(false);
  });

  it('keeps buildings off the runways, aprons, helipad and taxiway centrelines', () => {
    const rects: GroundRect[] = [RUNWAYS.pavement, RUNWAYS.cross, HELIPAD_RECT, ...APRONS];
    for (const f of footprints) {
      for (const r of rects) {
        const clearX = f.maxX <= r.cx - r.sizeX / 2 || f.minX >= r.cx + r.sizeX / 2;
        const clearZ = f.maxZ <= r.cz - r.sizeZ / 2 || f.minZ >= r.cz + r.sizeZ / 2;
        expect(clearX || clearZ, `${f.name} on pavement at ${r.cx.toFixed(0)},${r.cz.toFixed(0)}`).toBe(true);
      }
      for (const t of TAXIWAYS) {
        for (let s = 0; s <= 1; s += 0.02) {
          const x = t.x0 + (t.x1 - t.x0) * s;
          const z = t.z0 + (t.z1 - t.z0) * s;
          expect(x > f.minX && x < f.maxX && z > f.minZ && z < f.maxZ, `${f.name} across taxiway`).toBe(false);
        }
      }
    }
  });
});
