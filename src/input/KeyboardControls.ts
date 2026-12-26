import type { Keyboard } from './keyboard';
import { rampAxis } from './axis';
import { KEYBOARD } from './inputConfig';
import type { ActionId, KeyBindings } from './bindings';
import { neutralControls, type ControlState } from './controls';

/**
 * Flight controls from the keyboard. Keys are on/off, so held keys move the stick and
 * pedals progressively (and they spring back to centre when released) rather than
 * slamming them to full deflection. Throttle and prop lever stay where they are left.
 */
export class KeyboardControls {
  readonly state: ControlState = neutralControls();

  /** Keys that belong to something else just now (the free camera's WASD), so don't fly the aircraft. */
  ignore: ReadonlySet<string> = new Set();

  constructor(
    private readonly keys: Keyboard,
    private readonly bindings: KeyBindings,
  ) {}

  private held(id: ActionId): boolean {
    const shift = this.keys.isDown('ShiftLeft') || this.keys.isDown('ShiftRight');
    return this.bindings.of(id).some((k) => {
      const code = k.replace('Shift+', '');
      return !this.ignore.has(code) && this.keys.isDown(code) && (code === k || shift);
    });
  }

  private dir(neg: ActionId, pos: ActionId): number {
    return (this.held(pos) ? 1 : 0) - (this.held(neg) ? 1 : 0);
  }

  /** +1 while nose-up trim is held, -1 nose down. */
  trimDirection(): number {
    return this.dir('trimDown', 'trimUp');
  }

  update(dt: number): void {
    const s = this.state;
    s.pitch = rampAxis(s.pitch, this.dir('pitchDown', 'pitchUp'), dt, KEYBOARD.deflectRate, KEYBOARD.centreRate);
    s.roll = rampAxis(s.roll, this.dir('rollLeft', 'rollRight'), dt, KEYBOARD.deflectRate, KEYBOARD.centreRate);
    s.yaw = rampAxis(s.yaw, this.dir('yawLeft', 'yawRight'), dt, KEYBOARD.deflectRate, KEYBOARD.centreRate);
    const lever = (v: number, d: number) => Math.min(1, Math.max(0, v + d * KEYBOARD.leverRate * dt));
    s.throttle = lever(s.throttle, this.dir('throttleDown', 'throttleUp'));
    s.propLever = lever(s.propLever, this.dir('rpmDown', 'rpmUp'));
    s.brakeLeft = s.brakeRight = this.held('brakes') ? 1 : 0;
    s.prerotator = this.held('prerotator') ? 1 : 0;
  }
}
