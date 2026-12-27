import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/aircraft';
import { drawGauge } from '../src/cockpit/gauges';
import type { InstrumentReadings } from '../src/cockpit/instruments';

// The magnetic compass card: black, with white figures and graduations, the figures 20 % larger
// than first drawn. Draws onto a stand-in canvas that records what was asked for.

const CX = 300;
const R = 100;
/** Figure height as a share of the radius: 1.2 times the first version's 0.22 (photo style 0.42). */
const FIGURE = { plain: 0.264, photo: 0.504 };
const POINTS = /^([NESW]|\d{1,2})$/;

function draw(id: keyof typeof AIRCRAFT, compassDeg: number) {
  const gauge = AIRCRAFT[id].panel!.gauges.find((g) => g.kind === 'compass')!;
  const figures: Array<{ x: number; colour: string; size: number }> = [];
  const marks: Array<{ x: number; colour: string }> = [];
  const cards: string[] = [];
  let x0 = 0;
  const state: Record<string, unknown> = {};
  const actions: Record<string, (...a: never[]) => void> = {
    fillText: (s: string, x: number) => void (POINTS.test(s) && figures.push({ x, colour: String(state.fillStyle), size: Number(/(\d+)px/.exec(String(state.font))![1]) })),
    fillRect: () => void cards.push(String(state.fillStyle)),
    moveTo: (x: number) => { x0 = x; },
    stroke: () => void marks.push({ x: x0, colour: String(state.strokeStyle) }),
  };
  const gradient = { addColorStop: () => {} };
  const ctx = new Proxy(state, {
    get: (t, k: string) => actions[k] ?? (k.startsWith('create') ? () => gradient : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  drawGauge(ctx, gauge, { compassDeg } as InstrumentReadings, CX, 200, R);
  return { gauge, figures, marks, card: cards[cards.length - 1] };
}

const FITTED = (Object.keys(AIRCRAFT) as Array<keyof typeof AIRCRAFT>).filter((id) => AIRCRAFT[id].panel?.gauges.some((g) => g.kind === 'compass'));

describe.each(FITTED)('%s compass card', (id) => {
  it('is black with white figures and graduations, 20 % larger figures, none overlapping', () => {
    for (const heading of [0, 44, 180, 345]) {
      const { gauge, figures, marks, card } = draw(id, heading);
      expect(card).toBe('#050505');
      expect(figures.length).toBeGreaterThanOrEqual(2);
      const size = Math.round(R * (gauge.style === 'photo' ? FIGURE.photo : FIGURE.plain));
      const white = gauge.style === 'photo' ? '#f4f4f0' : '#ffffff';
      for (const f of figures) {
        expect(f.colour).toBe(white);
        expect(f.size).toBe(size);
      }
      expect(marks.filter((m) => m.colour === white).length).toBeGreaterThan(8);
      const xs = figures.map((f) => f.x).sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThan(size * 1.35); // two digits of Arial are 1.12 wide; leave a clear gap
    }
  });
});

it('every aircraft with a magnetic compass is covered', () => expect(FITTED.length).toBe(7));
