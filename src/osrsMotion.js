import { controls } from './controls.js';
import { deform, skeleton } from './kinematics.js';

// Frame bases list pivot, translation, rotation and scale operations on
// sets of vertex groups. These IDs are unrelated to RS3 frame-map IDs.
export function readBase(data) {
  const count = data[0];
  let offset = 1 + 2 * count;
  if (!count || offset > data.length) throw Error('Incomplete OSRS frame base.');
  return Array.from({ length: count }, (_, i) => {
    const start = offset;
    offset += data[1 + count + i];
    if (offset > data.length) throw Error('Incomplete OSRS vertex group list.');
    return { type: data[1 + i], data: Array.from(data.subarray(start, offset)) };
  });
}
export function readFrame(data, base, ops) {
  if (data.length < 3 || data.readUInt16BE() !== base || data[2] > ops.length)
    throw Error('Incompatible OSRS frame.');
  let offset = 3 + data[2];
  function delta() {
    if (offset >= data.length) throw Error('Incomplete OSRS frame.');
    if (data[offset] < 128) return data[offset++] - 64;
    offset += 2;
    return data.readUInt16BE(offset - 2) - 49152;
  }
  const values = ops.map(({ type }, i) => {
    const mask = i < data[2] ? data[3 + i] : 0;
    return [1, 2, 4].map((bit) => (mask & bit ? delta() : type === 3 ? 128 : 0));
  });
  if (offset !== data.length) throw Error('Unsupported OSRS frame format.');
  return values;
}

// Printing has binary visibility. Preserve partially faded surfaces
// until the frame makes them fully transparent.
export function faceVisibility({ faceGroups, alpha }, fades) {
  if (!faceGroups) return undefined;
  const markers = [];
  for (let i = 0; i < faceGroups.length; i++)
    if ((alpha?.[i] ?? 0) + fades[faceGroups[i]] >= 254.999) markers.push(i);
  return markers;
}

function mean(points, indices) {
  let x = 0,
    y = 0,
    z = 0;
  for (const i of indices) {
    x += points[i];
    y += points[i + 1];
    z += points[i + 2];
  }
  const n = indices.length || 1;
  return [x / n, y / n, z / n];
}

// Animate in cache space. Convert to millimetre-independent Z-up coordinates
// only after applying all group operations in their original order.
export function oldSchoolMotion({ base, ops, frames, ticks, meshes, scale }, originalParts = null) {
  const total = ticks.reduce((a, b) => a + b, 0),
    duration = total * 0.02;
  const rest = [],
    groups = new Map();
  const buffers = meshes.map(({ id, vertices, labels, indices }) => {
    const offset = rest.length;
    for (let j = 0; j < vertices.length; j += 3) {
      rest.push(vertices[j], -vertices[j + 2], vertices[j + 1]);
      const label = labels[j / 3];
      if (label == null) continue;
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(offset + j);
    }
    return { id, labels, indices, offset, xyz: new Float32Array(indices.length * 3) };
  });
  if (!groups.size || !duration || frames.length !== ticks.length)
    throw Error('No playable Old School vertex groups.');
  const points = new Float64Array(rest);
  const targets = ops.map((op) => op.data.flatMap((id) => groups.get(id) ?? []));
  const fades = new Float32Array(256);
  function sample(percent, edits = {}, live = false, includeJoints = false) {
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw Error('Invalid pose position.');
    let t = (total * percent) / 100,
      f = 0;
    while (f < ticks.length - 1 && t >= ticks[f]) t -= ticks[f++];
    const a = frames[f],
      b = frames[(f + 1) % frames.length],
      mix = t / ticks[f];
    points.set(rest);
    fades.fill(0);
    let cx = 0,
      cy = 0,
      cz = 0;
    if (!originalParts)
      for (let i = 0; i < ops.length; i++) {
        const { type } = ops[i],
          ids = targets[i];
        if (type === 5) {
          const fade = 8 * (a[i][0] + mix * (b[i][0] - a[i][0]));
          for (const group of ops[i].data) fades[group] += fade;
        }
        if (type > 3) continue;
        // A full turn is 256 units. Interpolate through the nearest angle.
        const value = (k) => {
          const d = b[i][k] - a[i][k];
          return a[i][k] + mix * (type === 2 ? ((d + 128) & 255) - 128 : d);
        };
        const x = value(0),
          y = value(1),
          z = value(2);
        if (type === 0) {
          const [u, v, w] = mean(points, ids);
          cx = u + x;
          cy = v + y;
          cz = w + z;
        } else if (type === 1) {
          for (const j of ids) {
            points[j] += x;
            points[j + 1] += y;
            points[j + 2] += z;
          }
        } else if (type === 3) {
          for (const j of ids) {
            points[j] = cx + ((points[j] - cx) * x) / 128;
            points[j + 1] = cy + ((points[j + 1] - cy) * y) / 128;
            points[j + 2] = cz + ((points[j + 2] - cz) * z) / 128;
          }
        } else if (x || y || z) {
          const r = Math.PI / 128;
          const sx = Math.sin(x * r),
            sy = Math.sin(y * r),
            sz = Math.sin(z * r);
          const ax = Math.cos(x * r),
            ay = Math.cos(y * r),
            az = Math.cos(z * r);
          for (const j of ids) {
            const u = points[j] - cx,
              v = points[j + 1] - cy,
              w = points[j + 2] - cz;
            const h = u * az + v * sz,
              k = v * az - u * sz,
              l = w * ax + k * sx;
            points[j] = cx + h * ay + l * sy;
            points[j + 1] = cy + k * ax - w * sx;
            points[j + 2] = cz + l * ay - h * sy;
          }
        }
      }
    for (let j = 0; j < points.length; j += 3) {
      const y = points[j + 1];
      points[j] *= scale[0];
      points[j + 1] = points[j + 2] * scale[0];
      points[j + 2] = -y * scale[1];
    }
    const joints =
      live || includeJoints || edits?.studio
        ? Array.from(groups, ([id, indices]) => ({ id: id + 1, xyz: mean(points, indices) }))
        : null;
    const rig = joints ? controls(joints, { data: ops }, null, 'osrs-' + base) : null;
    const drive = edits?.studio && !live ? skeleton(rig, edits.studio) : null;
    if (drive && edits.studio.frame !== percent) drive.pins(edits.studio.limits !== false);
    const parts = buffers.map(({ id, indices, labels, offset, xyz }, index) => {
      const weights = [];
      for (let i = 0; i < indices.length; i++) {
        const v = indices[i],
          j = offset + 3 * v;
        xyz[i * 3] = points[j];
        xyz[i * 3 + 1] = points[j + 1];
        xyz[i * 3 + 2] = points[j + 2];
        if (!rig) continue;
        const owner = rig.owner[labels[v] + 1];
        if (owner == null) weights.push(0);
        else weights.push(1, owner, 1);
      }
      if (originalParts) {
        const source = originalParts[index];
        if (source?.id !== id || source.xyz.length !== xyz.length)
          throw Error('Original geometry does not match the rig.');
        xyz.set(source.xyz);
      }
      return {
        id,
        markers: faceVisibility(meshes[index], fades),
        xyz: drive ? deform(xyz, weights, drive.index) : xyz,
        ...(live ? { weights } : {}),
      };
    });
    return { parts, controlRig: rig, rig: 'bone', joints, duration };
  }
  return { duration, sample };
}
