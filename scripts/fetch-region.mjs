// Downloads the raw map data for a 60 km radius around Tyabb aerodrome into region-data/.
// Run once:  npm run fetch-region     (files already downloaded are skipped)
//
// Elevation: (c) Commonwealth of Australia (Geoscience Australia), 1 second SRTM DEM, CC BY 4.0.
// Roads, coast, water, towns: (c) OpenStreetMap contributors, ODbL.
import { mkdir, rename, stat, writeFile } from 'node:fs/promises';

const LAT = -38.2668;
const LON = 145.1795;
const OUT = new URL('../region-data/', import.meta.url);

/** Square of +/- km around the aerodrome. */
function box(km) {
  const dLat = km / 110.95;
  const dLon = km / (111.32 * Math.cos((LAT * Math.PI) / 180));
  const r = (v) => v.toFixed(4);
  return { south: r(LAT - dLat), north: r(LAT + dLat), west: r(LON - dLon), east: r(LON + dLon) };
}

const dem = (km, pixels) => {
  const b = box(km);
  return (
    'https://services.ga.gov.au/gis/services/DEM_SRTM_1Second_2024/MapServer/WCSServer' +
    '?service=WCS&version=1.0.0&request=GetCoverage&coverage=1&crs=EPSG:4326' +
    `&bbox=${b.west},${b.south},${b.east},${b.north}&width=${pixels}&height=${pixels}` +
    '&format=GeoTIFF&interpolation=bilinear'
  );
};

const all = box(60);
const AREA = `[out:json][timeout:180][maxsize:536870912][bbox:${all.south},${all.west},${all.north},${all.east}];`;
const overpass = (body) => ({
  url: 'https://overpass-api.de/api/interpreter',
  init: { method: 'POST', body: new URLSearchParams({ data: `${AREA}(${body});out geom qt;` }) },
});

const JOBS = [
  { file: 'dem-wide.tif', label: 'Terrain, 120 km square (60 m grid)', url: dem(60, 2000) },
  { file: 'dem-near.tif', label: 'Terrain near Tyabb, 20 km square (26 m grid)', url: dem(10, 768) },
  { file: 'roads.json', label: 'Freeways, highways and main roads',
    ...overpass('way["highway"~"^(motorway|trunk|primary|secondary)(_link)?$"];') },
  { file: 'roads-connector.json', label: 'Connector roads (the level below secondary)',
    ...overpass('way["highway"~"^tertiary(_link)?$"];') },
  { file: 'airfields.json', label: 'Runways, taxiways, aprons and hangars at the aerodromes',
    url: 'https://overpass-api.de/api/interpreter',
    init: { method: 'POST', body: new URLSearchParams({ data: `${AREA}way["aeroway"="aerodrome"];map_to_area->.a;` +
      '(way["aeroway"~"^(runway|taxiway|apron|hangar|terminal)$"];node["aeroway"="windsock"];way["building"](area.a););out geom qt;' }) } },
  { file: 'coast-water.json', label: 'Coastline, bays and named water',
    ...overpass('way["natural"="coastline"];way["natural"="water"]["name"];relation["natural"="water"]["name"];') },
  { file: 'towns.json', label: 'Town names and built-up areas',
    ...overpass('node["place"~"^(city|town|suburb|village)$"];way["landuse"~"^(residential|commercial|industrial)$"];') },
  { file: 'landmarks.json', label: 'Aerodromes, naval base, ranges and peaks',
    ...overpass('nwr["aeroway"="aerodrome"];nwr["landuse"="military"];nwr["military"];node["natural"="peak"]["name"];') },
];

// The wider map: +/- 145 km, with less detail beyond 60 km.
const WIDER = 145;
const wider = box(WIDER);
const WIDE_AREA = `[out:json][timeout:240][maxsize:1073741824][bbox:${wider.south},${wider.west},${wider.north},${wider.east}];`;
const query = (data) => ({
  url: 'https://overpass-api.de/api/interpreter',
  init: { method: 'POST', body: new URLSearchParams({ data }) },
});

JOBS.push(
  { file: 'dem-outer.tif', label: 'Terrain, 290 km square (145 m grid)', url: dem(WIDER, 2000) },
  { file: 'coast-water-outer.json', label: 'Coastline, lakes and reservoirs, wider map',
    ...query(`${WIDE_AREA}(way["natural"="coastline"];way["natural"="water"]["name"];relation["natural"="water"]["name"];);out geom qt;`) },
  { file: 'roads-outer.json', label: 'Freeways and highways, wider map',
    ...query(`${WIDE_AREA}way["highway"~"^(motorway|trunk|primary)$"];out geom qt;`) },
  { file: 'towns-outer.json', label: 'Towns and built-up areas, wider map',
    ...query(`${WIDE_AREA}(node["place"~"^(city|town|suburb|village)$"];way["landuse"~"^(residential|commercial|industrial)$"];);out geom qt;`) },
  { file: 'airfields-outer.json', label: 'Aerodromes, wider map',
    ...query(`${WIDE_AREA}nwr["aeroway"="aerodrome"];out geom qt;(way["aeroway"~"^(runway|taxiway|apron|hangar)$"];);out geom qt;`) },
  { file: 'features.json', label: 'Patterson River, racecourse, race circuit and shopping centres',
    ...query(`${AREA}(way["waterway"="river"]["name"="Patterson River"];nwr["natural"="water"]["name"~"Patterson"];` +
      'way["highway"="raceway"];nwr["sport"="horse_racing"];nwr["shop"="mall"];);out geom qt;') },
);

// Melbourne (Tullamarine) and Essendon airports: pavement, terminals, air bridges and buildings.
const AIRPORTS = ['-37.700,144.805,-37.640,144.875', '-37.740,144.885,-37.715,144.915'].map((b) =>
  `nwr["aeroway"~"^(runway|taxiway|taxilane|apron|terminal|tower|jet_bridge|gate|parking_position|hangar)$"](${b});way["building"](${b});`);
JOBS.push({ file: 'airports.json', label: 'Melbourne and Essendon airports',
  ...query(`[out:json][timeout:180];(${AIRPORTS.join('')});out geom qt;`) });

const size = async (url) => (await stat(url).catch(() => null))?.size ?? 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(job) {
  const res = await fetch(job.url, {
    ...job.init,
    headers: { 'User-Agent': 'CountryAirfield-FlightSim/1.0 (hobby flight simulator)', Accept: '*/*' },
    signal: AbortSignal.timeout(300_000),
  });
  if (!res.ok) throw new Error(`server answered ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  if (job.file.endsWith('.tif')) {
    if (data.subarray(0, 2).toString() !== 'II') throw new Error('reply was not a GeoTIFF');
  } else {
    const json = JSON.parse(data.toString());
    if (json.remark) throw new Error(json.remark); // Overpass reports partial results this way
    if (!json.elements?.length) throw new Error('reply was empty');
  }
  return data;
}

await mkdir(OUT, { recursive: true });
let failed = 0;
for (const job of JOBS) {
  const target = new URL(job.file, OUT);
  if (await size(target)) {
    console.log(`have   ${job.file}`);
    continue;
  }
  console.log(`get    ${job.file}: ${job.label} ...`);
  for (let attempt = 1; ; attempt++) {
    try {
      const data = await download(job);
      const part = new URL(`${job.file}.part`, OUT);
      await writeFile(part, data);
      await rename(part, target);
      console.log(`done   ${job.file}  ${(data.length / 1e6).toFixed(1)} MB`);
      break;
    } catch (e) {
      console.log(`       attempt ${attempt} failed: ${e.message}`);
      if (attempt === 3) {
        failed++;
        break;
      }
      await sleep(30_000 * attempt);
    }
  }
}
console.log(failed ? `\n${failed} file(s) failed. Run the command again later.` : '\nAll data downloaded.');
process.exitCode = failed ? 1 : 0;
