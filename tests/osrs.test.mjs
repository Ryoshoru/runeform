import test from 'node:test';
import assert from 'node:assert/strict';
import { motion } from '../src/motion.js';
import { readSkeleton, sampleCurve } from '../src/osrsSkeleton.js';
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

test('OSRS skeletal curves clamp, hold and interpolate across subframes', () => {
  const keys = [-1, 2, 1, 1, 1, 1, 3, 6, 1, 1, 1, 1];
  assert.equal(sampleCurve(keys, -8), 2);
  assert.equal(sampleCurve(keys, 1.5), 4.5);
  assert.equal(sampleCurve(keys, 9), 6);
  keys[4] = keys[5] = 0;
  assert.equal(sampleCurve(keys, 1), 2);
  keys[4] = keys[5] = 3.4e38;
  assert.equal(sampleCurve(keys, 1), 4);
});

test('OSRS skeletal packets preserve multi-weight vertices, parent order and absolute seeking', () => {
  const base = Buffer.alloc(4 + 2 * 78);
  base.writeUInt16BE(2, 1);
  base[3] = 1;
  for (const i of [0, 1]) {
    const at = 4 + 78 * i;
    base.writeInt16BE(i ? -1 : 1, at);
    for (const k of [0, 5, 10, 15]) base.writeFloatBE(1, at + 2 + 4 * k);
  }
  const clip = Buffer.alloc(10 + 9 + 44);
  clip.set([1, 0, 9, 0, 0, 0, 10, 0, 0, 1, 1, 64, 4, 0, 2, 1, 0, 0, 0]);
  for (const i of [0, 1]) {
    const at = 19 + i * 22;
    clip.writeInt16BE(i * 10, at);
    clip.writeFloatBE(i * 10, at + 2);
    for (let k = 1; k < 5; k++) clip.writeFloatBE(1, at + 2 + 4 * k);
  }
  const packet = {
    type: 'osrs-skin',
    base: 9,
    scale: [2, 3],
    skeleton: readSkeleton(base, clip, {}),
    meshes: [{ id: 1, xyz: [1, 2, -3], indices: [0], weights: [2, 0, 0.25, 1, 0.75] }],
  };
  const player = motion(packet);
  assert.equal(player.duration, 0.2);
  for (const t of [50, 100, 0, 30]) {
    const shot = player.sample(t, {}, true);
    assert.deepEqual([...shot.parts[0].xyz], [2 + t * 0.05, 6, 6]);
    assert.equal(shot.joints[0].parent, 1);
  }
  assert.throws(() => readSkeleton(base, clip.subarray(0, -1), {}));
  packet.skeleton.bones[1].parent = 0;
  assert.throws(() => motion(packet), /skeletal/);
});

test('OSRS unsupported UVs retain the sprite colour and missing faces stay counted', async () => {
  const part = { maps: {}, layers: [], colors: [0x92979c, 0x92979c, 0x92979c], fallback: 3 };
  await texturePart(
    part,
    [
      { face: 0, id: 1, uv: null, opacity: 1 },
      { face: 1, id: 2, uv: null, opacity: 1 },
      { face: 2, id: 1, uv: [-1, 0, 11, 0, 0, 14], opacity: 1 },
    ],
    async (id) => {
      if (id === 2) throw Error('Missing sprite');
      return {
        average: [128, 0, 128],
        packed: {},
        scrolling: true,
        width: 2,
        height: 1,
        data: [255, 0, 0, 255, 0, 0, 255, 255],
      };
    },
  );
  assert.equal(part.fallback, 2);
  assert.equal(part.averaged, 1);
  assert.equal(part.colors[0], 0x800080);
  assert.equal(part.colors[1], 0x92979c);
  assert.ok((part.colors[2] & 255) > 64 && part.colors[2] >>> 16 > 64);
  assert.equal(part.layers[0].first, 2);
  assert.equal(part.layers[0].scrolling, true);
});
