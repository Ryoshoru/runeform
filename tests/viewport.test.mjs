import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import { deflateSync } from 'fflate';
import { search } from '../src/models.js';
import { skeleton } from '../src/kinematics.js';
import { inspect } from '../ui/geometry.js';
import { textureGeometry } from '../ui/textures.js';
import { bakeEmblems } from '../ui/emblems.js';

test('gallery pages extend the quick picks without duplicating them or truncating at 60', () => {
  const names = new Map(Array.from({ length: 100 }, (_, id) => [id, 'dragon_' + id]));
  const picks = search(null, 'npc', '');
  const first = search(names, 'npc', '', 0);
  assert.deepEqual(first.entries.slice(0, picks.length), picks);
  const ids = [];
  for (let n = 0; n < Math.ceil(first.total / 12); n++)
    ids.push(...search(names, 'npc', '', n).entries.map((x) => x.id));
  assert.equal(new Set(ids).size, first.total);
  assert.equal(search(names, 'npc', 'dragon').length, 60);
  assert.equal(search(names, 'npc', 'dragon', 5).entries.length, 12);
});

test('front leg IK reaches from the shoulder and never drives the three-way torso pivot', () => {
  const rig = skeleton({
    key: 'front',
    nodes: [
      { id: 215, xyz: [0, 0, 0] },
      { id: 216, parent: 215, xyz: [0, 0, 2] },
      { id: 99, parent: 216, xyz: [-1, 0, 2] },
      { id: 217, parent: 216, xyz: [0, 1, 2] },
      { id: 118, parent: 216, xyz: [1, 0, 2] },
      { id: 116, parent: 118, xyz: [1, 0, 1] },
      { id: 114, parent: 116, xyz: [1, 1, 1] },
    ],
  });
  assert.equal(rig.index.get(114).two, true);
  const elbow = rig.index.get(116);
  assert.equal(elbow.two, false);
  rig.reach(elbow, new Vector3(1, 1, 2));
  assert.ok(elbow.pos.distanceTo(new Vector3(1, 1, 2)) < 1e-6);
  for (const id of [216, 99, 217, 118]) assert.deepEqual(rig.index.get(id).pos, rig.index.get(id).start);
});

const face = [0, 0, 0, 1, 0, 0, 0, 1, 0];
const pixels = Buffer.from(deflateSync(new Uint8Array([255, 0, 0, 255, 0, 0, 0, 0]))).toString('base64');
const image = { width: 2, height: 1, pixels };
const corner = (u, v) => [1, 1, 1, 1, u, v];
const layer = {
  id: 1,
  first: 0,
  alpha: 'cutoff',
  wrap: ['clamp', 'clamp'],
  corners: new Float32Array([...corner(0, 0), ...corner(1, 0), ...corner(0, 1)]),
};

test('Clean keeps the original faces and maps UVs after a removed face, subdivision and part exclusion', () => {
  const xyz = new Float32Array([...face, ...face, ...face.map((v) => v + 3)]);
  const kept = [];
  const raw = inspect(xyz);
  const clean = inspect(xyz, true, undefined, kept);
  assert.equal(raw.faces.length, 9);
  assert.equal(clean.faces.length, 6);
  assert.deepEqual(kept, [0, 2]);
  const part = { visible: true, colors: [1, 2, 3], layers: [{ ...layer, first: 2 }], maps: { 1: image } };
  const display = new BufferGeometry();
  display.setAttribute('position', new Float32BufferAttribute(new Float32Array(36), 3));
  const result = textureGeometry(display, [part], false, 1, [4, 5, 6, 7], kept);
  assert.equal(result.materials.length, 1);
  assert.equal(result.materials[0].map.image.width, 2);
  assert.equal(result.geometry.attributes.uv.getX(1), 0.5);
  result.dispose();
});

test('cape tracing clips transparent pixels and preserves marker offsets and neighbouring colours', () => {
  const part = {
    visible: true,
    slot: 'Cape',
    markers: [0],
    colors: [1, 2, 3],
    layers: [{ ...layer, first: 1 }],
    maps: { 1: image },
  };
  const xyz = new Float32Array([...face, ...face.map((v) => v + 3)]);
  const colors = new Uint32Array([2, 3]);
  assert.equal(bakeEmblems([{ ...part, slot: 'Body' }], xyz, colors, true), null);
  const result = bakeEmblems([part], xyz, colors, true);
  assert.ok(result.colors.length > 2);
  assert.equal(result.colors[0], 3);
  assert.equal(result.colors.at(-1), 0xff0000);
  assert.ok(result.xyz.subarray(9).every((v, i) => i % 3 || v < 0.5));
  const badge = inspect(result.xyz.subarray(9), true);
  assert.equal(badge.open, 0);
  assert.equal(badge.bad, 0);
  assert.deepEqual(result.xyz.slice(0, 9), xyz.slice(-9));
});

test('Original repair flips texture corners with winding and colours appended patches after subdivision', () => {
  const part = { visible: true, colors: [1], layers: [{ ...layer, first: 0 }], maps: { 1: image } };
  const display = new BufferGeometry();
  display.setAttribute('position', new Float32BufferAttribute(new Float32Array(72), 3));
  display.setAttribute('color', new Float32BufferAttribute(new Float32Array(72).fill(0.75), 3));
  const result = textureGeometry(display, [part], false, 1, null, Int32Array.of(~0, -2147483648));
  assert.equal(result.geometry.attributes.uv.getX(0), 1);
  assert.equal(result.geometry.attributes.uv.getX(1), 0.5);
  assert.equal(result.geometry.attributes.color.getX(12), 0.75);
  assert.equal(result.materials.length, 2);
  result.dispose();
});
