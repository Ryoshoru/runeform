import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, DoubleSide, IcosahedronGeometry, Ray, Vector3 } from 'three';
import { inspect, bounds } from '../ui/geometry.js';
import { subdivide } from '../ui/smooth.js';
import { repair } from '../ui/repair.js';
import { crosses, spatial } from '../ui/intersections.js';

const blue = 0x456789,
  red = 0xcc3311;
function box(x = 0) {
  return new BoxGeometry(10, 8, 6).translate(x, 0, 3).toNonIndexed().attributes.position.array;
}
function coloured(tri) {
  return inspect(
    tri,
    true,
    Array.from({ length: tri.length / 9 }, (_, i) => (i % 2 ? blue : red)),
  );
}
test('direct repair preserves a closed part and its sharp corners without inflating the surface', async () => {
  const src = coloured(box());
  for (const thickness of [0.4, 1.6]) {
    const m = await repair(src, 10, thickness);
    assert.deepEqual(bounds(m.verts).size, [10, 8, 6]);
    assert.equal(m.open + m.bad, 0);
    assert.equal(m.shells, 1);
    assert.deepEqual(new Set(m.colors), new Set([red, blue]));
    assert.equal(crosses(m), false);
    assert.equal(m.faces.length, 36);
  }
});
test('direct repair caps a hole, fuses overlaps and leaves a narrow gap open', async () => {
  const cap = await repair(coloured(box().slice(9)), 10, 0.8);
  assert.equal(cap.open + cap.bad, 0);
  assert.deepEqual(bounds(cap.verts).size, [10, 8, 6]);
  for (const x of [9.5, 10.3]) {
    const m = await repair(coloured([...box(), ...box(x)]), 10 + x, 0.8);
    assert.equal(m.open + m.bad, 0);
    assert.equal(m.shells, x < 10 ? 1 : 2);
  }
});
test('sheet thickness is measured in millimetres', async () => {
  const sheet = coloured([0, 0, 0, 30, 0, 0, 0, 20, 0]);
  const m = await repair(sheet, 30, 0.8);
  assert.equal(m.open + m.bad, 0);
  assert.equal(m.shells, 1);
  assert.ok(Math.abs(bounds(m.verts).size[2] - 0.8) < 1e-5);
  assert.deepEqual(new Set(m.colors), new Set([red]));
  await assert.rejects(repair(sheet, 30, 0), /thickness/);
});
test('a tapered double-sided weapon has one continuous wall, without bridging other items', async () => {
  const lower = [0, 0, 0, 0, 4, 0, 10, 0, 0, 0, 4, 0, 10, 4, 0, 10, 0, 0];
  const upper = (z) => [0, 0, 0.4, 10, 0, z, 10, 4, z, 0, 0, 0.4, 10, 4, z, 0, 4, 0.4];
  for (const levels of [0, 1, 2]) {
    const children = 4 ** levels;
    const run = async (z, separate = false) => {
      const mesh = inspect([...lower, ...upper(z)], true, [red, red, blue, blue]);
      const parents = [];
      const result = await repair(subdivide(mesh, levels, 10), 10, 0.5, [], undefined, parents, {
        mesh,
        children,
        part: (face) => (separate && face >= 2 * children ? 2 : 1),
      });
      assert.equal(result.open + result.bad, 0);
      assert.equal(result.pairedSheets, !separate && z === 0.53 ? 1 : 0);
      assert.equal(crosses(result), false);
      assert.equal(parents.length, result.colors.length);
      parents.forEach((face, i) => {
        if (face >= 0) assert.equal(result.colors[i], face < 2 * children ? red : blue);
      });
      const ray = new Ray(new Vector3(4.6, 0.37, -2), new Vector3(0, 0, 1));
      return spatial(result).raycast(ray, DoubleSide).length;
    };
    assert.equal(await run(0.53), 2);
    assert.equal(await run(0.53, true), 4);
    assert.equal(await run(0.63), 4);
  }
});

test('paired wing surfaces fuse with only the source gap added to the sheet target', async () => {
  const mesh = coloured([0, 0, 0, 40, 0, 0, 0, 25, 0, 0, 0, 0.05, 0, 25, 0.05, 40, 0, 0.05]);
  for (const wall of [0.5, 0.8]) {
    const m = await repair(mesh, 40, wall);
    assert.equal(m.open + m.bad, 0);
    assert.equal(m.shells, 1);
    assert.ok(Math.abs(bounds(m.verts).size[2] - (wall + 0.05)) < 1e-5);
  }
});
test('subdivision keeps hard edges and face colours', () => {
  const src = coloured(box());
  const saved = src.verts.slice();
  for (const levels of [1, 2]) {
    const m = subdivide(src, levels, 10);
    assert.deepEqual(src.verts, saved);
    assert.equal(m.faces.length, src.faces.length * 4 ** levels);
    assert.equal(m.colors.length, m.faces.length / 3);
    assert.ok(m.colors.every((c, i) => c === src.colors[Math.floor(i / 4 ** levels)]));
    assert.deepEqual(bounds(m.verts).size, [10, 8, 6]);
    const welded = inspect(Array.from(m.faces, (i) => Array.from(m.verts.slice(3 * i, 3 * i + 3))).flat());
    assert.equal(welded.open + welded.bad, 0);
  }
});
test('print smoothing changes curved geometry while keeping original corners', () => {
  const roof = coloured([
    -1, -0.5, 0, 0, -0.5, 0.4, 0, 0.5, 0.4, -1, -0.5, 0, 0, 0.5, 0.4, -1, 0.5, 0, 0, -0.5, 0.4, 1, -0.5, 0, 1,
    0.5, 0, 0, -0.5, 0.4, 1, 0.5, 0, 0, 0.5, 0.4,
  ]);
  const m = subdivide(roof, 1, 2);
  assert.equal(m.open, roof.open * 2);
  assert.deepEqual(m.verts.slice(0, roof.verts.length), roof.verts);
  assert.ok(m.verts.some((x, i) => i % 3 === 2 && x > 0.2 && x < 0.39));
  assert.throws(() => subdivide(roof, 4, 2));
});
test('Preserve points does not balloon a narrow ridge between bevels', () => {
  // End slopes tilt the corner normals outwards, even along the flat spine.
  // Its long edges and its two joins with broader triangles must stay straight.
  for (const scale of [0.25, 1, 4]) {
    const xyz = [];
    for (const [a, b, low, high] of [[-5, -4, 0, 0.6], [-4, 4, 0.6, 0.6], [4, 5, 0.6, 0]]) {
      xyz.push(a, -0.5, low, b, -0.5, high, b, 0.5, high, a, -0.5, low, b, 0.5, high, a, 0.5, low);
    }
    const ridge = coloured(xyz.map((v) => v * scale));
    for (const levels of [1, 2]) {
      const result = subdivide(ridge, levels, 10 * scale);
      assert.equal(result.open, ridge.open * 2 ** levels);
      assert.equal(result.bad, 0);
      // The middle pair of triangles owns a contiguous range of children.
      const stride = 3 * 4 ** levels;
      for (const vertex of result.faces.subarray(2 * stride, 4 * stride))
        assert.ok(Math.abs(result.verts[3 * vertex + 2] / scale - 0.6) < 1e-6);
    }
  }
});
test('Preserve points still rounds a regular curved surface', () => {
  const ball = new IcosahedronGeometry(10, 1).translate(0, 0, 10);
  const mesh = coloured(ball.attributes.position.array);
  // Measure the radial error of each triangle centre on a sphere.
  function error({ verts, faces }) {
    let sum = 0;
    for (let i = 0; i < faces.length; i += 3) {
      const centre = [0, 0, -10];
      for (let j = 0; j < 3; j++)
        for (let d = 0; d < 3; d++) centre[d] += verts[3 * faces[i + j] + d] / 3;
      sum += Math.abs(Math.hypot(...centre) - 10);
    }
    return sum / (faces.length / 3);
  }
  const light = subdivide(mesh, 1, 20);
  const fine = subdivide(mesh, 2, 20);
  assert.ok(error(light) < error(mesh) / 2);
  assert.ok(error(fine) < error(light) / 2);
});
test('crossing warning distinguishes a piercing triangle from a shared edge', () => {
  const tri = [0, 0, 0, 4, 0, 0, 0, 4, 0];
  assert.equal(crosses(coloured([...tri, 1, 1, -1, 1, 1, 1, 5, 5, 0])), true);
  assert.equal(crosses(coloured([...tri, 4, 0, 0, 0, 0, 0, 0, 0, 3])), false);
});

test('comparison keeps original landmarks aligned through repeated smoothing fits and wall repair', async (t) => {
  // A tilted sheet needs extra width and a different ground height after solidification.
  const part = {
    visible: true,
    xyz: new Float32Array([0, 0, 0, 20, 0, 0, 0, 12, 4]),
    colors: [blue],
    factor: 1,
    angle: 0,
    offset: [0, 0, 0],
  };
  let result;
  globalThis.self = {
    postMessage: (r) => {
      result = r;
    },
  };
  t.after(() => delete globalThis.self);
  await import('../ui/work.js');
  const data = {
    parts: [part],
    length: 20,
    preset: 'solid',
    wall: 1,
    levels: 1,
    smoothMethod: 'pn',
    withReference: true,
  };
  await self.onmessage({ data });
  assert.ifError(result.error);
  const original = result.compareSource;
  assert.equal(original.faces.length, 3);
  assert.ok(bounds(original.verts).min[2] > 0.3);
  assert.ok(
    Math.abs(
      bounds(result.verts).size[2] / 2 - (bounds(original.verts).min[2] + bounds(original.verts).max[2]) / 2,
    ) < 0.01,
  );
  await self.onmessage({ data: { compare: true } });
  assert.deepEqual(result.comparison, original);
  // A round shape expands between original corners. Preserve points must
  // still line up at the existing vertices after each normalisation.
  const { SphereGeometry } = await import('three');
  const xyz = new SphereGeometry(7, 13, 9).rotateZ(0.25).toNonIndexed().attributes.position.array;
  await self.onmessage({
    data: {
      ...data,
      preset: 'clean',
      levels: 2,
      parts: [{ ...part, xyz, colors: new Uint32Array(xyz.length / 9) }],
    },
  });
  assert.ifError(result.error);
  const reference = result.compareSource.verts;
  assert.ok(Math.abs(Math.max(...bounds(reference).size) - 20) > 0.001);
  assert.deepEqual(result.verts.slice(0, reference.length), reference);
});
