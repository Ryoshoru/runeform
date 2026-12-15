import test from 'node:test';
import assert from 'node:assert/strict';
import { studioAppearance } from '../ui/studioAppearance.js';
const part = {
  visible: true,
  group: 0,
  index: 0,
  colors: new Uint32Array([1, 2, 3]),
  markers: [1],
  layers: [{ id: 17 }],
};
const second = { ...part, group: 1, colors: new Uint32Array([0xffffff]), markers: [], override: 0x123456 };
const parts = [part, second];

test('studio colours follow actors and hidden markers without mutating rig parts', () => {
  const style = studioAppearance(parts, {
    mode: 'filament',
    hideMarkers: true,
    swatches: [0],
    palette: [7],
    direct: true,
    paint: [10, 20, 30],
  });
  assert.deepEqual([...style.part(part).colors], [10, 7, 20]);
  assert.deepEqual([...style.part(second).colors], [30]);
  assert.equal(style.part(second).override, null);
  assert.deepEqual(style.part(part).layers, []);
  const mono = studioAppearance(parts, { mode: 'mono', mono: 0x3279ac });
  assert.deepEqual([...mono.part(part).colors], Array(3).fill(0x3279ac));
  assert.equal(mono.part(second).colors[0], 0x3279ac);
  const full = studioAppearance(parts, { mode: 'full', textures: true });
  assert.equal(full.part(part).layers, part.layers);
  assert.deepEqual(full.part(second).layers, []);
  assert.equal(full.part(second).colors[0], second.override);
  assert.deepEqual([...part.colors], [1, 2, 3]);
  assert.equal(part.layers.length, 1);
});

test('studio uses edited swatches when the print mesh has a different topology', () => {
  const actor = { ...second, override: null };
  const style = studioAppearance([part, actor], {
    mode: 'filament',
    swatches: [0, 0xffffff],
    palette: [0x123456, 0xabcdef],
    direct: false,
    paint: [111],
  });
  assert.equal(style.part(actor).colors[0], 0xabcdef);
  assert.equal(style.part(part).colors[0], 0x123456);
});
