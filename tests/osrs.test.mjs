import test from 'node:test';
import assert from 'node:assert/strict';
import { osrsMesh } from '../src/osrsMesh.js';

// One triangle with three delta-encoded vertices, in each static layout.
function fixture(tag, textured = false) {
  const extended = tag === 253 || tag === 255;
  const weighted = tag === 253 || tag === 254;
  return Buffer.from([
    0,
    1,
    3,
    1,
    64,
    65,
    65,
    ...(textured ? [0, 1] : []),
    0x12,
    0x34,
    65,
    63,
    63,
    0,
    3,
    0,
    1,
    0,
    0,
    0,
    0,
    0,
    ...(extended ? [Number(textured)] : []),
    0,
    ...(weighted ? [0] : []),
    0,
    2,
    0,
    1,
    0,
    0,
    0,
    3,
    ...(extended ? [0, 0] : []),
    ...(weighted ? [0, 0] : []),
    ...(tag ? [255, tag] : []),
  ]);
}
test('OSRS static layouts agree on winding, scaling and recolour', () => {
  const first = osrsMesh(fixture(), 1);
  for (const tag of [undefined, 253, 254, 255]) {
    const bytes = fixture(tag);
    assert.deepEqual(osrsMesh(bytes, 1), first);
    const recoloured = osrsMesh(bytes, 1, { recolorFrom: [0x1234], recolorTo: [0] }, [256, 384, 128]);
    assert.deepEqual(
      recoloured.xyz.map((x) => x || 0),
      [0, 0, 0, 2, 0, 0, 0, 0, 3],
    );
    assert.deepEqual(recoloured.colors, [0]);
    assert.notDeepEqual(first.colors, recoloured.colors);
  }
});
test('OSRS reports texture substitutions and rejects incomplete streams and invalid indices', () => {
  const mesh = osrsMesh(fixture(253, true), 1);
  assert.equal(mesh.fallback, 1);
  assert.deepEqual(mesh.colors, [0x92979c]);
  const bytes = fixture(254);
  assert.throws(() => osrsMesh(bytes.subarray(1), 5), /OSRS model #5/);
  bytes[6] = 100;
  assert.throws(() => osrsMesh(bytes, 6), /OSRS model #6/);
});
