import { bipolarAxis, defaultCalibration, unipolarAxis, type AxisCalibration } from './axis';
import { BIPOLAR, type Channel } from './controls';
import { GAMEPAD } from './inputConfig';

/** One snapshot of a connected device. Buttons are read as analogue values 0..1. */
export interface DeviceSnapshot {
  id: string;
  index: number;
  mapping: string;
  axes: number[];
  buttons: number[];
}

/**
 * Where a channel reads from. Devices are matched by their id string (stable across
 * reloads and USB ports), so a joystick and a separate set of pedals each keep their
 * own bindings. Inputs are numbered axes first, then buttons.
 */
export interface Binding {
  deviceId: string;
  kind: 'axis' | 'button';
  index: number;
  cal: AxisCalibration;
}

export type Bindings = Partial<Record<Channel, Binding>>;

export interface ButtonRef {
  deviceId: string;
  index: number;
}

/** Joystick settings beyond the flight channels: buttons that work actions, and the hat axis. */
export interface Extras {
  actions: Record<string, ButtonRef>;
  hatAxis?: number;
}

/** Where the Battle of Britain sim keeps its joystick settings (both games are served from the same site). */
export const BOB_JOYSTICK_KEY = 'bob1940.joystick';

type PadSource = () => ReadonlyArray<Gamepad | null>;

const browserPads: PadSource = () =>
  typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];

/** Short readable device name (Gamepad ids include vendor/product codes). */
export function shortName(id: string): string {
  return id.replace(/\s*\(.*?\)\s*/g, ' ').replace(/Vendor:.*$/i, '').trim().slice(0, 40) || id.slice(0, 40);
}

/**
 * Joysticks, yokes, pedals and gamepads through the browser Gamepad API. Browsers only
 * reveal a device after a button is pressed while the page has focus.
 */
export class GamepadInput {
  devices: DeviceSnapshot[] = [];
  bindings: Bindings;
  extras: Extras = { actions: {} };
  private wasHeld: Record<string, boolean> = {};

  /** Version of the defaults the saved bindings were made with (1 = before profiles existed). */
  private defaultsVersion: number;

  constructor(
    private readonly source: PadSource = browserPads,
    private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage(),
  ) {
    this.bindings = this.load();
    this.defaultsVersion = this.loadDefaultsVersion();
    try {
      const saved = JSON.parse(storage?.getItem(GAMEPAD.extrasKey) ?? 'null') as Extras | null;
      if (saved?.actions) this.extras = saved;
    } catch {
      // Unreadable: start with none.
    }
  }

  /** True while the button that works `action` is down. */
  held(action: string): boolean {
    const ref = this.extras.actions[action];
    return !!ref && (this.device(ref.deviceId)?.buttons[ref.index] ?? 0) > 0.5;
  }

  /** True once for each press of the button that works `action`. */
  pressed(action: string): boolean {
    const now = this.held(action);
    const was = this.wasHeld[action];
    this.wasHeld[action] = now;
    return now && !was;
  }

  /** True if Battle of Britain joystick settings are saved in this browser. */
  get hasBattleOfBritain(): boolean {
    return this.battleOfBritain() !== null;
  }

  private battleOfBritain(): BobMapping | null {
    try {
      const m = JSON.parse(this.storage?.getItem(BOB_JOYSTICK_KEY) ?? 'null') as BobMapping | null;
      return m?.roll && m.pitch && m.yaw && m.throttle ? m : null;
    } catch {
      return null;
    }
  }

  /** Copy the axes, neutral settings, sensitivity, dead zones, hat and buttons set in Battle of Britain. */
  importBattleOfBritain(d: DeviceSnapshot): boolean {
    const m = this.battleOfBritain();
    if (!m) return false;
    for (const [ch, name] of [['roll', 'roll'], ['pitch', 'pitch'], ['yaw', 'yaw']] as const) {
      const a = m[name];
      this.bindings[ch] = {
        deviceId: d.id,
        kind: 'axis',
        index: a.axis,
        cal: { min: -1, max: 1, centre: m.centres?.[a.axis] ?? 0, deadzone: a.deadzone ?? GAMEPAD.deadzone, invert: a.invert, curve: a.curve ?? 1 },
      };
    }
    this.bindings.throttle = axisBinding(d, m.throttle.axis, 0.02, m.throttle.invert);
    if (m.hat) this.extras.hatAxis = m.hat.axis;
    const brake = m.buttons?.brake ?? -1;
    if (brake >= 0) this.bindings.brakeLeft = this.bindings.brakeRight = buttonBinding(d, brake);
    const view = m.buttons?.view ?? -1;
    if (view >= 0) this.extras.actions.cockpit = { deviceId: d.id, index: view };
    for (const id of ['trimUp', 'trimDown']) {
      const index = m.buttons?.[id] ?? -1;
      if (index >= 0) this.extras.actions[id] = { deviceId: d.id, index };
    }
    this.save();
    return true;
  }

  /** Read every connected device (call once per frame). */
  poll(): void {
    this.devices = [];
    for (const p of this.source()) {
      if (!p || !p.connected) continue;
      this.devices.push({
        id: p.id,
        index: p.index,
        mapping: p.mapping,
        axes: Array.from(p.axes),
        buttons: p.buttons.map((b) => b.value),
      });
    }
    if (Object.keys(this.bindings).length === 0) {
      const d = pickDefaultDevice(this.devices);
      if (d) this.applyDefaults(d);
    } else if (this.defaultsVersion < GAMEPAD.defaultsVersion) {
      this.topUpFromProfiles();
    }
  }

  /**
   * Saved bindings made before a device had a profile: add the profile's channels that are
   * still unbound (e.g. rudder and throttle), leaving everything the user set alone. Runs once,
   * as soon as a profiled device is connected.
   */
  private topUpFromProfiles(): void {
    let found = false;
    for (const d of this.devices) {
      const profile = profileFor(d);
      if (!profile) continue;
      found = true;
      // Before version 5: take the Battle of Britain layout if there is one, else fill in missing channels.
      if (this.defaultsVersion < 5) {
        if (this.importBattleOfBritain(d)) continue;
        for (const [ch, b] of Object.entries(profile.bindings(d)) as [Channel, Binding][]) {
          if (!this.bindings[ch]) this.bindings[ch] = b;
        }
        this.extras.actions = { ...profile.actions?.(d), ...this.extras.actions };
      }
      this.addTrimButtons(d, profile);
    }
    if (found) {
      this.defaultsVersion = GAMEPAD.defaultsVersion;
      this.save();
    }
  }

  /** Trim buttons (new in version 6): as set in Battle of Britain, else the profile's, if the button is free. */
  private addTrimButtons(d: DeviceSnapshot, profile: DeviceProfile): void {
    const bob = this.battleOfBritain()?.buttons;
    const used = new Set([
      ...Object.values(this.extras.actions).map((r) => r.index),
      ...Object.values(this.bindings).filter((b) => b.kind === 'button').map((b) => b.index),
    ]);
    for (const id of ['trimUp', 'trimDown']) {
      const index = bob?.[id] ?? profile.actions?.(d)[id]?.index ?? -1;
      if (index >= 0 && !this.extras.actions[id] && !used.has(index)) this.extras.actions[id] = { deviceId: d.id, index };
    }
  }

  device(id: string): DeviceSnapshot | undefined {
    return this.devices.find((d) => d.id === id);
  }

  /** All inputs of a device as one list: axes, then buttons. */
  static inputs(d: DeviceSnapshot): number[] {
    return [...d.axes, ...d.buttons];
  }

  /** Raw reading for a binding, or undefined if its device is not connected. */
  raw(b: Binding): number | undefined {
    const d = this.device(b.deviceId);
    if (!d) return undefined;
    return b.kind === 'axis' ? d.axes[b.index] : d.buttons[b.index];
  }

  /** Calibrated value for a channel, or undefined if it is unbound or the device is absent. */
  read(channel: Channel): number | undefined {
    const b = this.bindings[channel];
    if (!b) return undefined;
    const raw = this.raw(b);
    if (raw === undefined) return undefined;
    return BIPOLAR[channel] ? bipolarAxis(raw, b.cal) : unipolarAxis(raw, b.cal);
  }

  /**
   * Hat switch (POV) direction from the first device that has one: x right +1, y up +1, both
   * 0 when centred. Known joysticks report it as one axis (see DEVICE_PROFILES); standard-
   * mapped gamepads use the d-pad buttons.
   */
  hat(): { x: number; y: number } {
    for (const d of this.devices) {
      const axis = profileFor(d) ? (this.extras.hatAxis ?? profileFor(d)!.hatAxis) : undefined;
      if (axis !== undefined && d.axes[axis] !== undefined) {
        const h = decodeHatAxis(d.axes[axis]);
        if (h.x !== 0 || h.y !== 0) return h;
      } else if (d.mapping === 'standard' && d.buttons.length >= 16) {
        const x = (d.buttons[15] > 0.5 ? 1 : 0) - (d.buttons[14] > 0.5 ? 1 : 0);
        const y = (d.buttons[12] > 0.5 ? 1 : 0) - (d.buttons[13] > 0.5 ? 1 : 0);
        if (x !== 0 || y !== 0) return { x, y };
      }
    }
    return { x: 0, y: 0 };
  }

  /** Bind a channel to input number `input` (axes first, then buttons) of a device. */
  bind(channel: Channel, d: DeviceSnapshot, input: number): void {
    const kind = input < d.axes.length ? 'axis' : 'button';
    const index = kind === 'axis' ? input : input - d.axes.length;
    // Buttons (and triggers) rest at 0 and run to 1.
    const cal = kind === 'axis' ? defaultCalibration(GAMEPAD.deadzone) : { min: 0, max: 1, centre: 0, deadzone: 0, invert: false };
    this.bindings[channel] = { deviceId: d.id, kind, index, cal };
    this.save();
  }

  clear(channel: Channel): void {
    delete this.bindings[channel];
    this.save();
  }

  resetToDefaults(): void {
    this.bindings = {};
    this.extras = { actions: {} };
    const d = pickDefaultDevice(this.devices);
    if (d) this.applyDefaults(d);
    this.save();
  }

  /**
   * Sensible first-time bindings. A "standard" gamepad: left stick = ailerons/elevator,
   * right stick X = rudder, right trigger = throttle, left trigger = both brakes.
   * Any other device (flight sticks): X = ailerons, Y = elevator; bind the rest by hand.
   */
  applyDefaults(d: DeviceSnapshot): void {
    this.defaultsVersion = GAMEPAD.defaultsVersion;
    const profile = profileFor(d);
    if (profile) {
      Object.assign(this.bindings, profile.bindings(d));
      Object.assign(this.extras.actions, profile.actions?.(d));
      this.importBattleOfBritain(d);
      this.save();
      return;
    }
    const axis = (index: number): Binding => ({ deviceId: d.id, kind: 'axis', index, cal: defaultCalibration(GAMEPAD.deadzone) });
    const trigger = (index: number): Binding => ({
      deviceId: d.id,
      kind: 'button',
      index,
      cal: { min: 0, max: 1, centre: 0, deadzone: 0, invert: false },
    });
    if (d.axes.length >= 2) {
      this.bindings.roll = axis(0);
      this.bindings.pitch = axis(1);
    }
    if (d.mapping === 'standard') {
      if (d.axes.length >= 3) this.bindings.yaw = axis(2);
      if (d.buttons.length > 7) {
        this.bindings.throttle = trigger(7);
        this.bindings.brakeLeft = trigger(6);
        this.bindings.brakeRight = trigger(6);
      }
    }
    this.save();
  }

  save(): void {
    try {
      this.storage?.setItem(GAMEPAD.defaultsVersionKey, String(this.defaultsVersion));
      this.storage?.setItem(GAMEPAD.storageKey, JSON.stringify(this.bindings));
      this.storage?.setItem(GAMEPAD.extrasKey, JSON.stringify(this.extras));
    } catch {
      // Storage may be blocked (private window); bindings then last for this session only.
    }
  }

  private loadDefaultsVersion(): number {
    try {
      const v = Number(this.storage?.getItem(GAMEPAD.defaultsVersionKey));
      return Number.isFinite(v) && v > 0 ? v : 1;
    } catch {
      return 1;
    }
  }

  private load(): Bindings {
    try {
      const text = this.storage?.getItem(GAMEPAD.storageKey);
      return text ? (JSON.parse(text) as Bindings) : {};
    } catch {
      return {};
    }
  }
}

/**
 * Built-in profiles for joysticks whose axis layout we know, so they work without binding
 * by hand. Axis numbers are as the browser reports them (Gamepad API, non-standard mapping).
 */
interface DeviceProfile {
  match: RegExp;
  bindings(d: DeviceSnapshot): Bindings;
  /** Buttons that work actions. */
  actions?(d: DeviceSnapshot): Record<string, ButtonRef>;
  /** Axis that carries the hat switch, if any. */
  hatAxis?: number;
}

const HAT_TOLERANCE = 0.1; // the positions are 0.286 apart

/**
 * A hat switch reported as a single axis (how browsers expose most joysticks' POV hat):
 * eight positions from −1 (up) in steps of 2/7 clockwise to +1 (up-left); centred reads
 * outside ±1 (about 1.29). Only a reading close to one of the eight counts: until the joystick
 * is first moved the browser reports 0, which is between two positions, not a direction.
 */
export function decodeHatAxis(v: number): { x: number; y: number } {
  const step = Math.round(((v + 1) * 7) / 2); // 0 = up, 2 = right, 4 = down, 6 = left
  const near = step >= 0 && step <= 7 && Math.abs((step * 2) / 7 - 1 - v) < HAT_TOLERANCE;
  if (!near) return { x: 0, y: 0 };
  const a = (step * Math.PI) / 4;
  // (+ 0 turns a rounded −0 into 0.)
  return { x: Math.round(Math.sin(a)) + 0, y: Math.round(Math.cos(a)) + 0 };
}

const axisBinding = (d: DeviceSnapshot, index: number, deadzone: number, invert = false): Binding => ({
  deviceId: d.id,
  kind: 'axis',
  index,
  cal: { min: -1, max: 1, centre: 0, deadzone, invert },
});

const buttonBinding = (d: DeviceSnapshot, index: number): Binding => ({
  deviceId: d.id,
  kind: 'button',
  index,
  cal: { min: 0, max: 1, centre: 0, deadzone: 0, invert: false },
});

export const DEVICE_PROFILES: DeviceProfile[] = [
  {
    // Logitech Extreme 3D Pro, set up as in the Battle of Britain sim: X, Y, then axis 5 = twist (rudder),
    // axis 6 = throttle slider (reads −1 pushed fully forward, so inverted), axis 9 = hat switch.
    // Button 5 = trim nose up, button 3 = trim nose down, button 12 = brakes, button 10 = cockpit / outside view, thumb button 2 = gyro prerotator (hold).
    match: /extreme 3d/i,
    hatAxis: 9,
    bindings: (d) => ({
      roll: axisBinding(d, 0, GAMEPAD.deadzone),
      pitch: axisBinding(d, 1, GAMEPAD.deadzone),
      yaw: axisBinding(d, 5, GAMEPAD.deadzone),
      throttle: axisBinding(d, 6, 0.02, true),
      brakeLeft: buttonBinding(d, 11),
      brakeRight: buttonBinding(d, 11),
      prerotator: buttonBinding(d, 1),
    }),
    actions: (d) => ({
      cockpit: { deviceId: d.id, index: 9 },
      trimUp: { deviceId: d.id, index: 4 },
      trimDown: { deviceId: d.id, index: 2 },
    }),
  },
];

function profileFor(d: DeviceSnapshot): DeviceProfile | undefined {
  return DEVICE_PROFILES.find((p) => p.match.test(d.id) && d.axes.length >= 7);
}

/** Names that suggest a flight controller rather than, say, a keyboard receiver. */
const FLIGHT_DEVICE = /stick|joy|yoke|flight|hotas|throttle|extreme 3d|x52|x56|t\.?16000|gamepad|controller|xbox|playstation|dualsense|dualshock/i;
const NOT_FLIGHT_DEVICE = /keyboard|keychron|receiver|mouse|unifying/i;

/**
 * Device to give default bindings: a standard-mapped gamepad, else one whose name looks
 * like a flight controller, else the first one that is not obviously a keyboard or mouse
 * receiver (some wireless keyboard dongles report themselves as game controllers).
 */
export function pickDefaultDevice(devices: DeviceSnapshot[]): DeviceSnapshot | undefined {
  const usable = devices.filter((d) => d.axes.length >= 2);
  return (
    usable.find((d) => d.mapping === 'standard') ??
    usable.find((d) => FLIGHT_DEVICE.test(d.id)) ??
    usable.find((d) => !NOT_FLIGHT_DEVICE.test(d.id))
  );
}

interface BobAxis {
  axis: number;
  invert: boolean;
  curve?: number;
  deadzone?: number;
}
interface BobMapping {
  roll: BobAxis;
  pitch: BobAxis;
  yaw: BobAxis;
  throttle: BobAxis;
  hat?: { axis: number };
  buttons?: Record<string, number>;
  centres?: Record<number, number>;
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}
