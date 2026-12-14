import test from 'node:test';
import assert from 'node:assert/strict';
import { motion } from '../src/motion.js';
import { readSkeleton, sampleCurve } from '../src/osrsSkeleton.js';
import { osrsMesh } from '../src/osrsMesh.js';
import { texturePart, textureSprite } from '../src/osrsTexture.js';
import { outfitParts, kitModels } from '../src/osrsOutfit.js';
import { faceVisibility, readFrame, readBase, oldSchoolMotion } from '../src/osrsMotion.js';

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
  const legacy = {
    base: 5,
    ops,
    frames: [a, b],
    ticks: [2, 3],
    scale: [2, 1],
    meshes: [{ id: 1, vertices: [1, 2, 3], labels: [0], indices: [0] }],
  };
  const clip = oldSchoolMotion(legacy);
  const original = oldSchoolMotion(legacy, [{ id: 1, xyz: [2, 4, 3] }]);
  assert.deepEqual([...original.sample(40).parts[0].xyz], [2, 4, 3]);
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
  const original = motion(packet, [{ id: 1, xyz: [2, 6, 6] }]);
  assert.deepEqual([...original.sample(80, {}, true).parts[0].xyz], [2, 6, 6]);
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

test('Old School projects non-triangle references on the face and rejects out-of-range references', () => {
  const data = fixture(255, true),
    footer = data.subarray(-23);
  footer[4] = 1;
  footer.writeUInt16BE(1, 19);
  for (const [type, ref] of [
    [1, 1],
    [2, 1],
    [2, 2],
  ]) {
    const bytes = Buffer.concat([
      Buffer.of(type),
      data.subarray(0, 9),
      Buffer.of(ref),
      data.subarray(9, -23),
      Buffer.alloc(19),
      footer,
    ]);
    const extra = {};
    osrsMesh(bytes, 1, {}, undefined, extra);
    assert.deepEqual(extra.textures[0].uv, ref === 1 ? [0, 0, 1, 0, 0, 1] : null);
  }
});
test('body kits handle both ID widths and clothing reserves secondary slots', () => {
  assert.deepEqual(kitModels(Buffer.from([1, 4, 2, 2, 0, 2, 1, 1])), [2, 257]);
  assert.deepEqual(kitModels(Buffer.from([5, 1, 0, 1, 0, 2])), [65538]);
  assert.throws(() => kitModels(Buffer.of(5, 1, 0)));
  const kits = new Map([56, 61, 70, 45, 67, 79].map((n) => [n, Buffer.of(2, 1, 0, n)]));
  const top = {
    name: 'Plate',
    wearpos1: 4,
    wearpos2: 6,
    maleModel: 300,
    femaleModel: 400,
    femaleModel1: 401,
    femaleOffset: 3,
  };
  const parts = outfitParts('female', [top], kits);
  assert.deepEqual(
    parts.map((p) => p.id),
    [400, 401, 70, 45, 67, 79],
  );
  assert.equal(parts[0].offset, 3);
  assert.throws(() => outfitParts('female', [top, { ...top, wearpos1: 6 }], kits), /arms slot/);
  assert.throws(() => outfitParts('female', [{ wearpos1: 7, maleModel: 42 }], kits), /wearable/);
});
test('weighted curve solves time before value and repeated ticks take the last key', () => {
  // Control points (0,0), (0,1), (0,1), (8,1) reach t=1 at u=0.5.
  assert.ok(Math.abs(sampleCurve([0, 0, 0, 0, 0, 3, 8, 1, 24, 0, 0, 0], 1, true) - 0.875) < 1e-6);
  assert.equal(sampleCurve([0, 2, 0, 0, 0, 0, 0, 4, 0, 0, 1, 1, 1, 5, 1, 1, 0, 0], 0), 4);
  const fades = new Float32Array(256);
  fades[3] = -1;
  fades[4] = 128;
  assert.deepEqual(faceVisibility({ faceGroups: [3, 4, 4, 2], alpha: [255, 126, 127, 255] }, fades), [2, 3]);
});

test('face-group visibility changes with the pose and a backward seek resets alpha', () => {
  const clip = oldSchoolMotion({
    base: 10,
    ops: [{ type: 5, data: [7] }],
    frames: [[[0, 0, 0]], [[32, 0, 0]]],
    ticks: [2, 2],
    scale: [1, 1],
    meshes: [
      { id: 2, vertices: [0, 0, 0], labels: [0], indices: [0], faceGroups: [7, 7, 9], alpha: [0, 150, 0] },
    ],
  });
  assert.deepEqual(clip.sample(50).parts[0].markers, [0, 1]);
  assert.deepEqual(clip.sample(25).parts[0].markers, [1]);
  assert.deepEqual(clip.sample(0).parts[0].markers, []);
});
