// Paint on the sealed runways of the region airfields, after the CASA Part 139 Manual of
// Standards: a threshold line, "piano key" stripes and the runway number at each end, with
// L or R on parallel runways, then a dashed centreline. Sizes in m.
import { mergeRunways } from './trafficRoutes';

type Point = [number, number];
/** One painted bar: from a to b, `width` wide. */
export interface Bar { a: Point; b: Point; width: number }

/** Number of piano keys for a runway width (MOS 8.17: 18, 23, 30 and 45 m). */
export const stripeCount = (width: number): number => (width >= 45 ? 12 : width >= 30 ? 8 : width >= 23 ? 6 : 4);

const LINE_W = 1.2; // threshold line
const KEY = { from: 3, length: 30, width: 1.8 };
/** Characters: 9 m high, starting 12 m past the piano keys. */
const CHAR = { from: KEY.from + KEY.length + 12, height: 9, width: 3, stroke: 0.75, gap: 1.6, letterGap: 6 };

type Stroke = [number, number, number, number]; // u0, v0, u1, v1 on a 2 x 4 grid
const SEG: Record<string, Stroke> = {
  a: [0, 4, 2, 4], b: [2, 4, 2, 2], c: [2, 2, 2, 0], d: [0, 0, 2, 0], e: [0, 0, 0, 2], f: [0, 2, 0, 4], g: [0, 2, 2, 2],
};
const digit = (segments: string): Stroke[] => [...segments].map((s) => SEG[s]);
const GLYPHS: Record<string, Stroke[]> = {
  '0': digit('abcdef'), '1': [[1, 0, 1, 4]], '2': digit('abged'), '3': digit('abcdg'), '4': digit('fgbc'),
  '5': digit('afgcd'), '6': digit('afgedc'), '7': digit('abc'), '8': digit('abcdefg'), '9': digit('abfgcd'),
  L: digit('fed'), R: [...digit('abfeg'), [0.6, 2, 2, 0]],
};

/**
 * The thick "aiming point" stripes and thin "touchdown zone" stripes either side of the centreline,
 * after CASA Part 139 MOS 8.22 to 8.25; only for
 * sealed runways at least 30 m wide and 1,500 m long. `from` is metres in from the threshold and `offset` is the
 * middle of the stripe either side of the centreline.
 */
export function distanceMarkings(width: number, length: number): Array<{ from: number; length: number; width: number; offset: number; aiming: boolean }> {
  // Mapped centrelines can end a few metres short (Essendon 17/35 is 1,503 m, mapped 1,493 m).
  if (width < 30 || length < 1490) return [];
  // Width of each thick stripe, and the gap between the inner edges of the pair.
  const [thick, gap] = width >= 45 ? [9, 23] : [6, 17];
  const thin = 3;
  const aim = length < 800 ? 150 : length < 1200 ? 250 : length < 2400 ? 300 : 400;
  const aimLength = length < 800 ? 30 : length < 2400 ? 45 : 60;
  const out = [{ from: aim, length: aimLength, width: thick, offset: gap / 2 + thick / 2, aiming: true }];
  const furthest = length < 900 ? 300 : length < 1200 ? 450 : length < 1500 ? 600 : length < 2400 ? 750 : 900;
  const marks = length < 900 ? [300] : [150, 300, 450, 600, 750, 900].filter((d) => d <= furthest);
  for (const from of marks) {
    // None beside the aiming point, and the middle of the runway is left clear.
    if (Math.abs(from - aim) <= 50 || (from > 150 && from + 22.5 > length / 2 - 275)) continue;
    out.push({ from, length: 22.5, width: thin, offset: gap / 2 + thin / 2, aiming: false });
  }
  return out;
}

/** All the paint for one airfield's sealed runways. */
export function runwayMarkings(runways: ReadonlyArray<{ ref: string; surface: string; width: number; line: Point[] }>): Bar[] {
  const sealed = runways.filter((r) => r.surface === 'sealed');
  const bars: Bar[] = [];
  for (const strip of mergeRunways(sealed)) {
    const width = Math.max(...sealed.filter((r) => r.ref === strip.ref).map((r) => r.width));
    const length = Math.hypot(strip.b[0] - strip.a[0], strip.b[1] - strip.a[1]);
    const dir: Point = [(strip.b[0] - strip.a[0]) / length, (strip.b[1] - strip.a[1]) / length];
    const bearing = (Math.atan2(dir[0], -dir[1]) * 180) / Math.PI;
    const off = (n: string, deg: number) => Math.abs(((((parseInt(n, 10) * 10 - deg) % 360) + 540) % 360) - 180);
    const [first, second] = strip.ref.split('/');
    const atA = off(first, bearing) <= off(second, bearing) ? first : second;
    for (const [threshold, d, name] of [[strip.a, dir, atA], [strip.b, [-dir[0], -dir[1]], atA === first ? second : first]] as Array<[Point, Point, string]>) {
      // u is metres to the landing pilot's right, v is metres in from the threshold.
      const at = (u: number, v: number): Point => [threshold[0] + d[0] * v - d[1] * u, threshold[1] + d[1] * v + d[0] * u];
      const bar = (u0: number, v0: number, u1: number, v1: number, w: number) => bars.push({ a: at(u0, v0), b: at(u1, v1), width: w });
      bar(-width / 2, LINE_W / 2, width / 2, LINE_W / 2, LINE_W);
      const half = stripeCount(width) / 2;
      const gap = width >= 45 ? 1.7 : 1.5;
      for (let k = 0; k < half; k++) {
        const u = gap / 2 + KEY.width / 2 + k * (KEY.width + gap);
        for (const side of [-1, 1]) bar(side * u, KEY.from, side * u, KEY.from + KEY.length, KEY.width);
      }
      const write = (text: string, v: number) => {
        const span = text.length * CHAR.width + (text.length - 1) * CHAR.gap;
        [...text].forEach((ch, i) => {
          const left = -span / 2 + i * (CHAR.width + CHAR.gap);
          for (const [u0, v0, u1, v1] of GLYPHS[ch]) {
            bar(left + (u0 / 2) * CHAR.width, v + (v0 / 4) * CHAR.height, left + (u1 / 2) * CHAR.width, v + (v1 / 4) * CHAR.height, CHAR.stroke);
          }
        });
      };
      for (const m of distanceMarkings(width, length)) {
        for (const side of [-1, 1]) bar(side * m.offset, m.from, side * m.offset, m.from + m.length, m.width);
      }
      // Parallel runways: the letter sits below the number, as the pilot sees it.
      const letter = name.replace(/[0-9]/g, '');
      if (letter) write(letter, CHAR.from);
      write(name.replace(/[LR]/, '').padStart(2, '0'), CHAR.from + (letter ? CHAR.height + CHAR.letterGap : 0));
    }
    // Dashed centreline between the two numbers.
    const clear = CHAR.from + 2 * CHAR.height + CHAR.letterGap + 12;
    for (let s = clear; s + 30 < length - clear; s += 50) {
      const p = (t: number): Point => [strip.a[0] + dir[0] * t, strip.a[1] + dir[1] * t];
      bars.push({ a: p(s), b: p(s + 30), width: 0.9 });
    }
  }
  return bars;
}
