import type { GaugeData } from '../aircraft/schema';
import type { InstrumentReadings } from './instruments';

// Dial faces copied, as closely as a drawing allows, from the owner's photograph of a
// Super-Decathlon panel. Angles here are degrees clockwise from 12 o'clock.

type C = CanvasRenderingContext2D;
const DEG = Math.PI / 180;
const WHITE = '#f4f4f0';
const GOLD = '#e0a12c';
const MPH_PER_KT = 1.15078;

const at = (cx: number, cy: number, r: number, a: number): [number, number] => [cx + r * Math.sin(a * DEG), cy - r * Math.cos(a * DEG)];

function text(c: C, s: string, x: number, y: number, size: number, colour = WHITE, weight = 'bold'): void {
  c.fillStyle = colour;
  c.font = `${weight} ${Math.max(5, Math.round(size))}px Arial, Helvetica, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(s, x, y);
}

function line(c: C, a: [number, number], b: [number, number], width: number, colour = WHITE): void {
  c.strokeStyle = colour;
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(...a);
  c.lineTo(...b);
  c.stroke();
}

const tick = (c: C, cx: number, cy: number, a: number, r0: number, r1: number, width: number, colour = WHITE) =>
  line(c, at(cx, cy, r0, a), at(cx, cy, r1, a), width, colour);

function poly(c: C, points: Array<[number, number]>, colour: string): void {
  c.fillStyle = colour;
  c.beginPath();
  points.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)));
  c.closePath();
  c.fill();
}

function disc(c: C, x: number, y: number, r: number, colour: string): void {
  c.fillStyle = colour;
  c.beginPath();
  c.arc(x, y, r, 0, 2 * Math.PI);
  c.fill();
}

function band(c: C, cx: number, cy: number, r: number, width: number, a0: number, a1: number, colour: string): void {
  c.strokeStyle = colour;
  c.lineWidth = width;
  c.beginPath();
  c.arc(cx, cy, r, (a0 - 90) * DEG, (a1 - 90) * DEG);
  c.stroke();
}

const face = (c: C, cx: number, cy: number, R: number) => {
  disc(c, cx, cy, R, '#2b2c2e');
  disc(c, cx, cy, R * 0.93, '#121314');
};

/** A plain white pointer from the centre, with a short tail and hub. */
function pointer(c: C, cx: number, cy: number, a: number, len: number, width: number, colour = WHITE): void {
  poly(c, [at(cx, cy, width, a - 90), at(cx, cy, len * 0.8, a - 3), at(cx, cy, len, a), at(cx, cy, len * 0.8, a + 3), at(cx, cy, width, a + 90), at(cx, cy, len * 0.18, a + 180)], colour);
  disc(c, cx, cy, width * 1.5, '#33353a');
}

/** Straight-line interpolation through [value, angle] points, held at the ends. */
export function through(points: ReadonlyArray<readonly [number, number]>, value: number): number {
  if (value <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [v0, a0] = points[i - 1];
    const [v1, a1] = points[i];
    if (value <= v1) return a0 + ((value - v0) / (v1 - v0)) * (a1 - a0);
  }
  return points[points.length - 1][1];
}

/** Airspeed dial: MPH round the outside (not evenly spaced), knots inside. */
export const ASI_MPH: ReadonlyArray<readonly [number, number]> = [[0, 0], [40, 35], [60, 65], [80, 100], [100, 130], [120, 163], [140, 197], [160, 230], [200, 280], [260, 335]];

function asi(c: C, g: GaugeData, kt: number, cx: number, cy: number, R: number): void {
  face(c, cx, cy, R);
  const ang = (mph: number) => through(ASI_MPH, mph);
  const fromKt = (v: number) => ang(v * MPH_PER_KT);
  if (g.green) band(c, cx, cy, R * 0.84, R * 0.1, fromKt(g.green[0]), fromKt(g.green[1]), '#2fae55');
  if (g.yellow) band(c, cx, cy, R * 0.84, R * 0.1, fromKt(g.yellow[0]), fromKt(g.yellow[1]), '#e9c53a');
  for (let v = 40; v <= 260; v += 5) tick(c, cx, cy, ang(v), R * (v % 20 === 0 ? 0.74 : 0.8), R * 0.9, R * (v % 20 === 0 ? 0.03 : 0.015));
  if (g.redline !== undefined) tick(c, cx, cy, fromKt(g.redline), R * 0.7, R * 0.92, R * 0.06, '#e0302a');
  for (const v of [40, 60, 80, 100, 120, 140, 160, 200, 260]) text(c, `${v}`, ...at(cx, cy, R * 0.61, ang(v)), R * 0.14);
  text(c, 'AIRSPEED', cx, cy - R * 0.76, R * 0.13);
  text(c, 'MPH', cx, cy - R * 0.58, R * 0.1);
  text(c, 'KNOTS', cx, cy - R * 0.4, R * 0.09, GOLD);
  for (let k = 40; k <= 220; k += 20) text(c, `${k}`, ...at(cx, cy, R * 0.38, fromKt(k)), R * 0.09, GOLD);
  pointer(c, cx, cy, fromKt(kt), R * 0.8, R * 0.05);
}

/** Tacho: hundreds of rpm, 5 to 35, with the hour meter window. */
const tachAngle = (rpm: number) => -139 + Math.max(0, Math.min(3600, rpm)) * (274 / 3500);

function tacho(c: C, rpm: number, cx: number, cy: number, R: number): void {
  face(c, cx, cy, R);
  for (let h = 5; h <= 35; h++) tick(c, cx, cy, tachAngle(h * 100), R * (h % 5 === 0 ? 0.74 : 0.82), R * 0.9, R * (h % 5 === 0 ? 0.035 : 0.015));
  for (let h = 5; h <= 35; h += 5) text(c, `${h}`, ...at(cx, cy, R * 0.57, tachAngle(h * 100)), R * 0.18);
  text(c, 'R.P.M.', cx, cy - R * 0.22, R * 0.1);
  text(c, 'HUNDREDS', cx, cy - R * 0.08, R * 0.08);
  c.fillStyle = '#050505';
  c.fillRect(cx - R * 0.26, cy + R * 0.2, R * 0.52, R * 0.15);
  text(c, '0 0 6 9 1', cx, cy + R * 0.28, R * 0.09);
  text(c, 'AC', cx, cy + R * 0.66, R * 0.09);
  pointer(c, cx, cy, tachAngle(rpm), R * 0.82, R * 0.05);
}

/** Oil pressure and temperature, volts: the sim doesn't model these, so typical values. */
export function engineExtras(rpm: number): { oilPsi: number; oilTempC: number; volts: number } {
  const running = rpm > 300;
  return { oilPsi: running ? 35 + 35 * Math.max(0, Math.min(1, (rpm - 700) / 1500)) : 0, oilTempC: running ? 80 : 20, volts: running ? 14 : 12 };
}

function oilPress(c: C, psi: number, cx: number, cy: number, R: number): void {
  face(c, cx, cy, R);
  const ang = (v: number) => 200 + v * 2.8;
  band(c, cx, cy, R * 0.82, R * 0.09, ang(5), ang(50), '#8fd4c4');
  band(c, cx, cy, R * 0.82, R * 0.09, ang(50), ang(60), '#f0d23a');
  for (let v = 0; v <= 100; v += 5) tick(c, cx, cy, ang(v), R * (v % 20 === 0 ? 0.74 : 0.8), R * 0.9, R * (v % 20 === 0 ? 0.04 : 0.018));
  for (const v of [0, 65]) tick(c, cx, cy, ang(v), R * 0.7, R * 0.92, R * 0.05, '#e0302a');
  for (let v = 20; v <= 100; v += 20) text(c, `${v}`, ...at(cx, cy, R * 0.57, ang(v)), R * 0.18);
  text(c, 'OIL', cx, cy - R * 0.34, R * 0.15);
  text(c, 'PRESS', cx, cy - R * 0.17, R * 0.14);
  text(c, 'P.S.I.', cx, cy + R * 0.24, R * 0.11);
  pointer(c, cx, cy, ang(psi), R * 0.82, R * 0.05);
}

/** Two scales: temperature up the left side, pressure up the right. */
function oilTemp(c: C, tempC: number, psi: number, cx: number, cy: number, R: number): void {
  face(c, cx, cy, R);
  const left = (t: number) => 205 + ((t + 20) / 160) * 140;
  const right = (p: number) => 155 - (p / 200) * 140;
  for (let t = -20; t <= 140; t += 10) tick(c, cx, cy, left(t), R * 0.76, R * 0.9, R * 0.02);
  for (let p = 0; p <= 200; p += 10) tick(c, cx, cy, right(p), R * 0.78, R * 0.9, R * 0.018);
  for (const t of [-20, 20, 40, 60, 80, 100, 120, 140]) text(c, `${t}`, ...at(cx, cy, R * 0.6, left(t)), R * 0.11);
  for (const p of [0, 50, 100, 150, 200]) text(c, `${p}`, ...at(cx, cy, R * 0.6, right(p)), R * 0.11);
  for (const a of [left(-10), left(130), right(25), right(190)]) tick(c, cx, cy, a, R * 0.72, R * 0.92, R * 0.05, '#d8432a');
  text(c, 'TEMP', cx - R * 0.3, cy - R * 0.06, R * 0.11);
  text(c, '°C', cx - R * 0.3, cy + R * 0.09, R * 0.1);
  text(c, 'PSI', cx + R * 0.32, cy - R * 0.06, R * 0.11);
  text(c, 'OIL', cx, cy + R * 0.34, R * 0.12);
  pointer(c, cx, cy, left(tempC), R * 0.7, R * 0.04);
  pointer(c, cx, cy, right(psi), R * 0.7, R * 0.04);
}

/** Volts up the left side, amps up the right, over a green lower face. */
function volts(c: C, v: number, cx: number, cy: number, R: number): void {
  face(c, cx, cy, R);
  c.save();
  c.beginPath();
  c.arc(cx, cy, R * 0.93, 0, 2 * Math.PI);
  c.clip();
  c.fillStyle = '#2f6b25';
  c.fillRect(cx - R, cy + R * 0.12, 2 * R, R);
  c.restore();
  const left = (x: number) => 200 + (x / 40) * 140;
  const right = (x: number) => 90 - (x / 40) * 70;
  for (let x = 0; x <= 40; x += 2) tick(c, cx, cy, left(x), R * (x % 10 === 0 ? 0.74 : 0.8), R * 0.9, R * 0.02);
  for (let x = -40; x <= 40; x += 5) tick(c, cx, cy, right(x), R * (x % 10 === 0 ? 0.74 : 0.8), R * 0.9, R * 0.02);
  for (const x of [0, 10, 20, 30, 40]) text(c, `${x}`, ...at(cx, cy, R * 0.6, left(x)), R * 0.11);
  for (const x of [-40, -20, -10, 0, 10, 20, 40]) text(c, `${x}`, ...at(cx, cy, R * 0.6, right(x)), R * 0.1);
  text(c, 'VOLTS', cx - R * 0.26, cy - R * 0.08, R * 0.1);
  text(c, 'AMP', cx + R * 0.3, cy - R * 0.08, R * 0.1);
  text(c, 'BATTERY', cx + R * 0.05, cy + R * 0.32, R * 0.11);
  pointer(c, cx, cy, left(v), R * 0.72, R * 0.04);
}

function altimeter(c: C, ft: number, cx: number, cy: number, R: number): void {
  face(c, cx, cy, R);
  const h = Math.max(0, ft);
  for (let i = 0; i < 50; i++) tick(c, cx, cy, i * 7.2, R * (i % 5 === 0 ? 0.76 : 0.83), R * 0.91, R * (i % 5 === 0 ? 0.035 : 0.018));
  for (let n = 0; n < 10; n++) text(c, `${n}`, ...at(cx, cy, R * 0.62, n * 36), R * 0.2);
  text(c, 'ALT', cx - R * 0.33, cy, R * 0.13);
  // Pressure window (field QNH) and the striped low-altitude flag.
  c.fillStyle = '#050505';
  c.fillRect(cx + R * 0.34, cy - R * 0.14, R * 0.27, R * 0.28);
  text(c, '29.9', cx + R * 0.47, cy, R * 0.1);
  if (h < 10_000) {
    poly(c, [[cx - R * 0.02, cy + R * 0.14], [cx - R * 0.24, cy + R * 0.5], [cx + R * 0.14, cy + R * 0.52]], '#e8e8e4');
    for (let i = 0; i < 3; i++) line(c, [cx - R * (0.17 - i * 0.1), cy + R * 0.3], [cx - R * (0.07 - i * 0.1), cy + R * 0.5], R * 0.035, '#121314');
  }
  const tenK = ((h / 100_000) % 1) * 360;
  line(c, [cx, cy], at(cx, cy, R * 0.86, tenK), R * 0.018);
  poly(c, [at(cx, cy, R * 0.92, tenK), at(cx, cy, R * 0.8, tenK - 5), at(cx, cy, R * 0.8, tenK + 5)], WHITE);
  const thousands = ((h / 10_000) % 1) * 360;
  poly(c, [at(cx, cy, R * 0.05, thousands - 90), at(cx, cy, R * 0.3, thousands - 9), at(cx, cy, R * 0.52, thousands), at(cx, cy, R * 0.3, thousands + 9), at(cx, cy, R * 0.05, thousands + 90)], WHITE);
  pointer(c, cx, cy, ((h / 1000) % 1) * 360, R * 0.86, R * 0.035);
}

/**
 * The dark "HORIZON" instrument, after the photograph: two shaded domes, a pair of tapered white
 * wings that stay put, and a long horizon bar and bank scale that move. Level flight looks
 * exactly as pictured. Positions are fractions of the dial radius.
 */
function horizon(c: C, pitchDeg: number, bankDeg: number, cx: number, cy: number, R: number): void {
  const p = (x: number, y: number): [number, number] => [cx + x * R, cy + y * R];
  disc(c, cx, cy, R, '#2b2c2e');
  disc(c, cx, cy, R * 0.93, '#0f1012');
  // The domes: arched tops, flat bottoms, meeting in a dip at the middle.
  for (const s of [-1, 1]) {
    c.fillStyle = '#2c2427';
    c.beginPath();
    c.moveTo(...p(s * 0.6, -0.03));
    c.bezierCurveTo(...p(s * 0.62, -0.42), ...p(s * 0.5, -0.63), ...p(s * 0.32, -0.63));
    c.bezierCurveTo(...p(s * 0.13, -0.62), ...p(s * 0.05, -0.45), ...p(s * 0.05, -0.28));
    c.lineTo(...p(s * 0.05, -0.03));
    c.closePath();
    c.fill();
  }
  // Bank scale: ticks and 3 / 6 numerals round the lower three quarters, turning with the bank.
  c.save();
  c.translate(cx, cy);
  c.rotate(-bankDeg * DEG);
  for (let a = 40; a <= 320; a += 10) {
    if (a === 180) continue;
    const num = ({ 120: '6', 150: '3', 210: '3', 240: '6' } as Record<number, string>)[a];
    if (num) text(c, num, ...at(0, 0, R * 0.83, a), R * 0.13);
    else tick(c, 0, 0, a, R * 0.79, R * 0.9, R * 0.025);
  }
  for (const a of [90, 270]) tick(c, 0, 0, a, R * 0.77, R * 0.92, R * 0.045);
  tick(c, 0, 0, 180, R * 0.76, R * 0.89, R * 0.06);
  // Horizon bar, just below the wings in level flight; it moves with the pitch.
  const y = R * (0.16 + Math.max(-0.45, Math.min(0.45, pitchDeg * 0.02)));
  poly(c, [[-R * 0.72, y], [-R * 0.66, y - R * 0.022], [R * 0.66, y - R * 0.022], [R * 0.72, y], [R * 0.66, y + R * 0.022], [-R * 0.66, y + R * 0.022]], WHITE);
  c.restore();
  // Fixed wings and the lower bank index.
  for (const s of [-1, 1]) poly(c, [p(s * 0.61, -0.02), p(s * 0.07, -0.015), p(s * 0.025, 0.06), p(s * 0.61, 0.025)], WHITE);
  line(c, p(0, 0.55), p(0, 0.71), R * 0.07);
  text(c, 'HORIZON', cx, cy - R * 0.74, R * 0.14);
}

/** Wet compass: a black card with large white lettering, read through the window. */
function compass(c: C, hdg: number, cx: number, cy: number, R: number): void {
  face(c, cx, cy, R);
  const w = R * 1.66;
  const h = R * 0.98;
  const window = 34; // degrees shown either side: room between the large two-figure numbers
  c.save();
  c.beginPath();
  c.rect(cx - w / 2, cy - h / 2, w, h);
  c.clip();
  c.fillStyle = '#050505';
  c.fillRect(cx - w / 2, cy - h / 2, w, h);
  const pxPerDeg = w / 2 / window;
  const base = Math.floor((hdg - window - 15) / 5) * 5;
  for (let d = base; d <= hdg + window + 15; d += 5) {
    // Read from behind, so higher headings are to the left of the lubber line.
    const x = cx - (d - hdg) * pxPerDeg;
    const major = d % 30 === 0;
    line(c, [x, cy + h / 2], [x, cy + h / 2 - h * (d % 10 === 0 ? 0.26 : 0.15)], R * (d % 10 === 0 ? 0.035 : 0.02));
    if (major) {
      const n = ((d % 360) + 360) % 360;
      text(c, ({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' } as Record<number, string>)[n] ?? `${n / 10}`, x, cy - h * 0.1, R * 0.504, WHITE, 'normal');
    }
  }
  c.restore();
  line(c, [cx, cy - h / 2], [cx, cy + h / 2], R * 0.035, '#e0302a');
  text(c, 'COMPASS', cx, cy + R * 0.7, R * 0.11);
}

/** Manifold pressure, inches of mercury, in the same style as the other engine dials. */
function manifold(c: C, inHg: number, cx: number, cy: number, R: number): void {
  face(c, cx, cy, R);
  const ang = (v: number) => -135 + ((Math.max(10, Math.min(35, v)) - 10) / 25) * 270;
  band(c, cx, cy, R * 0.83, R * 0.08, ang(15), ang(29), '#2fae55');
  for (let v = 10; v <= 35; v++) tick(c, cx, cy, ang(v), R * (v % 5 === 0 ? 0.73 : 0.82), R * 0.9, R * (v % 5 === 0 ? 0.04 : 0.018));
  for (let v = 10; v <= 35; v += 5) text(c, `${v}`, ...at(cx, cy, R * 0.55, ang(v)), R * 0.18);
  text(c, 'MAP', cx, cy - R * 0.22, R * 0.14);
  text(c, 'IN. HG', cx, cy + R * 0.36, R * 0.13);
  pointer(c, cx, cy, ang(inHg), R * 0.82, R * 0.05);
}

function turn(c: C, dps: number, slipDeg: number, cx: number, cy: number, R: number): void {
  face(c, cx, cy, R);
  for (const s of [-1, 1]) for (const a of [90, 110]) tick(c, cx, cy, s * a, R * 0.74, R * 0.9, R * 0.04);
  text(c, 'L', cx - R * 0.66, cy + R * 0.42, R * 0.15);
  text(c, 'R', cx + R * 0.66, cy + R * 0.42, R * 0.15);
  // The aeroplane seen from behind: 20 degrees of bank is a standard-rate (2 minute) turn.
  c.save();
  c.translate(cx, cy);
  c.rotate(Math.max(-30, Math.min(30, (dps / 3) * 20)) * DEG);
  poly(c, [[-R * 0.68, -R * 0.02], [0, -R * 0.07], [R * 0.68, -R * 0.02], [R * 0.68, R * 0.02], [0, R * 0.05], [-R * 0.68, R * 0.02]], WHITE);
  line(c, [-R * 0.22, -R * 0.2], [R * 0.22, -R * 0.2], R * 0.045);
  line(c, [0, -R * 0.34], [0, 0], R * 0.05);
  disc(c, 0, 0, R * 0.11, WHITE);
  c.restore();
  text(c, 'TURN COORDINATOR', cx, cy + R * 0.19, R * 0.085);
  // Ball in its tube.
  c.fillStyle = WHITE;
  c.beginPath();
  c.roundRect(cx - R * 0.5, cy + R * 0.3, R, R * 0.23, R * 0.1);
  c.fill();
  for (const s of [-1, 1]) line(c, [cx + s * R * 0.13, cy + R * 0.29], [cx + s * R * 0.13, cy + R * 0.54], R * 0.03, '#121314');
  disc(c, cx + Math.max(-1, Math.min(1, slipDeg / 16)) * R * 0.38, cy + R * 0.415, R * 0.105, '#0a0a0a');
  text(c, '2 MIN', cx, cy + R * 0.65, R * 0.11);
  text(c, 'NO PITCH INFORMATION', cx, cy + R * 0.79, R * 0.065);
}

/** Directional gyro: the card turns under a fixed gold aeroplane. */
function dg(c: C, hdg: number, cx: number, cy: number, R: number): void {
  face(c, cx, cy, R);
  for (let d = 0; d < 360; d += 5) tick(c, cx, cy, d - hdg, R * (d % 10 === 0 ? 0.73 : 0.8), R * 0.88, R * (d % 10 === 0 ? 0.028 : 0.015));
  for (let d = 0; d < 360; d += 30) {
    const name = ({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' } as Record<number, string>)[d] ?? `${d / 10}`;
    c.save();
    c.translate(...at(cx, cy, R * 0.59, d - hdg));
    c.rotate((d - hdg) * DEG);
    text(c, name, 0, 0, R * 0.16);
    c.restore();
  }
  for (let a = 0; a < 360; a += 45) tick(c, cx, cy, a, R * 0.88, R * 0.93, R * 0.04, GOLD);
  const p = (x: number, y: number): [number, number] => [cx + x * R, cy + y * R];
  const shape: Array<[number, number]> = [[0, -0.55], [0.06, -0.42], [0.06, -0.14], [0.45, 0.08], [0.45, 0.18], [0.06, 0.08], [0.05, 0.3], [0.19, 0.42], [0.19, 0.49], [0, 0.44], [-0.19, 0.49], [-0.19, 0.42], [-0.05, 0.3], [-0.06, 0.08], [-0.45, 0.18], [-0.45, 0.08], [-0.06, -0.14], [-0.06, -0.42]];
  c.strokeStyle = GOLD;
  c.lineWidth = R * 0.035;
  c.beginPath();
  shape.forEach(([x, y], i) => (i ? c.lineTo(...p(x, y)) : c.moveTo(...p(x, y))));
  c.closePath();
  c.stroke();
  line(c, p(0, -0.55), p(0, -0.9), R * 0.025, GOLD);
}

/** Vertical speed: zero at 9 o'clock, 2,000 fpm up or down at 3 o'clock. */
function vsi(c: C, fpm: number, cx: number, cy: number, R: number): void {
  face(c, cx, cy, R);
  const ang = (v: number) => 270 + Math.max(-1950, Math.min(1950, v)) * 0.09;
  for (let v = -2000; v <= 1900; v += 100) tick(c, cx, cy, 270 + v * 0.09, R * (v % 500 === 0 ? 0.74 : 0.82), R * 0.9, R * (v % 500 === 0 ? 0.035 : 0.018));
  for (const [s, v] of [['.5', 500], ['1', 1000], ['1.5', 1500], ['.5', -500], ['1', -1000], ['1.5', -1500], ['2', 2000]] as const) text(c, s, ...at(cx, cy, R * 0.6, 270 + v * 0.09), R * 0.16);
  text(c, 'VERTICAL', cx + R * 0.05, cy - R * 0.3, R * 0.12);
  text(c, 'SPEED', cx + R * 0.05, cy - R * 0.16, R * 0.12);
  text(c, '1000 FT', cx, cy + R * 0.24, R * 0.08);
  text(c, 'PER MIN', cx, cy + R * 0.34, R * 0.08);
  text(c, '0', cx - R * 0.6, cy, R * 0.16, GOLD);
  for (const s of [-1, 1]) {
    line(c, [cx - R * 0.6, cy + s * R * 0.12], [cx - R * 0.56, cy + s * R * 0.27], R * 0.03, GOLD);
    text(c, s < 0 ? 'UP' : 'DOWN', cx - R * 0.36, cy + s * R * 0.2, R * 0.08, GOLD);
  }
  pointer(c, cx, cy, ang(fpm), R * 0.8, R * 0.045);
}

/** Two-tank fuel gauge: left and right pointers (each tank holds half), fuel pressure below. */
function fuel(c: C, litres: number, rpm: number, cx: number, cy: number, R: number): void {
  disc(c, cx, cy, R, '#3a3c3e');
  disc(c, cx, cy, R * 0.93, '#4a4f4c');
  const tank = Math.max(0, Math.min(80, litres / 2));
  for (const s of [-1, 1]) {
    for (const v of [20, 40, 60, 80]) text(c, `${v}`, cx + s * R * 0.3, cy - R * (0.15 + (v / 80) * 0.55), R * 0.13);
    const y = cy - R * (0.15 + (tank / 80) * 0.55);
    line(c, [cx + s * R * 0.72, cy - R * 0.45], [cx + s * R * 0.42, y], R * 0.05, '#f0e8b0');
  }
  text(c, 'LEFT', cx - R * 0.55, cy - R * 0.62, R * 0.1);
  text(c, 'RIGHT', cx + R * 0.55, cy - R * 0.62, R * 0.1);
  text(c, 'FUEL L', cx, cy - R * 0.08, R * 0.12);
  text(c, `TOTAL ${litres.toFixed(0)}`, cx - R * 0.36, cy + R * 0.19, R * 0.14);
  line(c, [cx - R * 0.45, cy + R * 0.04], [cx + R * 0.45, cy + R * 0.04], R * 0.04);
  text(c, 'FUEL PRESSURE', cx - R * 0.34, cy + R * 0.4, R * 0.08);
  for (const [v, y] of [['8', 0.22], ['6', 0.38], ['4', 0.54], ['2', 0.7]] as const) text(c, v, cx + R * 0.12, cy + R * y, R * 0.12);
  line(c, [cx + R * 0.55, cy + R * 0.55], [cx + R * 0.24, cy + R * (rpm > 300 ? 0.34 : 0.72)], R * 0.05, '#f0e8b0');
}

/** Draw one of the photograph's dials; false if this kind has no copy (the usual face is used). */
export function drawPhotoGauge(c: C, g: GaugeData, r: InstrumentReadings, cx: number, cy: number, R: number): boolean {
  const x = engineExtras(r.engineRpm);
  c.lineCap = 'butt';
  switch (g.kind) {
    case 'asi': asi(c, g, r.iasKt, cx, cy, R); return true;
    case 'tacho': tacho(c, r.engineRpm, cx, cy, R); return true;
    case 'oilPress': oilPress(c, x.oilPsi, cx, cy, R); return true;
    case 'oilTemp': oilTemp(c, x.oilTempC, x.oilPsi, cx, cy, R); return true;
    case 'volts': volts(c, x.volts, cx, cy, R); return true;
    case 'altimeter': altimeter(c, r.altitudeFt, cx, cy, R); return true;
    case 'attitude': horizon(c, r.pitchDeg, r.bankDeg, cx, cy, R); return true;
    case 'turn': turn(c, r.turnDps, r.slipDeg, cx, cy, R); return true;
    case 'dg': dg(c, r.headingDeg, cx, cy, R); return true;
    case 'vsi': vsi(c, r.vsiFpm, cx, cy, R); return true;
    case 'fuel': fuel(c, r.fuelL, r.engineRpm, cx, cy, R); return true;
    case 'compass': compass(c, r.compassDeg, cx, cy, R); return true;
    case 'map': manifold(c, r.mapInHg, cx, cy, R); return true;
    default: return false;
  }
}
