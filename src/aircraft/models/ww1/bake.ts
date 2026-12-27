// Merges the many small plain meshes a model is built from into a few, so that it costs a
// handful of draw calls instead of a hundred or more.

import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshLambertMaterial, type Material, type Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** A plain coloured material: its colour can move into the vertices, so many can share one mesh. */
const plain = (m: Material): m is MeshLambertMaterial => m instanceof MeshLambertMaterial && !m.map && !m.transparent;

/**
 * Replace every mesh under `root`, except inside the `moving` groups (left in place, to be baked
 * by themselves), by merged ones. Shapes that share a material, or are plain colours, join up.
 */
export function bake(root: Object3D, moving: readonly Object3D[] = []): void {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const found: Mesh[] = [];
  const visit = (o: Object3D) => {
    if (o !== root && moving.includes(o)) return;
    if (o instanceof Mesh) found.push(o);
    o.children.forEach(visit);
  };
  visit(root);

  const batches = new Map<string, { material: Material; parts: BufferGeometry[] }>();
  for (const mesh of found) {
    const material = mesh.material as Material;
    const source = mesh.geometry as BufferGeometry;
    const g = source.index ? source.toNonIndexed() : source.clone();
    g.applyMatrix4(new Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld));
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const colours = g.getAttribute('color') as BufferAttribute | undefined;
    let key = material.uuid;
    if (plain(material)) {
      key = `${material.side}|${material.polygonOffset}|${material.polygonOffsetFactor}|${material.flatShading}`;
      const { r, g: green, b } = material.color;
      const count = g.getAttribute('position').count;
      const baked = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const own = material.vertexColors && colours ? [colours.getX(i), colours.getY(i), colours.getZ(i)] : [1, 1, 1];
        baked.set([own[0] * r, own[1] * green, own[2] * b], i * 3);
      }
      g.setAttribute('color', new BufferAttribute(baked, 3));
      g.deleteAttribute('uv');
    } else if (!(material as MeshLambertMaterial).vertexColors) g.deleteAttribute('color');
    let batch = batches.get(key);
    if (!batch) {
      let shared = material;
      if (plain(material)) {
        shared = material.clone();
        (shared as MeshLambertMaterial).color.set(0xffffff);
        (shared as MeshLambertMaterial).vertexColors = true;
      }
      batches.set(key, (batch = { material: shared, parts: [] }));
    }
    batch.parts.push(g);
  }
  for (const mesh of found) {
    // A mesh with children (none at present) would lose them: keep to leaves.
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
  for (const { material, parts } of batches.values()) {
    const merged = mergeGeometries(parts);
    if (!merged) throw new Error('bake: shapes with different attributes share a material');
    parts.forEach((p) => p.dispose());
    root.add(new Mesh(merged, material));
  }
  dropEmpty(root, moving);
}

/** Remove groups left with nothing in them. */
function dropEmpty(o: Object3D, moving: readonly Object3D[]): void {
  for (const child of [...o.children]) {
    if (moving.includes(child)) continue;
    dropEmpty(child, moving);
    if (child instanceof Group && child.children.length === 0) child.removeFromParent();
  }
}
