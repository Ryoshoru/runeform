import { readBase, faceVisibility } from './osrsMotion.js';
import { Bone, Euler, Object3D, Vector3 } from 'three';

function check(ok) {
  if (!ok) throw Error('Unsupported or incomplete OSRS skeletal animation.');
}

// Frame bases begin with the legacy group table. A newer base appends
// parent IDs and one or more bind matrices per bone, in cache ID order.
export function readSkeleton(base, clip, anim) {
  check(clip.length >= 10 && clip[0] === 1);
  const groupCount = base[0];
  let at = 1 + 2 * groupCount;
  for (let i = 0; i < groupCount; i++) at += base[1 + groupCount + i];
  check(at + 3 <= base.length);
  const count = base.readUInt16BE(at),
    sets = base[at + 2],
    slot = clip[7];
  at += 3;
  check(count > 0 && count <= 1024 && slot < sets && at + count * (2 + 76 * sets) <= base.length);
  const bones = Array.from({ length: count }, () => {
    const parent = base.readInt16BE(at);
    check(parent >= -1 && parent < count);
    const bind = Array.from({ length: 16 }, (_, k) => base.readFloatBE(at + 2 + slot * 76 + 4 * k));
    check(bind.every(Number.isFinite));
    at += 2 + 76 * sets;
    return { parent, bind, channels: [] };
  });
  const start = anim.animMayaStart ?? clip.readUInt16BE(3);
  const end = anim.animMayaEnd ?? clip.readUInt16BE(5);
  check(end > start);
  const tracks = clip.readUInt16BE(8);
  at = 10;
  const ops = groupCount ? readBase(base) : [];
  const visibility = [];
  let transforms = 0;
  for (let i = 0; i < tracks; i++) {
    check(at + 9 <= clip.length);
    const kind = clip[at++];
    let id = clip[at++] - 64;
    if (id >= 64) id = ((id - 128) << 8) + clip[at++];
    const channel = clip[at++] - 1,
      n = clip.readUInt16BE(at);
    const weightedTime = clip[at + 5];
    at += 6;
    check(at + 22 * n <= clip.length);
    // Kind 3 changes material properties. Kind 4 drives alpha on
    // the frame base's type-5 groups, independently of skin weights.
    const fade = kind === 4 && channel === 15 && ops[id]?.type === 5;
    if (kind !== 1 && !fade) {
      at += 22 * n;
      continue;
    }
    check(n && (fade || (bones[id] && channel >= 0 && channel < 9)) && weightedTime <= 1);
    const keys = [];
    let previous = -Infinity;
    for (let k = 0; k < n; k++) {
      const time = clip.readInt16BE(at);
      // A repeated tick is a discontinuity. The upper-bound search below
      // uses the final key at that tick without dividing by a zero span.
      check(time >= previous);
      previous = time;
      keys.push(time);
      for (let j = 0; j < 5; j++) keys.push(clip.readFloatBE(at + 2 + j * 4));
      at += 22;
    }
    check(keys.every(Number.isFinite));
    if (fade) {
      visibility.push({ groups: ops[id].data, keys, weightedTime });
      continue;
    }
    bones[id].channels[channel] = weightedTime ? { keys, weightedTime } : keys;
    transforms++;
  }
  check(at === clip.length && transforms);
  return { bones, start, end, visibility };
}

// Each key holds tick, value, incoming dx/dy and outgoing dx/dy. Smooth
// between baked samples when the cache omits a usable outgoing tangent.
export function sampleCurve(keys, t, weightedTime = false) {
  let lo = 0,
    hi = keys.length / 6 - 1;
  if (t < keys[0]) return keys[1];
  if (t >= keys[hi * 6]) return keys[hi * 6 + 1];
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (keys[mid * 6] > t) hi = mid;
    else lo = mid;
  }
  const i = lo * 6,
    j = i + 6;
  const span = keys[j] - keys[i],
    f = (t - keys[i]) / span;
  const a = keys[i + 1],
    b = keys[j + 1];
  if (!keys[i + 4] && !keys[i + 5]) return a;
  if (keys[i + 4] > 1e30 || keys[j + 2] > 1e30) return a + (b - a) * f;
  if (weightedTime) {
    // Tangents store three times the control-point offset. Solve the
    // Bezier time coordinate first, then evaluate the value at that u.
    const x1 = Math.max(0, keys[i + 4] / (3 * span)),
      x2 = Math.min(1, 1 - keys[j + 2] / (3 * span));
    let left = 0,
      right = 1;
    for (let k = 0; k < 23; k++) {
      const u = (left + right) * 0.5,
        v = 1 - u;
      if (u * (3 * v * v * x1 + u * (3 * v * x2 + u)) < f) left = u;
      else right = u;
    }
    const u = (left + right) * 0.5,
      v = 1 - u;
    return (
      a * v * v * v + (3 * a + keys[i + 5]) * v * v * u + (3 * b - keys[j + 3]) * v * u * u + b * u * u * u
    );
  }
  const m = keys[i + 4] ? keys[i + 5] / keys[i + 4] : 0;
  const n = keys[j + 2] ? keys[j + 3] / keys[j + 2] : 0;
  return a + (b - a) * f * f * (3 - 2 * f) + span * f * (1 - f) * ((1 - f) * m - f * n);
}

export function prepareSkeleton({
  skeleton: { bones: defs, start, end, visibility = [] },
  scale: [scaleXZ, scaleY],
  meshes,
  base,
}) {
  const root = new Object3D();
  const bones = defs.map(({ bind }, id) => {
    const bone = new Bone();
    bone.name = 'osrs-' + id;
    // Use the exact cache matrices for the inverse bind, even when a
    // nearly singular Euler decomposition would lose the original axes.
    bone.matrixAutoUpdate = false;
    bone.matrix.fromArray(bind).decompose(bone.position, bone.quaternion, bone.scale);
    bone.rotation.reorder('YXZ');
    return bone;
  });
  const order = new Uint8Array(bones.length);
  function link(id) {
    if (order[id] === 2) return;
    check(!order[id]);
    order[id] = 1;
    const { parent } = defs[id];
    if (parent !== -1) link(parent);
    (bones[parent] ?? root).add(bones[id]);
    order[id] = 2;
  }
  bones.forEach((_, i) => link(i));
  root.updateMatrixWorld(true);
  const inverse = bones.map((b) => {
    b.matrixAutoUpdate = true;
    check(Math.abs(b.matrixWorld.determinant()) > 1e-12);
    return b.matrixWorld.clone().invert();
  });
  const rest = bones.map((b) => {
    const p = new Vector3().setFromMatrixPosition(b.matrixWorld);
    return [p.x * scaleXZ, -p.z * scaleXZ, p.y * scaleY];
  });
  // Cache skinning uses (X,-Y,-Z). Reflect Z once on the output root so
  // the existing skin baker and Pose studio both receive the same axes.
  root.scale.z = -1;
  const used = new Set();
  for (const { weights, xyz } of meshes) {
    let k = 0;
    for (let v = 0; v < xyz.length; v += 3) {
      for (let j = weights[k++]; j > 0; j--) {
        let id = weights[k++];
        check(!!bones[id]);
        k++;
        while (id !== -1 && !used.has(id)) {
          used.add(id);
          id = defs[id].parent;
        }
      }
    }
    check(k === weights.length);
  }
  check(used.size);
  const pose = bones.map((b) => [b.rotation.x, b.rotation.y, b.rotation.z, ...b.position, ...b.scale]);
  const euler = new Euler(0, 0, 0, 'YXZ');
  const fades = new Float32Array(256);
  function seek(percent) {
    const t = start + ((end - start) * percent) / 100;
    fades.fill(0);
    for (const { groups, keys, weightedTime } of visibility) {
      const offset = sampleCurve(keys, t, weightedTime) * 255;
      for (const group of groups) fades[group] += offset;
    }
    for (let i = 0; i < bones.length; i++) {
      const channels = defs[i].channels,
        v = pose[i],
        bone = bones[i];
      for (let j = 0; j < channels.length; j++)
        if (channels[j]) {
          const curve = channels[j];
          v[j] = curve.weightedTime ? sampleCurve(curve.keys, t, true) : sampleCurve(curve, t);
        }
      bone.quaternion.setFromEuler(euler.set(v[0], v[1], v[2]));
      bone.position.fromArray(v, 3);
      bone.scale.fromArray(v, 6);
    }
  }
  return {
    root,
    bones,
    inv: inverse,
    meshes,
    scaleXZ,
    scaleY,
    rest,
    used,
    type: 'skin',
    frameId: 'osrs-' + base,
    seek,
    markers: visibility.length ? (mesh) => faceVisibility(mesh, fades) : null,
    duration: (end - start) * 0.02,
  };
}
