import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry } from 'three';
import { unzipSync, strFromU8 } from 'fflate';
import { bounds, inspect } from '../ui/geometry.js';
import { planSplit, previewSplit, exportSplit } from '../ui/split.js';
import { crosses } from '../ui/intersections.js';

function box(x, size = 16) {
  return new BoxGeometry(size, size, size).translate(x, 0, 0).toNonIndexed().attributes.position.array;
}
test('only print presets exclude gaps, bridge is reversible and maps paint to the original faces', async () => {
  let reply;
  globalThis.self = { postMessage: (r) => (reply = r) };
  await import('../ui/work.js');
  const run = async (data) => {
    await self.onmessage({ data });
    assert.ok(!reply.error, reply.error);
    return reply;
  };
  const xyz = new Float32Array([...box(0), ...box(14, 4)]);
  const colors = new Uint32Array(24).fill(0xff0000).fill(0x0000ff, 12);
  for (const preset of ['raw', 'clean', 'solid', 'sla']) {
    const mesh = await run({
      preset,
      length: 24,
      wall: 0.5,
      parts: [{ xyz, colors, visible: true, offset: [0, 0, 0], factor: 1, angle: 0 }],
    });
    if (['raw', 'clean'].includes(preset)) {
      assert.equal(mesh.shells, 2);
      assert.deepEqual(mesh.excluded, []);
      continue;
    }
    assert.equal(mesh.shells, 1);
    assert.deepEqual(mesh.excluded, [1]);
    const both = await run({ excluded: [] });
    assert.equal(both.shells, 2);
    const joined = await run({ excluded: [], attached: [1] });
    assert.equal(joined.shells, 1);
    assert.equal(joined.open + joined.bad, 0);
    assert.equal(crosses(joined), false);
    assert.deepEqual(joined.size, both.size);
    const painted = mesh.sourceMesh.colors.map((c) => (c === 0x0000ff ? 0x123456 : c));
    const { bytes } = await run({ format: '3mf', mode: 'full', painted });
    const xml = strFromU8(unzipSync(bytes)['3D/3dmodel.model']);
    assert.match(xml, /#123456/);
    assert.match(xml, /#FF0000/);
    assert.equal((xml.match(/<triangle /g) ?? []).length, joined.faces.length / 3);
    const undo = await run({ excluded: [1] });
    assert.deepEqual(undo.faces, mesh.faces);
    assert.deepEqual(undo.verts, mesh.verts);
  }
  delete globalThis.self;
});
test('split has matched pin, clearance and sealed halves, preview gap never enters the ZIP', async () => {
  const mesh = inspect(box(0));
  const colors = new Uint32Array(12).fill(0xabcdef);
  for (const sla of [true, false]) {
    const [plan] = await planSplit(mesh, colors, { sla, wall: 0.5 });
    assert.equal(plan.clearance, sla ? 0.15 : 0.2);
    const { axis, at, diameter, sign } = plan;
    for (const part of plan.pair) {
      assert.equal(part.shells, 1);
      assert.equal(part.bad + part.open, 0);
      assert.equal(crosses(part), false);
    }
    const [peg, hole] = plan.pair;
    const tip = bounds(peg.verts)[sign > 0 ? 'max' : 'min'][axis];
    assert.ok(Math.abs((tip - at) * sign - diameter) < 1e-5);
    const ring = (m, d) =>
      Array.from(m.verts).flatMap((x, i) =>
        i % 3 === axis && Math.abs((x - at) * sign - d) < 1e-4
          ? [Math.hypot(m.verts[i - axis + ((axis + 1) % 3)], m.verts[i - axis + ((axis + 2) % 3)])]
          : [],
      );
    assert.ok(
      Math.abs(
        Math.max(...ring(hole, diameter + 0.4)) - Math.max(...ring(peg, diameter)) - plan.clearance,
      ) < 1e-4,
    );
    assert.ok(previewSplit(plan).size[axis] > 16);
    const files = unzipSync(exportSplit(plan, colors, '3mf'));
    assert.deepEqual(Object.keys(files), ['pin.3mf', 'socket.3mf']);
    for (const file of Object.values(files)) {
      const xml = strFromU8(unzipSync(file)['3D/3dmodel.model']);
      assert.match(xml, /#ABCDEF/);
      assert.ok(
        [...xml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].every((m) =>
          m.slice(1).every((v) => Math.abs(+v) <= 8.001),
        ),
      );
    }
  }
  await assert.rejects(planSplit(inspect(box(0, 2)), colors, { wall: 0.5 }), /No sturdy/);
});

test('custom pillars follow surface anchors through edits, export, exclusion and project restore', async (t) => {
  let reply;
  globalThis.self = { postMessage: (r) => (reply = r) };
  t.after(() => delete globalThis.self);
  await import('../ui/work.js?bridge-test');
  const { meshKey } = await import('../ui/strokes.js');
  const run = async (data) => {
    await self.onmessage({ data });
    assert.ok(!reply.error, reply.error);
    return reply;
  };
  const xyz = new Float32Array([...box(0), ...box(14, 4)]);
  const colors = new Uint32Array(24).fill(0xff0000).fill(0x0000ff, 12);
  for (const preset of ['solid', 'sla']) {
    const job = {
      preset, length: 24, wall: 0.5,
      parts: [{ xyz, colors, visible: true, offset: [0, 0, 0], factor: 1, angle: 0 }],
    };
    const source = (await run(job)).sourceMesh;
    const key = meshKey(source);
    const bridge = {
      id: 1, manual: true, diameter: 0.8, depth: 0.2,
      body: [4, -1, 8], detail: [8, 1, 9],
    };
    const selection = { excluded: [], attached: [1], bridges: [bridge] };
    const placed = await run(selection);
    assert.deepEqual(placed.bridges, [bridge]);
    assert.equal(placed.shells, 1);
    assert.equal(placed.open + placed.bad, 0);
    assert.ok(placed.sourceFaces.every((i) => i < 24));
    const { bytes } = await run({ format: 'stl', mode: 'full' });
    // Neither a malformed project nor a click on the wrong body can
    // replace the last successful join.
    for (const bad of [{ diameter: 0 }, { depth: -1 }, { body: [7, 0, 8] }, { detail: [4, 1, 9] }]) {
      await self.onmessage({ data: { ...selection, bridges: [{ ...bridge, ...bad }] } });
      assert.match(reply.error, /bridge/i);
    }
    assert.deepEqual((await run({ format: 'stl', mode: 'full' })).bytes, bytes);
    const edited = await run({ ...selection, bridges: [{ ...bridge, diameter: 1.5 }] });
    assert.notDeepEqual(edited.verts, placed.verts);
    const restored = await run({ ...job, restore: { key, ...selection } });
    assert.deepEqual(restored.verts, placed.verts);
    assert.deepEqual(restored.faces, placed.faces);
    assert.deepEqual(restored.bridges, [bridge]);
    const removed = await run({ excluded: [1] });
    assert.deepEqual(removed.attached, []);
    assert.deepEqual((await run({ excluded: [] })).attached, []);
    const changed = await run({ ...job, length: 26, restore: { key, ...selection } });
    assert.deepEqual(changed.attached, []);
  }
});
