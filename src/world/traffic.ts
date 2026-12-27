import * as THREE from 'three';
import { AIRCRAFT } from '../aircraft';
import { AirBikeModel } from '../aircraft/models/airbike103Model';
import type { AircraftModel } from '../aircraft/models/AircraftModel';
import { DecathlonModel } from '../aircraft/models/decathlonModel';
import { GyroModel } from '../aircraft/models/gyroModel';
import { GRAVITY } from '../core/constants';
import { sampleHull, Solid } from '../physics/crash';
import { FixedWingAircraft } from '../physics/FixedWingAircraft';
import { Gyroplane } from '../physics/Gyroplane';
import { RUNWAYS } from './layout';

// Other aircraft: a few parked on the apron, and two flying touch-and-go circuits on
// runway 17/35. The traffic follows a fixed path (it is not flown by the physics).

type Kind = 'airbike' | 'decathlon' | 'gyro';

function build(kind: Kind): AircraftModel {
  if (kind === 'gyro') return new GyroModel(new Gyroplane(AIRCRAFT.bensenB8M));
  if (kind === 'airbike') return new AirBikeModel(new FixedWingAircraft(AIRCRAFT.airbike103));
  return new DecathlonModel(new FixedWingAircraft(AIRCRAFT.decathlon8kcab));
}

/** Where the parked aircraft stand: [kind, x, z, heading deg]. */
export const PARKED: ReadonlyArray<readonly [Kind, number, number, number]> = [
  ['airbike', 66, -356, 180],
  ['decathlon', 90, -356, 180],
  ['gyro', 114, -356, 180],
  ['decathlon', 162, -388, 270],
];

export const CIRCUIT = {
  speed_mps: 33,
  /** While someone is on or near the runway, traffic passes at least this high above it, m. */
  goAroundHeight_m: 60,
  climbRate_mps: 6,
};

const half = RUNWAYS.length / 2;
/** Tyabb circuits are flown east of the field, so right-hand for runway 35: [x, height above ground, z]. */
const PATH: Array<[number, number, number]> = [
  [0, 0, half - 120], [0, 0, 0], [0, 12, -half + 120], [0, 90, -half - 500], [250, 180, -half - 900],
  [800, 250, -half - 700], [950, 300, -half], [950, 300, half], [800, 240, half + 800],
  [300, 170, half + 1000], [0, 110, half + 700], [0, 40, half + 150],
];

export class Traffic {
  readonly object = new THREE.Group();
  /** Everything here that can be flown into. */
  readonly solids: Solid[] = [];
  private readonly curve = new THREE.CatmullRomCurve3(PATH.map(([x, h, z]) => new THREE.Vector3(x + RUNWAYS.main.cx, h, z)), true, 'centripetal');
  private readonly length = this.curve.getLength();
  private readonly flyers: Array<{ model: AircraftModel; s: number; lift: number; solid: Solid }> = [];
  private readonly point = new THREE.Vector3();
  private readonly tangent = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(private readonly groundAt: (x: number, z: number) => number) {
    for (const [kind, x, z, heading] of PARKED) {
      const model = build(kind);
      const ac = model.aircraft;
      ac.resetOnGround(x, z, heading, groundAt(x, z));
      ac.powerplant.stop();
      model.update(1, 0);
      this.object.add(model.object);
      this.solids.push(new Solid(sampleHull(model.object), model.object.position, model.object.quaternion));
    }
    for (const kind of ['airbike', 'decathlon'] as const) {
      const model = build(kind);
      this.object.add(model.object);
      const solid = new Solid(sampleHull(model.object), model.object.position, model.object.quaternion);
      this.solids.push(solid);
      this.flyers.push({ model, s: 0, lift: 0, solid });
    }
    this.restart();
  }

  /** Put the flying traffic well away from the field (downwind and base). */
  restart(): void {
    this.flyers.forEach((f, i) => {
      f.s = this.length * (0.55 + 0.2 * i);
      f.lift = 0;
    });
    this.update(0, null);
  }

  get flying(): ReadonlyArray<THREE.Object3D> {
    return this.flyers.map((f) => f.model.object);
  }

  /** @param player where the pilot's aircraft is, so traffic goes around rather than landing on it */
  update(dt: number, player: THREE.Vector3 | null): void {
    const onRunway =
      player !== null && Math.abs(player.x - RUNWAYS.main.cx) < 40 && Math.abs(player.z) < half + 150 && player.y - this.groundAt(player.x, player.z) < 30;
    for (const f of this.flyers) {
      f.s = (f.s + CIRCUIT.speed_mps * dt) % this.length;
      const u = f.s / this.length;
      this.curve.getPointAt(u, this.point);
      this.curve.getTangentAt(u, this.tangent);
      this.curve.getTangentAt((u + 40 / this.length) % 1, this.ahead);
      // Go around: ease up to a safe height over an occupied runway, and ease back down after.
      const nearRunway = Math.abs(this.point.x - RUNWAYS.main.cx) < 60 && Math.abs(this.point.z) < half + 400;
      const wanted = onRunway && nearRunway ? Math.max(0, CIRCUIT.goAroundHeight_m - this.point.y) : 0;
      f.lift += THREE.MathUtils.clamp(wanted - f.lift, -CIRCUIT.climbRate_mps * dt, CIRCUIT.climbRate_mps * 2 * dt);

      const ac = f.model.aircraft;
      const wheels = -Math.min(...ac.data.gear.legs.map((l) => l.position_m[1]));
      const y = this.groundAt(this.point.x, this.point.z) + wheels + Math.max(0, this.point.y) + f.lift;
      const heading = Math.atan2(this.tangent.x, -this.tangent.z);
      const turn = Math.atan2(this.ahead.x, -this.ahead.z) - heading;
      const rate = (Math.atan2(Math.sin(turn), Math.cos(turn)) * CIRCUIT.speed_mps) / 40; // rad/s, + right
      const bank = THREE.MathUtils.clamp(Math.atan((rate * CIRCUIT.speed_mps) / GRAVITY), -0.6, 0.6);
      this.euler.set(Math.asin(THREE.MathUtils.clamp(this.tangent.y, -0.3, 0.3)), -heading, -bank);
      ac.body.position.set(this.point.x, y, this.point.z);
      ac.body.orientation.setFromEuler(this.euler);
      ac.body.prevPosition.copy(ac.body.position);
      ac.body.prevOrientation.copy(ac.body.orientation);
      ac.powerplant.out.propRpm = 2000;
      f.model.update(1, dt);
    }
  }
}
