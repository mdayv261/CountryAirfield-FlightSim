import { describe, expect, it } from 'vitest';
import { AIRCRAFT, WW2_IDS } from '../src/aircraft';
import { WarbirdModel } from '../src/aircraft/models/ww2/WarbirdModel';
import { CrashDetector, Obstacles, sampleHull } from '../src/physics/crash';
import { PhysicsWorld } from '../src/physics/PhysicsWorld';
import { WarbirdAircraft } from '../src/physics/WarbirdAircraft';
import { dt, fieldGround } from './helpers/testPilot';

describe('Second World War models', () => {
  for (const id of WW2_IDS) {
    it(`${id} stands parked, engine off then running, without breaking`, () => {
      const world = new PhysicsWorld(fieldGround);
      const ac = new WarbirdAircraft(AIRCRAFT[id]);
      const model = new WarbirdModel(ac);
      const detector = new CrashDetector(sampleHull(model.object), () => 0, new Obstacles());
      world.add(ac);
      ac.resetOnGround(0, 0, 0, 0);
      let reason: string | null = null;
      for (let t = 0; t < 20 && !reason; t += dt) {
        if (t > 10 && !ac.powerplant.running) ac.powerplant.start();
        world.step(dt);
        reason = detector.update(ac, dt);
        if (reason) console.log(id, t.toFixed(2), reason, ac.body.position.y, detector.peakG);
      }
      expect(reason).toBeNull();
    });
  }
});

describe('Second World War cockpit view', () => {
  for (const id of WW2_IDS) {
    it(`${id} aims the panel view a sensible way down the screen`, () => {
      const model = new WarbirdModel(new WarbirdAircraft(AIRCRAFT[id]));
      expect(model.aim).toBeGreaterThan(0.2);
      expect(model.aim).toBeLessThanOrEqual(0.5);
    });
  }
});
