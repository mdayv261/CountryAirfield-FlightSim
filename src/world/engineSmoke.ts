import * as THREE from 'three';

// Black smoke from a wrecked engine: puffs leave the nose with the aircraft's speed, are dragged to the wind's, and so
// stream back past the cockpit in flight and rise in a column on the ground.

const PUFFS = 160;
const LIFE = 3.5;
const PER_SECOND = PUFFS / LIFE;
/** How fast a puff takes up the wind's speed, 1/s. */
const DRAG = 1.6;

interface Puff {
  sprite: THREE.Sprite;
  velocity: THREE.Vector3;
  age: number;
}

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

export class EngineSmoke {
  readonly object = new THREE.Group();
  private readonly puffs: Puff[] = [];
  private next = 0;
  private owed = 0;

  constructor(private readonly random: () => number = Math.random) {
    const map = blob();
    for (let i = 0; i < PUFFS; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: 0x1a1a1a, transparent: true, depthWrite: false }));
      sprite.visible = false;
      this.object.add(sprite);
      this.puffs.push({ sprite, velocity: new THREE.Vector3(), age: 0 });
    }
  }

  /** `from` is where the smoke comes out now (null: none), `velocity` the aircraft's. */
  update(dt: number, from: THREE.Vector3 | null, velocity: THREE.Vector3, wind: THREE.Vector3): void {
    if (dt <= 0) return;
    const r = () => this.random() * 2 - 1;
    for (const p of this.puffs) {
      if (!p.sprite.visible) continue;
      p.age += dt;
      if (p.age > LIFE) {
        p.sprite.visible = false;
        continue;
      }
      const k = Math.min(1, DRAG * dt);
      p.velocity.x += (wind.x - p.velocity.x) * k;
      p.velocity.y += (2 - p.velocity.y) * k;
      p.velocity.z += (wind.z - p.velocity.z) * k;
      p.sprite.position.addScaledVector(p.velocity, dt);
      const f = p.age / LIFE;
      p.sprite.scale.setScalar(0.5 + 6 * f);
      p.sprite.material.opacity = 0.7 * Math.min(1, 0.4 + f * 6) * (1 - f);
    }
    if (!from) {
      this.owed = 0;
      return;
    }
    this.owed += PER_SECOND * dt;
    for (; this.owed >= 1; this.owed--) {
      const p = this.puffs[this.next];
      this.next = (this.next + 1) % PUFFS;
      // Spread along the path flown this frame, so fast flight leaves a trail, not beads.
      p.sprite.position.copy(from).addScaledVector(velocity, -this.random() * dt);
      p.sprite.position.x += r() * 0.25;
      p.sprite.position.y += r() * 0.2;
      p.sprite.position.z += r() * 0.25;
      p.velocity.copy(velocity).add(new THREE.Vector3(r(), r() + 0.5, r()));
      p.sprite.scale.setScalar(0.5);
      p.sprite.material.opacity = 0.3;
      p.sprite.visible = true;
      p.age = 0;
    }
  }

  /** Puffs in the air. */
  get count(): number {
    return this.puffs.filter((p) => p.sprite.visible).length;
  }
}
