// Run manually with node tests/sculpt-bench.mjs. No imports from the game cache.
import assert from 'node:assert/strict';
import { terrain } from '../ui/terrain.js';
import { sculptField } from '../ui/sculpt.js';
import { deformBase, replayFreeform } from '../ui/freeform.js';

const frame = { shape: 'rectangle', x: 0, y: 0, a: 40, b: 40, height: 4, surface: 'plain' };
const surface = terrain(null, null, frame);
frame.bottom = surface.bottom;
function measure(fn) {
  const values = [];
  let result;
  for (let i = 0; i < 4; i++) {
    const start = process.cpuUsage();
    result = fn();
    const { user, system } = process.cpuUsage(start);
    if (i) values.push((user + system) / 1000);
  }
  return { ms: Math.round(values.sort((a, b) => a - b)[1] * 10) / 10, result };
}

// Reference linear sampling, including saturation, for points away from the rim.
function linear(hills) {
  const stamps = hills.map(([x, y, r, h]) => [x * frame.a, y * frame.b, r * r, h]);
  return (x, y) => {
    let z = 0;
    for (const [cx, cy, r2, h] of stamps) {
      const f = 1 - ((x - cx) ** 2 + (y - cy) ** 2) / r2;
      if (f > 0) z = Math.max(0, Math.min(6, z + h * f * f));
    }
    return z;
  };
}
function sample(field) {
  const z = new Float32Array(surface.influence.length);
  for (let i = 0; i < z.length; i++) z[i] = field(surface.verts[i * 3], surface.verts[i * 3 + 1], 2);
  return z;
}
console.log('CPU ms, vertices', surface.verts.length / 3, 'top', surface.influence.length);
for (const n of [256, 2048, 8192, 32768]) {
  const hills = Array.from({ length: n }, (_, i) => [
    ((i * 31) % 997) / 520 - 0.95,
    ((i * 11) % 991) / 520 - 0.95,
    4,
    i % 3 ? -0.25 : 1,
  ]);
  const dabs = hills.map(([x, y, r, h]) => [x, y, 1, 0, 0, 1, r, h, 1]);
  const terrainTime = measure(() => sample(sculptField(hills, frame.a, frame.b)));
  const free = measure(() => {
    const v = surface.verts.slice();
    replayFreeform(v, frame, dabs);
    return v;
  });
  const row = { n, terrain: terrainTime.ms, freeform: free.ms };
  if (n <= 2048) {
    const old = measure(() => sample(linear(hills)));
    const full = measure(() => {
      const v = surface.verts.slice();
      for (const dab of dabs) deformBase(v, frame, dab);
      return v;
    });
    assert.deepEqual(old.result, terrainTime.result);
    assert.deepEqual(full.result, free.result);
    row.linear = old.ms;
    row.full = full.ms;
  }
  console.log(row);
}
