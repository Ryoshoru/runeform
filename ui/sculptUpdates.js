import { Box3, Sphere, Vector3 } from 'three';

// Collect old positions before a dab moves them. Every triangle incident
// to one of these vertices intersects this box in the current picking tree,
// including faces across a rim or a seam. The brush's new bounds alone
// would miss vertices pulled out of the old surface.
export function sculptUpdates(geometry) {
  const pos = geometry.attributes.position;
  const region = new Box3(),
    point = new Vector3(),
    bounds = new Box3();
  const vertices = new Set(),
    nodes = new Set();
  let full = true;
  pos.onUpload(() => {
    full = false;
  });
  function touch(i) {
    if (vertices.has(i)) return;
    vertices.add(i);
    region.expandByPoint(point.fromBufferAttribute(pos, i));
  }
  function reset() {
    vertices.clear();
    region.makeEmpty();
    nodes.clear();
  }
  function rebuild() {
    reset();
    pos.clearUpdateRanges();
    full = true;
    pos.needsUpdate = true;
    geometry.boundingSphere = null;
  }
  function flush(tree) {
    if (!vertices.size) return;
    tree.shapecast({
      intersectsBounds(box, leaf, score, depth, id) {
        if (!region.intersectsBox(box)) return false;
        nodes.add(id);
        return true;
      },
      intersectsRange: () => false,
    });
    tree.refit(nodes);
    // Keep culling conservative without scanning every vertex again.
    tree.getBoundingBox(bounds).getBoundingSphere((geometry.boundingSphere ??= new Sphere()));
    if (!full) {
      // Adjacent ranges are merged by Three before uploading to WebGL.
      for (const i of vertices) pos.addUpdateRange(i * 3, 3);
    }
    pos.needsUpdate = true;
    reset();
  }
  return { touch, vertices, flush, rebuild };
}
