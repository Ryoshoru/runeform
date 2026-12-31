import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry } from 'three';
import { triangles, walls } from '../ui/analysis.js';
import { spatial } from '../ui/intersections.js';
import { wallTree } from '../ui/wallRay.js';
import { helperCount } from '../ui/wallPool.js';
import { WallWorker } from './wallWorkers.mjs';

test('wall helpers leave headroom and bound the number of copies', () => {
  assert.equal(helperCount(12000, 16), 0);
  assert.equal(helperCount(40000, undefined), 0);
  assert.equal(helperCount(40000, 2), 0);
  assert.equal(helperCount(40000, 3), 1);
  assert.equal(helperCount(36000, 8), 1);
  assert.equal(helperCount(40000, 8), 2);
  assert.equal(helperCount(80000, 16), 3);
  assert.equal(helperCount(180000, 16), 1);
  assert.equal(helperCount(300000, 16), 0);
});

test('wall workers preserve every probe and protection flag, including after a worker failure', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const previous = globalThis.Worker;
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
    if (previous) globalThis.Worker = previous;
    else delete globalThis.Worker;
  });
  const box = new BoxGeometry(20, 14, 0.32, 80, 80, 25);
  const mesh = { verts: box.attributes.position.array, faces: box.index.array };
  const scan = async (session) => {
    const flags = new Uint8Array(mesh.faces.length / 3);
    const report = await walls(mesh, 0.45, undefined, undefined, flags, session);
    return { report, flags };
  };
  Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 8 }, configurable: true });
  globalThis.Worker = undefined;
  const expected = await scan();
  assert.ok(expected.report.thin > 0 && expected.flags.includes(1) && expected.flags.includes(0));

  // Keep the topology, change positions, and exercise an uneven last lane.
  const positions = mesh.verts;
  const shifted = positions.map((v, i) => (i % 3 === 2 ? v * 1.6 : v));
  mesh.verts = shifted;
  const updated = await scan();
  assert.notDeepEqual(updated.report.values, expected.report.values);
  mesh.verts = positions;
  const messages = [];
  globalThis.Worker = class extends WallWorker {
    postMessage(data) {
      messages.push({ helper: this, job: data.job });
      super.postMessage(data);
    }
  };
  const pair = Symbol();
  assert.deepStrictEqual(await scan(pair), expected);
  mesh.verts = shifted;
  assert.deepStrictEqual(await scan(pair), updated);
  mesh.verts = positions;
  assert.deepStrictEqual(await scan(), expected);
  assert.equal(WallWorker.replies, 6);
  assert.equal(new Set(messages.map((m) => m.helper)).size, 2);
  assert.deepEqual(
    messages.map((m) => !!m.job.faces),
    [true, true, false, false, true, true],
  );
  assert.ok(messages.every((m) => !m.job.normals));
  assert.ok(mesh.faces.byteLength && mesh.verts.byteLength);
  // One helper cannot receive its data. A partial response must not be used.
  t.mock.method(WallWorker.prototype, 'postMessage', function () {
    queueMicrotask(() => this.onmessageerror(new Error('message failed')));
  });
  assert.deepStrictEqual(await scan(), expected);
  assert.deepStrictEqual(await scan(), expected);
  assert.equal(WallWorker.prototype.postMessage.mock.callCount(), 2);
});

test('a print worker from an open pre-update tab still receives full-sized arrays', async (t) => {
  const box = new BoxGeometry(12, 8, 0.3);
  const mesh = { verts: box.attributes.position.array, faces: box.index.array };
  const expected = await walls(mesh, 0.4);
  const normals = new Float64Array(mesh.faces.length);
  triangles(mesh).normals.forEach((v, i) => v.toArray(normals, i * 3));
  const tree = wallTree(spatial(mesh), expected.values.length);
  const helper = new WallWorker(new URL('../ui/wallWorker.js', import.meta.url));
  t.after(() => helper.terminate());
  const report = await new Promise((resolve, reject) => {
    helper.onmessage = ({ data }) => resolve(data);
    helper.onerror = reject;
    helper.postMessage({ job: { ...mesh, normals, target: 0.4, epsilon: 12e-6, lanes: 2 }, tree, lane: 1 });
  });
  assert.equal(report.values.length, expected.values.length);
  for (let i = 1; i < expected.values.length; i += 2) {
    assert.equal(report.values[i], expected.values[i]);
    assert.equal(report.opposite[i], expected.opposite[i]);
  }
});
