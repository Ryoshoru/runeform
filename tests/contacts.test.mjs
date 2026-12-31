import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Scene } from 'three';
import { validHills, sculptField } from '../ui/sculpt.js';
import { raisedContacts } from '../ui/contacts.js';
import { constrainOffset } from '../ui/basePosition.js';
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

test('a terrain rise follows a lifted, translated foot and unions with both surfaces', async () => {
  const posed = inspect(step, false, colors);
  const contacts = raisedContacts(rest, posed, posed, base.embed);
  assert.equal(contacts.length, 1);
  assert.equal(contacts[0].x, 8);
  assert.ok(contacts[0].z > 4 && contacts[0].z < 5);
  for (const surface of ['plain', 'rock']) {
    const joined = await addBase(posed, { ...base, surface }, contacts);
    assert.equal(joined.shells, 1);
    assert.equal(joined.open + joined.bad, 0);
    assert.deepEqual(new Set(joined.colors), new Set([colors[0], base.color]));
    assert.deepEqual(crossings(joined).pairs, []);
  }
});

test('a lifted sole is distinct even when both feet start close together', () => {
  const close = new Float32Array([...foot(-2.2, 0), ...foot(2.2, 0)]);
  const posed = inspect(new Float32Array([...foot(-2.2, 0), ...foot(2.2, 4)]));
  const contacts = raisedContacts(close, posed, posed, base.embed);
  assert.equal(contacts.length, 1);
  assert.ok(contacts[0].x > 2);
});

test('planted feet, missing surfaces and unrelated higher geometry get no raised terrain', () => {
  const planted = inspect(rest),
    posed = inspect(step);
  assert.deepEqual(raisedContacts(rest, planted, planted, base.embed), []);
  assert.deepEqual(raisedContacts(rest, posed, inspect(foot(-6, 0)), base.embed), []);
  assert.deepEqual(raisedContacts(rest, posed, inspect(foot(8, 20)), base.embed), []);
});

test('painted undersides can request or veto a rise and leave planted feet alone', async () => {
  const mesh = inspect(step, false, colors);
  const mark = [];
  for (let f = 0; f < mesh.faces.length; f += 3) {
    if (mesh.faces.slice(f, f + 3).every((i) => mesh.verts[i * 3 + 2] === 4)) mark.push([f / 3, 1]);
  }
  assert.equal(mark.length, 2);
  const marks = (hints, paint) => raisedContacts(hints, mesh, mesh, base.embed, 0.5, paint);
  assert.deepEqual(
    marks(
      rest,
      mark.map(([id]) => [id, -1]),
    ),
    [],
  );
  assert.deepEqual(marks(step, []), []);
  const forced = marks(step, mark);
  assert.equal(forced.length, 1);
  assert.equal(forced[0].manual, true);
  const joined = await addBase(mesh, base, forced);
  assert.equal(joined.shells, 1);
  assert.equal(joined.open + joined.bad, 0);
  assert.equal(marks(rest, []).length, 1);
});

test('base-only changes match a full build and never accumulate a lift or hills', async (t) => {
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
    assert.equal(cached.contactCount, 1);
    assert.equal(cached.shells, 1);
    assert.equal(cached.open + cached.bad, 0);
    const fresh = await run({ parts, preset, base });
    for (const field of ['faces', 'verts', 'colors', 'compareSource', 'changes'])
      assert.deepEqual(cached[field], fresh[field]);
    const shifted = { ...base, offset: [1, -1] };
    const moved = await run({ reuseBase: true, preset, base: shifted });
    const draft = await run({ editTerrain: 'position' });
    assert.deepEqual(draft.editor.surface.shift, shifted.offset);
    let seated;
    await run({ editTerrain: true, offset: [0, 0], reply: { postMessage: (data) => (seated = data) } });
    assert.equal(seated.surface.x, draft.editor.surface.x + 1);
    assert.equal(seated.connected.y, draft.editor.surface.y - 1);
    assert.equal(seated.connected.verts.length, draft.editor.surface.verts.length);
    assert.deepEqual((await run({ editTerrain: 'position' })).editor.surface.shift, shifted.offset);
    assert.deepEqual(draft.editor.figure.verts, before.sourceMesh.verts);
    assert.deepEqual(moved.footprint.shift, shifted.offset);
    assert.equal(moved.contactKey, cached.contactKey);
    assert.equal(moved.contactCount, 1);
    const rebuilt = await run({ parts, preset, base: shifted });
    for (const field of ['faces', 'verts', 'colors', 'compareSource'])
      assert.deepEqual(moved[field], rebuilt[field]);
    const centred = await run({ reuseBase: true, preset, base });
    assert.deepEqual(centred.verts, cached.verts);
    const noHills = await run({ reuseBase: true, preset, base: { ...base, connect: false } });
    assert.deepEqual(noHills.baseSize, cached.baseSize);
    const { editor } = await run({ editTerrain: true });
    assert.equal(editor.key, cached.contactKey);
    assert.deepEqual(editor.figure.verts, before.sourceMesh.verts);
    assert.ok(editor.surface.influence.length > 0);
    assert.ok(editor.surface.verts.every(Number.isFinite));
    const veto = { key: editor.key, marks: Array.from(editor.figure.colors, (_, i) => [i, -1]) };
    const blocked = await run({ reuseBase: true, preset, base: { ...base, paint: veto } });
    assert.deepEqual(blocked.baseSize, cached.baseSize);
    assert.equal(blocked.contactCount, 0);
    const stale = await run({
      reuseBase: true,
      preset,
      base: { ...base, paint: { key: 'old', marks: [[1, -1]] } },
    });
    assert.match(stale.changes.join(' '), /contact paint reset/);
    assert.equal(stale.contactCount, 1);
    assert.equal(noHills.contactCount, null);
    assert.equal(noHills.excluded.length, 1);
    const off = await run({ reuseBase: true, preset });
    assert.deepEqual(off.compareSource, before.compareSource);
    assert.deepEqual(off.verts, before.verts);
  }
});

test('studio lighting uses only neutral sources and preserves the shadow light', () => {
  const scene = new Scene();
  const lights = sceneLights(scene, 'theme');
  const key = lights.key;
  const classic = scene.children.map((light) => light.color.getHex());
  lights.set('studio');
  for (const light of scene.children)
    for (const color of [light.color, light.groundColor].filter(Boolean)) {
      assert.equal(color.r, color.g);
      assert.equal(color.g, color.b);
    }
  lights.set('theme');
  lights.set('theme', 'gielinor');
  assert.equal(scene.children.at(-1).color.getHex(), 0xffce81);
  lights.set('theme', 'runeform');
  assert.equal(lights.key, key);
  assert.deepEqual(
    scene.children.map((light) => light.color.getHex()),
    classic,
  );
});

test('sculpted hills taper to the edge, cap overlapping brush strokes and keep the figure seated', async () => {
  const hills = [[0.58, 0, 3, 2]];
  const field = sculptField(hills, 10, 10);
  assert.equal(field(5.8, 0, 4), 2);
  assert.equal(field(5.8, 0, 0), 0);
  assert.equal(field(1, 1, 1), 0);
  assert.equal(sculptField(Array(8).fill(hills[0]), 10, 10)(5.8, 0, 4), 6);
  const lower = [0.58, 0, 3, -3];
  assert.equal(sculptField([...hills, lower], 10, 10)(5.8, 0, 4), 0);
  assert.equal(sculptField([lower, ...hills], 10, 10)(5.8, 0, 4), 2);
  assert.ok(!validHills([[Infinity, 0, 6, 2]]));
  assert.ok(!validHills(Array(32769).fill(hills[0])));
  const mesh = inspect(foot(0, 0), false, new Uint32Array(12));
  for (const surface of ['plain', 'rock']) {
    const opts = { ...base, margin: 12, surface, shape: 'round', wrap: true };
    const plain = await addBase(mesh, opts);
    const raised = await addBase(mesh, { ...opts, hills });
    assert.equal(raised.shells, 1);
    assert.deepEqual(raised.translation, plain.translation);
    assert.equal(raised.open + raised.bad, 0);
    assert.deepEqual(crossings(raised).pairs, []);
    const highest = ({ verts }) =>
      verts.reduce((h, v, i) => (i % 3 === 2 && verts[i - 2] > 4 ? Math.max(v, h) : h), 0);
    assert.ok(highest(raised) > highest(plain) + 0.7);
  }
});

test('a sole in the flat seating band never gets an automatic ring, but accepts explicit paint', async () => {
  const mesh = inspect(new Float32Array([...foot(-6, 0), ...foot(6, 0.62)]), false, colors);
  assert.deepEqual(raisedContacts(rest, mesh, mesh, 0.12), []);
  const mark = [];
  for (let i = 0; i < mesh.faces.length; i += 3)
    if (mesh.faces.slice(i, i + 3).every((v) => Math.abs(mesh.verts[v * 3 + 2] - 0.62) < 0.001))
      mark.push([i / 3, 1]);
  const forced = raisedContacts(rest, mesh, mesh, 0.12, 0.5, mark);
  assert.equal(forced.length, 1);
  const joined = await addBase(mesh, { ...base, embed: 0.12 }, forced);
  assert.equal(joined.shells, 1);
  assert.equal(joined.open + joined.bad, 0);
});

test('flat fill stays on the seed sole, downward filter applies to the whole brush', async () => {
  const { contactSelection } = await import('../ui/strokes.js');
  const mesh = inspect(rest),
    select = contactSelection(mesh);
  const collect = (seed, options) => {
    const hit = [];
    select(seed, { x: -6, y: 0, z: 0 }, 100, options, (i) => hit.push(i));
    return hit;
  };
  assert.equal(collect(10, { fill: 5 }).length, 2);
  assert.equal(collect(10, { down: 80 }).length, 2);
  assert.equal(collect(0, { down: 80 }).length, 0);
  assert.equal(collect(0, {}).length, 12);
});

test('moving a stance on its base keeps both contacts joined and the height fixed', async () => {
  const posed = inspect(step, false, colors);
  const contacts = raisedContacts(rest, posed, posed, base.embed);
  for (const shape of ['round', 'oval', 'rectangle']) {
    const recipe = { ...base, shape, surface: 'rock', wrap: true, hills: [[0, 0.6, 2, 1]] };
    const auto = await addBase(posed, recipe, contacts);
    const offset = [1.25, -0.5];
    const moved = await addBase(posed, { ...recipe, offset }, contacts);
    assert.deepEqual(moved.baseSize, auto.baseSize);
    assert.deepEqual(moved.footprint.shift, offset);
    assert.equal(moved.translation[2], auto.translation[2]);
    assert.equal(moved.footprint.x, auto.footprint.x - offset[0]);
    assert.equal(moved.footprint.y, auto.footprint.y - offset[1]);
    assert.deepEqual([moved.shells, moved.open, moved.bad], [1, 0, 0]);
    const edge = await addBase(posed, { ...recipe, offset: [100, 120] }, contacts);
    assert.ok(edge.footprint.shift[0] > 0 && edge.footprint.shift[0] < 100);
    assert.deepEqual([edge.shells, edge.open, edge.bad], [1, 0, 0]);
  }
});

test('base movement handles retain the other axis when reaching a curved or straight rim', () => {
  for (const rectangle of [true, false]) {
    const limits = { points: [0, 0], a: 5, b: 5, rectangle };
    assert.deepEqual(constrainOffset([12, 3], limits, [2, 3]), [rectangle ? 5 : 4, 3]);
    assert.deepEqual(constrainOffset([3, -12], limits, [3, -2]), [3, rectangle ? -5 : -4]);
  }
});
