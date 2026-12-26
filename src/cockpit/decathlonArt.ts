// The static parts of the Super-Decathlon cockpit, laid out from the owner's photograph of a
// panel: black shroud and compass post, pale face, two VHF radios (still displays),
// lower shelf, switches and knobs. Drawn once into a canvas; the live instruments go on top.
// Coordinates are the photograph's pixels (PHOTO below maps them to metres on the panel).

/** Metres per photograph pixel, and the pixel that sits at the centre of the panel canvas. */
export const PHOTO = { metresPerPx: 0.00092, cx: 520, cy: 255 };

type C = CanvasRenderingContext2D;

function box(c: C, x: number, y: number, w: number, h: number, fill: string, r = 0): void {
  c.fillStyle = fill;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}

function disc(c: C, x: number, y: number, r: number, fill: string): void {
  c.fillStyle = fill;
  c.beginPath();
  c.arc(x, y, r, 0, 2 * Math.PI);
  c.fill();
}

function label(c: C, s: string, x: number, y: number, size: number, colour = '#f2f2f2'): void {
  c.fillStyle = colour;
  c.font = `bold ${size}px Arial, Helvetica, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(s, x, y);
}

/** A closed shape from a list of points. */
function shape(c: C, points: Array<[number, number]>, fill: string): void {
  c.fillStyle = fill;
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fill();
}

/** The outline of the panel: raised in the middle, rounded shoulders. `inset` shrinks it. */
function outline(c: C, inset: number, fill: string): void {
  const i = inset;
  c.fillStyle = fill;
  c.beginPath();
  c.moveTo(80 + i, 395 - i);
  c.lineTo(80 + i, 335);
  c.lineTo(98 + i, 300);
  c.lineTo(102 + i, 215);
  c.quadraticCurveTo(108 + i, 175 + i, 165, 170 + i);
  c.lineTo(305, 166 + i);
  c.quadraticCurveTo(335, 146 + i, 375, 148 + i);
  c.lineTo(690, 148 + i);
  c.quadraticCurveTo(720, 150 + i, 745, 168 + i);
  c.lineTo(890, 174 + i);
  c.quadraticCurveTo(942 - i, 182 + i, 944 - i, 225);
  c.lineTo(948 - i, 300);
  c.lineTo(964 - i, 340);
  c.lineTo(962 - i, 395 - i);
  c.closePath();
  c.fill();
}

/** One VHF communication radio: active and standby frequencies, a swap key and tuning knobs. */
function radio(c: C, y: number, name: string, active: string, standby: string): void {
  box(c, 652, y, 180, 78, '#1d1f23', 5);
  label(c, name, 672, y + 11, 10);
  label(c, 'ACTIVE', 706, y + 11, 8, '#9aa0a6');
  label(c, 'STANDBY', 786, y + 11, 8, '#9aa0a6');
  for (const [x, value, colour] of [[668, active, '#9dff6a'], [750, standby, '#ffb21e']] as const) {
    box(c, x, y + 18, 74, 30, '#050708', 3);
    c.fillStyle = colour;
    c.font = 'bold 18px ui-monospace, Menlo, Consolas, monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(value, x + 37, y + 34);
  }
  label(c, '↔', 752, y + 62, 11);
  ['COM', 'MON', 'SQL'].forEach((n, i) => {
    box(c, 668 + i * 26, y + 55, 23, 13, '#3a3d44', 2);
    label(c, n, 679.5 + i * 26, y + 62, 7);
  });
  disc(c, 808, y + 62, 11, '#55585f');
  disc(c, 808, y + 62, 5, '#8f9398');
  disc(c, 778, y + 62, 7, '#55585f');
}

/** The two VHF radios, where the moving map was. The frequencies are examples. */
function radios(c: C): void {
  radio(c, 208, 'COM 1', '126.700', '118.100');
  radio(c, 291, 'COM 2', '121.500', '135.700');
}

/** The push-pull knobs: throttle (red) and propeller rpm (blue), at photograph pixels. */
export const LEVER_KNOBS = [
  { lever: 'throttle', at: [160, 418], colour: 0xc9262d },
  { lever: 'propLever', at: [232, 420], colour: 0x1f5fd0 },
] as const;

/** Centre and radius of each dial in the photograph. */
const DIAL_SEATS = [
  [140, 240, 33], [218, 243, 32], [299, 243, 33], [383, 242, 42], [482, 242, 42], [584, 241, 42], [873, 244, 34],
  [153, 335, 39], [235, 335, 39], [385, 338, 40], [483, 337, 40], [579, 338, 40], [876, 338, 41],
];

/** Everything that doesn't move, in photograph coordinates. */
export function drawDecathlonArt(c: C, panelColour: string): void {
  // Shroud behind the top edge, then the compass post.
  shape(c, [[325, 162], [385, 130], [660, 130], [735, 166]], '#121214');
  box(c, 472, 138, 104, 14, '#1c1d20', 5);
  box(c, 503, 112, 38, 30, '#141416', 6);
  disc(c, 522, 87, 41, '#17181a');
  outline(c, 0, '#111214');
  outline(c, 6, panelColour);
  for (const [x, y] of [[160, 192], [343, 173], [709, 173], [890, 195], [99, 379], [527, 379], [940, 379]]) disc(c, x, y, 5, '#2b2d31');
  // Recessed rings the dials sit in.
  for (const [x, y, r] of DIAL_SEATS) {
    disc(c, x, y, r + 5, '#a5a9ad');
    disc(c, x + 0.8, y + 0.8, r + 3, '#b0b4b8');
  }
  radios(c);
  // Lower shelf, with its two switches.
  shape(c, [[76, 392], [962, 392], [966, 462], [75, 466]], '#2d2f33');
  shape(c, [[356, 392], [962, 392], [966, 434], [410, 434]], '#1b1c1f');
  for (const x of [319, 342]) {
    disc(c, x, 409, 8, '#9aa0a6');
    disc(c, x, 409, 5, '#2a6fd0');
    box(c, x - 9, 421, 18, 6, '#0f1012', 1);
  }
  // Collars the throttle and rpm knobs slide through; the knobs themselves are solid (Panel).
  for (const k of LEVER_KNOBS) disc(c, k.at[0], k.at[1], 13, '#8f9398');

}
