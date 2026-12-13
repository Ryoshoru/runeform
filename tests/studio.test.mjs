import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, BoxGeometry, ConeGeometry, Vector3 } from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { editRig } from '../src/joints.js';
import { addBase } from '../ui/base.js';
import { inspect, threeMF } from '../ui/geometry.js';
import { deviation, tips } from '../ui/diagnostics.js';
import { closestSpools } from '../ui/filaments.js';
import { readTemplate, paintCode } from '../ui/project3mf.js';

const box = () =>
  inspect(
    new BoxGeometry(12, 10, 14).translate(0, 0, 7).toNonIndexed().attributes.position.array,
    false,
    new Uint32Array(12).fill(0x415678),
  );
test('skeletal IK reaches a target with unchanged link lengths', () => {
  const rig = Array.from({ length: 4 }, () => new Bone());
  rig.forEach((b, id) => {
    b.name = 'bone_' + id;
    if (id) rig[id - 1].add(b);
    if (id > 1) b.position.set(1, 0, 0);
  });
  const result = editRig(rig, { goal: { id: 3, xyz: [1, 0, 1] } }, true, 1, 1);
  assert.ok(result[3].ik);
  assert.ok(new Vector3(...result[3].xyz).distanceTo(new Vector3(1, 0, 1)) < 0.1);
  assert.equal(rig[3].position.length(), 1);
  assert.throws(() => editRig(rig, { rotations: { 1: [1, 234, 5] } }, true, 1, 1));
  assert.throws(() => editRig(rig, { goal: { id: 3, xyz: [1, 0, 1] } }, false, 1, 1));
});
test('all terrain styles include a fused nameplate and keep accent and model paint', async () => {
  for (const surface of ['plain', 'sand', 'dungeon', 'grass', 'rock', 'cobbles']) {
    const result = await addBase(box(), {
      shape: 'oval',
      height: 3,
      margin: 4,
      embed: 1,
      border: true,
      surface,
      color: 0xabcdef,
      accent: 0x887766,
      label: {
        width: 88,
        spans: [
          [
            [6, -60],
            [55, -60],
            [55, -10],
            [6, -10],
          ],
        ],
      },
    });
    assert.equal(result.shells, 1);
    assert.equal(result.bad + result.open, 0);
    assert.deepEqual(new Set(result.colors), new Set([0x415678, 0xabcdef, 0x887766]));
  }
});
test('distance overlay reports a known offset, narrow cone flags a tip', () => {
  const mesh = box();
  assert.ok(deviation(mesh, mesh).peak < 1e-6);
  assert.ok(
    Math.abs(
      deviation({ ...mesh, verts: mesh.verts.map((x, i) => (i % 3 === 2 ? x + 1 : x)) }, mesh).peak - 1,
    ) < 1e-6,
  );
  assert.equal(tips(mesh, 0.5).count, 0);
  const cone = inspect(new ConeGeometry(1, 10, 8).toNonIndexed().attributes.position.array, true);
  assert.ok(tips(cone, 0.5).count > 0);
});
test('template round-trip keeps the original spool order, extended triangle codes and project settings', () => {
  const mesh = box();
  const colors = Array.from({ length: 9 }, (_, i) => (i + 1) * 0x101010);
  const settings = {
    printer_settings_id: 'Printer',
    print_settings_id: 'Process',
    filament_settings_id: colors.map(() => 'PLA'),
    filament_colour: colors.map((c) => '#' + c.toString(16)),
  };
  const template = { app: 'BambuStudio-02.09.02.65', colors, settings };
  mesh.colors = mesh.colors.map((_, i) => colors[8 - (i % 9)]);
  const file = threeMF(mesh, template);
  assert.deepEqual(readTemplate(file), template);
  assert.deepEqual(
    [...strFromU8(unzipSync(file)['3D/3dmodel.model']).matchAll(/paint_color="([^"]+)"/g)]
      .map((m) => m[1])
      .slice(0, 9),
    ['6C', '5C', '4C', '3C', '2C', '1C', '0C', '8', '4'],
  );
  assert.throws(() => paintCode(10));
  assert.throws(() => readTemplate(threeMF(mesh)));
  assert.deepEqual(closestSpools([0xff3322, 0x1111ff], [0x0000ff, 0xff0000]), [0xff0000, 0x0000ff]);
});
