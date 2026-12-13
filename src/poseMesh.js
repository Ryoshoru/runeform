// A body can be split across model IDs and material ranges. Old frame
// animations use one bone assignment per seam position. Match the first
// vertex in assembly order so pieces follow the same joint. Modern skin
// weights belong to individual vertices and must stay independent.
export function poseMesh(parts, modern) {
  const meshes = parts.flatMap((part) => part.meshes);
  const bonecount = parts.reduce((n, part) => Math.max(n, part.bonecount), 0);
  if (!modern) {
    const seams = new Map();
    for (const { attributes, vertexstart, vertexend } of meshes) {
      const { pos, boneids, boneweights } = attributes;
      for (let i = vertexstart; i < vertexend; i++) {
        const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].join(',');
        const first = seams.get(key);
        if (!first) {
          seams.set(key, { boneids, boneweights, i });
        } else if (
          boneids &&
          boneweights &&
          first.boneids &&
          first.boneweights &&
          boneids.getX(i) !== first.boneids.getX(first.i)
        ) {
          boneids.copyAt(i, first.boneids, first.i);
          boneweights.copyAt(i, first.boneweights, first.i);
        }
      }
    }
  }
  return { meshes, bonecount };
}
