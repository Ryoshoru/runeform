import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { bundle, makeIssue, scrubError } from '../ui/problemBundle.js';

function snapshot(id) {
  return {
    diagnostics: { captured: '2026-12-14T10:00:00Z', game: 'RS3', source: '2798' },
    project: {
      version: 1,
      name: 'NPC ' + id,
      models: [{ kind: 'npc', id, variant: 0 }],
      fields: { baseName: 'Private inscription' },
      hills: [[0, 0, 4, 1]],
    },
    image: new Uint8Array([0x89, 80, 78, 71]),
  };
}

test('report recipes omit scene aliases without changing the saved project', () => {
  const s = snapshot(50);
  s.project.name = 'Juno + Kira';
  s.project.models[0].displayName = 'Juno';
  const issue = makeIssue(s, 'A warning', false, false);
  const recipe = JSON.parse(strFromU8(issue.files['project.runeform']));
  assert.equal(recipe.name, 'Scene');
  assert.equal(recipe.models[0].displayName, undefined);
  assert.equal(s.project.models[0].displayName, 'Juno');
});

test('batch ZIP gives each issue its own project, description and optional images', () => {
  const first = snapshot(50);
  const a = makeIssue(first, '  Wing detail  ', false, true);
  first.project.models[0].id = 42;
  const second = snapshot(0);
  second.extra = second.image;
  const b = makeIssue(second, '../Hans\nRaised foot', true, false);
  const files = unzipSync(bundle([a, b]));
  const read = (path) => JSON.parse(strFromU8(files[path]));
  assert.equal(read('issue-01/project.runeform').models[0].id, 50);
  assert.equal(read('issue-01/project.runeform').fields.baseName, '');
  assert.equal(read('issue-01/diagnostics.json').nameplateRedacted, true);
  assert.equal(read('issue-02/project.runeform').models[0].id, 0);
  assert.equal(read('issue-02/project.runeform').fields.baseName, 'Private inscription');
  assert.deepEqual(read('issue-02/project.runeform').hills, second.project.hills);
  assert.equal(strFromU8(files['issue-01/description.txt']), 'Wing detail\n');
  assert.deepEqual(files['issue-01/viewport.png'], first.image);
  assert.equal(files['issue-02/viewport.png'], undefined);
  assert.deepEqual(files['issue-02/screenshot.png'], second.image);
  assert.ok(Object.keys(files).every((name) => !name.includes('..')));
});

test('a player appended to an NPC requires explicit opt-in and never exports a profile name', () => {
  const s = snapshot(50);
  s.project.models.push({
    kind: 'player',
    id: 'avatar',
    variant: 0,
    name: 'My Player',
    appearance: 'secret',
    equipment: '[]',
  });
  const redacted = makeIssue(s, 'A problem', false, false);
  assert.deepEqual(Object.keys(redacted.files).sort(), ['description.txt', 'diagnostics.json']);
  const full = makeIssue(s, 'A problem', true, false);
  const text = strFromU8(full.files['project.runeform']);
  assert.ok(!text.includes('My Player'));
  assert.equal(JSON.parse(text).models[1].appearance, 'secret');
  assert.equal(s.project.models[1].name, 'My Player');
});

test('a failed startup can still be reported and error text removes links, local paths and typed secrets', () => {
  const clean = scrubError('Error /home/rene/test https://example.com/?user=X file:///C:/test MyPlayer', [
    'MyPlayer',
  ]);
  assert.equal(clean, 'Error [omitted] [omitted] [omitted] [private]');
  const issue = makeIssue(
    { diagnostics: { captured: 'now', errors: [clean] } },
    'Startup failure',
    false,
    false,
  );
  const files = unzipSync(bundle([issue]));
  assert.ok(!files['issue-01/project.runeform']);
  assert.match(strFromU8(files['issue-01/diagnostics.json']), /Error/);
});
