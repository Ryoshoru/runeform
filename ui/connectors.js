import { Vector3 } from 'three';
import { getKernel } from './base.js';
import { inspect, expandFaces, stl } from './geometry.js';

export function connectorSettings(profile, settings = {}) {
  const {
    type = 'round',
    diameter = 0,
    depth = 0,
    clearance = profile.sla ? 0.15 : 0.2,
    extra = 0.4,
  } = settings;
  const valid = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
  if (
    !['round', 'keyed', 'dowel', 'plain'].includes(type) ||
    (diameter !== 0 && !valid(diameter, 1.5, 12)) ||
    (depth !== 0 && !valid(depth, 1, 16)) ||
    !valid(clearance, 0, 1) ||
    !valid(extra, 0, 2)
  )
    throw Error('Check connector dimensions and clearances.');
  return { type, diameter, depth, clearance, extra };
}

// The keyed plug has one flat. Offset the flat by exactly the same
// per-side clearance as the arc. Use identical profiles on the fit strip.
export function connector({ keep, Manifold }, start, direction, length, radius, type, gap = 0) {
  let shape = keep(Manifold.cylinder(length, radius + gap, radius + gap, 48));
  if (type === 'keyed') shape = keep(shape.trimByPlane([-1, 0, 0], -(0.45 * radius + gap)));
  const axis = direction.toArray().findIndex((n) => Math.abs(n) > 0.5);
  const x = new Vector3().setComponent((axis + 1) % 3, 1),
    y = direction.clone().cross(x);
  const matrix = [...x.toArray(), 0, ...y.toArray(), 0, ...direction.toArray(), 0, ...start.toArray(), 1];
  return keep(shape.transform(matrix));
}

export function testGaps(clearance) {
  const first = Math.max(0, Math.min(80, Math.round(clearance * 100) - 10));
  return Array.from({ length: 5 }, (_, i) => (first + 5 * i) / 100);
}

// Engraved decimal numbers stay with the sockets after slicing. A
// seven-segment font keeps line widths above 0.5 mm without a font asset.
function digits(text, cx, y, box) {
  const segments = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
  const strokes = { a: [0, 4], b: [2, 2], c: [2, 0], d: [0, 0], e: [0, 0], f: [0, 2], g: [0, 2] };
  let x = cx - 5.45;
  for (const char of text) {
    if (char === '.') {
      box(x, y, 0.7, 0.7);
      x += 1.3;
      continue;
    }
    for (const s of segments[+char]) {
      const [u, v] = strokes[s],
        horizontal = 'adg'.includes(s);
      box(x + u, y + v, horizontal ? 2.55 : 0.55, horizontal ? 0.55 : 2.55);
    }
    x += 3.5;
  }
}

export async function toleranceTest(options) {
  const { type, diameter, depth, clearance, extra } = connectorSettings({}, options);
  if (!diameter || !depth || type === 'plain') throw Error('Choose a fitted connector first.');
  const { Manifold } = await getKernel(),
    objects = [];
  const keep = (obj) => {
    objects.push(obj);
    return obj;
  };
  const tools = { keep, Manifold },
    up = new Vector3(0, 0, 1),
    radius = diameter / 2;
  const gaps = testGaps(clearance),
    pitch = Math.max(13, diameter + 6),
    height = depth + extra + 2;
  const box = (x, y, z, w, h, d) => keep(keep(Manifold.cube([w, h, d])).translate([x, y, z]));
  try {
    const block = box(0, 0, 0, 5 * pitch, pitch + 6, height),
      cutters = [];
    gaps.forEach((gap, i) => {
      const x = (i + 0.5) * pitch;
      cutters.push(
        connector(tools, new Vector3(x, pitch / 2 + 6, 2), up, depth + extra + 1, radius, type, gap),
      );
      digits(gap.toFixed(2), x, 1, (a, b, w, h) => cutters.push(box(a, b, height - 0.6, w, h, 1)));
    });
    const plate = keep(block.subtract(keep(Manifold.union(cutters))));
    const x = 5 * pitch + pitch / 2 + 3,
      y = pitch / 2;
    const pin =
      type === 'dowel'
        ? connector(tools, new Vector3(x, y, 0), up, depth * 2, radius, type)
        : keep(
            box(x - pitch / 2, 0, 0, pitch, pitch, 2).add(
              connector(tools, new Vector3(x, y, 1.5), up, depth + 0.5, radius, type),
            ),
          );
    const mesh = keep(plate.add(pin)).getMesh();
    const verified = inspect(expandFaces(mesh.vertProperties, mesh.triVerts));
    if (verified.shells !== 2 || verified.open || verified.bad) throw Error('Could not build the fit strip.');
    return new Uint8Array(stl(verified));
  } finally {
    for (const obj of objects.reverse()) obj.delete();
  }
}
