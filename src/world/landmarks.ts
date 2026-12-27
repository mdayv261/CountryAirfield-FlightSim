// Name labels for navigation: each floats above its place with the distance in NM.
import * as THREE from 'three';
import { getRegion, lonLatToSim } from './region';

export interface Landmark {
  name: string;
  lon: number;
  lat: number;
}

/** One nautical mile, m. */
const NM = 1852;
/** Labels stay hidden until the aircraft is this close: 5 NM, in m. */
export const SHOW_WITHIN = 5 * NM;
const mark = (name: string, lat: number, lon: number): Landmark => ({ name, lat, lon });

export const LANDMARKS: Landmark[] = [
  mark('Port Phillip Bay', -38.14, 144.9),
  mark('Western Port', -38.33, 145.26),
  mark('French Island', -38.35, 145.36),
  mark('Phillip Island', -38.485, 145.23),
  mark('Dandenong Ranges', -37.8271, 145.353),
  mark("Arthurs Seat", -38.3536, 144.9507),
  mark('Devilbend Reservoir', -38.2906, 145.1069),
  mark('Moorabbin Airport', -37.9779, 145.1003),
  mark('Tyabb Airfield', -38.2668, 145.1795),
  mark('Tooradin Airfield', -38.216, 145.4235),
  mark('Koo Wee Rup Airfield', -38.1689, 145.4867),
  mark('Phillip Island Airstrip', -38.524, 145.3275),
  mark('HMAS Cerberus', -38.3817, 145.2008),
  mark('West Head Gunnery Range', -38.4835, 145.029),
  mark('Frankston', -38.1457, 145.1264),
  mark('Mornington', -38.2202, 145.0411),
  mark('Hastings', -38.3077, 145.1905),
  mark('Somerville', -38.2254, 145.1737),
  mark('Flinders', -38.4733, 145.0187),
  mark('Sorrento', -38.3447, 144.7421),
  mark('Portsea', -38.3228, 144.7004),
  mark('Rosebud', -38.371, 144.9095),
  mark('Cowes', -38.4502, 145.239),
  mark('Dromana', -38.3418, 144.9656),
  mark('Mount Martha', -38.2755, 145.0308),
  mark('Mount Eliza', -38.1838, 145.0893),
  mark('Rye', -38.3822, 144.8099),
  mark('Balnarring', -38.3708, 145.1171),
  mark('Somers', -38.3924, 145.1726),
  mark('Seaford', -38.1048, 145.1384),
  mark('Tooradin', -38.2138, 145.3817),
  mark('San Remo', -38.5215, 145.3694),
  mark('Carrum', -38.0767, 145.128),
  mark('Chelsea', -38.0497, 145.1214),
  mark('Mordialloc', -37.9994, 145.0961),
  mark('Mentone', -37.9814, 145.069),
  mark('Moorabbin', -37.9415, 145.0578),
  mark('Brighton', -37.9082, 144.9958),
  mark('St Kilda', -37.8638, 144.9816),
  mark('Melbourne', -37.8142, 144.9656),
  mark('Essendon', -37.7498, 144.9109),
  mark('Essendon Airport', -37.7281, 144.9019),
  mark('Melbourne Airport', -37.6733, 144.8433),
  mark('Point Cook', -37.9065, 144.7533),
  mark('RAAF Point Cook', -37.932, 144.753),
  mark('Williamstown', -37.8612, 144.8899),
  mark('Altona', -37.8602, 144.8137),
  mark('Werribee', -37.9009, 144.662),
  mark('Little River', -37.9639, 144.501),
  mark('Queenscliff', -38.2671, 144.6613),
  mark('Rockbank', -37.7313, 144.6607),
  mark('Knox', -37.8898, 145.2496),
  mark('Mount Waverley', -37.8784, 145.1285),
  mark('Ringwood', -37.8114, 145.2306),
  mark('Box Hill', -37.8215, 145.1261),
  mark('Nunawading', -37.8173, 145.1766),
  mark('Ferntree Gully', -37.8841, 145.2817),
  mark('Gembrook', -37.9528, 145.5503),
  mark('Lilydale', -37.7577, 145.3524),
  mark('West Gate Bridge', -37.8262, 144.8908),
  mark('San Remo Bridge', -38.5201, 145.367),
  mark('Police Academy', -37.8915, 145.175),
  mark('Tullamarine', -37.7047, 144.8718),
  mark('Corio', -38.0741, 144.3586),
  mark('Geelong', -38.1493, 144.3598),
  mark('Lara', -38.0235, 144.4088),
  mark('Grovedale', -38.2022, 144.3313),
  mark('Healesville', -37.6537, 145.5162),
  mark('Kinglake', -37.5327, 145.3411),
  mark('Coldstream', -37.7291, 145.3784),
  mark('Yan Yean', -37.5691, 145.1078),
  mark('Sugarloaf Reservoir', -37.6705, 145.306),
  mark('Kilmore', -37.2923, 144.951),
  mark('Kyneton', -37.2475, 144.4552),
  mark('Seymour', -37.0242, 145.1362),
  mark('Mansfield', -37.0521, 146.0881),
  mark('Riddells Creek', -37.4588, 144.6777),
  mark('Bacchus Marsh', -37.6752, 144.4366),
  mark('Avalon Airport', -38.039, 144.469),
  mark('Bacchus Marsh Airfield', -37.732, 144.424),
  mark('Riddells Creek Airfield', -37.4799, 144.7214),
  mark('Kyneton Airfield', -37.2225, 144.445),
  mark('Patterson River', -38.072, 145.135),
  mark('Mornington Racecourse', -38.2378, 145.0695),
  mark('Phillip Island GP Circuit', -38.503, 145.233),
  mark('Chadstone Shopping Centre', -37.8862, 145.0828),
  mark('Southland Shopping Centre', -37.9591, 145.0512),
];

/** Height of a label above the ground, m. */
const LIFT = 250;
/** Label height as a fraction of the screen (sprites do not shrink with distance). */
const SIZE = 0.032;

export interface Labels {
  group: THREE.Group;
  /** Refresh which labels show and their distances, for a viewer at `from`. */
  update(from: THREE.Vector3): void;
  toggle(): void;
}

export function createLabels(): Labels {
  const group = new THREE.Group();
  group.name = 'landmark-labels';
  const items = (getRegion() && typeof document !== 'undefined' ? LANDMARKS : []).map((l) => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 64;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, sizeAttenuation: false, depthTest: false, fog: false, transparent: true }),
    );
    sprite.scale.set(SIZE * 8, SIZE, 1);
    sprite.renderOrder = 10;
    const [x, z] = lonLatToSim(l.lon, l.lat);
    sprite.position.set(x, Math.max(0, getRegion()!.height(x, z)) + LIFT, z);
    group.add(sprite);
    return { l, canvas, texture, sprite, nm: -1 };
  });
  return {
    group,
    update(from) {
      if (!group.visible) return;
      for (const item of items) {
        const d = Math.hypot(item.sprite.position.x - from.x, item.sprite.position.z - from.z);
        item.sprite.visible = d <= SHOW_WITHIN;
        const nm = Math.round((d / NM) * 10) / 10;
        if (!item.sprite.visible || nm === item.nm) continue;
        item.nm = nm;
        const g = item.canvas.getContext('2d')!;
        g.clearRect(0, 0, 512, 64);
        g.font = 'bold 34px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 7;
        g.strokeStyle = 'rgba(0, 0, 0, 0.75)';
        g.fillStyle = '#ffffff';
        const text = `${item.l.name}  ${nm.toFixed(1)} NM`;
        g.strokeText(text, 256, 32, 500);
        g.fillText(text, 256, 32, 500);
        item.texture.needsUpdate = true;
      }
    },
    toggle() {
      group.visible = !group.visible;
    },
  };
}
