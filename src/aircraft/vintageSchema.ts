// Shape, livery and cockpit layout of the First World War aircraft, imported from the
// WW1 Dawn Patrol sim. Visual only: nothing here affects the flight.
//
// These numbers keep that project's axes, x forward, y up, z to the right (m from the centre of
// gravity); models/ww1/Ww1Model.ts turns the finished model into this sim's body axes.

/** A colour as '#rrggbb'. */
export type HexColour = string;

/** Outline proportions of the airframe, m and rad. */
export interface VintageShape {
  chord: number;
  /** Chord of the lowest wing where it is narrower (a sesquiplane). */
  lowerChord?: number;
  /** How far each wing sits ahead of the one below. */
  stagger: number;
  /** Dihedral of the lowest wing, rad (the wings above are flat). */
  lowerDihedral?: number;
  /** Wing height above the wheels' contact, for a monoplane whose wing is not the highest part. */
  wingHeight?: number;
  tailSpan: number;
  tailChord: number;
  /** The true outline of a tailplane that is not a plain wing shape (the Dr.I's triangle). */
  tailplane?: TailplaneOutline;
  /** The true outline of an all-moving rudder with no fixed fin (the Dr.I's). */
  rudder?: RudderOutline;
  /** The true side outline of the tailskid; points are [ahead of, above] where it touches the ground. */
  tailskid: {
    thickness_m: number;
    outline_m: Array<[number, number]>;
    /** A thin post from the skid up to the end of the fuselage: its two ends. */
    brace_m?: [[number, number], [number, number]];
  };
  /** Front of the cowling, m ahead of the centre of gravity (otherwise a share of the length). */
  noseX_m?: number;
  finHeight: number;
  fuselageDepth: number;
  fuselageWidth: number;
  cowlingDiameter: number;
}

/** Right half of a flat tailplane, seen from above. Points are [out from the centre line, ahead of the hinge], m. */
export interface TailplaneOutline {
  /** The elevator hinge: x and y. */
  hinge_m: [number, number];
  /** Tilt, front edge up. */
  incidence_deg: number;
  thickness_m: number;
  /** Clearance between the elevators and the fixed part. */
  gap_m: number;
  /** The fixed part, from the centre line out. */
  fixed_m: Array<[number, number]>;
  /** One elevator, with any horn that runs forward past the end of the fixed part. */
  elevator_m: Array<[number, number]>;
}

/** A rudder seen from the side, with no fixed fin. */
export interface RudderOutline {
  hingeX_m: number;
  thickness_m: number;
  /** Points are [ahead of the hinge, height], m; those ahead of the hinge are the balance area. */
  outline_m: Array<[number, number]>;
}

export interface VintageCockpit {
  /** The opening: back and front edge, half width, padded rim; frontArch closes the rim across the front at that height. */
  opening: { back: number; front: number; halfWidth: number; rimY: number; rimFrontY: number; rimRadius: number; frontArch?: number };
  floorY: number;
  /** Top of the fuselage ahead of the opening, with an optional hump over the gun breeches. */
  decking: { to: number; halfWidth: number; hump: { height: number; halfWidth: number; fade?: [number, number] } | null };
  /** Instrument board: position, height of its top edge, and lean forward (rad). */
  /** (bottomY: where it is cut off above the floor; it reaches the floor when absent.) */
  panel: { x: number; topY: number; tilt: number; bottomY?: number };
  /**
   * Rudder bar in the footwell: the tube's place, half length and greatest turn each way (rad), where
   * its cables leave the cockpit ([x, y, half width]), and how far forward the footwell goes.
   */
  rudderBar?: { x: number; y: number; halfWidth: number; travel: number; cableTo: [number, number, number]; footwellTo: number };
  /** Horns on the rudder at its hinge, and where their cables enter the fuselage ([x, y, half width]). */
  rudderHorns?: { y: number; halfWidth: number; entry: [number, number, number] };
  crashPad?: boolean;
  breechX: number;
  gunPads?: boolean;
  gunPosts?: { x: number; bottomY: number; barY: number; barHalfWidth: number };
  windscreen: { kind: 'small'; x: number; halfWidth: number; baseY: number; height: number } | null;
  sight: { kind?: undefined; ringX: number; beadX: number } | { kind: 'gunRings'; x: number; ringRadius: number };
  deckFittings?: { boltStripX: number; fillerCap: [number, number]; rearFitting: number };
  stick: { x: number };
  throttle: { x: number; y: number; z: number };
  /**
   * In the cockpit view only, the upper wing is drawn narrower front to back, to hide less of the
   * view. Both are shares of its true chord: how deep it is drawn, and how far ahead of the true
   * trailing edge its rear edge stands (none by default). The flight model keeps the true wing.
   */
  upperWingChord?: number;
  upperWingRear?: number;
  /** Its thickness there, as a share of the true wing's. */
  upperWingThickness?: number;
  /** Two openings through it there, one each side: centred z_m out, length_m front to back. */
  upperWingSlots?: { length_m: number; width_m: number; z_m: number };
  /** Things on the board that are not dials: position from its centre (x right, y up). */
  fittings: Array<{ kind: 'switches' | 'pulsator'; at_m: [number, number]; radius_m: number }>;
  style: {
    leather: HexColour;
    walls: 'linen' | 'plywood';
    wallColour: HexColour;
    frame: 'wood' | 'tube';
    frameColour?: HexColour;
    decking: HexColour;
    deckingPattern?: 'paint' | 'plywood' | 'linen' | 'bare';
    deckingGloss?: boolean;
    bezel: HexColour;
    plywood: [HexColour, HexColour];
  };
}

export interface VintageData {
  length_m: number;
  height_m: number;
  /** Wings from the top down: span and height above the lowest, m. */
  wingStack: Array<{ span: number; height: number }>;
  /** The pilot's eye. */
  eye_m: [number, number, number];
  shape: VintageShape;
  /** The guns, for show: they do not fire. */
  guns: { type: 'vickers' | 'lmg0815' | 'lewis'; muzzles_m: Array<[number, number, number]> };
  propChord_m: number;
  cockpit: VintageCockpit;
}

type Rec = Record<string, unknown>;
const isObj = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Problems in a `vintage` section, in words (empty when it is sound). */
export function vintageProblems(raw: unknown): string[] {
  if (!isObj(raw)) return ['vintage must be an object'];
  const problems: string[] = [];
  const need = (obj: unknown, path: string, keys: string[], lo: number, hi: number) => {
    if (!isObj(obj)) return void problems.push(`${path} must be an object`);
    for (const k of keys) {
      const v = obj[k];
      if (!finite(v) || v < lo || v > hi) problems.push(`${path}.${k} must be a number in ${lo}..${hi}`);
    }
  };
  const triple = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every((x) => finite(x) && Math.abs(x) <= 10);

  need(raw, 'vintage', ['length_m', 'height_m', 'propChord_m'], 0.05, 20);
  if (!triple(raw.eye_m)) problems.push('vintage.eye_m must be three numbers within ±10 m');
  if (!Array.isArray(raw.wingStack) || raw.wingStack.length < 1 || raw.wingStack.length > 3) problems.push('vintage.wingStack must list one to three wings');
  else raw.wingStack.forEach((w, i) => need(w, `vintage.wingStack[${i}]`, ['span', 'height'], 0, 20));
  need(raw.shape, 'vintage.shape', ['chord', 'stagger', 'tailSpan', 'tailChord', 'finHeight', 'fuselageDepth', 'fuselageWidth', 'cowlingDiameter'], 0, 5);
  const tail = isObj(raw.shape) ? raw.shape.tailplane : undefined;
  const rudder = isObj(raw.shape) ? raw.shape.rudder : undefined;
  const pair = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every((x) => finite(x) && Math.abs(x) <= 10);
  if (rudder !== undefined) {
    need(rudder, 'vintage.shape.rudder', ['hingeX_m', 'thickness_m'], -10, 10);
    const v = isObj(rudder) ? rudder.outline_m : undefined;
    if (!Array.isArray(v) || v.length < 3 || !v.every(pair)) problems.push('vintage.shape.rudder.outline_m must list at least three [ahead, up] points');
  }
  const skid = isObj(raw.shape) ? raw.shape.tailskid : undefined;
  need(skid, 'vintage.shape.tailskid', ['thickness_m'], 0, 1);
  if (isObj(skid)) {
    const v = skid.outline_m;
    if (!Array.isArray(v) || v.length < 3 || !v.every(pair)) problems.push('vintage.shape.tailskid.outline_m must list at least three [ahead, up] points');
    const b = skid.brace_m;
    if (b !== undefined && !(Array.isArray(b) && b.length === 2 && b.every(pair))) problems.push('vintage.shape.tailskid.brace_m must be two [ahead, up] points');
  }
  if (isObj(raw.shape) && raw.shape.noseX_m !== undefined) need(raw.shape, 'vintage.shape', ['noseX_m'], 0, 5);
  if (tail !== undefined) {
    need(tail, 'vintage.shape.tailplane', ['incidence_deg', 'thickness_m', 'gap_m'], 0, 10);
    const t = isObj(tail) ? tail : {};
    if (!pair(t.hinge_m)) problems.push('vintage.shape.tailplane.hinge_m must be [x, y]');
    for (const k of ['fixed_m', 'elevator_m']) {
      const v = t[k];
      if (!Array.isArray(v) || v.length < 3 || !v.every(pair)) problems.push(`vintage.shape.tailplane.${k} must list at least three [out, ahead] points`);
    }
  }
  const guns = isObj(raw.guns) ? raw.guns : {};
  if (!['vickers', 'lmg0815', 'lewis'].includes(guns.type as string)) problems.push('vintage.guns.type must be vickers, lmg0815 or lewis');
  if (!Array.isArray(guns.muzzles_m) || !guns.muzzles_m.every(triple)) problems.push('vintage.guns.muzzles_m must list [x, y, z] points');
  const c = isObj(raw.cockpit) ? raw.cockpit : {};
  need(c.opening, 'vintage.cockpit.opening', ['back', 'front', 'halfWidth', 'rimRadius'], -5, 5);
  need(c.decking, 'vintage.cockpit.decking', ['to', 'halfWidth'], 0, 5);
  need(c.panel, 'vintage.cockpit.panel', ['x', 'topY', 'tilt'], -5, 5);
  need(c.throttle, 'vintage.cockpit.throttle', ['x', 'y', 'z'], -5, 5);
  if (c.upperWingSlots !== undefined) need(c.upperWingSlots, 'vintage.cockpit.upperWingSlots', ['length_m', 'width_m', 'z_m'], 0, 2);
  if (c.rudderBar !== undefined) need(c.rudderBar, 'vintage.cockpit.rudderBar', ['x', 'y', 'halfWidth', 'travel', 'footwellTo'], -5, 5);
  if (c.rudderHorns !== undefined) need(c.rudderHorns, 'vintage.cockpit.rudderHorns', ['y', 'halfWidth'], 0, 2);
  need(c.stick, 'vintage.cockpit.stick', ['x'], -5, 5);
  need(c, 'vintage.cockpit', ['floorY', 'breechX'], -5, 5);
  if (!Array.isArray(c.fittings)) problems.push('vintage.cockpit.fittings must be a list');
  if (!isObj(c.style)) problems.push('vintage.cockpit.style must be an object');
  return problems;
}
