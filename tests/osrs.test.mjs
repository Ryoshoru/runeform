import test from 'node:test';
import assert from 'node:assert/strict';
import { osrsMesh } from '../src/osrsMesh.js';
import { texturePart, textureSprite } from '../src/osrsTexture.js';
import { readFrame, readBase, oldSchoolMotion } from '../src/osrsMotion.js';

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

test('OSRS sprite references carry UVs and ignore transparent texels in printable colours', async () => {
  assert.equal(textureSprite(Buffer.from([1, 199, 0, 0, 1, 0, 0])), 455);
  assert.equal(textureSprite(Buffer.from([0, 0, 1, 1, 1, 199, 0, 0, 0, 0, 0, 0])), 455);
  assert.throws(() => textureSprite(Buffer.alloc(2)));
  const extra = {};
  const part = osrsMesh(fixture(253, true), 1, { retextureFrom: [0], retextureTo: [8] }, undefined, extra);
  const texture = {
    width: 2,
    height: 1,
    data: [0, 0, 0, 0, 126, 255, 1, 255],
    alpha: 'cutoff',
    average: [126, 255, 1],
    packed: {},
  };
  await texturePart(part, extra.textures, async (id) => {
    assert.equal(id, 8);
    return texture;
  });
  assert.equal(part.fallback, 0);
  assert.equal(part.colors[0], 0x7eff01);
  assert.equal(part.layers[0].alpha, 'cutoff');
  assert.deepEqual(
    part.layers[0].corners.filter((_, k) => k % 6 >= 4),
    [0, 0, 1, 0, 0, 1],
  );
});
test('OSRS frame masks, translation and looping use absolute cache-space poses', () => {
  const ops = readBase(Buffer.from([2, 0, 1, 1, 1, 0, 0]));
  const a = readFrame(Buffer.from([0, 5, 2, 0, 7, 64, 64, 64]), 5, ops);
  const b = readFrame(Buffer.from([0, 5, 2, 0, 7, 72, 66, 65]), 5, ops);
  assert.throws(() => readFrame(Buffer.from([0, 5, 2, 0, 7, 72]), 5, ops));
  const clip = oldSchoolMotion({
    base: 5,
    ops,
    frames: [a, b],
    ticks: [2, 3],
    scale: [2, 1],
    meshes: [{ id: 1, vertices: [1, 2, 3], labels: [0], indices: [0] }],
  });
  assert.equal(clip.duration, 0.1);
  assert.deepEqual([...clip.sample(40).parts[0].xyz], [18, 6, 1]);
  assert.deepEqual([...clip.sample(20).parts[0].xyz], [10, 5, 2]);
  assert.deepEqual([...clip.sample(100).parts[0].xyz], [2, 4, 3]);
  assert.deepEqual([...clip.sample(0).parts[0].xyz], [2, 4, 3]);
});
