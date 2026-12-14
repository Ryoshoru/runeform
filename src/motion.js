import { prepareSkeleton } from './osrsSkeleton.js';
import { oldSchoolMotion } from './osrsMotion.js';
import { AnimationClip, AnimationMixer, Bone, LoopOnce, Matrix4, Object3D } from 'three';
import { editRig } from './joints.js';
import { controls, limbBlend } from './controls.js';
import { deform, skeleton } from './kinematics.js';

// Send the animation tracks and indexed mesh once. Keep the vertex order used
// by the print baker, including the reversed second and third corners.
export function packHierarchy(bones) {
  const nodes = [],
    lookup = new Map();
  function add(b) {
    if (!b?.isBone) return -1;
    if (lookup.has(b)) return lookup.get(b);
    const parent = add(b.parent);
    const i =
      nodes.push({
        parent,
        name: b.name,
        p: b.position.toArray(),
        q: b.quaternion.toArray(),
        s: b.scale.toArray(),
      }) - 1;
    lookup.set(b, i);
    return i;
  }
  return { nodes, boneNodes: bones.map(add) };
}
export function packMotion({
  clip,
  parts,
  ids,
  posed,
  hierarchy,
  used,
  frameMap,
  frameId,
  rest,
  type,
  scaleXZ,
  scaleY,
}) {
  const meshes = [];
  for (const [i, part] of parts.entries()) {
    const xyz = [],
      weights = [],
      indices = [];
    for (const mesh of part.meshes) {
      const g = posed.get(mesh)?.geometry.attributes,
        pos = mesh.attributes.pos;
      const offset = xyz.length / 3;
      for (let v = 0; v < pos.count; v++) {
        xyz.push(pos.getX(v), pos.getY(v), pos.getZ(v));
        const start = weights.length;
        weights.push(g ? 0 : -1);
        if (g)
          for (let k = 0; k < g.skinIndex.itemSize; k++) {
            const w = g.skinWeight.getComponent(v, k);
            if (w > 0) {
              weights[start]++;
              weights.push(g.skinIndex.getComponent(v, k), w);
            }
          }
      }
      for (let t = 0; t < mesh.indices.count; t += 3)
        indices.push(
          offset + mesh.indices.getX(t),
          offset + mesh.indices.getX(t + 2),
          offset + mesh.indices.getX(t + 1),
        );
    }
    if (indices.length) meshes.push({ id: ids[i], xyz, weights, indices });
  }
  const inverse = posed
    .values()
    .next()
    .value.skeleton.boneInverses.map((m) => m.toArray());
  return {
    clip: AnimationClip.toJSON(clip),
    ...hierarchy,
    inverse,
    meshes,
    used: [...used],
    frameMap:
      type === 'bone'
        ? { data: frameMap.data.map(({ type, data }) => ({ type, data: [...data] })), $fileid: frameId }
        : null,
    rest,
    type,
    frameId,
    scaleXZ,
    scaleY,
  };
}

// The decoder and print worker are never in the pointer-move path. Animate
// the indexed vertices once per frame, then gather corners into reused buffers.
function prepareClip(packet) {
  const { nodes, boneNodes, inverse } = packet;
  const root = new Object3D(),
    objects = [];
  for (const info of nodes) {
    const b = new Bone();
    b.name = info.name;
    b.position.fromArray(info.p);
    b.quaternion.fromArray(info.q);
    b.scale.fromArray(info.s);
    (objects[info.parent] ?? root).add(b);
    objects.push(b);
  }
  const bones = boneNodes.map((i) => objects[i]),
    inv = inverse.map((m) => new Matrix4().fromArray(m));
  const clip = AnimationClip.parse(packet.clip),
    mixer = new AnimationMixer(root);
  const { duration } = clip;
  if (!Number.isFinite(clip.duration) || clip.duration <= 0)
    throw Error('The animation has no playable duration.');
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  function seek(percent) {
    action.reset().play();
    mixer.setTime((duration * percent) / 100);
  }
  return { ...packet, root, bones, inv, seek, duration, used: new Set(packet.used) };
}

export function motion(packet, originalParts = null) {
  if (packet.type === 'oldschool') return oldSchoolMotion(packet, originalParts);
  const {
    root,
    bones,
    inv,
    meshes,
    scaleXZ,
    scaleY,
    rest,
    frameMap,
    type,
    frameId,
    seek,
    duration,
    used,
    markers,
  } = packet.type === 'osrs-skin' ? prepareSkeleton(packet) : prepareClip(packet);
  const matrices = bones.map(() => new Matrix4());
  const buffers = meshes.map(({ id, xyz, weights, indices }) => {
    const starts = new Uint32Array(xyz.length / 3);
    for (let i = 0, k = 0; i < starts.length; i++) {
      starts[i] = k;
      k += 1 + 2 * Math.max(0, weights[k]);
    }
    return {
      id,
      starts,
      xyz: new Float64Array(xyz),
      weights: new Float64Array(weights),
      indices: new Uint32Array(indices),
      vertices: new Float64Array(xyz.length),
      output: new Float64Array(indices.length * 3),
      final: new Float32Array(indices.length * 3),
    };
  });
  // Use the animation packet only as a source of joint identities,
  // bind transforms and weights when the user selected Original.
  const pivots =
    originalParts &&
    inv.map((m, i) => {
      if (packet.type === 'osrs-skin') return rest[i];
      const v = m.clone().invert().elements;
      return [v[12] * scaleXZ, v[14] * scaleXZ, v[13] * scaleY];
    });
  let previous, bind;
  function sample(percent, edits = {}, live = false, includeJoints = false) {
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw Error('Invalid pose position.');
    if (previous) bones.forEach((b, i) => b.quaternion.copy(previous[i]));
    if (!originalParts) seek(percent);
    const manual = edits?.rotations || edits?.goal;
    previous = manual ? bones.map((b) => b.quaternion.clone()) : null;
    const joints =
      manual || live || includeJoints || edits?.studio
        ? editRig(bones, edits, type === 'skin', scaleXZ, scaleY).filter((n) => used.has(n.id))
        : null;
    if (pivots && joints) for (const j of joints) j.xyz = pivots[j.id];
    root.updateMatrixWorld(true);
    // Skeletal ownership and mirror pairs depend only on the bind pose.
    // Legacy pivots are recomputed from their animated group positions.
    let rig = null;
    if (live || edits?.studio) {
      rig = bind
        ? { ...bind, nodes: bind.nodes.map((n, i) => ({ ...n, xyz: joints[i].xyz })) }
        : controls(joints, frameMap, rest, type + '-' + frameId);
      if (rest && !bind) bind = rig;
    }
    const drive = edits?.studio && !live ? skeleton(rig, edits.studio) : null;
    if (drive && edits.studio.frame !== percent) drive.pins(edits.studio.limits !== false);
    const blend = rig && limbBlend(rig);
    matrices.forEach((m, i) => m.multiplyMatrices(bones[i].matrixWorld, inv[i]));
    const parts = buffers.map((buffer, index) => {
      const { id, starts, xyz, weights, indices, vertices, output, final } = buffer;
      const source = originalParts?.[index];
      if (originalParts && (source?.id !== id || source.xyz.length !== output.length))
        throw Error('Original geometry does not match the rig.');
      if (source) output.set(source.xyz);
      else
        for (let i = 0; i < starts.length; i++) {
          let k = starts[i];
          const count = weights[k++],
            j = i * 3,
            x = xyz[j],
            y = xyz[j + 1],
            z = xyz[j + 2];
          let u = count < 0 ? x : 0,
            v = count < 0 ? y : 0,
            w = count < 0 ? z : 0;
          for (let r = 0; r < count; r++) {
            const m = matrices[weights[k++]].elements,
              f = weights[k++];
            u += (m[0] * x + m[4] * y + m[8] * z + m[12]) * f;
            v += (m[1] * x + m[5] * y + m[9] * z + m[13]) * f;
            w += (m[2] * x + m[6] * y + m[10] * z + m[14]) * f;
          }
          vertices[j] = u * scaleXZ;
          vertices[j + 1] = w * scaleXZ;
          vertices[j + 2] = v * scaleY;
        }
      const links = buffer.links ?? [];
      for (let i = 0; i < indices.length; i++) {
        const index = indices[i],
          j = index * 3,
          t = i * 3;
        if (!source) {
          output[t] = vertices[j];
          output[t + 1] = vertices[j + 1];
          output[t + 2] = vertices[j + 2];
        }
        if (!rig || buffer.links) continue;
        const start = links.length;
        links.push(0);
        let k = starts[index];
        const count = weights[k++];
        for (let r = 0; r < count; r++) {
          const owner = rig.owner[weights[k++]],
            weight = weights[k++];
          if (owner != null) {
            links[start]++;
            links.push(owner, weight);
          }
        }
        if (blend) blend(links, start, output, t);
      }
      if (rig && rest) buffer.links = links;
      return {
        id,
        xyz: drive ? deform(output, links, drive.index, final) : output,
        ...(source ? { markers: source.markers } : markers ? { markers: markers(meshes[index]) } : {}),
        ...(live ? { weights: links } : {}),
      };
    });
    return { parts, controlRig: rig, rig: type, joints, duration };
  }
  return { duration, sample };
}
