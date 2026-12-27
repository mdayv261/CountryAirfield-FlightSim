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
import type { RegionAirfield } from './regionAirfields';
import {
  circuitRoute, PERFORMANCE, regionField, rulesFor, runwaysInUse, sampleRoute, tourRoute,
  type Field, type Join, type Kind, type RunwayEnd, type Sample,
} from './trafficRoutes';

// Other aircraft. A few are parked on the Tyabb apron. Every airfield has four flying, each
// with a type and a purpose picked at random: practising touch-and-go circuits, or taxiing
// out, departing, and coming back to join the circuit. They follow set routes (they are not flown by the physics).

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

export const TRAFFIC = {
  /** While a runway is occupied, anyone on final passes at least this high above it, m. */
  goAroundHeight_m: 60,
  climbRate_mps: 6,
  /** Aircraft further than this from the pilot are not drawn, m. */
  drawDistance_m: 9000,
  /** Time spent parked between trips, s. */
  standTime_s: 20,
  gyroRotorRpm: 330,
};

export const TYABB_FIELD: Field = {
  name: 'Tyabb',
  runways: [{ ref: '17/35', a: [RUNWAYS.main.cx, RUNWAYS.length / 2], b: [RUNWAYS.main.cx, -RUNWAYS.length / 2] }],
  stands: [[75, -310], [96, -310], [117, -310], [136, -310]],
  taxiways: [],
};

export interface Wind { fromDeg: number; speedKt: number }

export interface Flyer {
  field: Field;
  kind: Kind;
  role: 'circuit' | 'tour';
  /** 0 to 3 at its field; picks the parallel runway where there are two. */
  slot: number;
  /** Order among the field's aircraft with the same role; picks the stand and starting place. */
  order: number;
  end: RunwayEnd;
  join: Join;
  joins: number;
  route: Sample[];
  s: number;
  index: number;
  wait: number;
  lift: number;
  bank: number;
  heading: number;
  speed: number;
  position: THREE.Vector3;
  orientation: THREE.Quaternion;
  model: AircraftModel | null;
  /** A visitor going around flies one circuit, then picks up its own route again here. */
  resume: Sample[] | null;
}

const KINDS: Kind[] = ['airbike', 'decathlon', 'gyro'];

export class Traffic {
  readonly object = new THREE.Group();
  /** Everything here that can be flown into. */
  readonly solids: Solid[] = [];
  readonly flyers: Flyer[] = [];
  private readonly fields: Field[];
  private readonly levels = new Map<Field, number>();
  private readonly hulls = new Map<Kind, THREE.Vector3[]>();
  private wind: Wind = { fromDeg: 0, speedKt: 0 };
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(private readonly groundAt: (x: number, z: number) => number, airfields: RegionAirfield[] = [], random: () => number = Math.random) {
    this.fields = [TYABB_FIELD, ...airfields.filter((f) => f.runways.length).map(regionField)];
    for (const [kind, x, z, heading] of PARKED) {
      const model = build(kind);
      const ac = model.aircraft;
      ac.resetOnGround(x, z, heading, groundAt(x, z));
      ac.powerplant.stop();
      model.update(1, 0);
      this.object.add(model.object);
      this.addSolid(kind, model.object);
    }
    for (const field of this.fields) {
      const count = { circuit: 0, tour: 0 };
      for (let slot = 0; slot < 4; slot++) {
        const kind = KINDS[Math.floor(random() * KINDS.length)];
        const role = random() < 0.5 ? 'circuit' : 'tour';
        this.flyers.push({
          field, kind, role, slot, order: count[role]++, end: runwaysInUse(field, 0, 0)[0], join: 'downwind', joins: 0, route: [], s: 0, index: 0,
          wait: 0, lift: 0, bank: 0, heading: 0, speed: 0, position: new THREE.Vector3(), orientation: new THREE.Quaternion(), model: null, resume: null,
        });
      }
      this.levels.set(field, groundAt((field.runways[0].a[0] + field.runways[0].b[0]) / 2, (field.runways[0].a[1] + field.runways[0].b[1]) / 2));
    }
    // Tyabb's aircraft exist from the start; the others are built when first approached.
    for (const f of this.flyers) if (f.field === TYABB_FIELD) this.ensureModel(f);
    this.restart();
  }

  private addSolid(kind: Kind, object: THREE.Object3D): void {
    let hull = this.hulls.get(kind);
    if (!hull) {
      // Sampled with the model at the origin, so it can be shared by every aircraft of this type.
      const fresh = build(kind);
      fresh.update(1, 0);
      hull = sampleHull(fresh.object);
      this.hulls.set(kind, hull);
    }
    this.solids.push(new Solid(hull, object.position, object.quaternion));
  }

  private ensureModel(f: Flyer): AircraftModel {
    if (f.model) return f.model;
    f.model = build(f.kind);
    this.object.add(f.model.object);
    if (f.route.length) this.place(f, 0);
    this.addSolid(f.kind, f.model.object);
    return f.model;
  }

  /** The flying aircraft that have been built, Tyabb's first. */
  get flying(): ReadonlyArray<THREE.Object3D> {
    return this.flyers.flatMap((f) => (f.model ? [f.model.object] : []));
  }

  private height(f: Flyer): number {
    return rulesFor(f.field.name).height ?? PERFORMANCE[f.kind].height;
  }

  /** (Re)plan a flyer's route for the runway now in use. */
  private plan(f: Flyer): void {
    const inUse = runwaysInUse(f.field, this.wind.fromDeg, this.wind.speedKt);
    const p = PERFORMANCE[f.kind];
    f.end = inUse[f.slot % inUse.length];
    if (f.role === 'circuit') f.route = sampleRoute(circuitRoute(f.end, p, this.height(f)));
    else {
      const rules = rulesFor(f.field.name);
      f.join = rules.joins[(f.order + f.joins) % rules.joins.length];
      f.route = sampleRoute(tourRoute(f.field, f.end, p, this.height(f), f.field.stands[f.order], f.join));
    }
  }

  /** Back to the starting picture: circuits spread out, visitors alternately parked and inbound. */
  restart(): void {
    for (const f of this.flyers) {
      f.joins = 0;
      f.resume = null;
      this.plan(f);
      const total = f.route[f.route.length - 1].s;
      const sharing = this.flyers.filter((q) => q.field === f.field && q.role === f.role).length;
      if (f.role === 'circuit') f.s = total * ((0.55 + f.order / sharing) % 1);
      else if (f.order % 2 === 0) f.s = 0;
      else {
        // Every other visitor starts well out, on its way back in.
        let far = 0;
        const c = f.end.threshold;
        for (const q of f.route) if (q.tag === 'air' && Math.hypot(q.x - c[0], q.z - c[1]) > 5500) far = q.s;
        f.s = far - (f.order > 1 ? 2000 : 0);
      }
      f.index = this.indexAt(f, f.s);
      f.wait = f.role === 'tour' && f.order % 2 === 0 ? 5 + f.order * 30 : 0;
      f.lift = 0;
      f.bank = 0;
      f.speed = f.route[f.index].v;
      f.heading = this.headingAt(f);
      this.place(f, 0);
    }
  }

  private indexAt(f: Flyer, s: number): number {
    let lo = 0;
    let hi = f.route.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (f.route[mid].s <= s) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** Change route without moving: join it at the matching point on final. */
  private switchRoute(f: Flyer, route: Sample[]): void {
    const at = f.route[f.index];
    let best = 0;
    let nearest = Infinity;
    route.forEach((q, i) => {
      const d = q.tag === 'final' ? Math.hypot(q.x - at.x, q.z - at.z) : Infinity;
      if (d < nearest) [nearest, best] = [d, i];
    });
    f.route = route;
    const q = route[best];
    f.s = q.s + (at.x + (f.s - at.s) * f.end.dir[0] - q.x) * f.end.dir[0] + (at.z + (f.s - at.s) * f.end.dir[1] - q.z) * f.end.dir[1];
    f.index = this.indexAt(f, f.s);
  }

  /** Someone else is already on the way out to the same runway: wait, rather than queue on top of them. */
  private taxiingOut(f: Flyer): boolean {
    return this.flyers.some(
      (q) => q !== f && q.role === 'tour' && q.field === f.field && q.end.number === f.end.number && q.s > 0 && ['stand', 'taxi', 'hold'].includes(q.route[q.index].tag) && q.index < q.route.length / 2,
    );
  }

  private headingAt(f: Flyer): number {
    const a = f.route[f.index];
    const b = f.route[(f.index + 2) % f.route.length];
    return Math.atan2(b.x - a.x, -(b.z - a.z));
  }

  /** Move a flyer to where its route says it is. */
  private place(f: Flyer, dt: number): void {
    const a = f.route[f.index];
    const b = f.route[(f.index + 1) % f.route.length];
    const span = f.index + 1 < f.route.length ? b.s - a.s : 0;
    const t = span > 0 ? THREE.MathUtils.clamp((f.s - a.s) / span, 0, 1) : 0;
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    const h = a.h + (b.h - a.h) * t + f.lift;

    // Near the ground follow the ground; higher up hold height above the field, clear of hills.
    const here = this.groundAt(x, z);
    const level = this.levels.get(f.field)!;
    const base = THREE.MathUtils.lerp(here, level, THREE.MathUtils.smoothstep(h, 0, 60));
    const data = f.model?.aircraft.data ?? AIRCRAFT[f.kind === 'gyro' ? 'bensenB8M' : f.kind === 'airbike' ? 'airbike103' : 'decathlon8kcab'];
    const wheels = -Math.min(...data.gear.legs.map((l) => l.position_m[1]));
    const y = Math.max(base + h, here + Math.min(h, 80)) + wheels;

    const want = this.headingAt(f);
    const turn = Math.atan2(Math.sin(want - f.heading), Math.cos(want - f.heading));
    const step = dt > 0 ? turn * Math.min(1, dt * 4) : turn;
    f.heading += step;
    const bank = h > 3 && dt > 0 ? THREE.MathUtils.clamp(Math.atan(((step / dt) * f.speed) / GRAVITY), -0.6, 0.6) : 0;
    f.bank += (bank - f.bank) * Math.min(1, dt * 3);
    const climb = span > 0 ? Math.atan2(b.h - a.h, span) : 0;
    this.euler.set(THREE.MathUtils.clamp(climb, -0.25, 0.25), -f.heading, -f.bank);
    f.position.set(x, y, z);
    f.orientation.setFromEuler(this.euler);
    if (f.model) {
      const body = f.model.aircraft.body;
      body.position.copy(f.position);
      body.orientation.copy(f.orientation);
      body.prevPosition.copy(f.position);
      body.prevOrientation.copy(f.orientation);
      f.model.aircraft.powerplant.out.propRpm = f.route[f.index].tag === 'stand' ? 0 : 2000;
      if (f.model.aircraft instanceof Gyroplane) f.model.aircraft.rotor.omega = (TRAFFIC.gyroRotorRpm * Math.PI) / 30;
      f.model.update(1, dt);
    }
  }

  private onRunway(end: RunwayEnd, p: THREE.Vector3): boolean {
    const dx = p.x - end.threshold[0];
    const dz = p.z - end.threshold[1];
    const u = dx * end.dir[0] + dz * end.dir[1];
    const w = -dx * end.dir[1] + dz * end.dir[0];
    return u > -150 && u < end.length + 150 && Math.abs(w) < 40 && p.y - this.groundAt(p.x, p.z) < 30;
  }

  /**
   * @param player where the pilot's aircraft is, so traffic keeps clear of it
   * @param wind the mean wind, which picks the runway in use
   */
  update(dt: number, player: THREE.Vector3 | null, wind?: Wind): void {
    if (wind && (Math.abs(wind.fromDeg - this.wind.fromDeg) >= 1 || Math.abs(wind.speedKt - this.wind.speedKt) >= 1)) {
      this.wind = { fromDeg: wind.fromDeg, speedKt: wind.speedKt };
      const changed = this.fields.some((field) => {
        const now = runwaysInUse(field, wind.fromDeg, wind.speedKt);
        return this.flyers.some((f) => f.field === field && f.end.number !== now[f.slot % now.length].number);
      });
      if (changed) this.restart();
    }
    // Which runways are taken.
    const busy = new Set<string>();
    const final = new Set<string>();
    for (const f of this.flyers) {
      const tag = f.route[f.index].tag;
      const key = `${f.field.name} ${f.end.number}`;
      if (tag === 'runway') busy.add(key);
      if (tag === 'final' && f.lift < 5) final.add(key);
    }

    for (const f of this.flyers) {
      const near = player === null || Math.hypot(player.x - f.position.x, player.z - f.position.z) < TRAFFIC.drawDistance_m;
      if (near && !f.model) this.ensureModel(f);
      if (f.model) f.model.object.visible = near;

      const here = f.route[f.index];
      const key = `${f.field.name} ${f.end.number}`;
      const playerThere = player !== null && this.onRunway(f.end, player);
      let moving = true;
      if (f.wait > 0) {
        f.wait -= dt;
        moving = false;
      } else if (here.tag === 'stand' && f.s === 0 && this.taxiingOut(f)) moving = false;
      else if (here.tag === 'hold' && (busy.has(key) || final.has(key) || playerThere)) moving = false;
      else if (here.h === 0 && here.tag !== 'runway' && player !== null) {
        // Taxiing: stop short of the pilot's aircraft.
        const ahead = f.route[(f.index + 2) % f.route.length];
        if (Math.hypot(player.x - ahead.x, player.z - ahead.z) < 18) moving = false;
      }

      // Go around: ease up over an occupied runway, and ease back down once past. A visitor
      // then flies a circuit and comes in again, rather than floating down past the far end.
      const taken = playerThere || busy.has(key);
      if (f.role === 'tour' && here.tag === 'final') {
        if (!f.resume && taken) {
          f.resume = f.route;
          this.switchRoute(f, sampleRoute(circuitRoute(f.end, PERFORMANCE[f.kind], this.height(f))));
          continue;
        }
        // Back on final after the circuit, well short of the threshold, with the runway clear.
        const short = Math.hypot(f.position.x - f.end.threshold[0], f.position.z - f.end.threshold[1]);
        if (f.resume && !taken && f.lift < 1 && short > 250 && f.index < f.route.length / 4) {
          this.switchRoute(f, f.resume);
          f.resume = null;
          continue;
        }
      }
      const ground = here.tag === 'runway';
      let wanted = 0;
      if ((here.tag === 'final' || (f.lift > 0 && ground)) && taken) wanted = Math.max(0, TRAFFIC.goAroundHeight_m - here.h);
      if (!ground || f.lift > 0) f.lift += THREE.MathUtils.clamp(wanted - f.lift, -TRAFFIC.climbRate_mps * dt, TRAFFIC.climbRate_mps * 2 * dt);

      if (moving) {
        // An extra circuit is flown slower, to open up a gap behind whoever was in the way.
        f.speed = Math.max(2, here.v) * ((f.resume || f.lift > 1) && here.h > 0 ? 0.85 : 1);
        f.s += f.speed * dt;
        const total = f.route[f.route.length - 1].s;
        if (f.s >= total) {
          f.s -= total;
          f.index = 0;
          if (f.role === 'tour' && !f.resume) {
            // Home again: wait at the stand, then go out and come back another way.
            f.joins++;
            this.plan(f);
            f.wait = TRAFFIC.standTime_s;
            f.s = 0;
          }
        }
        while (f.index < f.route.length - 1 && f.route[f.index + 1].s <= f.s) {
          // Never skip past a holding point without stopping at it.
          f.index++;
          if (f.route[f.index].tag === 'hold') {
            f.s = f.route[f.index].s;
            break;
          }
        }
      }
      // Far-off aircraft keep their timetable but need no posing.
      if (near) this.place(f, dt);
      else {
        const q = f.route[f.index];
        f.position.set(q.x, this.levels.get(f.field)! + q.h, q.z);
        f.heading = this.headingAt(f);
      }
    }
  }
}
