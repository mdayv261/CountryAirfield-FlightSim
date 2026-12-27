import * as THREE from 'three';
import type { Box } from '../physics/crash';
import { createAirfield } from './airfield';
import { createBuildings, type Footprint } from './buildings';
import { createClouds, type Clouds } from './clouds';
import { CLUBHOUSE, WINDSOCK, SKY } from './layout';
import { getRegion } from './region';
import { createLabels, type Labels } from './landmarks';
import { createTowns, type Towns } from './towns';
import { createSkyline } from './skyline';
import { createRegionAirfields, getAirfields } from './regionAirfields';
import { toSim, WINDSOCK_POINTS } from './tyabb';
import { createSky, sunDirection } from './sky';
import { sunLight, sunPosition } from './sun';
import { createDamWater, createRegionTerrain, createSkirt, createTerrainMesh, Heightfield } from './terrain';
import { createVegetation, generateTrees, type Tree } from './vegetation';
import { Windsock } from './windsock';
import { RIDGE_HEIGHT } from './clubroom';
import { FIELD_ELEVATION_M } from '../core/constants';

// Builds the whole world: terrain, airfield, buildings, trees, sky and clouds.
// Axes: +X east, +Y up, +Z south (so north is -Z). Field level is y = 0.

export interface WorldScene {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Ground heights matching the rendered terrain (for the camera now, gear contact later). */
  heightfield: Heightfield;
  /** The windsock west of mid-field; its wind drives all three. */
  windsock: Windsock;
  windsocks: Windsock[];
  /** Town and landmark name labels. */
  labels: Labels;
  /** Scattered cumulus that follows the viewer. */
  clouds: Clouds;
  towns: Towns;
  footprints: Footprint[];
  houses: Footprint[];
  /** Melbourne's city towers. */
  towers: Box[];
  trees: Tree[];
  axisMarker: THREE.Object3D;
  /** Move the sun to a time of day (hours, local solar time): light, shadows and sky glow. */
  setTimeOfDay(hour: number): void;
  /** Sun shadow map size, texels; 0 turns sun shadows off (graphics quality). */
  setShadowMapSize(size: number): void;
}

export function createScene(aspect: number, hour: number): WorldScene {
  const scene = new THREE.Scene();
  const horizon = new THREE.Color(SKY.horizon);
  scene.background = horizon;
  // Fog in the horizon colour blends distant ground into the sky's horizon band.
  scene.fog = getRegion()
    ? new THREE.Fog(horizon, SKY.regionFogNear, SKY.regionFogFar)
    : new THREE.Fog(horizon, SKY.fogNear, SKY.fogFar);
  const sky = createSky(hour);
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(SKY.hemiSky, SKY.hemiGround, SKY.hemiIntensity);
  scene.add(hemi);
  const sun = createSun();
  scene.add(sun);
  const setTimeOfDay = (h: number) => {
    placeSun(sun, h);
    (sky.material as THREE.ShaderMaterial).uniforms.sunDir.value.copy(sunDirection(h));
    const light = sunLight(sunPosition(h).elevationDeg);
    sun.color.copy(light.colour);
    sun.intensity = light.intensity;
    hemi.intensity = SKY.hemiIntensity * light.hemiFactor;
  };
  setTimeOfDay(hour);
  const setShadowMapSize = (size: number) => {
    sun.castShadow = size > 0;
    if (size > 0 && sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null; // rebuilt at the new size on the next render
    }
  };

  const heightfield = new Heightfield();
  scene.add(createTerrainMesh(heightfield), getRegion() ? createRegionTerrain() : createSkirt(), createDamWater());
  scene.add(createAirfield());
  const towns = createTowns();
  if (getRegion()) scene.add(createRegionAirfields());
  scene.add(towns.group);
  const skyline = getRegion() ? createSkyline() : null;
  if (skyline) scene.add(skyline.mesh);
  const labels = createLabels();
  scene.add(labels.group);

  const { mesh: buildings, footprints, houses } = createBuildings();
  scene.add(buildings);
  const windsocks = WINDSOCK_POINTS.map((point) => {
    const [x, z] = toSim(point);
    return new Windsock(new THREE.Vector3(x, 0, z));
  });
  // One windsock beside the first runway of each of the other airfields.
  if (getRegion()) {
    for (const field of getAirfields()) {
      const { line, width } = field.runways[0];
      const [a, b] = [line[0], line[line.length - 1]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const off = width / 2 + 25;
      const x = (a[0] + b[0]) / 2 - ((b[1] - a[1]) / len) * off;
      const z = (a[1] + b[1]) / 2 + ((b[0] - a[0]) / len) * off;
      windsocks.push(new Windsock(new THREE.Vector3(x, getRegion()!.height(x, z), z)));
    }
  }
  // And one on a short pole on every clubroom roof.
  const clubrooms = [
    { x: CLUBHOUSE.plot.cx, ground: 0, z: CLUBHOUSE.plot.cz },
    ...(getRegion() ? getAirfields() : []).flatMap((f) => (f.clubroom
      ? [{ x: f.clubroom.x, ground: f.elevation - FIELD_ELEVATION_M, z: f.clubroom.z }] : [])),
  ];
  for (const c of clubrooms) {
    windsocks.push(new Windsock(new THREE.Vector3(c.x, c.ground + RIDGE_HEIGHT, c.z), WINDSOCK.roofPoleHeight));
  }
  const windsock = windsocks[0];
  for (const w of windsocks) scene.add(w.object);

  const trees = generateTrees((x, z) => heightfield.heightAt(x, z));
  scene.add(createVegetation(trees));
  const clouds = createClouds();
  scene.add(clouds.mesh);

  const axisMarker = createAxisMarker();
  axisMarker.visible = false; // sits on the runway centre; toggle with X
  scene.add(axisMarker);

  const camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 90000);
  return {
    scene, camera, clouds, heightfield, windsock, windsocks, labels, towns, footprints, houses, towers: skyline?.footprints ?? [], trees, axisMarker, setTimeOfDay, setShadowMapSize };
}

/** Directional sun from the northern sky, casting shadows over the airfield area. */
function createSun(): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(SKY.sunColour, SKY.sunIntensity);
  const r = SKY.shadowHalfSize;
  sun.castShadow = true;
  sun.shadow.mapSize.set(SKY.shadowMapSize, SKY.shadowMapSize);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 4 * r });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.3;
  sun.add(sun.target); // keep the target in the scene graph so its matrix updates
  return sun;
}

/** Put the sun light up-sun of the shadowed area, aimed at its centre. */
function placeSun(sun: THREE.DirectionalLight, hour: number): void {
  const centre = new THREE.Vector3(...SKY.shadowCentre);
  sun.position.copy(centre).addScaledVector(sunDirection(hour), 2 * SKY.shadowHalfSize);
  sun.target.position.copy(centre).sub(sun.position); // target is a child of the light
}

/**
 * A 2 m box with coloured arms showing the world axes, to confirm orientation:
 * red = +X (east), green = +Y (up), blue = +Z (south).
 */
function createAxisMarker(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'axis-marker';
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 2),
    new THREE.MeshLambertMaterial({ color: 0xd8d2c0 }),
  );
  box.position.y = 1;
  group.add(box);

  const armLength = 5;
  const arms: Array<[THREE.Vector3, number]> = [
    [new THREE.Vector3(1, 0, 0), 0xd03030],
    [new THREE.Vector3(0, 1, 0), 0x30a030],
    [new THREE.Vector3(0, 0, 1), 0x3050d0],
  ];
  for (const [dir, colour] of arms) {
    group.add(new THREE.ArrowHelper(dir, new THREE.Vector3(0, 1, 0), armLength, colour, 0.8, 0.4));
  }
  return group;
}
