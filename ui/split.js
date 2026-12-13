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
  let perimeter = 0,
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
    const face = sourceFaces?.[i / 3] ?? i / 3;
    const color = colors[face];
    const key = color & 0xe0e0e0;
    lengths.set(key, (lengths.get(key) ?? 0) + length);
    segments.push([x1, y1, x2 - x1, y2 - y1, length * length, face]);
  }
  if (!segments.length || segments.length > 4000) return;
  const span = Math.hypot(maxX - minX, maxY - minY);
  const dominant = Math.max(...lengths.values()) / perimeter;
  return { axis, at, u, v, segments, minX, minY, maxX, maxY, perimeter, span, dominant };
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

function rank(mesh, colors, parts) {
  const { min, size } = bounds(mesh.verts),
    longest = Math.max(...size);
  const choices = [];
  for (let axis = 0; axis < 3; axis++) {
    if (size[axis] < Math.max(6, longest * 0.18)) continue;
    const hints = parts.flatMap((p) => [p.min[axis], p.max[axis]]);
    const steps = Array.from({ length: 31 }, (_, i) => (i + 5.013) / 40);
    for (const t of steps) {
      const at = min[axis] + size[axis] * t;
      const cut = section(mesh, axis, at, colors);
      if (!cut) continue;
      const nearSeam = hints.some((value) => Math.abs(value - at) < size[axis] * 0.025);
      // Long, fine contours often mean a membrane, a tail tip or many
      // fingers. Prefer substantial parts, short cuts and fewer colours.
      const balance = 4 * t * (1 - t);
      const cost =
        ((cut.perimeter + cut.span + 0.035 * cut.segments.length) *
          (nearSeam ? 0.82 : 1) *
          (1.2 - 0.2 * cut.dominant)) /
        balance;
      choices.push({ axis, at, t, cost });
    }
  }
  return choices.sort((a, b) => a.cost - b.cost);
}

export async function planSplit(mesh, colors, profile, parts = []) {
  if (!profile || mesh.faces.length > 900000 || (mesh.shells > 1 && findPieces(mesh).items.length !== 1))
    throw Error('Choose a single connected print up to 300,000 triangles.');
  const tree = spatial(mesh);
  const original = crossings(mesh);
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
  const clearance = profile.sla ? 0.15 : 0.2;
  const wall = Math.max(profile.sla ? 0.55 : 0.8, profile.wall);
  const plans = [];
  const candidates = rank(mesh, colors, parts);
  return withSolid(mesh, ({ body, keep, output, rod, releaseTools }) => {
    const volume = body.volume();
    let attempts = 0;
    for (const { axis, at, t } of candidates) {
      if (plans.length === 3 || attempts >= 14) break;
      if (plans.some((p) => p.axis === axis && Math.abs(p.t - t) < 0.12)) continue;
      const slot = seat(section(mesh, axis, at, colors));
      if (!slot) continue;
      const { center, face } = slot;
      const normal = new Vector3().setComponent(axis, 1);
      const radius = Math.min(2.5, Math.floor((slot.radius - wall - clearance) * 4) / 4);
      if (radius < 0.75) continue;
      // Require room around the entire socket, including its blind end.
      // A conservative distance bound between samples protects thin walls.
      let pin;
      for (const sign of [1, -1]) {
        for (let r = radius; r >= (pin?.radius ?? 0.5) + 0.25; r -= 0.25) {
          const depth = 2 * r + 0.4;
          const direction = normal.clone().multiplyScalar(sign);
          const margin = Math.hypot(r + wall + clearance, 0.25);
          let ok = true;
          for (let d = -0.5; d < depth + 0.5; d += 0.5) {
            const point = center.clone().addScaledVector(direction, Math.min(d, depth));
            if (tree.closestPointToPoint(point, {}, 0, margin)?.distance < margin) {
              ok = false;
              break;
            }
          }
          if (ok) {
            pin = { radius: r, direction, depth, sign };
            break;
          }
        }
      }
      if (!pin) continue;
      attempts++;
      try {
        const { direction, depth, radius: r, sign } = pin;
        const halves = body.splitByPlane(normal.toArray(), at).map(keep);
        if (halves.some((h) => h.volume() < volume * 0.045)) continue;
        const start = center.clone().addScaledVector(direction, -0.5);
        const peg = rod(start, direction, 2 * r + 0.5, r, 8);
        const hole = rod(start, direction, depth + 0.5, r + clearance, 8);
        const male = keep(halves[sign > 0 ? 1 : 0].add(peg));
        const female = keep(halves[sign > 0 ? 0 : 1].subtract(hole));
        const tint = new Map([['default', face]]);
        const pair = [output(male, tint), output(female, tint)];
        const delta = volume - male.volume() - female.volume();
        const expected = (hole.volume() * depth) / (depth + 0.5) - (peg.volume() * 2 * r) / (2 * r + 0.5);
        if (Math.abs(delta - expected) > Math.max(0.005, expected * 0.003)) continue;
        if (!pair.every(checked)) continue;
        plans.push({ axis, at, t, pair, sign, diameter: 2 * r, clearance });
      } catch {
        // Degenerate plane or secondary fragment. Try a different section.
      } finally {
        releaseTools();
      }
    }
    if (!plans.length)
      throw Error('No sturdy two-part split found. Try a larger size or keep the model whole.');
    return plans;
  });
}

export function previewSplit(plan) {
  const { pair, axis, sign } = plan;
  const gap = Math.max(8, ...pair.flatMap((m) => bounds(m.verts).size.map((s) => s * 0.16)));
  const parts = pair.map((m, i) => {
    const offset = sign * gap * (i - 0.5) + (axis === 2 ? gap / 2 : 0);
    return { ...m, verts: m.verts.map((x, j) => (j % 3 === axis ? x + offset : x)) };
  });
  const preview = combine(parts);
  return { ...preview, size: bounds(preview.verts).size };
}

export function exportSplit(plan, colors, format) {
  const files = {};
  plan.pair.forEach((mesh, i) => {
    const part = { ...mesh, colors: keptColors(colors, mesh.sourceFaces) };
    files[(i ? 'socket' : 'pin') + '.' + format] =
      format === '3mf' ? threeMF(part) : new Uint8Array(stl(part));
  });
  return zipSync(files, { level: 1 });
}
