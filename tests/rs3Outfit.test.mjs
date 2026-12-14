import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOutfit, gearSearch } from '../src/rs3Outfit.js';

const defs = new Map([
  [2619, { name: 'Full helm', equipSlotId: 0, equipId: 8, unknown_1B: 11 }],
  [2615, { name: 'Platebody', equipSlotId: 4, equipId: 6 }],
  [11694, { name: 'Godsword', equipSlotId: 3, equipId: 5 }],
  [2621, { name: 'Kiteshield', equipSlotId: 5 }],
  [6737, { name: 'Berserker ring', equipSlotId: 12 }],
  [995, { name: 'Coins' }],
]);
const source = {
  getObject: async (type, id) => {
    assert.equal(type, 'items');
    const def = defs.get(id);
    return id === 6737 || id === 995
      ? def
      : { ...def, maleModels_0: { id: 123 }, femaleModels_0: { id: id === 2621 ? 65535 : 234 } };
  },
  catalog: async () => [
    [2615, 'RUNE_PLATEBODY_GOLD'],
    [2619, 'RUNE_FULL_HELM_GOLD'],
    [995, 'COINS'],
  ],
};
const make = (body, ...items) => buildOutfit(source, 'rs3:' + JSON.stringify({ body, items }));
test('RS3 kit coverage follows armour and body type', async () => {
  const { ids } = await make('female', 2615, 2619, 6737);
  assert.equal(ids[0], 16384 + 2619);
  assert.equal(ids[4], 16384 + 2615);
  for (const s of [6, 8, 11, 12]) assert.equal(ids[s], 0);
  assert.equal(ids[7], 256 + 70);
  const basic = await make('male');
  assert.equal(basic.ids[8], 257);
  assert.equal(basic.ids[6], 282);
  assert.equal(basic.ids[7], 292);
});
test('RS3 builder rejects conflicting hands, invalid recipes and missing worn meshes', async () => {
  for (const args of [
    ['male', 11694, 2621],
    ['male', 2621, 11694],
    ['male', 2619, 2619],
    ['male', 995],
    ['female', 2621],
    ['male', -1],
    ['male', 0.1],
    ['male', '1'],
    ['invalid'],
  ])
    await assert.rejects(make(...args));
});
test('RS3 search checks slot, body support and non-visible jewellery', async () => {
  const lookup = async (slot, q) => (await gearSearch(source, 'female', slot, q, 0)).entries;
  assert.equal((await lookup('5', '2621')).length, 0);
  assert.equal((await lookup('0', '2615')).length, 0);
  assert.deepEqual(
    (await lookup('4', 'rune plate')).map((i) => i.id),
    [2615],
  );
  assert.equal((await lookup('12', '6737'))[0].visible, false);
});
