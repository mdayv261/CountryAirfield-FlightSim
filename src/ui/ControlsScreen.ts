// The Controls screen (O, or the menu), as in Battle of Britain: every action with its key and, where a joystick
// button can do it, its button. Click one to change it; a key already in use is offered as a swap.
import { ACTIONS, comboOf, GROUPS, keyLabel, reserved, type ActionId, type KeyBindings } from '../input/bindings';
import type { GamepadInput } from '../input/GamepadInput';
import { el, panel, button } from './dom';

/** Actions a joystick button can do. Brakes and prerotator are held; the rest act once per press. */
export const JOY_ACTIONS: ActionId[] = ['trimUp', 'trimDown', 'brakes', 'prerotator', 'autoRudder', 'engineStart', 'cockpit', 'outside', 'instruments', 'labels', 'nextAircraft', 'restart', 'physicsPause'];

/** The button now doing `id`, numbered as printed on the stick, or null. */
export function buttonOf(g: GamepadInput, id: ActionId): { deviceId: string; index: number } | null {
  if (id === 'brakes' || id === 'prerotator') {
    const b = g.bindings[id === 'brakes' ? 'brakeLeft' : 'prerotator'];
    return b?.kind === 'button' ? b : null;
  }
  return g.extras.actions[id] ?? null;
}

/** Give `id` a joystick button (or none). A button does one thing: whatever else had it lets go. */
export function assignButton(g: GamepadInput, id: ActionId, ref: { deviceId: string; index: number } | null): void {
  const clear = (a: ActionId) => {
    if (a === 'brakes') {
      delete g.bindings.brakeLeft;
      delete g.bindings.brakeRight;
    } else if (a === 'prerotator') delete g.bindings.prerotator;
    else delete g.extras.actions[a];
  };
  if (ref) {
    for (const a of JOY_ACTIONS) {
      const b = buttonOf(g, a);
      if (a !== id && b && b.deviceId === ref.deviceId && b.index === ref.index) clear(a);
    }
  }
  clear(id);
  if (ref) {
    const binding = { deviceId: ref.deviceId, kind: 'button' as const, index: ref.index, cal: { min: 0, max: 1, centre: 0, deadzone: 0, invert: false } };
    if (id === 'brakes') g.bindings.brakeLeft = g.bindings.brakeRight = binding;
    else if (id === 'prerotator') g.bindings.prerotator = binding;
    else g.extras.actions[id] = { deviceId: ref.deviceId, index: ref.index };
  }
  g.save();
}

export class ControlsScreen {
  private readonly el: HTMLDivElement;
  private note = '';
  private stop: () => void = () => {};
  private swap: { id: ActionId; key: string; other: ActionId } | null = null;

  constructor(
    parent: HTMLElement,
    private readonly bindings: KeyBindings,
    private readonly pads: GamepadInput,
    private readonly onJoystick: () => void,
    private readonly onChange: () => void,
  ) {
    this.el = panel(parent);
  }

  get visible(): boolean {
    return this.el.style.display !== 'none';
  }

  toggle(): void {
    this.stop();
    this.note = '';
    this.swap = null;
    this.el.style.display = this.visible ? 'none' : 'block';
    if (this.visible) this.draw();
  }

  private finish(note: string): void {
    this.stop();
    this.note = note;
    this.swap = null;
    this.onChange();
    this.draw();
  }

  private takeKey(id: ActionId): void {
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation(); // the game doesn't act on it meanwhile
      if (e.code === 'Escape') return this.finish('Cancelled.');
      if (reserved(e.code)) return;
      const key = comboOf(e);
      const other = this.bindings.user(key, id);
      if (other) {
        this.stop();
        this.swap = { id, key, other };
        this.note = `${keyLabel(key)} is used by "${labelOf(other)}". Swap the two?`;
        this.draw();
        return;
      }
      this.bindings.bind(id, key);
      this.finish(`${keyLabel(key)} now: ${labelOf(id)}.`);
    };
    window.addEventListener('keydown', onKey, { capture: true });
    this.stop = () => window.removeEventListener('keydown', onKey, { capture: true });
  }

  /** Waits for a joystick button (polling, as the browser gives no button events). */
  private takeButton(id: ActionId): void {
    const held = () => this.pads.devices.flatMap((d) => d.buttons.map((v, index) => (v > 0.5 ? { deviceId: d.id, index } : null)).filter((b) => b !== null));
    const was = new Set(held().map((b) => `${b.deviceId}/${b.index}`));
    let frame = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.finish('Cancelled.');
    };
    const look = () => {
      const b = held().find((x) => !was.has(`${x.deviceId}/${x.index}`));
      if (b) {
        assignButton(this.pads, id, b);
        this.finish(`Button ${b.index + 1} now: ${labelOf(id)}.`);
        return;
      }
      frame = requestAnimationFrame(look);
    };
    window.addEventListener('keydown', onKey, { capture: true });
    frame = requestAnimationFrame(look);
    this.stop = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey, { capture: true });
    };
  }

  private draw(): void {
    const head = el('h2', { textContent: 'Controls' });
    const note = el('p', {
      className: 'note',
      textContent: this.note || 'Click a key or a button to change it. A key already in use is offered as a swap. Esc and the number keys are fixed.',
    });
    this.el.replaceChildren(button('Close', () => this.toggle(), 'right'), head, note);
    if (this.swap) {
      const { id, key, other } = this.swap;
      this.el.append(
        el('p', {},
          button('Swap', () => {
            this.bindings.bind(id, key);
            this.finish(`${keyLabel(key)} now: ${labelOf(id)}. ${labelOf(other)} took its old keys.`);
          }),
          ' ',
          button('Cancel', () => this.finish('Cancelled.')),
        ),
      );
    }
    const columns = el('div', { style: 'column-count:2;column-gap:24px' });
    for (const g of GROUPS) {
      const table = el('table', { style: 'break-inside:avoid;margin-bottom:8px' });
      table.append(el('tr', {}, el('th', { textContent: g, style: 'font-weight:bold;text-align:left' })));
      for (const a of ACTIONS.filter((x) => x.group === g)) {
        const row = el('tr', {}, el('td', { textContent: a.label }),
          el('td', {}, button(this.bindings.text(a.id), () => {
            this.stop();
            this.swap = null;
            this.note = `Press a key for "${a.label}" (Esc to cancel)…`;
            this.draw();
            this.takeKey(a.id);
          })));
        if (JOY_ACTIONS.includes(a.id)) {
          const b = buttonOf(this.pads, a.id);
          row.append(el('td', {}, button(b ? `Btn ${b.index + 1}` : '—', () => {
            this.stop();
            this.swap = null;
            this.note = `Press a joystick button for "${a.label}" (Esc to cancel)…`;
            this.draw();
            this.takeButton(a.id);
          })));
        }
        table.append(row);
      }
      columns.append(table);
    }
    this.el.append(
      columns,
      el('p', {},
        button('Reset keys to defaults', () => {
          this.bindings.reset();
          this.finish('The keys are back to the defaults.');
        }),
        ' ',
        button('Joystick axes and calibration', () => {
          this.toggle();
          this.onJoystick();
        }),
      ),
    );
  }
}

const labelOf = (id: ActionId) => ACTIONS.find((a) => a.id === id)?.label ?? id;
