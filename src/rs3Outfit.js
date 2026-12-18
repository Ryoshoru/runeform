import { styleFlags, checkDyes, variations, colourFamily } from './gearStyle.js';
import { rs3Slots, osrsSlots, hiddenSlot } from './equipmentSlots.js';
import { oldWearable } from './osrsOutfit.js';
// The active cache supplies the geometry. A kit number is not a mesh number.
export const defaultHair = (body) => bodies[body][8];
const bodies = {
  male: { 4: 18, 6: 26, 7: 36, 8: 1, 9: 33, 10: 42 },
  female: { 4: 56, 6: 61, 7: 70, 8: 46, 9: 67, 10: 79 },
};

// A few starting points per slot. The cache's internal names (e.g. TZHAAR)
// don't always contain the display name. Resolve every result before offering it.
const examples = {
  0: {
    37061: 'Anima core helm of Sliske',
    2619: 'Rune full helm (g)',
    20135: 'Torva full helm',
    1038: 'Red partyhat',
    11335: 'Dragon full helm',
  },
  1: { 20767: 'Max cape', 6570: 'Fire cape', 6568: 'Obsidian cape', 10499: 'Ava’s accumulator' },
  2: { 6585: 'Amulet of fury', 1704: 'Amulet of glory', 1725: 'Amulet of strength' },
  3: {
    37640: 'Zaros godsword',
    4151: 'Abyssal whip',
    11694: 'Armadyl godsword',
    11235: 'Dark bow',
    11700: 'Zamorak godsword',
  },
  4: {
    37064: 'Anima core body of Sliske',
    2615: 'Rune platebody (g)',
    20139: 'Torva platebody',
    11724: 'Bandos chestplate',
    64403: 'Arcane scholar torso',
  },
  5: { 2621: 'Rune kiteshield (g)', 8850: 'Rune defender', 1187: 'Dragon square shield' },
  7: {
    37067: 'Anima core legs of Sliske',
    2617: 'Rune platelegs (g)',
    20143: 'Torva platelegs',
    11726: 'Bandos tassets',
  },
  9: { 13003: 'Rune gauntlets', 7462: 'Barrows gloves' },
  10: { 11732: 'Dragon boots', 3105: 'Rock climbing boots', 11728: 'Bandos boots' },
  11: { 10556: 'Attacker icon', 10557: 'Collector icon', 10558: 'Defender icon', 10559: 'Healer icon' },
  12: { 6737: 'Berserker ring', 6733: 'Archers ring', 6731: 'Seers ring' },
  13: { 882: 'Bronze arrow', 892: 'Rune arrow', 9144: 'Runite bolts' },
  14: {
    29092: 'Infernal gaze',
    29094: 'Serene gaze',
    29096: 'Vernal gaze',
    29098: 'Nocturnal gaze',
    29100: 'Divine gaze',
    29102: 'Abyssal gaze',
    29104: 'Blazing gaze',
    29106: 'Mystical gaze',
  },
  17: {
    4155: 'Enchanted gem',
    6714: 'Holy wrench',
    18337: 'Bonecrusher',
    40681: 'Anti-poison totem',
    42787: 'Erethdor’s grimoire',
  },
  18: {
    30000: 'Drakewing Wings',
    30044: 'Skeletal Wings',
    30046: 'Butterfly Wings',
    30048: 'Zamorak Wings',
    30895: 'Armadyl Wings',
  },
};

const validModel = (id) => Number.isInteger(id) && id > 0 && id !== 65535;
function wearable(item, id, body) {
  const slot = item.equipSlotId;
  if (!rs3Slots.includes(slot)) return null;
  const models = (sex) =>
    [item[sex + 'Models_0']?.id, item[sex + 'Models_1'], item[sex + 'Models_2']].filter(validModel);
  // Many auras only carry a tiny particle anchor. Gaze effects can
  // have a real eye mesh alongside that anchor in the second or third field.
  const visible = models(body).some((model) => slot !== 14 || model !== 8396);
  if (!visible && !hiddenSlot(slot) && slot !== 14 && slot !== 17) return null;
  if (!visible && !models(body).length && models(body === 'male' ? 'female' : 'male').length) return null;
  const uses = [
    ...new Set([slot, item.equipId, item.unknown_1B].filter((s) => Number.isInteger(s) && s >= 0 && s <= 18)),
  ];
  return { id, slot, uses, name: item.name || 'Item ' + id, visible, ...styleFlags(item) };
}

// The last four appearance positions are packed independently of the
// equipment IDs. For example, position 12 can hold a slot-14 gaze.
export function importedGear(item, id, index, body) {
  const slot = index >= 12 ? (item.equipSlotId ?? index) : index;
  if (!rs3Slots.includes(slot) || hiddenSlot(slot)) return null;
  const gear = wearable({ ...item, equipSlotId: slot }, id, body);
  return gear ?? { id, slot, uses: [slot], name: item.name || 'Item ' + id, visible: true };
}

// Decode the original override stream first. Reuse entire customised slots
// unless the edit explicitly replaces, covers or uncovers them.
export function changedSlots(original, imported, outfit) {
  const changed = new Set();
  if (outfit.female !== original.female) {
    for (const slot of [4, 6, 7, 8, 9, 10, 11]) changed.add(slot);
  }
  for (const it of [...imported, ...outfit.gear]) {
    const other = imported.includes(it) ? outfit.gear : imported;
    if (!other.some((g) => g.slot === it.slot && g.id === it.id))
      for (const slot of it.uses) changed.add(slot);
  }
  if (outfit.hairstyle !== undefined && original.ids[8] !== outfit.hairstyle + 256) changed.add(8);
  return changed;
}

function normal(text) {
  return text
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function matcher(q) {
  const words = normal(q).split(' ');
  const terms = words.filter((w) => !['of', 'the', 'armour', 'armor', 'set'].includes(w));
  return (label, text = normal(label)) => {
    return (terms.length ? terms : words).every((w) => text.includes(w));
  };
}

// A deeper lookup is opt-in. Keep only the worn item summaries, scoped to
// this snapshot. Repeated searches reuse archives already checked.
async function displayNames(source, body, slot, matches, page) {
  const cache = (source.gearPages ??= new Map());
  const read = (i) => {
    if (!cache.has(i))
      cache.set(
        i,
        source
          .gearPage(i)
          .then(({ entries, total }) => ({
            total,
            items: entries
              .map(([id, item]) => {
                const pair = ['male', 'female'].map((sex) => wearable(item, id, sex));
                const it = pair[0] ?? pair[1];
                return it ? { pair, key: normal(it.name) } : null;
              })
              .filter(Boolean),
          }))
          .catch((e) => {
            cache.delete(i);
            throw e;
          }),
      );
    return cache.get(i);
  };
  const total = (await read(0)).total;
  const entries = [];
  const end = Math.min(page + 4, total);
  for (const group of await Promise.all(
    Array.from({ length: Math.max(0, end - page) }, (_, i) => read(page + i)),
  )) {
    for (const { pair, key } of group.items) {
      const it = pair[body === 'female' ? 1 : 0];
      if (it && it.slot === slot && matches(it.name, key)) entries.push(it);
    }
  }
  if (end === total && cache.size === total && !source.fullGearIndex) {
    const index = new Map();
    for (const group of await Promise.all(cache.values()))
      for (const row of group.items) {
        const slot = (row.pair[0] ?? row.pair[1]).slot;
        if (!index.has(slot)) index.set(slot, []);
        index.get(slot).push(row);
      }
    source.fullGearIndex = index;
  }
  return { entries, next: end, total };
}

export async function gearSearch(source, body, slot, q, page, deep = false, variantId = null) {
  if (
    typeof body !== 'string' ||
    !Object.hasOwn(bodies, body) ||
    !Object.hasOwn(examples, slot) ||
    !(source.oldschool ? osrsSlots : rs3Slots).includes(Number(slot)) ||
    !Number.isInteger(page) ||
    page < 0 ||
    page > 10000
  )
    throw Error('Choose a body and equipment slot.');
  slot = Number(slot);
  const old = source.oldschool,
    matches = matcher(q),
    numeric = /^#?\d{1,7}$/.test(q);
  if (variantId != null && !/^\d{1,7}$/.test(variantId)) throw Error('Invalid item.');
  if (variantId != null && !old) {
    const entries = await variations(source, +variantId, body, wearable);
    return { entries: entries.filter((entry) => entry.slot === slot) };
  }
  if (deep && !old) return displayNames(source, body, slot, matches, page);
  const picks = Object.entries(examples[slot])
    .filter(([, label]) => matches(label))
    .map(([id]) => Number(id));
  if (old) {
    const index = await old.once('equipment-' + body, async () => {
      const files = await old.configs('item'),
        version = await old.version(),
        items = [];
      for (const id of files.keys()) {
        try {
          const it = oldWearable(old.definition('item', id, files, version), body);
          if (it) items.push(it);
        } catch {
          /* Ignore unavailable definitions. */
        }
      }
      return items;
    });
    if (variantId != null) {
      const current = index.find((it) => it.id === +variantId && it.slot === slot);
      return { entries: current ? colourFamily(index, current) : [] };
    }
    const hits = index.filter(
      (it) => it.slot === slot && (numeric ? it.id === Number(q.replace('#', '')) : matches(it.name)),
    );
    hits.sort(
      (a, b) =>
        Number(picks.includes(b.id)) - Number(picks.includes(a.id)) ||
        a.name.length - b.name.length ||
        a.id - b.id,
    );
    return { entries: hits.slice(page * 12, page * 12 + 12), more: hits.length > page * 12 + 12 };
  }
  if (q && !numeric && source.fullGearIndex) {
    const hits = [];
    for (const { pair, key } of source.fullGearIndex.get(slot) ?? []) {
      const it = pair[body === 'female' ? 1 : 0];
      if (it && matches(it.name, key)) hits.push(it);
    }
    if (hits.length) {
      hits.sort((a, b) => a.name.length - b.name.length || a.id - b.id);
      return {
        entries: hits.slice(page * 12, page * 12 + 12),
        more: hits.length > (page + 1) * 12,
        indexed: true,
      };
    }
  }
  let ids = numeric ? [Number(q.replace('#', ''))] : picks;
  if (q && !numeric) {
    const hits = [];
    for (const [id, label] of await source.catalog('item').catch(() => [])) {
      if (!/^(CERT|LENT|BOUGHT|SHARD)_/i.test(label) && matches(label)) hits.push([id, label.length]);
    }
    ids = [...new Set([...picks, ...hits.sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(([id]) => id)])];
  }
  const entries = [],
    start = page * 12;
  let error;
  for (let i = start; i < Math.min(start + 12, ids.length); i += 4) {
    const results = await Promise.all(
      ids.slice(i, i + 4).map(async (id) => {
        try {
          const it = wearable(await source.getObject('items', id), id, body);
          return it?.slot === slot ? it : null;
        } catch (e) {
          error = e;
          return null;
        }
      }),
    );
    entries.push(...results.filter(Boolean));
  }
  if (error && !entries.length && numeric) throw error;
  return { entries, more: start + 12 < ids.length };
}

export async function buildOutfit(source, code, imported = []) {
  if (code.length > 2048) throw Error('Outfit is too large.');
  const { body, items, hairstyle, accessories, dyes, weapon } = JSON.parse(code.slice(4));
  if (
    typeof body !== 'string' ||
    !Object.hasOwn(bodies, body) ||
    !Array.isArray(items) ||
    items.length > rs3Slots.length ||
    items.some((id) => !Number.isInteger(id) || id < 0 || id > 9999999)
  )
    throw Error('Check the RS3 body and item IDs.');
  // These are logical equipment IDs, not the 16 positions of appearance.dat.
  const ids = Array(19).fill(0),
    used = new Map(),
    gear = [];
  const data = await Promise.all(items.map((id) => source.getObject('items', id)));
  for (const [index, item] of data.entries()) {
    const id = items[index],
      retained = imported.find((g) => g.id === id),
      it = retained ?? wearable(item, id, body);
    if (!it) throw Error((item.name || 'Item ' + id) + ' has no supported worn model for this body.');
    for (const s of it.uses) {
      const conflict = used.get(s);
      if (conflict && !(retained && imported.includes(conflict)))
        throw Error(it.name + ' conflicts with ' + conflict.name + '. Remove one of them.');
      used.set(s, it);
    }
    gear.push(it);
    if (it.visible) ids[it.slot] = 16384 + id;
  }
  // Older imported-player recipes could never specify these slots. Preserve
  // their original customisations until edited with the expanded builder.
  if (!accessories)
    for (const it of imported) {
      if (it.slot < 14 || used.has(it.slot)) continue;
      gear.push(it);
      if (it.visible) ids[it.slot] = 16384 + it.id;
    }
  for (const [slot, kit] of Object.entries(bodies[body])) if (!used.has(Number(slot))) ids[slot] = 256 + kit;
  if (hairstyle !== undefined && (!Number.isInteger(hairstyle) || hairstyle < 0 || hairstyle >= 16128))
    throw Error('Invalid hairstyle.');
  return {
    dyes: checkDyes(dyes, gear),
    weapon,
    definitions: new Map(items.map((id, i) => [id, data[i]])),
    hairstyle,
    female: body === 'female',
    ids,
    gear,
    body,
  };
}
