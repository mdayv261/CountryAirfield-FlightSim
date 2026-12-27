import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/aircraft';
import { AirBikeModel } from '../src/aircraft/models/airbike103Model';
import { DecathlonModel } from '../src/aircraft/models/decathlonModel';
import { GyroModel } from '../src/aircraft/models/gyroModel';
import type { AircraftData } from '../src/aircraft/schema';
import { CRASH, CrashDetector, Obstacles, sampleHull, Solid } from '../src/physics/crash';
import { FixedWingAircraft } from '../src/physics/FixedWingAircraft';
import type { Gyroplane } from '../src/physics/Gyroplane';
import { mulberry32 } from '../src/world/noise';
import { createBuildings } from '../src/world/buildings';
import { APRON_SPAWN } from '../src/world/layout';
import { PARKED, Traffic } from '../src/world/traffic';
import { breakApart, Wreck } from '../src/world/wreck';
import { flyCircuit } from './helpers/circuit';
import { dt, makeWorld } from './helpers/testPilot';

const fleet = [AIRCRAFT.airbike103, AIRCRAFT.decathlon8kcab, AIRCRAFT.bensenB8M];
const modelOf = (data: AircraftData, ac: ReturnType<typeof makeWorld>['ac']) =>
  data.type === 'gyroplane' ? new GyroModel(ac as Gyroplane) : data === AIRCRAFT.airbike103 ? new AirBikeModel(ac as FixedWingAircraft) : new DecathlonModel(ac as FixedWingAircraft);
const flat = () => 0;

/** Let an aircraft settle on its wheels, lift it just clear, and drop it at a sink rate. */
function drop(data: AircraftData, sink: number) {
  const { world, ac } = makeWorld(data);
  ac.resetOnGround(0, 0, 0, 0);
  ac.powerplant.stop();
  for (let t = 0; t < 6; t += dt) world.step(dt);
  const model = modelOf(data, ac);
  model.update(1, 0);
  const detector = new CrashDetector(sampleHull(model.object), flat, new Obstacles());
  ac.body.velocity.set(0, 0, 0);
  ac.body.angularVelocity.set(0, 0, 0);
  const wheel = new THREE.Vector3();
  const lowest = () => Math.min(...data.gear.legs.map((l) => ac.body.pointToWorld(new THREE.Vector3(...l.position_m), wheel).y));
  while (lowest() < 0.002) ac.body.position.y += 0.005;
  detector.update(ac, CRASH.grace_s + 1); // already flying: past the grace period
  detector.landingG = 0;
  ac.body.velocity.set(0, -sink, 0);
  let reason = null;
  for (let t = 0; t < 3 && !reason; t += dt) {
    world.step(dt);
    reason = detector.update(ac, dt);
  }
  return { reason, peak: detector.peakG };
}

describe('crash rules', () => {
  for (const data of fleet) {
    it(`${data.name}: survives a firm landing (1.3 m/s), breaks on a heavy one (2.5 m/s)`, () => {
      console.info(`${data.name}: ${[0.5, 1, 1.3, 1.5].map((v) => `${v} m/s = ${drop(data, v).peak.toFixed(2)} G`).join(', ')}`);
      expect(drop(data, 0.3).reason).toBeNull();
      expect(drop(data, 1.3).reason).toBeNull();
      expect(drop(data, 2.5).reason).toBe('Heavy landing');
    });
  }

  for (const data of [AIRCRAFT.airbike103, AIRCRAFT.decathlon8kcab]) {
    it(`${data.name}: a whole circuit and landing does not count as a crash`, () => {
      const { world, ac } = makeWorld(data);
      const model = modelOf(data, ac);
      const detector = new CrashDetector(sampleHull(model.object), flat, new Obstacles());
      const step = world.step.bind(world);
      const reasons = new Set<string>();
      // Judge the approach and landing: from circuit height down to the stop.
      let airborne = false;
      world.step = (h: number) => {
        step(h);
        if (!airborne && ac.body.position.y > 100) {
          airborne = true;
          detector.reset();
        }
        const r = detector.update(ac, h);
        if (r && airborne) reasons.add(r);
      };
      const speeds =
        data === AIRCRAFT.airbike103
          ? { climbKt: 39, circuitKt: 45, approachKt: 33, threePointPitch: 0.17 }
          : { climbKt: 71, circuitKt: 90, approachKt: 60, threePointPitch: 0.19, rolloutBrakes: 0.5, flareHeight: 5, flareThrottle: 0.2, circuitHeight: 152, downwindOffset: 900, baseDistance: 2000 };
      const result = flyCircuit(world, ac, { x: 0, dir: 1 }, speeds);
      expect(result.stopped).toBe(true);
      console.info(`${data.name} circuit: peak ${detector.peakG.toFixed(2)} G`);
      expect([...reasons]).toEqual([]);
    }, 120_000);
  }

  it('detects trees, buildings, other aircraft and the ground', () => {
    const { ac } = makeWorld(AIRCRAFT.airbike103);
    const model = new AirBikeModel(ac as FixedWingAircraft);
    const hull = sampleHull(model.object);
    const at = (obstacles: Obstacles, y: number) => {
      ac.body.reset(new THREE.Vector3(0, y, 0));
      return new CrashDetector(hull, flat, obstacles).update(ac, dt);
    };
    expect(at(new Obstacles(), 50)).toBeNull();
    expect(at(new Obstacles([{ minX: 3, maxX: 8, minZ: -3, maxZ: 3, height: 60 }]), 50)).toBe('Hit a building'); // wingtip
    expect(at(new Obstacles([], [{ x: -3, z: 0, y: 40, radius: 1.5, height: 15 }]), 50)).toBe('Hit a tree');
    const other = new Solid(hull, new THREE.Vector3(7, 50, 0), new THREE.Quaternion());
    expect(at(new Obstacles([], [], [other]), 50)).toBe('Collided with an aircraft');
    other.position.x = 20;
    expect(at(new Obstacles([], [], [other]), 50)).toBeNull();
    expect(at(new Obstacles(), -2)).toBe('Hit the ground');
  });

  it('nothing at Tyabb overlaps where the pilot starts, and parked aircraft are clear of buildings', () => {
    const { footprints, houses } = createBuildings();
    const traffic = new Traffic(flat);
    const obstacles = new Obstacles([...footprints, ...houses], [], traffic.solids);
    const { ac } = makeWorld(AIRCRAFT.decathlon8kcab);
    ac.resetOnGround(APRON_SPAWN.x, APRON_SPAWN.z, APRON_SPAWN.headingDeg, 0);
    const hull = sampleHull(new DecathlonModel(ac as FixedWingAircraft).object);
    const p = new THREE.Vector3();
    for (const q of hull) expect(obstacles.hit(ac.body.pointToWorld(q, p))).toBeNull();
    const buildings = new Obstacles([...footprints, ...houses]);
    PARKED.forEach((_, i) => {
      const solid = traffic.solids[i];
      for (let dx = -5; dx <= 5; dx += 0.5)
        for (let dz = -5; dz <= 5; dz += 0.5) {
          p.set(solid.position.x + dx, solid.position.y, solid.position.z + dz);
          if (solid.contains(p)) expect(buildings.hit(p)).toBeNull();
        }
    });
  });

  it('a wreck is torn into several pieces that come to rest on the ground', () => {
    const { ac } = makeWorld(AIRCRAFT.decathlon8kcab);
    const model = new DecathlonModel(ac as FixedWingAircraft);
    model.object.position.set(0, 3, 0);
    expect([...breakApart(model.object).keys()]).toEqual(expect.arrayContaining(['left wing', 'right wing', 'tail', 'fuselage']));
    const wreck = new Wreck(model.object, new THREE.Vector3(0, -5, -25), flat, mulberry32(1));
    expect(wreck.parts).toBeGreaterThanOrEqual(4);
    for (let t = 0; t < 8; t += 1 / 60) wreck.update(1 / 60, new THREE.Vector3());
    const box = new THREE.Box3().setFromObject(wreck.object.children[0]);
    expect(box.min.y).toBeGreaterThan(-3);
    expect(box.max.y).toBeLessThan(6);
    for (const part of wreck.object.children.slice(0, wreck.parts)) {
      // Lying down: nothing left standing on end, and no piece longer than one wing.
      const size = new THREE.Box3().setFromObject(part).getSize(new THREE.Vector3());
      expect(size.y).toBeLessThan(3.5);
      expect(Math.max(size.x, size.z)).toBeLessThan(8); // a 4.9 m wing lying at an angle
    }
  });
});

describe('mid-air collisions', () => {
  it('catches wingtips overlapping by a few metres, from any direction', () => {
    const traffic = new Traffic(flat, [], () => 0); // every flyer an Air-Bike in the circuit
    const { ac } = makeWorld(AIRCRAFT.decathlon8kcab);
    const detector = new CrashDetector(sampleHull(new DecathlonModel(ac as FixedWingAircraft).object), () => -1000, new Obstacles([], [], traffic.solids));
    const other = traffic.flying[0]; // the Air-Bike: the two half spans total about 9 m
    const missed: string[] = [];
    for (const bearing of [0, 90, 180, 270])
      for (const up of [-0.3, 0, 0.3])
        for (const side of [-6, -5, 0, 5, 6]) {
          traffic.restart();
          const h = (bearing * Math.PI) / 180;
          const along = new THREE.Vector3(Math.sin(h), 0, -Math.cos(h));
          const across = new THREE.Vector3(Math.cos(h), 0, Math.sin(h));
          let hit = false;
          for (let t = -0.5; t < 0.5 && !hit; t += dt) {
            const p = other.position.clone().addScaledVector(along, 45 * t).addScaledVector(across, side);
            p.y += up;
            ac.body.reset(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -h, 0)));
            hit = detector.update(ac, dt) !== null;
          }
          if (!hit) missed.push(`bearing ${bearing}, up ${up}, side ${side}`);
        }
    expect(missed).toEqual([]);
  });

  it('breaks the other aircraft too, on the ground or in the air, until repaired', () => {
    const traffic = new Traffic(flat, [], () => 0);
    const obstacles = new Obstacles([], [], traffic.solids);
    const { ac } = makeWorld(AIRCRAFT.decathlon8kcab);
    const detector = new CrashDetector(sampleHull(new DecathlonModel(ac as FixedWingAircraft).object), () => -1000, obstacles);
    for (const parked of [true, false]) {
      const flyer = traffic.flyers.find((f) => f.model && f.parked === parked)!;
      ac.body.reset(flyer.position.clone(), flyer.orientation.clone());
      expect(detector.update(ac, dt)).toBe('Collided with an aircraft');
      const count = traffic.solids.length;
      const struck = obstacles.struck!;
      const other = traffic.knockDown(struck)!;
      expect(other.object.visible).toBe(false);
      expect(traffic.solids).not.toContain(struck);
      expect(traffic.knockDown(struck)).toBeNull();
      expect(new Wreck(other.object, other.velocity, flat).parts).toBeGreaterThanOrEqual(3);
      // It no longer moves or comes back into view.
      const was = traffic.flyers.filter((f) => f.wrecked).map((f) => f.position.clone());
      for (let i = 0; i < 100; i++) traffic.update(0.1, null);
      expect(traffic.flyers.filter((f) => f.wrecked).map((f) => f.position)).toEqual(was);
      expect(other.object.visible).toBe(false);
      traffic.repair();
      expect(traffic.solids.length).toBe(count);
      expect(other.object.visible).toBe(true);
      traffic.restart();
    }
  });
});

describe('gyro external size', () => {
  it('is 15% larger from outside, with the wheels in the same place', () => {
    const model = modelOf(AIRCRAFT.bensenB8M, makeWorld(AIRCRAFT.bensenB8M).ac) as GyroModel;
    const box = () => {
      model.object.updateMatrixWorld(true);
      return new THREE.Box3().setFromObject(model.object);
    };
    const big = box();
    model.setExternal(false);
    const life = box();
    expect((big.max.x - big.min.x) / (life.max.x - life.min.x)).toBeCloseTo(1.15, 2);
    expect(big.min.y).toBeCloseTo(life.min.y, 2);
  });
});
