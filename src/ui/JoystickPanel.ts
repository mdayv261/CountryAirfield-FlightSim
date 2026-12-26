// Joystick panel (J), as in Battle of Britain: every raw axis and button live; choose which axis drives each
// control, reverse it, set its sensitivity and dead zone, and take its hands-off reading as neutral. Separate
// pedals or throttle units appear as further devices in the same lists.
import { ACTIONS } from '../input/bindings';
import { assignButton, buttonOf, JOY_ACTIONS } from './ControlsScreen';
import { CHANNEL_LABELS, type Channel } from '../input/controls';
import { decodeHatAxis, shortName, type GamepadInput } from '../input/GamepadInput';
import type { InputManager } from '../input/InputManager';
import { button, el, panel } from './dom';

export const SENSITIVITIES: Array<[string, number]> = [['Very high', 0.6], ['High', 0.8], ['Normal', 1], ['Low', 1.5], ['Lower', 2], ['Lowest', 2.5]];
export const DEADZONES = [0.02, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3];
const ROWS: Channel[] = ['roll', 'pitch', 'yaw', 'throttle', 'propLever', 'brakeLeft', 'brakeRight'];
const FLIGHT: Channel[] = ['roll', 'pitch', 'yaw'];
const HAT_NAMES: Record<string, string> = { '0,1': 'up', '1,1': 'up-right', '1,0': 'right', '1,-1': 'down-right', '0,-1': 'down', '-1,-1': 'down-left', '-1,0': 'left', '-1,1': 'up-left' };

/** Take each flight axis's present reading (hands off) as its neutral. */
export function setNeutral(g: GamepadInput, channels: Channel[] = FLIGHT): void {
  for (const ch of channels) {
    const b = g.bindings[ch];
    const raw = b?.kind === 'axis' ? g.raw(b) : undefined;
    // Kept within ±0.9, so each side keeps some travel.
    if (b && raw !== undefined) b.cal.centre = Math.max(-0.9, Math.min(0.9, raw));
  }
  g.save();
}

export class JoystickPanel {
  private readonly el: HTMLDivElement;
  private layout = '';

  /** The trim setting in degrees, for the aircraft being flown. */
  trimLabel: () => string = () => '';

  constructor(
    parent: HTMLElement,
    private readonly input: InputManager,
    private readonly onControls: () => void,
    /** Switch a control aid, as its key does (saved with the settings). */
    private readonly onToggle: (id: 'keyboardFlight' | 'mouseStick' | 'autoRudder') => void,
  ) {
    this.el = panel(parent);
  }

  get visible(): boolean {
    return this.el.style.display !== 'none';
  }

  toggle(): void {
    this.el.style.display = this.visible ? 'none' : 'block';
    this.layout = '';
  }

  /** Call every frame; cheap when hidden. */
  update(): void {
    if (!this.visible) return;
    const g = this.input.gamepads;
    const key = JSON.stringify([g.devices.map((d) => [d.id, d.axes.length]), g.bindings, g.extras, this.input.mouse.enabled, this.input.keyboardEnabled, this.input.aids]);
    if (key !== this.layout) {
      this.layout = key;
      this.render();
    }
    this.live();
  }

  private render(): void {
    const g = this.input.gamepads;
    const select = (value: string, options: Array<[string, string]>, change: (v: string) => void) => {
      const s = el('select', {});
      for (const [v, text] of options) s.append(el('option', { value: v, textContent: text }));
      s.value = value;
      s.addEventListener('change', () => {
        change(s.value);
        g.save();
        s.blur();
      });
      return s;
    };
    const check = (text: string, on: boolean, change: (v: boolean) => void) => {
      const box = el('input', { type: 'checkbox', checked: on });
      box.addEventListener('change', () => {
        change(box.checked);
        g.save();
        box.blur();
      });
      return el('label', {}, box, ` ${text}`);
    };
    const axes: Array<[string, string]> = [['', 'none']];
    g.devices.forEach((d, n) => d.axes.forEach((_, i) => axes.push([`${n}:${i}`, g.devices.length > 1 ? `${shortName(d.id)} axis ${i}` : `axis ${i}`])));

    const table = el('table', {});
    for (const ch of ROWS) {
      const b = g.bindings[ch];
      const n = b ? g.devices.findIndex((d) => d.id === b.deviceId) : -1;
      const now = b?.kind === 'axis' && n >= 0 ? `${n}:${b.index}` : '';
      const row = el('tr', {}, el('td', { textContent: CHANNEL_LABELS[ch] }));
      row.append(el('td', {}, select(now, axes, (v) => {
        if (!v) return g.clear(ch);
        const [dev, index] = v.split(':').map(Number);
        g.bind(ch, g.devices[dev], index);
      })));
      if (b?.kind === 'axis') {
        row.append(el('td', {}, check('reverse', b.cal.invert, (v) => (b.cal.invert = v))));
        if (FLIGHT.includes(ch)) {
          row.append(
            el('td', {}, 'sensitivity ', select(String(b.cal.curve ?? 1), SENSITIVITIES.map(([name, k]) => [String(k), `${name} (half stick ${Math.round(100 * 0.5 ** k)}%)`]), (v) => (b.cal.curve = Number(v)))),
            el('td', {}, 'dead zone ', select(String(b.cal.deadzone), DEADZONES.map((d) => [String(d), `${Math.round(d * 100)}%`]), (v) => (b.cal.deadzone = Number(v)))),
            el('td', {}, button('Set neutral', () => setNeutral(g, [ch])), ` ${b.cal.centre ? b.cal.centre.toFixed(2) : ''}`),
          );
        }
      }
      row.append(el('td', { className: 'bar' }, el('span', { id: `out-${ch}` })));
      table.append(row);
    }
    const hats: Array<[string, string]> = Array.from({ length: 10 }, (_, i) => [String(i), `axis ${i}`]);
    table.append(el('tr', {}, el('td', { textContent: 'Hat (look around)' }), el('td', {}, select(String(g.extras.hatAxis ?? 9), hats, (v) => (g.extras.hatAxis = Number(v))))));

    const toggle = (text: string, on: boolean, change: () => void) => button(`${text}: ${on ? 'ON' : 'off'}`, change);
    this.el.replaceChildren(
      button('Close', () => this.toggle(), 'right'),
      el('h2', { textContent: 'Joystick check and calibration' }),
      el('div', { id: 'joy-raw', className: 'bar' }),
      el('p', { textContent: 'To set neutral: leave the stick and twist alone (hands off), then press the button.' }),
      table,
      el('h2', { textContent: 'Stick buttons', style: 'margin-top:10px' }),
      el('p', {}, 'Trim now: ', el('span', { id: 'joy-trim' })),
      this.buttonTable(),
      el('p', {},
        button('Set all neutral (hands off)', () => setNeutral(g)),
        ' ',
        button('Clear neutral settings', () => {
          for (const ch of FLIGHT) {
            const b = g.bindings[ch];
            if (b) b.cal.centre = 0;
          }
          g.save();
        }),
        ' ',
        button('Reset to default', () => g.resetToDefaults()),
        ' ',
        ...(g.hasBattleOfBritain && g.devices.length ? [button('Copy from Battle of Britain', () => void g.importBattleOfBritain(g.devices.find((d) => d.axes.length >= 7) ?? g.devices[0]))] : []),
        ' ',
        button('Keys and buttons', () => {
          this.toggle();
          this.onControls();
        }),
      ),
      el('p', {},
        toggle('Keyboard flight keys', this.input.keyboardEnabled, () => this.onToggle('keyboardFlight')),
        ' ',
        toggle('Mouse stick', this.input.mouse.enabled, () => this.onToggle('mouseStick')),
        ' ',
        toggle('Auto-coordinated rudder', this.input.aids.autoRudder, () => this.onToggle('autoRudder')),
      ),
      el('p', { textContent: 'Sensitivity: lower softens small stick movements; full stick always gives full control. Widen the dead zone if the stick does not read 0% hands-off.' }),
    );
  }

  /** Which button does what, numbered as printed on the stick. */
  private buttonTable(): HTMLTableElement {
    const g = this.input.gamepads;
    const table = el('table', {});
    const list: Array<[string, string]> = [['', 'none']];
    g.devices.forEach((d, n) => d.buttons.forEach((_, i) => list.push([`${n}:${i}`, g.devices.length > 1 ? `${shortName(d.id)} button ${i + 1}` : `button ${i + 1}`])));
    for (const id of JOY_ACTIONS) {
      const b = buttonOf(g, id);
      const n = b ? g.devices.findIndex((d) => d.id === b.deviceId) : -1;
      const s = el('select', {});
      for (const [value, text] of list) s.append(el('option', { value, textContent: text }));
      s.value = b && n >= 0 ? `${n}:${b.index}` : '';
      s.addEventListener('change', () => {
        const [dev, index] = s.value.split(':').map(Number);
        assignButton(g, id, s.value ? { deviceId: g.devices[dev].id, index } : null);
        s.blur();
      });
      table.append(el('tr', {}, el('td', { textContent: ACTIONS.find((a) => a.id === id)!.label }), el('td', {}, s)));
    }
    return table;
  }

  private live(): void {
    const g = this.input.gamepads;
    const raw = this.el.querySelector('#joy-raw');
    if (raw) {
      raw.textContent = g.devices.length
        ? g.devices
            .map((d) => `${shortName(d.id)}\n${d.axes.map((v, i) => `axis ${i} ${v.toFixed(2).padStart(5)}`).join('   ')}\nbuttons pressed: ${d.buttons.map((v, i) => (v > 0.5 ? i + 1 : 0)).filter(Boolean).join(' ') || 'none'}   hat: ${hatName(d.axes[g.extras.hatAxis ?? 9])}`)
            .join('\n')
        : 'No joystick found: plug it in and press a button.';
    }
    const trim = this.el.querySelector('#joy-trim');
    if (trim) trim.textContent = this.trimLabel();
    for (const ch of ROWS) {
      const out = this.el.querySelector(`#out-${ch}`);
      if (out) out.textContent = `${String(Math.round(this.input.controls[ch] * 100)).padStart(4)}%`;
    }
  }
}

function hatName(v: number | undefined): string {
  if (v === undefined) return 'none';
  const h = decodeHatAxis(v);
  return HAT_NAMES[`${h.x},${h.y}`] ?? 'centred';
}
