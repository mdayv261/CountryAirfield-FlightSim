// Turns the raw downloads in region-data/ into the compact file the game loads.
// Run after fetch-region:  npm run build-region
//
// Output public/region/terrain.bin, little-endian, rows north to south, columns west to east:
//   Int16 heights (decimetres above sea level) then Uint8 water flags, for the wide grid,
//   then the same pair for the inner grid around the aerodrome.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const RAW = new URL('../region-data/', import.meta.url);
const OUT = new URL('../public/region/', import.meta.url);

// Must match src/world/region.ts and src/world/tyabb.ts.
const LAT = -38.2668, LON = 145.1795, ORIGIN_X = 10.6, ORIGIN_Z = 19, SKEW = 0.0142;
const KX = 111320 * Math.cos((LAT * Math.PI) / 180), KZ = 110950;
const WIDE = { half: 60000, cell: 100 };
const INNER = { half: 3000, cell: 15 };

/** Sim metres (x east, z south) to longitude and latitude. */
function toLonLat(x, z) {
  const det = 1 + SKEW * SKEW;
  const dx = (x - SKEW * z) / det;
  const dz = (z + SKEW * x) / det;
  return [LON + (dx + ORIGIN_X) / KX, LAT - (dz + ORIGIN_Z) / KZ];
}

/** Read the uncompressed, tiled, 32-bit float GeoTIFF that Geoscience Australia returns. */
async function readDem(file) {
  const b = await readFile(new URL(file, RAW));
  const ifd = b.readUInt32LE(4);
  const tags = new Map();
  for (let i = 0; i < b.readUInt16LE(ifd); i++) {
    const e = ifd + 2 + i * 12;
    const type = b.readUInt16LE(e + 2), count = b.readUInt32LE(e + 4);
    tags.set(b.readUInt16LE(e), { type, count, value: type === 3 && count === 1 ? b.readUInt16LE(e + 8) : b.readUInt32LE(e + 8) });
  }
  const get = (t) => tags.get(t).value;
  if (get(259) !== 1 || get(258) !== 32 || get(339) !== 3) throw new Error(`${file}: unexpected GeoTIFF format`);
  const w = get(256), h = get(257), tw = get(322), th = get(323), list = tags.get(324);
  const offsets = list.count === 1 ? [list.value] : Array.from({ length: list.count }, (_, i) => b.readUInt32LE(list.value + 4 * i));
  const data = new Float32Array(w * h);
  offsets.forEach((o, k) => {
    if (!o) return; // tile left out by the server: all sea level
    const tx = (k % Math.ceil(w / tw)) * tw, ty = Math.floor(k / Math.ceil(w / tw)) * th;
    for (let y = 0; y < th && ty + y < h; y++) {
      for (let x = 0; x < tw && tx + x < w; x++) {
        const v = b.readFloatLE(o + 4 * (y * tw + x));
        data[(ty + y) * w + tx + x] = v > -100 && v < 3000 ? v : 0;
      }
    }
  });
  const scale = tags.get(33550).value, tie = tags.get(33922).value;
  const [sx, sy] = [b.readDoubleLE(scale), b.readDoubleLE(scale + 8)];
  const [west, north] = [b.readDoubleLE(tie + 24), b.readDoubleLE(tie + 32)];
  /** Bilinear height at a point, or null outside this DEM. */
  return (lon, lat) => {
    const u = (lon - west) / sx - 0.5, v = (north - lat) / sy - 0.5;
    if (u < 0 || v < 0 || u > w - 1 || v > h - 1) return null;
    const i = Math.min(Math.floor(u), w - 2), j = Math.min(Math.floor(v), h - 2);
    const fx = u - i, fz = v - j, k = j * w + i;
    return (data[k] * (1 - fx) + data[k + 1] * fx) * (1 - fz) + (data[k + w] * (1 - fx) + data[k + w + 1] * fx) * fz;
  };
}

const elements = async (file) => JSON.parse(await readFile(new URL(file, RAW))).elements;

/** A water mask on a grid of `cell` metres covering +/- half metres around the aerodrome. */
function waterMask(half, cell, elements, seeds) {
  const n = Math.round((2 * half) / cell) + 1;
  const toGrid = (p) => {
    const dx = (p.lon - LON) * KX - ORIGIN_X, dz = (LAT - p.lat) * KZ - ORIGIN_Z;
    return [(dx + SKEW * dz + half) / cell, (dz - SKEW * dx + half) / cell];
  };

  // 1. Draw the coastline as a barrier with no diagonal gaps.
  const wall = new Uint8Array(n * n);
  const mark = (i, j) => { if (i >= 0 && j >= 0 && i < n && j < n) wall[j * n + i] = 1; };
  for (const way of elements.filter((e) => e.tags?.natural === 'coastline' && e.geometry)) {
    const pts = way.geometry.map(toGrid);
    for (let k = 1; k < pts.length; k++) {
      const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
      const steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 4) + 1;
      let last = null;
      for (let s = 0; s <= steps; s++) {
        const i = Math.round(x0 + ((x1 - x0) * s) / steps), j = Math.round(y0 + ((y1 - y0) * s) / steps);
        if (last && i !== last[0] && j !== last[1]) mark(i, last[1]);
        mark(i, j);
        last = [i, j];
      }
    }
  }

  // 2. Flood the sea from points known to be open water.
  const water = new Uint8Array(n * n);
  const stack = [];
  const flood = (i, j) => {
    const k = j * n + i;
    if (i >= 0 && j >= 0 && i < n && j < n && !water[k] && !wall[k]) { water[k] = 1; stack.push(k); }
  };
  for (const [lon, lat] of seeds) flood(...toGrid({ lon, lat }).map(Math.round));
  while (stack.length) {
    const k = stack.pop(), i = k % n, j = (k - i) / n;
    flood(i + 1, j); flood(i - 1, j); flood(i, j + 1); flood(i, j - 1);
  }

  // 3. Named lakes and reservoirs: fill their outlines (even-odd rule handles islands).
  for (const e of elements.filter((x) => x.tags?.natural === 'water')) {
    const parts = e.type === 'way' ? [e.geometry] : (e.members ?? []).map((m) => m.geometry);
    const edges = [];
    for (const g of parts.filter(Boolean)) {
      const pts = g.filter(Boolean).map(toGrid);
      for (let k = 1; k < pts.length; k++) edges.push([pts[k - 1], pts[k]]);
    }
    if (!edges.length) continue;
    const ys = edges.flatMap(([a, b]) => [a[1], b[1]]);
    const from = Math.max(0, Math.ceil(ys.reduce((m, v) => Math.min(m, v), Infinity)));
    const to = Math.min(n - 1, Math.floor(ys.reduce((m, v) => Math.max(m, v), -Infinity)));
    for (let j = from; j <= to; j++) {
      const xs = edges.filter(([a, b]) => a[1] > j !== b[1] > j)
        .map(([a, b]) => a[0] + ((j - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
        .sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let i = Math.max(0, Math.ceil(xs[k])); i <= Math.min(n - 1, Math.floor(xs[k + 1])); i++) water[j * n + i] = 1;
      }
    }
  }
  return { water, wall, n };
}

/** Sea points (lon, lat): Port Phillip, Western Port, Bass Strait. */
const SEEDS = [[144.85, -38.1], [145.235, -38.3], [144.8, -38.65]];

const wideDem = await readDem('dem-wide.tif');
const nearDem = await readDem('dem-near.tif');
const coast = await elements('coast-water.json');
const fine = waterMask(10500, 15, coast, [SEEDS[1]]);
const coarse = waterMask(WIDE.half, WIDE.cell, coast, SEEDS);

function grid({ half, cell }, mask, maskHalf, maskCell) {
  const n = Math.round((2 * half) / cell) + 1;
  const heights = new Int16Array(n * n), water = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = -half + i * cell, z = -half + j * cell;
      const [lon, lat] = toLonLat(x, z);
      const h = nearDem(lon, lat) ?? wideDem(lon, lat) ?? 0;
      const m = Math.round((z + maskHalf) / maskCell) * mask.n + Math.round((x + maskHalf) / maskCell);
      // A coastline cell is water only if the elevation model also says it is at sea level.
      const wet = mask.water[m] === 1 || (mask.wall[m] === 1 && h < 0.3);
      heights[j * n + i] = Math.round(h * 10);
      water[j * n + i] = wet ? 1 : 0;
    }
  }
  return { n, heights, water };
}

const wide = grid(WIDE, coarse, WIDE.half, WIDE.cell);
const inner = grid(INNER, fine, 10500, 15);

// Sanity check against places whose answer is certain.
const wetAt = (lon, lat) => {
  const dx = (lon - LON) * KX - ORIGIN_X, dz = (LAT - lat) * KZ - ORIGIN_Z;
  const i = Math.round((dx + SKEW * dz + WIDE.half) / WIDE.cell), j = Math.round((dz - SKEW * dx + WIDE.half) / WIDE.cell);
  return wide.water[j * wide.n + i] === 1;
};
const CHECKS = [
  ['Port Phillip', 144.85, -38.1, true], ['Western Port', 145.235, -38.3, true], ['Bass Strait', 144.8, -38.65, true],
  ['French Island', 145.36, -38.35, false], ['Phillip Island', 145.23, -38.49, false], ['Arthurs Seat', 144.945, -38.355, false],
  ['Dandenong Ranges', 145.36, -37.83, false], ['Frankston', 145.13, -38.14, false], ['Moorabbin', 145.1, -37.976, false],
];
const wrong = CHECKS.filter(([, lon, lat, wet]) => wetAt(lon, lat) !== wet);
if (wrong.length) throw new Error(`land/water wrong at: ${wrong.map((c) => c[0]).join(', ')}`);

await mkdir(OUT, { recursive: true });
const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const file = Buffer.concat([wide.heights, wide.water, inner.heights, inner.water].map(bytes));
await writeFile(new URL('terrain.bin', OUT), file);
console.log(`terrain.bin ${(file.length / 1e6).toFixed(1)} MB: wide ${wide.n} x ${wide.n}, inner ${inner.n} x ${inner.n}`);
console.log(`water: ${((100 * wide.water.reduce((a, b) => a + b, 0)) / wide.water.length).toFixed(1)}% of the wide square`);

// Main roads only: motorways, highways (trunk/primary) and secondary roads.
// Output public/region/roads.bin: Uint32 road count, then for each road
// Uint8 class, Uint8 unused, Uint16 points, and Int16 x, z pairs in units of 2 m.
const CLASS = { motorway: 0, trunk: 1, primary: 1, secondary: 2, motorway_link: 3, trunk_link: 3, primary_link: 3, secondary_link: 3, tertiary: 4, tertiary_link: 3 };
/** The roads beside the aerodrome are already drawn from src/world/tyabb.ts. */
const AIRFIELD_BOX = { minX: -860, maxX: 895, minZ: -800, maxZ: 770 };

const toSimXZ = ({ lon, lat }) => {
  const dx = (lon - LON) * KX - ORIGIN_X, dz = (LAT - lat) * KZ - ORIGIN_Z;
  return [dx + SKEW * dz, dz - SKEW * dx];
};

/** Douglas-Peucker: drop points that lie within `tol` metres of the simplified line. */
function simplify(p, tol) {
  if (p.length < 3) return p;
  const [ax, az] = p[0], [bx, bz] = p[p.length - 1];
  const len2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
  let worst = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const t = Math.max(0, Math.min(1, ((p[i][0] - ax) * (bx - ax) + (p[i][1] - az) * (bz - az)) / len2));
    const d = Math.hypot(p[i][0] - ax - t * (bx - ax), p[i][1] - az - t * (bz - az));
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tol) return [p[0], p[p.length - 1]];
  return [...simplify(p.slice(0, at + 1), tol).slice(0, -1), ...simplify(p.slice(at), tol)];
}

const roads = [];
// Connector roads are a separate, optional download.
const connectors = await elements('roads-connector.json').catch(() => {
  console.log('roads-connector.json not found: run npm run fetch-region to add connector roads');
  return [];
});
for (const way of [...(await elements('roads.json')), ...connectors]) {
  const cls = CLASS[way.tags?.highway];
  if (cls === undefined || !way.geometry) continue;
  const pts = way.geometry.map(toSimXZ);
  // Cut the road where it leaves the 60 km square or passes the aerodrome.
  let run = [];
  const flush = () => { if (run.length > 1) roads.push({ cls, pts: simplify(run, 5) }); run = []; };
  for (let k = 1; k < pts.length; k++) {
    const [x0, z0] = pts[k - 1], [x1, z1] = pts[k];
    const x = (x0 + x1) / 2, z = (z0 + z1) / 2, b = AIRFIELD_BOX;
    const keep = Math.max(Math.abs(x0), Math.abs(z0), Math.abs(x1), Math.abs(z1)) < 59900
      && !(x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ);
    if (!keep) { flush(); continue; }
    if (!run.length) run.push(pts[k - 1]);
    run.push(pts[k]);
  }
  flush();
}
const size = 4 + roads.reduce((n, r) => n + 4 + 4 * r.pts.length, 0);
const out = Buffer.alloc(size);
let o = out.writeUInt32LE(roads.length, 0);
for (const r of roads) {
  o = out.writeUInt8(r.cls, o);
  o = out.writeUInt8(0, o);
  o = out.writeUInt16LE(r.pts.length, o);
  for (const [x, z] of r.pts) {
    o = out.writeInt16LE(Math.round(x / 2), o);
    o = out.writeInt16LE(Math.round(z / 2), o);
  }
}
await writeFile(new URL('roads.bin', OUT), out);
console.log(`roads.bin ${(size / 1e3).toFixed(0)} kB: ${roads.length} roads`);

// Other airfields, drawn from OpenStreetMap, with Mike's corrections.
// Output public/region/airfields.json in sim metres.
const FIELDS = [
  { name: 'Moorabbin', lat: -37.9779, lon: 145.1003, reach: 1300 },
  // Grass, as Mike remembers it (the operator now lists 04/22 as bitumen).
  { name: 'Tooradin', lat: -38.216, lon: 145.4235, reach: 900, surface: 'grass' },
  // Mike's description of the former grass runway: 17/35 (182 deg true), 900 m. Position is estimated.
  { name: 'Phillip Island', lat: -38.5207, lon: 145.328, reach: 600, strip: { ref: '17/35', bearing: 182, length: 900, width: 30 },
    // Centred 380 m south of today's heliport so the strip clears the main road.
    shift: [-40, 380] },
];
const mapped = (await elements('airfields.json')).map((e) => ({
  tags: e.tags ?? {},
  pts: (e.geometry ?? (e.lat ? [e] : [])).map(toSimXZ).map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]),
})).filter((e) => e.pts.length);

const airfields = FIELDS.map((f) => {
  const [px, pz] = toSimXZ(f);
  const centre = [px + (f.shift?.[0] ?? 0), pz + (f.shift?.[1] ?? 0)];
  const near = mapped.filter((e) => Math.hypot(e.pts[0][0] - centre[0], e.pts[0][1] - centre[1]) < f.reach);
  const of = (kind) => near.filter((e) => e.tags.aeroway === kind);
  let runways = of('runway').map((e) => ({
    ref: e.tags.ref ?? '',
    surface: f.surface ?? (e.tags.surface === 'grass' ? 'grass' : 'sealed'),
    width: Number(e.tags.width) || (e.tags.surface === 'grass' ? 18 : 24),
    line: simplify(e.pts, 1),
  }));
  if (f.strip) {
    const a = (f.strip.bearing * Math.PI) / 180;
    const [dx, dz] = [(Math.sin(a) * f.strip.length) / 2, (-Math.cos(a) * f.strip.length) / 2];
    runways = [{ ref: f.strip.ref, surface: 'grass', width: f.strip.width,
      line: [[centre[0] - dx, centre[1] - dz], [centre[0] + dx, centre[1] + dz]] }];
  }
  if (!runways.length) throw new Error(`${f.name}: no runway found`);
  const xs = runways.flatMap((r) => r.line.map((p) => p[0])), zs = runways.flatMap((r) => r.line.map((p) => p[1]));
  // The field is levelled to the middle value of the ground along its runways.
  const heights = runways.flatMap((r) => r.line.map(([x, z]) => {
    const [lon, lat] = toLonLat(x, z);
    return nearDem(lon, lat) ?? wideDem(lon, lat) ?? 0;
  })).sort((p, q) => p - q);
  return {
    name: f.name,
    elevation: Math.round(Math.max(2, heights[Math.floor(heights.length / 2)]) * 10) / 10,
    flat: { minX: Math.min(...xs) - 150, maxX: Math.max(...xs) + 150, minZ: Math.min(...zs) - 150, maxZ: Math.max(...zs) + 150 },
    runways,
    taxiways: of('taxiway').map((e) => simplify(e.pts, 1)),
    aprons: of('apron').filter((e) => e.pts.length > 3).map((e) => e.pts),
    buildings: near.filter((e) => (e.tags.building || e.tags.aeroway === 'hangar') && e.pts.length > 3)
      .map((e) => ({ height: e.tags.aeroway === 'hangar' || e.tags.building === 'hangar' ? 6 : 4, outline: e.pts })),
    tower: of('tower')[0]?.pts[0] ?? null,
  };
});
await writeFile(new URL('airfields.json', OUT), JSON.stringify(airfields));
for (const a of airfields) {
  console.log(`${a.name}: ${a.runways.map((r) => `${r.ref} ${r.surface}`).join(', ')}; ${a.buildings.length} buildings; ${a.elevation} m`);
}
