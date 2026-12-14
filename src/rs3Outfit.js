// The active cache supplies the geometry. A kit number is not a mesh number.
const bodies = {
  male: { 4: 18, 6: 26, 7: 36, 8: 1, 9: 33, 10: 42 },
  female: { 4: 56, 6: 61, 7: 70, 8: 46, 9: 67, 10: 79 },
};

// A few starting points per slot. The cache's internal names (e.g. TZHAAR)
// don't always contain the display name. Resolve every result before offering it.
const examples = {
  0: {
    2619: 'Rune full helm (g)',
    20135: 'Torva full helm',
    1038: 'Red partyhat',
    11335: 'Dragon full helm',
  },
  1: { 6570: 'Fire cape', 6568: 'Obsidian cape', 10499: 'Ava’s accumulator' },
  2: { 6585: 'Amulet of fury', 1704: 'Amulet of glory', 1725: 'Amulet of strength' },
  3: { 4151: 'Abyssal whip', 11694: 'Armadyl godsword', 11235: 'Dark bow', 11700: 'Zamorak godsword' },
  4: { 2615: 'Rune platebody (g)', 20139: 'Torva platebody', 11724: 'Bandos chestplate' },
  5: { 2621: 'Rune kiteshield (g)', 8850: 'Rune defender', 1187: 'Dragon square shield' },
  7: { 2617: 'Rune platelegs (g)', 20143: 'Torva platelegs', 11726: 'Bandos tassets' },
  9: { 13003: 'Rune gauntlets', 7462: 'Barrows gloves' },
  10: { 11732: 'Dragon boots', 3105: 'Rock climbing boots', 11728: 'Bandos boots' },
  12: { 6737: 'Berserker ring', 6733: 'Archers ring', 6731: 'Seers ring' },
  13: { 882: 'Bronze arrow', 892: 'Rune arrow', 9144: 'Runite bolts' },
};

const validModel = (id) => Number.isInteger(id) && id > 0 && id !== 65535;
function wearable(item, id, body) {
  const slot = item.equipSlotId;
  if (!Number.isInteger(slot) || !Object.hasOwn(examples, slot)) return null;
  const models = (sex) =>
    [item[sex + 'Models_0']?.id, item[sex + 'Models_1'], item[sex + 'Models_2']].filter(validModel);
  const visible = !!models(body).length;
  if (!visible && (![12, 13].includes(slot) || models(body === 'male' ? 'female' : 'male').length))
    return null;
  const uses = [
    ...new Set([slot, item.equipId, item.unknown_1B].filter((s) => Number.isInteger(s) && s >= 0 && s < 16)),
  ];
  return { id, slot, uses, name: item.name || 'Item ' + id, visible };
}

export async function gearSearch(source, body, slot, q, page) {
  if (
    typeof body !== 'string' ||
    !Object.hasOwn(bodies, body) ||
    !Object.hasOwn(examples, slot) ||
    !Number.isInteger(page) ||
    page < 0 ||
    page > 10000
  )
    throw Error('Choose a body and equipment slot.');
  const numeric = /^\d{1,7}$/.test(q);
  const words = q
    .toLowerCase()
    .split(/[\s_-]+/)
    .filter(Boolean);
  const matches = (text) => words.every((w) => text.toLowerCase().includes(w));
  const picks = Object.entries(examples[slot])
    .filter(([, label]) => matches(label))
    .map(([id]) => Number(id));
  let ids = numeric ? [Number(q)] : picks;
  if (q && !numeric) {
    const hits = [];
    for (const [id, label] of await source.catalog('item')) {
      if (!/^(CERT|LENT|BOUGHT|SHARD)_/i.test(label) && matches(label)) hits.push([id, label.length]);
    }
    ids = [...new Set([...picks, ...hits.sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(([id]) => id)])];
  }
  // Limit archive requests even for a very broad query.
  const entries = [],
    start = page * 12;
  let error;
  for (let i = start; i < Math.min(start + 12, ids.length); i += 4) {
    const results = await Promise.all(
      ids.slice(i, i + 4).map(async (id) => {
        try {
          const it = wearable(await source.getObject('items', id), id, body);
          return it?.slot === Number(slot) ? it : null;
        } catch (e) {
          error = e;
          return null;
        }
      }),
    );
    entries.push(...results.filter(Boolean));
  }
  if (error && !entries.length) throw error;
  return { entries, more: start + 12 < ids.length };
}

export async function buildOutfit(source, code) {
  if (code.length > 2048) throw Error('Outfit is too large.');
  const { body, items } = JSON.parse(code.slice(4));
  if (
    typeof body !== 'string' ||
    !Object.hasOwn(bodies, body) ||
    !Array.isArray(items) ||
    items.length > 11 ||
    items.some((id) => !Number.isInteger(id) || id < 0 || id > 9999999)
  )
    throw Error('Check the RS3 body and item IDs.');
  const ids = Array(16).fill(0),
    used = new Map(),
    gear = [];
  const data = await Promise.all(items.map((id) => source.getObject('items', id)));
  for (const [index, item] of data.entries()) {
    const id = items[index],
      it = wearable(item, id, body);
    if (!it) throw Error((item.name || 'Item ' + id) + ' has no supported worn model for this body.');
    for (const s of it.uses) {
      if (used.has(s)) throw Error(it.name + ' conflicts with ' + used.get(s) + '. Remove one of them.');
      used.set(s, it.name);
    }
    gear.push(it);
    if (it.visible) ids[it.slot] = 16384 + id;
  }
  for (const [slot, kit] of Object.entries(bodies[body])) if (!used.has(Number(slot))) ids[slot] = 256 + kit;
  return { female: body === 'female', ids, gear, body };
}
