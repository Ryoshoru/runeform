// Run from the candidate checkout. Both trees need the locked dependencies.
// Capture local inputs once with profile-tools.py --capture (see performance-review.md).
import assert from 'node:assert/strict';
import { WallWorker } from './wallWorkers.mjs';
import { unzipSync } from 'fflate';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [baseline, fixtures, rounds = '3'] = process.argv.slice(2);
if (!baseline || !fixtures || !Number.isInteger(+rounds) || +rounds < 1)
  throw Error(
    'Usage: node tests/compare-geometry.mjs <baseline checkout> <captures> [rounds] [--smoothing | --walls] [--cpu] [--exports]',
  );
const types = new Map(
  [Float32Array, Float64Array, Uint32Array, Int32Array, Uint8Array].map((t) => [t.name, t]),
);
const read = (name) =>
  JSON.parse(readFileSync(resolve(fixtures, name + '.json'), 'utf8'), (_, v) =>
    v?.__type ? new (types.get(v.__type))(v.data) : v,
  );
const raw = read('raw'),
  dragon = read('dragon');
const sla = { ...dragon, detail: 0, restore: null, trackDetail: true };
const fdm = { ...sla, preset: 'solid', nozzle: 0.4, target: 0.45, fix: true, reinforce: true };
const strong = { ...sla, wall: 0.7, target: 0.7, fix: true, reinforce: true };
const options = { type: 'keyed', diameter: 4, depth: 3, clearance: 0.18, extra: 0.27 };
const cpu = process.argv.includes('--cpu');
const smoothing = process.argv.includes('--smoothing');
const wallBench = process.argv.includes('--walls');
globalThis.Worker = WallWorker;
const probes =
  wallBench &&
  (await Promise.all(
    [baseline, '.'].map(async (root) => (await import(pathToFileURL(resolve(root, 'ui/analysis.js')))).walls),
  ));
const cases = smoothing
  ? [
      ['original-4x', { ...raw, levels: 1 }],
      ['sla-4x', { ...sla, levels: 1 }],
      ['fix-4x', { ...strong, levels: 1, reinforce: false }],
      ['reinforced-4x', { ...strong, levels: 1 }],
      ['return-1x', strong],
      ['return-4x', { ...strong, levels: 1 }],
    ]
  : [
      ['raw', raw],
      ['sla', sla],
      ['split', { action: 'start', plan: 0, options }],
      ['retry', { action: 'edit', plan: 0, options: { ...options, clearance: 0.2 } }],
      ['alternative', { plan: 1 }],
      ['reinforced', strong],
      ['fdm', fdm],
      ['detail', { ...fdm, detail: 0.4, reuseDetail: true }],
      ['no-detail', { ...fdm, reuseDetail: true }],
      ['cut', { ...fdm, cutouts: true, detail: 0.4 }],
      ['smooth', { ...strong, levels: 1 }],
    ];
if (existsSync(resolve(fixtures, 'player.json'))) {
  const player = read('player');
  const avatar = { ...strong, parts: player.parts, length: 40, hideMarkers: player.hideMarkers };
  cases.push(['player', avatar], ['player4', { ...avatar, levels: 1 }]);
}
if (wallBench) {
  const avatar = cases.find(([name]) => name === 'player4');
  cases.splice(0, cases.length, ['dragon4', { ...strong, levels: 1 }], ...(avatar ? [avatar] : []));
}
let reply;
globalThis.self = { postMessage: (value) => (reply = value) };
async function worker(root) {
  await import(pathToFileURL(resolve(root, 'ui/work.js')));
  return self.onmessage;
}
const handlers = [await worker(baseline), await worker('.')];
assert.notEqual(...handlers, 'Select a separate baseline checkout');
// Compare archive contents, ignoring only the ZIP container timestamps.
async function exported(handle, format, split) {
  reply = undefined;
  await handle({ data: { format, mode: 'full', planExport: split ? 0 : null } });
  assert.ok(reply?.bytes, reply?.error ?? 'Missing export');
  const bytes = new Uint8Array(reply.bytes);
  if (!split) return format === 'stl' ? bytes : unzipSync(bytes);
  const parts = unzipSync(bytes);
  if (format === '3mf') for (const name in parts) parts[name] = unzipSync(parts[name]);
  return parts;
}
const samples = new Map();
for (let i = 0; i < +rounds; i++) {
  for (const [label, request] of cases) {
    const row = samples.get(label) ?? [[], []];
    const results = [];
    const reports = [];
    const scans = samples.get(label + '-scan') ?? [[], []];
    // Alternate first mover. Neither cloning nor exact comparisons are timed.
    for (const side of i % 2 ? [1, 0] : [0, 1]) {
      const data = structuredClone(request);
      if (wallBench) data.reuseDetail = false;
      if (smoothing && side && label.startsWith('return-')) {
        data.visibility = data.parts.map((p) => p.visible);
        delete data.parts;
      }
      if (!side && !smoothing && !wallBench) {
        delete data.reuseDetail;
        delete data.trackDetail;
      }
      reply = undefined;
      const start = cpu ? process.cpuUsage() : performance.now();
      await handlers[side]({ data });
      if (cpu) {
        const { user, system } = process.cpuUsage(start);
        row[side].push((user + system) / 1000);
      } else row[side].push(performance.now() - start);
      assert.ok(reply && !reply.error, reply?.error ?? label);
      results[side] = reply;
      if (wallBench) {
        const flags = new Uint8Array(reply.faces.length / 3);
        const before = WallWorker.replies;
        const t = cpu ? process.cpuUsage() : performance.now();
        const report = await probes[side](reply, request.target, undefined, undefined, flags);
        if (cpu) {
          const { user, system } = process.cpuUsage(t);
          scans[side].push((user + system) / 1000);
        } else scans[side].push(performance.now() - t);
        reports[side] = { report, flags };
        if (side) assert.ok(WallWorker.replies > before, 'No parallel wall replies');
      }
    }
    assert.deepStrictEqual(results[1], results[0], label + ' changed the worker response');
    if (process.argv.includes('--exports') && i === +rounds - 1) {
      for (const format of ['stl', '3mf']) {
        const original = await exported(handlers[0], format, request.plan != null);
        const candidate = await exported(handlers[1], format, request.plan != null);
        assert.deepStrictEqual(candidate, original, label + ' changed ' + format);
      }
    }
    if (wallBench) {
      assert.deepStrictEqual(reports[1], reports[0], label + ' changed wall probes');
      samples.set(label + '-scan', scans);
      console.log(
        i + 1,
        label + '-scan',
        ...scans.map((r) => Math.round(r.at(-1))),
        reports[0].flags.length,
        'faces',
      );
    }
    samples.set(label, row);
    console.log(i + 1, label, ...row.map((r) => Math.round(r.at(-1))), 'identical');
  }
}
function median(times) {
  times.sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  return times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
}
assert.equal(WallWorker.sent, WallWorker.replies, 'Worker fallback during measurement');
console.log(WallWorker.replies, 'wall helper replies');
console.log(cpu ? 'Process CPU time' : 'Elapsed time');
console.log('Operation | baseline ms | candidate ms | change');
for (const [label, row] of samples) {
  const [a, b] = row.map(median);
  console.log(label, Math.round(a), Math.round(b), Math.round((b / a - 1) * 100) + '%');
}
