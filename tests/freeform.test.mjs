import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry } from 'three';
import { deformBase, replayFreeform, validFreeform } from '../ui/freeform.js';
import { addBase } from '../ui/base.js';
import { inspect, bounds } from '../ui/geometry.js';
import { crossings } from '../ui/intersections.js';
import { checkProject } from '../ui/projects.js';

const vertices = new BoxGeometry(4, 4, 10).translate(0, 0, 5).toNonIndexed().attributes.position.array;
const block = inspect(vertices, true, new Uint32Array(12).fill(0x887766));
const base = { shape: 'round', surface: 'plain', height: 3, margin: 5, embed: 0.2, color: 0x555555 };
const side = [1, 0, 0.5, 1, 0, 0, 3, 0.6, 1];
const bottom = [0, 0, 0, 0, 0, -1, 6, 0.6, 0];

test('freeform rejects malformed brush records and unsafe project data', () => {
  assert.ok(validFreeform([side, bottom]));
  for (const dabs of [
    null,
    [side.slice(0, 8)],
    Array(32769).fill(side),
    [[0, 0, 0, 0, 0, 0, 2, 1, 1]],
    [[0, 0, 0, 1, 0, 0, Infinity, 1, 0]],
    [[0, 0, 0, 1, 0, 0, 6, 1, 2]],
  ]) {
    assert.equal(validFreeform(dabs), false);
    assert.throws(() => checkProject({ freeform: dabs }), /freeform/);
  }
});

test('freeform moves the side of every base shape while keeping the entire locked underside fixed', async () => {
  for (const shape of ['round', 'oval', 'rectangle']) {
    const opts = { ...base, shape, offset: [1, -1] };
    const field = await addBase(block, opts, [], [], true);
    const v = field.verts.slice();
    deformBase(v, field, side);
    assert.deepEqual(v.subarray(3 * field.bottom), field.verts.subarray(3 * field.bottom));
    const size = bounds(v).size;
    assert.ok(size[0] > 2 * field.a + 0.25);
    const out = await addBase(block, { ...opts, freeform: [side] });
    assert.ok(Math.abs(out.baseSize[0] - size[0]) < 0.0001);
    assert.equal(out.shells, 1);
    assert.equal(out.open + out.bad, 0);
    assert.equal(crossings(out).pairs.length, 0);
    assert.equal(bounds(out.verts).min[2], 0);
  }
});

test('unlocked underside uses a local brush without reaching the top, and export is grounded', async () => {
  const field = await addBase(block, base, [], [], true);
  for (const sign of [-1, 1]) {
    const dab = bottom.slice();
    dab[7] *= sign;
    const v = field.verts.slice();
    deformBase(v, field, dab);
    assert.deepEqual(
      v.subarray(0, 3 * field.influence.length),
      field.verts.subarray(0, 3 * field.influence.length),
    );
    const bed = v.subarray(3 * field.bottom);
    const z = bounds(bed);
    assert.ok(z.size[2] > 0.5 && z.size[2] < 1);
    assert.equal(sign > 0 ? z.max[2] : z.min[2], 0);
    const out = await addBase(block, { ...base, freeform: [dab] });
    assert.equal(bounds(out.verts).min[2], 0);
    assert.ok(Math.abs(out.translation[2] - (base.height - base.embed - z.min[2])) < 0.0001);
    assert.equal(out.shells, 1);
    assert.equal(out.open + out.bad, 0);
    assert.equal(crossings(out).pairs.length, 0);
  }
});

test('wrapped colour, terrain and freeform strokes compose deterministically', async () => {
  const opts = {
    ...base,
    surface: 'rock',
    detail: 0x102030,
    wrap: true,
    hills: [[0, 0.6, 3, 1]],
    freeform: [side, bottom],
  };
  const a = await addBase(block, opts);
  const b = await addBase(block, JSON.parse(JSON.stringify(opts)));
  assert.deepEqual(a.verts, b.verts);
  assert.deepEqual(new Set(a.colors), new Set([opts.color, opts.detail, block.colors[0]]));
  assert.equal(a.shells, 1);
  assert.equal(a.open + a.bad, 0);
  assert.equal(crossings(a).pairs.length, 0);
});

test('freeform preserves the nameplate and the print union on a thin decorated base', async () => {
  const accent = 0xefd07a;
  const label = {
    width: 112,
    height: 54,
    spans: [
      [
        [4, -54],
        [108, -54],
        [108, 0],
        [4, 0],
      ],
    ],
  };
  const opts = {
    ...base,
    surface: 'rock',
    detail: 0x102030,
    wrap: true,
    label,
    accent,
    freeform: [side, [0, 0.72, 1.08, 0, 0, 1, 3, 0.4, 1]],
  };
  const part = await addBase(block, opts);
  assert.equal(part.shells, 1);
  assert.equal(part.open + part.bad, 0);
  assert.ok(part.colors.includes(accent));
  assert.equal(crossings(part).pairs.length, 0);
});

test('long, mixed-lock freeform replay matches sequential strokes across moving block boundaries', async () => {
  const field = await addBase(block, base, [], [], true);
  const dabs = Array.from({ length: 1000 }, (_, i) => [
    1 + 0.12 * Math.sin(i / 9),
    Math.cos(i / 25) * 0.45,
    i % 3 ? 0.7 : 0,
    1,
    0,
    0,
    2,
    i % 5 ? 0.25 : -0.5,
    i % 2,
  ]);
  assert.ok(validFreeform(dabs));
  const sequential = field.verts.slice();
  for (const dab of dabs) deformBase(sequential, field, dab);
  const indexed = field.verts.slice();
  replayFreeform(indexed, field, dabs);
  assert.notDeepEqual(indexed, field.verts);
  assert.deepEqual(indexed, sequential);
});

test('both brush layers survive a base union beyond the old cap', async () => {
  const hills = Array.from({ length: 600 }, (_, i) => [0.6, 0, 2, i % 2 ? -0.25 : 0.25]);
  const freeform = Array.from({ length: 600 }, (_, i) => [0.6, 0, 1, 0, 0, 1, 2, i % 2 ? -0.05 : 0.05, 1]);
  const opts = { ...base, hills, freeform };
  const before = await addBase(block, opts);
  hills.push([0.6, 0, 2, 1]);
  freeform.push([0.6, 0, 1, 0, 0, 1, 2, 0.2, 1]);
  const after = await addBase(block, JSON.parse(JSON.stringify(opts)));
  assert.equal(after.open, 0);
  assert.equal(after.bad, 0);
  assert.notDeepEqual(after.verts, before.verts);
});
