import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Scene } from 'three';
import { contactPosts } from '../ui/contacts.js';
import { addBase } from '../ui/base.js';
import { inspect } from '../ui/geometry.js';
import { crossings } from '../ui/intersections.js';
import { sceneLights } from '../ui/lighting.js';

const foot = (x, lift) =>
  new BoxGeometry(4, 4, 10).translate(x, 0, lift + 5).toNonIndexed().attributes.position.array;
const rest = new Float32Array([...foot(-6, 0), ...foot(6, 0)]);
const step = new Float32Array([...foot(-6, 0), ...foot(8, 4)]);
const colors = new Uint32Array(step.length / 9).fill(0x451122);
const base = { shape: 'oval', height: 3, margin: 4, embed: 0.2, color: 0x556677, connect: true };

test('a post follows a lifted, translated foot and unions with both surfaces', async () => {
  const posed = inspect(step, false, colors);
  const posts = contactPosts(rest, posed, posed, base.embed);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].x, 8);
  assert.ok(posts[0].z > 4 && posts[0].z < 5);
  for (const surface of ['plain', 'rock']) {
    const joined = await addBase(posed, { ...base, surface }, posts);
    assert.equal(joined.shells, 1);
    assert.equal(joined.open + joined.bad, 0);
    assert.deepEqual(new Set(joined.colors), new Set([colors[0], base.color]));
    assert.deepEqual(crossings(joined).pairs, []);
  }
});

test('a lifted sole is distinct even when both feet start close together', () => {
  const close = new Float32Array([...foot(-2.2, 0), ...foot(2.2, 0)]);
  const posed = inspect(new Float32Array([...foot(-2.2, 0), ...foot(2.2, 4)]));
  const posts = contactPosts(close, posed, posed, base.embed);
  assert.equal(posts.length, 1);
  assert.ok(posts[0].x > 2);
});

test('planted feet, missing surfaces and unrelated higher geometry get no posts', () => {
  const planted = inspect(rest),
    posed = inspect(step);
  assert.deepEqual(contactPosts(rest, planted, planted, base.embed), []);
  assert.deepEqual(contactPosts(rest, posed, inspect(foot(-6, 0)), base.embed), []);
  assert.deepEqual(contactPosts(rest, posed, inspect(foot(8, 20)), base.embed), []);
});

test('base-only changes match a full build and never accumulate a lift or supports', async (t) => {
  let output;
  globalThis.self = { postMessage: (r) => (output = r) };
  t.after(() => delete globalThis.self);
  await import('../ui/work.js');
  const parts = [{ xyz: step, rest, colors, visible: true, offset: [0, 0, 0], angle: 0, factor: 1 }];
  async function run(recipe) {
    await globalThis.self.onmessage({ data: { length: 18, wall: 0.5, withReference: true, ...recipe } });
    assert.equal(output.error, undefined);
    return output;
  }
  for (const preset of ['solid', 'sla']) {
    const before = await run({ parts, preset });
    const cached = await run({ reuseBase: true, preset, base });
    assert.equal(cached.postCount, 1);
    assert.equal(cached.shells, 1);
    assert.equal(cached.open + cached.bad, 0);
    const fresh = await run({ parts, preset, base });
    for (const field of ['faces', 'verts', 'colors', 'compareSource', 'changes'])
      assert.deepEqual(cached[field], fresh[field]);
    const noPosts = await run({ reuseBase: true, preset, base: { ...base, connect: false } });
    assert.equal(noPosts.postCount, null);
    assert.equal(noPosts.excluded.length, 1);
    const off = await run({ reuseBase: true, preset });
    assert.deepEqual(off.compareSource, before.compareSource);
    assert.deepEqual(off.verts, before.verts);
  }
});

test('studio lighting uses only neutral sources and preserves the shadow light', () => {
  const scene = new Scene();
  const lights = sceneLights(scene, 'classic');
  const key = lights.key;
  const classic = scene.children.map((light) => light.color.getHex());
  lights.set('studio');
  for (const light of scene.children)
    for (const color of [light.color, light.groundColor].filter(Boolean)) {
      assert.equal(color.r, color.g);
      assert.equal(color.g, color.b);
    }
  lights.set('classic');
  assert.equal(lights.key, key);
  assert.deepEqual(
    scene.children.map((light) => light.color.getHex()),
    classic,
  );
});
