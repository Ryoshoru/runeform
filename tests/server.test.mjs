import { inflateSync } from 'fflate';
import { skeleton, deform } from '../src/kinematics.js';
import { motion } from '../src/motion.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../dist/server.cjs';
import { repair } from '../ui/repair.js';
import { inspect, arrange, withoutMarkers, bounds } from '../ui/geometry.js';

async function checkPortrait(get, body) {
  const { styles, defaultStyle } = await get('search', { body, slot: 'hair' });
  assert.ok(styles.length >= 3);
  const style = styles.find((id) => id !== defaultStyle);
  const image = await get('search', { body, slot: 'hair', style });
  const data = inflateSync(Buffer.from(image.rgba, 'base64'));
  assert.equal(data.length, 112 * 112 * 4);
  assert.ok(data.some((x, i) => i % 4 === 3 && x > 0));
  assert.ok(data.some((x, i) => i % 4 === 3 && x === 0));
  assert.notEqual(image.rgba, (await get('search', { body, slot: 'hair', style: defaultStyle })).rgba);
}
async function verifyPose(get, label) {
  const live = await get({ live: 1 });
  const rig = skeleton(live.controlRig);
  const end = rig.nodes.find((n) => n.label === label);
  assert.ok(end?.movable, label);
  rig.reach(end, end.pos.clone().add({ x: 60, y: -40, z: 32 }));
  const studio = { ...rig.save(), frame: 35 };
  rig.load(studio);
  const baked = await get({ edit: JSON.stringify({ studio }) });
  const track = motion(await get({ timeline: 1 }));
  track.sample(100);
  const local = track.sample(35, { studio });
  let changed = false;
  for (const [i, p] of live.parts.entries()) {
    const expected = deform(p.xyz, p.weights, rig.index);
    assert.deepEqual(new Float32Array(baked.parts[i].xyz), expected);
    assert.deepEqual(local.parts[i].xyz, expected);
    assert.ok(!baked.parts[i].weights);
    if (expected.some((x, j) => Math.abs(x - p.xyz[j]) > 0.01)) changed = true;
  }
  assert.ok(changed, 'IK moves vertices');
}

test('local app serves UI, rejects off-origin requests and unknown files', async (t) => {
  const { server, url } = await start();
  t.after(() => server.close());
  for (const path of [
    '/',
    '/app.js',
    '/wallWorker.js',
    '/work.js',
    '/manifold.wasm',
    '/style.css',
    '/inter.woff2',
    '/launcher.webp',
  ])
    assert.equal((await fetch(url + path)).status, 200);
  for (const file of ['license.txt', 'notices.txt']) {
    const response = await fetch(url + '/' + file);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Content-Type'), /^text\/plain/);
    assert.match(await response.text(), file === 'license.txt' ? /GNU GENERAL PUBLIC LICENSE/ : /Skillbert/);
  }
  const html = await (await fetch(url)).text();
  assert.match(html, /id="wall"[^>]+value="0\.5"/);
  assert.match(html, /id="levels"/);
  assert.doesNotMatch(html, /id="(?:shade|surface|resolution|thickness|protect)"/);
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
    assert.ok((await api('search?kind=npc&source=' + source + '&q=dog%20stray')).some((x) => x.id === 5917));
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
        if (source === '2798') assert.equal(part.fallback, 0);
      }
      const m = inspect(
        arrange(
          model.parts.map((p) => ({ ...p, visible: true, offset: [0, 0, 0], factor: 1, angle: 0 })),
          120,
        ),
      );
      assert.ok(m.faces.length > 0);
      if (id === 50 && source === '2798') {
        assert.equal(m.faces.length / 3, 9087);
        const wing = model.parts[0];
        for (const id of [14145, 14146]) {
          const layer = wing.layers.find((l) => l.id === id);
          assert.equal(layer.alpha, 'blend');
          assert.equal(layer.corners.length % 18, 0);
          assert.ok(wing.maps[id].pixels.length);
        }
        const parts = model.parts.map((p) =>
          withoutMarkers({
            ...p,
            visible: true,
            offset: [0, 0, 0],
            factor: 1,
            angle: 0,
            xyz: new Float32Array(p.xyz),
            colors: new Uint32Array(p.colors),
          }),
        );
        const sourceMesh = inspect(
          arrange(parts, 120),
          true,
          parts.flatMap((p) => [...p.colors]),
        );
        const fixed = await repair(sourceMesh, 120, 0.5);
        assert.equal(fixed.open + fixed.bad, 0);
        assert.equal(fixed.shells, 1);
        assert.deepEqual(bounds(fixed.verts).size, bounds(sourceMesh.verts).size);
        const src = new Set();
        for (let i = 0; i < sourceMesh.verts.length; i += 3)
          src.add(sourceMesh.verts.slice(i, i + 3).join(','));
        const count = src.size;
        for (let i = 0; i < fixed.verts.length; i += 3) src.delete(fixed.verts.slice(i, i + 3).join(','));
        assert.ok(src.size < count * 0.1, 'preserve at least 90% of original vertices');
        assert.ok(new Set(fixed.colors).size > 2300);
      }
    }
    if (source === '2798') {
      for (const [id, sequence, count] of [
        [32060, 36857, 157],
        [32217, 36881, 157],
        [5917, 22417, 68],
      ]) {
        const packet = await api(
          'pose?' + new URLSearchParams({ source, kind: 'npc', id, sequence, percent: 35, timeline: 1 }),
        );
        const track = motion(packet);
        const rig = skeleton(track.sample(35, {}, true).controlRig);
        assert.equal(rig.nodes.length, count);
        assert.equal(rig.nodes.filter((n) => !n.up).length, 1);
        if (id === 5917) continue;
        const knee = rig.index.get(30);
        assert.equal(knee.label, 'Right knee');
        assert.equal(knee.two, false);
        rig.reach(knee, knee.pos.clone().add({ x: 100, y: 50, z: 0 }));
        assert.ok(knee.pos.distanceTo(knee.start) > 1);
        for (const other of rig.nodes.filter((n) => ['Head', 'Hips', 'Left knee'].includes(n.label)))
          assert.ok(other.pos.distanceTo(other.start) < 1e-6);
      }
      for (const [id, sequence, rig] of [
        [50, 17776, 'bone'],
        [5917, 22417, 'skin'],
      ]) {
        const poses = await api('poses?source=2798&kind=npc&id=' + id);
        assert.ok(poses.some((p) => p.id === sequence));
        assert.ok(!poses.some((p) => p.id === 32767));
        const get = (percent) =>
          api('pose?source=2798&kind=npc&id=' + id + '&sequence=' + sequence + '&percent=' + percent);
        await verifyPose(
          (extra) =>
            api('pose?' + new URLSearchParams({ source, kind: 'npc', id, sequence, percent: 35, ...extra })),
          id === 50 ? 'Centre head' : 'Left front paw',
        );
        const first = await get(15),
          second = await get(65),
          again = await get(15);
        assert.equal(first.rig, rig);
        assert.ok(first.joints.length);
        const angle = Object.fromEntries(first.joints.slice(0, 8).map((j) => [j.id, [0, 15, 0]]));
        const edited = await api(
          'pose?source=2798&kind=npc&id=' +
            id +
            '&sequence=' +
            sequence +
            '&percent=15&edit=' +
            encodeURIComponent(JSON.stringify({ rotations: angle })),
        );
        assert.notDeepEqual(edited.parts, first.parts);
        assert.deepEqual((await get(15)).parts, first.parts);
        assert.ok(first.duration > 0);
        const raw = await api('model?source=2798&kind=npc&id=' + id);
        for (const [i, p] of first.parts.entries()) {
          assert.equal(p.id, raw.parts[i].id);
          assert.equal(p.xyz.length, raw.parts[i].xyz.length);
          assert.ok(p.xyz.every(Number.isFinite));
          assert.deepEqual(p.xyz, again.parts[i].xyz);
        }
        assert.notDeepEqual(first.parts[0].xyz, second.parts[0].xyz);
      }
      for (const extra of [
        'kind=npc&id=50&sequence=17776&percent=101',
        'kind=item&id=50&sequence=17776&percent=0',
        'kind=npc&id=50&sequence=22417&percent=0',
      ]) {
        assert.equal((await fetch(url + '/api/pose?source=2798&' + extra)).status, 422);
      }
      const hats = [];
      for (const id of [1038, 1042]) hats.push((await api('model?source=2798&kind=item&id=' + id)).parts[0]);
      const [red, blue] = hats;
      assert.deepEqual(red.xyz, blue.xyz);
      assert.ok(red.colors[0] >>> 16 > (red.colors[0] & 255));
      assert.ok(blue.colors[0] >>> 16 < (blue.colors[0] & 255));
    }
  },
);

test(
  'current player slots, body, head and pose using a caller-supplied appearance',
  { skip: !process.env.RS3_APPEARANCE || !process.env.RS3_LIVE },
  async (t) => {
    const { server, url } = await start();
    t.after(() => server.close());
    await fetch(url + '/api/sources');
    async function get(endpoint, params = {}) {
      const res = await fetch(
        url +
          '/api/' +
          endpoint +
          '?' +
          new URLSearchParams({ source: process.env.RS3_LIVE, kind: 'player', id: 'avatar', ...params }),
      );
      const data = await res.json();
      assert.ok(res.ok, data.error);
      return data;
    }
    const appearance = process.env.RS3_APPEARANCE;
    const body = await get('model', { appearance });
    assert.ok(body.parts.length > 1);
    assert.ok(body.parts.every((p) => p.slot && p.colors.length === p.xyz.length / 9));
    const { gear, body: sex, hairstyle, imported } = body.outfit;
    assert.ok(imported);
    const preview = (items) =>
      get('model', {
        appearance,
        equipment: JSON.stringify({ body: sex, items, hairstyle, accessories: true }),
        extra: 1,
        preview: 1,
      });
    const unchanged = await preview(gear.map((it) => it.id));
    const geometry = (m) => m.parts.map(({ id, slot, colors, xyz }) => ({ id, slot, colors, xyz }));
    assert.deepEqual(geometry(unchanged), geometry(body));
    if (gear.some((it) => it.slot === 14)) {
      const noAura = await preview(gear.filter((it) => it.slot !== 14).map((it) => it.id));
      assert.deepEqual(geometry(noAura), geometry(body).filter((p) => p.slot !== 'Aura'));
    }
    const withoutCape = gear.filter((it) => !it.uses.includes(1)).map((it) => it.id);
    const swapped = await preview([...withoutCape, 6570]);
    assert.ok(swapped.outfit.gear.some((it) => it.slot === 1 && it.id === 6570));
    const removed = await preview(withoutCape);
    assert.ok(!removed.outfit.gear.some((it) => it.slot === 1));
    const rest = (m) => geometry(m).filter((part) => part.slot !== 'Cape');
    assert.deepEqual(rest(swapped), rest(removed));
    const poses = await get('poses');
    if (process.env.RS3_LIVE === '2798')
      await verifyPose((extra) => get('pose', { sequence: poses[0].id, percent: 35, ...extra }), 'Left hand');
    const pose = await get('pose', { sequence: poses[0].id, percent: 35 });
    assert.deepEqual(
      pose.parts.map((p) => p.id),
      body.parts.map((p) => p.id),
    );
    const outfit = await get('model', { appearance, equipment: '[1038]' });
    assert.ok(outfit.parts.some((p) => p.slot === 'Helm' && /partyhat/i.test(p.title)));
    assert.ok((await get('model', { appearance, variant: 1 })).parts.length);
  },
);

test(
  'Old School archive resolves multipart models, foliage textures, animation and printable poses',
  { skip: !process.env.OSRS_LIVE },
  async (t) => {
    const { server, url } = await start();
    t.after(() => server.close());
    await fetch(url + '/api/sources');
    const source = process.env.OSRS_LIVE;
    async function get(endpoint, kind, params) {
      const res = await fetch(
        url + '/api/' + endpoint + '?' + new URLSearchParams({ source, kind, ...params }),
      );
      if (!res.ok) assert.fail(await res.text());
      return res.json();
    }
    for (const body of ['male', 'female']) {
      const appearance =
        'osrs:' +
        JSON.stringify({
          body,
          items: [1163, 1127, 1079, 8850, 3105],
          colors: ['#cc9977', '#644133', '#99aabb', '#002255', '#347777'],
        });
      const { parts } = await get('model', 'player', { id: 'avatar', appearance });
      assert.ok(parts.some((p) => p.slot === 'Torso' && p.title));
      for (const sequence of [808, 819, 824]) {
        const player = motion(
          await get('pose', 'player', { id: 'avatar', sequence, percent: 30, timeline: 1 }),
        );
        const posed = player.sample(30).parts;
        assert.equal(posed.length, parts.length);
        assert.ok(
          posed.every(
            (part, i) => part.xyz.length === parts[i].xyz.length && part.xyz.every(Number.isFinite),
          ),
        );
      }
    }
    if (source === '2796') {
      for (const id of [28699, 28702, 28711, 28746, 31973, 28951]) {
        const [part] = (await get('model', 'model', { id })).parts;
        assert.equal(part.fallback, 0);
        const textured = part.layers.flatMap((l) => l.corners);
        assert.ok(textured.length >= 18 * (id === 28951 ? 6 : 38) && textured.every(Number.isFinite));
      }
      const weighted = await get('pose', 'npc', { id: 14014, sequence: 11722, percent: 35, timeline: 1 });
      assert.ok(motion(weighted).sample(35).parts[0].xyz.every(Number.isFinite));
      for (const [id, sequence, parts] of [
        [6609, 10011, 1],
        [7221, 10687, 4],
      ]) {
        const args = { id, sequence, percent: 35 };
        const choices = await get('poses', 'npc', { id });
        assert.ok(choices.some((p) => p.id === sequence));
        const packet = await get('pose', 'npc', { ...args, timeline: 1 });
        assert.equal(packet.type, 'osrs-skin');
        const clip = motion(packet);
        const first = clip.sample(0).parts[0].xyz.slice();
        const live = clip.sample(35, {}, true);
        assert.equal(live.parts.length, parts);
        assert.ok(live.parts[0].xyz.some((x, i) => Math.abs(x - first[i]) > 1));
        const rig = skeleton(live.controlRig);
        assert.ok(rig.nodes.length > 40);
        const limb =
          id === 6609
            ? rig.nodes.find((n) => n.label === 'Left front paw')
            : rig.nodes.find((n) => n.movable && n.two);
        assert.ok(limb?.movable);
        if (id === 6609) {
          assert.equal(limb.twin?.label, 'Right front paw');
          // Wrong rotation order can make an intact bear explode even
          // when every vertex is finite and live and baked frames agree.
          const z = first.filter((_, k) => k % 3 === 2);
          assert.ok(Math.abs(Math.min(...z)) < 1 && Math.abs(Math.max(...z) - 274) < 2);
        }
        rig.reach(limb, limb.pos.clone().add({ x: 8, y: 5, z: 10 }));
        const edit = { studio: { ...rig.save(), frame: 35 } };
        rig.load(edit.studio);
        const baked = await get('pose', 'npc', { ...args, edit: JSON.stringify(edit) });
        for (const [i, p] of live.parts.entries()) {
          assert.deepEqual(new Float32Array(baked.parts[i].xyz), deform(p.xyz, p.weights, rig.index));
        }
        assert.ok(
          baked.parts.some((p, i) => p.xyz.some((v, j) => Math.abs(v - live.parts[i].xyz[j]) > 0.001)),
        );
      }
    }
    for (const body of ['male', 'female'])
      await checkPortrait((endpoint, args) => get(endpoint, 'player', args), body);
    assert.ok((await get('search', 'npc', { q: 'King Black Dragon' })).some((n) => n.id === 239));
    for (const [kind, id] of [
      ['npc', 239],
      ['item', 4151],
      ['loc', 1276],
      ['model', 1570],
    ]) {
      const model = await get('model', kind, { id });
      assert.ok(model.oldschool && model.parts.length);
      for (const part of model.parts) {
        assert.ok(part.xyz.length && part.xyz.every(Number.isFinite));
        assert.equal(part.xyz.length, part.colors.length * 9);
      }
      if (source === '2796' && kind === 'loc') {
        assert.equal(model.parts[0].fallback, 0);
        assert.equal(Object.keys(model.parts[0].maps).length, 2);
        assert.equal(
          model.parts[0].layers.reduce((sum, l) => sum + l.corners.length / 18, 0),
          36,
        );
      }
      if (source === '2796' && kind === 'npc') {
        assert.deepEqual(
          model.parts.filter((p) => p.visible === false).map((p) => p.id),
          [17423],
        );
        assert.equal(
          model.parts.reduce((n, p) => (p.visible === false ? n : n + p.colors.length), 0),
          2611,
        );
        const choices = await get('poses', 'npc', { id });
        assert.ok(choices.some((p) => p.id === 90));
        const args = { id, sequence: 90, percent: 35 };
        const clip = motion(await get('pose', 'npc', { ...args, timeline: 1 }));
        const live = clip.sample(35, {}, true);
        const rig = skeleton(live.controlRig);
        const joint = rig.nodes.find((n) => n.label === 'Left front foot');
        assert.equal(joint?.twin?.label, 'Right front foot');
        assert.ok(joint);
        rig.reach(joint, joint.pos.clone().add({ x: 10, y: 15, z: 5 }));
        const edit = { studio: { ...rig.save(), frame: 35 } };
        // Studio serialises joint rotations to seven decimal places.
        rig.load(edit.studio);
        const baked = await get('pose', 'npc', { ...args, edit: JSON.stringify(edit) });
        for (const [i, p] of live.parts.entries()) {
          const expected = deform(p.xyz, p.weights, rig.index);
          assert.deepEqual(new Float32Array(baked.parts[i].xyz), expected);
        }
        assert.ok(
          baked.parts.some((p, i) => p.xyz.some((v, j) => Math.abs(v - live.parts[i].xyz[j]) > 0.001)),
        );
        for (const [npc, sequence] of [
          [239, 4635],
          [11278, 9177],
          [2042, 5070],
        ]) {
          const anim = motion(await get('pose', 'npc', { ...args, id: npc, sequence, timeline: 1 }));
          const start = anim.sample(0).parts.map((p) => p.xyz.slice());
          assert.ok(
            anim.sample(40).parts.some((p, i) => p.xyz.some((x, j) => Math.abs(x - start[i][j]) > 1)),
          );
        }
        assert.equal(model.parts.length, 5);
        assert.equal(
          model.parts.reduce((n, p) => n + p.colors.length, 0),
          2639,
        );
      }
    }
  },
);

test(
  'RS3 builds, equips and poses both bodies without a portrait',
  { skip: !process.env.RS3_LIVE },
  async (t) => {
    const { server, url } = await start();
    t.after(() => server.close());
    await fetch(url + '/api/sources');
    async function get(endpoint, params = {}) {
      const query = new URLSearchParams({
        source: process.env.RS3_LIVE,
        kind: 'player',
        id: 'avatar',
        ...params,
      });
      const res = await fetch(url + '/api/' + endpoint + '?' + query);
      const data = await res.json();
      assert.ok(res.ok, data.error);
      return data;
    }
    const gear = await get('search', { body: 'male', slot: 4, q: 'Anima core of Sliske armour' });
    assert.ok(gear.entries.some((it) => it.id === 37064 && it.name.includes('Sliske')));
    const armour = [];
    for (const body of ['male', 'female']) {
      await checkPortrait(get, body);
      const appearance = 'rs3:' + JSON.stringify({ body, items: [2619, 2615, 2617, 2621, 6737, 882] });
      const model = await get('model', { appearance });
      assert.equal(model.outfit.gear.length, 6);
      assert.equal(model.outfit.body, body);
      assert.equal(model.appearance, appearance);
      assert.ok(!model.parts.some((p) => ['Face', 'Arms', 'Ring', 'Ammo'].includes(p.slot)));
      armour.push(model.parts.find((p) => p.slot === 'Body').id);
      const [seq] = await get('poses');
      const posed = await get('pose', { sequence: seq.id, percent: 30 });
      assert.deepEqual(
        posed.parts.map((p) => p.id),
        model.parts.map((p) => p.id),
      );
      assert.ok(posed.parts.every((p) => p.xyz.every(Number.isFinite)));
      const head = await get('model', { appearance, variant: 1 });
      assert.ok(head.parts.some((p) => p.slot === 'Helm'));
      const plain = await get('model', { appearance: 'rs3:' + JSON.stringify({ body, items: [] }) });
      assert.ok(plain.parts.some((p) => p.slot === 'Face') && plain.parts.some((p) => p.slot === 'Arms'));
      const companion = await get('model', { appearance, extra: 1 });
      const preview = await get('model', { appearance, extra: 1, preview: 1 });
      const known = preview.parts.map((p) => p.token).join(',');
      const repeated = await get('model', { appearance, extra: 1, preview: 1, known });
      assert.ok(repeated.parts.every((p) => p.reuse && !p.xyz));
      for (const actor of [plain, companion]) {
        const sampled = await get('pose', { rig: actor.rigKey, sequence: seq.id, percent: 35 });
        assert.deepEqual(
          sampled.parts.map((p) => p.id),
          actor.parts.map((p) => p.id),
        );
      }
    }
    assert.notEqual(armour[0], armour[1]);

    const sword = (weapon, dyes, extra = {}) => get('model', {
      appearance: 'rs3:' + JSON.stringify({ body: 'male', items: [37640, 20767], weapon, dyes }),
      ...extra,
    });
    const drawn = await sword('drawn');
    const combat = await sword('combat');
    const sheathed = await sword('sheathed');
    assert.notEqual(drawn.rigKey, combat.rigKey);
    const blade = (model) => model.parts.find((p) => p.slot === 'Main hand');
    assert.notEqual(blade(drawn).id, blade(sheathed).id);
    for (const actor of [drawn, combat, sheathed]) {
      const idle = (await get('poses', { rig: actor.rigKey }))[0];
      assert.equal(idle.id, actor.stance.sequence);
      const frame = await get('pose', { rig: actor.rigKey, sequence: idle.id, percent: 0 });
      assert.equal(blade(actor).xyz.length, frame.parts[actor.parts.indexOf(blade(actor))].xyz.length);
    }
    const preview = { extra: 1, preview: 1 };
    const before = await sword('drawn', undefined, preview);
    const capeGear = before.outfit.gear.find((it) => it.id === 20767);
    const dyes = { 20767: capeGear.channels.map(([from]) => [from, 950]) };
    const after = await sword('drawn', dyes, { ...preview, known: before.parts.map((p) => p.token).join(',') });
    const cape = before.parts.findIndex((p) => p.slot === 'Cape');
    assert.deepEqual(after.parts[cape].xyz, before.parts[cape].xyz);
    assert.notDeepEqual(after.parts[cape].colors, before.parts[cape].colors);
    assert.ok(after.parts.every((p, i) => i === cape || p.reuse));
    const switched = await sword('combat', dyes, { ...preview, known: before.parts.map((p) => p.token).join(',') });
    assert.ok(switched.parts.every((p) => !p.reuse));
  },
);
