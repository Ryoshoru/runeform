import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, BufferGeometry, BufferAttribute } from 'three';
import { unzipSync, strFromU8, deflateSync } from 'fflate';
import { inspect, bounds } from '../ui/geometry.js';
import { textureGeometry } from '../ui/textures.js';
import { texturedOBJ } from '../ui/obj.js';
import { refinePrint, textureSources } from '../ui/printDetail.js';
import { crosses } from '../ui/intersections.js';

const xyz = new BoxGeometry(12, 12, 12).toNonIndexed().attributes.position.array;
const colors = new Uint32Array(12).fill(0x484848);
const corner = (u, v) => [1, 1, 1, 1, u, v];
const layer = {
  first: 0,
  id: 1,
  alpha: 'opaque',
  wrap: ['clamp', 'repeat'],
  corners: new Float32Array([...corner(0, 0), ...corner(1, 0), ...corner(0, 1)]),
};
const pixels = Buffer.from(
  deflateSync(new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255])),
).toString('base64');
const part = {
  xyz,
  colors,
  visible: true,
  angle: 0,
  factor: 1,
  offset: [0, 0, 0],
  layers: [layer],
  maps: { 1: { width: 3, height: 1, pixels } },
};
const mesh = inspect(xyz, false, colors);
const ids = colors.map((_, i) => i);

test('local texture detail preserves welded edges, flat neighbours and dimensions', () => {
  const sources = textureSources([part], true, ids, null, 0);
  assert.equal(sources.size, 1);
  const a = refinePrint(mesh, mesh, sources, ids, 0.6);
  const b = refinePrint(mesh, mesh, sources, ids, 0.2);
  assert.ok(b.colors.length > a.colors.length && a.colors.length > 12);
  for (const m of [a, b]) {
    assert.equal(m.open + m.bad, 0);
    assert.equal(m.shells, 1);
    assert.equal(crosses(m), false);
    assert.deepEqual(bounds(m.verts), bounds(mesh.verts));
    assert.deepEqual(new Set(m.colors), new Set([0xff0000, 0x0000ff, 0x484848]));
  }
  assert.equal(textureSources([{ ...part, override: 0x123456 }], true, ids, null, 1).size, 0);
});

test('projected print textures survive marker filtering, repair, smoothing, filament reduction and 3MF', async (t) => {
  let result;
  globalThis.self = { postMessage: (r) => (result = r) };
  t.after(() => delete globalThis.self);
  await import('../ui/work.js');
  const run = async (data) => {
    await self.onmessage({ data });
    assert.equal(result.error, undefined);
    return result;
  };
  const marked = {
    ...part,
    markers: [0],
    xyz: new Float32Array([...xyz.slice(0, 9), ...xyz]),
    colors: new Uint32Array([0, ...colors]),
    layers: [{ ...layer, first: 1 }],
  };
  const data = {
    parts: [marked],
    length: 12,
    hideMarkers: true,
    preset: 'solid',
    levels: 1,
    smoothMethod: 'pn',
    wall: 0.4,
    limit: 3,
    detail: 0.4,
  };
  const bare = { ...data, detail: 0, trackDetail: true };
  const plain = await run({ ...bare, parts: [{ ...marked, layers: undefined, maps: undefined }] });
  const reused = await run({ ...data, reuseDetail: true });
  assert.deepEqual(await run({ ...bare, reuseDetail: true }), plain);
  const full = await run(data);
  assert.deepEqual(reused, full);
  const resized = { ...data, length: 16 };
  const changed = await run({ ...resized, reuseDetail: true });
  assert.deepEqual(changed, await run(resized));
  const base = { shape: 'oval', height: 3, margin: 4, embed: 0.2, color: 0x556677, connect: true };
  const display = { ...data, withReference: true, base };
  await run({ ...bare, withReference: true, base });
  const detailed = await run({ ...display, reuseDetail: true });
  assert.deepEqual(await run({ ...display, parts: undefined, reuseBase: true }), detailed);
  assert.deepEqual(await run(display), detailed);
  await run(data);
  assert.equal(full.open + full.bad, 0);
  assert.equal(full.palette.length, 3);
  assert.ok(full.colors.length > 48);
  const { bytes } = await run({ format: '3mf', mode: 'filament', palette: full.palette });
  const xml = strFromU8(unzipSync(bytes)['3D/3dmodel.model']);
  assert.match(xml, /#FF0000/);
  assert.match(xml, /#0000FF/);
  assert.equal(xml.match(/<triangle /g).length, full.colors.length);
});

test('OBJ keeps shared position indices and independent UV corners with relative MTL and PNG paths', async () => {
  const topology = new BufferGeometry();
  topology.setAttribute('position', new BufferAttribute(mesh.verts, 3));
  topology.setIndex(new BufferAttribute(mesh.faces, 1));
  const display = topology.toNonIndexed();
  display.setAttribute('color', new BufferAttribute(new Float32Array(xyz.length).fill(0.25), 3));
  const surface = textureGeometry(display, [part], true, 0);
  const zip = unzipSync(await texturedOBJ({ ...surface, topology }, async (map) => map.image.data));
  const obj = strFromU8(zip['model.obj']),
    mtl = strFromU8(zip['model.mtl']);
  assert.equal(obj.match(/^v /gm).length, 8);
  assert.equal(obj.match(/^vt /gm).length, 36);
  assert.equal(obj.match(/^f /gm).length, 12);
  assert.match(obj, /vt 0 1\nvt 1 1\nvt 0 0/);
  assert.match(mtl, /map_Kd map-1.png/);
  assert.equal(zip['map-1.png'].length, 12);
  const plain = unzipSync(await texturedOBJ({ topology, geometry: display, materials: [{}] }));
  assert.doesNotMatch(strFromU8(plain['model.obj']), /^vt /m);
  assert.match(strFromU8(plain['model.mtl']), /Kd 0.25 0.25 0.25/);
  surface.dispose();
});

test('a transparent spot inside a wing is shaded on a solid and left to the cutter for physical holes', () => {
  const pixels = new Uint8Array(64 * 64 * 4).fill(255);
  for (let y = 10; y < 17; y++) for (let x = 10; x < 17; x++) pixels[4 * (64 * y + x) + 3] = 0;
  const wing = {
    ...part,
    layers: [{ ...layer, alpha: 'blend' }],
    maps: { 1: { width: 64, height: 64, pixels: Buffer.from(deflateSync(pixels)).toString('base64') } },
  };
  const sources = textureSources([wing], true, ids, null, 0);
  const tagged = { ...mesh, owners: Int32Array.from(ids, (i) => (i === 0 ? 1 : 0)) };
  const shaded = refinePrint(tagged, mesh, sources, ids, 0.4);
  const cut = refinePrint(tagged, mesh, sources, ids, 0.4, true);
  assert.equal(shaded.owners.length, shaded.colors.length);
  assert.ok(shaded.colors.some((c, i) => shaded.owners[i] === 1 && c < 0x484848));
  assert.ok(cut.colors.every((c) => c === 0x484848 || c === 0xffffff));
  assert.equal(shaded.open + shaded.bad, 0);
});

test('only an unambiguous reversed backing in the same part inherits ordered UVs', () => {
  const skin = [0, 0, 0, 10, 0, 0, 0, 10, 0];
  const back = [10, 0, 0, 0, 0, 0.03, 0, 10, 0.03];
  const piece = {
    ...part,
    xyz: new Float32Array([...skin, ...back, ...skin, 10, 0, 0, 0, 0, 1, 0, 10, 1]),
    colors: new Uint32Array(4),
  };
  const other = { ...part, xyz: new Float32Array(back), colors: new Uint32Array(1), layers: [] };
  const get = (layers, level = 0) =>
    textureSources([{ ...piece, layers }, other], true, [0, 1, 2, 3, 4], null, level);
  const mapped = get([layer]);
  assert.deepEqual([...mapped.keys()], [0, 1]);
  const { a, b, c } = mapped.get(1);
  assert.deepEqual([a[4], a[5], b[4], b[5], c[4], c[5]], [1, 0, 0, 0, 0, 1]);
  assert.equal(get([layer], 1).size, 8);
  assert.equal(get([layer, { ...layer, first: 2 }]).has(1), false);
  assert.equal(get([{ ...layer, alpha: 'cutoff' }]).has(1), false);
});
