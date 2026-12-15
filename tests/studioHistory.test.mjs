import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, groupNames, sceneTitle, validDisplayName } from '../ui/groupNames.js';
import { studioHistory } from '../ui/studioHistory.js';

test('same outfits have distinct labels, independent of profile, visibility and group order', () => {
  const models = [{ name: 'Adventurer' }, { name: 'Adventurer' }, { name: 'Dragon' }];
  const sources = [{ name: 'Profile' }, {}, {}];
  assert.deepEqual(groupNames(models, sources, [0, 1, 2]), ['Adventurer 1', 'Adventurer 2', 'Dragon']);
  sources[0].displayName = cleanName('   Aria  the\n Swift ');
  sources[1].displayName = 'Lyra';
  assert.equal(sceneTitle(groupNames(models, sources, [0, 1])), 'Aria the Swift + Lyra');
  assert.equal(sceneTitle(groupNames(models, sources, [2, 1, 0])), 'Dragon + Lyra + 1 more');
  assert.deepEqual(groupNames(models, sources, [1, 2]), ['Lyra', 'Dragon']);
  assert.equal(sources[0].name, 'Profile');
  sources[0].displayName = 'dragon';
  assert.deepEqual(groupNames(models, sources, [0, 2]), ['dragon', 'Dragon 1']);
});

test('display names are optional in old saves and validated before use', () => {
  assert.equal(validDisplayName(undefined), true);
  assert.equal(validDisplayName('Ariëlle'), true);
  assert.equal(validDisplayName('A'.repeat(48)), true);
  for (const name of ['', '  ', 'A\nB', 'X'.repeat(49), false, 42, {}])
    assert.equal(validDisplayName(name), false);
});
function buttons(history) {
  const button = () => ({
    setAttribute(k, v) {
      this[k] = v;
    },
  });
  const undo = button(),
    redo = button();
  history.bind(undo, redo);
  return { undo, redo };
}
test('scene history follows the edit across actors and frames and ignores navigation and no-ops', () => {
  const visits = [];
  const h = studioHistory((entry, state) => {
    visits.push([entry.index, state]);
    return true;
  });
  let ui = buttons(h);
  assert.ok(ui.undo.disabled && ui.redo.disabled);
  h.add({ index: 0, label: 'move · Aria', before: [0], after: [10] });
  h.add({
    index: 0,
    label: 'rotate hand · Aria · 40%',
    before: { frame: 40, angle: 0 },
    after: { frame: 40, angle: 30 },
  });
  ui = buttons(h);
  assert.match(ui.undo.title, /Undo rotate hand · Aria · 40%/);
  ui.undo.onclick();
  assert.match(ui.undo['aria-label'], /Undo move · Aria/);
  assert.match(ui.redo.title, /Redo rotate hand/);
  ui.undo.onclick();
  assert.ok(ui.undo.disabled);
  ui.redo.onclick();
  h.add({ index: 1, label: 'move · Lyra', before: [4], after: [4] });
  ui.redo.onclick();
  assert.deepEqual(visits, [
    [0, { frame: 40, angle: 0 }],
    [0, [0]],
    [0, [10]],
    [0, { frame: 40, angle: 30 }],
  ]);
  ui.undo.onclick();
  h.add({ index: 1, label: 'pin foot · Lyra', before: false, after: true });
  assert.ok(ui.redo.disabled);
  assert.match(ui.undo.title, /pin foot · Lyra/);
});
test('a busy editor cannot consume history and the oldest entries expire', () => {
  let ready = false;
  const h = studioHistory(() => ready, 2);
  const ui = buttons(h);
  for (let n = 0; n < 3; n++) h.add({ label: 'edit ' + n, before: n, after: n + 1 });
  ui.undo.onclick();
  assert.match(ui.undo.title, /edit 2/);
  ready = true;
  ui.undo.onclick();
  ui.undo.onclick();
  assert.ok(ui.undo.disabled);
  assert.match(ui.redo.title, /edit 1/);
});
