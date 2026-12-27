import * as THREE from 'three';

// What a crash looks like: the airframe torn into wings, tail and fuselage pieces that
// tumble and settle, with flames and a column of black smoke.

const G = 9.81;

/** Split long triangles (longest edge first) so a full-span wing panel can be torn where it breaks. */
function subdivide(g: THREE.BufferGeometry, maxEdge: number): THREE.BufferGeometry {
  const names = Object.keys(g.attributes);
  const sizes = names.map((n) => g.attributes[n].itemSize);
  const out: number[][] = names.map(() => []);
  const at = names.indexOf('position');
  type Vertex = number[][];
  const read = (i: number): Vertex => names.map((n, a) => Array.from({ length: sizes[a] }, (_, k) => g.attributes[n].getComponent(i, k)));
  const middle = (p: Vertex, q: Vertex): Vertex => p.map((values, a) => values.map((x, k) => (x + q[a][k]) / 2));
  const edge = (p: Vertex, q: Vertex) => Math.hypot(p[at][0] - q[at][0], p[at][1] - q[at][1], p[at][2] - q[at][2]);
  const emit = (a: Vertex, b: Vertex, c: Vertex) => {
    const lengths = [edge(a, b), edge(b, c), edge(c, a)];
    const longest = Math.max(...lengths);
    if (longest <= maxEdge) {
      for (const v of [a, b, c]) v.forEach((values, n) => out[n].push(...values));
    } else if (longest === lengths[0]) {
      const m = middle(a, b);
      emit(a, m, c);
      emit(m, b, c);
    } else if (longest === lengths[1]) {
      const m = middle(b, c);
      emit(a, b, m);
      emit(a, m, c);
    } else {
      const m = middle(c, a);
      emit(a, b, m);
      emit(m, b, c);
    }
  };
  for (let i = 0; i + 2 < g.attributes.position.count; i += 3) emit(read(i), read(i + 1), read(i + 2));
  const result = new THREE.BufferGeometry();
  names.forEach((n, a) => result.setAttribute(n, new THREE.Float32BufferAttribute(out[a], sizes[a])));
  return result;
}

/** Cut a model's triangles into the groups a crash tears it into (in model axes). */
export function breakApart(root: THREE.Object3D): Map<string, THREE.Group> {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const bounds = new THREE.Box3().setFromObject(root).applyMatrix4(toRoot);
  const halfSpan = Math.max(-bounds.min.x, bounds.max.x);
  const wingFrom = Math.max(0.55, halfSpan * 0.2);
  const tailFrom = bounds.max.z * 0.55;
  const noseTo = bounds.min.z * 0.55;
  const where = (c: THREE.Vector3) =>
    c.x < -wingFrom ? 'left wing' : c.x > wingFrom ? 'right wing' : c.z > tailFrom ? 'tail' : c.z < noseTo ? 'nose' : 'fuselage';

  const parts = new Map<string, THREE.Group>();
  const m = new THREE.Matrix4();
  const centre = new THREE.Vector3();
  const corner = new THREE.Vector3();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const material = o.material as THREE.Material;
    let visible = !material.transparent;
    for (let p: THREE.Object3D | null = o; p && p !== root; p = p.parent) visible &&= p.visible;
    if (!visible) return;
    m.multiplyMatrices(toRoot, o.matrixWorld);
    const whole: THREE.BufferGeometry = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    whole.applyMatrix4(m);
    const g = subdivide(whole, 0.6);
    whole.dispose();
    const position = g.getAttribute('position');
    const chosen = new Map<string, number[]>();
    for (let i = 0; i + 2 < position.count; i += 3) {
      centre.set(0, 0, 0);
      for (let k = 0; k < 3; k++) centre.add(corner.fromBufferAttribute(position, i + k));
      const name = where(centre.divideScalar(3));
      let list = chosen.get(name);
      if (!list) chosen.set(name, (list = []));
      list.push(i, i + 1, i + 2);
    }
    // Scorched copy of the material, so the parked and flying aircraft are untouched.
    const burnt = material.clone() as THREE.MeshLambertMaterial;
    burnt.color?.multiplyScalar(0.45);
    burnt.emissive?.multiplyScalar(0.2);
    burnt.side = THREE.DoubleSide;
    for (const [name, vertices] of chosen) {
      const piece = new THREE.BufferGeometry();
      for (const [key, attribute] of Object.entries(g.attributes)) {
        const data = new Float32Array(vertices.length * attribute.itemSize);
        vertices.forEach((v, n) => {
          for (let k = 0; k < attribute.itemSize; k++) data[n * attribute.itemSize + k] = attribute.getComponent(v, k);
        });
        piece.setAttribute(key, new THREE.BufferAttribute(data, attribute.itemSize));
      }
      let part = parts.get(name);
      if (!part) parts.set(name, (part = new THREE.Group()));
      part.add(new THREE.Mesh(piece, burnt));
    }
    g.dispose();
  });
  return parts;
}

interface Piece {
  object: THREE.Group;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  rest: number;
  /** How it ends up: lying flat on the ground, a little askew. */
  lie: THREE.Quaternion;
}

interface Puff {
  sprite: THREE.Sprite;
  age: number;
  life: number;
  drift: THREE.Vector3;
}

/** A soft round blob for flames and smoke. */
function blob(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const r = Math.hypot(x - 31.5, y - 31.5) / 31.5;
      data.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - r) ** 1.3)], (y * n + x) * 4);
    }
  const t = new THREE.DataTexture(data, n, n);
  t.needsUpdate = true;
  return t;
}

const SMOKE = 70;
const FLAMES = 30;

export class Wreck {
  readonly object = new THREE.Group();
  private readonly pieces: Piece[] = [];
  private readonly smoke: Puff[] = [];
  private readonly flames: Puff[] = [];
  private readonly glow = new THREE.PointLight(0xff7a1a, 8, 25);
  private readonly fire = new THREE.Vector3();
  private time = 0;

  constructor(
    model: THREE.Object3D,
    velocity: THREE.Vector3,
    private readonly groundAt: (x: number, z: number) => number,
    private readonly random: () => number = Math.random,
  ) {
    const r = () => this.random() * 2 - 1;
    const box = new THREE.Box3();
    const offset = new THREE.Vector3();
    // Most of the speed is lost in the impact.
    const carry = velocity.clone().multiplyScalar(0.3).clampLength(0, 15);
    for (const [, part] of breakApart(model)) {
      box.setFromObject(part);
      box.getCenter(offset);
      for (const mesh of part.children as THREE.Mesh[]) mesh.geometry.translate(-offset.x, -offset.y, -offset.z);
      const size = box.getSize(new THREE.Vector3());
      part.position.copy(offset).applyQuaternion(model.quaternion).add(model.position);
      part.quaternion.copy(model.quaternion);
      const away = offset.clone().setY(0).normalize().applyQuaternion(model.quaternion);
      this.pieces.push({
        object: part,
        velocity: carry.clone().addScaledVector(away, 2 + 3 * this.random()).add(new THREE.Vector3(r(), 1 + 2 * this.random(), r())),
        spin: new THREE.Vector3(r(), r(), r()).multiplyScalar(3),
        rest: Math.min(size.y / 2, 0.35) + 0.02,
        lie: new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 0.08, new THREE.Euler().setFromQuaternion(model.quaternion, 'YXZ').y + r() * 0.7, r() * 0.12, 'YXZ')),
      });
      this.object.add(part);
    }
    this.fire.copy(model.position);
    const texture = blob();
    const puff = (list: Puff[], count: number, material: () => THREE.SpriteMaterial, life: number) => {
      for (let i = 0; i < count; i++) {
        const sprite = new THREE.Sprite(material());
        sprite.visible = false;
        this.object.add(sprite);
        list.push({ sprite, age: -(i / count) * life, life, drift: new THREE.Vector3() });
      }
    };
    puff(this.smoke, SMOKE, () => new THREE.SpriteMaterial({ map: texture, color: 0x141414, transparent: true, depthWrite: false }), 9);
    puff(this.flames, FLAMES, () => new THREE.SpriteMaterial({ map: texture, color: 0xff8a1f, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), 0.9);
    this.object.add(this.glow);
  }

  get parts(): number {
    return this.pieces.length;
  }

  update(dt: number, wind: THREE.Vector3): void {
    if (dt <= 0) return;
    this.time += dt;
    const r = () => this.random() * 2 - 1;
    let biggest: Piece | undefined;
    for (const p of this.pieces) {
      p.velocity.y -= G * dt;
      p.object.position.addScaledVector(p.velocity, dt);
      p.object.rotation.x += p.spin.x * dt;
      p.object.rotation.y += p.spin.y * dt;
      p.object.rotation.z += p.spin.z * dt;
      const floor = this.groundAt(p.object.position.x, p.object.position.z) + p.rest;
      if (p.object.position.y < floor) {
        p.object.position.y = floor;
        p.velocity.set(p.velocity.x * 0.5, Math.abs(p.velocity.y) > 2 ? -p.velocity.y * 0.2 : 0, p.velocity.z * 0.5);
        p.spin.multiplyScalar(0.4);
      }
      // Once down, gravity tips it over until it lies flat.
      if (p.object.position.y < floor + 0.3) p.object.quaternion.slerp(p.lie, Math.min(1, 5 * dt));
      if (!biggest || p.object.children.length > biggest.object.children.length) biggest = p;
    }
    if (biggest) this.fire.copy(biggest.object.position);

    const run = (list: Puff[], spawn: (p: Puff) => void, draw: (p: Puff, f: number) => void) => {
      for (const p of list) {
        const was = p.age;
        p.age += dt;
        if (p.age < 0) continue;
        if (was < 0 || p.age > p.life) {
          p.age = p.age > p.life ? 0 : p.age;
          spawn(p);
          p.sprite.visible = true;
        }
        p.sprite.position.addScaledVector(p.drift, dt);
        draw(p, p.age / p.life);
      }
    };
    run(
      this.smoke,
      (p) => {
        p.sprite.position.copy(this.fire).add(new THREE.Vector3(r() * 0.8, 1, r() * 0.8));
        p.drift.set(r() * 0.6 + wind.x * 0.7, 3 + this.random() * 1.5, r() * 0.6 + wind.z * 0.7);
      },
      (p, f) => {
        p.sprite.scale.setScalar(1.5 + 9 * f);
        p.sprite.material.opacity = 0.75 * Math.min(1, f * 8) * (1 - f);
      },
    );
    run(
      this.flames,
      (p) => {
        p.sprite.position.copy(this.fire).add(new THREE.Vector3(r() * 1.4, this.random() * 0.4, r() * 1.4));
        p.drift.set(r() * 0.5, 2 + this.random() * 2, r() * 0.5);
      },
      (p, f) => {
        p.sprite.scale.setScalar(2.2 * (1 - f * 0.7));
        p.sprite.material.opacity = 0.6 * (1 - f);
      },
    );
    this.glow.position.copy(this.fire).y += 1.5;
    this.glow.intensity = 8 + 4 * Math.sin(this.time * 17) * Math.sin(this.time * 7.3);
  }

  dispose(): void {
    this.object.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      } else if (o instanceof THREE.Sprite) o.material.dispose();
    });
    this.object.removeFromParent();
  }
}
