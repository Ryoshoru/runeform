import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry } from 'three';
import { walls } from '../ui/analysis.js';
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
  const scan = async () => {
    const flags = new Uint8Array(mesh.faces.length / 3);
    const report = await walls(mesh, 0.45, undefined, undefined, flags);
    return { report, flags };
  };
  Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 8 }, configurable: true });
  globalThis.Worker = undefined;
  const expected = await scan();
  assert.ok(expected.report.thin > 0 && expected.flags.includes(1) && expected.flags.includes(0));

  globalThis.Worker = WallWorker;
  assert.deepStrictEqual(await scan(), expected);
  assert.equal(WallWorker.replies, 2);
  // One helper cannot receive its data. A partial response must not be used.
  t.mock.method(WallWorker.prototype, 'postMessage', function () {
    queueMicrotask(() => this.onmessageerror(new Error('message failed')));
  });
  assert.deepStrictEqual(await scan(), expected);
  assert.deepStrictEqual(await scan(), expected);
  assert.equal(WallWorker.prototype.postMessage.mock.callCount(), 2);
});
