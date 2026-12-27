import * as THREE from 'three';
import { CLOUDS } from './layout';
import { mulberry32, valueNoise } from './noise';

/** One rounded lobe of a cloud: centre and semi-axes, m, and the centre of the cloud it belongs to. */
export interface CloudLobe {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  cx: number;
  cz: number;
}

/**
 * Scattered fair-weather cumulus: separate clouds with flat bases at various heights
 * and lumpy, cauliflower tops. Clouds are placed on a jittered grid with
 * gaps between them. Each has a ring of wide lobes sitting on the base and smaller lobes
 * piled towards the middle.
 */
export function generateCloudLobes(): CloudLobe[] {
  const rng = mulberry32(CLOUDS.seed);
  const lobes: CloudLobe[] = [];
  const half = CLOUDS.extent / 2;
  const cells = Math.round(CLOUDS.extent / CLOUDS.spacing);
  const cell = CLOUDS.extent / cells;
  const between = (range: readonly [number, number], t: number) => range[0] + t * (range[1] - range[0]);

  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      const cx = -half + (i + 0.15 + 0.7 * rng()) * cell;
      const cz = -half + (j + 0.15 + 0.7 * rng()) * cell;
      const patchiness = valueNoise(cx / 6000, cz / 6000, CLOUDS.seed);
      if (rng() > CLOUDS.fill * (0.4 + 1.2 * patchiness)) continue;

      // Most clouds are small, a few are large.
      const size = rng() * rng();
      const R = between(CLOUDS.radius, size);
      const depth = between(CLOUDS.depth, size) * (0.8 + 0.2 * rng());
      const count = Math.round(between(CLOUDS.lobes, size));
      // Each cloud has its own base height, low enough that its top stays under the ceiling.
      const base = CLOUDS.base + rng() * Math.max(0, CLOUDS.ceiling - depth - CLOUDS.base);
      for (let l = 0; l < count; l++) {
        // The first half of the lobes form the flat base; the rest build the top.
        const level = l < count / 2 ? 0 : rng();
        const ang = rng() * Math.PI * 2;
        const dist = Math.sqrt(rng()) * R * 0.75 * (1 - 0.7 * level);
        const r = R * (0.28 + 0.22 * rng()) * (1 - 0.3 * level);
        const ry = Math.min(r * 0.8, depth / (1 + CLOUDS.baseSquash));
        const room = depth - ry * (1 + CLOUDS.baseSquash);
        lobes.push({
          x: cx + Math.cos(ang) * dist,
          y: base + ry * CLOUDS.baseSquash + level * room,
          z: cz + Math.sin(ang) * dist,
          rx: r,
          ry,
          rz: r,
          cx,
          cz,
        });
      }
    }
  }
  return lobes;
}

export interface Clouds {
  mesh: THREE.InstancedMesh;
  /** Keep the cloud field centred on the viewer, so there are clouds wherever you fly. */
  update(from: THREE.Vector3): void;
}

/** The cloud layer as one instanced mesh of rounded puffs with flattened, shaded bases. */
export function createClouds(lobes = generateCloudLobes()): Clouds {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const pos = geometry.getAttribute('position');
  const colours = new Float32Array(pos.count * 3);
  const under = new THREE.Color(CLOUDS.underside);
  const top = new THREE.Color(CLOUDS.colour);
  const c = new THREE.Color();
  for (let k = 0; k < pos.count; k++) {
    const y = pos.getY(k);
    // Normals are kept from the sphere, so the flattened base still shades softly.
    c.lerpColors(under, top, THREE.MathUtils.smoothstep(y, -0.3, 0.7)).toArray(colours, k * 3);
    if (y < 0) pos.setY(k, y * CLOUDS.baseSquash);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));

  const mesh = new THREE.InstancedMesh(
    geometry,
    // Clouds lie beyond the fog range; fogging them would hide them in haze.
    new THREE.MeshLambertMaterial({ vertexColors: true, emissive: CLOUDS.emissive, fog: false }),
    lobes.length,
  );
  mesh.name = 'clouds';
  // The field moves with the viewer, so it is never wholly out of sight.
  mesh.frustumCulled = false;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const centre = new THREE.Vector2(Infinity, Infinity);
  const wrap = (d: number) => d - CLOUDS.extent * Math.round(d / CLOUDS.extent);
  const update = (from: THREE.Vector3) => {
    if (Math.hypot(from.x - centre.x, from.z - centre.y) < CLOUDS.recentre) return;
    centre.set(from.x, from.z);
    lobes.forEach((l, k) => {
      const dx = wrap(l.cx - from.x);
      const dz = wrap(l.cz - from.z);
      // Shrink clouds near the edge of the field so they don't appear suddenly.
      const fade = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(dx), Math.abs(dz)) / (CLOUDS.extent / 2), 0.85, 1);
      p.set(from.x + dx + (l.x - l.cx) * fade, l.y, from.z + dz + (l.z - l.cz) * fade);
      mesh.setMatrixAt(k, m.compose(p, q, s.set(l.rx, l.ry, l.rz).multiplyScalar(fade)));
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(new THREE.Vector3());
  return { mesh, update };
}
