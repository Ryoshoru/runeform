import { cacheConfigPages, cacheMajors } from 'alt1cache/src/constants';
import { parse } from 'alt1cache/src/parser/jsondecoders';
import { HSL2packHSL, RGB2HSL } from 'alt1cache/src/utils';
import { buildOutfit, importedGear, changedSlots } from './rs3Outfit.js';
import { weaponPose, weaponMesh } from './gearStyle.js';
import { decodeParts } from './models.js';

// Slot definitions and colour mappings follow Skillbert's RSMV, src/3d/scene/avatar.ts.
// Current appearance.dat encodes the sixteen slots as unsigned little-endian varints.
const slots = [
  'Helm',
  'Cape',
  'Neck',
  'Main hand',
  'Body',
  'Off hand',
  'Arms',
  'Legs',
  'Face',
  'Hands',
  'Feet',
  'Beard',
  'Ring',
  'Ammo',
  'Aura',
  'Extra',
  null,
  'Pocket',
  'Wings',
];

export function decodeAppearance(text) {
  text = text.trim();
  if (text.length > 2048 || !/^[A-Za-z0-9*+/-]+={0,2}$/.test(text))
    throw Error('Paste the plain text from appearance.dat.');
  const bytes = Buffer.from(text.replaceAll('*', '+').replaceAll('-', '/'), 'base64');
  if (
    bytes.toString('base64').replace(/=+$/, '') !==
    text.replaceAll('*', '+').replaceAll('-', '/').replace(/=+$/, '')
  )
    throw Error('Incomplete appearance code.');
  if (bytes.length < 41)
    throw Error('No complete player appearance. Try updating the player portrait or another name.');
  const ids = [];
  let at = 1;
  for (let i = 0; i < 16; i++) {
    let id = 0;
    for (let shift = 0; ; shift += 7) {
      if (shift > 14 || at >= bytes.length - 24) throw Error('Invalid appearance slots.');
      const b = bytes[at++];
      id |= (b & 127) << shift;
      if (!(b & 128)) break;
    }
    if (id !== 0 && (id < 256 || id > 0x1ffff)) throw Error('Unsupported player appearance version.');
    ids.push(id);
  }
  return { female: !!(bytes[0] & 1), ids, overrides: bytes.subarray(at) };
}

async function palette(source, colors, order) {
  const read = async (id) => (await source.getObject('enums', id)).intArrayValue2.values;
  const values = new Map(await read(colors));
  return new Map(
    (await read(order)).map(([key, index]) => {
      const col = values.get(key);
      return [index, HSL2packHSL(...RGB2HSL((col >> 16) & 255, (col >> 8) & 255, col & 255))];
    }),
  );
}
async function loadKits(source) {
  const files = await source.getArchiveById(cacheMajors.config, cacheConfigPages.identityKit);
  const kits = new Map(files.map((f) => [256 + f.fileid, parse.identitykit.read(f.buffer, source)]));
  const [hair, skin, body, feet] = await Promise.all(
    [
      [2343, 2345],
      [746, 748],
      [2347, 3282],
      [753, 3297],
    ].map((args) => palette(source, ...args)),
  );
  return { kits, hair, skin, body, feet };
}

function avatarKits(source) {
  source.avatarKits ??= loadKits(source).catch((err) => {
    source.avatarKits = null;
    throw err;
  });
  return source.avatarKits;
}
function styles(kits, body) {
  return [...kits]
    .filter(
      ([id, k]) => id < 16384 && k.bodypart === (body === 'male' ? 0 : 7) && !k.iscopy && k.models?.length,
    )
    .map(([id]) => id - 256);
}
export async function hairstyles(source, body) {
  return styles((await avatarKits(source)).kits, body);
}
export async function player(source, text, variant, name, equipment = [], portrait = false) {
  const manual = text.startsWith('rs3:') ? await buildOutfit(source, text) : null;
  const original = manual ?? decodeAppearance(text);
  const { ids, overrides } = original;
  if (manual && (!Array.isArray(equipment) || equipment.length))
    throw Error('Edit the equipment in the outfit builder.');
  const { kits, hair, skin, body, feet } = await avatarKits(source);
  const definitions = manual?.definitions ?? new Map();
  async function slotFor(index, id, female) {
    if (!id) return null;
    const kit = id < 16384 ? kits.get(id) : null;
    if (id < 16384 && !kit) throw Error('Missing player kit. Try a newer cache snapshot.');
    const item = kit ? null : (definitions.get(id - 16384) ?? (await source.getObject('items', id - 16384)));
    if (item) definitions.set(id - 16384, item);
    const models = kit
      ? (kit.models?.flatMap((m) => [m, m]) ?? [])
      : [
          item.maleModels_0?.id,
          item.femaleModels_0?.id,
          item.maleModels_1,
          item.femaleModels_1,
          item.maleModels_2,
          item.femaleModels_2,
        ];
    while (models.length && !models.at(-1) && !models.at(-2)) models.length -= 2;
    const heads = kit
      ? [kit.headmodel, kit.headbasemodel]
      : female
        ? [item.femaleHeads_0, item.femaleHeads_1]
        : [item.maleHeads_0, item.maleHeads_1];
    return {
      itemId: kit ? undefined : id - 16384,
      models,
      heads,
      replaceColors: kit?.recolor ?? item?.color_replacements ?? [],
      replaceMaterials: item?.material_replacements ?? [],
      label: slots[item?.equipSlotId] ?? slots[index],
      title: item?.name,
    };
  }
  function setHair(outfit) {
    if (outfit.hairstyle === undefined) return;
    if (!styles(kits, outfit.body).includes(outfit.hairstyle)) throw Error('Invalid hairstyle.');
    if (outfit.ids[8]) outfit.ids[8] = outfit.hairstyle + 256;
  }
  if (manual) setHair(manual);
  const equipped = [];
  for (const [index, id] of ids.entries()) equipped.push(await slotFor(index, id, original.female));
  let custom;
  try {
    custom = manual
      ? {
          slots: equipped.map((slot) => ({ slot })),
          haircol0: 1,
          bodycol: 3,
          legscol: 7,
          bootscol: 3,
          skincol0: 3,
        }
      : parse.avatarOverrides.read(overrides, source, { slots: equipped });
  } catch {
    throw Error('Cannot read appearance overrides. Check the code and cache snapshot.');
  }
  const sex = original.female ? 'female' : 'male';
  let female = original.female;
  let outfit,
    settings = manual;
  if (manual) {
    outfit = { body: manual.body, gear: manual.gear, hairstyle: manual.hairstyle };
  } else {
    const gear = [],
      positions = new Map();
    ids.forEach((value, slot) => {
      if (value < 16384) return;
      const id = value - 16384;
      const entry = importedGear(definitions.get(id), id, slot, sex);
      if (entry) {
        gear.push(entry);
        positions.set(entry.slot, slot);
      }
    });
    const hairstyle = ids[8] >= 256 && ids[8] < 16384 ? ids[8] - 256 : undefined;
    outfit = { body: sex, gear, hairstyle, imported: true };
    if (equipment && !Array.isArray(equipment) && typeof equipment === 'object') {
      const edit = await buildOutfit(source, 'rs3:' + JSON.stringify(equipment), gear);
      settings = edit;
      if (edit.hairstyle !== hairstyle || edit.body !== sex) setHair(edit);
      else if (hairstyle !== undefined && edit.ids[8]) edit.ids[8] = ids[8];
      female = edit.female;
      for (const [id, item] of edit.definitions) definitions.set(id, item);
      for (const slot of changedSlots(original, gear, edit)) {
        // Replace an imported effect in its actual stream position. Append
        // new accessories after decoding, without displacing another override.
        const index = positions.get(slot) ?? (slot >= 12 ? custom.slots.length : slot);
        const id = edit.ids[slot];
        if (id !== ids[index] || female !== original.female)
          custom.slots[index] = { slot: await slotFor(slot, id, female) };
      }
      outfit = { body: edit.body, gear: edit.gear, hairstyle: edit.hairstyle, imported: true };
      equipment = [];
    }
  }
  const { dyes = {}, weapon = 'original' } = settings ?? {};
  const stance =
    !variant && !portrait ? await weaponPose(source, outfit.gear, definitions, weapon) : undefined;
  outfit.weapon = weapon;
  outfit.dyes = dyes;
  const gearById = new Map(outfit.gear.map((g) => [g.id, g]));
  const common = [];
  function map(to, ...from) {
    if (to != null) for (const id of from) common.push([id, to]);
  }
  map(hair.get(custom.haircol0), 6798, 55232);
  map(skin.get(custom.skincol0), 4533, 4540, 4550, 4554);
  map(body.get(custom.bodycol), 8741, 9104);
  map(body.get(custom.legscol), 25485, 25238);
  map(feet.get(custom.bootscol), 4620, 4626);
  const pieces = [];
  for (const { slot, cust } of custom.slots) {
    if (!slot) continue;
    const colors = slot.replaceColors.map(([a, b], i) => [a, cust?.color?.col2?.[i] ?? b]);
    const materials = slot.replaceMaterials.map(([a, b], i) => [a, cust?.material?.materials?.[i] ?? b]);
    const entry = gearById.get(slot.itemId);
    const channels = [...colors, ...(cust?.color?.col4 ?? [])];
    if (entry && channels.length) entry.channels = channels;
    const overrides = new Map(dyes[slot.itemId]);
    const def = {
      color_replacements: [...channels.map(([a, b]) => [a, overrides.get(a) ?? b]), ...common],
      material_replacements: materials,
    };
    const worn =
      weapon === 'sheathed' && entry?.sheath
        ? [weaponMesh(definitions.get(slot.itemId))]
        : (cust?.model ?? slot.models).filter((_, i) => i % 2 === Number(female));
    for (const id of variant ? slot.heads : worn) {
      if (Number.isInteger(id) && id > 0 && id !== 65535)
        pieces.push({ id, def, entry, slot: slot.label, title: slot.title });
    }
  }
  // Apply swaps after parsing the original override bitstream. Replacing
  // models earlier would change the field layout of all following slots.
  if (!Array.isArray(equipment) || equipment.length > 16) throw Error('Choose up to 16 wearable items.');
  const wornItems = [];
  for (const itemId of equipment) {
    if (!Number.isInteger(itemId) || itemId < 0 || itemId > 9999999) throw Error('Invalid item ID.');
    const item = await source.getObject('items', itemId);
    const slot = slots[item.equipSlotId];
    const prefix = female ? 'female' : 'male';
    const ids = variant
      ? [item[prefix + 'Heads_0'], item[prefix + 'Heads_1']]
      : [item[prefix + 'Models_0']?.id, item[prefix + 'Models_1'], item[prefix + 'Models_2']];
    const models = ids.filter((id) => Number.isInteger(id) && id > 0 && id !== 65535);
    if (!slot || !models.length) throw Error('Item ' + itemId + ' has no worn model for this body.');
    const previous = wornItems.findIndex((i) => i.slot === slot);
    if (previous !== -1) wornItems.splice(previous, 1);
    for (let i = pieces.length - 1; i >= 0; i--) if (pieces[i].slot === slot) pieces.splice(i, 1);
    for (const id of models)
      pieces.push({
        id,
        def: {
          color_replacements: [...(item.color_replacements ?? []), ...common],
          material_replacements: item.material_replacements ?? [],
        },
        slot,
        title: item.name,
      });
    wornItems.push({ id: itemId, slot, name: item.name });
    const entry = importedGear(item, itemId, item.equipSlotId, sex);
    if (entry) {
      outfit.gear = outfit.gear.filter((g) => !g.uses.some((s) => entry.uses.includes(s)));
      outfit.gear.push(entry);
    }
  }
  const parts = [];
  const visible = portrait ? pieces.filter((p) => p.slot === 'Face' || p.slot === 'Beard') : pieces;
  for (let i = 0; i < visible.length; i += 4) {
    const groups = await Promise.all(
      visible.slice(i, i + 4).map(async ({ id, def, entry, slot, title }) => {
        const decoded = await decodeParts(source, [id], def, []);
        return decoded.map(({ channels, ...part }) => {
          if (entry?.channels && channels) {
            entry.used ??= new Set();
            for (const key of channels) entry.used.add(key);
          }
          return { ...part, slot, title };
        });
      }),
    );
    parts.push(...groups.flat());
  }
  for (const entry of outfit.gear) {
    if (entry.channels) entry.channels = entry.channels.filter(([key]) => entry.used?.has(key));
    delete entry.used;
  }
  if (!parts.length) throw Error('No visible player parts for this variant.');
  return {
    kind: 'player',
    name: manual ? 'RS3 adventurer' : name || 'Player',
    outfit,
    id: 'avatar',
    variant,
    choices: ['Body', 'Head'],
    parts,
    wornItems,
    stance,
  };
}
