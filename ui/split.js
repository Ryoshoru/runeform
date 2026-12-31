import { connector, connectorSettings } from './connectors.js';
import { Vector3 } from 'three';
import { zipSync } from 'fflate';
import { withSolid, combine } from './joints.js';
import { bounds, threeMF, stl } from './geometry.js';
import { keptColors, findPieces } from './pieces.js';
import { crossings, spatial } from './intersections.js';

// Scan a set of planes before spending time on booleans. Work in a cyclic
// (u,v,axis) basis so the same contour logic covers all three directions.
function section(mesh, axis, at, colors) {
  const { verts, faces, sourceFaces } = mesh;
  const u = (axis + 1) % 3,
    v = (axis + 2) % 3;
  const segments = [];
  let twiceArea = 0,
    perimeter = 0,
    minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const lengths = new Map();
  for (let i = 0; i < faces.length; i += 3) {
    const a = 3 * faces[i],
      b = 3 * faces[i + 1],
      c = 3 * faces[i + 2];
    const A = verts[a + axis] > at,
      B = verts[b + axis] > at,
      C = verts[c + axis] > at;
    if (A === B && B === C) continue;
    const top = A === B ? c : B === C ? a : b,
      left = top === a ? b : top === b ? c : a,
      right = top === a ? c : top === b ? a : b;
    const t = (at - verts[top + axis]) / (verts[left + axis] - verts[top + axis]);
    const s = (at - verts[top + axis]) / (verts[right + axis] - verts[top + axis]);
    const x = verts[top + u],
      y = verts[top + v];
    const x1 = x + t * (verts[left + u] - x),
      y1 = y + t * (verts[left + v] - y);
    const x2 = x + s * (verts[right + u] - x),
      y2 = y + s * (verts[right + v] - y);
    const length = Math.hypot(x1 - x2, y1 - y2);
    if (length < 1e-7) continue;
    minX = Math.min(minX, x1, x2);
    maxX = Math.max(maxX, x1, x2);
    minY = Math.min(minY, y1, y2);
    maxY = Math.max(maxY, y1, y2);
    perimeter += length;
    twiceArea +=
      (verts[top + axis] > at ? 1 : -1) *
      ((x1 - verts[u]) * (y2 - verts[v]) - (x2 - verts[u]) * (y1 - verts[v]));
    const face = sourceFaces?.[i / 3] ?? i / 3;
    const color = colors[face];
    const key = color & 0xe0e0e0;
    lengths.set(key, (lengths.get(key) ?? 0) + length);
    segments.push([x1, y1, x2 - x1, y2 - y1, length * length, face]);
  }
  if (!segments.length || segments.length > 4000) return;
  const span = Math.hypot(maxX - minX, maxY - minY);
  const dominant = Math.max(...lengths.values()) / perimeter;
  return {
    area: Math.abs(twiceArea) / 2,
    axis,
    at,
    u,
    v,
    segments,
    minX,
    minY,
    maxX,
    maxY,
    perimeter,
    span,
    dominant,
  };
}

// Locate the widest interior point, respecting holes and disjoint contours.
function seat(section) {
  const { axis, at, u, v, segments, minX, minY, maxX, maxY } = section;
  let best = 0,
    center,
    face;
  for (let i = 0; i < 15; i++)
    for (let j = 0; j < 15; j++) {
      const px = minX + ((maxX - minX) * (i + 0.5)) / 15,
        py = minY + ((maxY - minY) * (j + 0.5)) / 15;
      let inside = false,
        dist = Infinity,
        nearest;
      for (const [x, y, dx, dy, len, f] of segments) {
        const a = px - x,
          b = py - y;
        if (b < 0 !== b < dy && a < (dx * b) / dy) inside = !inside;
        const t = Math.max(0, Math.min(1, (a * dx + b * dy) / len));
        const d = (a - t * dx) ** 2 + (b - t * dy) ** 2;
        if (d < dist) {
          dist = d;
          nearest = f;
        }
        if (dist <= best) break;
      }
      if (inside && dist > best) {
        best = dist;
        center = new Vector3().setComponent(axis, at).setComponent(u, px).setComponent(v, py);
        face = nearest;
      }
    }
  return center && { center, face, radius: Math.sqrt(best) };
}

function rank(mesh, colors, parts, settings, guards) {
  const { min, size } = bounds(mesh.verts),
    longest = Math.max(...size);
  const choices = [];
  for (let axis = 0; axis < 3; axis++) {
    const manual = settings.axis != null;
    if (manual ? axis !== settings.axis : size[axis] < Math.max(6, longest * 0.18)) continue;
    const hints = parts.flatMap((p) => [p.min[axis], p.max[axis]]);
    const start = choices.length;
    const steps = Array.from({ length: 31 }, (_, i) => (i + 5.013) / 40);
    // Also sample right beside equipment boundaries, avoiding coplanar faces.
    for (const value of hints.slice(0, 128)) {
      const t = (value - min[axis]) / size[axis];
      if (t > 0.12 && t < 0.88) steps.push(t + 0.0003);
    }
    for (const t of manual ? [settings.t] : new Set(steps)) {
      const at = min[axis] + size[axis] * t;
      if (guards.some((g) => Math.abs(g.center[axis] - at) < g.radius)) continue;
      const cut = section(mesh, axis, at, colors);
      if (!cut) continue;
      const nearSeam = hints.some((value) => Math.abs(value - at) < size[axis] * 0.025);
      // Long, fine contours often mean a membrane, a tail tip or many
      // fingers. Prefer substantial parts, short cuts and fewer colours.
      const balance = 4 * t * (1 - t);
      const slot = seat(cut);
      if (!slot) continue;
      const room = settings.type === 'plain' ? 1 : 1 + 1.6 / Math.max(0.5, slot.radius);
      const cost =
        (room *
          ((cut.perimeter + cut.span + 2 * Math.sqrt(cut.area) + 0.035 * cut.segments.length) *
            (nearSeam ? 0.82 : 1) *
            (1.2 - 0.2 * cut.dominant))) /
        balance;
      choices.push({ axis, at, t, cost, slot, area: cut.area, seam: cut.perimeter, nearSeam });
    }
    // A waist between two broader sections often corresponds to a joint.
    // Use this only as a preference. Multiple islands still need a solid check.
    const ordered = choices.slice(start).sort((a, b) => a.t - b.t);
    for (let i = 1; i + 1 < ordered.length; i++) {
      const cut = ordered[i],
        left = ordered[i - 1],
        right = ordered[i + 1];
      if (cut.area < 0.97 * Math.min(left.area, right.area) && cut.seam <= Math.max(left.seam, right.seam))
        cut.cost *= 0.86;
    }
  }
  return choices.sort((a, b) => a.cost - b.cost);
}

export async function planSplit(mesh, colors, profile, parts = [], options = {}, guards = [], cache) {
  if (!profile || mesh.faces.length > 900000 || (mesh.shells > 1 && findPieces(mesh).items.length !== 1))
    throw Error('Choose a single connected print up to 300,000 triangles.');
  // SplitSession owns immutable targets. A recut still constructs and
  // validates both new halves, but the uncut surface has not changed.
  const entry = cache?.get(mesh) ?? { tree: spatial(mesh) };
  cache?.set(mesh, entry);
  const { tree } = entry;
  const original = (entry.scan ??= crossings(mesh, false, null, tree));
  if (!original.complete) throw Error('Intersection scan incomplete. Reduce mesh smoothing to split.');
  function key(data, a, b) {
    const x = data.sourceFaces?.[a] ?? a,
      y = data.sourceFaces?.[b] ?? b;
    return Math.min(x, y) * 16777216 + Math.max(x, y);
  }
  const inherited = new Set(original.pairs.map(([a, b]) => key(mesh, a, b)));
  function checked(part) {
    if (part.shells !== 1) return false;
    const scan = crossings(part);
    return scan.complete && scan.pairs.every(([a, b]) => inherited.has(key(part, a, b)));
  }
  const settings = connectorSettings(profile, options);
  const { clearance, extra, type } = settings;
  const manual = options.axis != null;
  if (manual && (![0, 1, 2].includes(options.axis) || !(options.t >= 0.01 && options.t <= 0.99)))
    throw Error('Choose a cut between 1% and 99%.');
  const wall = Math.max(profile.sla ? 0.55 : 0.8, profile.wall, 2 * (profile.nozzle ?? 0));
  const plans = [];
  const plain = type === 'plain';
  const reuse =
    !manual &&
    entry.colors === colors &&
    entry.parts === parts &&
    entry.plain === plain &&
    (entry.guards === guards || (!entry.guards?.length && !guards.length));
  const candidates = reuse
    ? entry.candidates
    : rank(mesh, colors, parts, { ...options, ...settings }, guards);
  if (!manual) Object.assign(entry, { colors, parts, plain, guards, candidates });
  return withSolid(mesh, (tools) => {
    const { body, keep, output, releaseTools } = tools;
    const volume = body.volume();
    let attempts = 0;
    for (const { axis, at, t, slot, seam, area, nearSeam } of candidates) {
      if (plans.length === 3 || attempts >= 20) break;
      if (plans.some((p) => p.axis === axis && Math.abs(p.t - t) < 0.1)) continue;
      const { center, face } = slot;
      const normal = new Vector3().setComponent(axis, 1);
      const maxRadius = slot.radius - wall - clearance;
      const radius = settings.diameter ? settings.diameter / 2 : Math.min(2.5, Math.floor(maxRadius * 4) / 4);
      // A ball swept along the socket bounds the whole cylindrical tool,
      // including its blind end. Dowels require this on both sides.
      function room(r, sign, depth) {
        const margin = Math.hypot(r + wall + clearance, 0.25);
        const steps = Math.ceil((depth + 0.5) * 2);
        for (let i = 0; i <= steps; i++) {
          const point = center.clone().addScaledVector(normal, sign * (-0.5 + ((depth + 0.5) * i) / steps));
          if (tree.closestPointToPoint(point, {}, 0, margin)?.distance < margin) return false;
        }
        return true;
      }
      let pin = type === 'plain' ? { sign: 1, r: 0, depth: 0 } : null;
      for (let r = radius; !pin && r >= 0.75 && r <= maxRadius; r -= 0.25) {
        const depth = settings.depth || 2 * r;
        for (const sign of [1, -1]) {
          if (!room(r, sign, depth + extra)) continue;
          if (type === 'dowel' && !room(r, -sign, depth + extra)) continue;
          pin = { sign, r, depth };
          break;
        }
        if (settings.diameter) break;
      }
      if (!pin) continue;
      attempts++;
      try {
        const { sign, r, depth } = pin;
        const halves = body.splitByPlane(normal.toArray(), at).map(keep);
        if (halves.some((h) => h.volume() < volume * (manual ? 0.001 : 0.045))) continue;
        let male = halves[sign > 0 ? 1 : 0],
          female = halves[sign > 0 ? 0 : 1],
          dowel,
          expected = 0;
        const tint = new Map([['default', face]]);
        if (type !== 'plain') {
          const direction = normal.clone().multiplyScalar(sign);
          const tool = (offset, length, gap = 0) =>
            connector(
              tools,
              center.clone().addScaledVector(direction, offset),
              direction,
              length,
              r,
              type,
              gap,
            );
          const holeDepth = depth + extra;
          const hole = tool(-0.5, holeDepth + 0.5, clearance);
          female = keep(female.subtract(hole));
          expected = (hole.volume() * holeDepth) / (holeDepth + 0.5);
          if (type === 'dowel') {
            male = keep(male.subtract(tool(-holeDepth, holeDepth + 0.5, clearance)));
            expected *= 2;
            dowel = output(tool(-depth, 2 * depth), tint, true);
          } else {
            const peg = tool(-0.5, depth + 0.5);
            male = keep(male.add(peg));
            expected -= (peg.volume() * depth) / (depth + 0.5);
          }
        }
        const delta = volume - male.volume() - female.volume();
        if (Math.abs(delta - expected) > Math.max(0.005, Math.abs(expected) * 0.003)) continue;
        const pair = [output(male, tint, true), output(female, tint, true)];
        if (!pair.every(checked) || (dowel && !checked(dowel))) continue;
        const guard = { center: center.toArray(), radius: Math.hypot(depth + extra, r + clearance) + wall };
        const protectedAreas = type === 'plain' ? guards : [...guards, guard];
        plans.push({
          axis,
          at,
          t,
          pair,
          sign,
          diameter: 2 * r,
          depth,
          type,
          clearance,
          extra,
          seam,
          area,
          nearSeam,
          guards: [protectedAreas, protectedAreas],
          dowels: dowel ? [dowel] : [],
        });
      } catch {
        // Degenerate plane or secondary fragment. Try a different section.
      } finally {
        releaseTools();
      }
    }
    if (!plans.length)
      throw Error(
        manual
          ? 'No safe cut here. Move the plane, reduce connector size or choose a plain cut.'
          : 'No sturdy split found. Try a smaller connector, a plain cut or a larger model.',
      );
    return plans;
  });
}

// Keep part coordinates in the assembly frame. The offset tree belongs
// exclusively to the preview and is never serialised into printable meshes.
function offsets(plan) {
  if (plan.offsets) return plan.offsets;
  const { axis, sign, pair, depth } = plan;
  const gap = Math.max(8, depth * 2.7, ...pair.flatMap((m) => bounds(m.verts).size.map((s) => s * 0.16)));
  return [...pair, ...plan.dowels].map((_, i) => {
    const d = [0, 0, 0];
    d[axis] = (i < 2 ? sign * gap * (i - 0.5) : 0) + (axis === 2 ? gap / 2 : 0);
    return d;
  });
}

export function extendSplit(previous, index, next) {
  const replace = (a, b) => [...a.slice(0, index), ...b, ...a.slice(index + 1)];
  const old = offsets(previous);
  const moved = offsets(next).map((d) => d.map((x, j) => x + old[index][j]));
  return {
    ...next,
    pair: replace(previous.pair, next.pair),
    guards: replace(previous.guards, next.guards),
    dowels: [...previous.dowels, ...next.dowels],
    offsets: replace(old, moved.slice(0, 2)).concat(moved.slice(2)),
  };
}

export function previewSplit(plan, together = false) {
  const shifts = offsets(plan);
  const parts = [...plan.pair, ...plan.dowels].map((m, i) =>
    together ? m : { ...m, verts: m.verts.map((x, j) => x + shifts[i][j % 3]) },
  );
  const preview = combine(parts);
  return { ...preview, size: bounds(preview.verts).size };
}

export function exportSplit(plan, colors, format) {
  const files = {};
  if (!['stl', '3mf'].includes(format)) throw Error('Select STL or 3MF for splits.');
  [...plan.pair, ...plan.dowels].forEach((mesh, i) => {
    const part = { ...mesh, colors: keptColors(colors, mesh.sourceFaces) };
    const name =
      i >= plan.pair.length
        ? 'dowel-' + (i - plan.pair.length + 1)
        : plan.pair.length === 2 && ['round', 'keyed'].includes(plan.type)
          ? i
            ? 'socket'
            : 'pin'
          : 'piece-' + (i + 1);
    files[name + '.' + format] = format === '3mf' ? threeMF(part) : new Uint8Array(stl(part));
  });
  return zipSync(files, { level: 1 });
}
