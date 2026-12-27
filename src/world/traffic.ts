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
import { hangarSpots } from './startPositions';
import type { RegionAirfield } from './regionAirfields';
import {
  circuitRoute, circuitTrip, PERFORMANCE, regionField, rulesFor, runwaysInUse, sampleRoute, tourRoute,
  type Field, type Join, type Kind, type RunwayEnd, type Sample,
} from './trafficRoutes';

// Other aircraft. Every airfield has four, and Tyabb four more that start parked. Each trip's
// purpose is picked at random: circuit practice (touch-and-goes), or departing and coming back
// to join the circuit. Afterwards they taxi in and park, on the apron or in front of a hangar,
// and set off again later. They follow set routes (they are not flown by the physics).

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
  /** Shortest and longest time parked between trips, s. */
  parked_s: [30, 180] as const,
  /** No more than this many of a field's aircraft are out at once. */
  maxOut: 4,
  /** Most touch-and-go circuits in one practice trip. */
  maxLaps: 4,
  gyroRotorRpm: 330,
};

export const TYABB_FIELD: Field = {
  name: 'Tyabb',
  runways: [{ ref: '17/35', a: [RUNWAYS.main.cx, RUNWAYS.length / 2], b: [RUNWAYS.main.cx, -RUNWAYS.length / 2] }],
  stands: [[75, -310], [96, -310], [117, -310], [136, -310]],
  taxiways: [],
  // The stands, the four on the apron, then two in front of the big hangars.
  spots: [[75, -310], [96, -310], [117, -310], [136, -310], [66, -356], [90, -356], [114, -356], [162, -388], [182, -330], [182, -372]],
  lanes: [-326, -326, -326, -326, -340, -340, -340, -388, -330, -372],
};

export interface Wind { fromDeg: number; speedKt: number }

export interface Flyer {
  field: Field;
  kind: Kind;
  /** The purpose of this trip: circuit practice, or a departure and return. */
  role: 'circuit' | 'tour';
  parked: boolean;
  /** Broken in a collision: out of the traffic until repaired. */
  wrecked: boolean;
  solid: Solid | null;
  /** Where it last parked (index into the field's spots), and where this trip ends. */
  spot: number;
  dest: number;
  /** Route index where the full-stop approach begins. */
  landing: number;
  /** 0 tail down (sitting on the tailwheel) to 1 tail up (flying attitude). */
  tail: number;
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
  /** While going around it flies one circuit, then picks up its own route again here. */
  resume: Sample[] | null;
  resumeAt: number;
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

  private player: THREE.Vector3 | null = null;

  constructor(private readonly groundAt: (x: number, z: number) => number, airfields: RegionAirfield[] = [], private readonly random: () => number = Math.random) {
    this.fields = [
      TYABB_FIELD,
      ...airfields.filter((f) => f.runways.length && !f.airport).map((f) => {
        const field = regionField(f);
        return { ...field, spots: [...field.stands, ...hangarSpots(f)] };
      }),
    ];
    for (const field of this.fields) {
      const count = { circuit: 0, tour: 0 };
      // Tyabb's four apron aircraft come after its four flying ones.
      const parked = field === TYABB_FIELD ? PARKED : [];
      for (let slot = 0; slot < 4 + parked.length; slot++) {
        const own = parked[slot - 4];
        const kind = own ? own[0] : KINDS[Math.floor(random() * KINDS.length)];
        const role = random() < 0.5 ? 'circuit' : 'tour';
        const spot = own ? field.spots!.findIndex((p) => p[0] === own[1] && p[1] === own[2]) : slot;
        this.flyers.push({
          field, kind, role, slot, order: own ? slot : count[role]++, spot, dest: spot, landing: 0, parked: false, wrecked: false, solid: null, tail: 0,
          end: runwaysInUse(field, 0, 0)[0], join: 'downwind', joins: 0, route: [], s: 0, index: 0, wait: 0, lift: 0, bank: 0,
          heading: 0, speed: 0, position: new THREE.Vector3(), orientation: new THREE.Quaternion(), model: null, resume: null, resumeAt: 0,
        });
      }
      this.levels.set(field, groundAt((field.runways[0].a[0] + field.runways[0].b[0]) / 2, (field.runways[0].a[1] + field.runways[0].b[1]) / 2));
    }
    this.restart();
    // Tyabb's aircraft exist from the start; the others are built when first approached.
    for (const f of this.flyers) if (f.field === TYABB_FIELD) this.ensureModel(f);
  }

  private addSolid(kind: Kind, object: THREE.Object3D): Solid {
    let hull = this.hulls.get(kind);
    if (!hull) {
      // Sampled with the model at the origin, so it can be shared by every aircraft of this type.
      const fresh = build(kind);
      fresh.update(1, 0);
      hull = sampleHull(fresh.object);
      this.hulls.set(kind, hull);
    }
    const solid = new Solid(hull, object.position, object.quaternion);
    this.solids.push(solid);
    return solid;
  }

  private ensureModel(f: Flyer): AircraftModel {
    if (f.model) return f.model;
    f.model = build(f.kind);
    this.object.add(f.model.object);
    if (f.route.length) this.place(f, 0);
    f.solid = this.addSolid(f.kind, f.model.object);
    return f.model;
  }

  /**
   * Take the aircraft that was collided with out of the traffic. Returns its model and velocity
   * (world, m/s) for the wreck, or null if it is not one of ours.
   */
  knockDown(solid: Solid): { object: THREE.Object3D; velocity: THREE.Vector3 } | null {
    const f = this.flyers.find((q) => q.solid === solid);
    if (!f?.model || f.wrecked) return null;
    f.wrecked = true;
    f.model.object.visible = false;
    this.solids.splice(this.solids.indexOf(solid), 1);
    const speed = f.parked ? 0 : f.speed;
    return { object: f.model.object, velocity: new THREE.Vector3(Math.sin(f.heading) * speed, 0, -Math.cos(f.heading) * speed) };
  }

  /** Put every wrecked aircraft back into the traffic. */
  repair(): void {
    for (const f of this.flyers) {
      if (!f.wrecked) continue;
      f.wrecked = false;
      f.model!.object.visible = true;
      this.solids.push(f.solid!);
    }
  }

  /** The flying aircraft that have been built, Tyabb's first. */
  get flying(): ReadonlyArray<THREE.Object3D> {
    return this.flyers.flatMap((f) => (f.model ? [f.model.object] : []));
  }

  private height(f: Flyer): number {
    return rulesFor(f.field.name).height ?? PERFORMANCE[f.kind].height;
  }

  private spotsOf(field: Field): ReadonlyArray<readonly [number, number]> {
    return field.spots ?? field.stands;
  }

  /** A free parking spot for the end of a trip: not taken, not booked, and not where you are. */
  private freeSpot(f: Flyer): number {
    const spots = this.spotsOf(f.field);
    const taken = new Set<number>();
    for (const q of this.flyers) {
      if (q === f || q.field !== f.field || q.wrecked) continue;
      if (q.route.length) taken.add(q.dest);
      if (q.parked) taken.add(q.spot);
    }
    const you = this.player;
    const free = spots.map((_, i) => i).filter((i) => !taken.has(i) && !(you && Math.hypot(you.x - spots[i][0], you.z - spots[i][1]) < 14));
    return free.length ? free[Math.floor(this.random() * free.length)] : f.spot;
  }

  /** Plan the next trip from where the flyer is parked, for the runway now in use. */
  private plan(f: Flyer): void {
    const inUse = runwaysInUse(f.field, this.wind.fromDeg, this.wind.speedKt);
    const p = PERFORMANCE[f.kind];
    const spots = this.spotsOf(f.field);
    const from: [number, number] = [spots[f.spot][0], spots[f.spot][1]];
    f.end = inUse[f.slot % inUse.length];
    f.dest = this.freeSpot(f);
    const to: [number, number] = [spots[f.dest][0], spots[f.dest][1]];
    if (f.role === 'circuit') {
      const laps = 2 + Math.floor(this.random() * (TRAFFIC.maxLaps - 1));
      f.route = sampleRoute(circuitTrip(f.field, f.end, p, this.height(f), from, to, laps), false);
    } else {
      const rules = rulesFor(f.field.name);
      f.join = rules.joins[(f.order + f.joins) % rules.joins.length];
      f.route = sampleRoute(tourRoute(f.field, f.end, p, this.height(f), from, f.join, to), false);
    }
    let i = f.route.length - 1;
    while (i > 0 && f.route[i].tag !== 'final') i--;
    while (i > 0 && f.route[i - 1].tag === 'final') i--;
    f.landing = i;
    f.s = 0;
    f.index = 0;
  }

  private parkedTime(): number {
    const [lo, hi] = TRAFFIC.parked_s;
    return lo + this.random() * (hi - lo);
  }

  /** Back to the starting picture: some flying circuits, some parked, some on their way back in. */
  restart(): void {
    for (const f of this.flyers) {
      f.route = [];
      // Tyabb's apron four go back where they started; the rest to the stand of their own number.
      const own = f.slot >= 4 ? PARKED[f.slot - 4] : undefined;
      f.spot = own ? this.spotsOf(f.field).findIndex((p) => p[0] === own[1] && p[1] === own[2]) : f.slot;
      f.parked = !!own || (f.role === 'tour' && f.order % 2 === 0);
    }
    for (const f of this.flyers) {
      const apron = f.slot >= 4;
      f.joins = 0;
      f.resume = null;
      this.plan(f);
      const sharing = this.flyers.filter((q) => q.field === f.field && q.slot < 4 && q.role === f.role).length;
      f.wait = f.parked ? (apron ? 40 + this.random() * 400 : 5 + f.order * 30) : 0;
      if (!f.parked && f.role === 'circuit') {
        // Spread round the first circuit.
        const from = f.route.findIndex((q) => q.tag === 'air');
        const to = f.route.findIndex((q, i) => i > from && q.tag === 'final');
        f.s = f.route[from].s + (f.route[to].s - f.route[from].s) * ((f.order / sharing + 0.2) % 1);
      } else if (!f.parked) {
        // Well out, on its way back in.
        let far = 0;
        const c = f.end.threshold;
        for (const q of f.route) if (q.tag === 'air' && Math.hypot(q.x - c[0], q.z - c[1]) > 5500) far = q.s;
        f.s = far - (f.order > 1 ? 2000 : 0);
      }
      f.index = this.indexAt(f, f.s);
      f.lift = 0;
      f.bank = 0;
      f.speed = f.route[f.index].v;
      f.heading = this.headingAt(f);
      f.tail = f.route[f.index].h > 0 ? 1 : 0;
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

  /**
   * Change route without moving: join it at the matching point on final. Refused (false) while
   * the two approaches are not yet in line, so an aircraft never jumps sideways.
   */
  private switchRoute(f: Flyer, route: Sample[], around?: number): boolean {
    const at = f.route[f.index];
    let best = 0;
    let nearest = Infinity;
    route.forEach((q, i) => {
      // `around` picks the right circuit of a trip that has several finals.
      const near = around === undefined || Math.abs(i - around) < 120;
      const d = q.tag === 'final' && near ? Math.hypot(q.x - at.x, q.z - at.z) : Infinity;
      if (d < nearest) [nearest, best] = [d, i];
    });
    const q = route[best];
    if (Math.abs((q.x - at.x) * -f.end.dir[1] + (q.z - at.z) * f.end.dir[0]) > 5) return false;
    f.route = route;
    f.s = q.s + (at.x + (f.s - at.s) * f.end.dir[0] - q.x) * f.end.dir[0] + (at.z + (f.s - at.s) * f.end.dir[1] - q.z) * f.end.dir[1];
    f.index = this.indexAt(f, f.s);
    return true;
  }

  /** Still on its way out: taxiing from the parking spot to the runway. */
  private departing(f: Flyer): boolean {
    const tag = f.route[f.index].tag;
    return !f.parked && f.s < f.route[f.route.length - 1].s / 2 && (tag === 'stand' || tag === 'taxi' || tag === 'hold');
  }

  /**
   * A parked aircraft waits while the field is busy enough or another is taxiing out, and
   * lets whichever has been ready longest go first.
   */
  private mustStayParked(f: Flyer): boolean {
    const others = this.flyers.filter((q) => q !== f && q.field === f.field && !q.wrecked);
    return others.filter((q) => !q.parked).length >= TRAFFIC.maxOut || others.some((q) => this.departing(q) || (q.parked && q.wait < f.wait));
  }

  private headingAt(f: Flyer): number {
    // At the end of a trip, keep the direction it arrived in.
    const last = f.route.length - 1;
    const i = f.resume ? f.index : Math.min(f.index, last - 2);
    const a = f.route[i];
    const b = f.route[(i + 2) % f.route.length];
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

    // Taildraggers sit on their tailwheel. The tail comes up as the take-off run gathers
    // speed, stays up in flight, and settles again as the landing roll slows.
    const legs = data.gear.legs;
    const main = legs[0].position_m;
    const tailLeg = data.gear.layout === 'taildragger' ? legs.find((l) => l.name === 'tailwheel') : undefined;
    let pitch = 0;
    let wheels = -Math.min(...legs.map((l) => l.position_m[1]));
    if (tailLeg) {
      const sit = Math.atan2(tailLeg.position_m[1] - main[1], tailLeg.position_m[2] - main[2]);
      const lift = PERFORMANCE[f.kind].lift;
      const up = h > 0.3 ? 1 : f.route[f.index].tag === 'runway' ? THREE.MathUtils.smoothstep(f.speed, lift * 0.4, lift * 0.75) : 0;
      f.tail = dt > 0 ? f.tail + THREE.MathUtils.clamp(up - f.tail, -0.7 * dt, 1.2 * dt) : up;
      pitch = sit * (1 - f.tail);
      // Height of the centre of gravity with the main wheels on the ground at this attitude.
      wheels = -(main[1] * Math.cos(pitch) - main[2] * Math.sin(pitch));
    }
    const y = Math.max(base + h, here + Math.min(h, 80)) + wheels;

    const want = this.headingAt(f);
    const turn = Math.atan2(Math.sin(want - f.heading), Math.cos(want - f.heading));
    const step = dt > 0 ? turn * Math.min(1, dt * 4) : turn;
    f.heading += step;
    const bank = h > 3 && dt > 0 ? THREE.MathUtils.clamp(Math.atan(((step / dt) * f.speed) / GRAVITY), -0.6, 0.6) : 0;
    f.bank += (bank - f.bank) * Math.min(1, dt * 3);
    const climb = span > 0 ? Math.atan2(b.h - a.h, span) : 0;
    this.euler.set(THREE.MathUtils.clamp(climb, -0.25, 0.25) + pitch, -f.heading, -f.bank);
    f.position.set(x, y, z);
    f.orientation.setFromEuler(this.euler);
    if (f.model) {
      const body = f.model.aircraft.body;
      body.position.copy(f.position);
      body.orientation.copy(f.orientation);
      body.prevPosition.copy(f.position);
      body.prevOrientation.copy(f.orientation);
      f.model.aircraft.powerplant.out.propRpm = f.parked ? 0 : 2000;
      if (f.model.aircraft instanceof Gyroplane) f.model.aircraft.rotor.omega = f.parked ? 0 : (TRAFFIC.gyroRotorRpm * Math.PI) / 30;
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
    this.player = player;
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
      if (f.parked || f.wrecked) continue;
      const tag = f.route[f.index].tag;
      const key = `${f.field.name} ${f.end.number}`;
      if (tag === 'runway') busy.add(key);
      if (tag === 'final' && f.lift < 5) final.add(key);
    }

    for (const f of this.flyers) {
      if (f.wrecked) continue;
      const near = player === null || Math.hypot(player.x - f.position.x, player.z - f.position.z) < TRAFFIC.drawDistance_m;
      if (near && !f.model) this.ensureModel(f);
      if (f.model) f.model.object.visible = near;

      const here = f.route[f.index];
      const key = `${f.field.name} ${f.end.number}`;
      const playerThere = player !== null && this.onRunway(f.end, player);
      let moving = true;
      if (f.parked) {
        f.wait -= dt;
        moving = false;
        if (f.wait <= 0 && !this.mustStayParked(f)) {
          // Off again, for a purpose picked at random.
          f.role = this.random() < 0.5 ? 'circuit' : 'tour';
          this.plan(f);
          f.parked = false;
        }
      } else if (here.tag === 'hold' && (busy.has(key) || final.has(key) || playerThere)) moving = false;
      else if (here.h === 0 && here.tag !== 'runway' && player !== null) {
        // Taxiing: stop short of the pilot's aircraft.
        const ahead = f.route[(f.index + 2) % f.route.length];
        if (Math.hypot(player.x - ahead.x, player.z - ahead.z) < 18) moving = false;
      }

      // Go around: ease up over an occupied runway, and ease back down once past. A visitor
      // then flies a circuit and comes in again, rather than floating down past the far end.
      const taken = playerThere || busy.has(key);
      // Only for the approach to a full stop: before a touch-and-go it just passes over.
      if (here.tag === 'final' && (f.resume || f.index >= f.landing)) {
        if (!f.resume && taken) {
          const trip = f.route;
          const at = f.index;
          if (this.switchRoute(f, sampleRoute(circuitRoute(f.end, PERFORMANCE[f.kind], this.height(f))))) {
            f.resume = trip;
            f.resumeAt = at;
            continue;
          }
        }
        // Back on final after the circuit, well short of the threshold, with the runway clear.
        const short = Math.hypot(f.position.x - f.end.threshold[0], f.position.z - f.end.threshold[1]);
        if (f.resume && !taken && f.lift < 1 && short > 250 && f.index < f.route.length / 4 && this.switchRoute(f, f.resume, f.resumeAt)) {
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
          if (f.resume) {
            f.s -= total;
            f.index = 0;
          } else {
            // Trip over: park here until next time.
            f.s = total;
            f.parked = true;
            f.spot = f.dest;
            f.joins++;
            f.wait = this.parkedTime();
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
