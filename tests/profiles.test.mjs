import test from 'node:test';
import assert from 'node:assert/strict';
import { changeNozzle, defaults, profiles, recommended, summary } from '../ui/profiles.js';

test('FDM starts balanced and offers minimal edits or thicker sheets', () => {
  assert.deepEqual(defaults('solid', recommended.solid), {
    wall: 0.5,
    target: 0.45,
    fix: true,
    reinforce: true,
    cutouts: false,
  });
  assert.deepEqual(defaults('solid', 'detail'), {
    wall: 0.5,
    target: 0.45,
    fix: false,
    reinforce: false,
    cutouts: false,
  });
  assert.deepEqual(defaults('solid', 'sturdy'), {
    wall: 0.8,
    target: 0.8,
    fix: true,
    reinforce: true,
    cutouts: false,
  });
});

test('each nozzle provides usable sheet and reinforcement targets', () => {
  for (const [nozzle, target] of [
    [0.2, 0.22],
    [0.4, 0.45],
    [0.6, 0.65],
    [0.8, 0.85],
  ]) {
    for (const name of Object.keys(profiles.solid)) {
      const s = defaults('solid', name, nozzle);
      assert.equal(s.target, name === 'sturdy' ? s.wall : target);
      assert.ok(s.wall >= target);
      assert.deepEqual(changeNozzle(name, defaults('solid', name), 0.4, nozzle), s);
    }
  }
});

test('manual changes survive nozzle switches and reset leaves the nozzle alone', () => {
  const manual = { ...defaults('solid', 'balanced'), target: 0.77, reinforce: false };
  const changed = changeNozzle('balanced', manual, 0.4, 0.6);
  assert.deepEqual(changed, { wall: 0.65, target: 0.77, fix: true, reinforce: false, cutouts: false });
  assert.deepEqual(defaults('solid', 'balanced', 0.6), {
    wall: 0.65,
    target: 0.65,
    fix: true,
    reinforce: true,
    cutouts: false,
  });
  assert.doesNotMatch(summary(changed), /reinforce/);
});

test('resin drilling is opt-in and independent of FDM nozzle and edits', () => {
  assert.equal(recommended.sla, 'solid');
  for (const name of Object.keys(profiles.sla)) {
    const s = defaults('sla', name);
    assert.deepEqual(s, defaults('sla', name, 0.8));
    assert.equal(s.hollow, name === 'hollow');
    assert.equal(s.reinforce, name === 'reinforced');
    assert.equal(s.fix, name === 'reinforced');
    assert.equal(summary(s).includes('two 3 mm holes'), s.hollow);
  }
  const hollow = defaults('sla', 'hollow');
  assert.equal(hollow.shellWall, 2);
  hollow.drain = 4;
  assert.match(summary(hollow), /two 4 mm holes/);
  assert.equal(defaults('sla', 'hollow').drain, 3);
});
