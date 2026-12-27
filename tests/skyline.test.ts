import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Obstacles } from '../src/physics/crash';
import { lonLatToSim } from '../src/world/region';
import { CITY_LANDMARKS } from '../src/world/cityLandmarks';
import { createSkyline, TOWERS } from '../src/world/skyline';

describe('Melbourne skyline', () => {
  const { mesh, footprints } = createSkyline();

  it('has a dozen tall towers around the city centre, none standing inside another', () => {
    expect(TOWERS.length).toBe(12);
    const [cx, cz] = lonLatToSim(144.9631, -37.8142);
    const towers = footprints.slice(0, TOWERS.length);
    for (const f of towers) {
      expect(Math.hypot((f.minX + f.maxX) / 2 - cx, (f.minZ + f.maxZ) / 2 - cz)).toBeLessThan(1500);
      expect(f.height).toBeGreaterThan(190);
    }
    towers.forEach((a, i) => towers.slice(i + 1).forEach((c) => {
      expect(a.maxX < c.minX || c.maxX < a.minX || a.maxZ < c.minZ || c.maxZ < a.minZ).toBe(true);
    }));
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.max.y).toBeGreaterThan(310);
  });

  it('has the MCG, Marvel Stadium, tennis, the Arts Centre spire and St Pauls, all solid', () => {
    const obstacles = new Obstacles(footprints.slice(TOWERS.length));
    const at = (p: { lat: number; lon: number }, y: number, dx = 0) => {
      const [x, z] = lonLatToSim(p.lon, p.lat);
      return obstacles.hit(new THREE.Vector3(x + dx, y, z));
    };
    const { mcg, marvel, tennis, artsCentre, stPauls } = CITY_LANDMARKS;
    expect(at(mcg, 20)).toBeNull(); // the open playing field
    expect(at(mcg, 20, mcg.field[0] / 2 + mcg.standWidth / 2 + 6)).toBe('Hit a building');
    expect(at(marvel, marvel.roof - 5)).toBe('Hit a building');
    expect(at(tennis, 20)).toBe('Hit a building');
    expect(at(artsCentre, artsCentre.spire - 5)).toBe('Hit a building');
    expect(at({ lat: stPauls.lat + 6 / 110950, lon: stPauls.lon }, stPauls.spire - 10)).toBe('Hit a building');
    expect(at(artsCentre, artsCentre.spire + 10)).toBeNull();
  });

  it('can be flown into', () => {
    const obstacles = new Obstacles(footprints);
    const f = footprints[0];
    expect(obstacles.hit(new THREE.Vector3((f.minX + f.maxX) / 2, 150, (f.minZ + f.maxZ) / 2))).toBe('Hit a building');
    expect(obstacles.hit(new THREE.Vector3((f.minX + f.maxX) / 2, f.height + 20, (f.minZ + f.maxZ) / 2))).toBeNull();
  });
});
