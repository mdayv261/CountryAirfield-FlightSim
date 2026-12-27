import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AIRCRAFT } from '../src/aircraft';
import { AirBikeModel } from '../src/aircraft/models/airbike103Model';
import { DecathlonModel } from '../src/aircraft/models/decathlonModel';
import { FixedWingAircraft } from '../src/physics/FixedWingAircraft';

describe('Air-Bike size', () => {
  const data = AIRCRAFT.airbike103;
  it('is drawn 16 ft long, as published', () => {
    const model = new AirBikeModel(new FixedWingAircraft(data));
    model.object.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(model.object).getSize(new THREE.Vector3());
    expect(size.z).toBeGreaterThan(4.8);
    expect(size.z).toBeLessThan(5.0);
  });
  it('still sits about 11 degrees nose-up on its wheels', () => {
    const [main, , tail] = data.gear.legs.map((l) => l.position_m);
    const pitch = (Math.atan2(tail![1] - main![1], tail![2] - main![2]) * 180) / Math.PI;
    expect(pitch).toBeCloseTo(11.2, 0);
  });
});

describe('Super Decathlon size', () => {
  const data = AIRCRAFT.decathlon8kcab;
  it('is drawn 22.9 ft long, as published', () => {
    const model = new DecathlonModel(new FixedWingAircraft(data));
    model.object.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(model.object).getSize(new THREE.Vector3());
    expect(size.z).toBeCloseTo(6.98, 1);
  });
  it('still sits about 11 degrees nose-up on its wheels', () => {
    const [main, , tail] = data.gear.legs.map((l) => l.position_m);
    const pitch = (Math.atan2(tail![1] - main![1], tail![2] - main![2]) * 180) / Math.PI;
    expect(pitch).toBeCloseTo(11.2, 0);
  });
});
