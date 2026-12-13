import test from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../dist/server.cjs';
import { inspect, arrange } from '../ui/geometry.js';

test('local app serves UI, rejects off-origin requests and unknown files', async (t) => {
  const { server, url } = await start();
  t.after(() => server.close());
  for (const path of ['/', '/app.js', '/work.js', '/style.css', '/inter.woff2'])
    assert.equal((await fetch(url + path)).status, 200);
  assert.equal((await fetch(url + '/server.cjs')).status, 404);
  assert.equal((await fetch(url, { headers: { origin: 'https://example.com' } })).status, 403);
  assert.equal((await fetch(url, { method: 'POST' })).status, 403);
  assert.equal((await fetch(url + '/api/model?source=invalid')).status, 422);
});

test(
  'decode real NPC, item, scenery and raw model from a real cache',
  { skip: !process.env.RS3_LIVE },
  async (t) => {
    const { server, url } = await start();
    t.after(() => server.close());
    async function api(endpoint) {
      const resp = await fetch(url + '/api/' + endpoint);
      const payload = await resp.json();
      assert.ok(resp.ok, payload.error);
      return payload;
    }
    const source = process.env.RS3_LIVE;
    const { list, hasLocal } = await api('sources');
    assert.ok(source === 'local' ? hasLocal : list.some((x) => x.id === Number(source)));
    assert.ok(
      (await api('search?kind=npc&source=' + source + '&q=dog%20stray')).some((x) => x.id === 5917),
    );
    for (const [kind, id, ids] of [
      ['npc', 50, [77889, 77892, 77893, 77890]],
      ['npc', 5917, [139256, 139255]],
      ['item', 2353, [2408]],
      ['loc', 1276, [1570]],
      ['model', 77889, [77889]],
    ]) {
      const model = await api('model?source=' + source + '&kind=' + kind + '&id=' + id);
      if (source === '2798')
        assert.deepEqual(
          model.parts.map((p) => p.id),
          ids,
        );
      for (const part of model.parts) {
        assert.equal(part.colors.length, part.xyz.length / 9);
        assert.equal(part.samples.length, part.colors.length * 4);
        if (source === '2798') assert.equal(part.fallback, 0);
      }
      const m = inspect(
        arrange(
          model.parts.map((p) => ({ ...p, visible: true, offset: [0, 0, 0], factor: 1, angle: 0 })),
          120,
        ),
      );
      assert.ok(m.faces.length > 0);
      if (id === 50 && source === '2798') assert.equal(m.faces.length / 3, 9087);
    }
    if (source === '2798') {
      const hats = [];
      for (const id of [1038, 1042])
        hats.push((await api('model?source=2798&kind=item&id=' + id)).parts[0]);
      const [red, blue] = hats;
      assert.deepEqual(red.xyz, blue.xyz);
      assert.ok(red.colors[0] >>> 16 > (red.colors[0] & 255));
      assert.ok(blue.colors[0] >>> 16 < (blue.colors[0] & 255));
    }
  },
);
