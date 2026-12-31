import { Vector3 } from 'three';
import { deform } from '../src/kinematics.js';

// Split only the interactive work, never the displayed topology. Each run
// uses the exporter's original skinning arithmetic and original corner order.
export function poseSkin(parts, rig, relative, attribute) {
  const point = new Vector3();
  const runs = [];
  const previous = new Map();
  let complete = true;
  function indexRuns() {
    let offset = 0;
    for (const [i, part] of parts.entries()) {
      const { weights, xyz, output } = part;
      let k = 0;
      for (let start = 0; start < xyz.length; start += 96) {
        const end = Math.min(start + 96, xyz.length);
        const first = k,
          bones = new Set();
        for (let j = start; j < end; j += 3) {
          const count = weights[k++];
          for (let n = 0; n < count; n++, k += 2) bones.add(rig.index.get(weights[k]));
        }
        runs.push({
          bones: [...bones],
          xyz: xyz.subarray ? xyz.subarray(start, end) : xyz.slice(start, end),
          weights: weights.subarray ? weights.subarray(first, k) : weights.slice(first, k),
          output: output.subarray(start, end),
          matrix: relative.get(i),
          start: offset + start,
        });
      }
      offset += xyz.length;
    }
  }
  function apply({ xyz, weights, output }, matrix) {
    deform(xyz, weights, rig.index, output);
    if (matrix)
      for (let j = 0; j < output.length; j += 3)
        point.fromArray(output, j).applyMatrix4(matrix).toArray(output, j);
  }
  function reset() {
    complete = true;
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, attribute.array.length);
    attribute.needsUpdate = true;
  }
  function update() {
    const changed = new Set();
    for (const bone of rig.nodes) {
      const old = previous.get(bone);
      if (!old) previous.set(bone, bone.matrix.clone());
      else if (!old.equals(bone.matrix)) {
        old.copy(bone.matrix);
        changed.add(bone);
      }
    }
    if (complete) {
      for (const [i, part] of parts.entries()) apply(part, relative.get(i));
      reset();
      complete = false;
      return;
    }
    if (!changed.size) return;
    // Timeline playback and unedited frames never pay for the run index.
    if (!runs.length) indexRuns();
    for (const run of runs) {
      if (!run.bones.some((bone) => changed.has(bone))) continue;
      apply(run, run.matrix);
      attribute.addUpdateRange(run.start, run.output.length);
    }
    attribute.needsUpdate = true;
  }
  return { update, reset };
}
