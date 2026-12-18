import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOutfit, gearSearch } from '../src/rs3Outfit.js';
import { styleFlags, weaponMesh, weaponPose } from '../src/gearStyle.js';
import { outfitRecipe } from '../ui/gearStyle.js';

const props = (pairs) => Object.entries(pairs).map(([prop, intvalue]) => ({ prop: +prop, intvalue }));
const sword = {
  name: 'Zaros godsword',
  equipSlotId: 3,
  equipId: 5,
  maleModels_0: { id: 113138 },
  extra: props({ 2820: 113139, 686: 14930, 5439: 40698, 5551: 37675 }),
};
const definitions = new Map([
  [37640, sword],
  [40698, { ...sword, name: 'Zaros godsword (blood)', extra: props({ 4338: 37640 }) }],
  [37675, { ...sword, name: 'Augmented Zaros godsword', extra: props({ 5439: 40748 }) }],
  [40748, { ...sword, name: 'Augmented Zaros godsword (blood)', extra: props({ 4338: 37640 }) }],
]);
const cache = {
  async getObject(kind, id) {
    if (kind === 'items') return definitions.get(id);
    if (kind === 'structs') {
      assert.equal(id, 14930);
      return { extra: props({ 2954: 2695, 2955: 2692 }) };
    }
    assert.equal(kind, 'animgroupconfigs');
    return id === 2692
      ? { baseAnims: { idle: 37643 } }
      : { baseAnims: { idle: 32767 }, idleVariations: [{ animid: id === 2695 ? 17996 : 18019 }] };
  },
};

test('drawn and combat follow the equipped weapon struct, sheathed uses its own mesh', async () => {
  const gear = [{ id: 37640, slot: 3, ...styleFlags(sword) }];
  assert.equal(weaponMesh(sword), 113139);
  assert.deepEqual(await weaponPose(cache, gear, definitions, 'drawn'), { group: 2695, sequence: 17996 });
  assert.deepEqual(await weaponPose(cache, gear, definitions, 'combat'), { group: 2692, sequence: 37643 });
  assert.deepEqual(await weaponPose(cache, gear, definitions, 'sheathed'), { group: 2699, sequence: 18019 });
  assert.equal(await weaponPose(cache, gear, definitions), undefined);
  await assert.rejects(weaponPose(cache, [{ slot: 5 }], definitions, 'sheathed'), /No sheathed/);
  await assert.rejects(weaponPose(cache, gear, definitions, 'unknown'), /No stance/);
});

test('named dyes resolve in both directions and retain augmentation', async () => {
  for (const [base, dye] of [
    [37640, 40698],
    [37675, 40748],
  ]) {
    for (const id of [base, dye]) {
      const result = await gearSearch(cache, 'male', 3, '', 0, false, String(id));
      assert.deepEqual(
        result.entries.map((g) => g.id),
        [base, dye],
      );
    }
  }
});

test('dyes stay with one item, persist on imported outfits and reject invalid palette values', async () => {
  const style = {
    body: 'male',
    gear: [{ id: 37640 }],
    weapon: 'drawn',
    dyes: { 37640: [[16311, 900]], 4151: [[100, 400]] },
  };
  const expected = { 37640: [[16311, 900]] };
  const result = await buildOutfit(cache, outfitRecipe(style).appearance);
  assert.equal(result.weapon, 'drawn');
  assert.deepEqual(result.dyes, expected);
  const saved = outfitRecipe({ ...style, imported: true, appearance: 'original' });
  assert.equal(saved.appearance, 'original');
  assert.deepEqual(JSON.parse(saved.equipment).dyes, expected);
  for (const bad of [65536, -1, 0.5, 'red']) {
    style.dyes[37640][0][1] = bad;
    await assert.rejects(buildOutfit(cache, outfitRecipe(style).appearance), /colour/);
  }
});
