// Key bindings, laid out as in the Battle of Britain sim: every action has a label, a group and its keys, every one
// can be changed on the Controls screen, and no key is ever bound twice. A key is a KeyboardEvent code, optionally
// with "Shift+" in front.

export type Group = 'Flight' | 'Engine' | 'Views' | 'Game' | 'Wind';
export const GROUPS: Group[] = ['Flight', 'Engine', 'Views', 'Game', 'Wind'];

const LIST = [
  ['pitchDown', 'Stick forward (nose down)', 'Flight', ['ArrowUp']],
  ['pitchUp', 'Stick back (nose up)', 'Flight', ['ArrowDown']],
  ['rollLeft', 'Roll left', 'Flight', ['ArrowLeft']],
  ['rollRight', 'Roll right', 'Flight', ['ArrowRight']],
  ['yawLeft', 'Rudder left', 'Flight', ['KeyZ']],
  ['yawRight', 'Rudder right', 'Flight', ['KeyX']],
  ['trimUp', 'Elevator trim nose up (hold)', 'Flight', ['KeyG']],
  ['trimDown', 'Elevator trim nose down (hold)', 'Flight', ['KeyT']],
  ['brakes', 'Brakes (hold)', 'Flight', ['KeyB']],
  ['flapsDown', 'Flaps down a stage (WW2 fighters)', 'Flight', ['KeyF']],
  ['flapsUp', 'Flaps up a stage (WW2 fighters)', 'Flight', ['Shift+KeyF']],
  ['gearToggle', 'Undercarriage up / down (WW2 fighters)', 'Flight', ['KeyR']],
  ['boostCutOut', 'Boost cut-out, +12 lb (Spitfire, Hurricane)', 'Engine', ['KeyA']],
  ['mixtureCutOff', 'Mixture: idle cut-off / full rich (Spitfire, Hurricane, Bf 109)', 'Engine', ['Shift+KeyM']],
  ['lookDown', 'Look down at the cockpit controls on / off', 'Views', ['Backquote']],
  ['autoRudder', 'Auto-coordinated rudder', 'Flight', ['KeyU']],
  ['keyboardFlight', 'Keyboard flight keys on / off', 'Flight', ['KeyK']],
  ['mouseStick', 'Mouse stick on / off', 'Flight', ['Shift+KeyJ']],
  ['throttleUp', 'Throttle open', 'Engine', ['KeyW', 'Equal', 'PageUp']],
  ['throttleDown', 'Throttle close', 'Engine', ['KeyS', 'Minus', 'PageDown']],
  ['rpmUp', 'rpm lever up', 'Engine', ['KeyE', 'Home']],
  ['rpmDown', 'rpm lever down', 'Engine', ['KeyD', 'End']],
  ['engineStart', 'Start / stop engine', 'Engine', ['KeyL']],
  ['prerotator', 'Rotor prerotator (gyro, hold)', 'Engine', ['KeyQ']],
  ['cockpit', 'Cockpit / outside view', 'Views', ['KeyC']],
  ['outside', 'Next view', 'Views', ['KeyV']],
  ['instruments', 'Instruments on / off', 'Views', ['KeyI']],
  ['labels', 'Place names on / off', 'Views', ['KeyY']],
  ['nextAircraft', 'Next aircraft', 'Game', ['Tab']],
  ['restart', 'Restart here', 'Game', ['Backspace']],
  ['resetApron', 'Reset to apron', 'Game', ['Shift+KeyA']],
  ['resetThreshold', 'Reset to runway threshold', 'Game', ['Shift+KeyG']],
  ['physicsPause', 'Pause', 'Game', ['KeyP']],
  ['help', 'Key list', 'Game', ['KeyH']],
  ['controls', 'Controls screen', 'Game', ['KeyO']],
  ['joystickPanel', 'Joystick panel', 'Game', ['KeyJ']],
  ['measure', 'Measure point', 'Game', ['KeyM']],
  ['testBlock', 'Throw test block', 'Game', ['Shift+KeyT']],
  ['axisMarker', 'Axis markers', 'Game', ['Shift+KeyX']],
  ['windPreset', 'Next wind preset', 'Wind', ['KeyN']],
  ['windSlower', 'Wind speed −', 'Wind', ['BracketLeft']],
  ['windFaster', 'Wind speed +', 'Wind', ['BracketRight']],
  ['windBack', 'Wind direction −', 'Wind', ['Comma']],
  ['windVeer', 'Wind direction +', 'Wind', ['Period']],
  ['gustDown', 'Gusts −', 'Wind', ['Semicolon']],
  ['gustUp', 'Gusts +', 'Wind', ['Quote']],
  ['turbulence', 'Turbulence level', 'Wind', ['Slash']],
] as const satisfies ReadonlyArray<readonly [string, string, Group, readonly string[]]>;

export type ActionId = (typeof LIST)[number][0];
export const ACTIONS = LIST.map(([id, label, group, keys]) => ({ id: id as ActionId, label, group: group as Group, keys: [...keys] as string[] }));

export const KEYS_KEY = 'cfs.keys.v1';
/** Where the Battle of Britain sim keeps its keys (both games are served from the same site). */
export const BOB_KEYS_KEY = 'bob1940.keys';

/** Keys that can't be bound: Esc (the menu), the number keys (views and start positions) and the modifiers alone. */
export const reserved = (code: string): boolean => /^(Escape|Digit\d|(Shift|Control|Alt|Meta)(Left|Right))$/.test(code);

/** A key's combination from a keydown event: "Shift+KeyF", or "KeyF". */
export const comboOf = (e: { code: string; shiftKey?: boolean }): string =>
  e.shiftKey && !e.code.startsWith('Shift') ? `Shift+${e.code}` : e.code;

const NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Comma: ',', Period: '.', Slash: '/', Semicolon: ';',
  Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '`', Minus: '−', Equal: '+',
};

/** A key as the player reads it: "Shift+F", "↑", "Num 4". */
export function keyLabel(key: string): string {
  const shift = key.startsWith('Shift+');
  const code = shift ? key.slice(6) : key;
  const name = NAMES[code] ?? code.replace(/^Key/, '').replace(/^Numpad/, 'Num ');
  return shift ? `Shift+${name}` : name;
}

export type Store = Pick<Storage, 'getItem' | 'setItem'> | null;

const defaults = () => Object.fromEntries(ACTIONS.map((a) => [a.id, [...a.keys]])) as Record<ActionId, string[]>;

export class KeyBindings {
  keys = defaults();

  constructor(private readonly storage: Store = null) {
    try {
      const saved = JSON.parse(storage?.getItem(KEYS_KEY) ?? 'null') as Record<string, string[]> | null;
      if (saved) {
        for (const a of ACTIONS) if (Array.isArray(saved[a.id])) this.keys[a.id] = saved[a.id];
        if (!saved.trimUp) this.addTrimKeys();
        // Keys saved before flaps and undercarriage: one the player uses for something else stays there.
        for (const id of ['flapsDown', 'flapsUp', 'gearToggle', 'boostCutOut', 'lookDown', 'mixtureCutOff'] as const) if (!saved[id]) this.keys[id] = this.keys[id].filter((k) => !this.user(k, id));
      } else {
        this.importBattleOfBritain();
      }
    } catch {
      this.keys = defaults();
    }
  }

  /** Keys saved before there was trim: T and G move to it from their old uses. */
  private addTrimKeys(): void {
    if (this.keys.testBlock.join() === 'KeyT') this.keys.testBlock = ['Shift+KeyT'];
    if (this.keys.resetApron.join() === 'KeyG') this.keys.resetApron = ['Shift+KeyA'];
    // A key the player has given to something else stays there.
    for (const id of ['trimUp', 'trimDown'] as const) this.keys[id] = this.keys[id].filter((k) => !this.user(k, id));
  }

  /** Take over any key changed in the Battle of Britain sim, for the actions both games have. */
  private importBattleOfBritain(): void {
    const bob = JSON.parse(this.storage?.getItem(BOB_KEYS_KEY) ?? 'null') as { keys?: Record<string, string[]> } | null;
    for (const a of ACTIONS) {
      // autoRudder, help and so on keep their keys unless Battle of Britain has the same action.
      const key = bob?.keys?.[a.id]?.[0];
      // Trim keys are the other way round here (G up, T down), by choice.
      if (a.id === 'trimUp' || a.id === 'trimDown') continue;
      if (key && !this.keys[a.id].includes(key)) this.bind(a.id, key, false);
    }
  }

  of(id: ActionId): string[] {
    return this.keys[id];
  }

  /** The action's keys as text, e.g. "W / + / PageUp". */
  text(id: ActionId): string {
    return this.keys[id].map(keyLabel).join(' / ') || '(none)';
  }

  /** The action that uses `key`, other than `except`; null if none. */
  user(key: string, except: ActionId | null = null): ActionId | null {
    return ACTIONS.find((a) => a.id !== except && this.keys[a.id].includes(key))?.id ?? null;
  }

  /** Gives `id` this key alone. An action that had the key takes `id`'s old keys instead (a swap). */
  bind(id: ActionId, key: string, save = true): ActionId | null {
    if (reserved(key.replace('Shift+', ''))) return null;
    const other = this.user(key, id);
    const old = this.keys[id];
    this.keys[id] = [key];
    if (other) this.keys[other] = [...this.keys[other].filter((k) => k !== key), ...old];
    if (save) this.save();
    return other;
  }

  reset(): void {
    this.keys = defaults();
    this.save();
  }

  save(): void {
    try {
      this.storage?.setItem(KEYS_KEY, JSON.stringify(this.keys));
    } catch {
      // Storage blocked: the keys last until the page is closed.
    }
  }
}
