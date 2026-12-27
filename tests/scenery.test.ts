import { describe, expect, it } from 'vitest';
import { createClouds, generateCloudLobes } from '../src/world/clouds';
import { FIELD_ELEVATION_M } from '../src/core/constants';
import { CLOUDS, DAM, SKY, VEGETATION } from '../src/world/layout';
import { sunDirection } from '../src/world/sky';
import { sunLight, sunPosition } from '../src/world/sun';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import { Heightfield } from '../src/world/terrain';
import { generateTrees, treeExcluded } from '../src/world/vegetation';
import { rayGroundHit } from '../src/ui/measure';
import * as THREE from 'three';

const field = new Heightfield();
const heightAt = (x: number, z: number) => field.heightAt(x, z);

describe('trees', () => {
  const trees = generateTrees(heightAt);

  it('has tree lines and gum clusters', () => {
    expect(trees.filter((t) => t.kind === 'line').length).toBeGreaterThan(500);
    expect(trees.filter((t) => t.kind === 'gum').length).toBeGreaterThan(400);
  });

  it('keeps trees off the airfield, approaches and dam', () => {
    for (const t of trees) {
      expect(treeExcluded(t.x, t.z)).toBe(false);
      for (const c of VEGETATION.clearZones) {
        expect(t.x > c.minX && t.x < c.maxX && t.z > c.minZ && t.z < c.maxZ).toBe(false);
      }
      expect(Math.hypot(t.x - DAM.cx, t.z - DAM.cz)).toBeGreaterThan(DAM.radius + DAM.bankWidth);
    }
  });

  it('stands trees on the ground', () => {
    for (const t of trees.slice(0, 200)) expect(t.y).toBeCloseTo(heightAt(t.x, t.z), 6);
  });
});

describe('scattered cumulus', () => {
  const lobes = generateCloudLobes();
  const clouds = new Set(lobes.map((l) => `${l.cx},${l.cz}`));

  it('lies between 5,000 and 10,000 ft above sea level', () => {
    const feet = (y: number) => (y + FIELD_ELEVATION_M) / 0.3048;
    for (const l of lobes) {
      expect(feet(l.y - l.ry * CLOUDS.baseSquash)).toBeGreaterThanOrEqual(4999);
      expect(feet(l.y + l.ry)).toBeLessThanOrEqual(10001);
    }
  });

  it('is scattered: separate clouds leaving most of the sky clear', () => {
    expect(clouds.size).toBeGreaterThan(60);
    expect(clouds.size).toBeLessThan(140); // half the earlier number
    const area = [...clouds].length * Math.PI * ((CLOUDS.radius[0] + CLOUDS.radius[1]) / 2) ** 2;
    expect(area / CLOUDS.extent ** 2).toBeLessThan(0.45);
  });

  it('stays around the viewer wherever they fly', () => {
    const layer = createClouds(lobes);
    layer.update(new THREE.Vector3(100000, 500, -80000));
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    for (let k = 0; k < lobes.length; k += 50) {
      layer.mesh.getMatrixAt(k, m);
      p.setFromMatrixPosition(m);
      expect(Math.abs(p.x - 100000)).toBeLessThan(CLOUDS.extent / 2 + 1000);
      expect(Math.abs(p.z + 80000)).toBeLessThan(CLOUDS.extent / 2 + 1000);
    }
  });
});

describe('sky and measuring', () => {
  it('puts the sun in the northern sky, well up, at the default time', () => {
    const s = sunDirection(DEFAULT_SETTINGS.timeOfDay);
    expect(s.length()).toBeCloseTo(1, 9);
    expect(s.z).toBeLessThan(0); // north
    expect(s.y).toBeGreaterThan(0.5);
  });

  it('time of day moves the sun: east in the morning, due north at noon, west in the afternoon', () => {
    const noon = sunPosition(12);
    expect(noon.azimuthDeg).toBeCloseTo(0, 6);
    expect(noon.elevationDeg).toBeCloseTo(90 + SKY.latitudeDeg, 6); // 52.5° at 37.5° S, equinox
    const morning = sunPosition(8);
    const afternoon = sunPosition(16);
    expect(morning.azimuthDeg).toBeGreaterThan(45);
    expect(morning.azimuthDeg).toBeLessThan(90); // north-east
    expect(afternoon.azimuthDeg).toBeCloseTo(360 - morning.azimuthDeg, 6); // mirror image
    expect(afternoon.elevationDeg).toBeCloseTo(morning.elevationDeg, 6);
    // Daylight only: still clear of the horizon at the ends of the allowed range.
    expect(sunPosition(SKY.dayStartHour).elevationDeg).toBeGreaterThan(10);
    expect(sunPosition(SKY.dayEndHour).elevationDeg).toBeGreaterThan(10);
    // Low sun: warmer and dimmer light.
    const low = sunLight(sunPosition(7).elevationDeg);
    const high = sunLight(noon.elevationDeg);
    expect(low.intensity).toBeLessThan(high.intensity);
    expect(low.colour.b).toBeLessThan(high.colour.b);
  });

  it('ray-ground hit measures the runway length exactly', () => {
    const down = new THREE.Vector3(0, -1, 0);
    const a = rayGroundHit(new THREE.Vector3(0, 50, -300), down, heightAt)!;
    const b = rayGroundHit(new THREE.Vector3(0, 50, 300), down, heightAt)!;
    expect(a.y).toBeCloseTo(0, 2);
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(600, 6);
    // Slanted ray finds the same ground point it was aimed at.
    const target = new THREE.Vector3(120, 0, -250);
    const from = new THREE.Vector3(-50, 80, 100);
    const hit = rayGroundHit(from, target.clone().sub(from).normalize(), heightAt)!;
    expect(hit.distanceTo(target)).toBeLessThan(0.01);
  });
});
