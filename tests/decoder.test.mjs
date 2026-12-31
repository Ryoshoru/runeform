import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferAttribute } from 'three';
import { deflateSync, gzipSync } from 'node:zlib';
import worker from 'lzma/src/lzma_worker.js';
import { decompress, legacybz2 } from '../src/compression.js';
import { poseMesh } from '../src/poseMesh.js';

test('JS5 raw, bzip2, gzip and LZMA groups ignore the trailing version', () => {
  const text = Buffer.from('Runeform test');
  const bz = Buffer.from(
    '31415926535909e1ba2100000093804000100003039e00200022003108069a68b3b1810368af17724538509009e1ba21',
    'hex',
  );
  assert.deepEqual(legacybz2(bz), text);
  const lz = Buffer.from(worker.LZMA.compress(text, 1));
  const groups = [text, bz, gzipSync(text), Buffer.concat([lz.subarray(0, 5), lz.subarray(13)])];
  for (const [type, bytes] of groups.entries()) {
    const header = Buffer.alloc(type ? 9 : 5);
    header[0] = type;
    header.writeUInt32BE(bytes.length, 1);
    if (type) header.writeUInt32BE(text.length, 5);
    const group = Buffer.concat([header, bytes, Buffer.of(0x11, 0x22)]);
    assert.deepEqual(decompress(group), text);
    assert.throws(() => decompress(group.subarray(0, -3)), /Truncated/);
  }
  const sqlite = Buffer.from('5a4c42010000000d', 'hex');
  assert.deepEqual(decompress(Buffer.concat([sqlite, deflateSync(text)])), text);
});

test('legacy seam weights use the first active vertex across parts, leaving modern rigs intact', () => {
  const part = (id, weight) => ({
    bonecount: id + 1,
    meshes: [
      {
        vertexstart: 1,
        vertexend: 3,
        attributes: {
          pos: new BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0, id, 1, 1]), 3),
          boneids: new BufferAttribute(new Uint8Array([0, id, id]), 1),
          boneweights: new BufferAttribute(new Uint8Array([0, weight, weight]), 1, true),
        },
      },
    ],
  });
  const parts = [part(3, 70), part(7, 85)];
  const second = parts[1].meshes[0].attributes;
  poseMesh(parts, true);
  assert.deepEqual([...second.boneids.array], [0, 7, 7]);
  const rig = poseMesh(parts, false);
  assert.equal(rig.bonecount, 8);
  assert.deepEqual([...second.boneids.array], [0, 3, 7]);
  assert.deepEqual([...second.boneweights.array], [0, 70, 85]);
});

test('overlapping part reads keep model order, repeated IDs and empty-part filtering', async () => {
  const { decodeParts } = await import('../src/models.js');
  const indices = new BufferAttribute(new Uint16Array([0, 1, 2]), 1);
  const pos = new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3);
  let live = 0,
    peak = 0;
  const source = {
    async mesh(id) {
      peak = Math.max(peak, ++live);
      await new Promise((resolve) => setTimeout(resolve, id === 1 ? 10 : 0));
      live--;
      return { meshes: id === 2 ? [] : [{ attributes: { pos }, indices }] };
    },
  };
  const parts = await decodeParts(source, [1, 2, 3, 4, 5, 6, 1], {}, []);
  assert.equal(peak, 4);
  assert.deepEqual(
    parts.map((p) => p.id),
    [1, 3, 4, 5, 6, 1],
  );
});
